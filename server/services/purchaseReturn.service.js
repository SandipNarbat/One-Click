// Returnable IMEIs: in stock, or a defective phone taken back from a customer
// under DOA Replacement (status "doa") — that one goes back to the distributor.
const RETURNABLE = ['available', 'doa'];

const prisma = require('../prisma/prisma');

// ── DN Number Generator ───────────────────────────────────────
// Generates inside the given transaction client so the read-then-write
// is protected; combined with the retry loop in createReturn, this avoids
// two concurrent returns being handed the same DN-XXXX number.
async function generateDNNumber(tx) {
    const last = await tx.purchaseReturn.findFirst({
        orderBy: { id: 'desc' }
    });
    if (!last || !last.dnNumber) return 'DN-0001';
    const parsed = parseInt(last.dnNumber.replace('DN-', ''), 10);
    const n = (Number.isNaN(parsed) ? 0 : parsed) + 1;
    return `DN-${String(n).padStart(4, '0')}`;
}

// ── 1. SEARCH ─────────────────────────────────────────────────
async function searchItem(type, value) {

    if (type === 'imei') {
        // Find the IMEI → its purchase item → its purchase header
        return await prisma.purchaseIMEI.findFirst({
            where: {
                trackingNumber: value,
                status: { in: RETURNABLE },     // in stock, or a customer's DOA phone
            },
            include: {
                purchaseItem: {
                    include: {
                        purchase: {
                            include: { supplier: true }
                        }
                    }
                }
            }
        });
    }

    if (type === 'barcode') {
        // Find the most recent purchase item with this barcode that still
        // has returnable qty (returnedQty < qty). Prisma cannot compare two
        // columns inside a `where`, so we fetch matching rows newest-first
        // and pick the first one with stock left to return in JS.
        const rows = await prisma.purchaseItem.findMany({
            where: { barcode: value },
            include: {
                purchase: { include: { supplier: true } }
            },
            orderBy: { createdAt: 'desc' }
        });
        return rows.find((r) => r.returnedQty < r.qty) || null;
    }

    if (type === 'invoice') {
        return await prisma.purchase.findFirst({
            where: { invoiceNo: value },
            include: { supplier: true }
        });
    }

    return null;
}

// ── 2. GET RETURNABLE ITEMS ───────────────────────────────────
async function getReturnableItems(purchaseId) {

    // IMEI items: phones where individual units are available
    const imeiItems = await prisma.purchaseIMEI.findMany({
        where: {
            purchaseItem: { purchaseId },
            status: { in: RETURNABLE },
        },
        include: {
            purchaseItem: true
        },
        orderBy: { trackingNumber: 'asc' }
    });

    // Qty items: accessories where returnedQty < qty
    const allItems = await prisma.purchaseItem.findMany({
        where: { purchaseId }
    });

    // Filter to only items that have no IMEIs (accessories)
    // and still have returnable qty
    const qtyItems = [];
    for (const item of allItems) {
        // Units on this line that were never given an IMEI are returned by
        // qty. A line with qty 3 but only 1 IMEI entered still has 2 such
        // units — the old "imeiCount === 0" rule hid them forever.
        const imeiCount = await prisma.purchaseIMEI.count({
            where: { purchaseItemId: item.id }
        });
        const untracked = item.qty - imeiCount - item.returnedQty;
        if (untracked > 0) {
            qtyItems.push({ ...item, returnableQty: untracked });
        }
    }

    return { imeiItems, qtyItems };
}

// ── 3. GET SUPPLIER ITEMS ─────────────────────────────────────
async function getSupplierItems(supplierId) {
    // Get all purchases from this supplier that have returnable items
    const purchases = await prisma.purchase.findMany({
        where: { supplierId },
        include: {
            purchaseItems: {
                include: { imeis: true }
            }
        },
        orderBy: { invoiceDate: 'desc' }
    });

    // Attach returnable items to each purchase
    const result = [];
    for (const purchase of purchases) {
        const items = await getReturnableItems(purchase.id);
        const hasReturnableItems =
            items.imeiItems.length > 0 || items.qtyItems.length > 0;

        if (hasReturnableItems) {
            result.push({ ...purchase, returnableItems: items });
        }
    }

    return result;
}

// ── 4. CREATE RETURN ──────────────────────────────────────────
// Follows same pattern as your createPurchase in purchase.service.js
// Uses prisma.$transaction() — all-or-nothing
//
// Payload:
// {
//   purchaseId, supplierId, returnType, reason, notes,
//   items: [
//     { purchaseItemId: 1, imeiIds: [3,7] },   // phones
//     { purchaseItemId: 5, returnQty: 3 }        // accessories
//   ]
// }

async function createReturn(data) {
    if (!Array.isArray(data.items) || data.items.length === 0) {
        throw new Error('No items provided to return');
    }

    const MAX_RETRIES = 5;

    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        try {
            return await prisma.$transaction(async (tx) => {
                const dnNumber = await generateDNNumber(tx);
                return await createReturnWithDN(tx, dnNumber, data);
            });
        } catch (err) {
            // P2002 = Prisma unique constraint violation. If two returns
            // raced and generated the same dnNumber, retry with a fresh one.
            const isDuplicateDn =
                err.code === 'P2002' && err.meta?.target?.includes?.('dnNumber');
            if (!isDuplicateDn || attempt === MAX_RETRIES - 1) {
                throw err;
            }
        }
    }
}

async function createReturnWithDN(tx, dnNumber, data) {

        // Step 1: Validate purchase belongs to supplier
        const purchase = await tx.purchase.findFirst({
            where: {
                id: Number(data.purchaseId),
                supplierId: Number(data.supplierId)
            }
        });

        if (!purchase) throw new Error('Purchase not found or supplier mismatch');

        // Return date = the date the user picked, not the save time. The
        // debit note and supplier ledger both use it, so a backdated return
        // lands in the correct month (GST period).
        const returnDate = data.returnDate ? new Date(data.returnDate) : new Date();
        if (Number.isNaN(returnDate.getTime())) throw new Error('Invalid return date');
        const invDay = new Date(purchase.invoiceDate); invDay.setHours(0, 0, 0, 0);
        if (returnDate < invDay) throw new Error('Return date cannot be before the purchase invoice date');

        // Step 2: Process each item, calculate amounts
        let totalGrossAmount = 0;
        let totalDiscountAmount = 0;
        let totalCgstAmount = 0;
        let totalSgstAmount = 0;
        let totalIgstAmount = 0;
        let totalNetAmount = 0;

        const processedItems = [];

        for (const item of data.items) {

            // Fetch the purchase line item
            const lineItem = await tx.purchaseItem.findFirst({
                where: {
                    id: Number(item.purchaseItemId),
                    purchaseId: Number(data.purchaseId)
                }
            });

            if (!lineItem) throw new Error(`Purchase item ${item.purchaseItemId} not found`);

            const hasImeis = Array.isArray(item.imeiIds) && item.imeiIds.length > 0;

            if (hasImeis) {
                // ── Phone / IMEI Product ──────────────────────────────

                // Validate all selected IMEIs
                const imeis = await tx.purchaseIMEI.findMany({
                    where: {
                        id: { in: item.imeiIds.map(Number) },
                        purchaseItemId: lineItem.id,
                        status: { in: RETURNABLE }
                    }
                });

                if (imeis.length !== item.imeiIds.length) {
                    throw new Error(
                        `One or more IMEIs are invalid or already returned for item ${item.purchaseItemId}`
                    );
                }

                const returnQty = item.imeiIds.length;

                // Calculate proportional discount first, then GST on the
                // post-discount (taxable) amount — mirrors how the original
                // purchase entry computes tax off (amount - discount), not
                // off the raw purchaseRate.
                const grossAmount = round2(lineItem.purchaseRate * returnQty);
                const discountAmount = round2(grossAmount * (lineItem.discountPercent / 100));
                const taxableAmount = round2(grossAmount - discountAmount);
                const cgstAmount = round2(taxableAmount * (lineItem.cgstPercent / 100));
                const sgstAmount = round2(taxableAmount * (lineItem.sgstPercent / 100));
                const igstAmount = round2(taxableAmount * (lineItem.igstPercent / 100));
                const netAmount = round2(taxableAmount + cgstAmount + sgstAmount + igstAmount);

                totalGrossAmount += grossAmount;
                totalDiscountAmount += discountAmount;
                totalCgstAmount += cgstAmount;
                totalSgstAmount += sgstAmount;
                totalIgstAmount += igstAmount;
                totalNetAmount += netAmount;

                processedItems.push({
                    lineItem,
                    isImeiProduct: true,
                    imeis,
                    returnQty,
                    grossAmount, discountAmount, cgstAmount, sgstAmount, igstAmount, netAmount
                });

            } else {
                // ── Accessory / Qty Product ───────────────────────────

                const returnQty = Number(item.returnQty);
                const imeiCount = await tx.purchaseIMEI.count({ where: { purchaseItemId: lineItem.id } });
                const returnableQty = lineItem.qty - imeiCount - lineItem.returnedQty;

                if (!returnQty || returnQty <= 0)
                    throw new Error(`Invalid returnQty for item ${item.purchaseItemId}`);

                if (returnQty > returnableQty)
                    throw new Error(
                        `Cannot return ${returnQty}. Only ${returnableQty} available for item ${item.purchaseItemId}`
                    );

                const grossAmount = round2(lineItem.purchaseRate * returnQty);
                const discountAmount = round2(grossAmount * (lineItem.discountPercent / 100));
                const taxableAmount = round2(grossAmount - discountAmount);
                const cgstAmount = round2(taxableAmount * (lineItem.cgstPercent / 100));
                const sgstAmount = round2(taxableAmount * (lineItem.sgstPercent / 100));
                const igstAmount = round2(taxableAmount * (lineItem.igstPercent / 100));
                const netAmount = round2(taxableAmount + cgstAmount + sgstAmount + igstAmount);

                totalGrossAmount += grossAmount;
                totalDiscountAmount += discountAmount;
                totalCgstAmount += cgstAmount;
                totalSgstAmount += sgstAmount;
                totalIgstAmount += igstAmount;
                totalNetAmount += netAmount;

                processedItems.push({
                    lineItem,
                    isImeiProduct: false,
                    returnQty,
                    grossAmount, discountAmount, cgstAmount, sgstAmount, igstAmount, netAmount
                });
            }
        }

        // Step 3: Create purchase return header
        const purchaseReturn = await tx.purchaseReturn.create({
            data: {
                dnNumber,
                purchaseId: Number(data.purchaseId),
                supplierId: Number(data.supplierId),
                returnType: data.returnType,
                returnDate,
                reason: data.reason,
                notes: data.notes || null,
                grossAmount: totalGrossAmount,
                discountAmount: totalDiscountAmount,
                cgstAmount: totalCgstAmount,
                sgstAmount: totalSgstAmount,
                igstAmount: totalIgstAmount,
                netAmount: totalNetAmount,
                status: 'COMPLETED',
            }
        });

        // ── Post to Supplier Ledger ──────────────────────────
        // A return reduces what we owe the supplier — the reverse of a
        // purchase — so this is a DEBIT entry, same table/shape as the
        // PURCHASE credit entry posted by purchase.service.js.
        await tx.supplierLedger.create({
            data: {
                supplierId: Number(data.supplierId),
                date: returnDate,
                voucherNo: dnNumber,
                voucherType: 'PURCHASE_RETURN',
                referenceId: purchaseReturn.id,
                debit: round2(totalNetAmount),
                credit: 0,
                particulars: `No. ${dnNumber} Rs.${round2(totalNetAmount)}\nTo Purchase Return Account`,
                remarks: null,
            },
        });

        // Step 4: Process each item
        for (const item of processedItems) {

            // Create return line item
            const returnItem = await tx.purchaseReturnItem.create({
                data: {
                    returnId: purchaseReturn.id,
                    purchaseItemId: item.lineItem.id,
                    returnQty: item.returnQty,
                    purchaseRate: item.lineItem.purchaseRate,
                    discountPercent: item.lineItem.discountPercent,
                    discountAmount: item.discountAmount,
                    cgstPercent: item.lineItem.cgstPercent,
                    cgstAmount: item.cgstAmount,
                    sgstPercent: item.lineItem.sgstPercent,
                    sgstAmount: item.sgstAmount,
                    igstPercent: item.lineItem.igstPercent,
                    igstAmount: item.igstAmount,
                    amount: item.netAmount,
                }
            });

            if (item.isImeiProduct) {
                // Mark each IMEI as returned
                for (const imei of item.imeis) {
                    await tx.purchaseIMEI.update({
                        where: { id: imei.id },
                        data: { status: 'returned' }
                    });

                    // Record which IMEIs were returned
                    await tx.purchaseReturnIMEI.create({
                        data: {
                            returnItemId: returnItem.id,
                            purchaseImeiId: imei.id,
                            trackingType: imei.trackingType,
                            trackingNumber: imei.trackingNumber,
                        }
                    });
                }
            } else {
                // Increment returnedQty on the original purchase item
                await tx.purchaseItem.update({
                    where: { id: item.lineItem.id },
                    data: { returnedQty: { increment: item.returnQty } }
                });
            }

            // Stock Ledger — mirrors your createPurchase pattern
            // qtyOut = units leaving inventory due to return
            if (item.lineItem.productId) {
                await tx.stockLedger.create({
                    data: {
                        productId: item.lineItem.productId,
                        transactionType: 'PURCHASE_RETURN',
                        transactionNo: dnNumber,
                        qtyIn: 0,
                        qtyOut: item.returnQty,
                        rate: item.lineItem.purchaseRate,
                    }
                });
            }
        }

        return purchaseReturn;
}

// ── 5. GET ALL RETURNS ────────────────────────────────────────
// Mirrors your getAllPurchases() pattern
async function getAllReturns() {
    return await prisma.purchaseReturn.findMany({
        include: {
            purchase: { include: { supplier: true } },
            supplier: true,
            returnItems: {
                include: {
                    purchaseItem: true,
                    returnImeis: true,
                }
            }
        },
        orderBy: { createdAt: 'desc' }
    });
}

// ── 6. GET RETURN BY ID ───────────────────────────────────────
async function getReturnById(id) {
    return await prisma.purchaseReturn.findUnique({
        where: { id },
        include: {
            purchase: { include: { supplier: true } },
            supplier: true,
            returnItems: {
                include: {
                    purchaseItem: true,
                    returnImeis: true,
                }
            }
        }
    });
}

// ── 7. DEBIT NOTE ─────────────────────────────────────────────
// Reshapes getReturnById into a clean printable format
async function getDebitNote(returnId) {
    const data = await getReturnById(returnId);
    if (!data) return null;

    return {
        dnNumber: data.dnNumber,
        dnDate: data.returnDate || data.createdAt,
        supplier: {
            name: data.supplier.supplierName,
            gstTin: data.supplier.gstTin,
        },
        purchase: {
            purchaseNo: data.purchase.purchaseNo,
            invoiceNo: data.purchase.invoiceNo,
            invoiceDate: data.purchase.invoiceDate,
        },
        returnType: data.returnType,
        reason: data.reason,
        notes: data.notes,
        items: data.returnItems.map(item => ({
            productName: item.purchaseItem.productName,
            brand: item.purchaseItem.brand,
            model: item.purchaseItem.model,
            returnQty: item.returnQty,
            purchaseRate: item.purchaseRate,
            discountPercent: item.discountPercent,
            discountAmount: item.discountAmount,
            cgstPercent: item.cgstPercent,
            cgstAmount: item.cgstAmount,
            sgstPercent: item.sgstPercent,
            sgstAmount: item.sgstAmount,
            igstPercent: item.igstPercent,
            igstAmount: item.igstAmount,
            amount: item.amount,
            trackingNumbers: item.returnImeis.map(i => i.trackingNumber),
        })),
        totals: {
            grossAmount: data.grossAmount,
            discountAmount: data.discountAmount,
            cgstAmount: data.cgstAmount,
            sgstAmount: data.sgstAmount,
            igstAmount: data.igstAmount,
            netAmount: data.netAmount,
        }
    };
}

// ── Helper ────────────────────────────────────────────────────
const round2 = (val) => Math.round((Number(val) + Number.EPSILON) * 100) / 100;

module.exports = {
    searchItem,
    getReturnableItems,
    getSupplierItems,
    createReturn,
    getAllReturns,
    getReturnById,
    getDebitNote,
};