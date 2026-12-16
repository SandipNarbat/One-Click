const prisma = require("../prisma/prisma");

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

function makeError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

// ── IMEI / serial checks ──────────────────────────────────────
// A tracked line must carry exactly one IMEI/serial per unit, no number may
// repeat inside the bill, and none may already exist in another purchase
// (trackingNumber is unique in the database — this gives a readable message
// instead of a raw constraint error). allowPurchaseId lets an edit keep the
// numbers it already owns.
async function validateItemsImeis(tx, items, allowPurchaseId = null) {
  const seen = new Map();
  for (const [idx, item] of (items || []).entries()) {
    const label = `"${item.productName || item.model || `Item ${idx + 1}`}"`;
    const imeis = (item.imeis || []).map((i) => ({ ...i, trackingNumber: String(i.trackingNumber || "").trim() }))
      .filter((i) => i.trackingNumber);
    item.imeis = imeis;
    const qty = Number(item.qty) || 0;
    if (qty <= 0) throw makeError(`${label}: quantity must be at least 1`);
    if (imeis.length && imeis.length !== qty) {
      throw makeError(`${label}: qty is ${qty} but ${imeis.length} IMEI/serial number(s) were scanned — they must match`);
    }
    for (const i of imeis) {
      if (i.trackingType === "IMEI" && !/^\d{15}$/.test(i.trackingNumber)) {
        throw makeError(`${label}: "${i.trackingNumber}" is not a 15-digit IMEI`);
      }
      if (seen.has(i.trackingNumber)) {
        throw makeError(`IMEI/serial ${i.trackingNumber} appears twice on this bill (${seen.get(i.trackingNumber)} and ${label})`);
      }
      seen.set(i.trackingNumber, label);
    }
  }
  if (seen.size === 0) return;
  const existing = await tx.purchaseIMEI.findMany({
    where: { trackingNumber: { in: [...seen.keys()] } },
    include: { purchaseItem: { select: { purchaseId: true, purchase: { select: { purchaseNo: true } } } } },
  });
  const clash = existing.find((e) => e.purchaseItem.purchaseId !== allowPurchaseId);
  if (clash) {
    throw makeError(`IMEI/serial ${clash.trackingNumber} is already entered in purchase ${clash.purchaseItem.purchase.purchaseNo}`);
  }
}

// Once a phone from this purchase is sold or returned, or money has been
// paid against it, rewriting its lines would break those records (a sold
// IMEI would be recreated as "available" and could be sold twice).
async function getLockReason(tx, purchaseId) {
  const purchase = await tx.purchase.findUnique({
    where: { id: purchaseId },
    include: {
      purchaseReturns: { select: { dnNumber: true, status: true } },
      paymentItems: { include: { payment: { select: { voucherNo: true, status: true } } } },
      purchaseItems: { select: { returnedQty: true, imeis: { select: { status: true, trackingNumber: true } } } },
    },
  });
  if (!purchase) throw makeError("Purchase not found", 404);
  const sold = purchase.purchaseItems.flatMap((i) => i.imeis).filter((m) => m.status !== "available");
  if (sold.length) {
    return { purchase, reason: `${sold.length} phone(s) from this purchase are already ${sold[0].status} (e.g. ${sold[0].trackingNumber})` };
  }
  const returns = purchase.purchaseReturns.filter((r) => r.status !== "CANCELLED");
  if (returns.length || purchase.purchaseItems.some((i) => Number(i.returnedQty) > 0)) {
    return { purchase, reason: `it has purchase return ${returns.map((r) => r.dnNumber).join(", ") || ""}`.trim() };
  }
  const payments = purchase.paymentItems.filter((p) => p.payment.status === "ACTIVE");
  if (payments.length) {
    return { purchase, reason: `supplier payment ${[...new Set(payments.map((p) => p.payment.voucherNo))].join(", ")} is allocated to it`, paymentsOnly: true };
  }
  return { purchase, reason: null };
}

// Generates the next purchase number *inside* the given transaction client,
// so the read-then-write is protected by the transaction. Combined with the
// unique-constraint retry in createPurchase, this avoids two concurrent
// requests being handed the same PUR-XXXX number.
async function generatePurchaseNo(tx) {
  const lastPurchase = await tx.purchase.findFirst({
    orderBy: { id: "desc" },
  });

  if (!lastPurchase || !lastPurchase.purchaseNo) {
    return "PUR-0001";
  }

  const parts = lastPurchase.purchaseNo.split("-");
  const parsed = parseInt(parts[1], 10);
  const lastNumber = Number.isNaN(parsed) ? 0 : parsed;

  return `PUR-${String(lastNumber + 1).padStart(4, "0")}`;
}

async function createPurchase(data) {
  const MAX_RETRIES = 5;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const purchaseNo = await generatePurchaseNo(tx);
        return await createPurchaseWithNo(tx, purchaseNo, data);
      });
    } catch (err) {
      // P2002 = Prisma unique constraint violation. If two requests raced
      // and generated the same purchaseNo, retry with a freshly generated one.
      const isDuplicatePurchaseNo =
        err.code === "P2002" && err.meta?.target?.includes?.("purchaseNo");
      if (!isDuplicatePurchaseNo || attempt === MAX_RETRIES - 1) {
        throw err;
      }
    }
  }
}

async function createPurchaseWithNo(tx, purchaseNo, data) {
    if (!Array.isArray(data.items) || data.items.length === 0) throw makeError("Add at least one item");
    await validateItemsImeis(tx, data.items);

    // Purchase Header

    const purchase = await tx.purchase.create({
      data: {
        purchaseNo,

        type: data.type,

        invoiceNo: data.invoiceNo,

        invoiceDate: new Date(data.invoiceDate),

        receivedDate: data.receivedDate ? new Date(data.receivedDate) : null,

        supplierId: Number(data.supplierId),

        totalItems: data.totalItems || 0,

        totalQty: data.totalQty || 0,

        grossAmount: data.grossAmount,

        discountAmount: data.discountAmount || 0,

        cgstAmount: data.cgstAmount || 0,

        sgstAmount: data.sgstAmount || 0,

        igstAmount: data.igstAmount || 0,

        otherCharges: data.otherCharges || 0,

        netAmount: data.netAmount,

        remarks: data.remarks,
      },
    });

    // ── Post to Supplier Ledger ──────────────────────────────
    // The purchase increases what we owe the supplier — a CREDIT entry.
    // This was the missing half of the ledger: supplierPayment.service.js
    // only ever posted PAYMENT/PAYMENT_REVERSAL entries (debits), so every
    // supplier's printed ledger showed payments with no corresponding
    // purchase liability, making balances look backwards (Dr. instead of
    // Cr.). Same table/shape as the payment-side entries, just credit
    // instead of debit.
    await tx.supplierLedger.create({
      data: {
        supplierId: Number(data.supplierId),
        date: new Date(data.invoiceDate),
        voucherNo: purchaseNo,
        voucherType: "PURCHASE",
        referenceId: purchase.id,
        debit: 0,
        credit: round2(data.netAmount),
        particulars: `No. ${data.invoiceNo} Rs.${round2(data.netAmount)}\nTo Purchase Account`,
        remarks: null,
      },
    });

    // Purchase Items

    for (const item of data.items) {
      const purchaseItem = await tx.purchaseItem.create({
        data: {
          purchaseId: purchase.id,

          productId: item.productId ? Number(item.productId) : undefined,

          company: item.company,

          partNo: item.partNo,

          barcode: item.barcode,

          productName: item.productName,

          brand: item.brand,

          model: item.model,

          colour: item.colour,

          qty: Number(item.qty),

          purchaseRate: Number(item.purchaseRate),

          discountPercent: Number(item.discountPercent || 0),

          discountAmount: Number(item.discountAmount || 0),

          cgstPercent: Number(item.cgstPercent || 0),

          cgstAmount: Number(item.cgstAmount || 0),

          sgstPercent: Number(item.sgstPercent || 0),

          sgstAmount: Number(item.sgstAmount || 0),

          igstPercent: Number(item.igstPercent || 0),

          igstAmount: Number(item.igstAmount || 0),

          gstPercent: Number(item.gstPercent || 0),

          hsnCode: item.hsnCode || null,

          dpAmount: Number(item.dpAmount || 0),

          salePrice: Number(item.salePrice || 0),
          salesGstPercent: Number(item.salesGstPercent || 0),

          amount: Number(item.amount),
        },
      });

      // Save IMEIs

      if (item.imeis?.length) {
        await tx.purchaseIMEI.createMany({
          data: item.imeis.map((imei) => ({
            purchaseItemId: purchaseItem.id,
            trackingType: imei.trackingType || "IMEI",
            trackingNumber: imei.trackingNumber, // trackingNumber
          })),
        });
      }

      // Stock Ledger (only if product is linked)
      if (item.productId) {
        await tx.stockLedger.create({
          data: {
            productId: Number(item.productId),
            transactionType: "PURCHASE",
            transactionNo: purchaseNo,
            qtyIn: Number(item.qty),
            qtyOut: 0,
            rate: Number(item.purchaseRate),
          },
        });
      }
    }

    return purchase;
}

// Get All Purchases
async function getAllPurchases() {
  return await prisma.purchase.findMany({
    include: {
      supplier: true,
      purchaseItems: {
        include: {
          product: true,
          imeis: true,
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });
}

// Get Purchase By ID
async function getPurchaseById(id) {
  return await prisma.purchase.findUnique({
    where: { id },

    include: {
      supplier: true,

      purchaseItems: {
        include: {
          product: true,
          imeis: true,
        },
      },
    },
  });
}

// Delete Purchase
async function deletePurchase(id) {
  return await prisma.$transaction(async (tx) => {
    const { reason } = await getLockReason(tx, id);
    if (reason) throw makeError(`Cannot delete — ${reason}.`);

    const items = await tx.purchaseItem.findMany({
      where: {
        purchaseId: id,
      },
    });

    const itemIds = items.map((item) => item.id);

    // Delete IMEIs

    await tx.purchaseIMEI.deleteMany({
      where: {
        purchaseItemId: {
          in: itemIds,
        },
      },
    });

    // Delete Purchase Items

    await tx.purchaseItem.deleteMany({
      where: {
        purchaseId: id,
      },
    });

    // Delete Stock Ledger

    const purchase = await tx.purchase.findUnique({
      where: { id },
    });

    await tx.stockLedger.deleteMany({
      where: {
        transactionNo: purchase.purchaseNo,
        transactionType: "PURCHASE",
      },
    });

    // Delete the Supplier Ledger entry this purchase posted on creation —
    // otherwise the supplier's ledger keeps a liability for a purchase
    // that no longer exists.
    await tx.supplierLedger.deleteMany({
      where: {
        voucherType: "PURCHASE",
        referenceId: id,
      },
    });

    // Delete Purchase

    await tx.purchase.delete({
      where: { id },
    });

    return true;
  });
}

// Fields of a purchase line, as saved — shared by create-new-line and update-line.
function lineData(item) {
  return {
    productId: item.productId ? Number(item.productId) : null,
    company: item.company,
    partNo: item.partNo,
    barcode: item.barcode,
    productName: item.productName,
    brand: item.brand,
    model: item.model,
    colour: item.colour,
    qty: Number(item.qty),
    purchaseRate: Number(item.purchaseRate),
    discountPercent: Number(item.discountPercent || 0),
    discountAmount: Number(item.discountAmount || 0),
    cgstPercent: Number(item.cgstPercent || 0),
    cgstAmount: Number(item.cgstAmount || 0),
    sgstPercent: Number(item.sgstPercent || 0),
    sgstAmount: Number(item.sgstAmount || 0),
    igstPercent: Number(item.igstPercent || 0),
    igstAmount: Number(item.igstAmount || 0),
    gstPercent: Number(item.gstPercent || 0),
    hsnCode: item.hsnCode || null,
    dpAmount: Number(item.dpAmount || 0),
    salePrice: Number(item.salePrice || 0),
    salesGstPercent: Number(item.salesGstPercent || 0),
    amount: Number(item.amount),
  };
}

const same = (a, b) => Math.abs(Number(a || 0) - Number(b || 0)) < 0.005;

// ── Edit a purchase in place ─────────────────────────────────
// Lines are matched by id and updated, never deleted-and-recreated, so
// IMEIs keep their status. What a sale, return or payment depends on is
// protected; everything else on the bill can still be corrected:
//   • invoice no., dates, remarks, other charges, type — always
//   • rate / discount / GST of a line — unless that line has a purchase
//     return (the debit note was valued at the old rate)
//   • add new lines, add IMEIs to a line, remove unsold IMEIs/lines
//   • NOT: remove a sold/returned IMEI, remove or change the product of a
//     line that has one, drop qty below what was returned, change the
//     supplier once returns/payments exist, or bring the bill total below
//     what has been paid + returned.
async function updatePurchase(id, data) {
  return await prisma.$transaction(async (tx) => {
    const current = await tx.purchase.findUnique({
      where: { id },
      include: {
        purchaseReturns: { select: { dnNumber: true, status: true, netAmount: true } },
        paymentItems: { include: { payment: { select: { voucherNo: true, status: true } } } },
        purchaseItems: {
          include: {
            imeis: { include: { _count: { select: { saleImeis: true, returnImeis: true } } } },
            returnItems: { include: { return: { select: { status: true, dnNumber: true } } } },
          },
        },
      },
    });
    if (!current) throw makeError("Purchase not found", 404);
    if (!Array.isArray(data.items) || data.items.length === 0) throw makeError("Add at least one item");

    const activeReturns = current.purchaseReturns.filter((r) => r.status !== "CANCELLED");
    const activePayments = current.paymentItems.filter((p) => p.payment.status === "ACTIVE");
    const returnedValue = round2(activeReturns.reduce((s, r) => s + Number(r.netAmount || 0), 0));

    if (Number(data.supplierId) !== current.supplierId && (activeReturns.length || activePayments.length)) {
      throw makeError("Supplier can't be changed — this bill already has "
        + (activePayments.length ? "a supplier payment" : "a purchase return") + " against the current supplier.");
    }
    const floor = round2(Number(current.paidAmount || 0) + returnedValue);
    if (round2(data.netAmount) < floor - 0.005) {
      throw makeError(`New total ₹${round2(data.netAmount)} is below ₹${floor} already paid/returned on this bill.`);
    }

    await validateItemsImeis(tx, data.items, id);

    // An IMEI is "fixed" once it is sold, returned or has any sale/return history.
    const isFixed = (m) => m.status !== "available" || m._count.saleImeis > 0 || m._count.returnImeis > 0;
    const existingById = new Map(current.purchaseItems.map((it) => [it.id, it]));
    const keptIds = new Set();

    const lineInfo = (it) => {
      const fixed = it.imeis.filter(isFixed);
      const activeRet = it.returnItems.filter((r) => r.return.status !== "CANCELLED");
      return { fixed, hasReturn: Number(it.returnedQty) > 0 || activeRet.length > 0, dn: activeRet[0]?.return.dnNumber };
    };

    // 1. Lines removed from the bill
    for (const it of current.purchaseItems) {
      if (data.items.some((d) => Number(d.id) === it.id)) continue;
      const { fixed, hasReturn } = lineInfo(it);
      if (fixed.length || hasReturn) {
        throw makeError(`"${it.productName}" can't be removed from this bill — `
          + (fixed.length ? `${fixed.length} of its phone(s) are already ${fixed[0].status} (e.g. ${fixed[0].trackingNumber})` : "it has a purchase return")
          + ".");
      }
    }
    for (const it of current.purchaseItems) {
      if (data.items.some((d) => Number(d.id) === it.id)) continue;
      await tx.purchaseIMEI.deleteMany({ where: { purchaseItemId: it.id } });
      await tx.purchaseItem.delete({ where: { id: it.id } });
    }

    // 2. Lines kept (updated in place) and lines added
    for (const item of data.items) {
      const ex = item.id ? existingById.get(Number(item.id)) : null;
      const label = `"${item.productName || ex?.productName || "item"}"`;

      if (!ex) {
        const created = await tx.purchaseItem.create({ data: { purchaseId: id, ...lineData(item) } });
        if (item.imeis?.length) {
          await tx.purchaseIMEI.createMany({
            data: item.imeis.map((m) => ({ purchaseItemId: created.id, trackingType: m.trackingType || "IMEI", trackingNumber: m.trackingNumber })),
          });
        }
        continue;
      }

      keptIds.add(ex.id);
      const { fixed, hasReturn, dn } = lineInfo(ex);
      const newNumbers = new Set((item.imeis || []).map((m) => m.trackingNumber));

      if ((fixed.length || hasReturn) && (Number(item.productId || 0) !== Number(ex.productId || 0))) {
        throw makeError(`${label}: product can't be changed — phones from this line are already sold/returned.`);
      }
      const removedFixed = fixed.find((m) => !newNumbers.has(m.trackingNumber));
      if (removedFixed) {
        throw makeError(`${label}: IMEI ${removedFixed.trackingNumber} is already ${removedFixed.status} — it can't be removed from the bill.`);
      }
      if (Number(item.qty) < Number(ex.returnedQty || 0)) {
        throw makeError(`${label}: qty can't go below ${ex.returnedQty} — that many were already returned to the supplier.`);
      }
      if (hasReturn && !(same(item.purchaseRate, ex.purchaseRate) && same(item.discountPercent, ex.discountPercent)
        && same(item.cgstPercent, ex.cgstPercent) && same(item.sgstPercent, ex.sgstPercent) && same(item.igstPercent, ex.igstPercent))) {
        throw makeError(`${label}: rate/discount/GST can't be changed — return ${dn || ""} was valued at the old rate. Cancel that return first.`.replace("  ", " "));
      }

      await tx.purchaseItem.update({ where: { id: ex.id }, data: lineData(item) });

      // IMEIs: drop the unsold ones that were taken off, add the new ones,
      // leave every other IMEI (and its status) exactly as it was.
      const oldNumbers = new Set(ex.imeis.map((m) => m.trackingNumber));
      const toDelete = ex.imeis.filter((m) => !newNumbers.has(m.trackingNumber)).map((m) => m.id);
      if (toDelete.length) await tx.purchaseIMEI.deleteMany({ where: { id: { in: toDelete } } });
      const toAdd = (item.imeis || []).filter((m) => !oldNumbers.has(m.trackingNumber));
      if (toAdd.length) {
        await tx.purchaseIMEI.createMany({
          data: toAdd.map((m) => ({ purchaseItemId: ex.id, trackingType: m.trackingType || "IMEI", trackingNumber: m.trackingNumber })),
        });
      }
    }

    // 3. Header
    const purchase = await tx.purchase.update({
      where: { id },
      data: {
        type: data.type,
        invoiceNo: data.invoiceNo,
        invoiceDate: new Date(data.invoiceDate),
        receivedDate: data.receivedDate ? new Date(data.receivedDate) : null,
        supplierId: Number(data.supplierId),
        totalItems: data.totalItems || 0,
        totalQty: data.totalQty || 0,
        grossAmount: Number(data.grossAmount),
        discountAmount: Number(data.discountAmount || 0),
        cgstAmount: Number(data.cgstAmount || 0),
        sgstAmount: Number(data.sgstAmount || 0),
        igstAmount: Number(data.igstAmount || 0),
        otherCharges: Number(data.otherCharges || 0),
        netAmount: Number(data.netAmount),
        remarks: data.remarks,
      },
    });

    // 4. Stock ledger — only this purchase's own PURCHASE rows are rebuilt
    //    (purchase-return rows are left alone).
    await tx.stockLedger.deleteMany({ where: { transactionNo: current.purchaseNo, transactionType: "PURCHASE" } });
    for (const item of data.items) {
      if (!item.productId) continue;
      await tx.stockLedger.create({
        data: {
          productId: Number(item.productId),
          transactionType: "PURCHASE",
          transactionNo: current.purchaseNo,
          qtyIn: Number(item.qty),
          qtyOut: 0,
          rate: Number(item.purchaseRate),
        },
      });
    }

    // 5. Supplier ledger — re-post the purchase credit with the new figures.
    await tx.supplierLedger.deleteMany({ where: { voucherType: "PURCHASE", referenceId: id } });
    await tx.supplierLedger.create({
      data: {
        supplierId: Number(data.supplierId),
        date: new Date(data.invoiceDate),
        voucherNo: current.purchaseNo,
        voucherType: "PURCHASE",
        referenceId: id,
        debit: 0,
        credit: round2(data.netAmount),
        particulars: `No. ${data.invoiceNo} Rs.${round2(data.netAmount)}\nTo Purchase Account`,
        remarks: null,
      },
    });

    return purchase;
  });
}

async function searchPurchases(query) {
  return await prisma.purchase.findMany({
    where: {
      OR: [
        {
          purchaseNo: {
            contains: query,
          },
        },

        {
          invoiceNo: {
            contains: query,
          },
        },

        {
          supplier: {
            supplierName: {
              contains: query,
            },
          },
        },
      ],
    },

    include: {
      supplier: true,
      purchaseItems: true,
    },
  });
}

module.exports = {
  createPurchase,
  getAllPurchases,
  getPurchaseById,
  updatePurchase,
  deletePurchase,
  searchPurchases,
};
