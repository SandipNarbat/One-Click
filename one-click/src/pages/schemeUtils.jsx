// src/pages/schemeUtils.js — shared by Schemes.jsx and SchemeTracker.jsx
export const money = (v) => Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB') : '—');
export const slabLabel = (s) => (s ? (s.maxQty == null ? `${s.minQty}+` : `${s.minQty}–${s.maxQty}`) : '—');
export const STATUS_LABEL = { RUNNING: 'Running', UPCOMING: 'Upcoming', ENDED: 'Ended', DISABLED: 'Disabled' };
