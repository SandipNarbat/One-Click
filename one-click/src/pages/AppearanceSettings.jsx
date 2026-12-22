// src/pages/AppearanceSettings.jsx
// One place for the look of the whole ERP: mode, text size, smallest text,
// boldness, colours and table row height. Changes preview live; Save keeps
// them for every PC in the shop (database); Cancel puts back the saved look.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { appearanceAPI } from '../api/axios';
import { DEFAULTS, applyAppearance, cachedAppearance, saveAppearance, resetAppearance } from '../theme/appearance';
import '../styles/masterStyles.css';
import './AppearanceSettings.css';

const CHOICES = {
  mode: [['light', 'Light'], ['dark', 'Dark']],
  fontScale: [[1, 'Normal'], [1.1, 'Bigger'], [1.2, 'Large'], [1.3, 'Extra large']],
  minFont: [[10, '10px'], [11, '11px'], [12, '12px'], [13, '13px']],
  boldBoost: [[0, 'Normal'], [100, 'Bold'], [200, 'Extra bold']],
  rowHeight: [[32, 'Compact'], [36, 'Normal'], [40, 'Roomy']],
};
const BRANDS = ['#4f46e5', '#2563eb', '#0891b2', '#059669', '#7c3aed', '#c026d3', '#e11d48', '#ea580c', '#334155'];
const BARS = ['#0f172a', '#1e3a8a', '#312e81', '#134e4a', '#4c1d95', '#7f1d1d'];
const HEADS = ['#38bdf8', '#2563eb', '#4f46e5', '#0f766e', '#475569'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const pick = (a) => Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, a[k]]));

function Seg({ name, value, onChange }) {
  return (
    <div className="ap-seg" role="radiogroup">
      {CHOICES[name].map(([v, label]) => (
        <button key={String(v)} type="button" aria-pressed={value === v} className={value === v ? 'ap-on' : ''} onClick={() => onChange(v)}>{label}</button>
      ))}
    </div>
  );
}
function Colours({ value, list, onChange, allowDefault }) {
  return (
    <div className="ap-colours">
      {allowDefault && <button type="button" title="Theme default" className={`ap-swatch ap-swatch-none ${!value ? 'ap-on' : ''}`} onClick={() => onChange('')} />}
      {list.map((c) => <button key={c} type="button" title={c} className={`ap-swatch ${value === c ? 'ap-on' : ''}`} style={{ background: c }} onClick={() => onChange(c)} />)}
      <input className="ap-picker" type="color" value={value || list[0]} onChange={(e) => onChange(e.target.value)} title="Any colour" />
    </div>
  );
}

export default function AppearanceSettings() {
  const navigate = useNavigate();
  const [saved, setSaved] = useState(() => pick(cachedAppearance()));
  const [draft, setDraft] = useState(saved);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const savedRef = useRef(saved);
  savedRef.current = saved;

  // the shop's saved look from the server
  useEffect(() => {
    appearanceAPI.get().then((a) => { const v = pick({ ...DEFAULTS, ...a }); setSaved(v); setDraft(v); }).catch(() => setMsg({ kind: 'warn', text: 'Could not reach the server — showing the look saved on this PC.' }));
  }, []);
  // live preview
  useEffect(() => { applyAppearance(draft); }, [draft]);
  // leaving without saving puts the saved look back
  useEffect(() => () => applyAppearance(savedRef.current), []);

  const set = (k) => (v) => { setDraft((d) => ({ ...d, [k]: v })); setMsg(null); setConfirmReset(false); };
  const dirty = !same(draft, saved);

  const save = async () => {
    setBusy(true); setMsg(null);
    try { const v = pick(await saveAppearance(draft)); setSaved(v); setDraft(v); setMsg({ kind: 'ok', text: 'Saved — every PC in the shop will use this look.' }); }
    catch (e) { setMsg({ kind: 'bad', text: `Shown on this PC, but not saved for the shop: ${e.message}` }); }
    finally { setBusy(false); }
  };
  const reset = async () => {
    setBusy(true); setMsg(null); setConfirmReset(false);
    try { const v = pick(await resetAppearance()); setSaved(v); setDraft(v); setMsg({ kind: 'ok', text: 'Back to the default look.' }); }
    catch (e) { setMsg({ kind: 'bad', text: e.message }); }
    finally { setBusy(false); }
  };

  return (
    <div className="ap-page">
      <div className="ap-head">
        <button className="ap-btn" onClick={() => navigate(-1)}>← Back</button>
        <div>
          <h1 className="ap-title">Appearance</h1>
          <p className="ap-sub">The look of the whole ERP. Changes show at once; Save keeps them for every PC in the shop.</p>
        </div>
        <span className="ap-spacer" />
        <div className="ap-actions">
          <button className="ap-btn" disabled={!dirty || busy} onClick={() => { setDraft(saved); setMsg(null); }}>Cancel</button>
          <button className="ap-btn ap-btn-primary" disabled={!dirty || busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
      {msg && <div className={`ap-msg ap-msg-${msg.kind}`} style={{ marginBottom: 12 }}>{msg.text}</div>}

      <div className="ap-grid">
        <div className="ap-card">
          <div className="ap-row"><span className="ap-label">Mode</span><Seg name="mode" value={draft.mode} onChange={set('mode')} /></div>
          <div className="ap-row"><span className="ap-label">Text size</span><Seg name="fontScale" value={draft.fontScale} onChange={set('fontScale')} /></div>
          <div className="ap-row"><span className="ap-label">Smallest text allowed</span><Seg name="minFont" value={draft.minFont} onChange={set('minFont')} /><span className="ap-hint">Raises any small labels and table text up to this size.</span></div>
          <div className="ap-row"><span className="ap-label">Boldness</span><Seg name="boldBoost" value={draft.boldBoost} onChange={set('boldBoost')} /></div>
          <div className="ap-row"><span className="ap-label">Table row height</span><Seg name="rowHeight" value={draft.rowHeight} onChange={set('rowHeight')} /></div>
          <div className="ap-row"><span className="ap-label">Brand colour (main buttons)</span><Colours value={draft.brand} list={BRANDS} onChange={(v) => set('brand')(v || DEFAULTS.brand)} /></div>
          <div className="ap-row"><span className="ap-label">Top bar colour</span><Colours value={draft.navbarBg} list={BARS} onChange={set('navbarBg')} allowDefault /><span className="ap-hint">Its text turns white or dark automatically.</span></div>
          <div className="ap-row"><span className="ap-label">Table heading colour</span><Colours value={draft.tableHead} list={HEADS} onChange={set('tableHead')} allowDefault /></div>
          <div className="ap-actions">
            {!confirmReset
              ? <button className="ap-btn ap-btn-danger" disabled={busy} onClick={() => setConfirmReset(true)}>Reset to default look</button>
              : <><span className="ap-hint">Reset everything for every PC?</span>
                  <button className="ap-btn ap-btn-danger" onClick={reset}>Yes, reset</button>
                  <button className="ap-btn" onClick={() => setConfirmReset(false)}>No</button></>}
          </div>
        </div>

        <div className="ap-card" aria-label="Preview">
          <div className="ap-preview-bar">One Click</div>
          <p className="ap-preview-title">Preview</p>
          <p className="ap-preview-text">Normal text looks like this. Customer: Ramesh Kumar, ₹12,499.00</p>
          <p className="ap-preview-small">SMALL LABELS AND NOTES LOOK LIKE THIS</p>
          <div className="ap-actions">
            <button className="ms-btn ms-btn-add">+ ADD</button>
            <button className="ms-btn ms-btn-save">SAVE</button>
            <button className="ms-btn ms-btn-clear">CLEAR</button>
          </div>
          <div className="ms-table-wrap">
            <table className="ms-table">
              <thead><tr><th className="ms-th">Bill</th><th className="ms-th">Customer</th><th className="ms-th">Amount</th></tr></thead>
              <tbody>
                <tr className="ms-tr"><td className="ms-td">INV-0011</td><td className="ms-td">Ramesh Kumar</td><td className="ms-td">₹12,499.00</td></tr>
                <tr className="ms-tr"><td className="ms-td">INV-0012</td><td className="ms-td">Anita Devi</td><td className="ms-td">₹8,999.00</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
