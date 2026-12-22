// src/pages/DoaReplacement.jsx
// DOA Replacement — customer brings back a dead phone and gets the SAME model.
//   New case: scan the customer's phone → bill details fill in → note the defect →
//             either give the new phone now (certificate in hand) or wait for
//             the service centre. Cases: list, replace later, reject, cancel,
//             finance update, print memo.
// The defective phone goes back to the distributor through Purchase Return.
import { useEffect, useRef, useState } from 'react';
import { doaReplacementAPI } from '../api/axios';
import MasterLayout from '../components/MasterLayout';
import { useFitScreen } from '../hooks/useMasterPage';
import { rs, fmtDate, isoDay, useToast, useCompanyName, printElement } from './priceAdjustmentUtils';
import '../styles/masterStyles.css';
import './PriceAdjustment.css';
import './DoaReplacement.css';
import './PrintReport.css';

const DEFECTS = ['Dead / no power', 'Display / touch', 'Not charging', 'Camera', 'Network / SIM', 'Speaker / mic', 'Battery', 'Hangs / restarts', 'Other'];
const CONDITIONS = ['Good, no marks', 'Minor scratches', 'Box / accessories missing', 'Physical damage'];
const STATUS = {
  RECEIVED: { label: 'Waiting', pill: 'pa-pill-warn' },
  REPLACED: { label: 'Replaced', pill: 'pa-pill-good' },
  REJECTED: { label: 'Rejected', pill: 'pa-pill-plain' },
  CANCELLED: { label: 'Cancelled', pill: 'pa-pill-bad' },
};

export default function DoaReplacement() {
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
            <h1 className="pa-title">DOA Replacement</h1>
            <p className="pa-subtitle">Customer's dead phone → same model replacement. The dead phone goes back to the distributor through Purchase Return.</p>
          </div>
          <div className="pa-tabs">
            <button className={`pa-tab ${tab === 'new' ? 'pa-tab-on' : ''}`} onClick={() => setTab('new')}>New case</button>
            <button className={`pa-tab ${tab === 'cases' ? 'pa-tab-on' : ''}`} onClick={() => setTab('cases')}>Cases</button>
          </div>
        </div>
        {tab === 'new'
          ? <NewCase toast={toast} onSaved={(id) => { setOpenId(id); setTab('cases'); }} />
          : <Cases toast={toast} openId={openId} onOpened={() => setOpenId(null)} />}
      </div>
    </MasterLayout>
  );
}

// Scan box for the replacement phone + its check result (used in both tabs)
function ReplacementScan({ caseInfo, value, onChange, result, onResult }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const check = async () => {
    if (!value.trim()) return;
    setBusy(true); setErr(''); onResult(null);
    try {
      onResult(await doaReplacementAPI.lookupNew({ imei: value.trim(), brand: caseInfo.brand, model: caseInfo.model, oldImei: caseInfo.oldImei, colour: caseInfo.colour }));
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <>
      <label className="pa-field pa-big"><span className="pa-label">New phone IMEI (same model: {caseInfo.model})</span>
        <input value={value} autoComplete="off" placeholder="Scan replacement IMEI"
          onChange={(e) => { onChange(e.target.value); onResult(null); setErr(''); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); check(); } }} onBlur={check} />
      </label>
      {busy && <span className="pa-hint">Checking…</span>}
      {err && <div className="pa-msg pa-msg-bad">{err}</div>}
      {result && (
        <div className={`pa-msg ${result.colourDiffers ? 'pa-msg-warn' : 'pa-msg-good'}`}>
          <span className="dr-ok">✓ In stock, same model</span> · {result.colour || 'no colour'} · bill {result.purchaseBill} · {result.supplierName}
          {result.colourDiffers && <div>Colour differs from the customer's phone ({caseInfo.colour}). Check the customer agrees.</div>}
        </div>
      )}
    </>
  );
}

// =========================================================================
// NEW CASE
// =========================================================================
function NewCase({ toast, onSaved }) {
  const [imei, setImei] = useState('');
  const [found, setFound] = useState(null);
  const [findErr, setFindErr] = useState('');
  const [finding, setFinding] = useState(false);
  const [defect, setDefect] = useState('');
  const [details, setDetails] = useState('');
  const [condition, setCondition] = useState(CONDITIONS[0]);
  const [now, setNow] = useState(true);            // give the new phone now?
  const [newImei, setNewImei] = useState('');
  const [newCheck, setNewCheck] = useState(null);
  const [certNo, setCertNo] = useState('');
  const [certDate, setCertDate] = useState(isoDay());
  const [serviceCentre, setServiceCentre] = useState('');
  const [remarks, setRemarks] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState('');
  const scanRef = useRef(null);

  useEffect(() => { scanRef.current?.focus(); }, []);

  const reset = () => {
    setImei(''); setFound(null); setFindErr(''); setDefect(''); setDetails(''); setCondition(CONDITIONS[0]);
    setNow(true); setNewImei(''); setNewCheck(null); setCertNo(''); setCertDate(isoDay()); setServiceCentre('');
    setRemarks(''); setConfirming(false); setSaveErr('');
    setTimeout(() => scanRef.current?.focus(), 0);
  };

  const find = async () => {
    const q = imei.trim();
    if (!q) return;
    setFinding(true); setFindErr(''); setFound(null); setConfirming(false); setNewImei(''); setNewCheck(null);
    try { setFound(await doaReplacementAPI.lookupOld(q)); } catch (e) { setFindErr(e.message); } finally { setFinding(false); }
  };

  const caseInfo = found ? { brand: found.product.brand, model: found.product.model, colour: found.product.colour, oldImei: found.imei } : null;
  const problem = (() => {
    if (!found) return 'Scan the customer\'s phone first.';
    if (found.openCase) return `This phone already has case ${found.openCase.memoNo}.`;
    if (!defect) return 'Choose the defect.';
    if (now) {
      if (!newCheck) return 'Scan the replacement phone (it must pass the check).';
      if (!certNo.trim()) return 'Enter the DOA certificate number, or choose "Wait for service centre".';
    }
    return '';
  })();

  const save = async () => {
    setSaving(true); setSaveErr('');
    try {
      const res = await doaReplacementAPI.create({
        oldImei: found.imei, defect, details, condition, receivedDate: isoDay(),
        certNo, certDate: certNo ? certDate : null, serviceCentre, remarks,
        ...(now ? { newImei: newCheck.imei } : {}),
      });
      toast('success', `${res.memoNo} ${now ? 'replaced' : 'received'}`);
      reset();
      onSaved(res.id);
    } catch (e) { setSaveErr(e.message); setConfirming(false); } finally { setSaving(false); }
  };

  const s = found?.sale;
  return (
    <>
      <div className="pa-filters">
        <div className="dr-scan">
          <label className="pa-field"><span className="pa-label">Customer's phone IMEI</span>
            <input ref={scanRef} value={imei} autoComplete="off" placeholder="Scan the dead phone's IMEI and press Enter"
              onChange={(e) => setImei(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } }} />
          </label>
          <button className="pa-btn pa-btn-primary" style={{ height: 40 }} onClick={find} disabled={finding}>{finding ? 'Finding…' : 'Find bill'}</button>
          {found && <button className="pa-btn" style={{ height: 40 }} onClick={reset}>Clear</button>}
        </div>
      </div>

      <div className="pa-body">
        {/* ── Left: original sale + defect ── */}
        <div className="pa-box" style={{ overflowY: 'auto' }}>
          {!found ? (
            <div className="pa-empty">{findErr || 'Scan the IMEI of the phone the customer brought back. The bill, customer and finance details fill in automatically.'}</div>
          ) : (
            <>
              <div className="pa-box-head">
                <span className="pa-box-title">Bill {s.invoiceNo}</span>
                <span className="pa-muted">{fmtDate(s.invoiceDate)} · sold {s.daysSinceSale} day{s.daysSinceSale === 1 ? '' : 's'} ago</span>
                {s.tooOld && <span className="pa-pill pa-pill-warn">Older than {s.warnDays} days: check the brand still accepts DOA</span>}
              </div>
              {found.openCase && <div className="pa-msg pa-msg-bad" style={{ margin: '10px 16px 0' }}>This phone already has DOA case <b>{found.openCase.memoNo}</b> ({STATUS[found.openCase.status]?.label}). Open it from Cases.</div>}
              <dl className="dr-card">
                <div><dt>Customer</dt><dd>{s.customerName}{s.customerMobile ? ` · ${s.customerMobile}` : ''}</dd></div>
                <div><dt>Phone</dt><dd>{[found.product.brand, found.product.model].filter(Boolean).join(' ')}{found.product.colour ? ` · ${found.product.colour}` : ''}</dd></div>
                <div><dt>IMEI</dt><dd>{found.imei}</dd></div>
                <div><dt>Sold at</dt><dd>{rs(found.product.salePrice)}</dd></div>
                <div><dt>Payment</dt><dd>{s.paymentType || '—'}</dd></div>
                <div><dt>Salesperson</dt><dd>{s.salesPerson || '—'}</dd></div>
                {s.financeName && <div><dt>Finance</dt><dd>{s.financeName}{s.financeDocNo ? ` · DO ${s.financeDocNo}` : ''}</dd></div>}
                <div><dt>Bought from</dt><dd>{found.product.boughtFrom || '—'}{found.product.purchaseBill ? ` · ${found.product.purchaseBill}` : ''}</dd></div>
              </dl>
              {found.history.length > 0 && (
                <div className="pa-note">Earlier DOA: {found.history.map((h) => `${h.memoNo} (${STATUS[h.status]?.label}: ${h.oldImei}${h.newImei ? ` → ${h.newImei}` : ''})`).join(' · ')}</div>
              )}
              <div className="dr-section">
                <div className="dr-section-title">Defect</div>
                <div className="pa-row2">
                  <label className="pa-field"><span className="pa-label">Problem</span>
                    <select value={defect} onChange={(e) => setDefect(e.target.value)}>
                      <option value="">Choose…</option>{DEFECTS.map((d) => <option key={d}>{d}</option>)}
                    </select></label>
                  <label className="pa-field"><span className="pa-label">Condition received</span>
                    <select value={condition} onChange={(e) => setCondition(e.target.value)}>{CONDITIONS.map((c) => <option key={c}>{c}</option>)}</select></label>
                </div>
                <label className="pa-field"><span className="pa-label">Customer's complaint</span>
                  <input value={details} onChange={(e) => setDetails(e.target.value)} placeholder="In the customer's words" /></label>
                {condition === 'Physical damage' && <div className="pa-msg pa-msg-warn">Brands usually refuse DOA for a physically damaged phone.</div>}
              </div>
            </>
          )}
        </div>

        {/* ── Right: replacement + certificate, Save pinned ── */}
        <div className="pa-box pa-side-split">
          <div className="pa-side-scroll">
            <div className="pa-side-title">Replacement</div>
            <div className="pa-seg pa-seg-full">
              <button type="button" className={now ? 'pa-seg-on' : ''} onClick={() => { setNow(true); setConfirming(false); }}>Give new phone now</button>
              <button type="button" className={!now ? 'pa-seg-on' : ''} onClick={() => { setNow(false); setConfirming(false); }}>Wait for service centre</button>
            </div>
            {now && found && !found.openCase && (
              <ReplacementScan caseInfo={caseInfo} value={newImei} onChange={setNewImei} result={newCheck} onResult={setNewCheck} />
            )}
            {!now && <span className="pa-hint">The phone is taken in now. Give the new phone later from Cases, once the certificate arrives.</span>}

            <div className="pa-side-title">DOA certificate {now ? '' : '(if you have it)'}</div>
            <div className="pa-row3">
              <label className="pa-field"><span className="pa-label">Cert. no.</span><input value={certNo} onChange={(e) => setCertNo(e.target.value)} /></label>
              <label className="pa-field"><span className="pa-label">Date</span><input type="date" value={certDate} onChange={(e) => setCertDate(e.target.value)} /></label>
              <label className="pa-field"><span className="pa-label">Service centre</span><input value={serviceCentre} onChange={(e) => setServiceCentre(e.target.value)} /></label>
            </div>
            <label className="pa-field"><span className="pa-label">Remarks</span><input value={remarks} onChange={(e) => setRemarks(e.target.value)} /></label>
          </div>

          <div className="pa-side-foot">
            {found && s.financeName && now && <div className="pa-msg pa-msg-warn">Finance sale: tell {s.financeName} the new IMEI (DO {s.financeDocNo || '—'}). The case will show "finance update pending" until you mark it done.</div>}
            {saveErr && <div className="pa-msg pa-msg-bad">{saveErr}</div>}
            {!confirming ? (
              <button className="pa-btn pa-btn-primary pa-btn-full" disabled={!!problem || saving} title={problem} onClick={() => setConfirming(true)}>
                {now ? 'Replace phone' : 'Receive phone'}
              </button>
            ) : (
              <div className="pa-msg pa-msg-warn">
                {now
                  ? <>Give <b>{newCheck?.imei}</b> to {s.customerName} in place of <b>{found.imei}</b>? Bill {s.invoiceNo} will show the new IMEI; the dead phone is kept for the distributor.</>
                  : <>Take in <b>{found.imei}</b> from {s.customerName} and wait for the service centre?</>}
                <div className="pa-row2" style={{ marginTop: 8 }}>
                  <button className="pa-btn pa-btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Yes, save'}</button>
                  <button className="pa-btn" onClick={() => setConfirming(false)} disabled={saving}>Back</button>
                </div>
              </div>
            )}
            {problem && !confirming && <span className="pa-hint">{problem}</span>}
          </div>
        </div>
      </div>
    </>
  );
}

// =========================================================================
// CASES
// =========================================================================
function Cases({ toast, openId, onOpened }) {
  const company = useCompanyName();
  const [stats, setStats] = useState(null);
  const [f, setF] = useState({ status: '', q: '', fromDate: '', toDate: '', financePending: false, notSentBack: false });
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [selId, setSelId] = useState(null);
  const [detail, setDetail] = useState(null);

  useEffect(() => { if (openId) { setSelId(openId); onOpened(); } }, [openId]); // eslint-disable-line
  useEffect(() => { doaReplacementAPI.stats().then(setStats).catch(() => {}); }, [tick]);
  useEffect(() => {
    let alive = true; setError('');
    const t = setTimeout(() => doaReplacementAPI.list(f).then((r) => alive && setRows(r)).catch((e) => alive && setError(e.message)), 250);
    return () => { alive = false; clearTimeout(t); };
  }, [f, tick]);
  useEffect(() => {
    if (!selId) { setDetail(null); return; }
    doaReplacementAPI.getById(selId).then(setDetail).catch((e) => toast('error', e.message));
  }, [selId, tick]); // eslint-disable-line

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const chip = (label, value, onClick, on, warn) => (
    <button key={label} className={`dr-chip ${on ? 'dr-chip-on' : ''} ${warn && value ? 'dr-chip-warn' : ''}`} onClick={onClick}><span>{label}</span><span>{value ?? '—'}</span></button>
  );

  return (
    <>
      <div className="dr-chips">
        {chip('All cases', stats?.total, () => setF((x) => ({ ...x, status: '', financePending: false, notSentBack: false })), !f.status && !f.financePending && !f.notSentBack)}
        {chip('Waiting for service centre', stats?.waiting, () => setF((x) => ({ ...x, status: 'RECEIVED' })), f.status === 'RECEIVED', true)}
        {chip('Replaced', stats?.replaced, () => setF((x) => ({ ...x, status: 'REPLACED' })), f.status === 'REPLACED')}
        {chip('Rejected', stats?.rejected, () => setF((x) => ({ ...x, status: 'REJECTED' })), f.status === 'REJECTED')}
        {chip('Finance update pending', stats?.financePending, () => setF((x) => ({ ...x, financePending: !x.financePending })), f.financePending, true)}
        {chip('Not yet sent to distributor', stats?.notSentBack, () => setF((x) => ({ ...x, notSentBack: !x.notSentBack })), f.notSentBack, true)}
      </div>
      <div className="pa-filters">
        <label className="pa-field pa-field-wide"><span className="pa-label">Search</span>
          <input value={f.q} onChange={set('q')} placeholder="Memo, customer, mobile, bill, IMEI, model" /></label>
        <label className="pa-field pa-field-narrow"><span className="pa-label">Received from</span><input type="date" value={f.fromDate} onChange={set('fromDate')} /></label>
        <label className="pa-field pa-field-narrow"><span className="pa-label">To</span><input type="date" value={f.toDate} onChange={set('toDate')} /></label>
      </div>

      <div className="pa-body">
        <div className="pa-box">
          <div className="pa-table-wrap">
            {(
              <table className="pa-table">
                <thead><tr><th>Memo</th><th>Received</th><th>Customer</th><th>Bill</th><th>Model</th><th>Old IMEI</th><th>New IMEI</th><th>Status</th><th>Finance</th><th>Dead phone</th></tr></thead>
                <tbody>
                  {(error || !rows.length) ? <tr><td className="pa-empty-cell" colSpan={10}>{error || 'No DOA cases for these filters.'}</td></tr> : rows.map((r) => (
                    <tr key={r.id} onClick={() => setSelId(r.id)} className={`${selId === r.id ? 'pa-row-sel' : ''} ${r.status === 'CANCELLED' ? 'pa-row-cancel' : ''}`}>
                      <td><b>{r.memoNo}</b></td><td>{fmtDate(r.receivedDate)}</td><td>{r.customerName}</td><td>{r.invoiceNo}</td><td>{r.model}</td>
                      <td>{r.oldImei}</td><td>{r.newImei || '—'}</td>
                      <td><span className={`pa-pill ${STATUS[r.status]?.pill}`}>{STATUS[r.status]?.label}</span></td>
                      <td>{!r.financeName ? '' : r.financeUpdated ? <span className="pa-pill pa-pill-good">Updated</span> : r.financeUpdateDue ? <span className="pa-pill pa-pill-warn">Pending</span> : <span className="pa-muted">{r.financeName}</span>}</td>
                      <td>{r.sentToDistributor ? <span className="pa-pill pa-pill-good">Sent {r.sentToDistributor.dnNumber}</span> : r.oldImeiStatus === 'doa' ? <span className="pa-pill pa-pill-warn">With us</span> : <span className="pa-muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
        <div className="pa-box pa-side">
          {!detail ? <div className="pa-empty">Click a case to replace, reject, cancel, mark the finance update, or print the memo.</div>
            : <CaseDetail key={`${detail.id}-${detail.updatedAt}`} c={detail} toast={toast} onChanged={() => setTick((n) => n + 1)} />}
        </div>
      </div>
      {detail && <MemoPrint c={detail} company={company} />}
    </>
  );
}

function CaseDetail({ c, toast, onChanged }) {
  const [mode, setMode] = useState(null); // 'replace' | 'reject' | 'cancel' | 'finance'
  const [newImei, setNewImei] = useState('');
  const [newCheck, setNewCheck] = useState(null);
  const [certNo, setCertNo] = useState(c.certNo || '');
  const [certDate, setCertDate] = useState(c.certDate ? isoDay(c.certDate) : isoDay());
  const [serviceCentre, setServiceCentre] = useState(c.serviceCentre || '');
  const [reason, setReason] = useState('');
  const [finRef, setFinRef] = useState(c.financeRef || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const run = async (fn, msg) => {
    setBusy(true); setErr('');
    try { await fn(); toast('success', msg); setMode(null); onChanged(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const canAct = ['RECEIVED', 'REPLACED'].includes(c.status);
  const caseInfo = { brand: c.brand, model: c.model, colour: null, oldImei: c.oldImei };

  return (
    <>
      <div className="pa-row2" style={{ alignItems: 'center' }}>
        <b style={{ fontSize: 16 }}>{c.memoNo}</b>
        <span style={{ textAlign: 'right' }}><span className={`pa-pill ${STATUS[c.status]?.pill}`}>{STATUS[c.status]?.label}</span></span>
      </div>
      <dl className="pa-detail-grid">
        <dt>Customer</dt><dd>{c.customerName}{c.customerMobile ? ` · ${c.customerMobile}` : ''}</dd>
        <dt>Bill</dt><dd>{c.invoiceNo} · {fmtDate(c.invoiceDate)}</dd>
        <dt>Phone</dt><dd>{[c.brand, c.model].filter(Boolean).join(' ')}</dd>
        <dt>Old IMEI</dt><dd>{c.oldImei}</dd>
        <dt>New IMEI</dt><dd>{c.newImei || '—'}{c.replacedDate ? ` · ${fmtDate(c.replacedDate)}` : ''}</dd>
        <dt>Defect</dt><dd>{c.defect}{c.details ? `: ${c.details}` : ''}</dd>
        {c.condition && <><dt>Condition</dt><dd>{c.condition}</dd></>}
        <dt>Certificate</dt><dd>{c.certNo ? `${c.certNo}${c.certDate ? ` · ${fmtDate(c.certDate)}` : ''}${c.serviceCentre ? ` · ${c.serviceCentre}` : ''}` : '—'}</dd>
        {c.financeName && <><dt>Finance</dt><dd>{c.financeName}{c.financeDocNo ? ` · DO ${c.financeDocNo}` : ''} — {c.financeUpdated ? `updated ${fmtDate(c.financeUpdatedOn)}${c.financeRef ? ` (${c.financeRef})` : ''}` : c.financeUpdateDue ? 'update pending' : 'no update needed yet'}</dd></>}
        <dt>Dead phone</dt><dd>{c.sentToDistributor ? `Sent to distributor, ${c.sentToDistributor.dnNumber}` : c.oldImeiStatus === 'doa' ? 'With us. Send it back via Purchase Return.' : c.oldImeiStatus || '—'}</dd>
        {c.closeReason && <><dt>Closed</dt><dd>{fmtDate(c.closedAt)}: {c.closeReason}</dd></>}
      </dl>
      {err && <div className="pa-msg pa-msg-bad">{err}</div>}

      {!mode && (
        <div className="pa-side-section">
          {c.status === 'RECEIVED' && <button className="pa-btn pa-btn-primary" onClick={() => setMode('replace')}>Give new phone</button>}
          {c.status === 'RECEIVED' && <button className="pa-btn" onClick={() => setMode('reject')}>Rejected by service centre</button>}
          {c.status === 'REPLACED' && c.financeName && <button className="pa-btn" onClick={() => setMode('finance')}>{c.financeUpdated ? 'Edit finance update' : `Mark ${c.financeName} updated`}</button>}
          {canAct && <button className="pa-btn" onClick={() => setMode('cancel')}>Cancel case</button>}
          <button className="pa-btn pa-btn-primary" onClick={() => printElement(document.getElementById('doa-memo-print'), c.memoNo)}>Print memo</button>
        </div>
      )}

      {mode === 'replace' && (
        <div className="pa-side-section">
          <ReplacementScan caseInfo={caseInfo} value={newImei} onChange={setNewImei} result={newCheck} onResult={setNewCheck} />
          <div className="pa-row3">
            <label className="pa-field"><span className="pa-label">Cert. no.</span><input value={certNo} onChange={(e) => setCertNo(e.target.value)} /></label>
            <label className="pa-field"><span className="pa-label">Date</span><input type="date" value={certDate} onChange={(e) => setCertDate(e.target.value)} /></label>
            <label className="pa-field"><span className="pa-label">Service centre</span><input value={serviceCentre} onChange={(e) => setServiceCentre(e.target.value)} /></label>
          </div>
          <div className="pa-row2">
            <button className="pa-btn pa-btn-primary" disabled={busy || !newCheck || !certNo.trim()}
              onClick={() => run(() => doaReplacementAPI.replace(c.id, { newImei: newCheck.imei, certNo, certDate, serviceCentre }), `${c.memoNo} replaced`)}>
              {busy ? 'Saving…' : 'Replace phone'}</button>
            <button className="pa-btn" onClick={() => setMode(null)} disabled={busy}>Back</button>
          </div>
        </div>
      )}

      {(mode === 'reject' || mode === 'cancel') && (
        <div className={`pa-msg ${mode === 'cancel' ? 'pa-msg-bad' : 'pa-msg-warn'}`}>
          {mode === 'reject'
            ? 'The phone goes back to the customer as it is (sold again in stock).'
            : `Undo this case${c.status === 'REPLACED' ? ': the bill goes back to the old IMEI and the new phone back into stock' : ''}. Nothing is deleted.`}
          <label className="pa-field" style={{ marginTop: 6 }}><span className="pa-label">Reason</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={mode === 'reject' ? 'e.g. not DOA, repaired' : 'e.g. wrong phone scanned'} /></label>
          <div className="pa-row2" style={{ marginTop: 6 }}>
            <button className={`pa-btn ${mode === 'cancel' ? 'pa-btn-danger' : 'pa-btn-primary'}`} disabled={busy || !reason.trim()}
              onClick={() => run(() => (mode === 'reject' ? doaReplacementAPI.reject(c.id, reason) : doaReplacementAPI.cancel(c.id, reason)), `${c.memoNo} ${mode === 'reject' ? 'rejected' : 'cancelled'}`)}>
              {busy ? 'Saving…' : mode === 'reject' ? 'Yes, rejected' : 'Yes, cancel'}</button>
            <button className="pa-btn" onClick={() => setMode(null)} disabled={busy}>Back</button>
          </div>
        </div>
      )}

      {mode === 'finance' && (
        <div className="pa-side-section">
          <label className="pa-field"><span className="pa-label">{c.financeName} reference (optional)</span>
            <input value={finRef} onChange={(e) => setFinRef(e.target.value)} placeholder="Ticket / request no." /></label>
          <div className="pa-row2">
            <button className="pa-btn pa-btn-primary" disabled={busy}
              onClick={() => run(() => doaReplacementAPI.updateFinance(c.id, { financeUpdated: true, financeRef: finRef }), 'Finance update saved')}>Mark updated</button>
            {c.financeUpdated && <button className="pa-btn" disabled={busy}
              onClick={() => run(() => doaReplacementAPI.updateFinance(c.id, { financeUpdated: false }), 'Marked not updated')}>Not updated</button>}
            <button className="pa-btn" onClick={() => setMode(null)} disabled={busy}>Back</button>
          </div>
        </div>
      )}

      <div className="pa-side-section">
        <div className="pa-side-title">History</div>
        {c.logs.map((l) => <div key={l.id} className="pa-log">{fmtDate(l.createdAt)} · {l.action.replace('_', ' ').toLowerCase()}: {l.detail}</div>)}
      </div>
    </>
  );
}

// ── Printed DOA replacement memo ──
function MemoPrint({ c, company }) {
  const now = new Date();
  const row = (label, value) => (
    <tr><td className="pr-pt-td pr-pt-bold" style={{ width: '32%' }}>{label}</td><td className="pr-pt-td">{value || '—'}</td></tr>
  );
  return (
    <div id="doa-memo-print" className="pr-print-only">
      <div className="pr-ph-row">
        <div>
          <div className="pr-ph-company">{company}</div>
          <div className="pr-ph-tagline">Smart Service &amp; Trading Solutions</div>
        </div>
        <div className="pr-ph-right">
          <div className="pr-ph-title">DOA REPLACEMENT MEMO</div>
          <div className="pr-ph-meta">{c.memoNo} · {fmtDate(c.receivedDate)}</div>
          <div className="pr-ph-meta">Status: {STATUS[c.status]?.label}{c.closeReason ? ` (${c.closeReason})` : ''}</div>
        </div>
      </div>
      <hr className="pr-ph-rule" />
      <table className="pr-pt">
        <tbody>
          {row('Customer', `${c.customerName}${c.customerMobile ? ` · ${c.customerMobile}` : ''}`)}
          {row('Original bill', `${c.invoiceNo} dated ${fmtDate(c.invoiceDate)}`)}
          {row('Product', [c.brand, c.model].filter(Boolean).join(' '))}
          {row('Defective phone IMEI', c.oldImei)}
          {row('Replacement phone IMEI', c.newImei ? `${c.newImei}${c.replacedDate ? ` (given ${fmtDate(c.replacedDate)})` : ''}` : 'Not yet given')}
          {row('Defect', `${c.defect}${c.details ? `: ${c.details}` : ''}`)}
          {row('Condition when received', c.condition)}
          {row('DOA certificate', c.certNo ? `${c.certNo}${c.certDate ? ` dated ${fmtDate(c.certDate)}` : ''}${c.serviceCentre ? `, ${c.serviceCentre}` : ''}` : '')}
          {c.financeName && row('Finance', `${c.financeName}${c.financeDocNo ? `, DO ${c.financeDocNo}` : ''}: update ${c.financeUpdated ? 'done' : 'pending'}`)}
          {c.remarks && row('Remarks', c.remarks)}
        </tbody>
      </table>
      <p className="pr-ph-meta" style={{ marginTop: 10 }}>
        The defective phone above has been received by us{c.newImei ? ' and replaced with a new phone of the same model' : ''} under the brand's DOA policy.
        This is not a new sale; the original bill remains valid for the replacement phone.
      </p>
      <div className="pr-pf-row" style={{ marginTop: 40 }}>
        <div className="pr-pf-sig">Customer's signature</div>
        <div className="pr-pf-sig">Authorised Signatory</div>
      </div>
      <div className="pr-pf-row"><span>Generated by Smart STS · {fmtDate(now)}, {now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}</span></div>
    </div>
  );
}
