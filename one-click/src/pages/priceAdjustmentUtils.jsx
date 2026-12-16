// src/pages/priceAdjustmentUtils.js — small helpers shared by the two Price Adjustment screens
import { useEffect, useState } from 'react';
import { companyAPI } from '../api/axios';

export const inr = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const rs = (n) => `₹${inr(n)}`;
export const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
export const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/ /g, '-') : '';
export const isoDay = (d = new Date()) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
export const monthStart = () => { const x = new Date(); return isoDay(new Date(x.getFullYear(), x.getMonth(), 1)); };

export const KIND = {
  PRICE_DROP: { label: 'Price drop', short: 'Drop', pill: 'pa-pill-good' },
  PRICE_INCREASE: { label: 'Price increase', short: 'Increase', pill: 'pa-pill-bad' },
  SALE_PRICE: { label: 'Selling price change', short: 'Selling price', pill: 'pa-pill-plain' },
};
export const DOC = {
  GST_NOTE: 'GST note',
  COMMERCIAL_NOTE: 'Commercial note (no GST)',
  PENDING: 'Document pending',
};

// Company name for printouts (Settings → Company); falls back to SMART STS
export function useCompanyName(fallback = 'SMART STS') {
  const [name, setName] = useState(fallback);
  useEffect(() => {
    companyAPI.get().then((res) => {
      const c = res?.data && typeof res.data === 'object' ? res.data : res;
      if (c?.name && c.name !== 'My Company') setName(c.name);
    }).catch(() => {});
  }, []);
  return name;
}

// Toast in the app's existing ms-toast style
export function useToast() {
  const [toast, setToast] = useState(null);
  const show = (type, msg) => { setToast({ type, msg }); setTimeout(() => setToast(null), 3500); };
  const node = toast ? <div className={`ms-toast ms-toast-${toast.type}`}>{toast.msg}</div> : null;
  return [node, show];
}

// Print ONE element (a memo / voucher) on its own, in a hidden mini-page.
// It uses its OWN print styles below and none of the app's stylesheets, so
// no app CSS (PrintReport.css, App.css, themes) can hide or restyle it.
const OWN_PRINT_CSS = `
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; color: #000; }
  body { padding: 10mm 12mm; font-family: 'Segoe UI', Arial, sans-serif; font-size: 11.5px; }
  .pr-print-only { display: block !important; visibility: visible !important; }
  .pr-ph-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
  .pr-ph-company { font-size: 20px; font-weight: 800; letter-spacing: .02em; }
  .pr-ph-tagline { font-size: 10.5px; color: #444; margin-top: 2px; }
  .pr-ph-right { text-align: right; }
  .pr-ph-title { font-size: 15px; font-weight: 800; letter-spacing: .04em; }
  .pr-ph-meta { font-size: 11px; color: #333; margin-top: 2px; }
  .pr-ph-filter { font-weight: 700; }
  .pr-ph-rule { border: 0; border-top: 2px solid #000; margin: 10px 0 12px; }
  .pr-ps-strip { display: flex; flex-wrap: wrap; gap: 0; border: 1px solid #999; margin-bottom: 12px; }
  .pr-ps-cell { flex: 1 1 0; min-width: 110px; padding: 6px 10px; border-right: 1px solid #ccc; }
  .pr-ps-cell:last-child { border-right: 0; }
  .pr-ps-label { display: block; font-size: 9.5px; text-transform: uppercase; letter-spacing: .04em; color: #555; }
  .pr-ps-value { display: block; font-size: 12.5px; font-weight: 700; margin-top: 2px; }
  .pr-pt { width: 100%; border-collapse: collapse; font-size: 11px; }
  .pr-pt-th { text-align: left; background: #eee; border: 1px solid #999; padding: 5px 6px; font-size: 10px; text-transform: uppercase; }
  .pr-pt-td { border: 1px solid #bbb; padding: 5px 6px; vertical-align: top; }
  .pr-pt-sr { width: 34px; text-align: center; }
  .pr-pt-bold { font-weight: 700; }
  .pr-pt-blue { color: #1d4ed8; }
  .pr-pt-alt td { background: #f7f7f7; }
  .pa-num, .rp-num { text-align: right; }
  tfoot .pr-pt-td { font-weight: 700; background: #f3f3f3; }
  .pr-pf-row { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 18px; font-size: 10px; color: #444; gap: 20px; }
  .pr-pf-sig { border-top: 1px solid #000; padding-top: 4px; min-width: 170px; text-align: center; color: #000; font-size: 11px; }
  p { line-height: 1.5; }
  @page { margin: 8mm; }
`;

export function printElement(el, title = 'Print') {
  if (!el) return;
  const frame = document.createElement('iframe');
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '1px', height: '1px', border: '0', opacity: '0' });
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>${OWN_PRINT_CSS}</style></head><body>${el.outerHTML}</body></html>`);
  doc.close();
  setTimeout(() => {
    try { frame.contentWindow.focus(); frame.contentWindow.print(); } finally {
      setTimeout(() => frame.remove(), 1000);
    }
  }, 150);
}