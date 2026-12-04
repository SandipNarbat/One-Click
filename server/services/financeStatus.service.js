const prisma = require("../prisma/prisma");

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

function makeError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

// Only real, saved Finance bills — drafts (HOLD) and cancelled bills are
// not money a finance company owes you.
const FINANCE_SALE_WHERE = { paymentType: "Finance", status: { notIn: ["HOLD", "CANCELLED"] } };

const VALID_MODES = ["NEFT", "RTGS", "IMPS", "UPI", "CHEQUE", "CASH"];

// ── Finance company dropdown ─────────────────────────────────────
// Distinct names actually used on Finance bills. Trimmed and de-duplicated
// case-insensitively, so "Bajaj Finance" and "BAJAJ FINANCE " show once.
async function getFinanceNames() {
  const rows = await prisma.sale.findMany({
    where: { ...FINANCE_SALE_WHERE, financeName: { not: null } },
    select: { financeName: true },
    distinct: ["financeName"],
  });
  const seen = new Map();
  for (const r of rows) {
    const name = String(r.financeName || "").trim();
    if (name && !seen.has(name.toUpperCase())) seen.set(name.toUpperCase(), name);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/**
 * One row per ITEM; the sale's finance amount/received/balance sit on the
 * first item's row only (isPrimaryRow) so column totals never double-count.
 *
 * @param {object} opts
 * @param {string} [opts.financeName]  one finance company (case-insensitive)
 * @param {string} [opts.filter]       'ALL' | 'PENDING' | 'RECEIVED'
 * @param {string} [opts.fromDate]     invoice date from (YYYY-MM-DD)
 * @param {string} [opts.toDate]       invoice date to (YYYY-MM-DD, inclusive)
 */
async function getFinanceStatus(opts = {}) {
  const { financeName, filter = "ALL", fromDate, toDate } = opts;

  const from = fromDate ? new Date(fromDate) : null;
  const to = toDate ? new Date(toDate) : null;
  if (to) to.setHours(23, 59, 59, 999);

  const sales = await prisma.sale.findMany({
    where: {
      ...FINANCE_SALE_WHERE,
      ...(from || to
        ? { invoiceDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
        : {}),
    },
    include: {
      salesPerson: true,
      saleItems: { include: { product: true, imeis: true } },
      saleReturns: { select: { netAmount: true, status: true, creditNoteNo: true } },
      financeReceipts: { select: { receiptDate: true }, orderBy: { receiptDate: "desc" }, take: 1 },
    },
    orderBy: { invoiceDate: "desc" },
  });

  const wanted = financeName ? String(financeName).trim().toUpperCase() : null;
  const rows = [];

  for (const sale of sales) {
    if (wanted && String(sale.financeName || "").trim().toUpperCase() !== wanted) continue;

    const amount = round2(Number(sale.financeAmt) || 0);
    const received = round2(Number(sale.financeReceivedAmt) || 0);
    const balance = round2(amount - received);
    const activeReturns = sale.saleReturns.filter((r) => r.status !== "CANCELLED");
    const returnedAmount = round2(activeReturns.reduce((a, r) => a + Number(r.netAmount || 0), 0));

    const items = sale.saleItems.length ? sale.saleItems : [{}];
    items.forEach((item, idx) => {
      const isPrimaryRow = idx === 0;
      rows.push({
        saleId: sale.id,
        invoiceNo: sale.invoiceNo,
        invoiceDate: sale.invoiceDate,
        customerName: sale.customerName,
        customerMobile: sale.customerMobile,
        financeName: sale.financeName,
        docNo: sale.docNo,
        emiType: sale.emiType,
        // SalesPerson has employeeId + name (there is no `code` field)
        salesCode: sale.salesPerson ? [sale.salesPerson.employeeId, sale.salesPerson.name].filter(Boolean).join(" — ") : "",
        itemId: item.barcode || item.product?.prodCode || (item.productId ? String(item.productId) : ""),
        imei: (item.imeis || []).map((i) => i.trackingNumber).join(", "),
        prodName: item.itemName || item.product?.productName || "",
        model: item.model || "",
        brand: item.brand || "",
        isPrimaryRow,
        invoiceTotal: isPrimaryRow ? round2(sale.grandTotal) : 0,
        downPayment: isPrimaryRow ? round2(Number(sale.cashCollected) || 0) : 0,
        amount: isPrimaryRow ? amount : 0,
        received: isPrimaryRow ? received : 0,
        balance: isPrimaryRow ? balance : 0,
        lastReceiptDate: isPrimaryRow ? sale.financeReceipts[0]?.receiptDate || null : null,
        // A returned finance bill usually means the loan is cancelled with the
        // finance company — flag it so nobody keeps chasing that balance.
        returnedAmount: isPrimaryRow ? returnedAmount : 0,
        returnNotes: isPrimaryRow ? activeReturns.map((r) => r.creditNoteNo).join(", ") : "",
      });
    });
  }

  let filtered = rows;
  if (filter === "PENDING" || filter === "RECEIVED") {
    const primaryBySale = new Map(rows.filter((r) => r.isPrimaryRow).map((r) => [r.saleId, r]));
    filtered = rows.filter((r) => {
      const p = primaryBySale.get(r.saleId);
      if (!p) return false;
      return filter === "PENDING" ? p.balance > 0.005 : p.balance <= 0.005;
    });
  }

  const totals = filtered.reduce(
    (acc, r) => {
      if (!r.isPrimaryRow) return acc;
      acc.bills += 1;
      acc.amount += r.amount;
      acc.received += r.received;
      acc.balance += r.balance;
      return acc;
    },
    { bills: 0, amount: 0, received: 0, balance: 0 }
  );
  totals.amount = round2(totals.amount);
  totals.received = round2(totals.received);
  totals.balance = round2(totals.balance);

  return { rows: filtered, totals };
}

// ── Record money received from the finance company ───────────────
// Every receipt is its own record (date, mode, UTR/reference), so you can
// trace exactly when and how each bill was settled. financeReceivedAmt on
// the sale stays as the running total the report reads.
async function recordFinanceReceipt(input = {}) {
  const saleId = Number(input.saleId);
  const amt = round2(Number(input.amount));
  const mode = String(input.mode || "NEFT").toUpperCase();
  const referenceNo = String(input.referenceNo || "").trim();
  const receiptDate = input.receiptDate ? new Date(input.receiptDate) : new Date();

  if (!saleId) throw makeError("Sale is required");
  if (!amt || amt <= 0) throw makeError("Enter a valid receipt amount");
  if (!VALID_MODES.includes(mode)) throw makeError(`Mode must be one of: ${VALID_MODES.join(", ")}`);
  if (mode !== "CASH" && !referenceNo) throw makeError("Enter the UTR / cheque / reference number");
  if (Number.isNaN(receiptDate.getTime())) throw makeError("Invalid receipt date");

  return prisma.$transaction(async (tx) => {
    const sale = await tx.sale.findUnique({ where: { id: saleId } });
    if (!sale) throw makeError("Sale not found", 404);
    if (sale.paymentType !== "Finance") throw makeError("This sale was not made on Finance");

    const financed = round2(Number(sale.financeAmt) || 0);
    if (financed <= 0) {
      throw makeError(`Invoice ${sale.invoiceNo} has no finance amount entered — fix the bill in Sales Entry first`);
    }
    const invDay = new Date(sale.invoiceDate); invDay.setHours(0, 0, 0, 0);
    if (receiptDate < invDay) throw makeError("Receipt date cannot be before the invoice date");

    const already = round2(Number(sale.financeReceivedAmt) || 0);
    const due = round2(financed - already);
    if (amt > due + 0.005) {
      throw makeError(`Only ₹${due} is due from ${sale.financeName || "the finance company"} on ${sale.invoiceNo}`);
    }

    await tx.financeReceipt.create({
      data: {
        saleId,
        receiptDate,
        amount: amt,
        mode,
        referenceNo: referenceNo || null,
        remarks: input.remarks ? String(input.remarks).trim() : null,
      },
    });

    return tx.sale.update({
      where: { id: saleId },
      data: { financeReceivedAmt: round2(already + amt) },
    });
  });
}

// ── Receipt history for one bill ─────────────────────────────────
async function getFinanceReceipts(saleId) {
  const sale = await prisma.sale.findUnique({
    where: { id: Number(saleId) },
    select: { id: true, invoiceNo: true, financeName: true, financeAmt: true, financeReceivedAmt: true },
  });
  if (!sale) throw makeError("Sale not found", 404);
  const receipts = await prisma.financeReceipt.findMany({
    where: { saleId: sale.id },
    orderBy: [{ receiptDate: "asc" }, { id: "asc" }],
  });
  return { sale, receipts };
}

module.exports = {
  getFinanceNames,
  getFinanceStatus,
  recordFinanceReceipt,
  getFinanceReceipts,
};
