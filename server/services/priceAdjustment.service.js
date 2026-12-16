// server/services/priceAdjustment.service.js
// ---------------------------------------------------------------------------
// Price Adjustment: price drop / price increase from a supplier, and
// selling-price (MOP) changes on unsold stock.
//
// Rules (decided with the client):
//   * The original purchase bill is NEVER edited (it is a GST invoice).
//   * One voucher = one supplier + one model, IMEI / serial items only.
//   * Eligible = pieces bought from that supplier and still in stock on the
//     EFFECTIVE DATE — including pieces sold after that date (brands credit
//     stock held on the announcement date).
//   * Cost of a piece = purchaseRate + SUM(costChange of POSTED vouchers).
//   * Bill balance    = netAmount − returns − SUM(payableChange) − paid,
//     so Supplier Payment and Outstanding show the reduced amount.
//   * GST is only moved for a GST credit/debit note. A commercial note or a
//     pending document moves the taxable amount only. A pending document can
//     be completed later; a GST difference is posted as a correction line.
//   * Nothing posted is deleted: cancelling sets CANCELLED and posts a
//     reversal line to the supplier ledger.
// ---------------------------------------------------------------------------
const prisma = require('../prisma/prisma');

const KINDS = ['PRICE_DROP', 'PRICE_INCREASE', 'SALE_PRICE'];
const DOC_TYPES = ['GST_NOTE', 'COMMERCIAL_NOTE', 'PENDING'];
const KIND_LABEL = { PRICE_DROP: 'Price drop', PRICE_INCREASE: 'Price increase', SALE_PRICE: 'Selling price change' };
const DOC_LABEL = { GST_NOTE: 'GST note', COMMERCIAL_NOTE: 'Commercial note', PENDING: 'Document pending' };
const LIVE_SALE = (s) => s && !['HOLD', 'CANCELLED'].includes(s.status);

const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
const sum = (list, fn) => round2(list.reduce((a, x) => a + Number(fn(x) || 0), 0));
const norm = (v) => String(v ?? '').trim().toLowerCase();

function makeError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}
function parseDay(v, label, { end = false } = {}) {
  if (!v) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw makeError(`Invalid ${label}`);
  if (end) d.setHours(23, 59, 59, 999);
  return d;
}
const dayKey = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

// ── Voucher number PA-YYMM-0001 (same VoucherSequence table as payments) ──
async function nextVoucherNo(tx, date) {
  const d = new Date(date);
  const prefix = `PA-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}`;
  const seq = await tx.voucherSequence.upsert({
    where: { prefix },
    update: { lastNumber: { increment: 1 } },
    create: { prefix, lastNumber: 1 },
  });
  return `${prefix}-${String(seq.lastNumber).padStart(4, '0')}`;
}

// ── Cost of one IMEI after all POSTED adjustments (used by Sales too) ──
async function getImeiCostAdjustment(client, purchaseImeiId) {
  const agg = await client.priceAdjustmentItem.aggregate({
    where: { purchaseImeiId: Number(purchaseImeiId), adjustment: { status: 'POSTED' } },
    _sum: { costChange: true, costChangeInclTax: true },
  });
  return { costChange: round2(agg._sum.costChange || 0), costChangeInclTax: round2(agg._sum.costChangeInclTax || 0) };
}

// =========================================================================
// OPTIONS: suppliers, and the brand/model pairs that have serialised stock
// =========================================================================
async function getOptions() {
  const [suppliers, lines] = await Promise.all([
    prisma.supplier.findMany({ select: { id: true, supplierId: true, supplierName: true }, orderBy: { supplierName: 'asc' } }),
    prisma.purchaseItem.findMany({
      where: { imeis: { some: {} }, model: { not: null } },
      select: { brand: true, model: true },
    }),
  ]);
  const seen = new Map();
  for (const l of lines) {
    const model = String(l.model || '').trim();
    if (!model) continue;
    const key = `${norm(l.brand)}|${model.toUpperCase()}`;
    if (!seen.has(key)) seen.set(key, { brand: String(l.brand || '').trim(), model });
  }
  const models = [...seen.values()].sort((a, b) => a.brand.localeCompare(b.brand) || a.model.localeCompare(b.model));
  const brands = [...new Set(models.map((m) => m.brand).filter(Boolean))];
  return { suppliers, brands, models };
}

// =========================================================================
// ELIGIBLE PIECES for a price drop / increase
// =========================================================================
async function findEligible(client, { supplierId, brand, model, effectiveDate }) {
  const sid = Number(supplierId);
  if (!sid) throw makeError('Choose the supplier (distributor) who is giving the price drop / increase');
  if (!String(model || '').trim()) throw makeError('Choose the model');
  const effEnd = parseDay(effectiveDate, 'effective date', { end: true });
  if (!effEnd) throw makeError('Enter the effective date (the date the new price applies from)');

  const imeis = await client.purchaseIMEI.findMany({
    where: {
      purchaseItem: { purchase: { supplierId: sid, status: 'SAVED', invoiceDate: { lte: effEnd } } },
    },
    include: {
      purchaseItem: {
        select: {
          id: true, productName: true, brand: true, model: true, colour: true, purchaseRate: true, salePrice: true,
          cgstPercent: true, sgstPercent: true, igstPercent: true,
          purchase: { select: { id: true, purchaseNo: true, invoiceNo: true, invoiceDate: true } },
        },
      },
      saleImeis: { select: { saleItem: { select: { sale: { select: { invoiceNo: true, invoiceDate: true, status: true } } } } } },
      priceAdjustmentItems: {
        where: { adjustment: { status: 'POSTED' } },
        select: { costChange: true, adjustment: { select: { voucherNo: true, kind: true, effectiveDate: true } } },
      },
    },
    orderBy: { id: 'asc' },
  });

  const wantModel = norm(model);
  const wantBrand = norm(brand);
  const rows = [];
  const excluded = { soldBefore: 0, returned: 0, other: 0 };

  for (const m of imeis) {
    const pi = m.purchaseItem;
    if (norm(pi.model) !== wantModel) continue;
    if (wantBrand && norm(pi.brand) !== wantBrand) continue;

    let state = null;
    let soldOn = null;
    let soldInvoice = null;
    if (m.status === 'available') {
      state = 'IN_STOCK';
    } else {
      const sale = m.saleImeis.map((s) => s.saleItem?.sale).filter(LIVE_SALE)
        .sort((a, b) => new Date(b.invoiceDate) - new Date(a.invoiceDate))[0];
      if (m.status === 'sold' && sale && new Date(sale.invoiceDate) > effEnd) {
        state = 'SOLD_AFTER';
        soldOn = sale.invoiceDate;
        soldInvoice = sale.invoiceNo;
      } else if (m.status === 'sold' && sale) { excluded.soldBefore += 1; continue; }
      else if (m.status === 'returned') { excluded.returned += 1; continue; }
      else { excluded.other += 1; continue; }
    }

    const earlier = m.priceAdjustmentItems;
    const sameDay = earlier.find((e) => dayKey(e.adjustment.effectiveDate) === dayKey(effectiveDate)
      && ['PRICE_DROP', 'PRICE_INCREASE'].includes(e.adjustment.kind));
    rows.push({
      purchaseImeiId: m.id,
      trackingNumber: m.trackingNumber,
      purchaseItemId: pi.id,
      purchaseId: pi.purchase.id,
      invoiceNo: pi.purchase.invoiceNo,
      invoiceDate: pi.purchase.invoiceDate,
      productName: pi.productName,
      brand: pi.brand || '',
      model: pi.model || '',
      colour: pi.colour || '',
      state,
      soldOn,
      soldInvoice,
      purchaseRate: round2(pi.purchaseRate),
      currentCost: round2(Number(pi.purchaseRate) + earlier.reduce((a, e) => a + Number(e.costChange || 0), 0)),
      salePrice: pi.salePrice ?? null,
      gst: { cgst: Number(pi.cgstPercent || 0), sgst: Number(pi.sgstPercent || 0), igst: Number(pi.igstPercent || 0) },
      earlier: earlier.map((e) => ({ voucherNo: e.adjustment.voucherNo, change: round2(e.costChange) })),
      blockedBy: sameDay ? sameDay.adjustment.voucherNo : null, // same effective date already adjusted
    });
  }
  return { rows, excluded };
}

async function getEligible(q = {}) {
  return findEligible(prisma, q);
}

// =========================================================================
// LINES for a selling-price change (unsold pieces only)
// =========================================================================
async function getSaleLines(q = {}) {
  if (!String(q.model || '').trim()) throw makeError('Choose the model');
  const sid = q.supplierId ? Number(q.supplierId) : null;
  const lines = await prisma.purchaseItem.findMany({
    where: {
      imeis: { some: { status: 'available' } },
      purchase: { status: 'SAVED', ...(sid ? { supplierId: sid } : {}) },
    },
    include: {
      purchase: { select: { invoiceNo: true, invoiceDate: true, supplier: { select: { supplierName: true } } } },
      imeis: { where: { status: 'available' }, select: { id: true } },
    },
    orderBy: { id: 'asc' },
  });
  const wantModel = norm(q.model);
  const wantBrand = norm(q.brand);
  return {
    rows: lines
      .filter((l) => norm(l.model) === wantModel && (!wantBrand || norm(l.brand) === wantBrand))
      .map((l) => ({
        purchaseItemId: l.id,
        invoiceNo: l.purchase.invoiceNo,
        invoiceDate: l.purchase.invoiceDate,
        supplierName: l.purchase.supplier?.supplierName || '',
        productName: l.productName,
        colour: l.colour || '',
        unsoldQty: l.imeis.length,
        purchaseRate: round2(l.purchaseRate),
        salePrice: l.salePrice ?? null,
      })),
  };
}

// =========================================================================
// CREATE
// =========================================================================
function gstFor(row, perUnit, docType) {
  if (docType !== 'GST_NOTE') return { cgst: 0, sgst: 0, igst: 0 };
  return {
    cgst: round2(perUnit * row.gst.cgst / 100),
    sgst: round2(perUnit * row.gst.sgst / 100),
    igst: round2(perUnit * row.gst.igst / 100),
  };
}

function ledgerText(kind, model, count, perUnit, doc) {
  const docText = doc.docType === 'PENDING' ? 'Supplier document pending'
    : `${DOC_LABEL[doc.docType]}${doc.docNo ? ` No. ${doc.docNo}` : ''}`;
  return `${KIND_LABEL[kind]}: ${model} × ${count} @ Rs.${round2(perUnit)}\n${docText}`;
}

async function applySalePrice(tx, adjustmentId, lineIds, newSalePrice) {
  const lines = await tx.purchaseItem.findMany({
    where: { id: { in: lineIds } },
    include: { imeis: { where: { status: 'available' }, select: { id: true } } },
  });
  for (const l of lines) {
    if (!l.imeis.length) continue; // nothing unsold on this line any more
    await tx.salePriceChange.create({
      data: { adjustmentId, purchaseItemId: l.id, oldSalePrice: l.salePrice ?? null, newSalePrice, unsoldQty: l.imeis.length },
    });
    await tx.purchaseItem.update({ where: { id: l.id }, data: { salePrice: newSalePrice } });
  }
}

async function create(input = {}) {
  const kind = String(input.kind || '').toUpperCase();
  if (!KINDS.includes(kind)) throw makeError('Choose: price drop, price increase, or selling price change');
  const adjustmentDate = parseDay(input.adjustmentDate, 'date') || new Date();
  const newSalePrice = input.newSalePrice !== undefined && input.newSalePrice !== '' && input.newSalePrice !== null
    ? round2(input.newSalePrice) : null;
  if (newSalePrice !== null && !(newSalePrice > 0)) throw makeError('New selling price must be more than 0');
  const remarks = input.remarks ? String(input.remarks).trim().slice(0, 300) : null;

  // ── Selling price only: no supplier money moves ──
  if (kind === 'SALE_PRICE') {
    if (newSalePrice === null) throw makeError('Enter the new selling price');
    const lineIds = [...new Set((input.purchaseItemIds || []).map(Number).filter(Boolean))];
    if (!lineIds.length) throw makeError('Tick at least one stock line');
    return prisma.$transaction(async (tx) => {
      const voucherNo = await nextVoucherNo(tx, adjustmentDate);
      const adj = await tx.priceAdjustment.create({
        data: {
          voucherNo, kind, adjustmentDate, brand: input.brand || null, model: String(input.model || '').trim(),
          supplierId: input.supplierId ? Number(input.supplierId) : null,
          docType: 'COMMERCIAL_NOTE', newSalePrice, remarks,
        },
      });
      await applySalePrice(tx, adj.id, lineIds, newSalePrice);
      const changed = await tx.salePriceChange.count({ where: { adjustmentId: adj.id } });
      if (!changed) throw makeError('None of the ticked lines has unsold stock any more — reload and try again');
      await tx.priceAdjustmentLog.create({ data: { adjustmentId: adj.id, action: 'CREATED', detail: `Selling price → Rs.${newSalePrice} on ${changed} line(s)` } });
      return adj;
    });
  }

  // ── Price drop / increase ──
  const perUnit = round2(input.perUnit);
  if (!(perUnit > 0)) throw makeError('Enter the amount per piece (more than 0)');
  const docType = String(input.docType || 'PENDING').toUpperCase();
  if (!DOC_TYPES.includes(docType)) throw makeError('Choose the supplier document type');
  const docNo = input.docNo ? String(input.docNo).trim() : null;
  const docDate = parseDay(input.docDate, 'document date');
  const docAmount = input.docAmount !== undefined && input.docAmount !== '' && input.docAmount !== null ? round2(input.docAmount) : null;
  if (docType !== 'PENDING' && !docNo) throw makeError('Enter the supplier\'s note number, or choose "Document pending"');
  const ids = [...new Set((input.purchaseImeiIds || []).map(Number).filter(Boolean))];
  if (!ids.length) throw makeError('Tick at least one IMEI');
  const sign = kind === 'PRICE_DROP' ? -1 : 1;

  return prisma.$transaction(async (tx) => {
    // Re-check every piece inside the transaction — stock may have moved
    const { rows } = await findEligible(tx, input);
    const byId = new Map(rows.map((r) => [r.purchaseImeiId, r]));
    const problems = [];
    for (const id of ids) {
      const r = byId.get(id);
      if (!r) problems.push(`#${id} is no longer eligible (sold before the effective date, returned, or not from this supplier)`);
      else if (r.blockedBy) problems.push(`${r.trackingNumber} already has ${r.blockedBy} for this effective date`);
      else if (kind === 'PRICE_DROP' && r.currentCost - perUnit < 0) problems.push(`${r.trackingNumber}: drop is more than its cost`);
    }
    if (problems.length) throw makeError(problems.slice(0, 5).join('; ') + (problems.length > 5 ? ` …and ${problems.length - 5} more` : ''));

    const picked = ids.map((id) => byId.get(id));
    const itemData = picked.map((r) => {
      const g = gstFor(r, perUnit, docType);
      const gstTotal = g.cgst + g.sgst + g.igst;
      return {
        purchaseImeiId: r.purchaseImeiId, purchaseItemId: r.purchaseItemId, purchaseId: r.purchaseId,
        trackingNumber: r.trackingNumber, stockState: r.state, oldCost: r.currentCost,
        costChange: round2(sign * perUnit),
        costChangeInclTax: round2(sign * (perUnit + gstTotal)),
        cgst: g.cgst, sgst: g.sgst, igst: g.igst,
        payableChange: round2(-sign * (perUnit + gstTotal)), // drop → + (we owe less)
      };
    });
    const taxable = round2(perUnit * picked.length);
    const cgst = sum(itemData, (i) => i.cgst);
    const sgst = sum(itemData, (i) => i.sgst);
    const igst = sum(itemData, (i) => i.igst);
    const total = round2(taxable + cgst + sgst + igst);

    const voucherNo = await nextVoucherNo(tx, adjustmentDate);
    const adj = await tx.priceAdjustment.create({
      data: {
        voucherNo, kind, adjustmentDate, effectiveDate: parseDay(input.effectiveDate, 'effective date'),
        supplierId: Number(input.supplierId), brand: input.brand || picked[0].brand || null, model: picked[0].model,
        perUnit, docType, docNo, docDate, docAmount, taxable, cgst, sgst, igst, total, newSalePrice, remarks,
        items: { create: itemData },
      },
    });

    await tx.supplierLedger.create({
      data: {
        supplierId: Number(input.supplierId),
        date: adjustmentDate,
        voucherNo,
        voucherType: 'PRICE_ADJUSTMENT',
        referenceId: adj.id,
        debit: kind === 'PRICE_DROP' ? total : 0,   // drop: we owe less
        credit: kind === 'PRICE_INCREASE' ? total : 0,
        particulars: ledgerText(kind, adj.model, picked.length, perUnit, { docType, docNo }),
      },
    });

    if (newSalePrice !== null) {
      const lineIds = [...new Set(picked.filter((r) => r.state === 'IN_STOCK').map((r) => r.purchaseItemId))];
      await applySalePrice(tx, adj.id, lineIds, newSalePrice);
    }

    await tx.priceAdjustmentLog.create({
      data: { adjustmentId: adj.id, action: 'CREATED', detail: `${KIND_LABEL[kind]} Rs.${perUnit} × ${picked.length} = Rs.${total} (${DOC_LABEL[docType]})` },
    });
    return adj;
  });
}

// =========================================================================
// LIST / VIEW
// =========================================================================
async function list(q = {}) {
  const from = parseDay(q.fromDate, '"from" date');
  const to = parseDay(q.toDate, '"to" date', { end: true });
  const rows = await prisma.priceAdjustment.findMany({
    where: {
      ...(q.supplierId ? { supplierId: Number(q.supplierId) } : {}),
      ...(q.kind ? { kind: String(q.kind) } : {}),
      ...(q.status ? { status: String(q.status) } : {}),
      ...(String(q.pendingOnly) === 'true' ? { docType: 'PENDING', status: 'POSTED', kind: { not: 'SALE_PRICE' } } : {}),
      ...(from || to ? { adjustmentDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    },
    include: {
      supplier: { select: { supplierName: true } },
      _count: { select: { items: true, priceChanges: true } },
    },
    orderBy: [{ adjustmentDate: 'desc' }, { id: 'desc' }],
    take: 1000,
  });
  const needle = norm(q.q);
  return rows
    .filter((r) => !needle || [r.voucherNo, r.model, r.brand, r.docNo, r.supplier?.supplierName].some((v) => norm(v).includes(needle)))
    .map((r) => ({
      id: r.id, voucherNo: r.voucherNo, kind: r.kind, adjustmentDate: r.adjustmentDate, effectiveDate: r.effectiveDate,
      supplierName: r.supplier?.supplierName || '', brand: r.brand || '', model: r.model,
      pieces: r._count.items, lines: r._count.priceChanges, perUnit: r.perUnit,
      taxable: r.taxable, gst: round2(r.cgst + r.sgst + r.igst), total: r.total,
      docType: r.docType, docNo: r.docNo || '', newSalePrice: r.newSalePrice, status: r.status,
    }));
}

async function getById(id) {
  const adj = await prisma.priceAdjustment.findUnique({
    where: { id: Number(id) },
    include: {
      supplier: { select: { supplierId: true, supplierName: true, gstTin: true, address: true } },
      items: { include: { purchase: { select: { invoiceNo: true, invoiceDate: true } } }, orderBy: { id: 'asc' } },
      priceChanges: { include: { purchaseItem: { select: { colour: true, purchase: { select: { invoiceNo: true } } } } } },
      logs: { orderBy: { id: 'asc' } },
    },
  });
  if (!adj) throw makeError('Price adjustment not found', 404);
  return adj;
}

// =========================================================================
// UPDATE SUPPLIER DOCUMENT (e.g. the credit note arrives later)
// =========================================================================
async function updateDocument(id, input = {}) {
  const docType = String(input.docType || '').toUpperCase();
  if (!DOC_TYPES.includes(docType)) throw makeError('Choose the supplier document type');
  const docNo = input.docNo ? String(input.docNo).trim() : null;
  if (docType !== 'PENDING' && !docNo) throw makeError('Enter the supplier\'s note number');
  const docDate = parseDay(input.docDate, 'document date');
  const docAmount = input.docAmount !== undefined && input.docAmount !== '' && input.docAmount !== null ? round2(input.docAmount) : null;

  return prisma.$transaction(async (tx) => {
    const adj = await tx.priceAdjustment.findUnique({
      where: { id: Number(id) },
      include: { items: { include: { purchaseItem: { select: { cgstPercent: true, sgstPercent: true, igstPercent: true } } } } },
    });
    if (!adj) throw makeError('Price adjustment not found', 404);
    if (adj.status !== 'POSTED') throw makeError('This voucher is cancelled');
    if (adj.kind === 'SALE_PRICE') throw makeError('A selling price change has no supplier document');

    const sign = adj.kind === 'PRICE_DROP' ? -1 : 1;
    const before = { docType: adj.docType, docNo: adj.docNo, total: adj.total };
    let { cgst, sgst, igst, total } = adj;

    // GST ↔ non-GST changes the amounts: recalculate each piece
    const wasGst = adj.docType === 'GST_NOTE';
    const isGst = docType === 'GST_NOTE';
    if (wasGst !== isGst) {
      const rows = adj.items.map((it) => {
        const rate = { gst: { cgst: it.purchaseItem.cgstPercent || 0, sgst: it.purchaseItem.sgstPercent || 0, igst: it.purchaseItem.igstPercent || 0 } };
        const g = gstFor(rate, adj.perUnit, docType);
        const t = g.cgst + g.sgst + g.igst;
        return { id: it.id, ...g, costChangeInclTax: round2(sign * (adj.perUnit + t)), payableChange: round2(-sign * (adj.perUnit + t)) };
      });
      for (const r of rows) {
        await tx.priceAdjustmentItem.update({
          where: { id: r.id },
          data: { cgst: r.cgst, sgst: r.sgst, igst: r.igst, costChangeInclTax: r.costChangeInclTax, payableChange: r.payableChange },
        });
      }
      cgst = sum(rows, (r) => r.cgst); sgst = sum(rows, (r) => r.sgst); igst = sum(rows, (r) => r.igst);
      total = round2(adj.taxable + cgst + sgst + igst);

      // Post only the difference — the original ledger line stays as it was
      const diff = round2(total - adj.total);
      if (Math.abs(diff) >= 0.01) {
        const owesLess = (adj.kind === 'PRICE_DROP') === (diff > 0);
        await tx.supplierLedger.create({
          data: {
            supplierId: adj.supplierId, date: new Date(), voucherNo: adj.voucherNo, voucherType: 'PRICE_ADJUSTMENT', referenceId: adj.id,
            debit: owesLess ? Math.abs(diff) : 0, credit: owesLess ? 0 : Math.abs(diff),
            particulars: `GST correction on ${adj.voucherNo}: ${DOC_LABEL[adj.docType]} → ${DOC_LABEL[docType]}`,
          },
        });
      }
    }

    const updated = await tx.priceAdjustment.update({
      where: { id: adj.id },
      data: { docType, docNo, docDate, docAmount, cgst, sgst, igst, total },
    });
    await tx.priceAdjustmentLog.create({
      data: {
        adjustmentId: adj.id, action: 'DOCUMENT_UPDATED',
        detail: `${DOC_LABEL[before.docType]}${before.docNo ? ` ${before.docNo}` : ''} → ${DOC_LABEL[docType]}${docNo ? ` ${docNo}` : ''}`
          + (round2(total) !== round2(before.total) ? `; total Rs.${before.total} → Rs.${total}` : ''),
      },
    });
    return updated;
  });
}

// =========================================================================
// CANCEL (never delete)
// =========================================================================
async function cancel(id, reason) {
  const why = String(reason || '').trim();
  if (!why) throw makeError('Give a reason for cancelling');
  return prisma.$transaction(async (tx) => {
    const adj = await tx.priceAdjustment.findUnique({ where: { id: Number(id) }, include: { priceChanges: true } });
    if (!adj) throw makeError('Price adjustment not found', 404);
    if (adj.status === 'CANCELLED') throw makeError('Already cancelled');

    // Undo selling prices — only where nobody changed the price again since
    let restored = 0;
    for (const pc of adj.priceChanges) {
      const line = await tx.purchaseItem.findUnique({ where: { id: pc.purchaseItemId }, select: { salePrice: true } });
      if (line && round2(line.salePrice) === round2(pc.newSalePrice)) {
        await tx.purchaseItem.update({ where: { id: pc.purchaseItemId }, data: { salePrice: pc.oldSalePrice } });
        restored += 1;
      }
    }

    if (adj.kind !== 'SALE_PRICE' && adj.total > 0) {
      await tx.supplierLedger.create({
        data: {
          supplierId: adj.supplierId, date: new Date(), voucherNo: adj.voucherNo, voucherType: 'PRICE_ADJUSTMENT_REVERSAL', referenceId: adj.id,
          debit: adj.kind === 'PRICE_INCREASE' ? adj.total : 0,
          credit: adj.kind === 'PRICE_DROP' ? adj.total : 0,
          particulars: `Cancelled ${adj.voucherNo}: ${why}`,
        },
      });
    }

    const updated = await tx.priceAdjustment.update({
      where: { id: adj.id },
      data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: why },
    });
    await tx.priceAdjustmentLog.create({
      data: {
        adjustmentId: adj.id, action: 'CANCELLED',
        detail: `${why}${adj.priceChanges.length ? `; selling price restored on ${restored} of ${adj.priceChanges.length} line(s)` : ''}`,
      },
    });
    return updated;
  });
}

module.exports = {
  getOptions,
  getEligible,
  getSaleLines,
  create,
  list,
  getById,
  updateDocument,
  cancel,
  getImeiCostAdjustment,
};
