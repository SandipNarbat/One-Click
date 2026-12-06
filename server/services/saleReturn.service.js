const prisma = require("../prisma/prisma");

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// ── Credit Note Number Generator ────────────────────────────────
// Generates inside the given transaction client so the read-then-write
// is protected; combined with the retry loop in createReturn, this
// avoids two concurrent returns being handed the same CN-XXXX number.
async function generateCreditNoteNo(tx) {
  const last = await tx.saleReturn.findFirst({ orderBy: { id: "desc" } });
  if (!last || !last.creditNoteNo) return "CN-0001";

  const parsed = parseInt(last.creditNoteNo.split("-")[1], 10);
  const lastNumber = Number.isNaN(parsed) ? 0 : parsed;

  return `CN-${String(lastNumber + 1).padStart(4, "0")}`;
}

// ── Search a sale to return against ─────────────────────────────
// type: 'billNo' | 'invoiceNo' | 'customerName' | 'mobile' | 'imei' | 'barcode' | 'date'
async function searchSale(type, value) {
  const q = String(value || "").trim();
  if (!q) return [];

  const where = {
    ...(type === "billNo" || type === "invoiceNo" ? { invoiceNo: { contains: q } } : {}),
    ...(type === "customerName" ? { customerName: { contains: q } } : {}),
    ...(type === "mobile" ? { customerMobile: { contains: q } } : {}),
    ...(type === "imei" ? { saleItems: { some: { imeis: { some: { trackingNumber: { contains: q } } } } } } : {}),
    ...(type === "barcode" ? { saleItems: { some: { barcode: { contains: q } } } } : {}),
    ...(type === "date" ? { invoiceDate: { equals: new Date(q) } } : {}),
  };

  return prisma.sale.findMany({
    where,
    include: { customer: true, saleItems: { include: { imeis: true } } },
    orderBy: { createdAt: "desc" },
    take: 25,
  });
}

// ── Returnable items for a given sale ───────────────────────────
// Returns each SaleItem with its remaining returnable quantity
// (qty - returnedQty) and, for serialized items, which specific IMEIs on
// that line are still eligible (i.e. don't already have a return record).
async function getReturnableItems(saleId) {
  const sale = await prisma.sale.findUnique({
    where: { id: saleId },
    include: {
      customer: true,
      saleItems: {
        include: {
          imeis: { include: { returnRecords: true } },
        },
      },
    },
  });
  if (!sale) throw new Error("Sale not found");

  const items = sale.saleItems.map((item) => {
    const returnableQty = round2((Number(item.qty) || 0) - (Number(item.returnedQty) || 0));
    const returnableImeis = item.imeis
      .filter((im) => im.returnRecords.length === 0)
      .map((im) => ({ id: im.id, trackingType: im.trackingType, trackingNumber: im.trackingNumber }));

    return {
      ...item,
      returnableQty,
      returnableImeis,
    };
  });

  return {
    sale: {
      id: sale.id,
      invoiceNo: sale.invoiceNo,
      invoiceDate: sale.invoiceDate,
      customerId: sale.customerId,
      customer: sale.customer,
      customerName: sale.customerName,
      customerMobile: sale.customerMobile,
      paymentType: sale.paymentType,
      grandTotal: sale.grandTotal,
      paidAmount: sale.paidAmount,
    },
    items,
  };
}

// ── A customer's sales history with returnable items ────────────
// Mirrors purchaseReturn.service.js's getSupplierItems — used when a
// cashier picks a customer rather than a specific bill number.
async function getCustomerItems(customerId) {
  const sales = await prisma.sale.findMany({
    where: { customerId },
    include: { saleItems: { include: { imeis: { include: { returnRecords: true } } } } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return sales
    .map((sale) => {
      const items = sale.saleItems
        .map((item) => {
          const returnableQty = round2((Number(item.qty) || 0) - (Number(item.returnedQty) || 0));
          if (returnableQty <= 0) return null;
          const returnableImeis = item.imeis
            .filter((im) => im.returnRecords.length === 0)
            .map((im) => ({ id: im.id, trackingType: im.trackingType, trackingNumber: im.trackingNumber }));
          return { ...item, returnableQty, returnableImeis };
        })
        .filter(Boolean);

      return items.length ? { saleId: sale.id, invoiceNo: sale.invoiceNo, invoiceDate: sale.invoiceDate, items } : null;
    })
    .filter(Boolean);
}

// ── Create Return ────────────────────────────────────────────────
async function createReturn(data) {
  if (!Array.isArray(data.items) || data.items.length === 0) {
    throw new Error("No items provided to return");
  }

  const MAX_RETRIES = 5;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const creditNoteNo = await generateCreditNoteNo(tx);
        return await createReturnWithNo(tx, creditNoteNo, data);
      });
    } catch (err) {
      const isDuplicateCn =
        err.code === "P2002" && err.meta?.target?.includes?.("creditNoteNo");
      if (!isDuplicateCn || attempt === MAX_RETRIES - 1) {
        throw err;
      }
    }
  }
}

async function createReturnWithNo(tx, creditNoteNo, data) {
  let totalGrossAmount = 0;
  let totalDiscountAmount = 0;
  let totalCgstAmount = 0;
  let totalSgstAmount = 0;
  let totalIgstAmount = 0;
  let totalNetAmount = 0;

  const processedItems = [];

  for (const item of data.items) {
    const saleItem = await tx.saleItem.findUnique({ where: { id: Number(item.saleItemId) } });
    if (!saleItem) throw new Error(`Sale item ${item.saleItemId} not found`);
    if (saleItem.saleId !== Number(data.saleId)) {
      throw new Error(`"${saleItem.itemName}" is not on this invoice`);
    }

    const returnQty = Number(item.returnQty) || 0;
    if (returnQty <= 0) throw new Error(`Enter a return quantity for "${saleItem.itemName}"`);

    const alreadyReturned = Number(saleItem.returnedQty) || 0;
    const returnable = round2((Number(saleItem.qty) || 0) - alreadyReturned);
    if (returnQty > returnable) {
      throw new Error(`"${saleItem.itemName}" — only ${returnable} returnable, requested ${returnQty}`);
    }

    // Serialized items: each unit being returned must be a specific
    // SaleIMEI belonging to THIS sale item, and not already returned.
    let saleImeiRecords = [];
    if (item.saleImeiIds?.length) {
      if (item.saleImeiIds.length !== returnQty) {
        throw new Error(`"${saleItem.itemName}" — return qty (${returnQty}) must match the number of IMEIs selected (${item.saleImeiIds.length})`);
      }
      saleImeiRecords = await tx.saleIMEI.findMany({
        where: { id: { in: item.saleImeiIds.map(Number) }, saleItemId: saleItem.id },
        include: { returnRecords: true, purchaseImei: true },
      });
      if (saleImeiRecords.length !== item.saleImeiIds.length) {
        throw new Error(`"${saleItem.itemName}" — one or more selected IMEIs don't belong to this sale item`);
      }
      const alreadyReturnedUnit = saleImeiRecords.find((im) => im.returnRecords.length > 0);
      if (alreadyReturnedUnit) {
        throw new Error(`IMEI/Serial "${alreadyReturnedUnit.trackingNumber}" has already been returned`);
      }
    }

    // ── Discount subtracted BEFORE GST — the fix Purchase Return needed
    // as a later patch, applied correctly here from the start. Uses the
    // ORIGINAL sale item's rate/discount/GST percentages, so the credit
    // note reflects exactly what the customer was actually charged.
    const grossAmount = round2(saleItem.price * returnQty);
    const discountAmount = round2(grossAmount * ((Number(saleItem.discountPercent) || 0) / 100));
    const taxableAmount = round2(grossAmount - discountAmount);
    const cgstAmount = round2(taxableAmount * ((Number(saleItem.cgstPercent) || 0) / 100));
    const sgstAmount = round2(taxableAmount * ((Number(saleItem.sgstPercent) || 0) / 100));
    const igstAmount = round2(taxableAmount * ((Number(saleItem.igstPercent) || 0) / 100));
    const netAmount = round2(taxableAmount + cgstAmount + sgstAmount + igstAmount);

    totalGrossAmount += grossAmount;
    totalDiscountAmount += discountAmount;
    totalCgstAmount += cgstAmount;
    totalSgstAmount += sgstAmount;
    totalIgstAmount += igstAmount;
    totalNetAmount += netAmount;

    processedItems.push({
      saleItem,
      returnQty,
      saleImeiRecords,
      grossAmount, discountAmount, cgstAmount, sgstAmount, igstAmount, amount: netAmount,
    });
  }

  const sale = await tx.sale.findUnique({
    where: { id: Number(data.saleId) },
    include: { saleItems: true, saleReturns: { select: { netAmount: true, status: true } } },
  });
  if (!sale) throw new Error("Sale not found");
  if (sale.status === "HOLD" || sale.status === "CANCELLED") {
    throw new Error(`Invoice ${sale.invoiceNo} is ${sale.status} — only saved invoices can be returned`);
  }

  // ── Return date (user-chosen, not the save time) ──
  const returnDate = data.returnDate ? new Date(data.returnDate) : new Date();
  if (Number.isNaN(returnDate.getTime())) throw new Error("Invalid return date");
  const invDay = new Date(sale.invoiceDate); invDay.setHours(0, 0, 0, 0);
  if (returnDate < invDay) throw new Error("Return date cannot be before the invoice date");

  // ── Rounding: credit note mirrors the invoice ─────────────────
  // The invoice total is rounded to the rupee (sale.roundOff). Line sums
  // alone give e.g. 11,999.99 against a 12,000 bill. So:
  //   • a return that clears every remaining unit = exactly what's left
  //     of the bill (grandTotal − earlier returns) — totals tie to the paisa
  //   • a partial return = rounded to the rupee, capped at what's left
  const lineTotal = round2(totalNetAmount);
  const prevReturns = round2(
    sale.saleReturns.filter((r) => r.status !== "CANCELLED").reduce((a, r) => a + Number(r.netAmount || 0), 0)
  );
  const remainingOnBill = round2(Number(sale.grandTotal) - prevReturns);

  const thisQtyBySaleItem = new Map(processedItems.map((p) => [p.saleItem.id, p.returnQty]));
  const closesInvoice = sale.saleItems.every((si) =>
    round2((Number(si.returnedQty) || 0) + (thisQtyBySaleItem.get(si.id) || 0)) >= Number(si.qty)
  );

  let netBeforePP = Math.round(lineTotal);
  if (closesInvoice && Math.abs(remainingOnBill - lineTotal) <= 1) netBeforePP = remainingOnBill;
  if (netBeforePP > remainingOnBill) netBeforePP = remainingOnBill;
  const roundOff = round2(netBeforePP - lineTotal);

  const priceProtection = round2(Number(data.priceProtection) || 0);
  const finalNetAmount = round2(netBeforePP - priceProtection);
  if (finalNetAmount <= 0) throw new Error("Return value after price protection must be more than zero");

  // ── Refund rules for Credit (pay-later) sales ──
  // While the bill still has a balance due, a return reduces what the
  // customer owes; handing them cash would pay them for goods they
  // never paid for. Cash refund is allowed only once the bill was
  // already fully paid before this return.
  const returnType = data.returnType === "CASH_REFUND" ? "CASH_REFUND" : "CREDIT_NOTE";
  const isCreditSale = sale.paymentType === "Credit";
  const paid = round2(Number(sale.paidAmount) || 0);
  const balanceBefore = round2(Number(sale.grandTotal) - prevReturns - paid);
  if (isCreditSale && returnType === "CASH_REFUND" && balanceBefore > 0.005) {
    throw new Error(
      `Invoice ${sale.invoiceNo} still has ₹${balanceBefore} due. Save this return as a Credit Note — it reduces the customer's outstanding instead of paying out cash.`
    );
  }

  // ── Return Header ──
  const saleReturn = await tx.saleReturn.create({
    data: {
      creditNoteNo,
      saleId: sale.id,
      customerId: sale.customerId || undefined,
      returnType,
      returnDate,
      reason: data.reason || "",
      notes: data.notes || null,
      priceProtection,
      roundOff,
      grossAmount: round2(totalGrossAmount),
      discountAmount: round2(totalDiscountAmount),
      cgstAmount: round2(totalCgstAmount),
      sgstAmount: round2(totalSgstAmount),
      igstAmount: round2(totalIgstAmount),
      netAmount: finalNetAmount,
    },
  });

  // ── Customer Ledger ───────────────────────────────────────────
  //   Cr customer  return value            SALE_RETURN   (always)
  //   Dr customer  cash paid back          SALE_REFUND   (cash refund only)
  // Credit sale + credit note → reduces the outstanding balance.
  // Paid-up sale + credit note → leaves a credit (advance) in the ledger.
  // Cash refund → nets to zero, but both movements stay visible.
  if (sale.customerId) {
    await tx.customerLedger.create({
      data: {
        customerId: sale.customerId,
        date: returnDate,
        voucherNo: creditNoteNo,
        voucherType: "SALE_RETURN",
        referenceId: saleReturn.id,
        debit: 0,
        credit: finalNetAmount,
        particulars: `No. ${creditNoteNo} against ${sale.invoiceNo} Rs.${finalNetAmount}\nBy Sales Return`,
        remarks: data.reason || null,
      },
    });
    if (returnType === "CASH_REFUND") {
      await tx.customerLedger.create({
        data: {
          customerId: sale.customerId,
          date: returnDate,
          voucherNo: creditNoteNo,
          voucherType: "SALE_REFUND",
          referenceId: saleReturn.id,
          debit: finalNetAmount,
          credit: 0,
          particulars: `Refund against ${creditNoteNo} Rs.${finalNetAmount}\nTo Cash`,
          remarks: null,
        },
      });
    }
  }

  // Keep the stored balance/status in step with the live figure the
  // Customer Payment page computes (grandTotal − returns − paid).
  if (isCreditSale) {
    const balanceAfter = Math.max(0, round2(Number(sale.grandTotal) - prevReturns - finalNetAmount - paid));
    await tx.sale.update({
      where: { id: sale.id },
      data: {
        balanceAmount: balanceAfter,
        paymentStatus: balanceAfter <= 0.005 ? "PAID" : paid > 0 ? "PARTIAL" : "PENDING",
      },
    });
  }

  // ── Return Items + stock reversal ──
  for (const item of processedItems) {
    const returnItem = await tx.saleReturnItem.create({
      data: {
        returnId: saleReturn.id,
        saleItemId: item.saleItem.id,
        returnQty: item.returnQty,
        price: item.saleItem.price,
        discountPercent: item.saleItem.discountPercent,
        discountAmount: item.discountAmount,
        cgstPercent: item.saleItem.cgstPercent,
        cgstAmount: item.cgstAmount,
        sgstPercent: item.saleItem.sgstPercent,
        sgstAmount: item.sgstAmount,
        igstPercent: item.saleItem.igstPercent,
        igstAmount: item.igstAmount,
        amount: item.amount,
      },
    });

    if (item.saleImeiRecords.length) {
      // Serialized: record which units came back, and flip each one's
      // PurchaseIMEI status back to "available" — the exact reverse of
      // what sale.service.js does when the item is sold.
      for (const im of item.saleImeiRecords) {
        await tx.saleReturnIMEI.create({
          data: {
            returnItemId: returnItem.id,
            saleImeiId: im.id,
            trackingType: im.trackingType,
            trackingNumber: im.trackingNumber,
          },
        });
        if (im.purchaseImeiId) {
          await tx.purchaseIMEI.update({
            where: { id: im.purchaseImeiId },
            data: { status: "available" },
          });
        }
      }
    }

    // Stock Ledger — return adds stock back (qtyIn), mirrors how
    // sale.service.js subtracts it (qtyOut) on the way out. Written for
    // every item with a productId, serialized or not, same symmetry
    // reasoning as the sale side.
    if (item.saleItem.productId) {
      await tx.stockLedger.create({
        data: {
          productId: item.saleItem.productId,
          transactionType: "SALE_RETURN",
          transactionNo: creditNoteNo,
          qtyIn: item.returnQty,
          qtyOut: 0,
          rate: item.saleItem.price,
        },
      });
    }

    // Running total on the original SaleItem — this is what
    // getReturnableItems/getCustomerItems check against to prevent
    // over-returning.
    await tx.saleItem.update({
      where: { id: item.saleItem.id },
      data: { returnedQty: { increment: item.returnQty } },
    });
  }

  return saleReturn;
}

// ── Get All Returns ──────────────────────────────────────────────
async function getAllReturns() {
  return prisma.saleReturn.findMany({
    include: {
      sale: true,
      customer: true,
      returnItems: { include: { saleItem: true, returnImeis: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

// ── Get Return By ID ─────────────────────────────────────────────
async function getReturnById(id) {
  return prisma.saleReturn.findUnique({
    where: { id },
    include: {
      sale: true,
      customer: true,
      returnItems: { include: { saleItem: true, returnImeis: true } },
    },
  });
}

// ── Printable Credit Note ────────────────────────────────────────
async function getCreditNote(id) {
  const data = await getReturnById(id);
  if (!data) throw new Error("Return not found");

  return {
    creditNoteNo: data.creditNoteNo,
    date: data.returnDate || data.createdAt,
    invoiceNo: data.sale?.invoiceNo,
    invoiceDate: data.sale?.invoiceDate,
    customerName: data.customer?.customerName || data.sale?.customerName,
    customerMobile: data.customer?.mobileNo || data.sale?.customerMobile,
    returnType: data.returnType,
    reason: data.reason,
    items: data.returnItems.map((item) => ({
      itemName: item.saleItem.itemName,
      brand: item.saleItem.brand,
      model: item.saleItem.model,
      returnQty: item.returnQty,
      price: item.price,
      discountPercent: item.discountPercent,
      discountAmount: item.discountAmount,
      cgstPercent: item.cgstPercent,
      cgstAmount: item.cgstAmount,
      sgstPercent: item.sgstPercent,
      sgstAmount: item.sgstAmount,
      igstPercent: item.igstPercent,
      igstAmount: item.igstAmount,
      amount: item.amount,
      trackingNumbers: item.returnImeis.map((i) => i.trackingNumber),
    })),
    totals: {
      grossAmount: data.grossAmount,
      discountAmount: data.discountAmount,
      cgstAmount: data.cgstAmount,
      sgstAmount: data.sgstAmount,
      igstAmount: data.igstAmount,
      priceProtection: data.priceProtection,
      roundOff: data.roundOff,
      netAmount: data.netAmount,
    },
  };
}

module.exports = {
  searchSale,
  getReturnableItems,
  getCustomerItems,
  createReturn,
  getAllReturns,
  getReturnById,
  getCreditNote,
  round2,
};
