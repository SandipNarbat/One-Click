// server/services/doaReplacement.service.js
// ---------------------------------------------------------------------------
// DOA Replacement — customer brings back a dead phone, gets the SAME model.
//
//   receive   old phone taken back           → old IMEI status "doa", stock in
//   replace   new phone given (same model)   → new IMEI "sold", stock out,
//                                              sale's IMEI line → new phone
//   reject    service centre says not DOA    → old IMEI back to "sold", stock out
//   cancel    entered by mistake             → everything reversed
//
// One step  = receive + replace in one save (certificate already in hand).
// Two steps = receive now, replace later from the Cases list.
// The defective phone ("doa") goes back to the distributor through Purchase
// Return, which accepts "doa" IMEIs. Nothing is ever deleted.
// ---------------------------------------------------------------------------
const prisma = require('../prisma/prisma');

const DOA_WARN_DAYS = 15; // brands usually accept DOA only within a few days
const ACTIVE = ['RECEIVED', 'REPLACED'];
const LIVE_SALE = (s) => s && !['HOLD', 'CANCELLED'].includes(s.status);

const norm = (v) => String(v ?? '').trim().toLowerCase();
const clean = (v) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim());
const MS_PER_DAY = 86400000;
const daysSince = (d) => Math.floor((Date.now() - new Date(d).getTime()) / MS_PER_DAY);

function makeError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}
function parseDay(v, label) {
  if (!v) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw makeError(`Invalid ${label}`);
  return d;
}

async function nextMemoNo(tx, date) {
  const d = new Date(date);
  const prefix = `DOA-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}`;
  const seq = await tx.voucherSequence.upsert({
    where: { prefix },
    update: { lastNumber: { increment: 1 } },
    create: { prefix, lastNumber: 1 },
  });
  return `${prefix}-${String(seq.lastNumber).padStart(4, '0')}`;
}

async function log(tx, doaId, action, detail) {
  await tx.doaLog.create({ data: { doaId, action, detail: detail || null } });
}

async function stockMove(tx, purchaseItem, memoNo, type, { qtyIn = 0, qtyOut = 0 }) {
  if (!purchaseItem?.productId) return; // non-product lines have no stock ledger
  await tx.stockLedger.create({
    data: { productId: purchaseItem.productId, transactionType: type, transactionNo: memoNo, qtyIn, qtyOut, rate: purchaseItem.purchaseRate },
  });
}

// =========================================================================
// LOOKUP: the sold phone the customer brought back
// =========================================================================
async function findSoldImei(client, imei) {
  const q = String(imei || '').trim();
  if (!q) throw makeError('Scan or type the IMEI of the phone the customer brought');

  const lines = await client.saleIMEI.findMany({
    where: { trackingNumber: q },
    include: {
      returnRecords: { select: { id: true } },
      purchaseImei: { include: { purchaseItem: { include: { purchase: { select: { invoiceNo: true, supplier: { select: { supplierName: true } } } } } } } },
      saleItem: {
        include: {
          sale: {
            include: {
              customer: { select: { customerName: true, mobileNo: true } },
              salesPerson: { select: { name: true, employeeId: true } },
            },
          },
        },
      },
    },
    orderBy: { id: 'desc' },
  });
  // The customer's current phone: on a saved sale, not sales-returned
  const line = lines.find((l) => LIVE_SALE(l.saleItem?.sale) && !l.returnRecords.length);
  if (!line) {
    if (lines.length) throw makeError(`IMEI ${q} was sold but has since been returned or the bill is not saved — it can't be a DOA now`);
    throw makeError(`IMEI ${q} is not on any sale. Check the number, or whether it was sold from this shop`);
  }
  return line;
}

async function lookupOld(imei) {
  const line = await findSoldImei(prisma, imei);
  const sale = line.saleItem.sale;
  const pi = line.purchaseImei?.purchaseItem;
  const open = await prisma.doaReplacement.findFirst({
    where: { oldImei: line.trackingNumber, status: { in: ACTIVE } },
    select: { id: true, memoNo: true, status: true },
  });
  const history = await prisma.doaReplacement.findMany({
    where: { OR: [{ oldImei: line.trackingNumber }, { newImei: line.trackingNumber }] },
    select: { memoNo: true, status: true, oldImei: true, newImei: true, receivedDate: true },
    orderBy: { id: 'asc' },
  });
  const days = daysSince(sale.invoiceDate);
  return {
    saleImeiId: line.id,
    imei: line.trackingNumber,
    imeiStatus: line.purchaseImei?.status || null,
    sale: {
      id: sale.id, invoiceNo: sale.invoiceNo, invoiceDate: sale.invoiceDate, daysSinceSale: days,
      tooOld: days > DOA_WARN_DAYS, warnDays: DOA_WARN_DAYS,
      customerName: sale.customer?.customerName || sale.customerName,
      customerMobile: sale.customerMobile || sale.customer?.mobileNo || '',
      salesPerson: sale.salesPerson ? [sale.salesPerson.employeeId, sale.salesPerson.name].filter(Boolean).join(' — ') : '',
      paymentType: sale.paymentType || '',
      financeName: sale.paymentType === 'Finance' ? sale.financeName || '' : '',
      financeDocNo: sale.paymentType === 'Finance' ? sale.docNo || '' : '',
    },
    product: {
      name: line.saleItem.itemName || pi?.productName || '',
      brand: line.saleItem.brand || pi?.brand || '',
      model: line.saleItem.model || pi?.model || '',
      colour: line.saleItem.colour || pi?.colour || '',
      salePrice: line.saleItem.price,
      boughtFrom: pi?.purchase?.supplier?.supplierName || '',
      purchaseBill: pi?.purchase?.invoiceNo || '',
    },
    openCase: open || null,
    history,
  };
}

// =========================================================================
// LOOKUP: the replacement phone (must be in stock and the SAME model)
// =========================================================================
async function checkNew(client, newImei, { brand, model, oldImei }) {
  const q = String(newImei || '').trim();
  if (!q) throw makeError('Scan or type the IMEI of the replacement phone');
  if (oldImei && q === String(oldImei).trim()) throw makeError('The replacement phone must be a different phone (same IMEI scanned twice)');
  const pi = await client.purchaseIMEI.findUnique({
    where: { trackingNumber: q },
    include: { purchaseItem: { include: { purchase: { select: { invoiceNo: true, invoiceDate: true, supplier: { select: { supplierName: true } } } } } } },
  });
  if (!pi) throw makeError(`IMEI ${q} is not in stock — it was never purchased`);
  if (pi.status !== 'available') throw makeError(`IMEI ${q} can't be given: it is ${pi.status}`);
  const line = pi.purchaseItem;
  if (norm(line.model) !== norm(model) || (brand && line.brand && norm(line.brand) !== norm(brand))) {
    throw makeError(`Only the same model can be given. Customer's phone: ${[brand, model].filter(Boolean).join(' ')} — scanned phone: ${[line.brand, line.model].filter(Boolean).join(' ')}`);
  }
  return pi;
}

async function lookupNew({ imei, brand, model, oldImei, colour }) {
  const pi = await checkNew(prisma, imei, { brand, model, oldImei });
  const line = pi.purchaseItem;
  return {
    purchaseImeiId: pi.id,
    imei: pi.trackingNumber,
    productName: line.productName,
    brand: line.brand || '',
    model: line.model || '',
    colour: line.colour || '',
    colourDiffers: !!(colour && line.colour && norm(colour) !== norm(line.colour)),
    purchaseBill: line.purchase?.invoiceNo || '',
    purchaseDate: line.purchase?.invoiceDate || null,
    supplierName: line.purchase?.supplier?.supplierName || '',
  };
}

// =========================================================================
// RECEIVE (and optionally REPLACE in the same step)
// =========================================================================
async function doReplace(tx, doa, input) {
  const certNo = clean(input.certNo) || doa.certNo;
  if (!certNo) throw makeError('Enter the DOA certificate number from the service centre before giving a new phone');
  const newPi = await checkNew(tx, input.newImei, { brand: doa.brand, model: doa.model, oldImei: doa.oldImei });

  const saleImei = doa.saleImeiId ? await tx.saleIMEI.findUnique({ where: { id: doa.saleImeiId }, include: { returnRecords: { select: { id: true } } } }) : null;
  if (!saleImei || saleImei.trackingNumber !== doa.oldImei || saleImei.returnRecords.length) {
    throw makeError('The original bill line has changed since this case was opened (edited or returned). Cancel this case and start again.');
  }

  await tx.saleIMEI.update({
    where: { id: saleImei.id },
    data: { trackingNumber: newPi.trackingNumber, purchaseImeiId: newPi.id, trackingType: newPi.trackingType },
  });
  await tx.purchaseIMEI.update({ where: { id: newPi.id }, data: { status: 'sold' } });
  await stockMove(tx, newPi.purchaseItem, doa.memoNo, 'DOA_ISSUE', { qtyOut: 1 });

  const replacedDate = parseDay(input.replacedDate, 'replacement date') || new Date();
  const updated = await tx.doaReplacement.update({
    where: { id: doa.id },
    data: {
      status: 'REPLACED', newPurchaseImeiId: newPi.id, newImei: newPi.trackingNumber, replacedDate,
      certNo, certDate: parseDay(input.certDate, 'certificate date') || doa.certDate,
      serviceCentre: clean(input.serviceCentre) || doa.serviceCentre,
    },
  });
  await log(tx, doa.id, 'REPLACED', `${doa.oldImei} → ${newPi.trackingNumber} (certificate ${certNo})`);
  return updated;
}

async function create(input = {}) {
  const defect = clean(input.defect);
  if (!defect) throw makeError('Choose the defect');
  const receivedDate = parseDay(input.receivedDate, 'received date') || new Date();
  const replaceNow = !!input.newImei;

  return prisma.$transaction(async (tx) => {
    const line = await findSoldImei(tx, input.oldImei);
    if (line.purchaseImei?.status !== 'sold') {
      throw makeError(`IMEI ${line.trackingNumber} is "${line.purchaseImei?.status || 'unknown'}" in stock, not "sold" — it may already be in a DOA case`);
    }
    const open = await tx.doaReplacement.findFirst({ where: { oldImei: line.trackingNumber, status: { in: ACTIVE } } });
    if (open) throw makeError(`IMEI ${line.trackingNumber} already has DOA case ${open.memoNo}`);

    const sale = line.saleItem.sale;
    const pi = line.purchaseImei.purchaseItem;
    const memoNo = await nextMemoNo(tx, receivedDate);
    const isFinance = sale.paymentType === 'Finance';

    const doa = await tx.doaReplacement.create({
      data: {
        memoNo, status: 'RECEIVED',
        saleId: sale.id, saleImeiId: line.id, invoiceNo: sale.invoiceNo, invoiceDate: sale.invoiceDate,
        customerName: sale.customer?.customerName || sale.customerName,
        customerMobile: sale.customerMobile || sale.customer?.mobileNo || null,
        brand: line.saleItem.brand || pi?.brand || null,
        model: line.saleItem.model || pi?.model || line.saleItem.itemName,
        salePrice: line.saleItem.price,
        oldPurchaseImeiId: line.purchaseImeiId, oldImei: line.trackingNumber,
        receivedDate, defect, details: clean(input.details), condition: clean(input.condition),
        certNo: clean(input.certNo), certDate: parseDay(input.certDate, 'certificate date'), serviceCentre: clean(input.serviceCentre),
        financeName: isFinance ? sale.financeName || null : null,
        financeDocNo: isFinance ? sale.docNo || null : null,
        remarks: clean(input.remarks),
      },
    });
    await tx.purchaseIMEI.update({ where: { id: line.purchaseImeiId }, data: { status: 'doa' } });
    await stockMove(tx, pi, memoNo, 'DOA_RECEIVED', { qtyIn: 1 });
    await log(tx, doa.id, 'RECEIVED', `${line.trackingNumber} from ${doa.customerName} (bill ${sale.invoiceNo}) — ${defect}`);

    if (!replaceNow) return doa;
    const done = await doReplace(tx, doa, input);
    if (isFinance) {
      return tx.doaReplacement.update({ where: { id: doa.id }, data: { financeUpdateDue: true } });
    }
    return done;
  });
}

// Second step of a two-step case
async function replace(id, input = {}) {
  return prisma.$transaction(async (tx) => {
    const doa = await tx.doaReplacement.findUnique({ where: { id: Number(id) } });
    if (!doa) throw makeError('DOA case not found', 404);
    if (doa.status !== 'RECEIVED') throw makeError(`This case is ${doa.status} — only a received phone can be replaced`);
    const done = await doReplace(tx, doa, input);
    if (doa.financeName) return tx.doaReplacement.update({ where: { id: doa.id }, data: { financeUpdateDue: true } });
    return done;
  });
}

// =========================================================================
// REJECT / CANCEL
// =========================================================================
async function reject(id, reason) {
  const why = clean(reason);
  if (!why) throw makeError('Give the reason (e.g. "service centre: not DOA, repaired")');
  return prisma.$transaction(async (tx) => {
    const doa = await tx.doaReplacement.findUnique({ where: { id: Number(id) }, include: { oldPurchaseImei: { include: { purchaseItem: true } } } });
    if (!doa) throw makeError('DOA case not found', 404);
    if (doa.status !== 'RECEIVED') throw makeError('Only a case that is still waiting can be rejected');
    if (doa.oldPurchaseImei?.status !== 'doa') throw makeError(`The phone is "${doa.oldPurchaseImei?.status}" now (sent back to the distributor?) — it can't be handed back to the customer`);
    await tx.purchaseIMEI.update({ where: { id: doa.oldPurchaseImeiId }, data: { status: 'sold' } });
    await stockMove(tx, doa.oldPurchaseImei.purchaseItem, doa.memoNo, 'DOA_REJECTED', { qtyOut: 1 });
    const updated = await tx.doaReplacement.update({ where: { id: doa.id }, data: { status: 'REJECTED', closeReason: why, closedAt: new Date() } });
    await log(tx, doa.id, 'REJECTED', `${why} — phone handed back to the customer`);
    return updated;
  });
}

async function cancel(id, reason) {
  const why = clean(reason);
  if (!why) throw makeError('Give a reason for cancelling');
  return prisma.$transaction(async (tx) => {
    const doa = await tx.doaReplacement.findUnique({
      where: { id: Number(id) },
      include: { oldPurchaseImei: { include: { purchaseItem: true } }, newPurchaseImei: { include: { purchaseItem: true } } },
    });
    if (!doa) throw makeError('DOA case not found', 404);
    if (!ACTIVE.includes(doa.status)) throw makeError(`This case is already ${doa.status}`);
    if (doa.oldPurchaseImei?.status !== 'doa') {
      throw makeError(`The defective phone is "${doa.oldPurchaseImei?.status}" now (sent back to the distributor?) — cancel that Purchase Return first`);
    }

    if (doa.status === 'REPLACED') {
      const saleImei = doa.saleImeiId ? await tx.saleIMEI.findUnique({ where: { id: doa.saleImeiId }, include: { returnRecords: { select: { id: true } } } }) : null;
      if (!saleImei || saleImei.trackingNumber !== doa.newImei || saleImei.returnRecords.length || doa.newPurchaseImei?.status !== 'sold') {
        throw makeError('The replacement phone has moved on since (returned, or the bill changed) — this case can no longer be undone');
      }
      await tx.saleIMEI.update({
        where: { id: saleImei.id },
        data: { trackingNumber: doa.oldImei, purchaseImeiId: doa.oldPurchaseImeiId, trackingType: doa.oldPurchaseImei.trackingType },
      });
      await tx.purchaseIMEI.update({ where: { id: doa.newPurchaseImeiId }, data: { status: 'available' } });
      await stockMove(tx, doa.newPurchaseImei.purchaseItem, doa.memoNo, 'DOA_CANCEL', { qtyIn: 1 });
    }
    await tx.purchaseIMEI.update({ where: { id: doa.oldPurchaseImeiId }, data: { status: 'sold' } });
    await stockMove(tx, doa.oldPurchaseImei.purchaseItem, doa.memoNo, 'DOA_CANCEL', { qtyOut: 1 });

    const updated = await tx.doaReplacement.update({
      where: { id: doa.id },
      data: { status: 'CANCELLED', closeReason: why, closedAt: new Date(), financeUpdateDue: false },
    });
    await log(tx, doa.id, 'CANCELLED', `${why}${doa.status === 'REPLACED' ? ` — bill back to ${doa.oldImei}, ${doa.newImei} back in stock` : ''}`);
    return updated;
  });
}

// =========================================================================
// FINANCE UPDATE / DETAILS
// =========================================================================
async function updateFinance(id, input = {}) {
  return prisma.$transaction(async (tx) => {
    const doa = await tx.doaReplacement.findUnique({ where: { id: Number(id) } });
    if (!doa) throw makeError('DOA case not found', 404);
    if (!doa.financeName) throw makeError('This sale was not on finance');
    const updated = await tx.doaReplacement.update({
      where: { id: doa.id },
      data: {
        financeUpdated: !!input.financeUpdated,
        financeUpdatedOn: input.financeUpdated ? parseDay(input.financeUpdatedOn, 'date') || new Date() : null,
        financeRef: clean(input.financeRef),
      },
    });
    await log(tx, doa.id, 'FINANCE_UPDATED', input.financeUpdated ? `${doa.financeName} updated${input.financeRef ? ` (ref ${input.financeRef})` : ''}` : 'Finance update marked not done');
    return updated;
  });
}

async function updateDetails(id, input = {}) {
  return prisma.$transaction(async (tx) => {
    const doa = await tx.doaReplacement.findUnique({ where: { id: Number(id) } });
    if (!doa) throw makeError('DOA case not found', 404);
    const data = {};
    for (const k of ['certNo', 'serviceCentre', 'details', 'condition', 'remarks']) if (k in input) data[k] = clean(input[k]);
    if ('certDate' in input) data.certDate = parseDay(input.certDate, 'certificate date');
    const updated = await tx.doaReplacement.update({ where: { id: doa.id }, data });
    await log(tx, doa.id, 'DETAILS_UPDATED', Object.keys(data).join(', '));
    return updated;
  });
}

// =========================================================================
// LIST / VIEW / STATS
// =========================================================================
function withDistributor(r) {
  const ret = r.oldPurchaseImei?.returnImeis?.find((x) => x.returnItem?.return?.status !== 'CANCELLED');
  return {
    ...r,
    oldImeiStatus: r.oldPurchaseImei?.status || null,
    sentToDistributor: ret ? { dnNumber: ret.returnItem.return.dnNumber, date: ret.returnItem.return.returnDate || ret.returnItem.return.createdAt } : null,
  };
}
const DIST_INCLUDE = {
  oldPurchaseImei: {
    select: {
      status: true,
      purchaseItem: { select: { purchase: { select: { invoiceNo: true, supplier: { select: { supplierName: true } } } } } },
      returnImeis: { select: { returnItem: { select: { return: { select: { dnNumber: true, returnDate: true, createdAt: true, status: true } } } } } },
    },
  },
};

async function list(q = {}) {
  const from = parseDay(q.fromDate, '"from" date');
  const to = q.toDate ? new Date(q.toDate) : null;
  if (to) to.setHours(23, 59, 59, 999);
  const rows = await prisma.doaReplacement.findMany({
    where: {
      ...(q.status ? { status: String(q.status) } : {}),
      ...(from || to ? { receivedDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    },
    include: DIST_INCLUDE,
    orderBy: [{ receivedDate: 'desc' }, { id: 'desc' }],
    take: 1000,
  });
  const needle = norm(q.q);
  return rows
    .map(withDistributor)
    .filter((r) => !needle || [r.memoNo, r.customerName, r.customerMobile, r.invoiceNo, r.oldImei, r.newImei, r.model, r.brand]
      .some((v) => norm(v).includes(needle)))
    .filter((r) => !(String(q.financePending) === 'true') || (r.financeUpdateDue && !r.financeUpdated && r.status === 'REPLACED'))
    .filter((r) => !(String(q.notSentBack) === 'true') || (r.oldImeiStatus === 'doa'));
}

async function getById(id) {
  const r = await prisma.doaReplacement.findUnique({
    where: { id: Number(id) },
    include: {
      ...DIST_INCLUDE,
      newPurchaseImei: { select: { purchaseItem: { select: { colour: true, purchase: { select: { invoiceNo: true, supplier: { select: { supplierName: true } } } } } } } },
      logs: { orderBy: { id: 'asc' } },
    },
  });
  if (!r) throw makeError('DOA case not found', 404);
  return withDistributor(r);
}

async function stats() {
  const all = await prisma.doaReplacement.findMany({ select: { status: true, financeUpdateDue: true, financeUpdated: true, oldPurchaseImei: { select: { status: true } } } });
  const c = (fn) => all.filter(fn).length;
  return {
    total: all.length,
    waiting: c((r) => r.status === 'RECEIVED'),
    replaced: c((r) => r.status === 'REPLACED'),
    rejected: c((r) => r.status === 'REJECTED'),
    cancelled: c((r) => r.status === 'CANCELLED'),
    financePending: c((r) => r.status === 'REPLACED' && r.financeUpdateDue && !r.financeUpdated),
    notSentBack: c((r) => ACTIVE.includes(r.status) && r.oldPurchaseImei?.status === 'doa'),
  };
}

module.exports = {
  DOA_WARN_DAYS, lookupOld, lookupNew, create, replace, reject, cancel, updateFinance, updateDetails, list, getById, stats,
};
