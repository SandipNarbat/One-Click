const prisma = require("../prisma/prisma");

/**
 * paymentReminder.service.js
 * ---------------------------------------------------------
 * Read-mostly. Every amount comes live from the same data Customer
 * Payment and Finance Status use — nothing is typed in twice. The only
 * thing this module stores is the follow-up log (PaymentFollowUp).
 *
 *   Customer dues : Credit bills, balance = bill − returns − paid
 *   Finance dues  : Finance bills, balance = financeAmt − financeReceivedAmt
 * ---------------------------------------------------------
 */ 

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const MS_PER_DAY = 1000 * 60 * 60 * 24;

function makeError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function endOfDay(d) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}
// Whole days from `from` to `to` (negative = still in the future)
function dayDiff(from, to) {
  return Math.round((startOfDay(to) - startOfDay(from)) / MS_PER_DAY);
}

const LIVE_SALE = { status: { notIn: ["HOLD", "CANCELLED"] } };
const CHANNELS = ["WHATSAPP", "CALL", "VISIT", "OTHER"];

async function getCompanyName() {
  const company = await prisma.company.findFirst({ select: { name: true } });
  return company?.name || "";
}

// Latest follow-up per key, from a list sorted newest first
function latestBy(list, keyFn) {
  const map = new Map();
  for (const f of list) {
    const k = keyFn(f);
    if (!map.has(k)) map.set(k, f);
  }
  return map;
}

// =========================================================
// TAB 1 — CUSTOMER DUES
// filter: OVERDUE | DUE_SOON (next 7 days) | FOLLOW_UP (next follow-up
//         today or earlier) | ALL
// q:      matches customer name, mobile or invoice no.
// =========================================================
async function getCustomerDues({ filter = "OVERDUE", q = "" } = {}) {
  const today = startOfDay(new Date());

  const sales = await prisma.sale.findMany({
    where: { ...LIVE_SALE, paymentType: "Credit", customerId: { not: null } },
    include: {
      customer: true,
      saleReturns: { select: { netAmount: true, status: true } },
    },
    orderBy: { invoiceDate: "asc" },
  });

  const open = sales
    .map((s) => {
      const returns = round2(
        s.saleReturns.filter((r) => r.status !== "CANCELLED").reduce((a, r) => a + Number(r.netAmount || 0), 0)
      );
      const balance = round2(Number(s.grandTotal) - returns - Number(s.paidAmount || 0));
      return { s, balance };
    })
    .filter((x) => x.balance > 0.005);

  const saleIds = open.map((x) => x.s.id);

  const [paymentItems, followUps, companyName] = await Promise.all([
    saleIds.length
      ? prisma.customerPaymentItem.findMany({
          where: { saleId: { in: saleIds }, payment: { status: "ACTIVE" } },
          include: { payment: { select: { paymentDate: true } } },
        })
      : [],
    saleIds.length
      ? prisma.paymentFollowUp.findMany({
          where: { kind: "CUSTOMER", saleId: { in: saleIds } },
          orderBy: [{ followUpDate: "desc" }, { id: "desc" }],
        })
      : [],
    getCompanyName(),
  ]);

  const lastPaymentBySale = new Map();
  for (const it of paymentItems) {
    const d = it.payment.paymentDate;
    const prev = lastPaymentBySale.get(it.saleId);
    if (!prev || d > prev) lastPaymentBySale.set(it.saleId, d);
  }
  const lastFollowUpBySale = latestBy(followUps, (f) => f.saleId);

  let rows = open.map(({ s, balance }) => {
    // No due date entered → treat the bill as due on its invoice date
    const dueDate = s.dueDate || s.invoiceDate;
    const daysOverdue = dayDiff(dueDate, today); // >0 overdue, <=0 not yet
    const f = lastFollowUpBySale.get(s.id);
    return {
      saleId: s.id,
      invoiceNo: s.invoiceNo,
      invoiceDate: s.invoiceDate,
      dueDate,
      dueDateSet: !!s.dueDate,
      daysOverdue,
      invoiceTotal: round2(s.grandTotal),
      balance,
      customer: {
        id: s.customer.id,
        customerId: s.customer.customerId,
        customerName: s.customer.customerName,
        mobileNo: s.customer.mobileNo || s.customerMobile || "",
      },
      lastPaymentDate: lastPaymentBySale.get(s.id) || null,
      lastFollowUp: f
        ? { date: f.followUpDate, channel: f.channel, note: f.note, nextFollowUpDate: f.nextFollowUpDate }
        : null,
    };
  });

  const endToday = endOfDay(today);
  const isFollowUpDue = (r) => r.lastFollowUp?.nextFollowUpDate && new Date(r.lastFollowUp.nextFollowUpDate) <= endToday;

  // Summary is over ALL open bills, before the filter
  const summary = {
    totalDue: round2(rows.reduce((a, r) => a + r.balance, 0)),
    bills: rows.length,
    overdueCount: rows.filter((r) => r.daysOverdue > 0).length,
    overdueAmount: round2(rows.filter((r) => r.daysOverdue > 0).reduce((a, r) => a + r.balance, 0)),
    dueSoonCount: rows.filter((r) => r.daysOverdue <= 0 && r.daysOverdue >= -7).length,
    dueSoonAmount: round2(rows.filter((r) => r.daysOverdue <= 0 && r.daysOverdue >= -7).reduce((a, r) => a + r.balance, 0)),
    followUpsDue: rows.filter(isFollowUpDue).length,
  };

  if (filter === "OVERDUE") rows = rows.filter((r) => r.daysOverdue > 0);
  else if (filter === "DUE_SOON") rows = rows.filter((r) => r.daysOverdue <= 0 && r.daysOverdue >= -7);
  else if (filter === "FOLLOW_UP") rows = rows.filter(isFollowUpDue);

  const needle = String(q || "").trim().toLowerCase();
  if (needle) {
    rows = rows.filter(
      (r) =>
        r.customer.customerName.toLowerCase().includes(needle) ||
        String(r.customer.mobileNo).includes(needle) ||
        r.invoiceNo.toLowerCase().includes(needle)
    );
  }

  // Most overdue first, then biggest balance
  rows.sort((a, b) => b.daysOverdue - a.daysOverdue || b.balance - a.balance);

  return { companyName, summary, rows };
}

// =========================================================
// TAB 2 — FINANCE COMPANY DUES (grouped by company)
// =========================================================
async function getFinanceDues() {
  const today = startOfDay(new Date());

  const sales = await prisma.sale.findMany({
    where: { ...LIVE_SALE, paymentType: "Finance" },
    include: {
      saleReturns: { select: { netAmount: true, status: true } },
      financeReceipts: { select: { receiptDate: true } },
    },
    orderBy: { invoiceDate: "asc" },
  });

  const groups = new Map(); // KEY -> group
  for (const s of sales) {
    const financed = round2(Number(s.financeAmt) || 0);
    const received = round2(Number(s.financeReceivedAmt) || 0);
    const balance = round2(financed - received);
    if (balance <= 0.005) continue;

    const name = String(s.financeName || "").trim() || "(No finance name)";
    const key = name.toUpperCase();
    if (!groups.has(key)) {
      groups.set(key, { financeName: name, bills: [], totalDue: 0, oldestDays: 0, lastReceiptDate: null });
    }
    const g = groups.get(key);
    const daysPending = dayDiff(s.invoiceDate, today);
    const returnedAmount = round2(
      s.saleReturns.filter((r) => r.status !== "CANCELLED").reduce((a, r) => a + Number(r.netAmount || 0), 0)
    );
    g.bills.push({
      saleId: s.id,
      invoiceNo: s.invoiceNo,
      invoiceDate: s.invoiceDate,
      customerName: s.customerName,
      docNo: s.docNo,
      financeAmt: financed,
      received,
      balance,
      daysPending,
      returnedAmount,
    });
    g.totalDue = round2(g.totalDue + balance);
    g.oldestDays = Math.max(g.oldestDays, daysPending);
    for (const r of s.financeReceipts) {
      if (!g.lastReceiptDate || r.receiptDate > g.lastReceiptDate) g.lastReceiptDate = r.receiptDate;
    }
  }

  const list = [...groups.values()];
  const followUps = list.length
    ? await prisma.paymentFollowUp.findMany({
        where: { kind: "FINANCE" },
        orderBy: [{ followUpDate: "desc" }, { id: "desc" }],
      })
    : [];
  const lastByName = latestBy(followUps, (f) => String(f.financeName || "").trim().toUpperCase());

  for (const g of list) {
    const f = lastByName.get(g.financeName.toUpperCase());
    g.lastFollowUp = f
      ? { date: f.followUpDate, channel: f.channel, note: f.note, nextFollowUpDate: f.nextFollowUpDate }
      : null;
    g.bills.sort((a, b) => b.daysPending - a.daysPending);
  }
  list.sort((a, b) => b.totalDue - a.totalDue);

  return {
    summary: {
      companies: list.length,
      bills: list.reduce((a, g) => a + g.bills.length, 0),
      totalDue: round2(list.reduce((a, g) => a + g.totalDue, 0)),
    },
    companies: list,
  };
}

// =========================================================
// FOLLOW-UP LOG
// =========================================================
async function addFollowUp(input = {}) {
  const kind = String(input.kind || "").toUpperCase();
  const channel = String(input.channel || "").toUpperCase();
  const note = input.note ? String(input.note).trim() : null;
  const next = input.nextFollowUpDate ? new Date(input.nextFollowUpDate) : null;

  if (!["CUSTOMER", "FINANCE"].includes(kind)) throw makeError("kind must be CUSTOMER or FINANCE");
  if (!CHANNELS.includes(channel)) throw makeError(`Channel must be one of: ${CHANNELS.join(", ")}`);
  if (next && Number.isNaN(next.getTime())) throw makeError("Invalid next follow-up date");
  if (next && next < startOfDay(new Date())) throw makeError("Next follow-up date cannot be in the past");
  if (note && note.length > 300) throw makeError("Note is too long (max 300 characters)");

  if (kind === "CUSTOMER") {
    const sale = await prisma.sale.findUnique({ where: { id: Number(input.saleId) } });
    if (!sale) throw makeError("Sale not found", 404);
    if (!sale.customerId) throw makeError("This bill has no customer attached");
    return prisma.paymentFollowUp.create({
      data: { kind, saleId: sale.id, customerId: sale.customerId, channel, note, nextFollowUpDate: next },
    });
  }

  const financeName = String(input.financeName || "").trim();
  if (!financeName) throw makeError("Finance company name is required");
  return prisma.paymentFollowUp.create({
    data: { kind, financeName, channel, note, nextFollowUpDate: next },
  });
}

async function getFollowUps({ saleId, financeName } = {}) {
  if (saleId) {
    return prisma.paymentFollowUp.findMany({
      where: { kind: "CUSTOMER", saleId: Number(saleId) },
      orderBy: [{ followUpDate: "desc" }, { id: "desc" }],
    });
  }
  if (financeName) {
    const key = String(financeName).trim().toUpperCase();
    const all = await prisma.paymentFollowUp.findMany({
      where: { kind: "FINANCE" },
      orderBy: [{ followUpDate: "desc" }, { id: "desc" }],
    });
    return all.filter((f) => String(f.financeName || "").trim().toUpperCase() === key);
  }
  throw makeError("Give saleId or financeName");
}

module.exports = {
  getCustomerDues,
  getFinanceDues,
  addFollowUp,
  getFollowUps,
};