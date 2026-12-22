// src/pages/SupplierMaster.jsx
import { useState, useRef, useEffect, useCallback } from 'react';
import { supplierAPI } from '../api/axios';
import { readDraft, saveDraft, clearDraft } from '../hooks/useDraft';
import MasterLayout from '../components/MasterLayout';
import useEnterNavigation from '../hooks/useEnterNavigation';
import { useFitScreen, useListSearch, useUnsavedGuard, matchQuery } from '../hooks/useMasterPage';
import '../styles/masterStyles.css';
import '../styles/masterList.css';
import './PrintReport.css';

const INDIAN_STATES = [
  'Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chhattisgarh',
  'Goa','Gujarat','Haryana','Himachal Pradesh','Jharkhand','Karnataka',
  'Kerala','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram',
  'Nagaland','Odisha','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana',
  'Tripura','Uttar Pradesh','Uttarakhand','West Bengal',
  'Delhi','Jammu & Kashmir','Ladakh','Puducherry'
];

const EMPTY_FORM = {
  supplierName: '', contactPerson: '', email: '',
  mobile: '', landline: '', address: '',
  state: '', gstTin: '', aadharNo: '', panNo: ''
};

const DRAFT_KEY = 'supplier-master';

// Search: name, ID, contact person, email, address, state, GST, PAN; numbers also match phones / Aadhar
const matchSupplier = (s, q) => matchQuery(q,
  [s.supplierName, s.supplierId, s.contactPerson, s.email, s.address, s.state, s.gstTin, s.panNo],
  [s.mobile, s.landline, s.aadharNo]);

export default function SupplierMaster() {
  const pageRef = useRef(null);
  useEnterNavigation(pageRef);
  const [form,       setForm]       = useState(() => { const d = readDraft(DRAFT_KEY); return d ? { ...EMPTY_FORM, ...d } : EMPTY_FORM; });
  const unsaved = useUnsavedGuard(form, EMPTY_FORM);   // warns before a row click wipes typing
  const [hasDraft]                 = useState(() => !!readDraft(DRAFT_KEY));
  const [suppliers,  setSuppliers]  = useState([]);
  const [selected,   setSelected]   = useState(null);
  const [nextId,     setNextId]     = useState('SUP-0001');
  const [loading,    setLoading]    = useState(false);
  const [toast,      setToast]      = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false); // in-page confirm, no browser popup
  const fitRef = useRef(null);   // the page box that must fit the screen
  useFitScreen(fitRef);

  const today = new Date().toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric'
  }).replace(/ /g, '/');

  const loadSuppliers = useCallback(async () => {
    try { const res = await supplierAPI.getAll(); setSuppliers(res.data); }
    catch (e) { showToast('error', e.message); }
  }, []);

  const loadNextId = useCallback(async () => {
    try { const res = await supplierAPI.getNextId(); setNextId(res.data); } catch {}
  }, []);

  useEffect(() => { loadSuppliers(); loadNextId(); }, [loadSuppliers, loadNextId]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (hasDraft) showToast('info', 'Draft restored — you have unsaved changes'); }, []);
  useEffect(() => {
    if (!selected) {
      const hasData = Object.keys(EMPTY_FORM).some(k => form[k] !== EMPTY_FORM[k]);
      hasData ? saveDraft(DRAFT_KEY, form) : clearDraft(DRAFT_KEY);
    }
  }, [form, selected]); // eslint-disable-line

  const showToast = (type, msg) => { setToast({ type, msg }); setTimeout(() => setToast(null), 3000); };
  const handleChange = (e) => setForm(f => ({ ...f, [e.target.name]: e.target.value }));

  const handleSelect = (s) => {
    clearDraft(DRAFT_KEY);
    setConfirmDelete(false);
    setSelected(s);
    const next = {
      supplierName:  s.supplierName  || '', contactPerson: s.contactPerson || '',
      email:         s.email         || '', mobile:        s.mobile        || '',
      landline:      s.landline      || '', address:       s.address       || '',
      state:         s.state         || '', gstTin:        s.gstTin        || '',
      aadharNo:      s.aadharNo      || '', panNo:         s.panNo         || '',
    };
    setForm(next);
    unsaved.setBaseline(next);
  };

  const handleClear = () => { clearDraft(DRAFT_KEY); setForm(EMPTY_FORM); setSelected(null); setConfirmDelete(false); unsaved.reset(EMPTY_FORM); };

  const handleAdd = async () => {
    if (!form.supplierName.trim()) return showToast('error', 'Supplier name is required');
    setLoading(true);
    try {
      await supplierAPI.create(form);
      showToast('success', 'Supplier added successfully');
      handleClear(); loadSuppliers(); loadNextId();
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  const handleSave = async () => {
    if (!selected) return showToast('error', 'Select a supplier to update');
    setLoading(true);
    try {
      await supplierAPI.update(selected.id, form);
      showToast('success', 'Supplier updated');
      handleClear(); loadSuppliers();
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  // Step 1: ask inside the page (browser confirm() can't be used offline)
  const handleDelete = () => {
    if (!selected) return showToast('error', 'Select a supplier to delete');
    setConfirmDelete(true);
  };

  // Step 2: user pressed "Yes, delete"
  const doDelete = async () => {
    setConfirmDelete(false);
    setLoading(true);
    try {
      await supplierAPI.delete(selected.id);
      showToast('success', 'Supplier deleted');
      handleClear(); loadSuppliers(); loadNextId();
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  // Opening a record from the list: ask first if the form has unsaved typing
  const openRecord = (rec) => {
    if (rec.id === selected?.id) return;          // already open
    unsaved.guard(rec, handleSelect);
  };

  const { search, setSearch, q, filtered, activeIdx, listRef, handleSearchKey }
    = useListSearch(suppliers, matchSupplier, openRecord);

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
            <h1 className="ms-page-title">Supplier Master</h1>
            <p className="ms-page-subtitle">Manage supplier master information</p>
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
                  ? <span className="ml-mode ml-mode-edit">Editing {selected.supplierId} · {selected.supplierName}</span>
                  : <span className="ml-mode">New supplier</span>}
              </div>

              {/* ID + Name */}
              <div className="ms-row">
                <div className="ms-field ml-id-field">
                  <label className="ms-label">SUPPLIER ID</label>
                  <input className="ms-input ms-input-disabled"
                    value={selected ? selected.supplierId : nextId} readOnly />
                </div>
                <div className="ms-field flex-2">
                  <label className="ms-label">SUPPLIER NAME</label>
                  <input className="ms-input" name="supplierName" value={form.supplierName}
                    onChange={handleChange} placeholder="Select or type supplier name..." list="supplier-list" />
                  <datalist id="supplier-list">
                    {suppliers.map(s => <option key={s.id} value={s.supplierName} />)}
                  </datalist>
                </div>
              </div>

              {/* Contact */}
              <div className="ms-row">
                <div className="ms-field">
                  <label className="ms-label">CONTACT PERSON NAME</label>
                  <input className="ms-input" name="contactPerson" value={form.contactPerson}
                    onChange={handleChange} placeholder="John Doe" />
                </div>
                <div className="ms-field">
                  <label className="ms-label">EMAIL ADDRESS</label>
                  <input className="ms-input" name="email" type="email" value={form.email}
                    onChange={handleChange} placeholder="contact@supplier.com" />
                </div>
              </div>

              {/* Phone */}
              <div className="ms-row">
                <div className="ms-field">
                  <label className="ms-label">MOBILE NO.</label>
                  <div className="d-flex">
                    <span className="ms-input-prefix-span">+91</span>
                    <input className="ms-input flex-1 radius-right-only"
                      name="mobile" value={form.mobile} onChange={handleChange} placeholder="98765 43210" />
                  </div>
                </div>
                <div className="ms-field">
                  <label className="ms-label">CONTACT NO. (LANDLINE)</label>
                  <input className="ms-input" name="landline" value={form.landline}
                    onChange={handleChange} placeholder="022-22003344" />
                </div>
              </div>


              {/* Address + State side by side */}
              <div className="ms-row">
                <div className="ms-field flex-2">
                  <label className="ms-label">FULL ADDRESS</label>
                  <textarea className="ms-textarea" name="address" value={form.address}
                    onChange={handleChange} placeholder="Office or warehouse address..." />
                </div>
                <div className="ms-field">
                  <label className="ms-label">STATE</label>
                  <select className="ms-select" name="state" value={form.state} onChange={handleChange}>
                    <option value="">Select State</option>
                    {INDIAN_STATES.map(st => <option key={st} value={st}>{st}</option>)}
                  </select>
                </div>
              </div>

              {/* Legal */}
              <div className="ms-section-divider">LEGAL &amp; TAX COMPLIANCE</div>
              <div className="ms-row ml-last-row">
                <div className="ms-field">
                  <label className="ms-label">GST TIN</label>
                  <input className="ms-input" name="gstTin" value={form.gstTin}
                    onChange={handleChange} placeholder="27AAAAA0000A1Z5" maxLength={15} />
                </div>
                <div className="ms-field">
                  <label className="ms-label">AADHAR NO.</label>
                  <input className="ms-input" name="aadharNo" value={form.aadharNo}
                    onChange={handleChange} placeholder="0000-0000-0000" maxLength={14} />
                </div>
                <div className="ms-field">
                  <label className="ms-label">PAN NO.</label>
                  <input className="ms-input" name="panNo" value={form.panNo}
                    onChange={handleChange} placeholder="ABCDE1234F" maxLength={10} />
                </div>
              </div>
            </div>

            {/* Unsaved typing: ask before opening another record */}
            {unsaved.pending && (
              <div className="ml-confirm ml-confirm-warn" role="alertdialog" aria-live="assertive">
                <span>
                  {selected
                    ? <>You changed <b>{selected.supplierName}</b> and didn't save.</>
                    : <>You have unsaved details for a new supplier.</>}
                  {' '}Discard them and open <b>{unsaved.pending.record.supplierName}</b>?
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
                <span>Delete <b>{selected.supplierName}</b> ({selected.supplierId})? This can't be undone.</span>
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

          {/* ── Right: supplier list with search ── */}
          <section className="ml-list" aria-label="Supplier list">
            <div className="ml-list-head">
              <div className="ml-search-box">
                <svg className="ml-search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                <input
                  className="ms-input ml-search"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  onKeyDown={handleSearchKey}
                  placeholder="Search name, mobile, contact person, GST, state…"
                  aria-label="Search suppliers"
                />
                {search && (
                  <button className="ml-search-clear" onClick={() => setSearch('')} aria-label="Clear search">×</button>
                )}
              </div>
              <span className="ml-count">
                {q ? `${filtered.length} of ${suppliers.length}` : `${suppliers.length} suppliers`}
              </span>
            </div>

            <div className="ml-table-wrap" ref={listRef}>
              <table className="ml-table">
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Name</th>
                      <th>Contact person</th>
                      <th>Mobile</th>
                      <th>State</th>
                      <th>GST TIN</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.length === 0 ? (
                      <tr><td className="ml-empty-cell ml-empty" colSpan={6}>
                        {suppliers.length === 0 ? <>No suppliers yet. Fill in the form and press ADD to create the first one.</> : <>No supplier matches “{search}”. Check the spelling, or search by mobile number.</>}
                      </td></tr>
                    ) : filtered.map((sup, i) => {
                      const isSel = selected?.id === sup.id;
                      const isActive = q && i === activeIdx;
                      return (
                        <tr
                          key={sup.id}
                          data-active={isActive ? 'true' : 'false'}
                          aria-selected={isSel}
                          className={`${isSel ? 'ml-selected' : ''} ${isActive ? 'ml-active' : ''}`}
                          onClick={() => openRecord(sup)}
                          title="Click to edit this supplier"
                        >
                          <td className="ml-id">{sup.supplierId}</td>
                          <td className="ml-name">{sup.supplierName}</td>
                          <td>{sup.contactPerson || <span className="ml-muted">—</span>}</td>
                          <td>{sup.mobile || sup.landline || <span className="ml-muted">—</span>}</td>
                          <td>{sup.state || <span className="ml-muted">—</span>}</td>
                          <td>{sup.gstTin || <span className="ml-muted">—</span>}</td>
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
            <div className="pr-ph-title">SUPPLIER REPORT</div>
            <div className="pr-ph-meta">{filtered.length} records · Printed: {today}</div>
            {search && <div className="pr-ph-meta">Filter: <span className="pr-ph-filter">{search}</span></div>}
          </div>
        </div>
        <hr className="pr-ph-rule" />
        <div className="pr-ps-strip">
          <div className="pr-ps-cell">
            <span className="pr-ps-label">Total Suppliers</span>
            <span className="pr-ps-value">{filtered.length}</span>
          </div>
          <div className="pr-ps-cell">
            <span className="pr-ps-label">With GST</span>
            <span className="pr-ps-value pr-ps-blue">{filtered.filter(s => s.gstTin).length}</span>
          </div>
          <div className="pr-ps-cell">
            <span className="pr-ps-label">With Mobile</span>
            <span className="pr-ps-value pr-ps-green">{filtered.filter(s => s.mobile).length}</span>
          </div>
          <div className="pr-ps-cell pr-ps-accent">
            <span className="pr-ps-label">States Covered</span>
            <span className="pr-ps-value pr-ps-money">{new Set(filtered.map(s => s.state).filter(Boolean)).size}</span>
          </div>
        </div>
        <table className="pr-pt">
          <thead>
            <tr>
              <th className="pr-pt-th pr-pt-sr">Sr.</th>
              <th className="pr-pt-th">Supplier ID</th>
              <th className="pr-pt-th">Name</th>
              <th className="pr-pt-th">Contact Person</th>
              <th className="pr-pt-th">Mobile</th>
              <th className="pr-pt-th">State</th>
              <th className="pr-pt-th">GST TIN</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((sup, i) => (
              <tr key={sup.id} className={i % 2 === 1 ? 'pr-pt-alt' : ''}>
                <td className="pr-pt-td pr-pt-sr">{i + 1}</td>
                <td className="pr-pt-td pr-pt-bold pr-pt-blue">{sup.supplierId}</td>
                <td className="pr-pt-td pr-pt-bold">{sup.supplierName}</td>
                <td className="pr-pt-td">{sup.contactPerson || '—'}</td>
                <td className="pr-pt-td">{sup.mobile || '—'}</td>
                <td className="pr-pt-td">{sup.state || '—'}</td>
                <td className="pr-pt-td">{sup.gstTin || '—'}</td>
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
