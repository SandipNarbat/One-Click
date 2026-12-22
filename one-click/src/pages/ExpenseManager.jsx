// src/pages/ExpenseManager.jsx
// Expense Manager — standalone shop expenses (tea, petrol, courier…).
// Separate from the ERP: nothing here touches ledgers, stock or accounts.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { expenseAPI } from '../api/axios';
import { useFitScreen } from '../hooks/useMasterPage';
import './ExpenseManager.css';

const MODES = [
  { id: 'CASH', label: 'Cash' }, { id: 'UPI', label: 'UPI' }, { id: 'BANK', label: 'Bank' }, { id: 'CARD', label: 'Card' },
];
const MODE_LABEL = Object.fromEntries(MODES.map((m) => [m.id, m.label]));
const COLORS = ['#ef4444', '#f59e0b', '#2563eb', '#10b981', '#8b5cf6', '#ec4899', '#14b8a6', '#78716c'];
const MODE_COLORS = { CASH: '#ef4444', UPI: '#f59e0b', CARD: '#2563eb', BANK: '#10b981' };

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const isoDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fmtDay = (iso) => {
  if (!iso) return '';
  const d = typeof iso === 'string' && iso.length === 10 ? new Date(`${iso}T12:00:00`) : new Date(iso);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};
const shortDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });

// ── small icons ──
const Svg = ({ children, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);
const IconWallet = () => <Svg><rect x="2" y="6" width="20" height="14" rx="2" /><path d="M16 13h2" /><path d="M2 10h20" /></Svg>;
const IconCal = () => <Svg><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></Svg>;
const IconBars = () => <Svg><path d="M18 20V10M12 20V4M6 20v-6" /></Svg>;
// Category icons — picked from words in the category name (first match wins).
// Anything unrecognised gets the wallet icon.
const CAT_ICONS = [
  [/tea|coffee|chai|snack|cold ?drink|juice/i, <><path d="M17 8h1a4 4 0 1 1 0 8h-1" /><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" /><path d="M6 2v2M10 2v2M14 2v2" /></>],
  [/food|lunch|dinner|breakfast|meal|hotel|canteen/i, <><path d="M3 2v7c0 1.1.9 2 2 2h2a2 2 0 0 0 2-2V2" /><path d="M7 2v20" /><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" /></>],
  [/petrol|diesel|fuel|cng|gas/i, <><path d="M3 22h12" /><path d="M4 9h10" /><path d="M14 22V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v18" /><path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0V9.83a2 2 0 0 0-.59-1.42L18 5" /></>],
  [/mobile|recharge|phone|sim|data pack/i, <><rect x="5" y="2" width="14" height="20" rx="2" /><path d="M12 18h.01" /></>],
  [/internet|wifi|broadband/i, <><path d="M5 12.55a11 11 0 0 1 14.08 0" /><path d="M1.42 9a16 16 0 0 1 21.16 0" /><path d="M8.53 16.11a6 6 0 0 1 6.95 0" /><path d="M12 20h.01" /></>],
  [/auto|rickshaw|taxi|cab|uber|ola|travel|bus|train|fare/i, <><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9L18 10l-2.7-3.6A2 2 0 0 0 13.7 6H6.3a2 2 0 0 0-1.7.9L2 10.5V16c0 .6.4 1 1 1h2" /><circle cx="7" cy="17" r="2" /><circle cx="17" cy="17" r="2" /><path d="M9 17h6" /></>],
  [/parking|toll/i, <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M9 17V7h4a3 3 0 0 1 0 6H9" /></>],
  [/courier|parcel|delivery|transport|shipping|post/i, <><path d="M21 8 12 3 3 8v8l9 5 9-5Z" /><path d="m3 8 9 5 9-5" /><path d="M12 13v8" /></>],
  [/clean|sweep|housekeeping|wash/i, <><path d="m9.06 11.9 8.07-8.06a2.85 2.85 0 1 1 4.03 4.03l-8.06 8.08" /><path d="M7.07 14.94c-1.66 0-3 1.35-3 3.02 0 1.33-2.5 1.52-2 2.02 1.08 1.1 2.49 2.02 4 2.02 2.2 0 4-1.8 4-4.04a3.01 3.01 0 0 0-3-3.02z" /></>],
  [/station|pen|paper|print|xerox|bill book/i, <><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" /></>],
  [/electric|light bill|power|current/i, <><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" /></>],
  [/water/i, <><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" /></>],
  [/rent|shop|maintenance charge/i, <><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M9 22V12h6v10" /></>],
  [/salary|wage|staff|labour|labor|helper/i, <><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></>],
  [/repair|service|maintenance|tool/i, <><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" /></>],
  [/medical|medicine|doctor|first aid/i, <><path d="M8 2v4M16 2v4" /><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M12 10v6M9 13h6" /></>],
  [/donation|pooja|puja|temple|gift/i, <><path d="M20 12v10H4V12" /><path d="M2 7h20v5H2z" /><path d="M12 22V7" /><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" /></>],
];
const WALLET_PATHS = <><rect x="2" y="6" width="20" height="14" rx="2" /><path d="M16 13h2" /><path d="M2 10h20" /></>;
const CategoryIcon = ({ name, size = 16 }) => {
  const hit = CAT_ICONS.find(([re]) => re.test(String(name || '')));
  return <Svg size={size}>{hit ? hit[1] : WALLET_PATHS}</Svg>;
};

// ── Donut chart (plain SVG, no library) ──
function Donut({ parts, total, center = '#22c55e' }) {
  const r = 46; const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <svg width="112" height="112" viewBox="0 0 120 120" role="img" aria-label={`Total ${inr(total)}`}>
      <circle cx="60" cy="60" r={r} fill="none" stroke="#e5e7eb" strokeWidth="14" />
      {total > 0 && parts.map((p) => {
        const len = (p.value / total) * c;
        const el = (
          <circle key={p.key} cx="60" cy="60" r={r} fill="none" stroke={p.color} strokeWidth="14"
            strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform="rotate(-90 60 60)" />
        );
        offset += len;
        return el;
      })}
      <circle cx="60" cy="60" r="38" fill={center} opacity="0.9" />
      <text x="60" y="56" textAnchor="middle" fontSize="11" fill="#0f172a">Total</text>
      <text x="60" y="72" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0f172a">{inr(total)}</text>
    </svg>
  );
}

// Top 4 + "Others" so the legend stays short
function topParts(list, nameKey, colorFn) {
  const sorted = [...list].sort((a, b) => b.total - a.total);
  const top = sorted.slice(0, sorted.length > 5 ? 4 : 5);
  const rest = sorted.slice(top.length);
  const parts = top.map((g, i) => ({ key: String(g[nameKey]), name: g.name || MODE_LABEL[g[nameKey]] || g[nameKey], value: g.total, color: colorFn(g, i) }));
  if (rest.length) parts.push({ key: '__others', name: `Others (${rest.length})`, value: rest.reduce((a, g) => a + g.total, 0), color: '#78716c' });
  return parts;
}

export default function ExpenseManager() {
  const navigate = useNavigate();
  const fitRef = useRef(null);
  useFitScreen(fitRef);
  const [date, setDate] = useState(isoDay());
  const [dash, setDash] = useState(null);
  const [cats, setCats] = useState([]);
  const [loadErr, setLoadErr] = useState('');
  const [panel, setPanel] = useState(null);       // null | 'add' | 'categories'
  const [editing, setEditing] = useState(null);   // expense being edited
  const [notice, setNotice] = useState(null);     // { text, undoId }
  const [confirmDel, setConfirmDel] = useState(null);

  const loadCats = useCallback(() => expenseAPI.categories(true).then(setCats).catch((e) => setLoadErr(e.message)), []);
  const loadDash = useCallback(() => expenseAPI.dashboard(date).then((d) => { setDash(d); setLoadErr(''); }).catch((e) => setLoadErr(e.message)), [date]);
  useEffect(() => { loadCats(); }, [loadCats]);
  useEffect(() => { loadDash(); }, [loadDash]);

  const activeCats = cats.filter((c) => c.active);
  const quickCats = activeCats.filter((c) => c.quickAdd);
  const isToday = date === isoDay();

  const openAdd = (prefill = null, exp = null) => { setEditing(exp ? { ...exp, prefill: null } : { prefill }); setPanel('add'); setNotice(null); };
  const afterSave = (msg) => { setNotice({ text: msg }); loadDash(); };

  const doDelete = async (exp) => {
    setConfirmDel(null);
    try { await expenseAPI.remove(exp.id); setNotice({ text: `Deleted ${inr(exp.amount)} ${exp.category}.`, undoId: exp.id }); loadDash(); }
    catch (e) { setNotice({ text: e.message, bad: true }); }
  };
  const undo = async (id) => {
    try { await expenseAPI.restore(id); setNotice({ text: 'Restored.' }); loadDash(); } catch (e) { setNotice({ text: e.message, bad: true }); }
  };

  const catParts = dash ? topParts(dash.byCategory, 'categoryId', (g, i) => COLORS[i % COLORS.length]) : [];
  const modeParts = dash ? topParts(dash.byMode.map((m) => ({ ...m, name: MODE_LABEL[m.mode] || m.mode })), 'mode', (g) => MODE_COLORS[g.mode] || '#78716c') : [];
  const monthTotal = dash?.month.total || 0;

  return (
    <div ref={fitRef} className="em-page">
      <div className="em-head">
        <button className="em-back" onClick={() => navigate('/')}>← Main Menu</button>
        <h1 className="em-title">Expenses</h1>
        <span className="em-spacer" />
        <label className="em-date" title="Pick a day to see its expenses">
          <IconCal />
          <input type="date" value={date} max={isoDay()} onChange={(e) => e.target.value && setDate(e.target.value)} />
          {isToday && <span>(Today)</span>}
        </label>
        <button className="em-btn" onClick={() => setPanel(panel === 'categories' ? null : 'categories')}>Categories</button>
        <button className="em-btn em-btn-primary" onClick={() => openAdd()}>+ Add Expense</button>
      </div>

      {loadErr && <div className="em-msg em-msg-bad">{loadErr}</div>}

      <div className="em-main">
        <div className="em-left">
          {/* ── Stat cards ── */}
          <div className="em-cards">
            {[
              { label: isToday ? "Today's Expenses" : fmtDay(date), value: dash?.today.total, sub: `${dash?.today.count ?? 0} entr${dash?.today.count === 1 ? 'y' : 'ies'}`, icon: <IconWallet />, bg: '#ede9fe', fg: '#6d28d9' },
              { label: 'This week', value: dash?.week.total, sub: dash ? `${shortDay(dash.week.from)} – ${shortDay(dash.week.to)}` : '', icon: <IconCal />, bg: '#dcfce7', fg: '#15803d' },
              { label: 'This Month', value: dash?.month.total, sub: dash?.month.label, icon: <IconBars />, bg: '#ffedd5', fg: '#c2410c' },
              { label: 'This Year', value: dash?.year.total, sub: dash?.year.label, icon: <IconWallet />, bg: '#e0e7ff', fg: '#4338ca' },
            ].map((c) => (
              <div key={c.label} className="em-card">
                <div className="em-card-icon" style={{ background: c.bg, color: c.fg }}>{c.icon}</div>
                <div>
                  <div className="em-card-label">{c.label}</div>
                  <div className="em-card-value">{inr(c.value)}</div>
                  <div className="em-card-sub">{c.sub}</div>
                </div>
              </div>
            ))}
          </div>

          {/* ── Quick add ── */}
          <h2 className="em-h2">Quick Add <span style={{ fontWeight: 500, fontSize: 12, color: 'var(--em-muted)' }}>(tap, check the amount, save)</span></h2>
          <div className="em-quick">
            {quickCats.length === 0 && <div className="em-empty">No Quick Add tiles. Turn some on under Categories.</div>}
            {quickCats.map((c) => (
              <button key={c.id} className="em-tile" onClick={() => openAdd({ categoryId: c.id, amount: c.defaultAmount ?? '' })} title={`Add ${c.name}`}>
                <span className="em-ico em-ico-lg"><CategoryIcon name={c.name} size={18} /></span>
                <span className="em-tile-name">{c.name}</span>
                {c.defaultAmount ? <span className="em-tile-amt">{inr(c.defaultAmount)}</span> : null}
              </button>
            ))}
          </div>

          {/* ── Charts (this month) ── */}
          <div className="em-charts">
            <div className="em-box">
              <h2 className="em-h2">Expense by Category <span style={{ fontWeight: 500, fontSize: 12, color: 'var(--em-muted)' }}>({dash?.month.label})</span></h2>
              {monthTotal > 0 ? (
                <div className="em-chart">
                  <Donut parts={catParts} total={monthTotal} center="#4ade80" />
                  <div className="em-legend">
                    {catParts.map((p) => (
                      <div key={p.key} className="em-legend-row"><span className="em-dot" style={{ background: p.color }} /><span className="em-legend-name">{p.name}</span><span>{inr(p.value)}</span></div>
                    ))}
                  </div>
                </div>
              ) : <div className="em-empty">No expenses in {dash?.month.label || 'this month'} yet.</div>}
            </div>
            <div className="em-box">
              <h2 className="em-h2">Payment Mode <span style={{ fontWeight: 500, fontSize: 12, color: 'var(--em-muted)' }}>({dash?.month.label})</span></h2>
              {monthTotal > 0 ? (
                <div className="em-chart">
                  <Donut parts={modeParts} total={monthTotal} center="#facc15" />
                  <div className="em-legend">
                    {modeParts.map((p) => (
                      <div key={p.key} className="em-legend-row"><span className="em-dot" style={{ background: p.color }} /><span className="em-legend-name">{p.name}</span><span>{inr(p.value)}</span></div>
                    ))}
                  </div>
                </div>
              ) : <div className="em-empty">Nothing paid yet this month.</div>}
            </div>
          </div>

          {/* ── Expenses of the selected day ── */}
          <h2 className="em-h2">{isToday ? "Today's Expenses" : `Expenses on ${fmtDay(date)}`}</h2>
          {notice && (
            <div className={`em-msg ${notice.bad ? 'em-msg-bad' : 'em-msg-info'}`}>
              {notice.text} {notice.undoId && <button className="em-link" onClick={() => undo(notice.undoId)}>Undo</button>}
            </div>
          )}
          <div className="em-table-box">
            <div className="em-table-wrap">
              {(
                <table className="em-table">
                  <thead><tr><th>Date</th><th>Description</th><th>Category</th><th className="em-num">Amount</th><th>Payment</th><th className="em-num">Action</th></tr></thead>
                  <tbody>
                    {!dash?.dayExpenses.length ? <tr><td className="em-empty-cell" colSpan={6}>{dash ? <>No expenses on {fmtDay(date)}. Use Quick Add or "+ Add Expense".</> : 'Loading…'}</td></tr> : dash.dayExpenses.map((e) => (
                      <tr key={e.id}>
                        <td>{fmtDay(e.expenseDate)}</td>
                        <td>{e.description || <span style={{ color: 'var(--em-muted)' }}>—</span>}</td>
                        <td>{e.category}</td>
                        <td className="em-num"><b>{inr(e.amount)}</b></td>
                        <td><span className="em-mode">{MODE_LABEL[e.paymentMode] || e.paymentMode}</span></td>
                        <td className="em-num">
                          {confirmDel === e.id ? (
                            <span className="em-row-actions">
                              <button className="em-link" style={{ color: '#dc2626' }} onClick={() => doDelete(e)}>Yes, delete</button>
                              <button className="em-link" onClick={() => setConfirmDel(null)}>No</button>
                            </span>
                          ) : (
                            <span className="em-row-actions">
                              <button className="em-link" onClick={() => openAdd(null, e)}>Edit</button>
                              <button className="em-link" style={{ color: '#dc2626' }} onClick={() => setConfirmDel(e.id)}>Delete</button>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {dash?.dayExpenses.length > 0 && <tfoot><tr><td colSpan={3}>Total {isToday ? 'today' : `on ${fmtDay(date)}`}</td><td className="em-num">{inr(dash.today.total)}</td><td colSpan={2} /></tr></tfoot>}
                </table>
              )}
            </div>
          </div>
        </div>

        {/* ── Right column ── */}
        <div className="em-right">
          {panel === 'add' && (
            <ExpenseForm key={editing?.id || JSON.stringify(editing?.prefill) || 'new'} cats={activeCats} editing={editing}
              defaultDate={date} defaultMode={dash?.lastMode || 'CASH'}
              onClose={() => setPanel(null)}
              onSaved={(msg, keepOpen) => { afterSave(msg); if (!keepOpen) setPanel(null); }} />
          )}
          {panel === 'categories' && <CategoryManager cats={cats} onChanged={() => { loadCats(); loadDash(); }} onClose={() => setPanel(null)} />}
          {!panel && (
            <>
              <div className="em-panel">
                <h2 className="em-h2">{isToday ? "Today's Summary" : `Summary, ${fmtDay(date)}`}</h2>
                {!dash?.dayByCategory.length && <div className="em-empty">Nothing spent{isToday ? ' yet today' : ''}.</div>}
                {dash?.dayByCategory.map((g) => (
                  <div key={g.name} className="em-sum-row"><span className="em-ico"><CategoryIcon name={g.name} size={15} /></span><span>{g.name}{g.count > 1 ? ` ×${g.count}` : ''}</span><span>{inr(g.total)}</span></div>
                ))}
                {dash?.dayByCategory.length > 0 && <div className="em-sum-row em-sum-total"><span style={{ flex: 1 }}>Total</span><b>{inr(dash.today.total)}</b></div>}
              </div>
              <div className="em-panel">
                <h2 className="em-h2">Suggestions</h2>
                {!dash?.insights.length && <div className="em-empty">Add a few expenses and tips will appear here.</div>}
                {dash?.insights.map((i) => <div key={i.kind} className="em-insight">{i.text}</div>)}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// =========================================================================
// ADD / EDIT EXPENSE
// =========================================================================
function ExpenseForm({ cats, editing, defaultDate, defaultMode, onClose, onSaved }) {
  const exp = editing?.id ? editing : null;
  const pre = editing?.prefill || {};
  const [categoryId, setCategoryId] = useState(String(exp?.categoryId ?? pre.categoryId ?? cats[0]?.id ?? ''));
  const [amount, setAmount] = useState(String(exp?.amount ?? pre.amount ?? ''));
  const [mode, setMode] = useState(exp?.paymentMode || defaultMode);
  const [expenseDate, setExpenseDate] = useState(exp ? isoDay(new Date(exp.expenseDate)) : defaultDate);
  const [description, setDescription] = useState(exp?.description || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const amountRef = useRef(null);
  useEffect(() => { amountRef.current?.focus(); amountRef.current?.select(); }, []);

  const catName = cats.find((c) => String(c.id) === categoryId)?.name || '';
  const save = async (another) => {
    if (!categoryId) return setErr('Choose the expense category');
    if (!(Number(amount) > 0)) return setErr('Enter the amount');
    setBusy(true); setErr('');
    const data = { categoryId: Number(categoryId), amount: Number(amount), paymentMode: mode, expenseDate, description };
    try {
      if (exp) await expenseAPI.update(exp.id, data); else await expenseAPI.create(data);
      onSaved(`${exp ? 'Updated' : 'Saved'} ${inr(amount)} ${catName} (${MODE_LABEL[mode]}).`, another);
      if (another) { setAmount(''); setDescription(''); amountRef.current?.focus(); }
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const onKey = (e) => { if (e.key === 'Enter') { e.preventDefault(); save(false); } };

  return (
    <div className="em-panel">
      <div className="em-panel-head">
        <h2 className="em-h2">{exp ? 'Edit Expense' : 'Add Expense'}</h2>
        <button className="em-x" onClick={onClose} title="Close">✕</button>
      </div>
      <label className="em-field"><span className="em-label">Expense Category<span className="em-req">*</span></span>
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select></label>
      <label className="em-field"><span className="em-label">Amount<span className="em-req">*</span></span>
        <div className="em-amount"><span>₹</span>
          <input ref={amountRef} type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} onKeyDown={onKey} placeholder="0" />
        </div></label>
      <div className="em-field"><span className="em-label">Payment Mode<span className="em-req">*</span></span>
        <div className="em-modes">
          {MODES.map((m) => (
            <button key={m.id} type="button" className={`em-modebtn ${mode === m.id ? 'em-modebtn-on' : ''}`} onClick={() => setMode(m.id)}>
              <IconWallet />{m.label}
            </button>
          ))}
        </div>
      </div>
      <label className="em-field"><span className="em-label">Expense Date</span>
        <input type="date" value={expenseDate} max={isoDay()} onChange={(e) => setExpenseDate(e.target.value)} /></label>
      <label className="em-field"><span className="em-label">Description / Remarks</span>
        <input value={description} onChange={(e) => setDescription(e.target.value)} onKeyDown={onKey} placeholder="e.g. Tea for shop & staff" /></label>
      {err && <div className="em-msg em-msg-bad">{err}</div>}
      <button className="em-btn em-btn-primary em-btn-full" disabled={busy} onClick={() => save(false)}>{busy ? 'Saving…' : exp ? 'Save Changes' : 'Save Expense'}</button>
      {!exp && <button className="em-btn em-btn-soft em-btn-full" disabled={busy} onClick={() => save(true)}>Save &amp; Add Another</button>}
      <button className="em-btn em-btn-full" onClick={onClose} disabled={busy}>Cancel</button>
    </div>
  );
}

// =========================================================================
// CATEGORIES
// =========================================================================
function CategoryManager({ cats, onChanged, onClose }) {
  const [name, setName] = useState('');
  const [amt, setAmt] = useState('');
  const [err, setErr] = useState('');
  const act = async (fn) => { setErr(''); try { await fn(); onChanged(); } catch (e) { setErr(e.message); } };

  return (
    <div className="em-panel">
      <div className="em-panel-head">
        <h2 className="em-h2">Categories</h2>
        <button className="em-x" onClick={onClose} title="Close">✕</button>
      </div>
      <span style={{ fontSize: 12, color: 'var(--em-muted)' }}>Usual amount fills in when you tap the Quick Add tile. Hidden categories keep their old expenses.</span>
      {cats.map((c) => (
        <div key={c.id} className={`em-cat-row ${c.active ? '' : 'em-cat-hidden'}`}>
          <span style={{ fontWeight: 600 }}>{c.name}</span>
          <input type="number" min="0" defaultValue={c.defaultAmount ?? ''} placeholder="₹"
            title="Usual amount" onBlur={(e) => {
              const v = e.target.value === '' ? null : Number(e.target.value);
              if (v !== (c.defaultAmount ?? null)) act(() => expenseAPI.updateCategory(c.id, { defaultAmount: e.target.value }));
            }} />
          <span style={{ display: 'flex', gap: 8 }}>
            <label className="em-check"><input type="checkbox" checked={c.quickAdd} disabled={!c.active}
              onChange={(e) => act(() => expenseAPI.updateCategory(c.id, { quickAdd: e.target.checked }))} />Tile</label>
            <button className="em-link" onClick={() => act(() => expenseAPI.updateCategory(c.id, { active: !c.active }))}>{c.active ? 'Hide' : 'Show'}</button>
          </span>
        </div>
      ))}
      <div className="em-cat-row" style={{ borderBottom: 0 }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New category" style={{ border: '1px solid var(--em-line)', borderRadius: 7, padding: '0 8px', background: 'var(--em-bg)', color: 'var(--em-text)' }} />
        <input type="number" value={amt} onChange={(e) => setAmt(e.target.value)} placeholder="₹" style={{ border: '1px solid var(--em-line)', borderRadius: 7, padding: '0 6px', background: 'var(--em-bg)', color: 'var(--em-text)' }} />
        <button className="em-btn em-btn-primary" style={{ height: 30 }} disabled={!name.trim()}
          onClick={() => act(async () => { await expenseAPI.createCategory({ name, defaultAmount: amt }); setName(''); setAmt(''); })}>Add</button>
      </div>
      {err && <div className="em-msg em-msg-bad">{err}</div>}
    </div>
  );
}
