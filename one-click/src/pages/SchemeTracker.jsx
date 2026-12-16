// src/pages/SchemeTracker.jsx
// One scheme: phones counted, current slab, expected payout, next slab,
// category/model breakdown, and DP entry for percentage payouts.
import { Fragment, useCallback, useEffect, useState } from 'react';
import { schemeAPI } from '../api/axios';
import { money, fmtDate, slabLabel, STATUS_LABEL } from './schemeUtils';

const rateText = (r) => (!r ? '—' : r.payoutType === 'PERCENT' ? `${r.value}%` : `₹${money(r.value).replace(/\.00$/, '')}`);

export default function SchemeTracker({ id, onBack, onEdit, onCopy, onDeleted, showToast, askConfirm }) {
  const [t, setT] = useState(null);
  const [loading, setLoading] = useState(true);
  const [openCat, setOpenCat] = useState(null);
  const [openModel, setOpenModel] = useState(null);
  const [priceDraft, setPriceDraft] = useState({}); // model → { value, label }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await schemeAPI.tracker(id);
      setT(res);
      setPriceDraft({});
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  }, [id, showToast]);

  useEffect(() => { load(); }, [load]);

  const toggleGate = async (achieved) => {
    try { await schemeAPI.setGate(id, achieved); await load(); }
    catch (e) { showToast('error', e.message); }
  };

  const savePrice = async (model) => {
    const d = priceDraft[model];
    if (!d) return;
    const v = String(d.value ?? '').trim();
    if (v !== '' && !(Number(v) > 0)) return showToast('error', 'Enter a price above zero');
    try {
      await schemeAPI.setModelPrice(id, { model, basePrice: v === '' ? null : Number(v), label: d.label || 'DP' });
      showToast('success', v === '' ? `Price removed for ${model}` : `${d.label || 'DP'} saved for ${model}`);
      await load();
    } catch (e) { showToast('error', e.message); }
  };

  const remove = async () => {
    const ok = await askConfirm({
      title: `Delete "${t.scheme.name}"?`,
      message: 'Only the scheme setup is deleted — your sales bills are not touched.',
      confirmText: 'Delete scheme',
      cancelText: 'Keep it',
      danger: true,
    });
    if (!ok) return;
    try { await schemeAPI.delete(id); showToast('success', 'Scheme deleted'); onDeleted(); }
    catch (e) { showToast('error', e.message); }
  };

  if (loading && !t) return <div className="ms-page sch-page"><p className="sch-sub">Loading…</p></div>;
  if (!t) return <div className="ms-page sch-page"><button className="ms-btn" onClick={onBack}>← Back</button></div>;

  const s = t.scheme;
  const cur = t.currentSlabIndex >= 0 ? s.slabs[t.currentSlabIndex] : null;
  const anyPercent = t.categories.some((c) => c.ratesBySlab.some((r) => r?.payoutType === 'PERCENT'));

  return (
    <div className="ms-page sch-page">
      <div className="ms-page-header">
        <div>
          <h1 className="ms-page-title">{s.name}</h1>
          <p className="ms-page-subtitle">
            {s.brand} · {fmtDate(s.fromDate)} – {fmtDate(s.toDate)} ·{' '}
            <span className={`sch-badge sch-st-${s.status.toLowerCase()}`}>{STATUS_LABEL[s.status]}</span>
            {s.status === 'RUNNING' && s.daysLeft != null && <> · {s.daysLeft === 0 ? 'last day' : `${s.daysLeft} day${s.daysLeft === 1 ? '' : 's'} left`}</>}
          </p>
        </div>
        <div className="sch-head-actions">
          <button className="ms-btn" onClick={onBack}>← Back</button>
          <button className="ms-btn" onClick={load} disabled={loading}>{loading ? '…' : '↻'}</button>
          <button className="ms-btn" onClick={() => onCopy(id)} title="Same setup for the next period">Copy for next period</button>
          <button className="ms-btn ms-btn-edit" onClick={() => onEdit(id)}>Edit</button>
          <button className="ms-btn ms-btn-clear" onClick={remove}>Delete</button>
        </div>
      </div>

      {/* ── Headline ── */}
      <div className="sch-summary">
        <div className="sch-sum-cell">
          <span>Phones counted</span>
          <strong>{t.slabQty}</strong>
          <em>sold in period, returns removed</em>
        </div>
        <div className="sch-sum-cell">
          <span>Current slab</span>
          <strong>{cur ? slabLabel(cur) : 'Not reached'}</strong>
          <em>{cur ? `slab ${t.currentSlabIndex + 1} of ${s.slabs.length}` : `${s.slabs[0]?.minQty ?? 0} phones needed`}</em>
        </div>
        <div className="sch-sum-cell sch-sum-green">
          <span>Expected incentive</span>
          <strong>₹{money(t.expectedPayout)}</strong>
          <em>
            {t.gateApplies && t.gateFactor < 1 ? `₹${money(t.grossPayout)} × ${s.gateMissedPayoutPct}% (gate not met)` : 'at the current slab'}
          </em>
        </div>
        <div className={`sch-sum-cell ${t.next ? 'sch-sum-next' : ''}`}>
          <span>Next slab</span>
          {t.next ? (
            <>
              <strong>{t.next.unitsNeeded} more</strong>
              <em>
                to reach {slabLabel(s.slabs[t.next.slabIndex])}: phones already sold would earn ₹{money(t.next.payoutOnCurrentUnits)}
                {' '}
                <b className={t.next.extra >= 0 ? 'sch-pos' : 'sch-neg'}>
                  ({t.next.extra >= 0 ? '+' : '−'}₹{money(Math.abs(t.next.extra))})
                </b>
                {t.next.gateWillApply ? ' · gate cut applies' : ''}
              </em>
            </>
          ) : (
            <><strong>Top slab</strong><em>highest slab reached</em></>
          )}
        </div>
      </div>

      {/* ── Warnings ── */}
      {t.missingPrices.length > 0 && (
        <div className="sch-alert sch-alert-amber">
          <b>Percentage payout uses purchase price for:</b> {t.missingPrices.join(', ')}. Enter the DP (or any price) in the model list below for an exact figure.
        </div>
      )}
      {t.unmatchedModels.length > 0 && (
        <div className="sch-alert sch-alert-grey">
          <b>{s.brand} phones sold but not in any category (not counted):</b>{' '}
          {t.unmatchedModels.map((m) => `${m.model} (${m.units})`).join(', ')}.
          {' '}If any belong to this scheme, add the model in <button type="button" className="sch-link" onClick={() => onEdit(id)}>Edit</button>.
        </div>
      )}

      {/* ── Gate ── */}
      {s.gateEnabled && (
        <div className="sch-gate">
          <label className="sch-check">
            <input type="checkbox" checked={s.gateAchieved} onChange={(e) => toggleGate(e.target.checked)} />
            <b>Gate achieved</b>
          </label>
          <span className="sch-sub">
            {s.gateText || 'Gate condition'}
            {s.gateFromQty ? ` · applies from ${s.gateFromQty} phones` : ''}
            {` · if missed, payout is ${s.gateMissedPayoutPct}%`}
          </span>
        </div>
      )}

      {/* ── Rate card ── */}
      <div className="ms-table-card sch-card">
        <div className="sch-card-title">Rate card</div>
        <div className="ms-table-wrap">
          <table className="ms-table sch-rate">
            <thead>
              <tr>
                <th className="ms-th">Category</th>
                {s.slabs.map((sl, i) => (
                  <th key={sl.id} className={`ms-th sch-c ${i === t.currentSlabIndex ? 'sch-cur-col' : ''}`}>
                    {slabLabel(sl)}{i === t.currentSlabIndex ? ' ●' : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.categories.map((c) => (
                <tr key={c.id} className="ms-tr">
                  <td className="ms-td">
                    {c.name}
                    {!c.countsForSlab && <span className="sch-tag">not in slab qty</span>}
                  </td>
                  {c.ratesBySlab.map((r, i) => (
                    <td key={i} className={`ms-td sch-c ${i === t.currentSlabIndex ? 'sch-cur-col' : ''}`}>{rateText(r)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Breakdown ── */}
      <div className="ms-table-card sch-card">
        <div className="sch-card-title">
          Phones and payout
          {anyPercent && <span className="sch-sub"> · for % lines, enter DP or any price per model to calculate</span>}
        </div>
        <div className="ms-table-wrap">
          <table className="ms-table sch-table">
            <thead>
              <tr>
                <th className="ms-th">Category / model</th>
                <th className="ms-th sch-c">Phones</th>
                <th className="ms-th">Rate now</th>
                <th className="ms-th">Price used</th>
                <th className="ms-th sch-r">Payout (₹)</th>
              </tr>
            </thead>
            <tbody>
              {t.categories.map((c) => {
                const isOpen = openCat === c.id;
                const pct = c.rule?.payoutType === 'PERCENT';
                const hasPctAnySlab = c.ratesBySlab.some((r) => r?.payoutType === 'PERCENT');
                return (
                  <Fragment key={c.id}>
                    <tr className="ms-tr sch-row sch-cat-row" onClick={() => setOpenCat(isOpen ? null : c.id)}>
                      <td className="ms-td sch-strong"><span className="sch-caret">{isOpen ? '▾' : '▸'}</span> {c.name}</td>
                      <td className="ms-td sch-c sch-strong">{c.units}</td>
                      <td className="ms-td">
                        {c.rule ? (pct ? <span className="sch-badge sch-pct">{c.rule.value}% of price</span> : `₹${money(c.rule.value)} / phone`) : <span className="sch-sub">slab not reached</span>}
                      </td>
                      <td className="ms-td sch-sub">{pct ? 'per model ↓' : '—'}</td>
                      <td className="ms-td sch-r sch-strong">{money(c.amount)}</td>
                    </tr>
                    {isOpen && c.models.length === 0 && (
                      <tr><td colSpan={5} className="ms-td sch-sub sch-indent">No phones of this category sold in the period.</td></tr>
                    )}
                    {isOpen && c.models.map((m) => {
                      const key = `${c.id}|${m.model}`;
                      const draft = priceDraft[m.model];
                      const mOpen = openModel === key;
                      return (
                        <Fragment key={key}>
                          <tr className="ms-tr sch-model-row">
                            <td className="ms-td sch-indent">
                              <button type="button" className="sch-link" onClick={() => setOpenModel(mOpen ? null : key)}>
                                {mOpen ? '▾' : '▸'} {m.model}
                              </button>
                              {m.returned > 0 && <span className="sch-sub"> · {m.returned} returned</span>}
                            </td>
                            <td className="ms-td sch-c">{m.units}</td>
                            <td className="ms-td sch-sub">{c.rule ? rateText(c.rule) : '—'}</td>
                            <td className="ms-td">
                              {hasPctAnySlab ? (
                                <div className="sch-price">
                                  <select className="ms-select m-0" aria-label="Price type"
                                    value={draft?.label ?? (m.priceEntered ? m.basePriceSource : 'DP')}
                                    onChange={(e) => setPriceDraft((p) => ({ ...p, [m.model]: { value: draft?.value ?? (m.priceEntered ? m.basePrice : ''), label: e.target.value } }))}>
                                    <option value="DP">DP</option>
                                    <option value="Other price">Other</option>
                                  </select>
                                  <input className="ms-input m-0" type="number" min="0" step="0.01"
                                    value={draft?.value ?? (m.priceEntered ? m.basePrice : '')}
                                    placeholder={m.purchasePriceAvg ? `${m.purchasePriceAvg} (purchase)` : 'enter price'}
                                    onChange={(e) => setPriceDraft((p) => ({ ...p, [m.model]: { label: draft?.label ?? (m.priceEntered ? m.basePriceSource : 'DP'), value: e.target.value } }))}
                                    onBlur={() => savePrice(m.model)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                                  {!m.priceEntered && m.basePrice && <span className="sch-tag sch-tag-amber">purchase price</span>}
                                </div>
                              ) : <span className="sch-sub">—</span>}
                            </td>
                            <td className="ms-td sch-r">{money(m.amount)}</td>
                          </tr>
                          {mOpen && (
                            <tr className="sch-bills-row">
                              <td colSpan={5} className="ms-td">
                                <table className="sch-bills">
                                  <thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th className="sch-c">Qty</th><th>IMEI / Serial</th></tr></thead>
                                  <tbody>
                                    {m.bills.map((b, i) => (
                                      <tr key={i}>
                                        <td className="sch-strong">{b.invoiceNo}</td>
                                        <td>{fmtDate(b.invoiceDate)}</td>
                                        <td>{b.customerName}</td>
                                        <td className="sch-c">{b.qty}{b.returned ? ` (−${b.returned})` : ''}</td>
                                        <td>{b.imeis.length ? b.imeis.join(', ') : '—'}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td className="ms-td sch-strong">Total</td>
                <td className="ms-td sch-c sch-strong">{t.categories.reduce((a, c) => a + c.units, 0)}</td>
                <td className="ms-td" colSpan={2}>
                  {t.gateApplies && t.gateFactor < 1 && <span className="sch-sub">gross ₹{money(t.grossPayout)} × {s.gateMissedPayoutPct}%</span>}
                </td>
                <td className="ms-td sch-r sch-strong">{money(t.expectedPayout)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <p className="sch-hint">
        Expected figure from your own bills. The company pays on IMEI activation, so check it against the distributor's statement.
        {s.notes ? ` Note: ${s.notes}` : ''}
      </p>
    </div>
  );
}