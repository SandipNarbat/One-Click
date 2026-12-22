// src/utils/gst.js — small GST helpers shared by billing and settings.

// "Final Rate": the user typed the exact total. The rate worked back from it
// is rounded to paise, so tax calculated from that rate (rate × %) can be a
// paisa off. Set tax = total − taxable instead, so the parts always add up
// to the typed total. CGST/SGST split as evenly as possible (they differ by
// at most 1 paisa, the usual accounting practice).
export function balanceTaxToTotal(item, target) {
  const total = Number(target);
  if (!Number.isFinite(total) || total < 0 || item.taxType === 'Exempt') return item;
  const taxable = Math.max(0, (Number(item.qty) || 0) * (Number(item.price) || 0) - (Number(item.discountAmount) || 0));
  const taxPaise = Math.round(total * 100) - Math.round(taxable * 100);
  if (taxPaise < 0) return item;
  const out = { ...item };
  if ((Number(item.igstPercent) || 0) > 0) {
    out.igstAmount = (taxPaise / 100).toFixed(2);
  } else if ((Number(item.cgstPercent) || 0) > 0 || (Number(item.sgstPercent) || 0) > 0) {
    const c = Math.ceil(taxPaise / 2);
    out.cgstAmount = (c / 100).toFixed(2);
    out.sgstAmount = ((taxPaise - c) / 100).toFixed(2);
  }
  return out;
}

// GST state codes (first two digits of a GSTIN)
export const GST_STATES = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand',
  '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim',
  '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya',
  '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh',
  '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
};
export function stateCodeFor(name) {
  const n = String(name || '').trim().toLowerCase();
  return Object.keys(GST_STATES).find((k) => GST_STATES[k].toLowerCase() === n) || '';
}

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
// The 15th character of a GSTIN is a check digit over the first 14
function gstinCheckChar(first14) {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = CHARS.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(v / 36) + (v % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36];
}
// Returns '' when fine (or empty), otherwise a message for the user
export function gstinProblem(gstin) {
  const g = String(gstin || '').trim().toUpperCase();
  if (!g) return '';
  if (g.length !== 15) return `GSTIN must be 15 characters (this one has ${g.length}).`;
  if (!GSTIN_RE.test(g)) return 'GSTIN format is not valid (e.g. 27ABCDE1234F1Z5).';
  if (!GST_STATES[g.slice(0, 2)]) return `GSTIN starts with ${g.slice(0, 2)}, which is not a GST state code.`;
  if (gstinCheckChar(g.slice(0, 14)) !== g[14]) return 'GSTIN has a typing mistake (its last character does not match).';
  return '';
}
export function panProblem(pan) {
  const p = String(pan || '').trim().toUpperCase();
  if (!p) return '';
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(p)) return `PAN must be 10 characters: 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F)${p.length !== 10 ? ` — this one has ${p.length}` : ''}.`;
  return '';
}
