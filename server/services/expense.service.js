// server/services/expense.service.js
// ---------------------------------------------------------------------------
// Expense Manager — STANDALONE. Records shop expenses (tea, petrol, courier…)
// for the owner's own tracking. It posts nothing to ledgers, stock or the
// ERP's accounts, and nothing else reads from it.
//
// Dates are whole days. A day is stored at local noon, so it never slips to
// the previous/next day because of time zones.
// Week = the 7 days ending on the selected date. Month / year = calendar.
// ---------------------------------------------------------------------------
const prisma = require('../prisma/prisma');

const MODES = ['CASH', 'UPI', 'BANK', 'CARD'];
const DEFAULT_CATEGORIES = [
  ['Tea & Snacks', 50], ['Petrol', 200], ['Courier', 100], ['Parking', 20],
  ['Cleaning', 200], ['Stationery', 100], ['Mobile Recharge', 299], ['Others', null],
];

const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
const sum = (list) => round2(list.reduce((a, x) => a + Number(x.amount || 0), 0));

function makeError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

// "YYYY-MM-DD" → local day boundaries
function parseIsoDay(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ''));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}
const startOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
const endOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
const noonOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0);
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const inRange = (e, from, to) => e.expenseDate >= from && e.expenseDate <= to;

// =========================================================================
// CATEGORIES
// =========================================================================
async function getCategories({ all = false } = {}) {
  const count = await prisma.expenseCategory.count();
  if (count === 0) {
    // first use: a sensible starting set the owner can rename or hide
    for (let i = 0; i < DEFAULT_CATEGORIES.length; i++) {
      const [name, defaultAmount] = DEFAULT_CATEGORIES[i];
      await prisma.expenseCategory.create({ data: { name, defaultAmount, sortOrder: i, quickAdd: name !== 'Others' } });
    }
  }
  return prisma.expenseCategory.findMany({
    where: String(all) === 'true' ? {} : { active: true },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  });
}

function categoryData(input, partial = false) {
  const data = {};
  if (!partial || 'name' in input) {
    const name = String(input.name || '').trim();
    if (!name) throw makeError('Enter the category name');
    if (name.length > 40) throw makeError('Category name is too long (max 40 characters)');
    data.name = name;
  }
  if ('defaultAmount' in input) {
    const v = input.defaultAmount === '' || input.defaultAmount === null ? null : Number(input.defaultAmount);
    if (v !== null && !(v > 0)) throw makeError('Usual amount must be more than 0, or left empty');
    data.defaultAmount = v === null ? null : round2(v);
  }
  if ('quickAdd' in input) data.quickAdd = !!input.quickAdd;
  if ('active' in input) data.active = !!input.active;
  if ('sortOrder' in input) data.sortOrder = Number(input.sortOrder) || 0;
  return data;
}

async function createCategory(input = {}) {
  const data = categoryData(input);
  const clash = await prisma.expenseCategory.findFirst({ where: { name: data.name } });
  if (clash) throw makeError(`"${data.name}" already exists${clash.active ? '' : ' (hidden — show it again instead)'}`, 409);
  const last = await prisma.expenseCategory.findFirst({ orderBy: { sortOrder: 'desc' } });
  return prisma.expenseCategory.create({ data: { quickAdd: true, ...data, sortOrder: (last?.sortOrder ?? -1) + 1 } });
}

async function updateCategory(id, input = {}) {
  const data = categoryData(input, true);
  if (data.name) {
    const clash = await prisma.expenseCategory.findFirst({ where: { name: data.name, NOT: { id: Number(id) } } });
    if (clash) throw makeError(`"${data.name}" already exists`, 409);
  }
  try {
    return await prisma.expenseCategory.update({ where: { id: Number(id) }, data });
  } catch (e) {
    if (e.code === 'P2025') throw makeError('Category not found', 404);
    throw e;
  }
}

// =========================================================================
// EXPENSES
// =========================================================================
async function expenseData(input, partial = false) {
  const data = {};
  if (!partial || 'expenseDate' in input) {
    const d = parseIsoDay(input.expenseDate);
    if (!d) throw makeError('Choose the expense date');
    if (d > endOf(new Date())) throw makeError('Expense date can\'t be in the future');
    data.expenseDate = noonOf(d);
  }
  if (!partial || 'categoryId' in input) {
    const cat = await prisma.expenseCategory.findUnique({ where: { id: Number(input.categoryId) || 0 } });
    if (!cat) throw makeError('Choose the expense category');
    data.categoryId = cat.id;
  }
  if (!partial || 'amount' in input) {
    const a = Number(input.amount);
    if (!(a > 0)) throw makeError('Enter the amount (more than 0)');
    if (a > 10000000) throw makeError('Amount looks too large — check it');
    data.amount = round2(a);
  }
  if (!partial || 'paymentMode' in input) {
    const m = String(input.paymentMode || '').toUpperCase();
    if (!MODES.includes(m)) throw makeError('Choose how it was paid: Cash, UPI, Bank or Card');
    data.paymentMode = m;
  }
  if ('description' in input) {
    const t = String(input.description || '').trim();
    if (t.length > 200) throw makeError('Description is too long (max 200 characters)');
    data.description = t || null;
  }
  return data;
}

async function createExpense(input = {}) {
  const data = await expenseData(input);
  return prisma.expense.create({ data, include: { category: true } });
}

async function updateExpense(id, input = {}) {
  const data = await expenseData(input, true);
  const exp = await prisma.expense.findUnique({ where: { id: Number(id) } });
  if (!exp || exp.deletedAt) throw makeError('Expense not found', 404);
  return prisma.expense.update({ where: { id: exp.id }, data, include: { category: true } });
}

async function deleteExpense(id) {
  const exp = await prisma.expense.findUnique({ where: { id: Number(id) } });
  if (!exp || exp.deletedAt) throw makeError('Expense not found', 404);
  return prisma.expense.update({ where: { id: exp.id }, data: { deletedAt: new Date() } });
}

async function restoreExpense(id) {
  const exp = await prisma.expense.findUnique({ where: { id: Number(id) } });
  if (!exp) throw makeError('Expense not found', 404);
  return prisma.expense.update({ where: { id: exp.id }, data: { deletedAt: null } });
}

// =========================================================================
// DASHBOARD for one selected day
// =========================================================================
function groupBy(list, keyFn, nameFn) {
  const map = new Map();
  for (const e of list) {
    const k = keyFn(e);
    if (!map.has(k)) map.set(k, { key: k, name: nameFn(e), total: 0, count: 0 });
    const g = map.get(k);
    g.total = round2(g.total + Number(e.amount));
    g.count += 1;
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

async function getDashboard(q = {}) {
  const sel = parseIsoDay(q.date) || startOf(new Date());
  const dayFrom = startOf(sel);
  const dayTo = endOf(sel);
  const weekFrom = startOf(addDays(sel, -6));
  const monthFrom = new Date(sel.getFullYear(), sel.getMonth(), 1);
  const monthTo = endOf(new Date(sel.getFullYear(), sel.getMonth() + 1, 0));
  const prevMonthFrom = new Date(sel.getFullYear(), sel.getMonth() - 1, 1);
  const prevMonthTo = endOf(new Date(sel.getFullYear(), sel.getMonth(), 0));
  const yearFrom = new Date(sel.getFullYear(), 0, 1);
  const yearTo = endOf(new Date(sel.getFullYear(), 11, 31));
  const from = new Date(Math.min(weekFrom, yearFrom, prevMonthFrom));
  const to = new Date(Math.max(yearTo, dayTo));

  const rows = await prisma.expense.findMany({
    where: { deletedAt: null, expenseDate: { gte: from, lte: to } },
    include: { category: { select: { id: true, name: true } } },
    orderBy: [{ expenseDate: 'desc' }, { id: 'desc' }],
  });

  const day = rows.filter((e) => inRange(e, dayFrom, dayTo));
  const week = rows.filter((e) => inRange(e, weekFrom, dayTo));
  const month = rows.filter((e) => inRange(e, monthFrom, monthTo));
  const prevMonth = rows.filter((e) => inRange(e, prevMonthFrom, prevMonthTo));
  const year = rows.filter((e) => inRange(e, yearFrom, yearTo));

  const byCategory = groupBy(month, (e) => e.categoryId, (e) => e.category?.name || '—');
  const byMode = groupBy(month, (e) => e.paymentMode, (e) => e.paymentMode);
  const monthTotal = sum(month);
  const prevTotal = sum(prevMonth);

  // Simple facts for the suggestion box
  const today = startOf(new Date());
  const isCurrentMonth = today.getFullYear() === sel.getFullYear() && today.getMonth() === sel.getMonth();
  const daysCounted = isCurrentMonth ? today.getDate() : new Date(sel.getFullYear(), sel.getMonth() + 1, 0).getDate();
  const insights = [];
  if (byCategory.length) {
    const top = byCategory[0];
    insights.push({ kind: 'top', text: `${top.name} is the biggest expense this month: ₹${top.total.toLocaleString('en-IN')} (${Math.round((top.total / monthTotal) * 100)}% of the total).` });
  }
  if (prevTotal > 0 && monthTotal > 0) {
    const pct = Math.round(((monthTotal - prevTotal) / prevTotal) * 100);
    insights.push({ kind: pct > 0 ? 'up' : 'down', text: `This month is ${Math.abs(pct)}% ${pct >= 0 ? 'higher' : 'lower'} than last month (₹${prevTotal.toLocaleString('en-IN')})${isCurrentMonth ? ' so far' : ''}.` });
  }
  if (monthTotal > 0) {
    insights.push({ kind: 'avg', text: `Average spend: ₹${Math.round(monthTotal / daysCounted).toLocaleString('en-IN')} per day this month.` });
  }
  if (byMode.length && monthTotal > 0) {
    const m = byMode[0];
    insights.push({ kind: 'mode', text: `${Math.round((m.total / monthTotal) * 100)}% of this month's expenses were paid by ${m.name.toLowerCase()}.` });
  }

  const shape = (e) => ({
    id: e.id, expenseDate: e.expenseDate, categoryId: e.categoryId, category: e.category?.name || '—',
    amount: e.amount, paymentMode: e.paymentMode, description: e.description || '',
  });

  return {
    date: isoOf(sel),
    today: { total: sum(day), count: day.length },
    week: { total: sum(week), from: isoOf(weekFrom), to: isoOf(sel) },
    month: { total: monthTotal, label: sel.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) },
    year: { total: sum(year), label: `Jan – Dec ${sel.getFullYear()}` },
    byCategory: byCategory.map((g) => ({ categoryId: g.key, name: g.name, total: g.total, count: g.count })),
    byMode: byMode.map((g) => ({ mode: g.key, total: g.total, count: g.count })),
    dayByCategory: groupBy(day, (e) => e.categoryId, (e) => e.category?.name || '—').map((g) => ({ name: g.name, total: g.total, count: g.count })),
    dayExpenses: day.map(shape),
    lastMode: rows[0]?.paymentMode || 'CASH',
    insights,
  };
}

module.exports = {
  MODES, getCategories, createCategory, updateCategory,
  createExpense, updateExpense, deleteExpense, restoreExpense, getDashboard,
};
