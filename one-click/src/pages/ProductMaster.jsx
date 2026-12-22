// src/pages/ProductMaster.jsx
import { useState, useEffect, useCallback, useRef } from 'react';
import { productAPI, companyAPI } from '../api/axios';
import { readDraft, saveDraft, clearDraft } from '../hooks/useDraft';
import MasterLayout from '../components/MasterLayout';
import useEnterNavigation from '../hooks/useEnterNavigation';
import { useFitScreen, useListSearch, useUnsavedGuard, matchQuery } from '../hooks/useMasterPage';
import '../styles/masterStyles.css';
import '../styles/masterList.css';
import './PrintReport.css';

const PRODUCT_TYPES = ['SINGLE', 'MULTIPLE'];
const GST_RATES     = [0, 5, 12, 18, 28];
const CATEGORIES = ['Electronics', 'Accessories', 'Power Backup', 'Solar', 'Other'];

const EMPTY_FORM = {
  productName: '', productType: '', hsnCode: '',
  productCategory: '', gstPercentage: '', organisation: ''
};

const DRAFT_KEY = 'product-master';

// Search: code, name, HSN, category, type, organisation, and GST as "18%"
const matchProduct = (p, q) => matchQuery(q, [
  p.prodCode, p.productName, p.hsnCode, p.productCategory, p.productType, p.organisation,
  p.gstPercentage != null ? `${p.gstPercentage}%` : '',
]);

export default function ProductMaster() {
  const pageRef = useRef(null);
  useEnterNavigation(pageRef);
  const fitRef = useRef(null);
  useFitScreen(fitRef);
  const [form,     setForm]     = useState(() => { const d = readDraft(DRAFT_KEY); return d ? { ...EMPTY_FORM, ...d } : EMPTY_FORM; });
  const unsaved = useUnsavedGuard(form, EMPTY_FORM);   // warns before a row click wipes typing
  const [hasDraft]              = useState(() => !!readDraft(DRAFT_KEY));
  const [products, setProducts] = useState([]);
  const [selected, setSelected] = useState(null);
  const [loading,  setLoading]  = useState(false);
  const [toast,    setToast]    = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false); // in-page confirm, no browser popup

  const [hsnSuggestions, setHsnSuggestions] = useState([]);
  const hsnDebounceRef = useRef(null);

  const today = new Date().toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric'
  }).replace(/ /g, '/');

  const loadProducts = useCallback(async () => {
    try { const res = await productAPI.getAll(); setProducts(res.data); }
    catch (e) { showToast('error', e.message); }
  }, []);

  useEffect(() => { loadProducts(); }, [loadProducts]);

  // Organisation = the shop's name from Settings → Company (no hard-coded shop)
  const [shopName, setShopName] = useState('');
  useEffect(() => {
    companyAPI.get().then((res) => {
      const c = res?.data && typeof res.data === 'object' ? res.data : res;   // wrapped or plain response
      setShopName(c?.name && c.name !== 'My Company' ? String(c.name).trim() : '');
    }).catch(() => {});
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (hasDraft) showToast('info', 'Draft restored — you have unsaved changes'); }, []);
  useEffect(() => {
    if (!selected) {
      const hasData = Object.keys(EMPTY_FORM).some(k => form[k] !== EMPTY_FORM[k]);
      hasData ? saveDraft(DRAFT_KEY, form) : clearDraft(DRAFT_KEY);
    }
  }, [form, selected]); // eslint-disable-line

  // Load an initial HSN suggestion list on mount, same idea as loadProducts.
  useEffect(() => { fetchHsnSuggestions(''); }, []);

  const showToast = (type, msg) => { setToast({ type, msg }); setTimeout(() => setToast(null), 3000); };
  const handleChange = (e) => setForm(f => ({ ...f, [e.target.name]: e.target.value }));

  // ── HSN CODE: suggestion fetch + auto-remember ─────────
  async function fetchHsnSuggestions(query) {
    try {
      const res = await fetch(`/api/products/hsn-codes?q=${encodeURIComponent(query || '')}`);
      const json = await res.json();
      if (json.success) setHsnSuggestions(json.data);
    } catch {
      // Suggestions are a convenience, not a hard requirement — a
      // flaky network here shouldn't block manual HSN entry.
    }
  }

  const handleHsnChange = (e) => {
    const typed = e.target.value;
    handleChange(e);

    if (hsnDebounceRef.current) clearTimeout(hsnDebounceRef.current);
    hsnDebounceRef.current = setTimeout(() => fetchHsnSuggestions(typed), 250);

    const match = hsnSuggestions.find(h => h.code === typed);
    if (match && match.defaultGstPercentage != null) {
      setForm(f => ({ ...f, gstPercentage: String(match.defaultGstPercentage) }));
    }
  };

  const handleHsnBlur = async () => {
    const typed = (form.hsnCode || '').trim();
    if (!typed) return;
    // Auto-remember: safe to call every time — the backend upsert
    // never errors on a duplicate, just returns the existing row.
    try {
      await fetch('/api/products/hsn-codes/upsert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: typed })
      });
    } catch {
      // Non-fatal — saving the product itself is the source of truth;
      // this is only for future suggestions.
    }
  };

  const handleSelect = (product) => {
    clearDraft(DRAFT_KEY);
    setConfirmDelete(false);
    setSelected(product);
    const next = {
      productName:     product.productName     || '',
      productType:     product.productType     || '',
      hsnCode:         product.hsnCode         || '',
      productCategory: product.productCategory || '',
      gstPercentage:   product.gstPercentage != null ? String(product.gstPercentage) : '',
      organisation:    product.organisation    || '',
    };
    setForm(next);
    unsaved.setBaseline(next);
  };

  const handleClear = () => { clearDraft(DRAFT_KEY); setForm(EMPTY_FORM); setSelected(null); setConfirmDelete(false); unsaved.reset(EMPTY_FORM); };

  const handleAdd = async () => {
    if (!form.productName.trim()) return showToast('error', 'Product name is required');
    if (!form.productType)        return showToast('error', 'Product type is required');
    setLoading(true);
    try {
      await productAPI.create({ ...form, organisation: form.organisation || shopName });
      showToast('success', 'Product added successfully');
      handleClear(); loadProducts();
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  const handleSave = async () => {
    if (!selected) return showToast('error', 'Select a product to update');
    setLoading(true);
    try {
      await productAPI.update(selected.id, { ...form, organisation: form.organisation || shopName });
      showToast('success', 'Product updated');
      handleClear(); loadProducts();
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  // Step 1: ask inside the page (browser confirm() can't be used offline)
  const handleDelete = () => {
    if (!selected) return showToast('error', 'Select a product to delete');
    setConfirmDelete(true);
  };

  // Step 2: user pressed "Yes, delete"
  const doDelete = async () => {
    setConfirmDelete(false);
    setLoading(true);
    try {
      await productAPI.delete(selected.id);
      showToast('success', 'Product deleted');
      handleClear(); loadProducts();
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  // Opening a record from the list: ask first if the form has unsaved typing
  const openRecord = (rec) => {
    if (rec.id === selected?.id) return;          // already open
    unsaved.guard(rec, handleSelect);
  };

  const { search, setSearch, q, filtered, activeIdx, listRef, handleSearchKey }
    = useListSearch(products, matchProduct, openRecord);

  // PROD CODE dropdown: picking a code opens that product for editing
  const handleCodePick = (e) => {
    const p = products.find(x => x.prodCode === e.target.value);
    if (p) openRecord(p);
  };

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
            <h1 className="ms-page-title">Product Master</h1>
            <p className="ms-page-subtitle">Manage inventory items and categorization</p>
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
                  ? <span className="ml-mode ml-mode-edit">Editing {selected.prodCode} · {selected.productName}</span>
                  : <span className="ml-mode">New product</span>}
              </div>

              {/* Row 1: Organisation + Prod code */}
              <div className="ms-row">
                <div className="ms-field">
                  <label className="ms-label">ORGANISATION</label>
                  <select className="ms-select" name="organisation" value={form.organisation || shopName} onChange={handleChange}>
                    {shopName
                      ? <option value={shopName}>{shopName}</option>
                      : <option value="">Set the shop name in Settings → Company</option>}
                    {/* keep an older product's value (e.g. typed before) instead of silently changing it */}
                    {form.organisation && form.organisation !== shopName && <option value={form.organisation}>{form.organisation}</option>}
                  </select>
                </div>
                <div className="ms-field">
                  <label className="ms-label">PROD CODE</label>
                  <select className="ms-select" name="prodCode" value={selected?.prodCode || ''} onChange={handleCodePick}>
                    <option value="">{selected ? selected.prodCode : 'Select Code...'}</option>
                    {products.map(p => <option key={p.id} value={p.prodCode}>{p.prodCode}</option>)}
                  </select>
                </div>
              </div>

              {/* Row 2: Product name (full width) */}
              <div className="ms-row">
                <div className="ms-field">
                  <label className="ms-label">PRODUCT NAME</label>
                  <input
                    className="ms-select"
                    name="productName"
                    list="product-name-options"
                    value={form.productName}
                    onChange={handleChange}
                    placeholder="Type product name..."
                    autoComplete="off"
                  />
                  <datalist id="product-name-options">
                    {products.map(p => <option key={p.id} value={p.productName} />)}
                  </datalist>
                </div>
              </div>

              {/* Row 3: Type + HSN */}
              <div className="ms-row">
                <div className="ms-field">
                  <label className="ms-label">PRODUCT TYPE</label>
                  <select className="ms-select" name="productType" value={form.productType} onChange={handleChange}>
                    <option value="">Select Type...</option>
                    {PRODUCT_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div className="ms-field">
                  <label className="ms-label">HSN CODE</label>
                  <input
                    className="ms-select"
                    name="hsnCode"
                    list="hsn-code-options"
                    value={form.hsnCode}
                    onChange={handleHsnChange}
                    onBlur={handleHsnBlur}
                    placeholder="Type or select HSN code..."
                    autoComplete="off"
                  />
                  <datalist id="hsn-code-options">
                    {hsnSuggestions.map(h => (
                      <option key={h.id} value={h.code}>
                        {h.description ? `${h.code} — ${h.description}` : h.code}
                      </option>
                    ))}
                  </datalist>
                </div>
              </div>

              {/* Row 4: Category + GST */}
              <div className="ms-row ml-last-row">
                <div className="ms-field">
                  <label className="ms-label">PRODUCT CATEGORY</label>
                  <select className="ms-select" name="productCategory" value={form.productCategory} onChange={handleChange}>
                    <option value="">Select Category...</option>
                    {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div className="ms-field">
                  <label className="ms-label">GST PERCENTAGE</label>
                  <select className="ms-select" name="gstPercentage" value={form.gstPercentage} onChange={handleChange}>
                    <option value="">Select %...</option>
                    {GST_RATES.map(r => <option key={r} value={r}>{r}%</option>)}
                  </select>
                </div>
              </div>
            </div>

            {/* Unsaved typing: ask before opening another record */}
            {unsaved.pending && (
              <div className="ml-confirm ml-confirm-warn" role="alertdialog" aria-live="assertive">
                <span>
                  {selected
                    ? <>You changed <b>{selected.productName}</b> and didn't save.</>
                    : <>You have unsaved details for a new product.</>}
                  {' '}Discard them and open <b>{unsaved.pending.record.productName}</b>?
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
                <span>Delete <b>{selected.productName}</b> ({selected.prodCode})? This can't be undone.</span>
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

          {/* ── Right: product list with search ── */}
          <section className="ml-list" aria-label="Product list">
            <div className="ml-list-head">
              <div className="ml-search-box">
                <svg className="ml-search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                <input
                  className="ms-input ml-search"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  onKeyDown={handleSearchKey}
                  placeholder="Search name, code, HSN, category, 18%…"
                  aria-label="Search products"
                />
                {search && (
                  <button className="ml-search-clear" onClick={() => setSearch('')} aria-label="Clear search">×</button>
                )}
              </div>
              <span className="ml-count">
                {q ? `${filtered.length} of ${products.length}` : `${products.length} products`}
              </span>
            </div>

            <div className="ml-table-wrap" ref={listRef}>
              <table className="ml-table">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Product name</th>
                      <th>HSN</th>
                      <th>Category</th>
                      <th>Type</th>
                      <th className="ml-num">GST %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.length === 0 ? (
                      <tr><td className="ml-empty-cell ml-empty" colSpan={6}>
                        {products.length === 0 ? <>No products yet. Fill in the form and press ADD to create the first one.</> : <>No product matches “{search}”. Try the product code or HSN code.</>}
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
                          title="Click to edit this product"
                        >
                          <td className="ml-id">{p.prodCode}</td>
                          <td className="ml-name">{p.productName}</td>
                          <td>{p.hsnCode || <span className="ml-muted">—</span>}</td>
                          <td>{p.productCategory || <span className="ml-muted">—</span>}</td>
                          <td>
                            <span className={`ms-badge ${p.productType === 'SINGLE' ? 'badge-single' : 'badge-multi'}`}>
                              {p.productType}
                            </span>
                          </td>
                          <td className="ml-num">{p.gstPercentage ?? 0}%</td>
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
            <div className="pr-ph-title">PRODUCT REPORT</div>
            <div className="pr-ph-meta">{filtered.length} records · Printed: {today}</div>
            {search && <div className="pr-ph-meta">Filter: <span className="pr-ph-filter">{search}</span></div>}
          </div>
        </div>
        <hr className="pr-ph-rule" />
        <div className="pr-ps-strip">
          <div className="pr-ps-cell">
            <span className="pr-ps-label">Total Products</span>
            <span className="pr-ps-value">{filtered.length}</span>
          </div>
          <div className="pr-ps-cell">
            <span className="pr-ps-label">Single Type</span>
            <span className="pr-ps-value pr-ps-blue">{filtered.filter(p => p.productType === 'SINGLE').length}</span>
          </div>
          <div className="pr-ps-cell">
            <span className="pr-ps-label">Multiple Type</span>
            <span className="pr-ps-value pr-ps-green">{filtered.filter(p => p.productType === 'MULTIPLE').length}</span>
          </div>
          <div className="pr-ps-cell pr-ps-accent">
            <span className="pr-ps-label">Avg GST %</span>
            <span className="pr-ps-value pr-ps-money">{(filtered.reduce((s, p) => s + (Number(p.gstPercentage) || 0), 0) / (filtered.length || 1)).toFixed(1)}%</span>
          </div>
        </div>
        <table className="pr-pt">
          <thead>
            <tr>
              <th className="pr-pt-th pr-pt-sr">Sr.</th>
              <th className="pr-pt-th">Prod Code</th>
              <th className="pr-pt-th">Product Name</th>
              <th className="pr-pt-th">HSN Code</th>
              <th className="pr-pt-th pr-pt-c">Type</th>
              <th className="pr-pt-th pr-pt-c">Category</th>
              <th className="pr-pt-th pr-pt-c">GST %</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((p, i) => (
              <tr key={p.id} className={i % 2 === 1 ? 'pr-pt-alt' : ''}>
                <td className="pr-pt-td pr-pt-sr">{i + 1}</td>
                <td className="pr-pt-td pr-pt-bold pr-pt-blue">{p.prodCode}</td>
                <td className="pr-pt-td pr-pt-bold">{p.productName}</td>
                <td className="pr-pt-td">{p.hsnCode || '—'}</td>
                <td className="pr-pt-td pr-pt-c">
                  <span className={`pr-pt-badge${p.productType === 'SINGLE' ? '' : '-green'}`}>{p.productType}</span>
                </td>
                <td className="pr-pt-td pr-pt-c">{p.productCategory || '—'}</td>
                <td className="pr-pt-td pr-pt-c">{p.gstPercentage ?? 0}%</td>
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
