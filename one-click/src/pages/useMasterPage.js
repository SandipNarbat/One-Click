// src/hooks/useMasterPage.js
// Shared helpers for every master page (Customer, Supplier, Product, Sales Person…).
// Pair it with the shared stylesheet:  import '../styles/masterList.css';
//
//   useFitScreen(ref)  – page is exactly one screen tall, so it never scrolls
//   useListSearch(...) – search box + ↑ ↓ Enter Esc for the list
//   matchQuery(...)    – text + phone-number matching used by the search
import { useState, useEffect, useRef, useLayoutEffect } from 'react';

export const lower = (v) => String(v ?? '').toLowerCase();
export const digitsOnly = (v) => String(v ?? '').replace(/\D/g, '');

// ── Fit the page to the screen ──────────────────────────────────────────
// Measures instead of guessing: set the height to what's left below the
// box's top edge, then check every scrolling box around it (and the window).
// If any still scrolls by N pixels — e.g. because of the layout footer —
// take N pixels off.
//   const fitRef = useRef(null);  useFitScreen(fitRef);
//   <div ref={fitRef} className="ms-page ml-page">
export function useFitScreen(ref, minWidth = 1100) {
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      if (window.innerWidth < minWidth) { el.style.height = ''; return; } // small screens scroll normally

      const scrollers = [];
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const oy = getComputedStyle(p).overflowY;
        if (oy === 'auto' || oy === 'scroll') scrollers.push(p);
      }
      scrollers.push(document.scrollingElement || document.documentElement);
      scrollers.forEach(sc => { sc.scrollTop = 0; });

      const overflow = () => Math.max(0, ...scrollers.map(sc => sc.scrollHeight - sc.clientHeight));

      let h = Math.floor(window.innerHeight - el.getBoundingClientRect().top);
      el.style.height = `${h}px`;
      // Shrink only while it actually reduces the scroll. Some overflow (a
      // layout's own padding/footer) doesn't depend on this page's height;
      // shrinking for it would just leave an empty gap at the bottom.
      let extra = overflow();
      for (let i = 0; i < 4 && extra > 0; i++) {
        el.style.height = `${h - extra}px`;
        const after = overflow();
        if (after >= extra) { el.style.height = `${h}px`; break; } // didn't help: undo and stop
        h -= extra;
        extra = after;
      }
    };
    fit();
    const late = setTimeout(fit, 300);   // again after fonts / layout settle
    window.addEventListener('resize', fit);
    return () => { clearTimeout(late); window.removeEventListener('resize', fit); };
  }, [ref, minWidth]);
}

// ── Search matching ─────────────────────────────────────────────────────
// True when the query q (already lower-cased) appears in any text field, or —
// when q is a number — in any phone-type field, compared digits-only
// ("98765 43210", "+91 9876543210" and "9876543210" all match).
export function matchQuery(q, textFields = [], phoneFields = []) {
  if (!q) return true;
  if (textFields.map(lower).join(' | ').includes(q)) return true;
  let qDigits = digitsOnly(q);
  if (phoneFields.length && qDigits && /^[\d\s+\-()]+$/.test(q)) {
    if (qDigits.length > 10) qDigits = qDigits.slice(-10);   // drop a typed +91
    return phoneFields.some(p => digitsOnly(p).includes(qDigits));
  }
  return false;
}

// ── Search box + keyboard for the list ──────────────────────────────────
//   const { search, setSearch, q, filtered, activeIdx, listRef, handleSearchKey }
//     = useListSearch(items, (item, q) => matchQuery(q, [...]), (item) => handleSelect(item));
//   <div ref={listRef}> … <tr data-active={q && i === activeIdx ? 'true' : 'false'}>
export function useListSearch(items, matches, onPick) {
  const [search, setSearch] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const listRef = useRef(null);

  const q = search.trim().toLowerCase();
  const filtered = items.filter(it => matches(it, q));

  useEffect(() => { setActiveIdx(0); }, [search]);

  useEffect(() => {
    const row = listRef.current?.querySelector('tr[data-active="true"]');
    row?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx]);

  const handleSearchKey = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx(i => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx(i => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (filtered[activeIdx]) onPick(filtered[activeIdx]);
    } else if (e.key === 'Escape') {
      setSearch('');
    }
  };

  return { search, setSearch, q, filtered, activeIdx, listRef, handleSearchKey };
}

// ── Unsaved-changes guard ───────────────────────────────────────────────
// Stops a click on a list row from silently wiping what you typed.
// "Unsaved" = the form differs from how it looked when the record was opened
// (or from the empty form, for a new record). Nothing is written to the
// database here — only ADD / SAVE do that.
//
//   const unsaved = useUnsavedGuard(form, EMPTY_FORM);
//   in handleSelect:  setForm(next); unsaved.setBaseline(next);
//   in handleClear:   unsaved.reset(EMPTY_FORM);
//   row click:        unsaved.guard(record, handleSelect)
//   bar:              {unsaved.pending && …  unsaved.confirmDiscard / unsaved.cancelDiscard}
export function useUnsavedGuard(form, emptyForm) {
  const [baseline, setBaseline] = useState(emptyForm);
  const [pending, setPending] = useState(null);   // { record, open } waiting for an answer

  const isDirty = JSON.stringify(form) !== JSON.stringify(baseline);

  const guard = (record, open) => {
    if (isDirty) setPending({ record, open });
    else open(record);
  };
  const confirmDiscard = () => {
    const p = pending;
    setPending(null);
    if (p) p.open(p.record);
  };
  const cancelDiscard = () => setPending(null);
  const reset = (to) => { setBaseline(to); setPending(null); };

  return { isDirty, pending, guard, confirmDiscard, cancelDiscard, setBaseline, reset };
}
