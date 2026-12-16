const prisma = require("../prisma/prisma");

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// Payment-mode detail fields are all nullable on Sale — this just pulls
// whichever ones the frontend sent, regardless of paymentType, so callers
// don't need a big if/else per mode.
function buildPaymentFields(data) {
  return {
    cashTendered: data.cashTendered != null ? Number(data.cashTendered) : null,
    changeAmount: data.changeAmount != null ? Number(data.changeAmount) : null,

    upiNumber: data.upiNumber || null,
    upiType: data.upiType || null,
    bankName: data.bankName || null,

    chequeNo: data.chequeNo || null,
    chequeDate: data.chequeDate ? new Date(data.chequeDate) : null,
    chequeBankName: data.chequeBankName || null,

    cashCollected: data.cashCollected != null ? Number(data.cashCollected) : null,
    financeAmt: data.financeAmt != null ? Number(data.financeAmt) : null,
    financeName: data.financeName || null,
    emiType: data.emiType || null,
    docNo: data.docNo || null,
  };
}

// ── Invoice Number Generator ──────────────────────────────────
// Generates inside the given transaction client so the read-then-write is
// protected; combined with the retry loop in createSale, this avoids two
// concurrent sales being handed the same INV-XXXX number.
async function generateInvoiceNo(tx) {
  const last = await tx.sale.findFirst({ orderBy: { id: "desc" } });
  if (!last || !last.invoiceNo) return "INV-0001";

  const parsed = parseInt(last.invoiceNo.split("-")[1], 10);
  const lastNumber = Number.isNaN(parsed) ? 0 : parsed;

  return `INV-${String(lastNumber + 1).padStart(4, "0")}`;
}

// ── Stock helpers ──────────────────────────────────────────────
async function getAvailableQty(tx, productId) {
  const agg = await tx.stockLedger.aggregate({
    where: { productId },
    _sum: { qtyIn: true, qtyOut: true },
  });
  return (agg._sum.qtyIn || 0) - (agg._sum.qtyOut || 0);
}

// Looks up a scanned IMEI/Serial in PurchaseIMEI and confirms it's actually
// "available" — using the status field your schema already has for this,
// rather than a separate existence lookup. Returns the PurchaseIMEI row so
// the caller can link SaleIMEI back to it and flip its status.
async function assertImeiAvailable(tx, trackingNumber) {
  const purchaseImei = await tx.purchaseIMEI.findUnique({ where: { trackingNumber } });
  if (!purchaseImei) {
    throw new Error(`IMEI/Serial "${trackingNumber}" was not found in any purchase — cannot sell an item that was never received.`);
  }
  if (purchaseImei.status !== "available") {
    throw new Error(`IMEI/Serial "${trackingNumber}" is not available (status: ${purchaseImei.status}).`);
  }
  return purchaseImei;
}

// Validates every line item before anything is written: sufficient qty in
// stock for non-serialized items, and each IMEI/Serial is purchased +
// currently "available" for serialized items. Throws on the first problem
// found so a sale never gets partially created against stock it doesn't
// actually have. Returns a lookup of trackingNumber -> PurchaseIMEI row so
// createSaleWithNo/updateSale don't have to re-query it.
async function validateItemsAgainstStock(tx, items) {
  const purchaseImeiByTrackingNumber = {};
  // Non-serialized qty is summed per product first, so the same product on
  // two lines can't each pass the stock check against the same stock.
  const qtyByProduct = new Map(); // productId -> { qty, itemName }
  const seenImeis = new Set();

  for (const item of items) {
    const qty = Number(item.qty) || 0;
    const imeis = item.imeis || [];

    if (imeis.length > 0) {
      if (imeis.length !== qty) {
        throw new Error(`"${item.itemName}" has qty ${qty} but ${imeis.length} IMEI/Serial number(s) were scanned — they must match 1:1.`);
      }
      for (const imei of imeis) {
        if (seenImeis.has(imei.trackingNumber)) {
          throw new Error(`IMEI/Serial "${imei.trackingNumber}" appears more than once on this bill.`);
        }
        seenImeis.add(imei.trackingNumber);
        const purchaseImei = await assertImeiAvailable(tx, imei.trackingNumber);
        purchaseImeiByTrackingNumber[imei.trackingNumber] = purchaseImei;
      }
    } else if (item.productId) {
      const pid = Number(item.productId);
      const prev = qtyByProduct.get(pid) || { qty: 0, itemName: item.itemName };
      qtyByProduct.set(pid, { qty: prev.qty + qty, itemName: prev.itemName });
    }
  }

  // When updating, the previous sale's ledger rows were already deleted by
  // the caller before this runs, so `available` reflects true current stock.
  for (const [pid, { qty, itemName }] of qtyByProduct) {
    const available = await getAvailableQty(tx, pid);
    if (available < qty) {
      throw new Error(`"${itemName}" — only ${available} in stock, cannot sell ${qty}.`);
    }
  }

  return purchaseImeiByTrackingNumber;
}

// ── Customer-ledger + payment helpers ─────────────────────────
// Ledger treatment for a Credit sale (only Credit sales touch the ledger —
// Cash/UPI/Cheque/Finance are settled outside the customer account):
//   Dr Customer  grandTotal        voucherType SALE
//   Cr Customer  down payment      voucherType SALE_RECEIPT (if any)
// Later instalments are PAYMENT credits posted by customerPayment.service.
// So the ledger shows the full invoice value and ties to the sales register,
// and its closing balance equals Σ live balances on the Customer Payment grid.
const SALE_LEDGER_TYPES = ["SALE", "SALE_RECEIPT"];

async function postSaleLedger(tx, { customerId, saleId, invoiceNo, date, grandTotal, downPayment }) {
  await tx.customerLedger.create({
    data: {
      customerId,
      date,
      voucherNo: invoiceNo,
      voucherType: "SALE",
      referenceId: saleId,
      debit: round2(grandTotal),
      credit: 0,
      particulars: `No. ${invoiceNo} Rs.${round2(grandTotal)}\nTo Sales Account`,
      remarks: null,
    },
  });
  if (downPayment > 0) {
    await tx.customerLedger.create({
      data: {
        customerId,
        date,
        voucherNo: invoiceNo,
        voucherType: "SALE_RECEIPT",
        referenceId: saleId,
        debit: 0,
        credit: round2(downPayment),
        particulars: `Down payment against ${invoiceNo}\nBy Cash`,
        remarks: null,
      },
    });
  }
}

async function deleteSaleLedger(tx, saleId) {
  // Filtered by voucherType: PAYMENT rows use the payment's id as
  // referenceId, which can numerically equal a sale id.
  await tx.customerLedger.deleteMany({
    where: { referenceId: saleId, voucherType: { in: SALE_LEDGER_TYPES } },
  });
}

// Instalments actually collected against this sale through Customer
// Payment — read from ACTIVE payment allocations, the authoritative source,
// rather than inferred from paidAmount − cashCollected.
async function getActiveInstalments(tx, saleId) {
  const payments = await tx.customerPayment.findMany({
    where: { status: "ACTIVE", items: { some: { saleId } } },
    include: { items: true },
  });
  return round2(
    payments
      .flatMap((p) => p.items)
      .filter((i) => i.saleId === saleId)
      .reduce((a, i) => a + Number(i.allocatedAmount || 0), 0)
  );
}

// Sale returns hang off this sale's items; editing/deleting the sale
// would delete those items out from under them.
async function assertNoActiveReturns(tx, saleId, action) {
  const count = await tx.saleReturn.count({
    where: { saleId, status: { not: "CANCELLED" } },
  });
  if (count > 0) {
    throw new Error(`Cannot ${action} — this sale has ${count} sales return(s). Cancel the return(s) first.`);
  }
  // DOA Replacement moves the bill's IMEI line to the replacement phone;
  // editing/deleting the bill would recreate the lines and break that link.
  const doa = await tx.doaReplacement.findFirst({
    where: { saleId, status: { in: ["RECEIVED", "REPLACED"] } },
    select: { memoNo: true },
  });
  if (doa) {
    throw new Error(`Cannot ${action} — this sale has DOA case ${doa.memoNo}. Close or cancel the DOA case first.`);
  }
}

// ── Counter customer → Customer master ─────────────────────────
// Every saved bill must carry a 10-digit mobile. A customer is identified
// by mobile + name together, so a family sharing one phone stays separate:
//   • same mobile + same name (case, spaces, dots, Mr/Mrs ignored) → reuse
//   • same mobile + different name → new customer on that number
//   • new mobile → new customer (next CUST-xxxx code)
// Existing details are never overwritten — only blank fields are filled.
// Drafts (HOLD) are not real bills: they create no customer.
function normalizeMobile(v) {
  let d = String(v || "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d;
}
const isValidMobile = (m) => /^[6-9]\d{9}$/.test(m);
const isWalkIn = (name) => !name || /^walk[\s-]*in/i.test(name);

// "Mr. AMAN  Gupta" → "aman gupta"
function normalizeName(v) {
  return String(v || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(mr|mrs|ms|miss|dr|shri|smt|kum)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function nextCustomerCode(tx) {
  const rows = await tx.customer.findMany({ select: { customerId: true } });
  let max = 0;
  for (const r of rows) {
    const m = /^CUST-(\d+)$/.exec(String(r.customerId || ""));
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `CUST-${String(max + 1).padStart(4, "0")}`;
}

async function findCustomersByMobile(tx, mobile) {
  // Stored numbers may contain spaces, dashes or +91 ("+91 98747 41524"),
  // so narrow by the last 4 digits (always written together) and compare
  // the cleaned numbers here.
  const tail = mobile.slice(-4);
  const candidates = await tx.customer.findMany({
    where: { OR: [{ mobileNo: { contains: tail } }, { contactNo: { contains: tail } }] },
    orderBy: { id: "asc" },
  });
  return candidates.filter(
    (c) => normalizeMobile(c.mobileNo) === mobile || normalizeMobile(c.contactNo) === mobile
  );
}

// Fill only the customer's blank fields from what was typed on the bill
async function fillBlankCustomerFields(tx, customer, info) {
  const data = {};
  if (!customer.mobileNo && info.mobile) data.mobileNo = info.mobile;
  if (!customer.email && info.email) data.email = info.email;
  if (!customer.address && info.address) data.address = info.address;
  if (!customer.gstTin && info.gstTin) data.gstTin = info.gstTin;
  if (Object.keys(data).length) await tx.customer.update({ where: { id: customer.id }, data });
}

/**
 * Works out which customer a bill belongs to, creating one if needed.
 * Mutates data.customerId / customerName / customerMobile to the resolved
 * values and returns { customerId, created, code }.
 */
async function resolveCustomer(tx, data) {
  const isDraft = (data.status || "SAVED") === "HOLD";
  const name = String(data.customerName || "").trim();
  const mobile = normalizeMobile(data.customerMobile);
  const info = {
    mobile: isValidMobile(mobile) ? mobile : "",
    email: String(data.customerEmail || "").trim(),
    address: String(data.deliveryAddress || "").trim(),
    gstTin: String(data.customerGstNo || "").trim().toUpperCase(),
  };

  if (!isDraft) {
    if (!mobile) throw new Error("Customer mobile number is required");
    if (!isValidMobile(mobile)) throw new Error(`"${data.customerMobile}" is not a valid 10-digit mobile number`);
  }
  if (mobile && isValidMobile(mobile)) data.customerMobile = mobile;

  // 1. Picked from the customer list
  if (data.customerId) {
    const picked = await tx.customer.findUnique({ where: { id: Number(data.customerId) } });
    if (!picked) throw new Error("Selected customer no longer exists — pick them again");
    if (!isDraft) await fillBlankCustomerFields(tx, picked, info);
    data.customerId = picked.id;
    return { customerId: picked.id, created: false, code: picked.customerId };
  }

  // Drafts and walk-ins don't create or link customers
  if (isDraft || !info.mobile) return { customerId: null, created: false, code: null };

  const onThisNumber = await findCustomersByMobile(tx, info.mobile);

  // 2a. No real name typed: only safe if exactly one customer has this number
  if (isWalkIn(name)) {
    if (onThisNumber.length === 1) {
      const only = onThisNumber[0];
      data.customerId = only.id;
      data.customerName = only.customerName;
      return { customerId: only.id, created: false, code: only.customerId };
    }
    if (onThisNumber.length > 1) {
      throw new Error(`This mobile belongs to ${onThisNumber.map((c) => c.customerName).join(", ")} — enter or pick the customer's name`);
    }
    throw new Error("Enter the customer's name — this mobile number is new");
  }

  // 2b. Same mobile + same name → existing customer
  const wanted = normalizeName(name);
  const same = onThisNumber.find((c) => normalizeName(c.customerName) === wanted);
  if (same) {
    await fillBlankCustomerFields(tx, same, info);
    data.customerId = same.id;
    return { customerId: same.id, created: false, code: same.customerId };
  }

  // 3. New mobile, or a different person on a known mobile → new customer
  const code = await nextCustomerCode(tx);
  const created = await tx.customer.create({
    data: {
      customerId: code,
      customerName: name,
      mobileNo: info.mobile,
      email: info.email || null,
      address: info.address || null,
      gstTin: info.gstTin || null,
    },
  });
  data.customerId = created.id;
  return { customerId: created.id, created: true, code };
}

async function createSale(data) {
  const MAX_RETRIES = 5;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const invoiceNo = await generateInvoiceNo(tx);
        return await createSaleWithNo(tx, invoiceNo, data);
      });
    } catch (err) {
      // P2002 = Prisma unique constraint violation. If two requests raced
      // and generated the same invoiceNo, retry with a freshly generated one.
      const target = String(err.meta?.target || "");
      const isDuplicateInvoiceNo =
        err.code === "P2002" && (target.includes("invoiceNo") || target.includes("customerId"));
      if (!isDuplicateInvoiceNo || attempt === MAX_RETRIES - 1) {
        throw err;
      }
    }
  }
}

async function createSaleWithNo(tx, invoiceNo, data) {
  if (!Array.isArray(data.items) || data.items.length === 0) {
    throw new Error("No items provided for this sale");
  }

  const purchaseImeiByTrackingNumber = await validateItemsAgainstStock(tx, data.items);

  const customerResult = await resolveCustomer(tx, data);

  // ── Payment tracking ──────────────────────────────────────────
  // Only "Credit" sales actually owe the SHOP anything — Cash/UPI/Cheque
  // settle at the counter, and Finance is owed by the finance company
  // (tracked entirely separately via financeAmt/financeReceivedAmt), not
  // the customer. So only Credit sales get a real paidAmount/balance
  // split; everything else is treated as paid in full immediately.
  const grandTotal = round2(data.grandTotal);
  const isCredit = data.paymentType === "Credit";
  const paidAmount = isCredit ? round2(Number(data.cashCollected) || 0) : grandTotal;

  // A Credit sale must have a customer to collect from, and the down
  // payment can't exceed the bill.
  if (isCredit && !data.customerId) {
    throw new Error("Credit sale needs a customer selected — a walk-in customer can't owe a balance.");
  }
  if (paidAmount > grandTotal) {
    throw new Error(`Down payment ₹${paidAmount} is more than the bill total ₹${grandTotal}.`);
  }

  const balanceAmount = round2(grandTotal - paidAmount);
  const paymentStatus = balanceAmount <= 0 ? "PAID" : (paidAmount > 0 ? "PARTIAL" : "PENDING");

  // Sale Header
  const sale = await tx.sale.create({
    data: {
      invoiceNo,
      invoiceDate: new Date(data.invoiceDate),
      saleType: data.saleType || "Retail",
      paymentType: data.paymentType || "Cash",
      customerId: data.customerId ? Number(data.customerId) : undefined,
      customerName: data.customerName || "Walk-in Customer",
      customerMobile: data.customerMobile || null,
      salesPersonId: data.salesPersonId ? Number(data.salesPersonId) : undefined,
      referenceNo: data.referenceNo || null,
      ...buildPaymentFields(data),
      orderNo: data.orderNo || null,
      dueDate: data.dueDate ? new Date(data.dueDate) : null,
      transport: data.transport || null,
      vehicleNo: data.vehicleNo || null,
      lrAwbNo: data.lrAwbNo || null,
      ewayBillNo: data.ewayBillNo || null,
      priceList: data.priceList || 'Default',
      deliveryAddress: data.deliveryAddress || null,
      notes: data.notes || null,
      totalItems: data.items.length,
      totalQty: data.totalQty || 0,
      subTotal: data.subTotal || 0,
      discountAmount: data.discountAmount || 0,
      taxableAmount: data.taxableAmount || 0,
      cgstAmount: data.cgstAmount || 0,
      sgstAmount: data.sgstAmount || 0,
      igstAmount: data.igstAmount || 0,
      roundOff: data.roundOff || 0,
      grandTotal,
      paidAmount,
      balanceAmount,
      paymentStatus,
      status: data.status || "SAVED",
    },
  });

  // ── Post to Customer Ledger (Credit sales only) ───────────────
  if (isCredit && sale.customerId) {
    await postSaleLedger(tx, {
      customerId: sale.customerId,
      saleId: sale.id,
      invoiceNo,
      date: new Date(data.invoiceDate),
      grandTotal,
      downPayment: paidAmount,
    });
  }

  await createSaleItems(tx, sale.id, invoiceNo, data.items, purchaseImeiByTrackingNumber);

  return {
    ...sale,
    newCustomer: customerResult.created ? { id: customerResult.customerId, customerId: customerResult.code, customerName: sale.customerName } : null,
  };
}

// Shared by create + update: writes SaleItem rows, SaleIMEI rows (flipping
// the linked PurchaseIMEI to "sold"), and StockLedger qtyOut rows for
// non-serialized items.
async function createSaleItems(tx, saleId, invoiceNo, items, purchaseImeiByTrackingNumber) {
  for (const item of items) {
    const saleItem = await tx.saleItem.create({
      data: {
        saleId,
        productId: item.productId ? Number(item.productId) : undefined,
        barcode: item.barcode || null,
        itemName: item.itemName,
        brand: item.brand || null,
        model: item.model || null,
        hsnCode: item.hsnCode || null,
        colour: item.colour || item.color || null,
        purchasePrice: item.purchasePrice != null ? Number(item.purchasePrice) : null,
        purchasePriceInclTax: item.purchasePriceInclTax != null ? Number(item.purchasePriceInclTax) : null,
        unit: item.unit || "Nos",
        qty: Number(item.qty),
        price: Number(item.price),
        discountPercent: Number(item.discountPercent || 0),
        discountAmount: Number(item.discountAmount || 0),
        taxType: item.taxType || "GST",
        cgstPercent: Number(item.cgstPercent || 0),
        cgstAmount: Number(item.cgstAmount || 0),
        sgstPercent: Number(item.sgstPercent || 0),
        sgstAmount: Number(item.sgstAmount || 0),
        igstPercent: Number(item.igstPercent || 0),
        igstAmount: Number(item.igstAmount || 0),
        amount: Number(item.amount),
      },
    });

    if (item.imeis?.length) {
      for (const imei of item.imeis) {
        const purchaseImei = purchaseImeiByTrackingNumber[imei.trackingNumber];

        await tx.saleIMEI.create({
          data: {
            saleItemId: saleItem.id,
            purchaseImeiId: purchaseImei?.id,
            trackingType: imei.trackingType || "IMEI",
            trackingNumber: imei.trackingNumber,
          },
        });

        // Flip the unit to "sold" so it can never be sold twice.
        if (purchaseImei) {
          await tx.purchaseIMEI.update({
            where: { id: purchaseImei.id },
            data: { status: "sold" },
          });
        }
      }
    }

    // Stock Ledger — sale reduces stock (qtyOut), mirrors how
    // purchase.service.js adds stock (qtyIn) on the way in. Written for
    // every item with a productId, serialized or not — PurchaseIMEI.status
    // tracks *which specific unit* is sold, StockLedger tracks the
    // *running quantity* for reports/dashboards. Both need to move
    // together, same as the purchase side already does.
    if (item.productId) {
      await tx.stockLedger.create({
        data: {
          productId: Number(item.productId),
          transactionType: "SALE",
          transactionNo: invoiceNo,
          qtyIn: 0,
          qtyOut: Number(item.qty),
          rate: Number(item.price),
        },
      });
    }
  }
}

// Get All Sales
async function getAllSales() {
  return await prisma.sale.findMany({
    include: {
      customer: true,
      salesPerson: true,
      saleItems: {
        include: { product: true, imeis: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

// Get Sale By ID
async function getSaleById(id) {
  return await prisma.sale.findUnique({
    where: { id },
    include: {
      customer: true,
      salesPerson: true,
      saleItems: {
        include: { product: true, imeis: true },
      },
    },
  });
}

// Update Sale
async function updateSale(id, data) {
  if (!Array.isArray(data.items) || data.items.length === 0) {
    throw new Error("No items provided for this sale");
  }

  return await prisma.$transaction(async (tx) => {
    const existingSale = await tx.sale.findUnique({ where: { id } });
    if (!existingSale) throw new Error("Sale not found");

    await assertNoActiveReturns(tx, id, "edit");

    // Release everything this sale previously held — return each sold
    // IMEI to "available" and delete the old qty-based stock ledger rows —
    // before validating the new item list against availability.
    const existingItems = await tx.saleItem.findMany({
      where: { saleId: id },
      include: { imeis: true },
    });
    const existingItemIds = existingItems.map((item) => item.id);
    const existingPurchaseImeiIds = existingItems
      .flatMap((item) => item.imeis)
      .map((imei) => imei.purchaseImeiId)
      .filter(Boolean);

    if (existingPurchaseImeiIds.length) {
      await tx.purchaseIMEI.updateMany({
        where: { id: { in: existingPurchaseImeiIds } },
        data: { status: "available" },
      });
    }

    await tx.saleIMEI.deleteMany({ where: { saleItemId: { in: existingItemIds } } });
    await tx.saleItem.deleteMany({ where: { saleId: id } });
    // Filter by type too — a purchase/return row can share the same number
    // (e.g. a supplier invoice also numbered INV-0012).
    await tx.stockLedger.deleteMany({
      where: { transactionNo: existingSale.invoiceNo, transactionType: "SALE" },
    });

    const purchaseImeiByTrackingNumber = await validateItemsAgainstStock(tx, data.items);

    // ── Payment tracking on edit ──────────────────────────────────
    // paidAmount on a Credit sale = down payment (from the form) +
    // instalments collected via Customer Payment (from ACTIVE allocations).
    //   • instalments are preserved exactly — never wiped by the form
    //   • non-Credit sales are paid in full, whatever they were before
    //   • Credit -> non-Credit, or a customer change, is refused once
    //     instalments exist (those PAYMENT entries belong to that
    //     customer and this credit sale)
    //   • an edit that brings the total below what's been collected is
    //     refused — that's a sales return / credit note, not an edit
    data.status = data.status || existingSale.status;
    await resolveCustomer(tx, data);

    const grandTotal = round2(data.grandTotal);
    const isCredit = data.paymentType === "Credit";
    const instalments = await getActiveInstalments(tx, id);
    const newCustomerId = data.customerId ? Number(data.customerId) : existingSale.customerId;

    if (isCredit && !newCustomerId) {
      throw new Error("Credit sale needs a customer selected — a walk-in customer can't owe a balance.");
    }

    if (instalments > 0 && !isCredit) {
      throw new Error(
        `₹${instalments} has already been collected via Customer Payment. Cancel those payments before changing this sale from Credit to ${data.paymentType || "Cash"}.`
      );
    }

    if (instalments > 0 && newCustomerId !== existingSale.customerId) {
      throw new Error(
        `₹${instalments} has already been collected from the current customer. Cancel those payments before changing the customer on this sale.`
      );
    }

    const downPayment = isCredit ? round2(Number(data.cashCollected) || 0) : 0;
    const paidAmount = isCredit ? round2(downPayment + instalments) : grandTotal;

    if (paidAmount > grandTotal) {
      throw new Error(
        `New total ₹${grandTotal} is below ₹${paidAmount} already collected. Record a sales return / credit note instead of editing the bill down.`
      );
    }

    const balanceAmount = round2(grandTotal - paidAmount);
    const paymentStatus = balanceAmount <= 0 ? "PAID" : (paidAmount > 0 ? "PARTIAL" : "PENDING");

    // Update the sale header
    const sale = await tx.sale.update({
      where: { id },
      data: {
        invoiceDate: new Date(data.invoiceDate),
        saleType: data.saleType || "Retail",
        paymentType: data.paymentType || "Cash",
        customerId: data.customerId ? Number(data.customerId) : undefined,
        customerName: data.customerName || "Walk-in Customer",
        customerMobile: data.customerMobile || null,
        salesPersonId: data.salesPersonId ? Number(data.salesPersonId) : undefined,
        referenceNo: data.referenceNo || null,
        ...buildPaymentFields(data),
        orderNo: data.orderNo || null,
        dueDate: data.dueDate ? new Date(data.dueDate) : null,
        transport: data.transport || null,
        vehicleNo: data.vehicleNo || null,
        lrAwbNo: data.lrAwbNo || null,
        ewayBillNo: data.ewayBillNo || null,
        priceList: data.priceList || 'Default',
        deliveryAddress: data.deliveryAddress || null,
        notes: data.notes || null,
        totalItems: data.items.length,
        totalQty: data.totalQty || 0,
        subTotal: data.subTotal || 0,
        discountAmount: data.discountAmount || 0,
        taxableAmount: data.taxableAmount || 0,
        cgstAmount: data.cgstAmount || 0,
        sgstAmount: data.sgstAmount || 0,
        igstAmount: data.igstAmount || 0,
        roundOff: data.roundOff || 0,
        grandTotal,
        paidAmount,
        balanceAmount,
        paymentStatus,
        status: data.status || existingSale.status,
      },
    });

    // Re-sync this sale's own ledger rows (SALE debit + SALE_RECEIPT
    // down-payment credit). PAYMENT / PAYMENT_REVERSAL rows posted by
    // customerPayment.service are untouched.
    await deleteSaleLedger(tx, id);
    if (isCredit && sale.customerId) {
      await postSaleLedger(tx, {
        customerId: sale.customerId,
        saleId: id,
        invoiceNo: existingSale.invoiceNo,
        date: new Date(data.invoiceDate),
        grandTotal,
        downPayment,
      });
    }

    await createSaleItems(tx, id, existingSale.invoiceNo, data.items, purchaseImeiByTrackingNumber);

    return sale;
  });
}

// Delete Sale
async function deleteSale(id) {
  return await prisma.$transaction(async (tx) => {
    const sale = await tx.sale.findUnique({ where: { id } });
    if (!sale) throw new Error("Sale not found");

    await assertNoActiveReturns(tx, id, "delete");

    // Any Customer Payment allocation — ACTIVE or CANCELLED — still points
    // at this sale (payment items keep saleId), so the sale can't be removed
    // without breaking those vouchers. Cancelled vouchers stay on record by
    // design (soft cancel), so a sale that was ever paid against stays too.
    const linkedPayments = await tx.customerPayment.findMany({
      where: { items: { some: { saleId: id } } },
      select: { voucherNo: true, status: true },
    });
    if (linkedPayments.length > 0) {
      const list = linkedPayments.map((p) => `${p.voucherNo} (${p.status})`).join(", ");
      throw new Error(
        `Cannot delete — Customer Payment voucher(s) ${list} are allocated to this sale. Mark the sale CANCELLED instead.`
      );
    }

    await deleteSaleLedger(tx, id);

    const items = await tx.saleItem.findMany({
      where: { saleId: id },
      include: { imeis: true },
    });
    const itemIds = items.map((item) => item.id);
    const purchaseImeiIds = items
      .flatMap((item) => item.imeis)
      .map((imei) => imei.purchaseImeiId)
      .filter(Boolean);

    // Release every sold IMEI back to available stock.
    if (purchaseImeiIds.length) {
      await tx.purchaseIMEI.updateMany({
        where: { id: { in: purchaseImeiIds } },
        data: { status: "available" },
      });
    }

    await tx.saleIMEI.deleteMany({ where: { saleItemId: { in: itemIds } } });
    await tx.saleItem.deleteMany({ where: { saleId: id } });

    // Releases quantity-based stock back to available too.
    await tx.stockLedger.deleteMany({
      where: { transactionNo: sale.invoiceNo, transactionType: "SALE" },
    });

    await tx.sale.delete({ where: { id } });

    return true;
  });
}

async function searchSales(query) {
  return await prisma.sale.findMany({
    where: {
      OR: [
        { invoiceNo: { contains: query } },
        { referenceNo: { contains: query } },
        { customerName: { contains: query } },
        { customerMobile: { contains: query } },
        { saleItems: { some: { barcode: { contains: query } } } },
        { saleItems: { some: { model: { contains: query } } } },
      ],
    },
    include: {
      customer: true,
      salesPerson: true,
      saleItems: true,
    },
    orderBy: { createdAt: "desc" },
  });
}

// ── Scan-to-add lookup ──────────────────────────────────────────
// Looks up a scanned barcode/IMEI against real stock data for the Sales
// Entry scan flow. Tries an exact IMEI/Serial match first (must still be
// "available"); falls back to the most recent purchase batch carrying
// that barcode for non-serialized items. Returns null if nothing matches.
async function lookupItemByCode(code) {
  const trimmed = String(code || "").trim();
  if (!trimmed) return null;

  const purchaseImei = await prisma.purchaseIMEI.findUnique({
    where: { trackingNumber: trimmed },
    include: { purchaseItem: true },
  });
  if (purchaseImei && purchaseImei.status === "available") {
    const pi = purchaseImei.purchaseItem;
    // Price drops / increases on this IMEI (Price Adjustment). The purchase
    // bill is never edited, so the current cost = bill rate + these changes.
    const adj = await prisma.priceAdjustmentItem.aggregate({
      where: { purchaseImeiId: purchaseImei.id, adjustment: { status: "POSTED" } },
      _sum: { costChange: true, costChangeInclTax: true },
    });
    const costChange = Number(adj._sum.costChange || 0);
    const costChangeInclTax = Number(adj._sum.costChangeInclTax || 0);
    return {
      matchType: "imei",
      productId: pi.productId,
      itemName: pi.productName,
      brand: pi.brand,
      model: pi.model,
      hsnCode: pi.hsnCode,
      colour: pi.colour,
      barcode: pi.barcode,
      suggestedPrice: pi.salePrice || pi.purchaseRate,
      lastPurchaseRate: round2(Number(pi.purchaseRate) + costChange),
      lastPurchaseRateInclTax: pi.dpAmount != null ? round2(Number(pi.dpAmount) + costChangeInclTax) : pi.dpAmount,
      gstPercent: (Number(pi.cgstPercent) || 0) + (Number(pi.sgstPercent) || 0) + (Number(pi.igstPercent) || 0),
      trackingType: purchaseImei.trackingType,
      trackingNumber: purchaseImei.trackingNumber,
    };
  }

  const purchaseItem = await prisma.purchaseItem.findFirst({
    where: { barcode: trimmed },
    orderBy: { id: "desc" },
  });
  if (purchaseItem) {
    return {
      matchType: "barcode",
      productId: purchaseItem.productId,
      itemName: purchaseItem.productName,
      brand: purchaseItem.brand,
      model: purchaseItem.model,
      hsnCode: purchaseItem.hsnCode,
      colour: purchaseItem.colour,
      barcode: purchaseItem.barcode,
      suggestedPrice: purchaseItem.salePrice || purchaseItem.purchaseRate,
      lastPurchaseRate: purchaseItem.purchaseRate,
      lastPurchaseRateInclTax: purchaseItem.dpAmount,
      gstPercent: (Number(purchaseItem.cgstPercent) || 0) + (Number(purchaseItem.sgstPercent) || 0) + (Number(purchaseItem.igstPercent) || 0),
      trackingType: "NONE",
      trackingNumber: "",
    };
  }

  return null;
}

// ── Live stock / margin snapshot ────────────────────────────────
// Shown in Sales Entry the moment a product is picked: how much is
// available, what it last cost (for margin display), and which specific
// IMEIs/Serials are currently sellable.
async function getProductStockInfo(productId) {
  const pid = Number(productId);

  const agg = await prisma.stockLedger.aggregate({
    where: { productId: pid },
    _sum: { qtyIn: true, qtyOut: true },
  });
  const availableQty = (agg._sum.qtyIn || 0) - (agg._sum.qtyOut || 0);

  const lastPurchaseItem = await prisma.purchaseItem.findFirst({
    where: { productId: pid },
    orderBy: { id: "desc" },
  });

  const availableImeis = await prisma.purchaseIMEI.findMany({
    where: { status: "available", purchaseItem: { productId: pid } },
    take: 25,
    orderBy: { id: "desc" },
  });

  return {
    availableQty,
    lastPurchaseRate: lastPurchaseItem?.purchaseRate || 0,
    lastPurchaseRateInclTax: lastPurchaseItem?.dpAmount || 0,
    availableImeis: availableImeis.map((i) => ({
      trackingType: i.trackingType,
      trackingNumber: i.trackingNumber,
    })),
  };
}

module.exports = {
  createSale,
  getAllSales,
  getSaleById,
  updateSale,
  deleteSale,
  searchSales,
  lookupItemByCode,
  getProductStockInfo,
  round2,
};