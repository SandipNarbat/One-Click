// src/pages/SalesReturn.jsx
import { useState,useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { saleReturnAPI, salesPersonAPI } from '../api/axios';
// import Saleslayout from '../components/Saleslayout';
import useEnterNavigation from '../hooks/useEnterNavigation';
import useDialog from '../hooks/useDialog';

import '../styles/masterStyles.css';
import './SalesReturn.css';

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
// Local date — toISOString() is UTC and gives yesterday's date before 5:30 AM IST
const todayLocal = () => new Date().toLocaleDateString('en-CA');

const EMPTY_FORM = {
  returnDate: todayLocal(),
  salesPersonId: '',
  reason: '',
  referenceNo: '',
  returnMode: 'FULL',       // FULL | PARTIAL — UI convenience only, prefills quantities
  pickupDelivery: 'Pick-up',
  notes: '',
  transport: '',
  vehicleNo: '',
  ewayBillNo: '',
  refundMode: 'Cash',       // Cash | Credit Note — maps to backend's returnType
};

const REASONS = ['Product defective', 'Wrong item delivered', 'Customer changed mind', 'Price mismatch', 'Other'];

export default function SalesReturn() {
  const pageRef = useRef(null);
  useEnterNavigation(pageRef);
  const { askConfirm, dialog } = useDialog();
  const [form, setForm] = useState(EMPTY_FORM);
  const [salesPersons, setSalesPersons] = useState([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);

  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoiceMatches, setInvoiceMatches] = useState([]);
  const [loadedSale, setLoadedSale] = useState(null);
  const [originalItems, setOriginalItems] = useState([]);
  const [items, setItems] = useState([]);
  const [scanValue, setScanValue] = useState('');

  // const pageRef = useRef(null);
  const invoiceRef = useRef(null);
  const scanRef = useRef(null);

  const showToast = (type, msg) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    (async () => {
      try { const res = await salesPersonAPI.getAll(); setSalesPersons(res.data || res || []); } catch { }
    })();
  }, []);

  const handleChange = (e) => setForm(f => ({ ...f, [e.target.name]: e.target.value }));

  // ── Per-row math — mirrors sale.service.js / saleReturn.service.js
  // exactly: discount subtracted before GST. The backend recomputes this
  // authoritatively from the ORIGINAL SaleItem on save (it never trusts
  // amounts sent from here) — this is purely for the on-screen preview,
  // so what you see matches what actually gets saved.
  const computeReturnLine = (it) => {
    const qty = Number(it.returnQty) || 0;
    const gross = round2(qty * (Number(it.price) || 0));
    const discountAmount = round2(gross * ((Number(it.discountPercent) || 0) / 100));
    const taxable = round2(gross - discountAmount);
    const cgstAmount = round2(taxable * ((Number(it.cgstPercent) || 0) / 100));
    const sgstAmount = round2(taxable * ((Number(it.sgstPercent) || 0) / 100));
    const igstAmount = round2(taxable * ((Number(it.igstPercent) || 0) / 100));
    const amount = round2(taxable + cgstAmount + sgstAmount + igstAmount);
    return { ...it, discountAmount, cgstAmount, sgstAmount, igstAmount, amount };
  };

  // ── Find & load an invoice ───────────────────────────────────────
  const handleFindInvoice = async () => {
    if (!invoiceSearch.trim()) return showToast('error', 'Enter an invoice number');
    setLoading(true);
    try {
      const results = await saleReturnAPI.search('invoiceNo', invoiceSearch.trim());
      if (!results || results.length === 0) {
        setInvoiceMatches([]);
        return showToast('error', 'No matching invoice found');
      }
      if (results.length > 1) {
        setInvoiceMatches(results);
        return;
      }
      await loadSale(results[0].id);
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  const loadSale = async (saleId) => {
    setLoading(true);
    try {
      const data = await saleReturnAPI.getReturnableItems(saleId);
      setLoadedSale(data.sale);
      // A pay-later bill with money still due can only be returned against
      // its balance — default to Credit Note so the cashier doesn't hit the
      // backend's refusal.
      if (data.sale.paymentType === 'Credit') setForm(f => ({ ...f, refundMode: 'Credit Note' }));
      const returnable = data.items.filter(it => it.returnableQty > 0);
      setOriginalItems(returnable);
      setItems(returnable.map(it => computeReturnLine({
        ...it,
        saleItemId: it.id,   // IMPORTANT
        ...initialSelection(it, form.returnMode),
      })));
      setInvoiceSearch(data.sale.invoiceNo);
      setInvoiceMatches([]);
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  // Full = every returnable unit; Partial = start at zero. For IMEI lines
  // the quantity always equals the number of IMEIs ticked.
  function initialSelection(it, mode) {
    const imeiIds = it.returnableImeis?.map(i => i.id) || [];
    if (imeiIds.length) {
      const selected = mode === 'FULL' ? imeiIds : [];
      return { selectedImeiIds: selected, returnQty: selected.length };
    }
    return { selectedImeiIds: [], returnQty: mode === 'FULL' ? it.returnableQty : 0 };
  }

  // Switching Full/Partial re-fills every row's return qty at once.
  const handleReturnModeChange = (mode) => {
    setForm(f => ({ ...f, returnMode: mode }));
    setItems(prev => prev.map(it => computeReturnLine({ ...it, ...initialSelection(it, mode) })));
  };

  const toggleImei = (idx, imeiId) => {
    setItems(prev => prev.map((it, i) => {
      if (i !== idx) return it;
      const sel = it.selectedImeiIds.includes(imeiId)
        ? it.selectedImeiIds.filter(x => x !== imeiId)
        : [...it.selectedImeiIds, imeiId];
      return computeReturnLine({ ...it, selectedImeiIds: sel, returnQty: sel.length });
    }));
  };

  const handleQtyChange = (idx, value) => {
    const max = items[idx]?.returnableQty ?? Infinity;
    const clamped = Math.min(Number(value) || 0, max);
    setItems(prev => prev.map((it, i) => (i === idx ? computeReturnLine({ ...it, returnQty: clamped }) : it)));
  };

  const handleRemoveRow = (idx) => setItems(prev => prev.filter((_, i) => i !== idx));

  // Bottom entry row — re-adds a line that was removed, found by
  // name/barcode/IMEI among items still eligible on THIS invoice (can't
  // add anything that wasn't actually sold on it).
  const availableToReAdd = originalItems.filter(oi => !items.some(it => it.saleItemId === oi.id));

  const handleScanAdd = () => {
    const q = scanValue.trim().toLowerCase();
    if (!q) return;
    const match = availableToReAdd.find(oi =>
      oi.itemName?.toLowerCase().includes(q) ||
      oi.barcode?.toLowerCase() === q ||
      oi.imeis?.some(im => im.trackingNumber === q)
    );
    if (!match) return showToast('error', `No returnable item found for "${scanValue}"`);
    setItems(prev => [...prev, computeReturnLine({
      ...match,
      saleItemId: match.id,   // IMPORTANT
      ...initialSelection(match, form.returnMode),
    })]);
    setScanValue('');
  };

  const fmt = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // ── Invoice-level banner: Invoice Amount / Already Returned / Balance ──
  const invoiceAmount = originalItems.reduce((s, it) => s + computeReturnLine({ ...it, returnQty: it.qty }).amount, 0);
  const balanceReturnable = originalItems.reduce((s, it) => s + computeReturnLine({ ...it, returnQty: it.returnableQty }).amount, 0);
  const alreadyReturned = round2(invoiceAmount - balanceReturnable);

  // ── Sidebar totals ──
  const totalItems = items.filter(it => Number(it.returnQty) > 0).length;
  const totalQtyReturn = items.reduce((s, it) => s + (Number(it.returnQty) || 0), 0);
  const subTotal = round2(items.reduce((s, it) => s + round2((Number(it.returnQty) || 0) * (Number(it.price) || 0)), 0));
  const totalDiscount = round2(items.reduce((s, it) => s + (Number(it.discountAmount) || 0), 0));
  const taxableAmount = round2(subTotal - totalDiscount);
  const totalCgst = round2(items.reduce((s, it) => s + (Number(it.cgstAmount) || 0), 0));
  const totalSgst = round2(items.reduce((s, it) => s + (Number(it.sgstAmount) || 0), 0));
  const totalIgst = round2(items.reduce((s, it) => s + (Number(it.igstAmount) || 0), 0));
  const netBeforeRound = round2(items.reduce((s, it) => s + (Number(it.amount) || 0), 0));
  // Preview only — the backend makes the final call (a return that clears
  // the whole invoice is set to exactly the bill's remaining value).
  const grandTotal = Math.round(netBeforeRound);
  const roundOff = round2(grandTotal - netBeforeRound);

  const handleClear = () => {
    setForm(EMPTY_FORM);
    setInvoiceSearch('');
    setInvoiceMatches([]);
    setLoadedSale(null);
    setOriginalItems([]);
    setItems([]);
    setScanValue('');
  };

  const buildPayload = () => ({
    saleId: loadedSale.id,
    returnType: form.refundMode === 'Cash' ? 'CASH_REFUND' : 'CREDIT_NOTE',
    returnDate: form.returnDate,
    reason: form.reason,
    notes: form.notes,
    priceProtection: 0,
    items: items
      .filter(it => Number(it.returnQty) > 0)
      .map(it => ({
        saleItemId: it.saleItemId,
        returnQty: Number(it.returnQty),
        saleImeiIds: it.returnableImeis?.length ? it.selectedImeiIds : undefined,
      })),
  });

  const submitReturn = async () => {
    if (!loadedSale) return showToast('error', 'Find and load an invoice first');
    if (!form.reason) return showToast('error', 'Select a reason for return');
    if (!form.returnDate) return showToast('error', 'Select a return date');
    if (items.every(it => !Number(it.returnQty))) return showToast('error', 'Enter a return quantity (or tick an IMEI) for at least one item');
    const isCreditBill = loadedSale.paymentType === 'Credit';
    if (isCreditBill && form.refundMode === 'Cash') {
      const ok = await askConfirm({
        title: 'Cash refund on a Credit bill?',
        message: 'This bill was sold on credit (pay later). A cash refund is only allowed if the customer has already paid the bill in full.\n\nIf money is still due, save the return as a Credit Note instead — it reduces what they owe.',
        confirmText: 'Refund cash',
        cancelText: 'Go back',
      });
      if (!ok) return;
    }

    setLoading(true);
    try {
      const res = await saleReturnAPI.create(buildPayload());
      const saved = res?.data ?? res;
      const what = form.refundMode === 'Cash' ? 'refund' : 'credit note';
      showToast('success', saved?.creditNoteNo
        ? `${saved.creditNoteNo} saved — ${what} ₹${fmt(saved.netAmount)}`
        : `Return saved as ${what}`);
      handleClear();
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  const handleSave = () => submitReturn();

  // ── Keyboard shortcuts, matching the panel shown in the reference UI ──
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'F2') { e.preventDefault(); handleSave(); }
      else if (e.key === 'F3') { e.preventDefault(); handleClear(); }
      else if (e.key === 'F4') { e.preventDefault(); scanRef.current?.focus(); scanRef.current?.select(); }
      else if (e.key === 'F5') { e.preventDefault(); invoiceRef.current?.focus(); invoiceRef.current?.select(); }
      else if (e.key === 'F6') {
        e.preventDefault();
        if (items.length) handleRemoveRow(items.length - 1);
      }
      else if (e.key === 'F9') { e.preventDefault(); window.print(); }
      else if (e.key === 'F12') { e.preventDefault(); showToast('info', 'Settings / Configure page not built yet'); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, loadedSale, form]);

  return (
    <>
      {dialog}
      {toast && <div className={`ms-toast ms-toast-${toast.type}`}>{toast.msg}</div>}

      <div ref={pageRef} className="ms-page">

        {/* ── Page Header ───────────────────────── */}
        <div className="ms-page-header">
            <button
              type="button"
              className="sp-back-btn"
              onClick={() => window.history.back()}
              aria-label="Go back"
              title="Go back"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M19 12H5" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
              <span></span>
            </button>
          <div>
            <h1 className="ms-page-title">Sales Return</h1>
            <p className="se-page-subtitle">
              Create / Edit Sales Return
              <span className="se-shortcut-hint">F2 Save · F3 New · F4 Item Search · F5 Invoice Search · F6 Delete Row · F9 Print</span>
            </p>
          </div>
          <div style={{ display: 'flex', gap: 12 }}>
            <Link to="/sales/all" className="ms-btn ms-btn-show">ALL SALES</Link>
          </div>
        </div>

        {/* ── Main 2-column layout ───────────────── */}
        <div className="se-layout">

          {/* LEFT SIDE */}
          <div className="se-layout-main">

            {/* ── Header Form ───────────────────────── */}
            <div className="ms-form-card sr-header-compact">

              <div className="se-header-grid">
                <div className="se-hfield se-hfield-xs">
                  <label className="se-hlabel">RETURN NO</label>
                  <input className="ms-input ms-input-disabled" value="AUTO" readOnly />
                </div>
                <div className="se-hfield se-hfield-xs">
                  <label className="se-hlabel">RETURN DATE</label>
                  <input className="ms-input" name="returnDate" type="date" value={form.returnDate} onChange={handleChange} />
                </div>

                <div className="se-hfield se-hfield-grow">
                  <label className="se-hlabel">AGAINST INVOICE *</label>
                  <div className="sr-invoice-search">
                    <input className="ms-input m-0"
                      ref={invoiceRef}
                      value={invoiceSearch}
                      onChange={e => setInvoiceSearch(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); handleFindInvoice(); } }}
                      placeholder="Invoice No. (F5)" />
                    <button className="ms-btn ms-btn-edit" onClick={handleFindInvoice} disabled={loading}>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                    </button>
                  </div>
                  {invoiceMatches.length > 0 && (
                    <div className="sr-invoice-matches">
                      {invoiceMatches.map(s => (
                        <div key={s.id} className="sr-invoice-match-row" onClick={() => loadSale(s.id)}>
                          <strong>{s.invoiceNo}</strong> — {s.customerName} — {new Date(s.invoiceDate).toLocaleDateString('en-GB')}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="se-hfield se-hfield-sm">
                  <label className="se-hlabel">INVOICE DATE</label>
                  <input className="ms-input ms-input-disabled"
                    value={loadedSale?.invoiceDate ? new Date(loadedSale.invoiceDate).toLocaleDateString('en-GB') : '—'} readOnly />
                </div>
                <div className="se-hfield se-hfield-grow">
                  <label className="se-hlabel">CUSTOMER *</label>
                  <input className="ms-input ms-input-disabled" value={loadedSale?.customerName || loadedSale?.customer?.customerName || '—'} readOnly />
                </div>
              </div>

              <div className="se-header-grid se-header-grid-sub">
                <div className="se-hfield se-hfield-sm">
                  <label className="se-hlabel">SALES PERSON</label>
                  <select className="ms-select" name="salesPersonId" value={form.salesPersonId} onChange={handleChange}>
                    <option value="">Select</option>
                    {salesPersons.map(sp => <option key={sp.id} value={sp.id}>{sp.name}</option>)}
                  </select>
                </div>
                <div className="se-hfield se-hfield-sm">
                  <label className="se-hlabel">REASON FOR RETURN *</label>
                  <select className="ms-select" name="reason" value={form.reason} onChange={handleChange}>
                    <option value="">Select reason</option>
                    {REASONS.map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
                <div className="se-hfield se-hfield-sm">
                  <label className="se-hlabel">REFERENCE NO</label>
                  <input className="ms-input" name="referenceNo" value={form.referenceNo} onChange={handleChange} placeholder="Optional" />
                </div>
                <div className="se-hfield se-hfield-sm">
                  <label className="se-hlabel">RETURN TYPE</label>
                  <select className="ms-select" value={form.returnMode} onChange={e => handleReturnModeChange(e.target.value)}>
                    <option value="FULL">Full Return</option>
                    <option value="PARTIAL">Partial Return</option>
                  </select>
                </div>
                <div className="se-hfield se-hfield-sm">
                  <label className="se-hlabel">PICK-UP / DELIVERY</label>
                  <select className="ms-select" name="pickupDelivery" value={form.pickupDelivery} onChange={handleChange}>
                    <option value="Pick-up">Pick-up</option>
                    <option value="Customer Drop-off">Customer Drop-off</option>
                  </select>
                </div>
              </div>

              {loadedSale && (
                <div className="sr-banner">
                  <span>📄 Invoice Amount: <strong>₹{fmt(invoiceAmount)}</strong></span>
                  <span>Already Returned: <strong>₹{fmt(alreadyReturned)}</strong></span>
                  <span>Balance Returnable: <strong>₹{fmt(balanceReturnable)}</strong></span>
                </div>
              )}
            </div>

            {/* ── Return Items grid ─────────────────── */}
            <div className="ms-table-card mt-16">
              <div className="ms-table-header">
                <span className="ms-table-title">
                  Return Items
                  <span className="se-items-meta">
                    {totalItems} item{totalItems !== 1 ? 's' : ''} &nbsp;·&nbsp; Qty (Return): {totalQtyReturn}
                  </span>
                </span>
              </div>

              <div className="se-scan-bar-wrap">
                <div className="se-scan-bar">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" /><line x1="9" y1="3" x2="9" y2="21" /><line x1="15" y1="3" x2="15" y2="21" /></svg>
                  <input
                    ref={scanRef}
                    className="se-scan-input"
                    value={scanValue}
                    onChange={e => setScanValue(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleScanAdd(); } }}
                    placeholder="Scan Barcode / IMEI or Search Item (F4)"
                    disabled={!loadedSale} />
                </div>
              </div>

              <div className="ms-table-wrap">
                <table className="ms-table se-grid">
                  <thead>
                    <tr>
                      {['#', 'Item Name', 'HSN', 'IMEI / Serial No.', 'Qty (Return)', 'Rate (₹)', 'Disc %', 'GST %', 'Amount (₹)', 'Action'].map(h => (
                        <th key={h} className="ms-th">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {!loadedSale ? (
                      <tr><td colSpan={10} className="ms-empty">Find an invoice above to load its returnable items</td></tr>
                    ) : items.length === 0 ? (
                      <tr><td colSpan={10} className="ms-empty">Nothing left to return on this invoice</td></tr>
                    ) : items.map((item, idx) => (
                      <tr key={item.saleItemId} className="ms-tr se-grid-row-saved">
                        <td className="ms-td">{idx + 1}</td>
                        <td className="ms-td">
                          {item.itemName}
                          {item.brand && <span className="se-grid-sub"> — {item.brand}</span>}
                        </td>
                        <td className="ms-td">{item.hsnCode || '—'}</td>
                        <td className="ms-td">
                          {item.returnableImeis?.length
                            ? item.returnableImeis.map(im => (
                                <label key={im.id} style={{ display: 'flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' }}>
                                  <input type="checkbox"
                                    checked={item.selectedImeiIds.includes(im.id)}
                                    onChange={() => toggleImei(idx, im.id)} />
                                  {im.trackingNumber}
                                </label>
                              ))
                            : '—'}
                        </td>
                        <td className="ms-td">
                          <input className="ms-input m-0 se-cell-input se-cell-center"
                            type="number" min="0" max={item.returnableQty}
                            value={item.returnQty}
                            disabled={!!item.returnableImeis?.length}
                            onChange={e => handleQtyChange(idx, e.target.value)} />
                        </td>
                        <td className="ms-td se-amount">{fmt(item.price)}</td>
                        <td className="ms-td se-center">{item.discountPercent || 0}</td>
                        <td className="ms-td se-center">
                          {(Number(item.cgstPercent) + Number(item.sgstPercent) + Number(item.igstPercent)) || 0}
                          <div className="se-grid-sub">
                            {Number(item.igstPercent) > 0
                              ? `IGST ${item.igstPercent}`
                              : `${item.cgstPercent} + ${item.sgstPercent}`}
                          </div>
                        </td>
                        <td className="ms-td se-amount" style={{ fontWeight: 700 }}>{fmt(item.amount)}</td>
                        <td className="ms-td se-center">
                          <button className="se-icon-btn se-icon-delete" title="Remove from return"
                            onClick={() => handleRemoveRow(idx)}>
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /></svg>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* ── Other Details ─────────────────────── */}
            {loadedSale && (
              <div className="ms-form-card mt-16">
                <div className="pm-section-label">OTHER DETAILS (OPTIONAL)</div>
                <div className="ms-row">
                  <div className="ms-field flex-2">
                    <label className="ms-label">NOTES</label>
                    <textarea className="ms-input" name="notes" value={form.notes} onChange={handleChange} rows={2} maxLength={250} />
                    <div className="se-char-count">{form.notes.length}/250</div>
                  </div>
                  <div className="ms-field">
                    <label className="ms-label">TRANSPORT</label>
                    <input className="ms-input" name="transport" value={form.transport} onChange={handleChange} />
                  </div>
                  <div className="ms-field">
                    <label className="ms-label">VEHICLE NO</label>
                    <input className="ms-input" name="vehicleNo" value={form.vehicleNo} onChange={handleChange} />
                  </div>
                  <div className="ms-field">
                    <label className="ms-label">E-WAY BILL NO</label>
                    <input className="ms-input" name="ewayBillNo" value={form.ewayBillNo} onChange={handleChange} />
                  </div>
                </div>
              </div>
            )}

            {/* Close LEFT SIDE */}
          </div>

          {/* RIGHT SIDE — Summary + Refund */}
          <div className="se-summary-sidebar">
            <div className="se-summary-box">
              <div className="se-summary-row"><span>Total Items</span><span>{totalItems}</span></div>
              <div className="se-summary-row"><span>Total Qty (Return)</span><span>{totalQtyReturn}</span></div>
              <div className="se-summary-row"><span>Sub Total</span><span>₹{fmt(subTotal)}</span></div>
              <div className="se-summary-row se-discount"><span>Discount</span><span>(-) ₹{fmt(totalDiscount)}</span></div>
              <div className="se-summary-rule" />
              <div className="se-summary-row"><span>Taxable Amount</span><span>₹{fmt(taxableAmount)}</span></div>
              <div className="se-summary-row"><span>CGST</span><span>₹{fmt(totalCgst)}</span></div>
              <div className="se-summary-row"><span>SGST</span><span>₹{fmt(totalSgst)}</span></div>
              <div className="se-summary-row"><span>IGST</span><span>₹{fmt(totalIgst)}</span></div>
              <div className="se-summary-row"><span>Round Off</span><span>{roundOff >= 0 ? '+' : ''}{fmt(roundOff)}</span></div>
              <div className="se-summary-rule-strong" />
              <div className="se-summary-total">
                <span>Grand Total (₹)</span><span className="se-total-value">₹{fmt(grandTotal)}</span>
              </div>
            </div>

            <div className="sr-refund-box">
              <div className="pm-section-label" style={{ marginBottom: 10 }}>REFUND MODE</div>
              <div className="ms-field">
                <label className="ms-label">REFUND MODE</label>
                <select className="ms-select" name="refundMode" value={form.refundMode} onChange={handleChange}>
                  <option value="Cash">Cash</option>
                  <option value="Credit Note">Credit Note</option>
                </select>
              </div>
              {loadedSale?.paymentType === 'Credit' && (
                <div className="se-hlabel" style={{ textTransform: 'none', color: '#92400e' }}>
                  Pay-later bill: a Credit Note reduces the customer's outstanding balance.
                </div>
              )}
              {form.refundMode === 'Cash' && (
                <div className="ms-field">
                  <label className="ms-label">CASH REFUND</label>
                  <input className="ms-input ms-input-disabled" value={`₹${fmt(grandTotal)}`} readOnly />
                </div>
              )}
              <div className="ms-field">
                <label className="ms-label">REFUND DATE</label>
                <input className="ms-input" type="date" value={form.returnDate} onChange={e => setForm(f => ({ ...f, returnDate: e.target.value }))} />
              </div>
            </div>

            <button className="ms-btn ms-btn-add se-primary-btn" onClick={handleSave} disabled={loading || !loadedSale}>
              {form.refundMode === 'Cash' ? 'SAVE & REFUND (F2)' : 'SAVE AS CREDIT NOTE (F2)'}
            </button>
            <button className="ms-btn se-primary-btn se-print-btn" onClick={handleClear}>
              CANCEL
            </button>
          </div>

        </div>
      </div>
    </>
  );
}