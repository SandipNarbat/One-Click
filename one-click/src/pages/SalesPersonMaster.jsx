// src/pages/SalesPersonMaster.jsx
import { useState, useRef, useEffect, useCallback } from 'react';
import { salesPersonAPI } from '../api/axios';
import { readDraft, saveDraft, clearDraft } from '../hooks/useDraft';
import useEnterNavigation from '../hooks/useEnterNavigation';
import { useFitScreen, useListSearch, useUnsavedGuard, matchQuery } from '../hooks/useMasterPage';
import MasterLayout from '../components/MasterLayout';
import '../styles/masterStyles.css';
import '../styles/masterList.css';
import './PrintReport.css';

const EMPTY_FORM = {
  name: '', mobile: '', contactNo: '', email: '', address: '', visible: true
};

const DRAFT_KEY = 'salesperson-master';

// Search: name, employee ID, email, address; type "inactive" to list hidden ones.
// Numbers also match mobile / contact no.
const matchPerson = (p, q) => matchQuery(q,
  [p.name, p.employeeId, p.email, p.address, p.visible ? '' : 'inactive'],
  [p.mobile, p.contactNo]);

export default function SalesPersonMaster() {
  const pageRef = useRef(null);
  useEnterNavigation(pageRef);
  const fitRef = useRef(null);   // the page box that must fit the screen
  useFitScreen(fitRef);
  const [form,     setForm]     = useState(() => { const d = readDraft(DRAFT_KEY); return d ? { ...EMPTY_FORM, ...d } : EMPTY_FORM; });
  const unsaved = useUnsavedGuard(form, EMPTY_FORM);   // warns before a row click wipes typing
  const [hasDraft]              = useState(() => !!readDraft(DRAFT_KEY));
  const [persons,  setPersons]  = useState([]);
  const [selected, setSelected] = useState(null);
  const [nextId,   setNextId]   = useState('EMP-1001');
  const [loading,  setLoading]  = useState(false);
  const [toast,    setToast]    = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false); // in-page confirm, no browser popup

  const today = new Date().toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric'
  }).replace(/ /g, '/');

  const load = useCallback(async () => {
    try { const res = await salesPersonAPI.getAll(); setPersons(res.data); }
    catch (e) { showToast('error', e.message); }
  }, []);

  const loadNextId = useCallback(async () => {
    try { const r = await salesPersonAPI.getNextId(); setNextId(r.data); } catch {}
  }, []);

  useEffect(() => { load(); loadNextId(); }, [load, loadNextId]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (hasDraft) showToast('info', 'Draft restored — you have unsaved changes'); }, []);
  useEffect(() => {
    if (!selected) {
      const hasData = Object.keys(EMPTY_FORM).some(k => form[k] !== EMPTY_FORM[k]);
      hasData ? saveDraft(DRAFT_KEY, form) : clearDraft(DRAFT_KEY);
    }
  }, [form, selected]); // eslint-disable-line

  const showToast = (type, msg) => { setToast({ type, msg }); setTimeout(() => setToast(null), 3000); };

  const handleChange = (e) => {
    const val = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm(f => ({ ...f, [e.target.name]: val }));
  };

  const handleSelect = (p) => {
    clearDraft(DRAFT_KEY);
    setConfirmDelete(false);
    setSelected(p);
    const next = { name: p.name || '', mobile: p.mobile || '', contactNo: p.contactNo || '', email: p.email || '', address: p.address || '', visible: p.visible ?? true };
    setForm(next);
    unsaved.setBaseline(next);
  };

  const handleClear = () => { clearDraft(DRAFT_KEY); setForm(EMPTY_FORM); setSelected(null); setConfirmDelete(false); unsaved.reset(EMPTY_FORM); };

  const handleAdd = async () => {
    if (!form.name.trim()) return showToast('error', 'Name is required');
    setLoading(true);
    try {
      await salesPersonAPI.create(form);
      showToast('success', 'Sales person added');
      handleClear(); load(); loadNextId();
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  const handleSave = async () => {
    if (!selected) return showToast('error', 'Select a record to update');
    setLoading(true);
    try {
      await salesPersonAPI.update(selected.id, form);
      showToast('success', 'Updated successfully');
      handleClear(); load();
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  // Step 1: ask inside the page (browser confirm() can't be used offline)
  const handleDelete = () => {
    if (!selected) return showToast('error', 'Select a record to delete');
    setConfirmDelete(true);
  };

  // Step 2: user pressed "Yes, delete"
  const doDelete = async () => {
    setConfirmDelete(false);
    setLoading(true);
    try {
      await salesPersonAPI.delete(selected.id);
      showToast('success', 'Deleted successfully');
      handleClear(); load(); loadNextId();
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  // Opening a record from the list: ask first if the form has unsaved typing
  const openRecord = (rec) => {
    if (rec.id === selected?.id) return;          // already open
    unsaved.guard(rec, handleSelect);
  };

  const { search, setSearch, q, filtered, activeIdx, listRef, handleSearchKey }
    = useListSearch(persons, matchPerson, openRecord);

  return (
    <MasterLayout>
      {toast && (
        <div className={`ms-toast ms-toast-${toast.type}`}>
          {toast.msg}
        </div>
      )}
      <div ref={fitRef} className="ms-page ml-page">
        <div className="ms-page-header">
          <div>
            <h1 className="ms-page-title">Sales Persons Master</h1>
            <p className="ms-page-subtitle">Manage sales personnel details and access credentials.</p>
          </div>
          <div className="ms-entry-date-box">
            <span className="ms-entry-label">ENTRY DATE</span>
            <span className="ms-entry-value">{today}</span>
          </div>
        </div>

        <div className="ml-body">
          {/* ── Left: form + buttons (Enter navigation stays inside this block) ── */}
          <div ref={pageRef} className="ml-form-col">
            <div className="ms-form-card ml-form-card">
              <div className="ml-form-head">
                {selected
                  ? <span className="ml-mode ml-mode-edit">Editing {selected.employeeId} · {selected.name}</span>
                  : <span className="ml-mode">New sales person</span>}
              </div>

              {/* Row 1: Employee ID + Visible + Name */}
              <div className="ms-row">
                <div className="ms-field ml-id-field">
                  <label className="ms-label">EMPLOYEE ID</label>
                  <input className="ms-input ms-input-disabled"
                    value={selected ? selected.employeeId : nextId} readOnly />
                </div>
                <div className="ms-field ml-small-field">
                  <label className="ms-label">VISIBLE</label>
                  <select className="ms-select" name="visible"
                    value={form.visible ? 'Yes' : 'No'}
                    onChange={e => setForm(f => ({ ...f, visible: e.target.value === 'Yes' }))}>
                    <option value="Yes">Yes</option>
                    <option value="No">No</option>
                  </select>
                </div>
                <div className="ms-field flex-2">
                  <label className="ms-label">EMPLOYEE NAME</label>
                  <input className="ms-input" name="name" value={form.name} onChange={handleChange}
                    placeholder="Search or enter name..." list="emp-names" />
                  <datalist id="emp-names">
                    {persons.map(p => <option key={p.id} value={p.name} />)}
                  </datalist>
                </div>
              </div>

              {/* Row 2: Mobile + Contact + Email */}
              <div className="ms-row">
                <div className="ms-field">
                  <label className="ms-label">MOBILE NO.</label>
                  <input className="ms-input" name="mobile" value={form.mobile}
                    onChange={handleChange} placeholder="98765 43210" />
                </div>
                <div className="ms-field">
                  <label className="ms-label">CONTACT NO.</label>
                  <input className="ms-input" name="contactNo" value={form.contactNo}
                    onChange={handleChange} placeholder="022-1234567" />
                </div>
                <div className="ms-field">
                  <label className="ms-label">EMAIL</label>
                  <input className="ms-input" name="email" type="email" value={form.email}
                    onChange={handleChange} placeholder="employee@smartsts.com" />
                </div>
              </div>

              {/* Row 3: Address */}
              <div className="ms-row ml-last-row">
                <div className="ms-field">
                  <label className="ms-label">ADDRESS</label>
                  <textarea className="ms-textarea" name="address" value={form.address}
                    onChange={handleChange} placeholder="Enter full address..." />
                </div>
              </div>
            </div>

            {/* Unsaved typing: ask before opening another record */}
            {unsaved.pending && (
              <div className="ml-confirm ml-confirm-warn" role="alertdialog" aria-live="assertive">
                <span>
                  {selected
                    ? <>You changed <b>{selected.name}</b> and didn't save.</>
                    : <>You have unsaved details for a new sales person.</>}
                  {' '}Discard them and open <b>{unsaved.pending.record.name}</b>?
                </span>
                <div className="ml-confirm-btns">
                  <button className="ms-btn ms-btn-delete" onClick={unsaved.confirmDiscard}>Discard &amp; open</button>
                  <button className="ms-btn ms-btn-clear" onClick={unsaved.cancelDiscard}>Keep editing</button>
                </div>
              </div>
            )}

            {/* Delete confirmation, shown inside the page */}
            {confirmDelete && selected && (
              <div className="ml-confirm" role="alertdialog" aria-live="assertive">
                <span>Delete <b>{selected.name}</b> ({selected.employeeId})? This can't be undone.</span>
                <div className="ml-confirm-btns">
                  <button className="ms-btn ms-btn-delete" onClick={doDelete} disabled={loading}>Yes, delete</button>
                  <button className="ms-btn ms-btn-clear" onClick={() => setConfirmDelete(false)}>Cancel</button>
                </div>
              </div>
            )}

            {/* Action Bar */}
            <div className="ms-action-bar">
              <div className="ms-action-left">
                <button className="ms-btn ms-btn-add" onClick={handleAdd} disabled={loading}><span>+</span> ADD</button>
                <button className="ms-btn ms-btn-edit" onClick={handleSave} disabled={loading}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                  EDIT
                </button>
                <button className="ms-btn ms-btn-delete" onClick={handleDelete} disabled={loading}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                  DELETE
                </button>
                <button className="ms-btn ms-btn-clear" onClick={handleClear}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
                  CLEAR
                </button>
              </div>
              <div className="ms-action-right">
                <button className="ms-btn ms-btn-save" onClick={handleSave} disabled={loading}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
                  SAVE
                </button>
                <button className="ms-btn ms-btn-print" onClick={() => window.print()}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                  PRINT
                </button>
                <button className="ms-btn ms-btn-back" onClick={handleClear}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
                  BACK
                </button>
              </div>
            </div>
          </div>

          {/* ── Right: sales person list with search ── */}
          <section className="ml-list" aria-label="Sales person list">
            <div className="ml-list-head">
              <div className="ml-search-box">
                <svg className="ml-search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                <input
                  className="ms-input ml-search"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  onKeyDown={handleSearchKey}
                  placeholder="Search name, mobile, ID, email, or “inactive”…"
                  aria-label="Search sales persons"
                />
                {search && (
                  <button className="ml-search-clear" onClick={() => setSearch('')} aria-label="Clear search">×</button>
                )}
              </div>
              <span className="ml-count">
                {q ? `${filtered.length} of ${persons.length}` : `${persons.length} sales persons`}
              </span>
            </div>

            <div className="ml-table-wrap" ref={listRef}>
              <table className="ml-table">
                  <thead>
                    <tr>
                      <th>Employee ID</th>
                      <th>Name</th>
                      <th>Mobile</th>
                      <th>Email</th>
                      <th>Visible</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.length === 0 ? (
                      <tr><td className="ml-empty-cell ml-empty" colSpan={5}>
                        {persons.length === 0 ? <>No sales persons yet. Fill in the form and press ADD to create the first one.</> : <>No sales person matches “{search}”. Check the spelling, or search by mobile number.</>}
                      </td></tr>
                    ) : filtered.map((p, i) => {
                      const isSel = selected?.id === p.id;
                      const isActive = q && i === activeIdx;
                      return (
                        <tr
                          key={p.id}
                          data-active={isActive ? 'true' : 'false'}
                          aria-selected={isSel}
                          className={`${isSel ? 'ml-selected' : ''} ${isActive ? 'ml-active' : ''}`}
                          onClick={() => openRecord(p)}
                          title="Click to edit this sales person"
                        >
                          <td className="ml-id">{p.employeeId}</td>
                          <td className="ml-name">{p.name}</td>
                          <td>{p.mobile || p.contactNo || <span className="ml-muted">—</span>}</td>
                          <td>{p.email || <span className="ml-muted">—</span>}</td>
                          <td>
                            <span className={`ml-pill ${p.visible ? 'ml-pill-yes' : 'ml-pill-no'}`}>
                              {p.visible ? 'Yes' : 'No'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
            </div>
          </section>
        </div>
      </div>

      {/* ── Print Report ── */}
      <div className="pr-print-only">
        <div className="pr-ph-row">
          <div>
            <div className="pr-ph-company">SMART STS</div>
            <div className="pr-ph-tagline">Smart Service &amp; Trading Solutions</div>
          </div>
          <div className="pr-ph-right">
            <div className="pr-ph-title">SALES PERSON REPORT</div>
            <div className="pr-ph-meta">{filtered.length} records · Printed: {today}</div>
            {search && <div className="pr-ph-meta">Filter: <span className="pr-ph-filter">{search}</span></div>}
          </div>
        </div>
        <hr className="pr-ph-rule" />
        <div className="pr-ps-strip">
          <div className="pr-ps-cell">
            <span className="pr-ps-label">Total Persons</span>
            <span className="pr-ps-value">{filtered.length}</span>
          </div>
          <div className="pr-ps-cell">
            <span className="pr-ps-label">Active</span>
            <span className="pr-ps-value pr-ps-green">{filtered.filter(p => p.visible).length}</span>
          </div>
          <div className="pr-ps-cell pr-ps-accent">
            <span className="pr-ps-label">Inactive</span>
            <span className="pr-ps-value pr-ps-red">{filtered.filter(p => !p.visible).length}</span>
          </div>
        </div>
        <table className="pr-pt">
          <thead>
            <tr>
              <th className="pr-pt-th pr-pt-sr">Sr.</th>
              <th className="pr-pt-th">Employee ID</th>
              <th className="pr-pt-th">Name</th>
              <th className="pr-pt-th">Mobile</th>
              <th className="pr-pt-th">Contact No.</th>
              <th className="pr-pt-th">Email</th>
              <th className="pr-pt-th pr-pt-c">Active</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((p, i) => (
              <tr key={p.id} className={i % 2 === 1 ? 'pr-pt-alt' : ''}>
                <td className="pr-pt-td pr-pt-sr">{i + 1}</td>
                <td className="pr-pt-td pr-pt-bold pr-pt-blue">{p.employeeId}</td>
                <td className="pr-pt-td pr-pt-bold">{p.name}</td>
                <td className="pr-pt-td">{p.mobile || '—'}</td>
                <td className="pr-pt-td">{p.contactNo || '—'}</td>
                <td className="pr-pt-td">{p.email || '—'}</td>
                <td className="pr-pt-td pr-pt-c">
                  <span className={p.visible ? 'pr-pt-badge-green' : 'pr-pt-badge-red'}>{p.visible ? 'Yes' : 'No'}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="pr-pf-row">
          <span>Generated by Smart STS · {today}, {new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}</span>
          <div className="pr-pf-sig">Authorised Signatory</div>
        </div>
      </div>
    </MasterLayout>
  );
}