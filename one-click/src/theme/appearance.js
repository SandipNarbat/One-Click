// src/theme/appearance.js
// Applies the shop's chosen look to the whole ERP by setting the theme.css
// knobs on <html>. Saved in the database (same look on every PC) and cached
// on this PC so the app opens in the right look instantly.
import { appearanceAPI } from '../api/axios';

export const DEFAULTS = {
  mode: 'light', fontScale: 1.1, minFont: 11, boldBoost: 100,
  brand: '#4f46e5', navbarBg: '', tableHead: '', rowHeight: 36,
};
const CACHE_KEY = 'appearance';
const EVENT = 'appearance-change';

export function cachedAppearance() {
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch { cached = null; }
  if (cached && typeof cached === 'object') return { ...DEFAULTS, ...cached };
  // first run after this update: keep the mode chosen with the old toggle
  const old = (() => { try { return localStorage.getItem('theme'); } catch { return null; } })();
  return { ...DEFAULTS, ...(old === 'dark' || old === 'light' ? { mode: old } : {}) };
}

function cache(a) { try { localStorage.setItem(CACHE_KEY, JSON.stringify(a)); localStorage.setItem('theme', a.mode); } catch { /* private mode */ } }

// Text colour that stays readable on a given background
export function readableOn(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return '#ffffff';
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#0f172a' : '#ffffff';
}

export function applyAppearance(a) {
  const root = document.documentElement;
  const st = root.style;
  root.setAttribute('data-theme', a.mode === 'dark' ? 'dark' : 'light');
  st.setProperty('--fs-scale', String(a.fontScale));
  st.setProperty('--fs-min', `${a.minFont}px`);
  st.setProperty('--fw-boost', String(a.boldBoost));
  st.setProperty('--brand', a.brand);
  st.setProperty('--brand-contrast', readableOn(a.brand));
  st.setProperty('--table-row-h', `calc(${a.rowHeight}px * var(--fs-scale))`);
  if (a.navbarBg) {
    root.setAttribute('data-navbar-custom', '');
    st.setProperty('--navbar-bg', a.navbarBg);
    st.setProperty('--navbar-text', readableOn(a.navbarBg));
  } else {
    root.removeAttribute('data-navbar-custom');
    st.removeProperty('--navbar-bg'); st.removeProperty('--navbar-text');
  }
  if (a.tableHead) { root.setAttribute('data-table-head', ''); st.setProperty('--table-head-user', a.tableHead); }
  else { root.removeAttribute('data-table-head'); st.removeProperty('--table-head-user'); }
}

function announce(a) { window.dispatchEvent(new CustomEvent(EVENT, { detail: a })); }
export function onAppearanceChange(fn) {
  const h = (e) => fn(e.detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

// Call once at start-up (main.jsx): cached look now, the shop's saved look when it arrives
export function initAppearance() {
  const local = cachedAppearance();
  applyAppearance(local);
  appearanceAPI.get()
    .then((a) => { if (a && a.saved) { const v = { ...DEFAULTS, ...a }; cache(v); applyAppearance(v); announce(v); } })
    .catch(() => { /* server not up yet — keep the cached look */ });
}

// Save (all or part). Applied and cached on this PC first, so the screen
// changes even if the server is down; the error is still reported.
export async function saveAppearance(partial) {
  const next = { ...cachedAppearance(), ...partial };
  cache(next); applyAppearance(next); announce(next);
  const saved = await appearanceAPI.save(next);
  const v = { ...DEFAULTS, ...saved };
  cache(v); applyAppearance(v); announce(v);
  return v;
}

export async function resetAppearance() {
  const v = { ...DEFAULTS, ...(await appearanceAPI.reset()) };
  cache(v); applyAppearance(v); announce(v);
  return v;
}
