// src/pages/PriceAdjustmentHistory.jsx
// History of price adjustments: filter, open a voucher, add the supplier's
// document later, cancel (with reversal), and print the voucher.
import { useEffect, useState } from 'react';
import { priceAdjustmentAPI } from '../api/axios';
import { inr, rs, fmtDate, isoDay, monthStart, KIND, DOC, useCompanyName, printElement } from './priceAdjustmentUtils';

export default function PriceAdjustmentHistory({ toast, openId, onOpened }) {
  const company = useCompanyName();
  const [suppliers, setSuppliers] = useState([]);
  const [f, setF] = useState({ fromDate: monthStart(), toDate: isoDay(), supplierId: '', kind: '', status: '', pendingOnly: false, q: '' });
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [selId, setSelId] = useState(null);
  const [detail, setDetail] = useState(null);

  useEffect(() => { priceAdjustmentAPI.options().then((o) => setSuppliers(o.suppliers || [])).catch(() => {}); }, []);

  // Coming from "save": open that voucher, whatever the filters
  useEffect(() => {
    if (openId) { setF((x) => ({ ...x, fromDate: '', toDate: '' })); setSelId(openId); onOpened(); }
  }, [openId]); // eslint-disable-line

  useEffect(() => {
    let alive = true;
    setLoading(true); setError('');
    const t = setTimeout(() => {
      priceAdjustmentAPI.list(f)
        .then((r) => { if (alive) setRows(r); })
        .catch((e) => { if (alive) setError(e.message); })
        .finally(() => { if (alive) setLoading(false); });
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [f, tick]);

  useEffect(() => {
    if (!selId) { setDetail(null); return; }
    priceAdjustmentAPI.getById(selId).then(setDetail).catch((e) => toast('error', e.message));
  }, [selId, tick]); // eslint-disable-line

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const refresh = () => setTick((n) => n + 1);
  const totals = rows.filter((r) => r.status === 'POSTED' && r.kind !== 'SALE_PRICE').reduce((a, r) => {
    a[r.kind] = (a[r.kind] || 0) + r.total; return a;
  }, {});
  const pending = rows.filter((r) => r.status === 'POSTED' && r.docType === 'PENDING' && r.kind !== 'SALE_PRICE').length;

  return (
    <>
      <div className="pa-filters">
        <label className="pa-field pa-field-narrow"><span className="pa-label">From</span><input type="date" value={f.fromDate} onChange={set('fromDate')} /></label>
        <label className="pa-field pa-field-narrow"><span className="pa-label">To</span><input type="date" value={f.toDate} onChange={set('toDate')} /></label>
        <label className="pa-field pa-field-wide"><span className="pa-label">Supplier</span>
          <select value={f.supplierId} onChange={set('supplierId')}>
            <option value="">All suppliers</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.supplierName}</option>)}
          </select></label>
        <label className="pa-field"><span className="pa-label">Type</span>
          <select value={f.kind} onChange={set('kind')}>
            <option value="">All types</option>
            {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select></label>
        <label className="pa-field pa-field-narrow"><span className="pa-label">Status</span>
          <select value={f.status} onChange={set('status')}>
            <option value="">All</option><option value="POSTED">Posted</option><option value="CANCELLED">Cancelled</option>
          </select></label>
        <label className="pa-field"><span className="pa-label">Search</span>
          <input value={f.q} onChange={set('q')} placeholder="Voucher, model, note no." /></label>
        <label className="pa-check"><input type="checkbox" checked={f.pendingOnly} onChange={set('pendingOnly')} /> Document pending only</label>
      </div>

      <div className="pa-body">
        <div className="pa-box">
          <div className="pa-box-head">
            <span className="pa-box-title">{rows.length} voucher{rows.length === 1 ? '' : 's'}</span>
            {totals.PRICE_DROP > 0 && <span className="pa-pill pa-pill-good">Drops {rs(totals.PRICE_DROP)}</span>}
            {totals.PRICE_INCREASE > 0 && <span className="pa-pill pa-pill-bad">Increases {rs(totals.PRICE_INCREASE)}</span>}
            {pending > 0 && <span className="pa-pill pa-pill-warn">{pending} document{pending === 1 ? '' : 's'} pending</span>}
            {loading && <span className="pa-muted">Loading…</span>}
          </div>
          <div className="pa-table-wrap">
            {error ? <div className="pa-empty">{error}</div> : !rows.length ? (
              <div className="pa-empty">No price adjustments for these filters.</div>
            ) : (
              <table className="pa-table">
                <thead><tr>
                  <th>Voucher</th><th>Date</th><th>Type</th><th>Supplier</th><th>Model</th>
                  <th className="pa-num">Pcs</th><th className="pa-num">Per pc</th><th className="pa-num">Taxable</th><th className="pa-num">GST</th><th className="pa-num">Total</th>
                  <th>Document</th><th>Status</th>
                </tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} onClick={() => setSelId(r.id)}
                      className={`${selId === r.id ? 'pa-row-sel' : ''} ${r.status === 'CANCELLED' ? 'pa-row-cancel' : ''}`}>
                      <td><b>{r.voucherNo}</b></td>
                      <td>{fmtDate(r.adjustmentDate)}</td>
                      <td><span className={`pa-pill ${KIND[r.kind]?.pill}`}>{KIND[r.kind]?.short}</span></td>
                      <td>{r.supplierName || '—'}</td>
                      <td>{r.model}</td>
                      <td className="pa-num">{r.kind === 'SALE_PRICE' ? `${r.lines} lines` : r.pieces}</td>
                      <td className="pa-num">{r.kind === 'SALE_PRICE' ? (r.newSalePrice ? `→ ${inr(r.newSalePrice)}` : '') : inr(r.perUnit)}</td>
                      <td className="pa-num">{r.kind === 'SALE_PRICE' ? '' : inr(r.taxable)}</td>
                      <td className="pa-num">{r.gst ? inr(r.gst) : ''}</td>
                      <td className="pa-num">{r.kind === 'SALE_PRICE' ? '' : <b>{inr(r.total)}</b>}</td>
                      <td>{r.kind === 'SALE_PRICE' ? '' : r.docType === 'PENDING'
                        ? <span className="pa-pill pa-pill-warn">Pending</span> : `${r.docType === 'GST_NOTE' ? 'GST' : 'Comm.'} ${r.docNo}`}</td>
                      <td>{r.status === 'CANCELLED' ? <span className="pa-pill pa-pill-bad">Cancelled</span> : <span className="pa-pill pa-pill-good">Posted</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="pa-box pa-side">
          {!detail ? <div className="pa-empty">Click a voucher to see its details, add the supplier's document, cancel it or print it.</div>
            : <VoucherDetail key={detail.id + detail.updatedAt} v={detail} toast={toast} onChanged={refresh} />}
        </div>
      </div>

      {detail && <VoucherPrint v={detail} company={company} />}
    </>
  );
}

// ── Right-hand panel for one voucher ─────────────────────────────
function VoucherDetail({ v, toast, onChanged }) {
  const isCost = v.kind !== 'SALE_PRICE';
  const posted = v.status === 'POSTED';
  const [docForm, setDocForm] = useState(null);
  const [cancelReason, setCancelReason] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const saveDoc = async () => {
    setBusy(true); setErr('');
    try {
      await priceAdjustmentAPI.updateDocument(v.id, docForm);
      toast('success', 'Document updated'); setDocForm(null); onChanged();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const doCancel = async () => {
    setBusy(true); setErr('');
    try {
      await priceAdjustmentAPI.cancel(v.id, cancelReason);
      toast('success', `${v.voucherNo} cancelled`); setCancelReason(null); onChanged();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const gstPreview = docForm && docForm.docType === 'GST_NOTE' && v.docType !== 'GST_NOTE';
  const gstDrop = docForm && docForm.docType !== 'GST_NOTE' && v.docType === 'GST_NOTE';

  return (
    <>
      <div className="pa-side-section">
        <div className="pa-row2" style={{ alignItems: 'center' }}>
          <b style={{ fontSize: 16 }}>{v.voucherNo}</b>
          <span style={{ textAlign: 'right' }}>
            <span className={`pa-pill ${posted ? 'pa-pill-good' : 'pa-pill-bad'}`}>{posted ? 'Posted' : 'Cancelled'}</span>
          </span>
        </div>
        <dl className="pa-detail-grid">
          <dt>Type</dt><dd>{KIND[v.kind]?.label}</dd>
          <dt>Date</dt><dd>{fmtDate(v.adjustmentDate)}</dd>
          {isCost && <><dt>Effective</dt><dd>{fmtDate(v.effectiveDate)}</dd></>}
          <dt>Supplier</dt><dd>{v.supplier?.supplierName || '—'}</dd>
          <dt>Model</dt><dd>{[v.brand, v.model].filter(Boolean).join(' · ')}</dd>
          {isCost && <><dt>Per piece</dt><dd>{rs(v.perUnit)} × {v.items.length}</dd></>}
          {isCost && <><dt>Taxable</dt><dd>{rs(v.taxable)}</dd></>}
          {isCost && (v.cgst + v.sgst + v.igst) > 0 && <><dt>GST</dt><dd>{rs(v.cgst + v.sgst + v.igst)}</dd></>}
          {isCost && <><dt>Total</dt><dd>{rs(v.total)}</dd></>}
          {isCost && <><dt>Document</dt><dd>{DOC[v.docType]}{v.docNo ? ` · ${v.docNo}` : ''}{v.docDate ? ` · ${fmtDate(v.docDate)}` : ''}</dd></>}
          {v.newSalePrice && <><dt>Selling price</dt><dd>→ {rs(v.newSalePrice)} ({v.priceChanges.length} line{v.priceChanges.length === 1 ? '' : 's'})</dd></>}
          {v.remarks && <><dt>Remarks</dt><dd>{v.remarks}</dd></>}
          {!posted && <><dt>Cancelled</dt><dd>{fmtDate(v.cancelledAt)}: {v.cancelReason}</dd></>}
        </dl>
      </div>

      {err && <div className="pa-msg pa-msg-bad">{err}</div>}

      {posted && isCost && !docForm && cancelReason === null && (
        <button className="pa-btn" onClick={() => setDocForm({ docType: v.docType === 'PENDING' ? 'GST_NOTE' : v.docType, docNo: v.docNo || '', docDate: v.docDate ? isoDay(v.docDate) : '', docAmount: v.docAmount ?? '' })}>
          {v.docType === 'PENDING' ? 'Add supplier\'s document' : 'Update document'}
        </button>
      )}
      {docForm && (
        <div className="pa-side-section">
          <div className="pa-radios">
            {Object.entries(DOC).map(([k, label]) => (
              <label key={k} className="pa-radio">
                <input type="radio" checked={docForm.docType === k} onChange={() => setDocForm({ ...docForm, docType: k })} /> {label}
              </label>
            ))}
          </div>
          {docForm.docType !== 'PENDING' && (
            <div className="pa-row2">
              <label className="pa-field"><span className="pa-label">Note no.</span>
                <input value={docForm.docNo} onChange={(e) => setDocForm({ ...docForm, docNo: e.target.value })} /></label>
              <label className="pa-field"><span className="pa-label">Note date</span>
                <input type="date" value={docForm.docDate} onChange={(e) => setDocForm({ ...docForm, docDate: e.target.value })} /></label>
            </div>
          )}
          {gstPreview && <div className="pa-msg pa-msg-warn">GST will be added to this voucher. Only the GST difference is posted to the supplier ledger as a correction.</div>}
          {gstDrop && <div className="pa-msg pa-msg-warn">GST will be removed from this voucher, and the difference reversed in the supplier ledger.</div>}
          <div className="pa-row2">
            <button className="pa-btn pa-btn-primary" onClick={saveDoc} disabled={busy}>{busy ? 'Saving…' : 'Save document'}</button>
            <button className="pa-btn" onClick={() => setDocForm(null)} disabled={busy}>Back</button>
          </div>
        </div>
      )}

      {posted && !docForm && cancelReason === null && (
        <button className="pa-btn" onClick={() => setCancelReason('')}>Cancel this voucher</button>
      )}
      {cancelReason !== null && (
        <div className="pa-msg pa-msg-bad">
          Cancelling reverses the cost change{isCost ? ' and posts a reversal to the supplier ledger' : ''}
          {v.priceChanges.length ? ', and puts the old selling price back where nobody changed it since' : ''}. Nothing is deleted.
          <label className="pa-field" style={{ marginTop: 6 }}><span className="pa-label">Reason</span>
            <input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="e.g. wrong model" /></label>
          <div className="pa-row2" style={{ marginTop: 6 }}>
            <button className="pa-btn pa-btn-danger" onClick={doCancel} disabled={busy || !cancelReason.trim()}>{busy ? 'Cancelling…' : 'Yes, cancel it'}</button>
            <button className="pa-btn" onClick={() => setCancelReason(null)} disabled={busy}>Back</button>
          </div>
        </div>
      )}

      <button className="pa-btn pa-btn-primary" onClick={() => printElement(document.getElementById('pa-voucher-print'), v.voucherNo)}>Print voucher</button>

      {isCost && v.items.length > 0 && (
        <div className="pa-side-section">
          <div className="pa-side-title">IMEIs ({v.items.length})</div>
          <table className="pa-table">
            <thead><tr><th>IMEI</th><th>Bill</th><th className="pa-num">Old</th><th className="pa-num">New</th></tr></thead>
            <tbody>
              {v.items.map((it) => (
                <tr key={it.id} title={it.stockState === 'SOLD_AFTER' ? 'Sold after the effective date' : 'In stock'}>
                  <td>{it.trackingNumber}{it.stockState === 'SOLD_AFTER' ? ' *' : ''}</td>
                  <td>{it.purchase?.invoiceNo}</td>
                  <td className="pa-num">{inr(it.oldCost)}</td>
                  <td className="pa-num">{inr(it.oldCost + it.costChange)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {v.items.some((it) => it.stockState === 'SOLD_AFTER') && <span className="pa-muted" style={{ fontSize: 11.5 }}>* sold after the effective date</span>}
        </div>
      )}

      {v.priceChanges.length > 0 && (
        <div className="pa-side-section">
          <div className="pa-side-title">Selling price changes</div>
          {v.priceChanges.map((pc) => (
            <div key={pc.id} className="pa-log">{pc.purchaseItem?.purchase?.invoiceNo} {pc.purchaseItem?.colour}: {pc.oldSalePrice ? inr(pc.oldSalePrice) : '—'} → {inr(pc.newSalePrice)} ({pc.unsoldQty} unsold)</div>
          ))}
        </div>
      )}

      <div className="pa-side-section">
        <div className="pa-side-title">History</div>
        {v.logs.map((l) => <div key={l.id} className="pa-log">{fmtDate(l.createdAt)} · {l.action.replace('_', ' ').toLowerCase()}: {l.detail}</div>)}
      </div>
    </>
  );
}

// ── Printed voucher (uses the same pr-* classes as the other printouts) ──
function VoucherPrint({ v, company }) {
  const isCost = v.kind !== 'SALE_PRICE';
  const title = { PRICE_DROP: 'PRICE DROP VOUCHER', PRICE_INCREASE: 'PRICE INCREASE VOUCHER', SALE_PRICE: 'SELLING PRICE CHANGE' }[v.kind];
  const now = new Date();
  return (
    <div id="pa-voucher-print" className="pr-print-only pa-print">
      <div className="pr-ph-row">
        <div>
          <div className="pr-ph-company">{company}</div>
          <div className="pr-ph-tagline">Smart Service &amp; Trading Solutions</div>
        </div>
        <div className="pr-ph-right">
          <div className="pr-ph-title">{title}</div>
          <div className="pr-ph-meta">{v.voucherNo} · {fmtDate(v.adjustmentDate)}</div>
          {v.status === 'CANCELLED' && <div className="pr-ph-meta">CANCELLED on {fmtDate(v.cancelledAt)}: {v.cancelReason}</div>}
        </div>
      </div>
      <hr className="pr-ph-rule" />
      <div className="pr-ps-strip">
        <div className="pr-ps-cell"><span className="pr-ps-label">Supplier</span><span className="pr-ps-value">{v.supplier?.supplierName || '—'}</span></div>
        {v.supplier?.gstTin && <div className="pr-ps-cell"><span className="pr-ps-label">GSTIN</span><span className="pr-ps-value">{v.supplier.gstTin}</span></div>}
        <div className="pr-ps-cell"><span className="pr-ps-label">Model</span><span className="pr-ps-value">{[v.brand, v.model].filter(Boolean).join(' ')}</span></div>
        {isCost && <div className="pr-ps-cell"><span className="pr-ps-label">Effective date</span><span className="pr-ps-value">{fmtDate(v.effectiveDate)}</span></div>}
        {isCost && <div className="pr-ps-cell"><span className="pr-ps-label">Supplier document</span><span className="pr-ps-value">{DOC[v.docType]}{v.docNo ? ` ${v.docNo}` : ''}{v.docDate ? ` · ${fmtDate(v.docDate)}` : ''}</span></div>}
      </div>

      {isCost ? (
        <table className="pr-pt">
          <thead><tr>
            <th className="pr-pt-th pr-pt-sr">Sr.</th><th className="pr-pt-th">IMEI / Serial</th><th className="pr-pt-th">Purchase bill</th>
            <th className="pr-pt-th">Bill date</th><th className="pr-pt-th">Stock</th>
            <th className="pr-pt-th pa-num">Old cost</th><th className="pr-pt-th pa-num">{v.kind === 'PRICE_DROP' ? 'Drop' : 'Increase'}</th>
            <th className="pr-pt-th pa-num">New cost</th><th className="pr-pt-th pa-num">GST</th>
          </tr></thead>
          <tbody>
            {v.items.map((it, i) => (
              <tr key={it.id} className={i % 2 ? 'pr-pt-alt' : ''}>
                <td className="pr-pt-td pr-pt-sr">{i + 1}</td>
                <td className="pr-pt-td pr-pt-bold">{it.trackingNumber}</td>
                <td className="pr-pt-td">{it.purchase?.invoiceNo}</td>
                <td className="pr-pt-td">{fmtDate(it.purchase?.invoiceDate)}</td>
                <td className="pr-pt-td">{it.stockState === 'SOLD_AFTER' ? 'Sold after date' : 'In stock'}</td>
                <td className="pr-pt-td pa-num">{inr(it.oldCost)}</td>
                <td className="pr-pt-td pa-num">{inr(Math.abs(it.costChange))}</td>
                <td className="pr-pt-td pa-num">{inr(it.oldCost + it.costChange)}</td>
                <td className="pr-pt-td pa-num">{inr(it.cgst + it.sgst + it.igst)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td className="pr-pt-td" colSpan={8}>Taxable ({v.items.length} × {inr(v.perUnit)})</td><td className="pr-pt-td pa-num">{inr(v.taxable)}</td></tr>
            {v.cgst > 0 && <tr><td className="pr-pt-td" colSpan={8}>CGST</td><td className="pr-pt-td pa-num">{inr(v.cgst)}</td></tr>}
            {v.sgst > 0 && <tr><td className="pr-pt-td" colSpan={8}>SGST</td><td className="pr-pt-td pa-num">{inr(v.sgst)}</td></tr>}
            {v.igst > 0 && <tr><td className="pr-pt-td" colSpan={8}>IGST</td><td className="pr-pt-td pa-num">{inr(v.igst)}</td></tr>}
            <tr><td className="pr-pt-td pr-pt-bold" colSpan={8}>Total {v.kind === 'PRICE_DROP' ? 'credit from' : 'payable to'} supplier</td><td className="pr-pt-td pr-pt-bold pa-num">{inr(v.total)}</td></tr>
          </tfoot>
        </table>
      ) : (
        <table className="pr-pt">
          <thead><tr>
            <th className="pr-pt-th pr-pt-sr">Sr.</th><th className="pr-pt-th">Purchase bill</th><th className="pr-pt-th">Colour</th>
            <th className="pr-pt-th pa-num">Unsold</th><th className="pr-pt-th pa-num">Old selling price</th><th className="pr-pt-th pa-num">New selling price</th>
          </tr></thead>
          <tbody>
            {v.priceChanges.map((pc, i) => (
              <tr key={pc.id} className={i % 2 ? 'pr-pt-alt' : ''}>
                <td className="pr-pt-td pr-pt-sr">{i + 1}</td>
                <td className="pr-pt-td">{pc.purchaseItem?.purchase?.invoiceNo}</td>
                <td className="pr-pt-td">{pc.purchaseItem?.colour}</td>
                <td className="pr-pt-td pa-num">{pc.unsoldQty}</td>
                <td className="pr-pt-td pa-num">{pc.oldSalePrice ? inr(pc.oldSalePrice) : '—'}</td>
                <td className="pr-pt-td pa-num">{inr(pc.newSalePrice)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {v.remarks && <div className="pr-ph-meta" style={{ marginTop: 8 }}>Remarks: {v.remarks}</div>}
      <div className="pr-pf-row">
        <span>Generated by Smart STS · {fmtDate(now)}, {now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}</span>
        <div className="pr-pf-sig">Authorised Signatory</div>
      </div>
    </div>
  );
}