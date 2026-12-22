// server/services/appearance.service.js
// The look of the whole ERP, stored once in the database (app_settings,
// key "appearance") so every PC in the shop looks the same.
const prisma = require('../prisma/prisma');

const KEY = 'appearance';
const DEFAULTS = {
  mode: 'light',        // light | dark
  fontScale: 1.1,       // --fs-scale
  minFont: 11,          // --fs-min (px)
  boldBoost: 100,       // --fw-boost
  brand: '#4f46e5',     // --brand
  navbarBg: '',         // '' = theme default
  tableHead: '',        // '' = theme default
  rowHeight: 36,        // --table-row-h base (px)
};
const ALLOWED = {
  mode: ['light', 'dark'],
  fontScale: [1, 1.1, 1.2, 1.3],
  minFont: [10, 11, 12, 13],
  boldBoost: [0, 100, 200],
  rowHeight: [32, 36, 40],
};
const HEX = /^#[0-9a-fA-F]{6}$/;

function makeError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

// Keep only known keys with valid values; anything else falls back to the default
function clean(input = {}, { strict = false } = {}) {
  const out = { ...DEFAULTS };
  for (const [k, list] of Object.entries(ALLOWED)) {
    if (input[k] === undefined) continue;
    const v = typeof DEFAULTS[k] === 'number' ? Number(input[k]) : String(input[k]);
    if (!list.includes(v)) { if (strict) throw makeError(`Invalid ${k}: ${input[k]}`); continue; }
    out[k] = v;
  }
  if (input.brand !== undefined) {
    if (HEX.test(String(input.brand))) out.brand = String(input.brand).toLowerCase();
    else if (strict) throw makeError('Brand colour must look like #4f46e5');
  }
  for (const k of ['navbarBg', 'tableHead']) {
    if (input[k] === undefined) continue;
    const v = String(input[k] || '');
    if (v === '' || HEX.test(v)) out[k] = v.toLowerCase();
    else if (strict) throw makeError(`${k} must be empty or look like #1e293b`);
  }
  return out;
}

async function getAppearance() {
  const row = await prisma.appSetting.findUnique({ where: { key: KEY } });
  if (!row) return { ...DEFAULTS, saved: false };
  let parsed = {};
  try { parsed = JSON.parse(row.value); } catch { parsed = {}; }
  return { ...clean(parsed), saved: true, updatedAt: row.updatedAt };
}

async function saveAppearance(input = {}) {
  const current = await getAppearance();
  const merged = clean({ ...current, ...input }, { strict: true });  // a partial save (e.g. just mode) keeps the rest
  const value = JSON.stringify(merged);
  const row = await prisma.appSetting.upsert({
    where: { key: KEY },
    update: { value },
    create: { key: KEY, value },
  });
  return { ...merged, saved: true, updatedAt: row.updatedAt };
}

async function resetAppearance() {
  await prisma.appSetting.deleteMany({ where: { key: KEY } });
  return { ...DEFAULTS, saved: false };
}

module.exports = { DEFAULTS, getAppearance, saveAppearance, resetAppearance };
