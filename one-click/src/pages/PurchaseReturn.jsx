// src/pages/PurchaseReturn.jsx
import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { purchaseReturnAPI, supplierAPI } from '../api/axios';
import MasterLayout from '../components/MasterLayout';

import '../styles/masterStyles.css';
import './PurchaseReturn.css';
import './PrintReport.css';

const REASONS = ['Damaged', 'Defective', 'Wrong Item', 'Excess Stock', 'Expired', 'Other'];
const RETURN_MODES = ['Credit Note', 'Replacement', 'Cash Refund'];

const round2 = (v) => Math.round(Number(v || 0) * 100) / 100;

const buildRows = (purchase) => {
  if (!purchase?.returnableItems) return [];

  // IMEI / serial items — one row per available unit.
  // Backend stores the number as `trackingNumber`, not `imeiNo`.
  const imeiRows = (purchase.returnableItems.imeiItems || []).map((im) => ({
    key: `i-${im.id}`,
    kind: 'imei',
    purchaseItemId: im.purchaseItemId ?? im.purchaseItem?.id,
    imeiId: im.id,
    imeiNo: im.trackingNumber || im.imeiNo || '',
    barcode: im.purchaseItem?.barcode || '',
    productName: im.purchaseItem?.productName || '',
    brand: im.purchaseItem?.brand || '',
    model: im.purchaseItem?.model || '',
    hsnCode: im.purchaseItem?.hsnCode || '',
    purchaseRate: Number(im.purchaseItem?.purchaseRate || 0),
    discountPercent: Number(im.purchaseItem?.discountPercent || 0),
    cgstPercent: Number(im.purchaseItem?.cgstPercent || 0),
    sgstPercent: Number(im.purchaseItem?.sgstPercent || 0),
    igstPercent: Number(im.purchaseItem?.igstPercent || 0),
    returnableQty: 1,
    returnQty: 1,
    checked: false,
  }));

  // Qty items — one row per invoice line; the user picks how many to return.
  // Default is 1 (NOT the full returnable qty) so ticking/scanning a line
  // never silently returns every unit on it.
  const qtyRows = (purchase.returnableItems.qtyItems || [])
    .map((it) => {
      const returnable = Number(
        it.returnableQty ?? (Number(it.qty || 0) - Number(it.returnedQty || 0)),
      );
      return {
        key: `q-${it.id}`,
        kind: 'qty',
        purchaseItemId: it.id,
        imeiId: null,
        imeiNo: '',
        barcode: it.barcode || '',
        productName: it.productName || '',
        brand: it.brand || '',
        model: it.model || '',
        hsnCode: it.hsnCode || '',
        purchaseRate: Number(it.purchaseRate || 0),
        discountPercent: Number(it.discountPercent || 0),
        cgstPercent: Number(it.cgstPercent || 0),
        sgstPercent: Number(it.sgstPercent || 0),
        igstPercent: Number(it.igstPercent || 0),
        returnableQty: returnable,
        returnQty: returnable > 0 ? 1 : 0,
        checked: false,
      };
    })
    .filter((r) => r.returnableQty > 0);

  return [...imeiRows, ...qtyRows];
};

// Mirrors purchaseReturn.service.js line by line, including round2 at each
// step, so on-screen and printed figures equal the saved debit note to the paisa.
const rowValues = (r) => {
  const qty = Number(r.returnQty) || 0;
  const gstPct = r.cgstPercent + r.sgstPercent + r.igstPercent;
  const grossAmount = round2(r.purchaseRate * qty);
  const discountAmount = round2(grossAmount * ((r.discountPercent || 0) / 100));
  const taxable = round2(grossAmount - discountAmount);
  const cgstAmt = round2(taxable * (r.cgstPercent / 100));
  const sgstAmt = round2(taxable * (r.sgstPercent / 100));
  const igstAmt = round2(taxable * (r.igstPercent / 100));
  const gstAmt = round2(cgstAmt + sgstAmt + igstAmt);
  const total = round2(taxable + gstAmt);
  return { gstPct, grossAmount, discountAmount, taxable, cgstAmt, sgstAmt, igstAmt, gstAmt, total };
};

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB') : '—');

export default function PurchaseReturn() {
  const [suppliers, setSuppliers] = useState([]);
  const [supplierId, setSupplierId] = useState('');
  const [supplierPurchases, setSupplierPurchases] = useState([]);
  const [purchaseId, setPurchaseId] = useState('');
  const [rows, setRows] = useState([]);
  const [returnDate, setReturnDate] = useState(new Date().toLocaleDateString('en-CA'));
  const [reason, setReason] = useState('');
  const [remark, setRemark] = useState('');
  const [returnMode, setReturnMode] = useState('Credit Note');
  const [creditNoteNo, setCreditNoteNo] = useState('');
  const [returns, setReturns] = useState([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const barcodeRef = useRef(null);
  const imeiRef = useRef(null);
  const [barcode, setBarcode] = useState('');
  const [imei, setImei] = useState('');

  // Printing: 'note' = debit note of the return just saved, 'report' = all returns.
  const [printMode, setPrintMode] = useState(null);
  const [printNote, setPrintNote] = useState(null);

  const today = new Date().toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
  }).replace(/ /g, '/');

  const showToast = (type, msg) => { setToast({ type, msg }); setTimeout(() => setToast(null), 3500); };
  const fmt = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const loadSuppliers = useCallback(async () => {
    try { const res = await supplierAPI.getAll(); setSuppliers(res.data || []); } catch (e) { showToast('error', e.message); }
  }, []);

  const loadReturns = useCallback(async () => {
    try { const res = await purchaseReturnAPI.getAll(); setReturns(res.data || []); } catch (e) { showToast('error', e.message); }
  }, []);

  useEffect(() => { loadSuppliers(); loadReturns(); }, [loadSuppliers, loadReturns]);

  // Render the chosen print block first, then open the print dialog,
  // and remove the block again once printing finishes or is cancelled.
  useEffect(() => {
    if (!printMode) return undefined;
    const done = () => { setPrintMode(null); setPrintNote(null); };
    window.addEventListener('afterprint', done, { once: true });
    const t = setTimeout(() => window.print(), 150);
    return () => { clearTimeout(t); window.removeEventListener('afterprint', done); };
  }, [printMode]);

  const selectedSupplier = suppliers.find((s) => String(s.id) === String(supplierId));
  const selectedPurchase = supplierPurchases.find((p) => String(p.id) === String(purchaseId));

  const resetItems = () => { setPurchaseId(''); setRows([]); };

  const handleSupplierChange = async (e) => {
    const sid = e.target.value;
    setSupplierId(sid);
    resetItems();
    if (!sid) { setSupplierPurchases([]); return; }
    setLoading(true);
    try {
      const res = await purchaseReturnAPI.getSupplierItems(Number(sid));
      const list = res.data || [];
      setSupplierPurchases(list);
      if (list.length === 0) showToast('info', 'No returnable invoices for this supplier');
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  const handleInvoiceChange = (e) => {
    const pid = e.target.value;
    setPurchaseId(pid);
    const purchase = supplierPurchases.find((p) => String(p.id) === String(pid));
    setRows(buildRows(purchase));
  };

  const toggleRow = (key) =>
    setRows((prev) => prev.map((r) => {
      if (r.key !== key) return r;
      const checked = !r.checked;
      // Ticking a qty row that was set to 0 brings it back to 1
      const returnQty = checked && r.kind === 'qty' && !r.returnQty ? 1 : r.returnQty;
      return { ...r, checked, returnQty };
    }));

  const setRowQty = (key, val) =>
    setRows((prev) => prev.map((r) => {
      if (r.key !== key) return r;
      let q = Math.floor(Number(val) || 0);
      if (q < 0) q = 0;
      if (q > r.returnableQty) q = r.returnableQty;
      return { ...r, returnQty: q, checked: q > 0 ? r.checked : false };
    }));

  const checkAll = (on) => setRows((prev) => prev.map((r) => ({
    ...r,
    checked: on,
    returnQty: on && r.kind === 'qty' && !r.returnQty ? 1 : r.returnQty,
  })));

  // Scan accelerator — first scan ticks the row at qty 1, every further scan
  // of the same barcode adds one more unit, up to what is still returnable.
  const handleScan = async (type) => {
    const value = (type === 'barcode' ? barcode : imei).trim();
    if (!value) return;
    if (!supplierId) return showToast('error', 'Select a supplier first, then scan');
    setLoading(true);
    try {
      const res = await purchaseReturnAPI.search(type, value);
      const d = res.data;
      if (!d) { showToast('error', 'No returnable record found'); return; }

      const scanPurchaseId = type === 'imei' ? d.purchaseItem?.purchaseId : d.purchaseId;
      const scanSupplierId = type === 'imei' ? d.purchaseItem?.purchase?.supplierId : d.purchase?.supplierId;
      const scanPurchaseItemId = type === 'imei' ? (d.purchaseItemId ?? d.purchaseItem?.id) : d.id;
      const scanImeiId = type === 'imei' ? d.id : null;

      if (String(scanSupplierId) !== String(supplierId)) {
        showToast('error', 'Scanned item belongs to a different supplier');
        return;
      }

      let workingRows = rows;
      if (String(scanPurchaseId) !== String(purchaseId)) {
        const purchase = supplierPurchases.find((p) => String(p.id) === String(scanPurchaseId));
        if (!purchase) { showToast('error', 'Scanned invoice has no returnable items'); return; }
        setPurchaseId(String(scanPurchaseId));
        workingRows = buildRows(purchase);
      }

      const matchKey = type === 'imei' ? `i-${scanImeiId}` : `q-${scanPurchaseItemId}`;
      const target = workingRows.find((r) => r.key === matchKey);
      if (!target) { showToast('error', 'Item already returned or not available'); return; }

      if (target.kind === 'imei' && target.checked) {
        showToast('info', `${target.imeiNo || 'This unit'} is already selected`);
        return;
      }
      if (target.kind === 'qty' && target.checked && target.returnQty >= target.returnableQty) {
        showToast('error', `Only ${target.returnableQty} returnable for ${target.productName || 'this item'}`);
        return;
      }

      let newQty = 1;
      setRows(workingRows.map((r) => {
        if (r.key !== matchKey) return r;
        if (r.kind === 'qty' && r.checked) {
          newQty = r.returnQty + 1;
          return { ...r, returnQty: newQty };
        }
        return { ...r, checked: true, returnQty: 1 };
      }));

      showToast('success', type === 'imei'
        ? `Added ${d.trackingNumber || target.imeiNo}`
        : `Added ${target.productName || 'item'} (qty ${newQty})`);
    } catch (e) { showToast('error', e.message); }
    finally {
      setLoading(false);
      if (type === 'barcode') { setBarcode(''); barcodeRef.current?.focus(); }
      else { setImei(''); imeiRef.current?.focus(); }
    }
  };

  const checkedRows = rows.filter((r) => r.checked && Number(r.returnQty) > 0);
  const totals = checkedRows.reduce(
    (acc, r) => {
      const v = rowValues(r);
      acc.qty += Number(r.returnQty) || 0;
      acc.gross += v.grossAmount;
      acc.discount += v.discountAmount;
      acc.taxable += v.taxable;
      acc.cgst += v.cgstAmt;
      acc.sgst += v.sgstAmt;
      acc.igst += v.igstAmt;
      acc.net += v.total;
      return acc;
    },
    { qty: 0, gross: 0, discount: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, net: 0 },
  );

  const handleClear = () => {
    setSupplierId(''); setSupplierPurchases([]); resetItems();
    setReason(''); setRemark(''); setReturnMode('Credit Note'); setCreditNoteNo('');
    setReturnDate(new Date().toLocaleDateString('en-CA'));
  };

  const buildPayload = () => {
    const items = [];
    const imeiGroups = new Map();
    for (const r of checkedRows) {
      if (r.kind === 'imei') {
        if (!imeiGroups.has(r.purchaseItemId)) {
          const grp = { purchaseItemId: r.purchaseItemId, imeiIds: [] };
          imeiGroups.set(r.purchaseItemId, grp);
          items.push(grp);
        }
        imeiGroups.get(r.purchaseItemId).imeiIds.push(r.imeiId);
      } else {
        items.push({ purchaseItemId: r.purchaseItemId, returnQty: Number(r.returnQty) });
      }
    }
    const notes = [remark.trim(), creditNoteNo.trim() && `Credit Note No: ${creditNoteNo.trim()}`]
      .filter(Boolean).join(' | ');
    return {
      purchaseId: Number(purchaseId),
      supplierId: Number(supplierId),
      returnDate,
      returnType: returnMode,
      reason,
      notes: notes || null,
      items,
    };
  };

  const handleSave = async (print = false) => {
    if (!supplierId) return showToast('error', 'Select a supplier');
    if (!purchaseId) return showToast('error', 'Select a reference invoice');
    if (checkedRows.length === 0) return showToast('error', 'Select at least one item to return');
    if (!reason) return showToast('error', 'Select a reason for return');
    if (!returnMode) return showToast('error', 'Select a return mode');

    // Snapshot everything the debit note needs BEFORE handleClear wipes it
    const snapshot = {
      returnDate,
      reason,
      returnMode,
      remark: remark.trim(),
      creditNoteNo: creditNoteNo.trim(),
      supplierName: selectedSupplier?.supplierName || '',
      supplierCode: selectedSupplier?.supplierId || '',
      supplierGstin: selectedSupplier?.gstTin || '',
      invoiceNo: selectedPurchase?.invoiceNo || '',
      invoiceDate: selectedPurchase?.invoiceDate || null,
      purchaseNo: selectedPurchase?.purchaseNo || '',
      items: checkedRows.map((r) => ({ ...r, ...rowValues(r) })),
      totals: { ...totals },
    };

    setLoading(true);
    try {
      const res = await purchaseReturnAPI.create(buildPayload());
      const saved = res.data || {};
      showToast('success', `Return saved — ${saved.dnNumber || 'done'}`);
      handleClear();
      await loadReturns();

      if (print) {
        // Prefer the totals the server actually saved
        setPrintNote({
          ...snapshot,
          dnNumber: saved.dnNumber || '—',
          totals: {
            ...snapshot.totals,
            gross: saved.grossAmount ?? snapshot.totals.gross,
            discount: saved.discountAmount ?? snapshot.totals.discount,
            cgst: saved.cgstAmount ?? snapshot.totals.cgst,
            sgst: saved.sgstAmount ?? snapshot.totals.sgst,
            igst: saved.igstAmount ?? snapshot.totals.igst,
            net: saved.netAmount ?? snapshot.totals.net,
          },
        });
        setPrintMode('note');
      }
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  return (
    <MasterLayout>
      {toast && <div className={`ms-toast ms-toast-${toast.type}`}>{toast.msg}</div>}

      <div className="ms-page">
        {/* ── Header ── */}
        <div className="ms-page-header">
          <div>
            <h1 className="ms-page-title">Product Return</h1>
            <p className="ms-page-subtitle">Create and manage purchase return entries</p>
          </div>

          <div className="pret-header-actions">
            <button
              type="button"
              className="ms-btn ms-btn-print pret-report-btn"
              onClick={() => setPrintMode('report')}
              disabled={returns.length === 0}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="6 9 6 2 18 2 18 9" />
                <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                <rect x="6" y="14" width="12" height="8" />
              </svg>
              PRINT RETURN REPORT
            </button>
            <div className="ms-entry-date-box">
              <span className="ms-entry-label">ENTRY DATE</span>
              <span className="ms-entry-value">{today}</span>
            </div>
          </div>
        </div>

        {/* ── Return header form ── */}
        <div className="ms-form-card">
          <div className="pret-section-label">RETURN DETAILS</div>
          <div className="ms-row">
            <div className="ms-field pret-narrow">
              <label className="ms-label">Return No</label>
              <input className="ms-input ms-input-disabled" value="AUTO" readOnly />
            </div>
            <div className="ms-field pret-narrow">
              <label className="ms-label">Return Date *</label>
              <input className="ms-input" type="date" value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)} />
            </div>
            <div className="ms-field flex-2">
              <label className="ms-label">Supplier *</label>
              <select className="ms-select" value={supplierId} onChange={handleSupplierChange}>
                <option value="">Select Supplier</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.supplierId} — {s.supplierName}</option>
                ))}
              </select>
            </div>
            <div className="ms-field pret-narrow">
              <label className="ms-label">Supplier Code</label>
              <input className="ms-input ms-input-disabled" value={selectedSupplier?.supplierId || '—'} readOnly />
            </div>
            <div className="ms-field flex-2">
              <label className="ms-label">Ref. Invoice *</label>
              <select className="ms-select" value={purchaseId} onChange={handleInvoiceChange} disabled={!supplierId}>
                <option value="">{supplierId ? 'Select returnable invoice' : 'Select a supplier first'}</option>
                {supplierPurchases.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.invoiceNo} · {fmtDate(p.invoiceDate)} · {p.purchaseNo}
                  </option>
                ))}
              </select>
            </div>
            <div className="ms-field">
              <label className="ms-label">Ref. Invoice Date</label>
              <input className="ms-input ms-input-disabled" value={fmtDate(selectedPurchase?.invoiceDate)} readOnly />
            </div>
          </div>
        </div>

        {/* ── Return items ── */}
        <div className="ms-table-card mt-16">
          <div className="ms-table-header">
            <span className="ms-table-title">
              Return Items
              <span className="pret-items-meta">
                {checkedRows.length} selected &nbsp;·&nbsp; Qty: {totals.qty} &nbsp;·&nbsp; Credit: ₹{fmt(totals.net)}
              </span>
            </span>
            <div className="pret-scan-row">
              <div className="pret-scan-wrap">
                <input className="ms-input m-0" ref={barcodeRef} value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleScan('barcode')}
                  placeholder="Scan Barcode…" />
                <button className="ms-btn ms-btn-edit" onClick={() => handleScan('barcode')} disabled={loading}>SCAN</button>
              </div>
              <div className="pret-scan-wrap">
                <input className="ms-input m-0" ref={imeiRef} value={imei}
                  onChange={(e) => setImei(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleScan('imei')}
                  placeholder="Scan IMEI…" />
                <button className="ms-btn ms-btn-edit" onClick={() => handleScan('imei')} disabled={loading}>SCAN IMEI</button>
              </div>
            </div>
          </div>

          <div className="ms-table-wrap">
            <table className="ms-table pret-table">
              <thead>
                <tr>
                  <th className="ms-th pret-c">
                    <input type="checkbox"
                      checked={rows.length > 0 && rows.every((r) => r.checked)}
                      onChange={(e) => checkAll(e.target.checked)} />
                  </th>
                  <th className="ms-th">Sr.</th>
                  <th className="ms-th">Barcode</th>
                  <th className="ms-th">IMEI / Serial</th>
                  <th className="ms-th">Product</th>
                  <th className="ms-th">HSN</th>
                  <th className="ms-th pret-c">Qty</th>
                  <th className="ms-th pret-r">Rate (₹)</th>
                  <th className="ms-th pret-r">Disc (₹)</th>
                  <th className="ms-th pret-r">Taxable (₹)</th>
                  <th className="ms-th pret-c">GST %</th>
                  <th className="ms-th pret-r">GST (₹)</th>
                  <th className="ms-th pret-r">Total (₹)</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={13} className="ms-empty">
                    {purchaseId ? 'No returnable items on this invoice' : 'Select a supplier and reference invoice to load returnable items'}
                  </td></tr>
                ) : rows.map((r, i) => {
                  const v = rowValues(r);
                  return (
                    <tr key={r.key} className={`ms-tr ${r.checked ? 'ms-tr-selected' : ''}`}>
                      <td className="ms-td pret-c">
                        <input type="checkbox" checked={r.checked} onChange={() => toggleRow(r.key)} />
                      </td>
                      <td className="ms-td">{i + 1}</td>
                      <td className="ms-td">{r.barcode || '—'}</td>
                      <td className="ms-td">{r.imeiNo || (r.kind === 'imei' ? '—' : '(qty)')}</td>
                      <td className="ms-td">
                        {r.productName || '—'}
                        {(r.brand || r.model) && <span className="pret-sub"> · {[r.brand, r.model].filter(Boolean).join(' ')}</span>}
                      </td>
                      <td className="ms-td">{r.hsnCode || '—'}</td>
                      <td className="ms-td pret-c">
                        {r.kind === 'imei' ? 1 : (
                          <span className="pret-qty-wrap">
                            <input className="ms-input m-0 pret-qty" type="number" min="0" max={r.returnableQty}
                              value={r.returnQty} onChange={(e) => setRowQty(r.key, e.target.value)} />
                            <span className="pret-sub">/ {r.returnableQty}</span>
                          </span>
                        )}
                      </td>
                      <td className="ms-td pret-r">{fmt(r.purchaseRate)}</td>
                      <td className="ms-td pret-r">{v.discountAmount > 0 ? `−${fmt(v.discountAmount)}` : '—'}</td>
                      <td className="ms-td pret-r">{fmt(v.taxable)}</td>
                      <td className="ms-td pret-c">{v.gstPct}%</td>
                      <td className="ms-td pret-r">{fmt(v.gstAmt)}</td>
                      <td className="ms-td pret-r pret-bold">{fmt(v.total)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="ms-table-footer">
            {rows.length > 0 && `${rows.length} returnable line${rows.length !== 1 ? 's' : ''} · tick the rows to return`}
          </div>
        </div>

        {/* ── Reason + mode + totals ── */}
        <div className="pret-bottom-grid mt-16">
          <div className="ms-form-cards">
            <div className="pret-section-label">REASON FOR RETURN</div>
            <div className="ms-row">
              <div className="ms-field">
                <label className="ms-label">Reason *</label>
                <select className="ms-select" value={reason} onChange={(e) => setReason(e.target.value)}>
                  <option value="">Select Reason</option>
                  {REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
              <div className="ms-field">
                <label className="ms-label">Remark (Optional)</label>
                <input className="ms-input" value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="Enter remarks…" />
              </div>
              <div className="ms-field">
                <label className="ms-label">Mode *</label>
                <select className="ms-select" value={returnMode} onChange={(e) => setReturnMode(e.target.value)}>
                  {RETURN_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              <div className="ms-field">
                <label className="ms-label">Credit Note No.</label>
                <input className="ms-input" value={creditNoteNo} onChange={(e) => setCreditNoteNo(e.target.value)} placeholder="Enter Credit Note No." />
              </div>
            </div>
          </div>

          <div className="ms-form-carrd">
            <div className="pret-section-label">RETURN SUMMARY</div>
            <div className="pret-sum-row"><span>Gross Amount</span><span>₹{fmt(totals.gross)}</span></div>
            <div className="pret-sum-row"><span>Discount</span><span>−₹{fmt(totals.discount)}</span></div>
            <div className="pret-sum-row"><span>Taxable Amount</span><span>₹{fmt(totals.taxable)}</span></div>
            <div className="pret-sum-row"><span>CGST</span><span>₹{fmt(totals.cgst)}</span></div>
            <div className="pret-sum-row"><span>SGST</span><span>₹{fmt(totals.sgst)}</span></div>
            <div className="pret-sum-row"><span>IGST</span><span>₹{fmt(totals.igst)}</span></div>
            <div className="pret-sum-row pret-sum-total"><span>Net Credit</span><span>₹{fmt(totals.net)}</span></div>
          </div>
        </div>

        {/* ── Action bar ── */}
        <div className="ms-action-bar">
          <div className="ms-action-left">
            <button className="ms-btn ms-btn-clear" onClick={handleClear} disabled={loading}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
              CLEAR
            </button>
          </div>
          <div className="ms-action-right">
            <button className="ms-btn ms-btn-save" onClick={() => handleSave(false)} disabled={loading}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
              SAVE
            </button>
            <button className="ms-btn ms-btn-add" onClick={() => handleSave(true)} disabled={loading}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
              SAVE &amp; PRINT
            </button>
          </div>
        </div>
      </div>

      {/* ── Print: returns list report ── */}
      {printMode === 'report' && createPortal(
        <div className="pret-print-root pr-print-only">
          <div className="pr-ph-row">
            <div>
              <div className="pr-ph-company">SMART STS</div>
              <div className="pr-ph-tagline">Smart Service &amp; Trading Solutions</div>
            </div>
            <div className="pr-ph-right">
              <div className="pr-ph-title">PURCHASE RETURN REPORT</div>
              <div className="pr-ph-meta">{returns.length} records · Printed: {today}</div>
            </div>
          </div>
          <hr className="pr-ph-rule" />
          <div className="pr-ps-strip">
            <div className="pr-ps-cell">
              <span className="pr-ps-label">Total Returns</span>
              <span className="pr-ps-value">{returns.length}</span>
            </div>
            <div className="pr-ps-cell pr-ps-accent">
              <span className="pr-ps-label">Total Credit</span>
              <span className="pr-ps-value pr-ps-money">₹{fmt(returns.reduce((s, r) => s + Number(r.netAmount || 0), 0))}</span>
            </div>
          </div>
          <table className="pr-pt">
            <thead>
              <tr>
                <th className="pr-pt-th pr-pt-sr">Sr.</th>
                <th className="pr-pt-th">DN No</th>
                <th className="pr-pt-th">Date</th>
                <th className="pr-pt-th">Ref Invoice</th>
                <th className="pr-pt-th">Supplier</th>
                <th className="pr-pt-th">Type</th>
                <th className="pr-pt-th pr-pt-r">Net Credit (₹)</th>
              </tr>
            </thead>
            <tbody>
              {returns.map((r, i) => (
                <tr key={r.id} className={i % 2 === 1 ? 'pr-pt-alt' : ''}>
                  <td className="pr-pt-td pr-pt-sr">{i + 1}</td>
                  <td className="pr-pt-td pr-pt-bold pr-pt-blue">{r.dnNumber}</td>
                  <td className="pr-pt-td">{fmtDate(r.returnDate || r.createdAt)}</td>
                  <td className="pr-pt-td">{r.purchase?.invoiceNo || '—'}</td>
                  <td className="pr-pt-td">{r.supplier?.supplierName || '—'}</td>
                  <td className="pr-pt-td">{r.returnType || '—'}</td>
                  <td className="pr-pt-td pr-pt-r pr-pt-bold">{fmt(r.netAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="pr-pf-row">
            <span>Generated by Smart STS · {today}</span>
            <div className="pr-pf-sig">Authorised Signatory</div>
          </div>
        </div>,
        document.body,
      )}

      {/* ── Print: debit note for the return just saved ── */}
      {printMode === 'note' && printNote && createPortal(
        <div className="pret-print-root pr-print-only pret-dn">
          <div className="pr-ph-row">
            <div>
              <div className="pr-ph-company">SMART STS</div>
              <div className="pr-ph-tagline">Smart Service &amp; Trading Solutions</div>
            </div>
            <div className="pr-ph-right">
              <div className="pr-ph-title">DEBIT NOTE</div>
              <div className="pr-ph-meta">Purchase Return · {printNote.dnNumber}</div>
            </div>
          </div>
          <hr className="pr-ph-rule" />

          <div className="pret-dn-meta">
            <div className="pret-dn-block">
              <div className="pret-dn-block-title">Supplier</div>
              <div className="pret-dn-strong">{printNote.supplierName || '—'}</div>
              <div>Code: {printNote.supplierCode || '—'}</div>
              {printNote.supplierGstin && <div>GSTIN: {printNote.supplierGstin}</div>}
            </div>
            <div className="pret-dn-block">
              <div className="pret-dn-block-title">Debit Note</div>
              <div><span>DN No:</span> <b>{printNote.dnNumber}</b></div>
              <div><span>Return Date:</span> {fmtDate(printNote.returnDate)}</div>
              <div><span>Mode:</span> {printNote.returnMode}</div>
              <div><span>Reason:</span> {printNote.reason}</div>
            </div>
            <div className="pret-dn-block">
              <div className="pret-dn-block-title">Against Invoice</div>
              <div><span>Invoice No:</span> <b>{printNote.invoiceNo || '—'}</b></div>
              <div><span>Invoice Date:</span> {fmtDate(printNote.invoiceDate)}</div>
              {printNote.purchaseNo && <div><span>Purchase No:</span> {printNote.purchaseNo}</div>}
              {printNote.creditNoteNo && <div><span>Supplier CN No:</span> {printNote.creditNoteNo}</div>}
            </div>
          </div>

          <table className="pr-pt pret-dn-table">
            <thead>
              <tr>
                <th className="pr-pt-th pr-pt-sr">Sr.</th>
                <th className="pr-pt-th">Product</th>
                <th className="pr-pt-th">Barcode</th>
                <th className="pr-pt-th">IMEI / Serial</th>
                <th className="pr-pt-th">HSN</th>
                <th className="pr-pt-th pr-pt-r">Qty</th>
                <th className="pr-pt-th pr-pt-r">Rate</th>
                <th className="pr-pt-th pr-pt-r">Disc</th>
                <th className="pr-pt-th pr-pt-r">Taxable</th>
                <th className="pr-pt-th pr-pt-r">GST %</th>
                <th className="pr-pt-th pr-pt-r">GST</th>
                <th className="pr-pt-th pr-pt-r">Total</th>
              </tr>
            </thead>
            <tbody>
              {printNote.items.map((r, i) => (
                <tr key={r.key} className={i % 2 === 1 ? 'pr-pt-alt' : ''}>
                  <td className="pr-pt-td pr-pt-sr">{i + 1}</td>
                  <td className="pr-pt-td">
                    {r.productName || '—'}
                    {(r.brand || r.model) && <div className="pret-dn-sub">{[r.brand, r.model].filter(Boolean).join(' ')}</div>}
                  </td>
                  <td className="pr-pt-td">{r.barcode || '—'}</td>
                  <td className="pr-pt-td">{r.imeiNo || '—'}</td>
                  <td className="pr-pt-td">{r.hsnCode || '—'}</td>
                  <td className="pr-pt-td pr-pt-r">{r.returnQty}</td>
                  <td className="pr-pt-td pr-pt-r">{fmt(r.purchaseRate)}</td>
                  <td className="pr-pt-td pr-pt-r">{fmt(r.discountAmount)}</td>
                  <td className="pr-pt-td pr-pt-r">{fmt(r.taxable)}</td>
                  <td className="pr-pt-td pr-pt-r">{r.gstPct}%</td>
                  <td className="pr-pt-td pr-pt-r">{fmt(r.gstAmt)}</td>
                  <td className="pr-pt-td pr-pt-r pr-pt-bold">{fmt(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="pret-dn-footer">
            <div className="pret-dn-notes">
              <div><span>Total Qty:</span> <b>{printNote.totals.qty}</b></div>
              {printNote.remark && <div><span>Remark:</span> {printNote.remark}</div>}
            </div>
            <div className="pret-dn-totals">
              <div><span>Gross Amount</span><span>₹{fmt(printNote.totals.gross)}</span></div>
              <div><span>Discount</span><span>−₹{fmt(printNote.totals.discount)}</span></div>
              <div><span>Taxable Amount</span><span>₹{fmt(printNote.totals.gross - printNote.totals.discount)}</span></div>
              {Number(printNote.totals.cgst) > 0 && <div><span>CGST</span><span>₹{fmt(printNote.totals.cgst)}</span></div>}
              {Number(printNote.totals.sgst) > 0 && <div><span>SGST</span><span>₹{fmt(printNote.totals.sgst)}</span></div>}
              {Number(printNote.totals.igst) > 0 && <div><span>IGST</span><span>₹{fmt(printNote.totals.igst)}</span></div>}
              <div className="pret-dn-net"><span>Net Debit</span><span>₹{fmt(printNote.totals.net)}</span></div>
            </div>
          </div>

          <div className="pr-pf-row">
            <span>Generated by Smart STS · {today}</span>
            <div className="pr-pf-sig">Authorised Signatory</div>
          </div>
        </div>,
        document.body,
      )}
    </MasterLayout>
  );
}
