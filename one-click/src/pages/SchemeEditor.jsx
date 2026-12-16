// src/pages/SchemeEditor.jsx
// Enter a scheme from the company's sheet: slabs × categories → payout grid.
import { useEffect, useState } from 'react';
import { schemeAPI } from '../api/axios';

const toInputDate = (d) => (d ? new Date(d).toLocaleDateString('en-CA') : '');
const emptyPayout = () => ({ payoutType: 'FIXED', value: '' });

const blankForm = () => ({
  brand: '',
  name: '',
  fromDate: '',
  toDate: '',
  notes: '',
  gateEnabled: false,
  gateText: '',
  gateFromQty: '',
  gateMissedPayoutPct: 80,
  slabs: [{ minQty: '', maxQty: '' }],
  categories: [{ name: '', models: '', countsForSlab: true, payouts: [emptyPayout()] }],
});

// Saved scheme → editable form
function toForm(s, { asCopy = false } = {}) {
  return {
    brand: s.brand,
    name: asCopy ? `${s.name} (copy)` : s.name,
    fromDate: asCopy ? '' : toInputDate(s.fromDate),
    toDate: asCopy ? '' : toInputDate(s.toDate),
    notes: s.notes || '',
    gateEnabled: s.gateEnabled,
    gateText: s.gateText || '',
    gateFromQty: s.gateFromQty ?? '',
    gateMissedPayoutPct: s.gateMissedPayoutPct ?? 80,
    slabs: s.slabs.map((sl) => ({ minQty: String(sl.minQty), maxQty: sl.maxQty == null ? '' : String(sl.maxQty) })),
    categories: s.categories.map((c) => ({
      name: c.name,
      models: c.models,
      countsForSlab: c.countsForSlab,
      payouts: s.slabs.map((sl) => {
        const p = c.payouts.find((x) => x.slabId === sl.id);
        return p ? { payoutType: p.payoutType, value: String(p.value) } : emptyPayout();
      }),
    })),
  };
}

// The 5 slabs used on most Samsung sheets
const SAMSUNG_SLABS = [
  { minQty: '2', maxQty: '9' }, { minQty: '10', maxQty: '19' }, { minQty: '20', maxQty: '34' },
  { minQty: '35', maxQty: '74' }, { minQty: '75', maxQty: '' },
];

export default function SchemeEditor({ id, copyFrom, onCancel, onSaved, showToast }) {
  const [form, setForm] = useState(blankForm());
  const [loading, setLoading] = useState(!!(id || copyFrom));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const src = id || copyFrom;
    if (!src) return;
    (async () => {
      try {
        const s = await schemeAPI.getById(src);
        setForm(toForm(s, { asCopy: !!copyFrom }));
      } catch (e) { showToast('error', e.message); }
      finally { setLoading(false); }
    })();
  }, [id, copyFrom, showToast]);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  // ── Slabs ──
  const setSlab = (i, key, value) => setForm((f) => {
    const slabs = f.slabs.map((s, j) => (j === i ? { ...s, [key]: value } : { ...s }));
    // Typing slab i's "from" fills the previous slab's empty "to"
    if (key === 'minQty' && i > 0 && slabs[i - 1].maxQty === '' && /^\d+$/.test(value) && Number(value) > 0) {
      slabs[i - 1].maxQty = String(Number(value) - 1);
    }
    return { ...f, slabs };
  });
  const addSlab = () => setForm((f) => ({
    ...f,
    slabs: [...f.slabs, { minQty: '', maxQty: '' }],
    categories: f.categories.map((c) => ({ ...c, payouts: [...c.payouts, emptyPayout()] })),
  }));
  const removeSlab = (i) => setForm((f) => ({
    ...f,
    slabs: f.slabs.filter((_, j) => j !== i),
    categories: f.categories.map((c) => ({ ...c, payouts: c.payouts.filter((_, j) => j !== i) })),
  }));
  const useSamsungSlabs = () => setForm((f) => ({
    ...f,
    slabs: SAMSUNG_SLABS.map((s) => ({ ...s })),
    categories: f.categories.map((c) => ({ ...c, payouts: SAMSUNG_SLABS.map((_, j) => c.payouts[j] || emptyPayout()) })),
  }));

  // ── Categories ──
  const setCat = (ci, key, value) => setForm((f) => ({
    ...f, categories: f.categories.map((c, j) => (j === ci ? { ...c, [key]: value } : c)),
  }));
  const addCat = () => setForm((f) => ({
    ...f, categories: [...f.categories, { name: '', models: '', countsForSlab: true, payouts: f.slabs.map(emptyPayout) }],
  }));
  const removeCat = (ci) => setForm((f) => ({ ...f, categories: f.categories.filter((_, j) => j !== ci) }));
  const setPayout = (ci, si, key, value) => setForm((f) => ({
    ...f,
    categories: f.categories.map((c, j) => (j !== ci ? c : {
      ...c, payouts: c.payouts.map((p, k) => (k === si ? { ...p, [key]: value } : p)),
    })),
  }));

  const save = async () => {
    // Quick checks here; the backend checks everything again
    if (!form.brand.trim()) return showToast('error', 'Enter the brand (e.g. Samsung)');
    if (!form.name.trim()) return showToast('error', 'Enter the scheme name');
    if (!form.fromDate || !form.toDate) return showToast('error', 'Enter the scheme period');
    if (form.fromDate > form.toDate) return showToast('error', 'From date is after To date');
    if (form.slabs.some((s) => s.minQty === '')) return showToast('error', 'Every slab needs a "from" quantity');
    if (form.categories.some((c) => !c.name.trim() || !c.models.trim())) return showToast('error', 'Every category needs a name and its models');
    if (form.categories.some((c) => c.payouts.some((p) => p.value === ''))) return showToast('error', 'Fill every payout box (enter 0 if nothing is paid)');

    setSaving(true);
    try {
      const payload = { ...form };
      const saved = id ? await schemeAPI.update(id, payload) : await schemeAPI.create(payload);
      showToast('success', id ? 'Scheme updated' : 'Scheme saved');
      onSaved(saved.id);
    } catch (e) { showToast('error', e.message); }
    finally { setSaving(false); }
  };

  if (loading) return <div className="ms-page sch-page"><p className="sch-sub">Loading…</p></div>;

  return (
    <div className="ms-page sch-page">
      <div className="ms-page-header">
        <div>
          <h1 className="ms-page-title">{id ? 'Edit scheme' : copyFrom ? 'Copy scheme' : 'New scheme'}</h1>
          <p className="ms-page-subtitle">Enter it exactly as on the company's scheme sheet</p>
        </div>
        <div className="sch-head-actions">
          <button className="ms-btn" onClick={onCancel} disabled={saving}>Cancel</button>
          <button className="ms-btn ms-btn-save" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'SAVE SCHEME'}</button>
        </div>
      </div>

      {/* ── 1. Details ── */}
      <section className="ms-form-card sch-section">
        <h2 className="sch-h2">1. Scheme details</h2>
        <div className="sch-grid-4">
          <label className="sch-field"><span>Brand *</span>
            <input className="ms-input" value={form.brand} placeholder="Samsung" onChange={(e) => set({ brand: e.target.value })} />
          </label>
          <label className="sch-field sch-span-2"><span>Scheme name *</span>
            <input className="ms-input" value={form.name} placeholder="RISE – MBO June '26" onChange={(e) => set({ name: e.target.value })} />
          </label>
          <div className="sch-field-pair">
            <label className="sch-field"><span>From *</span>
              <input className="ms-input" type="date" value={form.fromDate} onChange={(e) => set({ fromDate: e.target.value })} />
            </label>
            <label className="sch-field"><span>To *</span>
              <input className="ms-input" type="date" value={form.toDate} onChange={(e) => set({ toDate: e.target.value })} />
            </label>
          </div>
          <label className="sch-field sch-span-4"><span>Notes</span>
            <input className="ms-input" value={form.notes} placeholder="e.g. IMEI must be activated within 90 days of sellout"
              onChange={(e) => set({ notes: e.target.value })} />
          </label>
        </div>
        {copyFrom && <p className="sch-hint">Copied from an earlier scheme — set the new period and check the amounts.</p>}
      </section>

      {/* ── 2. Slabs ── */}
      <section className="ms-form-card sch-section">
        <div className="sch-section-head">
          <h2 className="sch-h2">2. Quantity slabs</h2>
          <button type="button" className="sch-link" onClick={useSamsungSlabs}>Use 2 / 10 / 20 / 35 / 75</button>
        </div>
        <p className="sch-hint">Total phones sold in the period decide the slab. Leave "to" empty on the last slab for "and above".</p>
        <div className="sch-slab-list">
          {form.slabs.map((s, i) => (
            <div key={i} className="sch-slab">
              <span className="sch-slab-no">Slab {i + 1}</span>
              <input className="ms-input m-0" type="number" min="0" value={s.minQty} placeholder="from"
                onChange={(e) => setSlab(i, 'minQty', e.target.value)} />
              <span className="sch-sub">to</span>
              <input className="ms-input m-0" type="number" min="0" value={s.maxQty} placeholder="& above"
                onChange={(e) => setSlab(i, 'maxQty', e.target.value)} />
              {form.slabs.length > 1 && (
                <button type="button" className="sch-x" title="Remove slab" onClick={() => removeSlab(i)}>×</button>
              )}
            </div>
          ))}
          <button type="button" className="sch-add" onClick={addSlab}>+ Add slab</button>
        </div>
      </section>

      {/* ── 3. Categories + payout grid ── */}
      <section className="ms-form-card sch-section">
        <h2 className="sch-h2">3. Categories and payout</h2>
        <p className="sch-hint">
          List the models in each category, comma separated, as they appear in your items — "A17" counts A17 4/128, A17 6/128 and so on.
          For each slab choose ₹ per phone or % of price (DP is entered later on the tracker).
        </p>
        <div className="sch-grid-wrap">
          <table className="sch-grid">
            <thead>
              <tr>
                <th className="sch-grid-cat">Category</th>
                {form.slabs.map((s, i) => (
                  <th key={i}>{s.minQty === '' ? `Slab ${i + 1}` : s.maxQty === '' ? `${s.minQty}+` : `${s.minQty}–${s.maxQty}`}</th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {form.categories.map((c, ci) => (
                <tr key={ci}>
                  <td className="sch-grid-cat">
                    <input className="ms-input m-0" value={c.name} placeholder="Name, e.g. A36 | A37 | A56 | A57"
                      onChange={(e) => setCat(ci, 'name', e.target.value)} />
                    <textarea className="ms-input m-0 sch-models" rows={2} value={c.models} placeholder="Models: A36, A37, A56, A57"
                      onChange={(e) => setCat(ci, 'models', e.target.value)} />
                    <label className="sch-check">
                      <input type="checkbox" checked={c.countsForSlab} onChange={(e) => setCat(ci, 'countsForSlab', e.target.checked)} />
                      Counts toward slab quantity
                    </label>
                  </td>
                  {c.payouts.map((p, si) => (
                    <td key={si}>
                      <div className="sch-pay">
                        <select className="ms-select m-0" value={p.payoutType} onChange={(e) => setPayout(ci, si, 'payoutType', e.target.value)}
                          aria-label="Payout type">
                          <option value="FIXED">₹</option>
                          <option value="PERCENT">%</option>
                        </select>
                        <input className="ms-input m-0" type="number" min="0" step="0.01" value={p.value}
                          placeholder={p.payoutType === 'PERCENT' ? '2.5' : '500'}
                          onChange={(e) => setPayout(ci, si, 'value', e.target.value)} />
                      </div>
                    </td>
                  ))}
                  <td>
                    {form.categories.length > 1 && (
                      <button type="button" className="sch-x" title="Remove category" onClick={() => removeCat(ci)}>×</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" className="sch-add" onClick={addCat}>+ Add category</button>
      </section>

      {/* ── 4. Gate ── */}
      <section className="ms-form-card sch-section">
        <label className="sch-check sch-h2-check">
          <input type="checkbox" checked={form.gateEnabled} onChange={(e) => set({ gateEnabled: e.target.checked })} />
          <span className="sch-h2">4. Gate condition</span>
        </label>
        {form.gateEnabled ? (
          <div className="sch-grid-4">
            <label className="sch-field sch-span-2"><span>Condition (as on the sheet)</span>
              <input className="ms-input" value={form.gateText} placeholder="5G volume ≥ 100% of Q1'26 average"
                onChange={(e) => set({ gateText: e.target.value })} />
            </label>
            <label className="sch-field"><span>Applies from (phones)</span>
              <input className="ms-input" type="number" min="0" value={form.gateFromQty} placeholder="e.g. 20"
                onChange={(e) => set({ gateFromQty: e.target.value })} />
            </label>
            <label className="sch-field"><span>Payout if missed (%)</span>
              <input className="ms-input" type="number" min="0" max="100" value={form.gateMissedPayoutPct}
                onChange={(e) => set({ gateMissedPayoutPct: e.target.value })} />
            </label>
          </div>
        ) : (
          <p className="sch-hint">Tick if the scheme pays less when a target isn't met (e.g. "80% payout if gate not achieved").</p>
        )}
      </section>

      <div className="sch-foot-actions">
        <button className="ms-btn" onClick={onCancel} disabled={saving}>Cancel</button>
        <button className="ms-btn ms-btn-save" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'SAVE SCHEME'}</button>
      </div>
    </div>
  );
}
