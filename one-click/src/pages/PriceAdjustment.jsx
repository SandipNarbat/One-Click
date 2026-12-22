// src/pages/PriceAdjustment.jsx
// Price Adjustment — replaces the old Price Drop page.
//   Price drop        distributor lowers the price on stock you held on a date
//   Price increase    distributor charges more (supplementary invoice) — rare
//   Selling price     change the MRP of unsold stock; no supplier entry
// The original purchase bill is never edited. History, document updates,
// cancelling and printing are on the History tab (PriceAdjustmentHistory).
import { useEffect, useMemo, useRef, useState } from 'react';
import { priceAdjustmentAPI } from '../api/axios';
import MasterLayout from '../components/MasterLayout';
import { useFitScreen } from '../hooks/useMasterPage';
import PriceAdjustmentHistory from './PriceAdjustmentHistory';
import { inr, rs, round2, fmtDate, isoDay, DOC, useToast } from './priceAdjustmentUtils';
import '../styles/masterStyles.css';
import './PriceAdjustment.css';
import './PrintReport.css';

const MODES = [
  { id: 'PRICE_DROP', title: 'Price drop', short: 'Drop', text: 'Distributor lowers the price on stock you held. Your cost and what you owe go down.' },
  { id: 'PRICE_INCREASE', title: 'Price increase', short: 'Increase', text: 'Distributor charges more for stock you held (supplementary invoice). Rare.' },
  { id: 'SALE_PRICE', title: 'Selling price only', short: 'Selling price', text: 'Change the selling price (MRP) of unsold stock. Nothing goes to the supplier.' },
];

export default function PriceAdjustment() {
  const fitRef = useRef(null);
  useFitScreen(fitRef);
  const [tab, setTab] = useState('new');
  const [openId, setOpenId] = useState(null);
  const [toastNode, toast] = useToast();

  return (
    <MasterLayout>
      {toastNode}
      <div ref={fitRef} className="pa-page">
        <div className="pa-head">
          <div>
            <h1 className="pa-title">Price Adjustment</h1>
            <p className="pa-subtitle">Price drop / increase from the distributor, and selling price changes on unsold stock.</p>
          </div>
          <div className="pa-tabs">
            <button className={`pa-tab ${tab === 'new' ? 'pa-tab-on' : ''}`} onClick={() => setTab('new')}>New adjustment</button>
            <button className={`pa-tab ${tab === 'history' ? 'pa-tab-on' : ''}`} onClick={() => setTab('history')}>History</button>
          </div>
        </div>
        {tab === 'new'
          ? <AdjustmentEntry toast={toast} onSaved={(id) => { setOpenId(id); setTab('history'); }} />
          : <PriceAdjustmentHistory toast={toast} openId={openId} onOpened={() => setOpenId(null)} />}
      </div>
    </MasterLayout>
  );
}

// =========================================================================
// NEW ADJUSTMENT
// =========================================================================
function AdjustmentEntry({ toast, onSaved }) {
  const [opts, setOpts] = useState({ suppliers: [], brands: [], models: [] });
  const [mode, setMode] = useState('PRICE_DROP');
  const [supplierId, setSupplierId] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(isoDay());

  const [rows, setRows] = useState([]);
  const [excluded, setExcluded] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [ticked, setTicked] = useState(new Set());
  const [search, setSearch] = useState('');
  const [reload, setReload] = useState(0);

  const [perUnit, setPerUnit] = useState('');
  const [newCost, setNewCost] = useState('');
  const [docType, setDocType] = useState('PENDING');
  const [docNo, setDocNo] = useState('');
  const [docDate, setDocDate] = useState('');
  const [docAmount, setDocAmount] = useState('');
  const [changeSale, setChangeSale] = useState(false);
  const [newSalePrice, setNewSalePrice] = useState('');
  const [remarks, setRemarks] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const isCost = mode !== 'SALE_PRICE';
  const sign = mode === 'PRICE_DROP' ? -1 : 1;

  useEffect(() => { priceAdjustmentAPI.options().then(setOpts).catch((e) => toast('error', e.message)); }, []); // eslint-disable-line

  const models = opts.models.filter((m) => !brand || m.brand.toLowerCase() === brand.toLowerCase());
  const picked0 = models.find((m) => m.model === model);
  const modelKey = picked0 ? `${picked0.brand}|${picked0.model}` : '';
  const supplierName = opts.suppliers.find((s) => String(s.id) === String(supplierId))?.supplierName || '';

  // ── Load the pieces / lines whenever the choice changes ──
  const ready = isCost ? !!(supplierId && model && effectiveDate) : !!model;
  useEffect(() => {
    setConfirming(false); setSaveError('');
    if (!ready) { setRows([]); setExcluded(null); setTicked(new Set()); setLoadError(''); return undefined; }
    let alive = true;
    setLoading(true); setLoadError('');
    const t = setTimeout(async () => {
      try {
        const res = isCost
          ? await priceAdjustmentAPI.eligible({ supplierId, brand, model, effectiveDate })
          : await priceAdjustmentAPI.saleLines({ supplierId, brand, model });
        if (!alive) return;
        const list = res.rows || [];
        setRows(list);
        setExcluded(res.excluded || null);
        const key = isCost ? 'purchaseImeiId' : 'purchaseItemId';
        setTicked(new Set(list.filter((r) => !r.blockedBy).map((r) => r[key]))); // default: all ticked
      } catch (e) { if (alive) { setRows([]); setLoadError(e.message); } }
      finally { if (alive) setLoading(false); }
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [mode, supplierId, brand, model, effectiveDate, ready, reload]); // eslint-disable-line

  const keyOf = (r) => (isCost ? r.purchaseImeiId : r.purchaseItemId);
  const shown = rows.filter((r) => !search.trim()
    || [r.trackingNumber, r.invoiceNo, r.colour, r.supplierName].some((v) => String(v || '').toLowerCase().includes(search.trim().toLowerCase())));
  const picked = rows.filter((r) => ticked.has(keyOf(r)));
  const toggle = (r) => {
    if (r.blockedBy) return;
    setTicked((s) => { const n = new Set(s); n.has(keyOf(r)) ? n.delete(keyOf(r)) : n.add(keyOf(r)); return n; });
    setConfirming(false);
  };
  const tickAll = (on) => { setTicked(on ? new Set(shown.filter((r) => !r.blockedBy).map(keyOf)) : new Set()); setConfirming(false); };

  // ── Amounts ──
  const pu = Number(perUnit) || 0;
  const costs = [...new Set(picked.map((r) => r.currentCost))];
  const oneCost = isCost && costs.length === 1 ? costs[0] : null;
  const onPerUnit = (v) => { setPerUnit(v); setNewCost(v !== '' && oneCost !== null ? String(round2(oneCost + sign * Number(v))) : ''); setConfirming(false); };
  const onNewCost = (v) => {
    setNewCost(v);
    if (v === '' || oneCost === null) { setPerUnit(''); return; }
    setPerUnit(String(round2(Math.abs(oneCost - Number(v)))));
    setConfirming(false);
  };
  const newCostWrongWay = oneCost !== null && newCost !== '' && (sign < 0 ? Number(newCost) >= oneCost : Number(newCost) <= oneCost);

  const calc = useMemo(() => {
    let cgst = 0; let sgst = 0; let igst = 0;
    if (docType === 'GST_NOTE') {
      for (const r of picked) {
        cgst += round2(pu * r.gst.cgst / 100); sgst += round2(pu * r.gst.sgst / 100); igst += round2(pu * r.gst.igst / 100);
      }
    }
    const taxable = round2(pu * picked.length);
    return { taxable, cgst: round2(cgst), sgst: round2(sgst), igst: round2(igst), total: round2(taxable + cgst + sgst + igst) };
  }, [picked, pu, docType]);

  const soldAfter = picked.filter((r) => r.state === 'SOLD_AFTER').length;
  const docMismatch = isCost && docAmount !== '' && pu > 0 && Math.abs(Number(docAmount) - calc.total) > 1;

  // ── Validation before the confirm step ──
  const problem = (() => {
    if (isCost && !supplierId) return 'Choose the supplier (distributor).';
    if (!model) return 'Choose the model.';
    if (isCost && !effectiveDate) return 'Enter the effective date.';
    if (!picked.length) return isCost ? 'Tick at least one IMEI.' : 'Tick at least one stock line.';
    if (isCost) {
      if (!(pu > 0)) return 'Enter the amount per piece.';
      if (newCostWrongWay) return mode === 'PRICE_DROP' ? 'New cost must be lower than the current cost for a drop.' : 'New cost must be higher than the current cost for an increase.';
      if (mode === 'PRICE_DROP' && picked.some((r) => r.currentCost - pu < 0)) return 'The drop is more than the cost of some pieces.';
      if (docType !== 'PENDING' && !docNo.trim()) return 'Enter the supplier\'s note number, or choose "Document pending".';
      if (changeSale && !(Number(newSalePrice) > 0)) return 'Enter the new selling price, or untick "Also change the selling price".';
    } else if (!(Number(newSalePrice) > 0)) return 'Enter the new selling price.';
    return '';
  })();

  const resetAmounts = () => {
    setPerUnit(''); setNewCost(''); setDocNo(''); setDocDate(''); setDocAmount(''); setChangeSale(false);
    setNewSalePrice(''); setRemarks(''); setConfirming(false);
  };

  const save = async () => {
    setSaving(true); setSaveError('');
    try {
      const payload = isCost ? {
        kind: mode, supplierId, brand, model, effectiveDate, adjustmentDate: isoDay(), perUnit: pu,
        docType, docNo, docDate: docDate || null, docAmount: docAmount === '' ? null : Number(docAmount),
        newSalePrice: changeSale ? Number(newSalePrice) : null, remarks,
        purchaseImeiIds: picked.map((r) => r.purchaseImeiId),
      } : {
        kind: mode, supplierId: supplierId || null, brand, model, adjustmentDate: isoDay(),
        newSalePrice: Number(newSalePrice), remarks, purchaseItemIds: picked.map((r) => r.purchaseItemId),
      };
      const res = await priceAdjustmentAPI.create(payload);
      toast('success', `${res.voucherNo} saved`);
      resetAmounts();
      setReload((n) => n + 1);
      onSaved(res.id);
    } catch (e) {
      setSaveError(e.message); setConfirming(false);
    } finally { setSaving(false); }
  };

  // Message shown as a row inside the table (headings always visible)
  const emptyMsg = !ready
    ? (isCost ? 'Choose the supplier, model and effective date to see the eligible IMEIs.' : 'Choose the model to see its unsold stock.')
    : loading ? 'Loading…'
      : loadError ? loadError
        : !rows.length ? (isCost ? `No ${model} from ${supplierName} was in stock on ${fmtDate(effectiveDate)}.` : `No unsold ${model} in stock.`)
          : !shown.length ? 'Nothing matches the search.' : '';

  const modeLabel = MODES.find((m) => m.id === mode).title;
  const effect = mode === 'PRICE_DROP' ? `You will owe ${supplierName || 'the supplier'} ${rs(calc.total)} less.`
    : `You will owe ${supplierName || 'the supplier'} ${rs(calc.total)} more.`;

  return (
    <>
      <div className="pa-filters">
        <div className="pa-field pa-field-auto">
          <span className="pa-label">Type</span>
          <div className="pa-seg" role="radiogroup">
            {MODES.map((m) => (
              <button key={m.id} type="button" title={m.text} aria-pressed={mode === m.id}
                className={mode === m.id ? 'pa-seg-on' : ''}
                onClick={() => { setMode(m.id); resetAmounts(); setSaveError(''); }}>
                {m.short}
              </button>
            ))}
          </div>
        </div>
        <label className="pa-field pa-field-wide">
          <span className="pa-label">{isCost ? 'Supplier (distributor)' : 'Supplier (optional)'}</span>
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">{isCost ? 'Choose supplier…' : 'All suppliers'}</option>
            {opts.suppliers.map((s) => <option key={s.id} value={s.id}>{s.supplierName}</option>)}
          </select>
        </label>
        <label className="pa-field">
          <span className="pa-label">Brand</span>
          <select value={brand} onChange={(e) => { setBrand(e.target.value); setModel(''); }}>
            <option value="">All brands</option>
            {opts.brands.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        <label className="pa-field pa-field-wide">
          <span className="pa-label">Model</span>
          <select value={modelKey} onChange={(e) => {
            const m = models.find((x) => `${x.brand}|${x.model}` === e.target.value);
            setModel(m ? m.model : ''); if (m && !brand) setBrand(m.brand);
          }}>
            <option value="">Choose model…</option>
            {models.map((m) => <option key={`${m.brand}|${m.model}`} value={`${m.brand}|${m.model}`}>{m.brand ? `${m.brand} · ` : ''}{m.model}</option>)}
          </select>
        </label>
        {isCost && (
          <label className="pa-field pa-field-narrow" title="The date the new price applies from. Stock you held on this date is eligible, even if sold since.">
            <span className="pa-label">Effective date</span>
            <input type="date" value={effectiveDate} max={isoDay()} onChange={(e) => setEffectiveDate(e.target.value)} />
          </label>
        )}
      </div>

      <div className="pa-body">
        {/* ── Pieces / lines ── */}
        <div className="pa-box">
          <div className="pa-box-head">
            <span className="pa-box-title">{isCost ? 'Eligible IMEIs' : 'Unsold stock lines'}</span>
            <span className="pa-muted">{picked.length} of {rows.length} ticked{isCost && soldAfter ? ` · ${soldAfter} sold after the date` : ''}</span>
            <span className="pa-spacer" />
            <input className="pa-input" placeholder={isCost ? 'Search IMEI / bill…' : 'Search bill / colour…'} value={search} onChange={(e) => setSearch(e.target.value)} />
            <button className="pa-link" onClick={() => tickAll(true)}>Select all</button>
            <button className="pa-link" onClick={() => tickAll(false)}>None</button>
          </div>
          <div className="pa-table-wrap">
            {isCost ? (
              <table className="pa-table">
                <thead><tr>
                  <th></th><th>IMEI / Serial</th><th>Bill</th><th>Bill date</th><th>Colour</th><th>Stock</th>
                  <th className="pa-num">Cost now</th><th className="pa-num">New cost</th>
                </tr></thead>
                <tbody>
                  {emptyMsg ? <tr><td className="pa-empty-cell" colSpan={8}>{emptyMsg}</td></tr> : shown.map((r) => {
                    const on = ticked.has(r.purchaseImeiId);
                    return (
                      <tr key={r.purchaseImeiId} onClick={() => toggle(r)}
                        className={r.blockedBy ? 'pa-row-blocked' : on ? 'pa-row-sel' : 'pa-row-off'}
                        title={r.blockedBy ? `Already adjusted by ${r.blockedBy} for this effective date` : r.earlier.length ? `Earlier: ${r.earlier.map((e) => `${e.voucherNo} (${inr(e.change)})`).join(', ')}` : ''}>
                        <td><input type="checkbox" checked={on} disabled={!!r.blockedBy} onChange={() => toggle(r)} onClick={(e) => e.stopPropagation()} /></td>
                        <td><b>{r.trackingNumber}</b></td>
                        <td>{r.invoiceNo}</td>
                        <td>{fmtDate(r.invoiceDate)}</td>
                        <td>{r.colour}</td>
                        <td>{r.blockedBy ? <span className="pa-pill pa-pill-plain">Done: {r.blockedBy}</span>
                          : r.state === 'IN_STOCK' ? <span className="pa-pill pa-pill-good">In stock</span>
                            : <span className="pa-pill pa-pill-warn" title={`Bill ${r.soldInvoice}`}>Sold {fmtDate(r.soldOn)}</span>}</td>
                        <td className="pa-num">{inr(r.currentCost)}</td>
                        <td className={`pa-num ${on && pu ? (sign < 0 ? 'pa-down' : 'pa-up') : ''}`}>{on && pu ? inr(r.currentCost + sign * pu) : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <table className="pa-table">
                <thead><tr>
                  <th></th><th>Bill</th><th>Bill date</th><th>Supplier</th><th>Colour</th>
                  <th className="pa-num">Unsold</th><th className="pa-num">Cost</th><th className="pa-num">Selling price now</th><th className="pa-num">New</th>
                </tr></thead>
                <tbody>
                  {emptyMsg ? <tr><td className="pa-empty-cell" colSpan={9}>{emptyMsg}</td></tr> : shown.map((r) => {
                    const on = ticked.has(r.purchaseItemId);
                    return (
                      <tr key={r.purchaseItemId} onClick={() => toggle(r)} className={on ? 'pa-row-sel' : 'pa-row-off'}>
                        <td><input type="checkbox" checked={on} onChange={() => toggle(r)} onClick={(e) => e.stopPropagation()} /></td>
                        <td>{r.invoiceNo}</td><td>{fmtDate(r.invoiceDate)}</td><td>{r.supplierName}</td><td>{r.colour}</td>
                        <td className="pa-num">{r.unsoldQty}</td>
                        <td className="pa-num">{inr(r.purchaseRate)}</td>
                        <td className="pa-num">{r.salePrice ? inr(r.salePrice) : '—'}</td>
                        <td className="pa-num">{on && Number(newSalePrice) > 0 ? <b>{inr(newSalePrice)}</b> : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          {isCost && excluded && (excluded.soldBefore + excluded.returned + excluded.other > 0) && (
            <div className="pa-note">
              Not eligible: {[excluded.soldBefore && `${excluded.soldBefore} sold before ${fmtDate(effectiveDate)}`,
                excluded.returned && `${excluded.returned} returned to the supplier`,
                excluded.other && `${excluded.other} on a draft bill or other status`].filter(Boolean).join(' · ')}
            </div>
          )}
        </div>

        {/* ── Amount, document, summary ── */}
        <div className="pa-box pa-side-split">
          <div className="pa-side-scroll">
          {isCost ? (
            <>
              <div className="pa-side-section">
                <div className="pa-side-title">{mode === 'PRICE_DROP' ? 'Drop' : 'Increase'} per piece (before GST)</div>
                <div className="pa-row2">
                  <label className="pa-field pa-big"><span className="pa-label">Amount ₹</span>
                    <input type="number" min="0" step="0.01" value={perUnit} onChange={(e) => onPerUnit(e.target.value)} placeholder="1000" />
                  </label>
                  <label className="pa-field pa-big" title={oneCost === null ? 'Only when all ticked pieces have the same cost' : ''}>
                    <span className="pa-label">or new cost ₹</span>
                    <input type="number" min="0" step="0.01" value={newCost} disabled={oneCost === null} onChange={(e) => onNewCost(e.target.value)}
                      placeholder={oneCost !== null ? inr(oneCost) : picked.length ? 'costs differ' : 'tick IMEIs'} />
                  </label>
                </div>
              </div>

              <div className="pa-side-section">
                <div className="pa-side-title">Supplier's document</div>
                <div className="pa-seg pa-seg-full" role="radiogroup">
                  {[
                    ['GST_NOTE', `GST ${mode === 'PRICE_DROP' ? 'credit' : 'debit'} note`],
                    ['COMMERCIAL_NOTE', 'No GST'],
                    ['PENDING', 'Pending'],
                  ].map(([k, label]) => (
                    <button key={k} type="button" aria-pressed={docType === k} title={DOC[k]}
                      className={docType === k ? 'pa-seg-on' : ''}
                      onClick={() => { setDocType(k); setConfirming(false); }}>
                      {label}
                    </button>
                  ))}
                </div>
                {docType !== 'PENDING' ? (
                  <div className="pa-row3">
                    <label className="pa-field"><span className="pa-label">Note no.</span>
                      <input value={docNo} onChange={(e) => setDocNo(e.target.value)} placeholder="CN-1234" /></label>
                    <label className="pa-field"><span className="pa-label">Date</span>
                      <input type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} /></label>
                    <label className="pa-field" title="Amount printed on the supplier's note — used only to cross-check"><span className="pa-label">Note ₹</span>
                      <input type="number" min="0" step="0.01" value={docAmount} onChange={(e) => setDocAmount(e.target.value)} /></label>
                  </div>
                ) : (
                  <span className="pa-hint">Saved without GST. Add the note later in History.</span>
                )}
              </div>

              <div className="pa-inline">
                <label className="pa-check" title="Also change the selling price of the unsold pieces">
                  <input type="checkbox" checked={changeSale} onChange={(e) => setChangeSale(e.target.checked)} />
                  New selling price
                </label>
                <input className="pa-input" type="number" min="0" step="1" value={newSalePrice} disabled={!changeSale}
                  onChange={(e) => setNewSalePrice(e.target.value)} placeholder={changeSale ? '₹ for unsold pieces' : 'unchanged'} />
              </div>
            </>
          ) : (
            <div className="pa-side-section">
              <div className="pa-side-title">New selling price</div>
              <label className="pa-field pa-big"><span className="pa-label">₹ per piece</span>
                <input type="number" min="0" step="1" value={newSalePrice} onChange={(e) => { setNewSalePrice(e.target.value); setConfirming(false); }} placeholder="12499" /></label>
              <span className="pa-hint">Counter Sale will suggest this price for the ticked lines. Sold pieces are not affected.</span>
            </div>
          )}

          <label className="pa-field"><span className="pa-label">Remarks</span>
            <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. Samsung price protection, Dec 2026" /></label>
          </div>

          {/* Pinned at the bottom: summary + Apply, always visible */}
          <div className="pa-side-foot">
          {isCost ? (
            <div className="pa-sum">
              <div className="pa-sum-row"><span>{picked.length} piece{picked.length === 1 ? '' : 's'} × {rs(pu)}</span><span>{rs(calc.taxable)}</span></div>
              {(calc.cgst + calc.sgst + calc.igst) > 0 && (
                <div className="pa-sum-row pa-muted">
                  <span>{[calc.cgst && `CGST ${inr(calc.cgst)}`, calc.sgst && `SGST ${inr(calc.sgst)}`, calc.igst && `IGST ${inr(calc.igst)}`].filter(Boolean).join(' · ')}</span>
                  <span>{rs(calc.cgst + calc.sgst + calc.igst)}</span>
                </div>
              )}
              <div className="pa-sum-row pa-sum-total"><span>Total</span><span>{rs(calc.total)}</span></div>
              {pu > 0 && picked.length > 0 && <div className="pa-effect">{effect}</div>}
              {soldAfter > 0 && pu > 0 && <div className="pa-effect pa-muted">{soldAfter} of these were sold after the date: they count for the supplier, but their sale bills don't change.</div>}
            </div>
          ) : (
            <div className="pa-sum">
              <div className="pa-sum-row"><span>Lines ticked</span><span>{picked.length}</span></div>
              <div className="pa-sum-row"><span>Unsold pieces</span><span>{picked.reduce((a, r) => a + r.unsoldQty, 0)}</span></div>
              <div className="pa-sum-row pa-sum-total"><span>New selling price</span><span>{Number(newSalePrice) > 0 ? rs(newSalePrice) : '—'}</span></div>
            </div>
          )}

          {docMismatch && (
            <div className="pa-msg pa-msg-warn">
              The supplier's note says {rs(docAmount)}, but {picked.length} × {rs(pu)}{docType === 'GST_NOTE' ? ' + GST' : ''} = {rs(calc.total)}. Check the ticked pieces or the amount.
            </div>
          )}
          {saveError && <div className="pa-msg pa-msg-bad">{saveError}</div>}

          {!confirming ? (
            <button className="pa-btn pa-btn-primary pa-btn-full" disabled={!!problem || saving} title={problem}
              onClick={() => setConfirming(true)}>
              {isCost ? `Apply ${modeLabel.toLowerCase()}` : 'Change selling price'}
            </button>
          ) : (
            <div className="pa-msg pa-msg-warn">
              {isCost
                ? <>Post a {modeLabel.toLowerCase()} of <b>{rs(calc.total)}</b> for <b>{picked.length}</b> {model} from <b>{supplierName}</b>? This changes their cost and the supplier ledger.</>
                : <>Set the selling price of <b>{picked.length}</b> line(s) of {model} to <b>{rs(newSalePrice)}</b>?</>}
              <div className="pa-row2" style={{ marginTop: 8 }}>
                <button className="pa-btn pa-btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Yes, post it'}</button>
                <button className="pa-btn" onClick={() => setConfirming(false)} disabled={saving}>Back</button>
              </div>
            </div>
          )}
          {problem && !confirming && <span className="pa-muted" style={{ fontSize: 12 }}>{problem}</span>}
          </div>
        </div>
      </div>
    </>
  );
}
