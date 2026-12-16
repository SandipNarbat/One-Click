// src/pages/Schemes.jsx
// Company scheme tracker: list of schemes → tracker for one scheme → editor.
import { useCallback, useEffect, useState } from 'react';
import { schemeAPI } from '../api/axios';
// import MasterLayout from '../components/MasterLayout';
import useDialog from '../hooks/useDialog';
import SchemeEditor from './SchemeEditor';
import SchemeTracker from './SchemeTracker';
import { money, fmtDate, slabLabel, STATUS_LABEL } from './schemeUtils';
import '../styles/masterStyles.css';
import './Schemes.css';


const FILTERS = [
  { value: 'RUNNING', label: 'Running' },
  { value: 'UPCOMING', label: 'Upcoming' },
  { value: 'ENDED', label: 'Ended' },
  { value: 'ALL', label: 'All' },
];

export default function Schemes() {
  const [view, setView] = useState({ name: 'list' }); // list | track {id} | edit {id?, copyFrom?}
  const [filter, setFilter] = useState('RUNNING');
  const [brand, setBrand] = useState('');
  const [data, setData] = useState({ rows: [], brands: [] });
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const { askConfirm, dialog } = useDialog();

  const showToast = useCallback((type, msg) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 3500);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await schemeAPI.list({ filter, brand: brand || undefined });
      setData({ rows: res?.rows || [], brands: res?.brands || [] });
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  }, [filter, brand, showToast]);

  useEffect(() => { if (view.name === 'list') load(); }, [view, load]);

  const running = data.rows.filter((r) => r.status === 'RUNNING');
  const runningTotal = running.reduce((a, r) => a + r.expectedPayout, 0);

  const shared = { showToast, askConfirm };

  return (
    <>
      {dialog}
      {toast && <div className={`ms-toast ms-toast-${toast.type}`}>{toast.msg}</div>}

      {view.name === 'track' && (
        <SchemeTracker
          {...shared}
          id={view.id}
          onBack={() => setView({ name: 'list' })}
          onEdit={(id) => setView({ name: 'edit', id })}
          onCopy={(id) => setView({ name: 'edit', copyFrom: id })}
          onDeleted={() => setView({ name: 'list' })}
        />
      )}

      {view.name === 'edit' && (
        <SchemeEditor
          {...shared}
          id={view.id}
          copyFrom={view.copyFrom}
          onCancel={() => setView(view.id ? { name: 'track', id: view.id } : { name: 'list' })}
          onSaved={(id) => setView({ name: 'track', id })}
        />
      )}

      {view.name === 'list' && (
        <div className="ms-page sch-page">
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
              <h1 className="ms-page-title">Schemes</h1>
              <p className="ms-page-subtitle">Company incentive schemes — phones counted live from your sales bills</p>
            </div>
            <button className="ms-btn ms-btn-add" onClick={() => setView({ name: 'edit' })}>+ NEW SCHEME</button>
          </div>

          {filter === 'RUNNING' && running.length > 0 && (
            <div className="sch-summary sch-summary-2">
              <div className="sch-sum-cell"><span>Running schemes</span><strong>{running.length}</strong></div>
              <div className="sch-sum-cell sch-sum-green"><span>Expected incentive so far</span><strong>₹{money(runningTotal)}</strong></div>
            </div>
          )}

          <div className="ms-table-card">
            <div className="sch-toolbar">
              <div className="sch-chips">
                {FILTERS.map((f) => (
                  <button key={f.value} className={`sch-chip ${filter === f.value ? 'sch-chip-active' : ''}`} onClick={() => setFilter(f.value)}>
                    {f.label}
                  </button>
                ))}
              </div>
              <select className="ms-select m-0 sch-brand-select" value={brand} onChange={(e) => setBrand(e.target.value)}>
                <option value="">All brands</option>
                {data.brands.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>

            <div className="ms-table-wrap">
              <table className="ms-table sch-table">
                <thead>
                  <tr>
                    <th className="ms-th">Scheme</th>
                    <th className="ms-th">Period</th>
                    <th className="ms-th">Status</th>
                    <th className="ms-th sch-c">Phones</th>
                    <th className="ms-th">Slab</th>
                    <th className="ms-th sch-r">Expected (₹)</th>
                    <th className="ms-th">Next slab</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.length === 0 ? (
                    <tr><td colSpan={7} className="ms-empty">
                      {loading ? 'Loading…' : filter === 'RUNNING' ? 'No scheme running today. Add one with "New scheme".' : 'No schemes in this view.'}
                    </td></tr>
                  ) : data.rows.map((r) => (
                    <tr key={r.id} className="ms-tr sch-row" onClick={() => setView({ name: 'track', id: r.id })}>
                      <td className="ms-td">
                        <div className="sch-strong">{r.name}</div>
                        <div className="sch-sub">{r.brand} · {r.categoryCount} categor{r.categoryCount === 1 ? 'y' : 'ies'}</div>
                      </td>
                      <td className="ms-td">{fmtDate(r.fromDate)} – {fmtDate(r.toDate)}</td>
                      <td className="ms-td">
                        <span className={`sch-badge sch-st-${r.status.toLowerCase()}`}>{STATUS_LABEL[r.status]}</span>
                        {r.status === 'RUNNING' && r.daysLeft != null && (
                          <div className="sch-sub">{r.daysLeft === 0 ? 'last day' : `${r.daysLeft} day${r.daysLeft === 1 ? '' : 's'} left`}</div>
                        )}
                      </td>
                      <td className="ms-td sch-c sch-strong">{r.status === 'UPCOMING' ? '—' : r.slabQty}</td>
                      <td className="ms-td">{r.status === 'UPCOMING' ? '—' : r.currentSlab ? slabLabel(r.currentSlab) : <span className="sch-sub">not reached</span>}</td>
                      <td className="ms-td sch-r sch-strong">
                        {r.status === 'UPCOMING' ? '—' : money(r.expectedPayout)}
                        {r.missingPrices > 0 && <div className="sch-warn-text">enter DP for {r.missingPrices}</div>}
                      </td>
                      <td className="ms-td">
                        {r.next && r.status !== 'ENDED' && r.status !== 'UPCOMING'
                          ? <span>{r.next.unitsNeeded} more → {r.next.minQty}+</span>
                          : <span className="sch-sub">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </>
  );
}