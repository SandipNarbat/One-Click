const prisma = require("../prisma/prisma");

/**
 * scheme.service.js
 * ---------------------------------------------------------
 * Company volume-slab schemes. Nothing about sales is stored here: the
 * tracker counts units LIVE from saved sales bills dated inside the
 * scheme period, minus returns made up to the scheme's end date.
 *
 *   slab qty   = units of all categories that count for the slab
 *   slab       = highest slab whose minQty <= slab qty
 *   payout     = per category: FIXED ₹/unit × units, or
 *                PERCENT % × base price × units (base = price entered for
 *                that model in this scheme, else avg purchase price on bill)
 *   gate       = if enabled, applies from gateFromQty, and not achieved →
 *                total × gateMissedPayoutPct %
 * ---------------------------------------------------------
 */

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

function makeError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}
const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const endOfDay = (d) => { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; };
// "2026-06-01" → local midnight (new Date("2026-06-01") would be UTC)
function parseDateLocal(v) {
  if (v instanceof Date) return new Date(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ""));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(v);
}

// "A17 6/128" → "a17 6 128"
const normalizeText = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// Models are listed comma / new-line separated ("A17, A18, A19"). People
// also type them with just spaces ("A17 A18 A19"), so a piece made only
// of model codes (letters followed by digits: A17, M35, Y28, S24) is split
// on spaces too. Names with words stay whole: "S24 Ultra", "A55 5G",
// "Note 10" are each one model.
const MODEL_CODE = /^[a-z]+\d+[a-z]?$/;
const splitKeys = (models) => String(models || "")
  .split(/[,;\n]+/)
  .map(normalizeText)
  .filter(Boolean)
  .flatMap((piece) => {
    const words = piece.split(" ");
    return words.length > 1 && words.every((w) => MODEL_CODE.test(w)) ? words : [piece];
  });

// Key "A17" matches "A17", "A17 6/128", "A17 5G 8/256" — but not "A175"
function modelMatches(model, keys) {
  const m = normalizeText(model);
  return keys.some((k) => m === k || m.startsWith(k + " "));
}

const SCHEME_INCLUDE = {
  slabs: { orderBy: { sortOrder: "asc" } },
  categories: { orderBy: { sortOrder: "asc" }, include: { payouts: true } },
  modelPrices: true,
};

function schemeStatus(s, now = new Date()) {
  if (!s.isActive) return "DISABLED";
  if (now < startOfDay(s.fromDate)) return "UPCOMING";
  if (now > endOfDay(s.toDate)) return "ENDED";
  return "RUNNING";
}

// =========================================================
// VALIDATION (create / update)
// =========================================================
function validateInput(input) {
  const brand = String(input.brand || "").trim();
  const name = String(input.name || "").trim();
  if (!brand) throw makeError("Brand is required");
  if (!name) throw makeError("Scheme name is required");
  const from = parseDateLocal(input.fromDate);
  const to = parseDateLocal(input.toDate);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw makeError("Enter valid from and to dates");
  if (from > to) throw makeError("From date is after To date");

  const slabs = (input.slabs || []).map((s) => ({
    minQty: Number(s.minQty),
    maxQty: s.maxQty === "" || s.maxQty == null ? null : Number(s.maxQty),
  }));
  if (slabs.length === 0) throw makeError("Add at least one slab");
  slabs.forEach((s, i) => {
    if (!Number.isInteger(s.minQty) || s.minQty < 0) throw makeError(`Slab ${i + 1}: enter a valid "from" quantity`);
    if (s.maxQty != null && (!Number.isInteger(s.maxQty) || s.maxQty < s.minQty)) {
      throw makeError(`Slab ${i + 1}: "to" quantity must be ≥ "from" quantity`);
    }
    if (i > 0) {
      const prev = slabs[i - 1];
      if (s.minQty <= prev.minQty) throw makeError(`Slab ${i + 1} must start above slab ${i}`);
      if (prev.maxQty == null) throw makeError(`Slab ${i} is "and above", so it must be the last slab`);
      if (s.minQty <= prev.maxQty) throw makeError(`Slab ${i + 1} overlaps slab ${i}`);
    }
  });

  const categories = (input.categories || []).map((c, ci) => {
    const cname = String(c.name || "").trim();
    if (!cname) throw makeError(`Category ${ci + 1}: name is required`);
    const keys = splitKeys(c.models);
    if (keys.length === 0) throw makeError(`"${cname}": enter at least one model (e.g. A17, F17)`);
    const payouts = (c.payouts || []);
    if (payouts.length !== slabs.length) throw makeError(`"${cname}": enter a payout for every slab`);
    return {
      name: cname,
      models: String(c.models).split(/[,\n]/).map((x) => x.trim()).filter(Boolean).join(", "),
      countsForSlab: c.countsForSlab !== false,
      payouts: payouts.map((p, si) => {
        const type = p.payoutType === "PERCENT" ? "PERCENT" : "FIXED";
        const value = Number(p.value);
        if (!Number.isFinite(value) || value < 0) throw makeError(`"${cname}", slab ${si + 1}: enter a valid amount`);
        if (type === "PERCENT" && value > 100) throw makeError(`"${cname}", slab ${si + 1}: percentage can't exceed 100`);
        return { payoutType: type, value };
      }),
    };
  });
  if (categories.length === 0) throw makeError("Add at least one category");

  // The same model key in two categories would make a phone count twice
  const seen = new Map();
  for (const c of categories) {
    for (const k of splitKeys(c.models)) {
      if (seen.has(k)) throw makeError(`Model "${k.toUpperCase()}" is in both "${seen.get(k)}" and "${c.name}"`);
      seen.set(k, c.name);
    }
  }

  const gateEnabled = !!input.gateEnabled;
  const gatePct = input.gateMissedPayoutPct === "" || input.gateMissedPayoutPct == null ? 80 : Number(input.gateMissedPayoutPct);
  if (gateEnabled && (!Number.isFinite(gatePct) || gatePct < 0 || gatePct > 100)) {
    throw makeError("Payout if gate is missed must be 0–100%");
  }

  return {
    header: {
      brand,
      name,
      fromDate: startOfDay(from),
      toDate: startOfDay(to),
      notes: input.notes ? String(input.notes).trim() : null,
      gateEnabled,
      gateText: gateEnabled && input.gateText ? String(input.gateText).trim() : null,
      gateFromQty: gateEnabled && input.gateFromQty !== "" && input.gateFromQty != null ? Number(input.gateFromQty) : null,
      gateMissedPayoutPct: gatePct,
      isActive: input.isActive !== false,
    },
    slabs,
    categories,
  };
}

async function writeChildren(tx, schemeId, slabs, categories) {
  const slabRows = [];
  for (let i = 0; i < slabs.length; i++) {
    slabRows.push(await tx.schemeSlab.create({ data: { schemeId, sortOrder: i, ...slabs[i] } }));
  }
  for (let ci = 0; ci < categories.length; ci++) {
    const c = categories[ci];
    const cat = await tx.schemeCategory.create({
      data: { schemeId, sortOrder: ci, name: c.name, models: c.models, countsForSlab: c.countsForSlab },
    });
    for (let si = 0; si < slabRows.length; si++) {
      await tx.schemePayout.create({
        data: { categoryId: cat.id, slabId: slabRows[si].id, ...c.payouts[si] },
      });
    }
  }
}

// =========================================================
// CRUD
// =========================================================
async function createScheme(input) {
  const { header, slabs, categories } = validateInput(input);
  return prisma.$transaction(async (tx) => {
    const scheme = await tx.scheme.create({ data: header });
    await writeChildren(tx, scheme.id, slabs, categories);
    return tx.scheme.findUnique({ where: { id: scheme.id }, include: SCHEME_INCLUDE });
  });
}

async function updateScheme(id, input) {
  const { header, slabs, categories } = validateInput(input);
  return prisma.$transaction(async (tx) => {
    const existing = await tx.scheme.findUnique({ where: { id } });
    if (!existing) throw makeError("Scheme not found", 404);
    // Slabs/categories are replaced as a whole; model prices and the gate
    // tick are kept (the gate tick is reset only if the gate is turned off)
    await tx.schemeCategory.deleteMany({ where: { schemeId: id } }); // cascades payouts
    await tx.schemeSlab.deleteMany({ where: { schemeId: id } });
    await tx.scheme.update({
      where: { id },
      data: { ...header, gateAchieved: header.gateEnabled ? existing.gateAchieved : false },
    });
    await writeChildren(tx, id, slabs, categories);
    return tx.scheme.findUnique({ where: { id }, include: SCHEME_INCLUDE });
  });
}

async function deleteScheme(id) {
  const existing = await prisma.scheme.findUnique({ where: { id } });
  if (!existing) throw makeError("Scheme not found", 404);
  await prisma.scheme.delete({ where: { id } }); // cascades children
  return { deleted: true };
}

async function getScheme(id) {
  const s = await prisma.scheme.findUnique({ where: { id }, include: SCHEME_INCLUDE });
  if (!s) throw makeError("Scheme not found", 404);
  return { ...s, status: schemeStatus(s) };
}

// New scheme with the same slabs/categories/payouts — for the next
// 15-day or monthly period. Dates must be set by the user.
async function duplicateScheme(id, { fromDate, toDate, name } = {}) {
  const s = await getScheme(id);
  const input = {
    brand: s.brand,
    name: name || `${s.name} (copy)`,
    fromDate: fromDate || s.fromDate,
    toDate: toDate || s.toDate,
    notes: s.notes,
    gateEnabled: s.gateEnabled,
    gateText: s.gateText,
    gateFromQty: s.gateFromQty,
    gateMissedPayoutPct: s.gateMissedPayoutPct,
    slabs: s.slabs.map((sl) => ({ minQty: sl.minQty, maxQty: sl.maxQty })),
    categories: s.categories.map((c) => ({
      name: c.name,
      models: c.models,
      countsForSlab: c.countsForSlab,
      payouts: s.slabs.map((sl) => {
        const p = c.payouts.find((x) => x.slabId === sl.id);
        return { payoutType: p?.payoutType || "FIXED", value: p?.value ?? 0 };
      }),
    })),
  };
  return createScheme(input);
}

async function setGateAchieved(id, achieved) {
  const s = await prisma.scheme.findUnique({ where: { id } });
  if (!s) throw makeError("Scheme not found", 404);
  return prisma.scheme.update({ where: { id }, data: { gateAchieved: !!achieved } });
}

// Base price (DP or any price) for one model in one scheme. Empty → removed
async function setModelPrice(id, { model, basePrice, label }) {
  const s = await prisma.scheme.findUnique({ where: { id } });
  if (!s) throw makeError("Scheme not found", 404);
  const m = String(model || "").trim();
  if (!m) throw makeError("Model is required");
  if (basePrice === "" || basePrice == null) {
    await prisma.schemeModelPrice.deleteMany({ where: { schemeId: id, model: m } });
    return { removed: true };
  }
  const price = round2(basePrice);
  if (!(price > 0)) throw makeError("Enter a price above zero");
  return prisma.schemeModelPrice.upsert({
    where: { schemeId_model: { schemeId: id, model: m } },
    create: { schemeId: id, model: m, basePrice: price, label: String(label || "DP").trim() || "DP" },
    update: { basePrice: price, label: String(label || "DP").trim() || "DP" },
  });
}

// =========================================================
// CALCULATION
// =========================================================
function findSlabIndex(slabs, qty) {
  let idx = -1;
  slabs.forEach((s, i) => { if (qty >= s.minQty) idx = i; });
  return idx;
}

// Payout of every category at a given slab index for the counted units
function computePayout(scheme, catData, slabIdx) {
  const slab = scheme.slabs[slabIdx];
  let total = 0;
  const categories = catData.map((c) => {
    const rule = slab ? c.category.payouts.find((p) => p.slabId === slab.id) : null;
    let amount = 0;
    const models = c.models.map((m) => {
      let mAmount = 0;
      if (rule && rule.payoutType === "FIXED") mAmount = rule.value * m.units;
      if (rule && rule.payoutType === "PERCENT" && m.basePrice) mAmount = (rule.value / 100) * m.basePrice * m.units;
      mAmount = round2(mAmount);
      amount += mAmount;
      return { ...m, amount: mAmount };
    });
    amount = round2(amount);
    total += amount;
    return { rule: rule ? { payoutType: rule.payoutType, value: rule.value } : null, amount, models };
  });
  return { total: round2(total), categories };
}

async function computeTracker(scheme) {
  const from = startOfDay(scheme.fromDate);
  const to = endOfDay(scheme.toDate);
  const brandKey = normalizeText(scheme.brand);

  const items = await prisma.saleItem.findMany({
    where: {
      sale: { invoiceDate: { gte: from, lte: to }, status: { notIn: ["HOLD", "CANCELLED"] } },
    },
    include: {
      sale: { select: { id: true, invoiceNo: true, invoiceDate: true, customerName: true } },
      imeis: { select: { trackingNumber: true } },
      returnItems: { include: { return: { select: { status: true, returnDate: true, createdAt: true, creditNoteNo: true } } } },
    },
  });

  const cats = scheme.categories.map((c) => ({ category: c, keys: splitKeys(c.models), byModel: new Map() }));
  const priceByModel = new Map(scheme.modelPrices.map((p) => [normalizeText(p.model), p]));
  const unmatched = new Map(); // brand items that fit no category

  for (const it of items) {
    if (brandKey && normalizeText(it.brand) !== brandKey) continue;
    // Returns made up to the scheme end reduce the count
    const returned = it.returnItems
      .filter((r) => r.return.status !== "CANCELLED" && new Date(r.return.returnDate || r.return.createdAt) <= to)
      .reduce((a, r) => a + Number(r.returnQty || 0), 0);
    const units = Number(it.qty || 0) - returned;
    const cat = cats.find((c) => modelMatches(it.model, c.keys));
    if (!cat) {
      if (units > 0) {
        const key = it.model || it.itemName || "(no model)";
        unmatched.set(key, (unmatched.get(key) || 0) + units);
      }
      continue;
    }
    const modelName = (it.model || it.itemName || "").trim();
    const mk = normalizeText(modelName);
    if (!cat.byModel.has(mk)) cat.byModel.set(mk, { model: modelName, units: 0, returned: 0, costSum: 0, costQty: 0, bills: [] });
    const m = cat.byModel.get(mk);
    m.units += units;
    m.returned += returned;
    if (Number(it.purchasePrice) > 0) { m.costSum += Number(it.purchasePrice) * Number(it.qty || 0); m.costQty += Number(it.qty || 0); }
    m.bills.push({
      invoiceNo: it.sale.invoiceNo,
      invoiceDate: it.sale.invoiceDate,
      customerName: it.sale.customerName,
      qty: Number(it.qty || 0),
      returned,
      imeis: it.imeis.map((i) => i.trackingNumber),
    });
  }

  const catData = cats.map((c) => {
    const models = [...c.byModel.values()]
      .filter((m) => m.units > 0 || m.returned > 0)
      .map((m) => {
        const set = priceByModel.get(normalizeText(m.model));
        const purchaseAvg = m.costQty ? round2(m.costSum / m.costQty) : null;
        return {
          model: m.model,
          units: m.units,
          returned: m.returned,
          basePrice: set ? set.basePrice : purchaseAvg,
          basePriceSource: set ? set.label : purchaseAvg ? "Purchase price" : null,
          priceEntered: !!set,
          purchasePriceAvg: purchaseAvg,
          bills: m.bills.sort((a, b) => new Date(a.invoiceDate) - new Date(b.invoiceDate)),
        };
      })
      .sort((a, b) => b.units - a.units);
    return {
      category: c.category,
      units: models.reduce((a, m) => a + m.units, 0),
      models,
    };
  });

  const slabQty = catData.filter((c) => c.category.countsForSlab).reduce((a, c) => a + c.units, 0);
  const slabIdx = findSlabIndex(scheme.slabs, slabQty);
  const current = computePayout(scheme, catData, slabIdx);

  const gateApplies = scheme.gateEnabled && slabIdx >= 0 && slabQty >= (scheme.gateFromQty || 0);
  const gateFactor = gateApplies && !scheme.gateAchieved ? scheme.gateMissedPayoutPct / 100 : 1;
  const expected = round2(current.total * gateFactor);

  // What the units already sold would earn at the next slab
  let next = null;
  if (slabIdx + 1 < scheme.slabs.length) {
    const ns = scheme.slabs[slabIdx + 1];
    const atNext = computePayout(scheme, catData, slabIdx + 1);
    const nextGate = scheme.gateEnabled && ns.minQty >= (scheme.gateFromQty || 0) && !scheme.gateAchieved
      ? scheme.gateMissedPayoutPct / 100 : 1;
    const atNextTotal = round2(atNext.total * nextGate);
    next = {
      slabIndex: slabIdx + 1,
      minQty: ns.minQty,
      unitsNeeded: ns.minQty - slabQty,
      payoutOnCurrentUnits: atNextTotal,
      extra: round2(atNextTotal - expected),
      gateWillApply: nextGate !== 1,
    };
  }

  const missingPrices = [];
  catData.forEach((c, ci) => {
    const rule = current.categories[ci].rule;
    if (rule?.payoutType === "PERCENT") {
      c.models.forEach((m) => { if (!m.priceEntered) missingPrices.push(m.model); });
    }
  });

  const status = schemeStatus(scheme);
  const today = startOfDay(new Date());
  const daysLeft = status === "RUNNING" ? Math.round((startOfDay(scheme.toDate) - today) / 86400000) : null;

  return {
    scheme: {
      id: scheme.id,
      brand: scheme.brand,
      name: scheme.name,
      fromDate: scheme.fromDate,
      toDate: scheme.toDate,
      notes: scheme.notes,
      status,
      daysLeft,
      gateEnabled: scheme.gateEnabled,
      gateText: scheme.gateText,
      gateFromQty: scheme.gateFromQty,
      gateAchieved: scheme.gateAchieved,
      gateMissedPayoutPct: scheme.gateMissedPayoutPct,
      slabs: scheme.slabs.map((s) => ({ id: s.id, minQty: s.minQty, maxQty: s.maxQty })),
    },
    slabQty,
    currentSlabIndex: slabIdx,
    grossPayout: current.total,
    gateApplies,
    gateFactor,
    expectedPayout: expected,
    next,
    categories: catData.map((c, i) => ({
      id: c.category.id,
      name: c.category.name,
      modelKeys: c.category.models,
      countsForSlab: c.category.countsForSlab,
      units: c.units,
      rule: current.categories[i].rule,
      // the rate at every slab, for the rate card on screen
      ratesBySlab: scheme.slabs.map((s) => {
        const p = c.category.payouts.find((x) => x.slabId === s.id);
        return p ? { payoutType: p.payoutType, value: p.value } : null;
      }),
      amount: current.categories[i].amount,
      models: current.categories[i].models,
    })),
    missingPrices: [...new Set(missingPrices)],
    unmatchedModels: [...unmatched.entries()].map(([model, units]) => ({ model, units })).sort((a, b) => b.units - a.units),
  };
}

async function getTracker(id) {
  const s = await prisma.scheme.findUnique({ where: { id }, include: SCHEME_INCLUDE });
  if (!s) throw makeError("Scheme not found", 404);
  return computeTracker(s);
}

// List with headline numbers. filter: RUNNING | UPCOMING | ENDED | ALL
async function listSchemes({ filter = "ALL", brand } = {}) {
  const schemes = await prisma.scheme.findMany({
    where: brand ? { brand } : {},
    include: SCHEME_INCLUDE,
    orderBy: [{ fromDate: "desc" }, { id: "desc" }],
  });
  const rows = [];
  for (const s of schemes) {
    const status = schemeStatus(s);
    if (filter !== "ALL" && status !== filter) continue;
    const t = status === "UPCOMING" ? null : await computeTracker(s);
    rows.push({
      id: s.id,
      brand: s.brand,
      name: s.name,
      fromDate: s.fromDate,
      toDate: s.toDate,
      status,
      daysLeft: t?.scheme.daysLeft ?? null,
      slabCount: s.slabs.length,
      categoryCount: s.categories.length,
      slabQty: t?.slabQty ?? 0,
      currentSlabIndex: t?.currentSlabIndex ?? -1,
      currentSlab: t && t.currentSlabIndex >= 0 ? s.slabs[t.currentSlabIndex] : null,
      expectedPayout: t?.expectedPayout ?? 0,
      next: t?.next ?? null,
      missingPrices: t?.missingPrices.length ?? 0,
    });
  }
  const brands = [...new Set(schemes.map((s) => s.brand))].sort();
  return { rows, brands };
}

module.exports = {
  listSchemes,
  getScheme,
  createScheme,
  updateScheme,
  deleteScheme,
  duplicateScheme,
  getTracker,
  setGateAchieved,
  setModelPrice,
  // exported for tests
  _internal: { modelMatches, splitKeys, findSlabIndex, computeTracker },
};