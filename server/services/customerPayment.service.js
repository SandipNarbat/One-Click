const prisma = require("../prisma/prisma");

/**
 * customerPayment.service.js
 * ---------------------------------------------------------
 * Mirrors supplierPayment.service.js, flipped direction (money IN
 * from customers instead of OUT to suppliers), with one deliberate
 * difference: split payments are supported from day one here.
 *
 * Bank details on a split are stored as free text (bankName) — the
 * schema has no BankAccount master table.
 * ---------------------------------------------------------
 */

function makeError(message, statusCode = 400, code = "BAD_REQUEST") {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

// =========================================================
// MONEY HELPERS
// =========================================================
const EPSILON = 0.005;
function round2(v) {
  return Math.round((Number(v) + Number.EPSILON) * 100) / 100;
}
function sumMoney(values) {
  return round2(values.reduce((a, v) => a + Number(v || 0), 0));
}
function gt(a, b) {
  return round2(a) - round2(b) > EPSILON;
}
function lt(a, b) {
  return round2(b) - round2(a) > EPSILON;
}
function eq(a, b) {
  return Math.abs(round2(a) - round2(b)) <= EPSILON;
}
function lte(a, b) {
  return lt(a, b) || eq(a, b);
}

// =========================================================
// VOUCHER NUMBER (CR-YYMM-0001 — Customer Receipt)
// =========================================================
async function generateVoucherNo(tx, paymentDate) {
  const date = paymentDate instanceof Date ? paymentDate : new Date(paymentDate);
  if (Number.isNaN(date.getTime())) {
    throw makeError("Invalid payment date supplied for voucher generation", 400, "INVALID_DATE");
  }
  const yy = String(date.getFullYear()).slice(-2);
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const prefix = `CR-${yy}${mm}`;

  const sequence = await tx.voucherSequence.upsert({
    where: { prefix },
    create: { prefix, lastNumber: 1 },
    update: { lastNumber: { increment: 1 } },
  });
  return `${prefix}-${String(sequence.lastNumber).padStart(4, "0")}`;
}

// =========================================================
// PAYMENT SPLIT VALIDATION
// =========================================================
const VALID_MODES = ["CASH", "UPI", "BANK", "CHEQUE", "CARD"];

function validatePaymentSplits(payments, totalAmount) {
  if (!payments || payments.length === 0) {
    throw makeError("At least one payment split (mode + amount) is required.", 400, "PAYMENT_SPLIT_REQUIRED");
  }
  for (const split of payments) {
    if (!split.mode || !VALID_MODES.includes(split.mode)) {
      throw makeError(`Invalid payment mode. Must be one of: ${VALID_MODES.join(", ")}`, 400, "INVALID_PAYMENT_MODE");
    }
    if (lte(split.amount, 0)) {
      throw makeError("Each payment split amount must be greater than zero.", 400, "ZERO_SPLIT_AMOUNT");
    }
    if (split.mode !== "CASH") {
      if (!split.bankName || !split.transactionNo) {
        throw makeError(
          `Bank name and transaction number are required for a ${split.mode} split.`,
          400,
          "BANK_DETAILS_REQUIRED"
        );
      }
    }
  }
  const splitTotal = sumMoney(payments.map((p) => p.amount));
  if (!eq(splitTotal, totalAmount)) {
    throw makeError(
      `Payment splits (${splitTotal}) must add up exactly to the payment amount (${totalAmount}).`,
      400,
      "SPLIT_TOTAL_MISMATCH"
    );
  }
}

function buildSplitCreateData(payments) {
  return payments.map((p) => ({
    mode: p.mode,
    amount: round2(p.amount),
    bankName: p.mode === "CASH" ? null : p.bankName || null,
    transactionNo: p.mode === "CASH" ? null : p.transactionNo || null,
    referenceNo: p.mode === "CASH" ? null : p.referenceNo || null,
    transactionDate: p.mode === "CASH" ? null : p.transactionDate ? new Date(p.transactionDate) : null,
  }));
}

// =========================================================
// LIVE BALANCE (accounts for Sale Return, same pattern as Purchase)
// =========================================================
const SALE_WITH_LIVE_BALANCE_INCLUDE = {
  saleReturns: { select: { netAmount: true, status: true } },
};

function computeReturnsTotal(sale) {
  const returns = sale.saleReturns || [];
  return sumMoney(returns.filter((r) => r.status !== "CANCELLED").map((r) => r.netAmount));
}
function computeLiveBalance(sale) {
  const returnsTotal = computeReturnsTotal(sale);
  return round2(sale.grandTotal - returnsTotal - sale.paidAmount);
}
function computeLiveStatus(sale) {
  const liveBalance = computeLiveBalance(sale);
  if (lte(liveBalance, 0)) return "PAID";
  if (sale.paidAmount > 0) return "PARTIAL";
  return "PENDING";
}

// =========================================================
// CUSTOMER SEARCH
// =========================================================
async function searchCustomers(query) {
  if (!query) throw makeError("Search query is required", 400, "QUERY_REQUIRED");
  return prisma.customer.findMany({
    where: {
      OR: [
        { customerName: { contains: query } },
        { customerId: { contains: query } },
        { mobileNo: { contains: query } },
        { gstTin: { contains: query } },
      ],
    },
    take: 20,
  });
}

// =========================================================
// OUTSTANDING SUMMARY (on customer select)
// =========================================================
const MS_PER_DAY = 1000 * 60 * 60 * 24;
function daysBetween(from, to = new Date()) {
  return Math.max(0, Math.floor((to.getTime() - new Date(from).getTime()) / MS_PER_DAY));
}

async function getCustomerOutstandingSummary(customerId) {
  const customer = await prisma.customer.findUnique({ where: { id: customerId } });
  if (!customer) throw makeError("Customer not found", 404, "CUSTOMER_NOT_FOUND");

  const sales = await prisma.sale.findMany({
    where: { customerId, status: { not: "CANCELLED" } },
    include: SALE_WITH_LIVE_BALANCE_INCLUDE,
  });

  const outstanding = sales.filter((s) => computeLiveStatus(s) !== "PAID");
  const totalOutstanding = sumMoney(outstanding.map((s) => computeLiveBalance(s)));

  const ageing = { "0-30": 0, "31-60": 0, "61-90": 0, "90+": 0 };
  for (const s of outstanding) {
    const age = daysBetween(s.invoiceDate);
    const bucket = age <= 30 ? "0-30" : age <= 60 ? "31-60" : age <= 90 ? "61-90" : "90+";
    ageing[bucket] = round2(ageing[bucket] + computeLiveBalance(s));
  }

  const payments = await prisma.customerPayment.findMany({
    where: { customerId, status: "ACTIVE" },
    orderBy: { paymentDate: "desc" },
  });
  const lastPayment = payments[0];

  return {
    customer,
    totalOutstanding,
    totalPendingBills: outstanding.length,
    lastPaymentDate: lastPayment ? lastPayment.paymentDate : null,
    ageing,
  };
}

// =========================================================
// SALE GRID (Outstanding Only / Fully Paid / All)
// =========================================================
async function getSaleGrid(customerId, filter = "OUTSTANDING_ONLY") {
  const customer = await prisma.customer.findUnique({ where: { id: customerId } });
  if (!customer) throw makeError("Customer not found", 404, "CUSTOMER_NOT_FOUND");

  const sales = await prisma.sale.findMany({
    where: { customerId, status: { not: "CANCELLED" } },
    include: SALE_WITH_LIVE_BALANCE_INCLUDE,
    orderBy: { invoiceDate: "asc" },
  });

  const rows = sales.map((s) => ({
    id: s.id,
    invoiceNumber: s.invoiceNo,
    invoiceDate: s.invoiceDate,
    daysPending: computeLiveStatus(s) === "PAID" ? 0 : daysBetween(s.invoiceDate),
    invoiceAmount: round2(s.grandTotal),
    paidAmount: round2(s.paidAmount),
    balanceAmount: computeLiveBalance(s),
    status: computeLiveStatus(s),
  }));

  if (filter === "OUTSTANDING_ONLY") return rows.filter((r) => r.status !== "PAID");
  if (filter === "FULLY_PAID") return rows.filter((r) => r.status === "PAID");
  return rows;
}

// =========================================================
// AUTO ALLOCATE — FIFO across oldest outstanding invoices first,
// capped at each invoice's live balance.
// =========================================================
async function calculateAutoAllocation(customerId, paymentAmount) {
  if (lte(paymentAmount, 0)) {
    throw makeError("Payment amount must be greater than zero.", 400, "INVALID_AMOUNT");
  }

  const sales = await prisma.sale.findMany({
    where: { customerId, status: { not: "CANCELLED" } },
    include: SALE_WITH_LIVE_BALANCE_INCLUDE,
    orderBy: { invoiceDate: "asc" }, // oldest first — FIFO
  });

  const outstanding = sales.filter((s) => computeLiveStatus(s) !== "PAID");

  let remaining = round2(paymentAmount);
  const allocations = [];

  for (const sale of outstanding) {
    const liveBalance = computeLiveBalance(sale);
    if (remaining <= 0) {
      allocations.push({ saleId: sale.id, invoiceNumber: sale.invoiceNo, allocatedAmount: 0 });
      continue;
    }
    const allocated = remaining >= liveBalance ? liveBalance : remaining;
    allocations.push({ saleId: sale.id, invoiceNumber: sale.invoiceNo, allocatedAmount: round2(allocated) });
    remaining = round2(remaining - allocated);
  }

  return { allocations, unallocatedAmount: remaining };
}

const MAX_VOUCHER_RETRY = 3;

async function createPayment(input) {
  return runWithRetry(input);
}
async function runWithRetry(input, attempt = 1) {
  try {
    return await prisma.$transaction((tx) => executePaymentCreation(tx, input));
  } catch (err) {
    if (err && err.code === "P2002" && attempt < MAX_VOUCHER_RETRY) {
      return runWithRetry(input, attempt + 1);
    }
    throw err;
  }
}

function buildPaymentParticulars(items, saleMap,payments=[]) {
  const lines = items.map((i) => `No. ${saleMap.get(i.saleId).invoiceNo} Rs.${round2(i.allocatedAmount)}`);
  const modes = [...new Set(payments.map((p) => (p.mode === "CASH" ? "Cash" : "Bank")))];
  lines.push(`By ${modes.join(" / ") || "Cash"}`);
  return lines.join("\n");
}
function buildReversalParticulars(voucherNo) {
  return `Reversal of receipt ${voucherNo}`;
}

async function executePaymentCreation(tx, input) {
  const { customerId, paymentDate, remarks, totalAmount, items, payments } = input;

  if (!customerId) throw makeError("Cannot save payment without a valid customer.", 400, "CUSTOMER_REQUIRED");
  if (!paymentDate) throw makeError("Payment date is required.", 400, "DATE_REQUIRED");
  if (!items || items.length === 0) throw makeError("Cannot save payment without selecting at least one invoice.", 400, "INVOICE_REQUIRED");
  if (lte(totalAmount, 0)) throw makeError("Payment amount must be greater than zero.", 400, "ZERO_PAYMENT");
  for (const item of items) {
    if (!item.saleId || lte(item.allocatedAmount, 0)) {
      throw makeError("Allocated amount cannot be zero or negative.", 400, "ZERO_ALLOCATION");
    }
  }
  validatePaymentSplits(payments, totalAmount);

  const customer = await tx.customer.findUnique({ where: { id: customerId } });
  if (!customer) throw makeError("Cannot save payment without a valid customer.", 400, "CUSTOMER_REQUIRED");

  const allocatedTotal = sumMoney(items.map((i) => i.allocatedAmount));
  if (!eq(allocatedTotal, totalAmount)) {
    throw makeError(
      `Total allocated amount (${allocatedTotal}) must equal the payment amount (${totalAmount}).`,
      400,
      "ALLOCATION_TOTAL_MISMATCH"
    );
  }

  const saleIds = items.map((i) => i.saleId);
  const sales = await tx.sale.findMany({ where: { id: { in: saleIds } }, include: SALE_WITH_LIVE_BALANCE_INCLUDE });
  if (sales.length !== saleIds.length) throw makeError("One or more selected invoices were not found.", 404, "INVOICE_NOT_FOUND");
  const saleMap = new Map(sales.map((s) => [s.id, s]));

  for (const item of items) {
    const sale = saleMap.get(item.saleId);
    if (sale.customerId !== customerId) {
      throw makeError(`Invoice ${sale.invoiceNo} does not belong to the selected customer.`, 400, "CUSTOMER_MISMATCH");
    }
    if (sale.status === "CANCELLED") {
      throw makeError(`Invoice ${sale.invoiceNo} is cancelled and cannot be paid.`, 400, "SALE_NOT_PAYABLE");
    }
    const liveBalance = computeLiveBalance(sale);
    if (lte(liveBalance, 0)) {
      throw makeError(`Invoice ${sale.invoiceNo} is already fully paid.`, 409, "INVOICE_ALREADY_PAID");
    }
    if (gt(item.allocatedAmount, liveBalance)) {
      throw makeError(
        `Cannot allocate ${item.allocatedAmount} against invoice ${sale.invoiceNo} — balance is only ${liveBalance}.`,
        400,
        "AMOUNT_EXCEEDS_BALANCE"
      );
    }
  }

  const voucherNo = await generateVoucherNo(tx, paymentDate);

  const payment = await tx.customerPayment.create({
    data: {
      voucherNo,
      paymentDate: new Date(paymentDate),
      customerId,
      remarks: remarks || null,
      totalAmount: round2(totalAmount),
      status: "ACTIVE",
      items: { create: items.map((i) => ({ saleId: i.saleId, allocatedAmount: round2(i.allocatedAmount) })) },
      splits: { create: buildSplitCreateData(payments) },
    },
    include: { items: true, splits: true },
  });

  for (const item of items) {
    const sale = saleMap.get(item.saleId);
    const newPaidAmount = round2(sale.paidAmount + item.allocatedAmount);
    const returnsTotal = computeReturnsTotal(sale);
    const newBalanceAmount = round2(sale.grandTotal - returnsTotal - newPaidAmount);
    const newStatus = lte(newBalanceAmount, 0) ? "PAID" : "PARTIAL";

    await tx.sale.update({
      where: { id: sale.id },
      data: { paidAmount: newPaidAmount, balanceAmount: newBalanceAmount, paymentStatus: newStatus },
    });
  }

  await tx.customerLedger.create({
    data: {
      customerId,
      date: new Date(paymentDate),
      voucherNo,
      voucherType: "PAYMENT",
      referenceId: payment.id,
      debit: 0,
      credit: round2(totalAmount),
      particulars: buildPaymentParticulars(items, saleMap,payments),
      remarks: remarks || null,
    },
  });

  return payment;
}

// =========================================================
// READ OPERATIONS
// =========================================================
async function listPayments({ page = 1, limit = 20, customerId, fromDate, toDate, status }) {
  const where = {};
  if (customerId) where.customerId = Number(customerId);
  if (status) where.status = status;
  if (fromDate || toDate) {
    where.paymentDate = {};
    if (fromDate) where.paymentDate.gte = new Date(fromDate);
    if (toDate) where.paymentDate.lte = endOfDay(toDate);
  }
  const p = Number(page) || 1;
  const l = Number(limit) || 20;

  const [total, records] = await prisma.$transaction([
    prisma.customerPayment.count({ where }),
    prisma.customerPayment.findMany({
      where,
      include: { customer: true, items: { include: { sale: true } }, splits: true },
      orderBy: { paymentDate: "desc" },
      skip: (p - 1) * l,
      take: l,
    }),
  ]);
  return { records, pagination: { page: p, limit: l, total, totalPages: Math.ceil(total / l) } };
}

async function getPaymentById(id) {
  const payment = await prisma.customerPayment.findUnique({
    where: { id },
    include: { customer: true, items: { include: { sale: true } }, splits: true },
  });
  if (!payment) throw makeError("Customer payment not found", 404, "PAYMENT_NOT_FOUND");
  return payment;
}

async function getPrintData(id) {
  const payment = await getPaymentById(id);
  return {
    voucherNo: payment.voucherNo,
    paymentDate: payment.paymentDate,
    customer: { name: payment.customer.customerName, gstTin: payment.customer.gstTin, address: payment.customer.address },
    remarks: payment.remarks,
    status: payment.status,
    payments: payment.splits.map((s) => ({
      mode: s.mode,
      amount: round2(s.amount),
      bankName: s.bankName || null,
      transactionNo: s.transactionNo,
      referenceNo: s.referenceNo,
      transactionDate: s.transactionDate,
    })),
    items: payment.items.map((i) => ({
      invoiceNumber: i.sale.invoiceNo,
      invoiceDate: i.sale.invoiceDate,
      invoiceAmount: round2(i.sale.grandTotal),
      allocatedAmount: round2(i.allocatedAmount),
    })),
    totalAmount: round2(payment.totalAmount),
  };
}

// =========================================================
// CUSTOMER LEDGER (computed opening balance + running balance)
// =========================================================
// A bare date like "2026-11-30" means midnight at the START of that day;
// push it to the end of the day so entries stamped later that day
// (e.g. payment cancellations) are included.
function endOfDay(value) {
  const d = new Date(value);
  d.setHours(23, 59, 59, 999);
  return d;
}

async function getCustomerLedger(customerId, range = {}) {
  const customer = await prisma.customer.findUnique({ where: { id: customerId } });
  if (!customer) throw makeError("Customer not found", 404, "CUSTOMER_NOT_FOUND");

  const fromDate = range.fromDate ? new Date(range.fromDate) : null;
  const toDate = range.toDate ? endOfDay(range.toDate) : new Date();

  let openingBalance = 0;
  if (fromDate) {
    const priorAgg = await prisma.customerLedger.aggregate({
      where: { customerId, date: { lt: fromDate } },
      _sum: { debit: true, credit: true },
    });
    openingBalance = round2((priorAgg._sum.debit || 0) - (priorAgg._sum.credit || 0));
  }

  const entries = await prisma.customerLedger.findMany({
    where: { customerId, date: { ...(fromDate ? { gte: fromDate } : {}), lte: toDate } },
    orderBy: [{ date: "asc" }, { id: "asc" }],
  });

  let balance = openingBalance;
  const entriesWithBalance = entries.map((e) => {
    balance = round2(balance + e.debit - e.credit);
    return {
      date: e.date,
      voucherNo: e.voucherNo,
      voucherType: e.voucherType,
      particulars: e.particulars || "To Sale Account",
      debit: round2(e.debit),
      credit: round2(e.credit),
      balance,
    };
  });

  const totalDebit = sumMoney(entries.map((e) => e.debit));
  const totalCredit = sumMoney(entries.map((e) => e.credit));

  return {
    customer: { id: customer.id, name: customer.customerName, gstTin: customer.gstTin },
    fromDate: fromDate || null,
    toDate,
    openingBalance,
    entries: entriesWithBalance,
    totals: { debit: totalDebit, credit: totalCredit },
    closingBalance: entriesWithBalance.length ? entriesWithBalance[entriesWithBalance.length - 1].balance : openingBalance,
  };
}

// =========================================================
// CANCEL PAYMENT (soft cancel/reversal — never a hard delete)
// =========================================================
async function cancelPayment(id, cancelReason) {
  if (!cancelReason) throw makeError("A cancel reason is required.", 400, "REASON_REQUIRED");

  return prisma.$transaction(async (tx) => {
    const payment = await tx.customerPayment.findUnique({
      where: { id },
      include: { items: { include: { sale: { include: SALE_WITH_LIVE_BALANCE_INCLUDE } } } },
    });
    if (!payment) throw makeError("Customer payment not found", 404, "PAYMENT_NOT_FOUND");
    if (payment.status === "CANCELLED") throw makeError("This payment has already been cancelled.", 409, "ALREADY_CANCELLED");

    for (const item of payment.items) {
      const sale = item.sale;
      const restoredPaid = round2(sale.paidAmount - item.allocatedAmount);
      const returnsTotal = computeReturnsTotal(sale);
      const restoredBalance = round2(sale.grandTotal - returnsTotal - restoredPaid);
      const restoredStatus = lte(restoredBalance, 0) ? "PAID" : restoredPaid > 0 ? "PARTIAL" : "PENDING";

      await tx.sale.update({
        where: { id: sale.id },
        data: { paidAmount: restoredPaid, balanceAmount: restoredBalance, paymentStatus: restoredStatus },
      });
    }

    await tx.customerLedger.create({
      data: {
        customerId: payment.customerId,
        date: new Date(),
        voucherNo: payment.voucherNo,
        voucherType: "PAYMENT_REVERSAL",
        referenceId: payment.id,
        debit: round2(payment.totalAmount),
        credit: 0,
        particulars: buildReversalParticulars(payment.voucherNo),
        remarks: cancelReason,
      },
    });

    return tx.customerPayment.update({
      where: { id },
      data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason },
    });
  });
}

module.exports = {
  searchCustomers,
  getCustomerOutstandingSummary,
  getSaleGrid,
  calculateAutoAllocation,
  createPayment,
  listPayments,
  getPaymentById,
  getPrintData,
  getCustomerLedger,
  cancelPayment,
};
