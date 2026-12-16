// src/pages/PaymentReminder.jsx
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { paymentReminderAPI } from '../api/axios';
import '../styles/masterStyles.css';
import './PaymentReminder.css';

// ⚠ Set this to the path your router uses for the Customer Payment page
const CUSTOMER_PAYMENT_PATH = '/customer-payment';

const money = (v) => Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB') : '—');
const todayLocal = () => new Date().toLocaleDateString('en-CA');
const addDaysLocal = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };

const CHANNELS = [
  { value: 'CALL', label: 'Phone call' },
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'VISIT', label: 'Visit' },
  { value: 'OTHER', label: 'Other' },
];
const CUSTOMER_FILTERS = [
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'DUE_SOON', label: 'Due in 7 days' },
  { value: 'FOLLOW_UP', label: 'Follow-up due' },
  { value: 'ALL', label: 'All dues' },
];

// Indian mobile → wa.me number (91XXXXXXXXXX). Returns null if not usable.
function toWhatsAppNumber(mobile) {
  let digits = String(mobile || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return null;
}

function buildMessage(row, companyName) {
  const from = companyName ? ` from ${companyName}` : '';
  const due = row.dueDateSet ? ` (due on ${fmtDate(row.dueDate)})` : '';
  return (
    `Dear ${row.customer.customerName},\n\n` +
    `This is a gentle reminder${from} that ₹${money(row.balance)} is pending against ` +
    `invoice ${row.invoiceNo} dated ${fmtDate(row.invoiceDate)}${due}.\n\n` +
    `Kindly arrange the payment at the earliest. Please ignore this message if already paid.\n\nThank you.`
  );
}

function overdueLabel(days) {
  if (days > 0) return { text: `${days} day${days === 1 ? '' : 's'} overdue`, cls: 'rem-badge-red' };
  if (days === 0) return { text: 'Due today', cls: 'rem-badge-amber' };
  return { text: `Due in ${-days} day${days === -1 ? '' : 's'}`, cls: 'rem-badge-grey' };
}

const emptyLog = () => ({ channel: 'CALL', note: '', nextFollowUpDate: addDaysLocal(3) });

export default function PaymentReminder() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('CUSTOMER');
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);

  // Customer dues
  const [filter, setFilter] = useState('OVERDUE');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [custData, setCustData] = useState({ companyName: '', summary: null, rows: [] });

  // Finance dues
  const [finData, setFinData] = useState({ summary: null, companies: [] });
  const [openCompany, setOpenCompany] = useState(null);

  // Dialogs
  const [logFor, setLogFor] = useState(null);      // { kind, saleId?, financeName?, title }
  const [logForm, setLogForm] = useState(emptyLog());
  const [history, setHistory] = useState(null);    // { title, items }

  const showToast = (type, msg) => { setToast({ type, msg }); setTimeout(() => setToast(null), 3500); };

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await paymentReminderAPI.getCustomerDues({ filter, q: query || undefined });
      setCustData({ companyName: res?.companyName || '', summary: res?.summary || null, rows: res?.rows || [] });
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  }, [filter, query]);

  const loadFinance = useCallback(async () => {
    setLoading(true);
    try {
      const res = await paymentReminderAPI.getFinanceDues();
      setFinData({ summary: res?.summary || null, companies: res?.companies || [] });
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { if (tab === 'CUSTOMER') loadCustomers(); }, [tab, loadCustomers]);
  useEffect(() => { if (tab === 'FINANCE') loadFinance(); }, [tab, loadFinance]);

  // Search runs 300 ms after typing stops
  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const reload = () => (tab === 'CUSTOMER' ? loadCustomers() : loadFinance());

  // ── Actions ──
  const sendWhatsApp = async (row) => {
    const num = toWhatsAppNumber(row.customer.mobileNo);
    if (!num) return showToast('error', `No valid mobile number for ${row.customer.customerName} — update it in the Customer master`);
    const text = encodeURIComponent(buildMessage(row, custData.companyName));
    window.open(`https://wa.me/${num}?text=${text}`, '_blank', 'noopener');
    // Log it, so the team can see who was reminded and when
    try {
      await paymentReminderAPI.addFollowUp({
        kind: 'CUSTOMER', saleId: row.saleId, channel: 'WHATSAPP',
        note: `WhatsApp reminder opened for ₹${money(row.balance)}`,
        nextFollowUpDate: addDaysLocal(3),
      });
      loadCustomers();
    } catch (e) { showToast('error', `WhatsApp opened, but the follow-up wasn't logged: ${e.message}`); }
  };

  const callCustomer = (row) => {
    const digits = String(row.customer.mobileNo || '').replace(/\D/g, '');
    if (digits.length < 10) return showToast('error', `No valid mobile number for ${row.customer.customerName}`);
    window.location.href = `tel:${digits}`;
  };

  const collect = (row) => {
    navigate(CUSTOMER_PAYMENT_PATH, { state: { customer: row.customer } });
  };

  const openLog = (target) => { setLogFor(target); setLogForm(emptyLog()); };

  const saveLog = async () => {
    if (!logForm.note.trim()) return showToast('error', 'Write what the customer / company said');
    if (logForm.nextFollowUpDate && logForm.nextFollowUpDate < todayLocal()) return showToast('error', 'Next follow-up date cannot be in the past');
    setLoading(true);
    try {
      await paymentReminderAPI.addFollowUp({
        kind: logFor.kind,
        saleId: logFor.saleId,
        financeName: logFor.financeName,
        channel: logForm.channel,
        note: logForm.note.trim(),
        nextFollowUpDate: logForm.nextFollowUpDate || undefined,
      });
      showToast('success', 'Follow-up saved');
      setLogFor(null);
      await reload();
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  const openHistory = async (target) => {
    try {
      const items = await paymentReminderAPI.getFollowUps(
        target.kind === 'CUSTOMER' ? { saleId: target.saleId } : { financeName: target.financeName }
      );
      setHistory({ title: target.title, items: Array.isArray(items) ? items : [] });
    } catch (e) { showToast('error', e.message); }
  };

  const s = custData.summary;
  const fs = finData.summary;

  return (
    <>
      {toast && <div className={`ms-toast ms-toast-${toast.type}`}>{toast.msg}</div>}

      <div className="ms-page rem-page">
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
            <h1 className="ms-page-title">Payment Reminder</h1>
            <p className="ms-page-subtitle">Who owes money, since when, and who has been followed up</p>
          </div>
          <button className="ms-btn rem-refresh" onClick={reload} disabled={loading}>
            {loading ? 'Loading…' : '↻ Refresh'}
          </button>
        </div>

        <div className="rem-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'CUSTOMER'} className={`rem-tab ${tab === 'CUSTOMER' ? 'rem-tab-active' : ''}`} onClick={() => setTab('CUSTOMER')}>
            Customer dues {s ? <span className="rem-tab-count">{s.bills}</span> : null}
          </button>
          <button role="tab" aria-selected={tab === 'FINANCE'} className={`rem-tab ${tab === 'FINANCE' ? 'rem-tab-active' : ''}`} onClick={() => setTab('FINANCE')}>
            Finance companies {fs ? <span className="rem-tab-count">{fs.companies}</span> : null}
          </button>
        </div>

        {/* ═════════ TAB 1 — CUSTOMER DUES ═════════ */}
        {tab === 'CUSTOMER' && (
          <>
            {s && (
              <div className="rem-summary">
                <div className="rem-sum-cell"><span>Total due</span><strong>₹{money(s.totalDue)}</strong><em>{s.bills} bill{s.bills === 1 ? '' : 's'}</em></div>
                <div className="rem-sum-cell rem-sum-red"><span>Overdue</span><strong>₹{money(s.overdueAmount)}</strong><em>{s.overdueCount} bill{s.overdueCount === 1 ? '' : 's'}</em></div>
                <div className="rem-sum-cell rem-sum-amber"><span>Due in 7 days</span><strong>₹{money(s.dueSoonAmount)}</strong><em>{s.dueSoonCount} bill{s.dueSoonCount === 1 ? '' : 's'}</em></div>
                <div className="rem-sum-cell"><span>Follow-ups due today</span><strong>{s.followUpsDue}</strong><em>&nbsp;</em></div>
              </div>
            )}

            <div className="ms-table-card rem-card">
              <div className="rem-toolbar">
                <div className="rem-chips">
                  {CUSTOMER_FILTERS.map((f) => (
                    <button key={f.value} className={`rem-chip ${filter === f.value ? 'rem-chip-active' : ''}`} onClick={() => setFilter(f.value)}>
                      {f.label}
                    </button>
                  ))}
                </div>
                <input className="ms-input m-0 rem-search" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search customer, mobile or invoice" />
              </div>

              <div className="ms-table-wrap rem-table-wrap">
                <table className="ms-table rem-table">
                  <thead>
                    <tr>
                      <th className="ms-th">Customer</th>
                      <th className="ms-th">Invoice</th>
                      <th className="ms-th">Due date</th>
                      <th className="ms-th">Status</th>
                      <th className="ms-th rem-r">Balance (₹)</th>
                      <th className="ms-th">Last payment</th>
                      <th className="ms-th">Last follow-up</th>
                      <th className="ms-th rem-actions-col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {custData.rows.length === 0 ? (
                      <tr><td colSpan={8} className="ms-empty">
                        {loading ? 'Loading…' : filter === 'OVERDUE' ? 'No overdue bills. Nothing to chase today.' : 'No bills match this view.'}
                      </td></tr>
                    ) : custData.rows.map((r) => {
                      const ol = overdueLabel(r.daysOverdue);
                      const f = r.lastFollowUp;
                      const followUpDue = f?.nextFollowUpDate && f.nextFollowUpDate.slice(0, 10) <= todayLocal();
                      return (
                        <tr key={r.saleId} className="ms-tr">
                          <td className="ms-td">
                            <div className="rem-strong">{r.customer.customerName}</div>
                            <div className="rem-sub">{r.customer.customerId} · {r.customer.mobileNo || 'no mobile'}</div>
                          </td>
                          <td className="ms-td">
                            <div className="rem-strong">{r.invoiceNo}</div>
                            <div className="rem-sub">{fmtDate(r.invoiceDate)} · ₹{money(r.invoiceTotal)}</div>
                          </td>
                          <td className="ms-td">
                            {fmtDate(r.dueDate)}
                            {!r.dueDateSet && <div className="rem-sub">no due date set</div>}
                          </td>
                          <td className="ms-td"><span className={`rem-badge ${ol.cls}`}>{ol.text}</span></td>
                          <td className="ms-td rem-r rem-strong">{money(r.balance)}</td>
                          <td className="ms-td">{fmtDate(r.lastPaymentDate)}</td>
                          <td className="ms-td rem-followup">
                            {f ? (
                              <>
                                <div className="rem-note" title={f.note || ''}>{f.note || f.channel}</div>
                                <div className={`rem-sub ${followUpDue ? 'rem-due-today' : ''}`}>
                                  {fmtDate(f.date)}{f.nextFollowUpDate ? ` → next ${fmtDate(f.nextFollowUpDate)}` : ''}
                                </div>
                              </>
                            ) : <span className="rem-sub">Never followed up</span>}
                          </td>
                          <td className="ms-td rem-actions-col">
                            <div className="rem-actions">
                              <button className="rem-act rem-act-wa" onClick={() => sendWhatsApp(r)} title="Send WhatsApp reminder">WhatsApp</button>
                              <button className="rem-act" onClick={() => callCustomer(r)} title="Call">Call</button>
                              <button className="rem-act" onClick={() => openLog({ kind: 'CUSTOMER', saleId: r.saleId, title: `${r.customer.customerName} · ${r.invoiceNo}` })}>Log</button>
                              <button className="rem-act" onClick={() => openHistory({ kind: 'CUSTOMER', saleId: r.saleId, title: `${r.customer.customerName} · ${r.invoiceNo}` })}>History</button>
                              <button className="rem-act rem-act-primary" onClick={() => collect(r)}>Collect</button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* ═════════ TAB 2 — FINANCE COMPANIES ═════════ */}
        {tab === 'FINANCE' && (
          <>
            {fs && (
              <div className="rem-summary rem-summary-3">
                <div className="rem-sum-cell"><span>Due from finance companies</span><strong>₹{money(fs.totalDue)}</strong><em>&nbsp;</em></div>
                <div className="rem-sum-cell"><span>Companies</span><strong>{fs.companies}</strong><em>&nbsp;</em></div>
                <div className="rem-sum-cell"><span>Bills pending</span><strong>{fs.bills}</strong><em>&nbsp;</em></div>
              </div>
            )}

            <div className="ms-table-card rem-card">
              <div className="ms-table-wrap rem-table-wrap">
                <table className="ms-table rem-table">
                  <thead>
                    <tr>
                      <th className="ms-th">Finance company</th>
                      <th className="ms-th rem-c">Bills</th>
                      <th className="ms-th rem-r">Amount due (₹)</th>
                      <th className="ms-th">Oldest bill</th>
                      <th className="ms-th">Last payout</th>
                      <th className="ms-th">Last follow-up</th>
                      <th className="ms-th rem-actions-col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {finData.companies.length === 0 ? (
                      <tr><td colSpan={7} className="ms-empty">{loading ? 'Loading…' : 'Nothing pending from any finance company.'}</td></tr>
                    ) : finData.companies.map((g) => {
                      const isOpen = openCompany === g.financeName;
                      const f = g.lastFollowUp;
                      return [
                        <tr key={g.financeName} className="ms-tr rem-company-row" onClick={() => setOpenCompany(isOpen ? null : g.financeName)}>
                          <td className="ms-td rem-strong"><span className="rem-caret">{isOpen ? '▾' : '▸'}</span> {g.financeName}</td>
                          <td className="ms-td rem-c">{g.bills.length}</td>
                          <td className="ms-td rem-r rem-strong">{money(g.totalDue)}</td>
                          <td className="ms-td">
                            <span className={`rem-badge ${g.oldestDays > 30 ? 'rem-badge-red' : g.oldestDays > 15 ? 'rem-badge-amber' : 'rem-badge-grey'}`}>
                              {g.oldestDays} day{g.oldestDays === 1 ? '' : 's'}
                            </span>
                          </td>
                          <td className="ms-td">{fmtDate(g.lastReceiptDate)}</td>
                          <td className="ms-td rem-followup">
                            {f ? (
                              <>
                                <div className="rem-note" title={f.note || ''}>{f.note || f.channel}</div>
                                <div className="rem-sub">{fmtDate(f.date)}{f.nextFollowUpDate ? ` → next ${fmtDate(f.nextFollowUpDate)}` : ''}</div>
                              </>
                            ) : <span className="rem-sub">Never followed up</span>}
                          </td>
                          <td className="ms-td rem-actions-col" onClick={(e) => e.stopPropagation()}>
                            <div className="rem-actions">
                              <button className="rem-act" onClick={() => openLog({ kind: 'FINANCE', financeName: g.financeName, title: g.financeName })}>Log</button>
                              <button className="rem-act" onClick={() => openHistory({ kind: 'FINANCE', financeName: g.financeName, title: g.financeName })}>History</button>
                            </div>
                          </td>
                        </tr>,
                        isOpen && (
                          <tr key={`${g.financeName}-bills`} className="rem-detail-row">
                            <td colSpan={7} className="ms-td">
                              <table className="rem-subtable">
                                <thead>
                                  <tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Doc no.</th><th className="rem-r">Financed</th><th className="rem-r">Received</th><th className="rem-r">Due</th><th className="rem-r">Days</th></tr>
                                </thead>
                                <tbody>
                                  {g.bills.map((b) => (
                                    <tr key={b.saleId}>
                                      <td className="rem-strong">{b.invoiceNo}{b.returnedAmount > 0 && <span className="rem-returned">returned</span>}</td>
                                      <td>{fmtDate(b.invoiceDate)}</td>
                                      <td>{b.customerName}</td>
                                      <td>{b.docNo || '—'}</td>
                                      <td className="rem-r">{money(b.financeAmt)}</td>
                                      <td className="rem-r">{money(b.received)}</td>
                                      <td className="rem-r rem-strong">{money(b.balance)}</td>
                                      <td className="rem-r">{b.daysPending}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </td>
                          </tr>
                        ),
                      ];
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            <p className="rem-hint">Record payouts on the Finance Status page — they show up here on refresh.</p>
          </>
        )}
      </div>

      {/* ── Log follow-up dialog ── */}
      {logFor && (
        <div className="rem-backdrop" onClick={() => !loading && setLogFor(null)}>
          <div className="rem-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h3 className="rem-modal-title">Log follow-up</h3>
            <div className="rem-modal-meta">{logFor.title}</div>
            <div className="rem-modal-grid">
              <label className="rem-field">
                <span>How</span>
                <select className="ms-select" value={logForm.channel} onChange={(e) => setLogForm((x) => ({ ...x, channel: e.target.value }))}>
                  {CHANNELS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </label>
              <label className="rem-field">
                <span>Next follow-up</span>
                <input className="ms-input" type="date" min={todayLocal()} value={logForm.nextFollowUpDate}
                  onChange={(e) => setLogForm((x) => ({ ...x, nextFollowUpDate: e.target.value }))} />
              </label>
              <label className="rem-field rem-field-wide">
                <span>What did they say? *</span>
                <textarea className="ms-input" rows={3} maxLength={300} value={logForm.note} placeholder="e.g. Will pay ₹1,000 on Friday"
                  onChange={(e) => setLogForm((x) => ({ ...x, note: e.target.value }))} />
              </label>
            </div>
            <div className="rem-modal-actions">
              <button className="ms-btn" onClick={() => setLogFor(null)} disabled={loading}>Cancel</button>
              <button className="ms-btn ms-btn-save" onClick={saveLog} disabled={loading}>{loading ? 'Saving…' : 'Save follow-up'}</button>
            </div>
          </div>
        </div>
      )}

      {/* ── History dialog ── */}
      {history && (
        <div className="rem-backdrop" onClick={() => setHistory(null)}>
          <div className="rem-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h3 className="rem-modal-title">Follow-up history</h3>
            <div className="rem-modal-meta">{history.title}</div>
            {history.items.length === 0 ? (
              <p className="rem-sub">No follow-ups logged yet.</p>
            ) : (
              <ul className="rem-history">
                {history.items.map((h) => (
                  <li key={h.id}>
                    <div className="rem-history-head">
                      <strong>{fmtDate(h.followUpDate)}</strong>
                      <span className="rem-badge rem-badge-grey">{CHANNELS.find((c) => c.value === h.channel)?.label || h.channel}</span>
                      {h.nextFollowUpDate && <span className="rem-sub">next {fmtDate(h.nextFollowUpDate)}</span>}
                    </div>
                    {h.note && <div className="rem-history-note">{h.note}</div>}
                  </li>
                ))}
              </ul>
            )}
            <div className="rem-modal-actions">
              <button className="ms-btn" onClick={() => setHistory(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}