// src/pages/Purchasemaster.jsx
import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { purchaseAPI, supplierAPI, productAPI } from '../api/axios';
import { readDraft, saveDraft, clearDraft } from '../hooks/useDraft';
import PurchaseLayout from '../components/PurchaseLayout';
import AddSupplierModal from '../components/AddSupplierModal';
import '../styles/masterStyles.css';
import './PurchaseMaster.css';

const EMPTY_FORM = {
  type: '',
  billType: 'GST',
  invoiceNo: '',
  invoiceDate: new Date().toISOString().split('T')[0],
  receivedDate: '',
  supplierId: '',
  otherCharges: '0',
  remarks: '',
};

const DRAFT_KEY = 'purchase-master';

const newItem = () => ({
  company: 'Single',
  barcode: '',
  productId: '',
  productName: '',
  hsnCode: '',
  brand: '',
  model: '',
  color: '',
  qty: '1',
  purchaseRate: '',
  productCategory: '',
  discountPercent: '0',
  discountAmount: '0',
  discountAmountsing: '0',
  cgstPercent: '0',
  cgstAmount: '0',
  sgstPercent: '0',
  sgstAmount: '0',
  purchaseRateInclTax: '0',
  profitAmount: '0',
  profitPercent: '0',
  cgstAmountsig: '0',
  sgstAmountsig: '0',
  igstAmountsig: '0',
  igstPercent: '0',
  igstAmount: '0',
  dpAmount: '0',
  salePrice: '0',
  salesGstPercent: '0',
  trackingType: "IMEI",
  trackingNumber: "",
  amount: '0',
});

export default function PurchaseMaster() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [form, setForm] = useState(() => { const d = readDraft(DRAFT_KEY); return d?.form ? { ...EMPTY_FORM, ...d.form } : EMPTY_FORM; });
  const [items, setItems] = useState(() => { const d = readDraft(DRAFT_KEY); return d?.items?.length ? d.items : []; });
  const [draftItem, setDraftItem] = useState(() => { const d = readDraft(DRAFT_KEY); return d?.draftItem ? { ...newItem(), ...d.draftItem } : newItem(); });
  const [editingIndex, setEditingIndex] = useState(null);
  const [hasDraft] = useState(() => { const d = readDraft(DRAFT_KEY); return !!(d?.form && Object.values(d.form).some(v => v !== '' && v !== null)); });
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [openId, setOpenId] = useState('');
  const barcodeRef = useRef(null);
  const productRef = useRef(null);
  const imeiRef = useRef(null);
  const itemFormRef = useRef(null);
  const pageRef = useRef(null);

  // Global keyboard navigation for this page:
  // Enter behaves like Tab and moves to the next editable field.
  // Shift+Enter is left available for future previous-field navigation.
  // Buttons, read-only fields, textareas, and fields with their own Enter
  // action are intentionally excluded.
  useEffect(() => {
    const container = pageRef.current;
    if (!container) return;

    const handleEnterNavigation = (e) => {
      if (e.key !== 'Enter') return;

      const target = e.target;

      // Keep modifier shortcuts and explicit/custom Enter actions untouched.
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      if (target?.dataset?.enterAction === 'custom') return;

      // Never turn Enter into navigation when the user is activating a button.
      if (
        target.tagName === 'BUTTON' ||
        target.closest('button') ||
        target.tagName === 'TEXTAREA'
      ) {
        return;
      }

      // Only navigate from supported form controls.
      const isSupportedField =
        target.tagName === 'INPUT' ||
        target.tagName === 'SELECT';

      if (!isSupportedField) return;

      // Checkboxes/radios/file inputs should keep their native Enter behavior.
      if (
        target.tagName === 'INPUT' &&
        ['checkbox', 'radio', 'file', 'hidden', 'button', 'submit', 'reset'].includes(
          target.type
        )
      ) {
        return;
      }

      const fields = Array.from(
        container.querySelectorAll(
          'input:not([disabled]):not([readonly]), ' +
          'select:not([disabled]), ' +
          'textarea:not([disabled]):not([readonly])'
        )
      ).filter((field) => {
        const style = window.getComputedStyle(field);
        return style.display !== 'none' && style.visibility !== 'hidden';
      });

      const currentIndex = fields.indexOf(target);
      if (currentIndex === -1) return;

      const nextField = fields[currentIndex + 1];

      if (nextField) {
        e.preventDefault();

        nextField.focus();

        // Select the current value for text/number inputs so the next value
        // can be typed immediately. Do not do this for selects.
        if (
          nextField.tagName === 'INPUT' &&
          typeof nextField.select === 'function'
        ) {
          nextField.select();
        }
      }
    };

    container.addEventListener('keydown', handleEnterNavigation);

    return () => {
      container.removeEventListener('keydown', handleEnterNavigation);
    };
  }, []);

  const today = new Date().toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
  }).replace(/ /g, '/');

  const showToast = (type, msg) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 3500);
  };

  const loadSuppliers = useCallback(async () => {
    try { const res = await supplierAPI.getAll(); setSuppliers(res.data || []); } catch { }
  }, []);

  const loadProducts = useCallback(async () => {
    try { const res = await productAPI.getAll(); setProducts(res.data || []); } catch { }
  }, []);

  useEffect(() => {
    loadSuppliers();
    loadProducts();
  }, [loadSuppliers, loadProducts]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (hasDraft && !id) showToast('info', 'Draft restored — you have unsaved changes'); }, []);
  useEffect(() => {
    if (!selected) {
      const hasData = Object.keys(EMPTY_FORM).some(k => form[k] !== EMPTY_FORM[k])
        || items.length > 0
        || draftItem.productName || draftItem.purchaseRate;
      hasData ? saveDraft(DRAFT_KEY, { form, items, draftItem }) : clearDraft(DRAFT_KEY);
    }
  }, [form, items, draftItem, selected]); // eslint-disable-line

  const handleChange = (e) => setForm(f => ({ ...f, [e.target.name]: e.target.value }));

  const SUPPLIER_ADD_NEW = '__add_new__';

  const handleSupplierChange = (e) => {
    const value = e.target.value;
    if (value === SUPPLIER_ADD_NEW) {
      setShowSupplierModal(true);
      return; // don't change form.supplierId — modal handles selection on save
    }
    const chosen = suppliers.find(s => String(s.id) === value);
    setForm(f => ({
      ...f,
      supplierId: value,
      // Auto-detect Bill Type from the supplier's GST registration
      // (Feature 7) — but this is just the DEFAULT; the toggle buttons
      // below still let the user manually override it (Feature 8).
      billType: chosen?.gstRegistered ? 'GST' : 'NON_GST',
    }));
  };

  const handleSupplierCreated = (newSupplier) => {
    setSuppliers(prev => [newSupplier, ...prev]);
    setForm(f => ({
      ...f,
      supplierId: String(newSupplier.id),
      billType: newSupplier.gstRegistered ? 'GST' : 'NON_GST',
    }));
    setShowSupplierModal(false);
    showToast('success', `Supplier "${newSupplier.supplierName}" added`);
  };

  // Pure calculator: given an item object and the field that changed, returns
  // a fully recomputed item (amount, discounts, taxes, profit, etc).
  const computeItem = (item, field, value) => {
    const updated = { ...item, [field]: value };

    if (field === "productName") {
      const selectedProduct = products.find(p => p.productName === value);
      if (selectedProduct) {
        updated.hsnCode = selectedProduct.hsnCode || "";
        updated.productCategory = selectedProduct.productCategory || "";
        updated.productId = String(selectedProduct.id);
      } else {
        updated.productId = "";
      }
    }

    // Switching tracking type to NONE clears any previously scanned
    // number — a "no tracking" unit shouldn't silently carry over a
    // stale IMEI/serial from before the toggle was changed.
    if (field === "trackingType" && value === "NONE") {
      updated.trackingNumber = "";
    }

    const qty = Number(updated.qty) || 0;
    const rate = Number(updated.purchaseRate) || 0;
    const amount = qty * rate;
    updated.amount = String(amount);

    if (field === 'discountPercent') {
      const pct = Number(value) || 0;
      updated.discountAmount = amount > 0 ? String(((amount * pct) / 100).toFixed(2)) : '0';
      updated.discountAmountsing = rate > 0 ? String(((rate * pct) / 100).toFixed(2)) : '0';

    } else if (field === 'discountAmount') {
      const discAmt = Number(value) || 0;
      updated.discountPercent = amount > 0 ? String(((discAmt / amount) * 100).toFixed(2)) : '0';
      updated.discountAmountsing = rate > 0 ? String(((rate * (Number(updated.discountPercent) || 0)) / 100).toFixed(2)) : '0';

    } else if (field === 'discountAmountsing') {
      const discAmtSing = Number(value) || 0;
      updated.discountPercent = rate > 0 ? String(((discAmtSing / rate) * 100).toFixed(2)) : '0';
      updated.discountAmount = amount > 0 ? String(((amount * (Number(updated.discountPercent) || 0)) / 100).toFixed(2)) : '0';

    } else if (field === 'qty' || field === 'purchaseRate') {
      const pct = Number(updated.discountPercent) || 0;
      updated.discountAmount = String(((amount * pct) / 100).toFixed(2));
      updated.discountAmountsing = String(((rate * pct) / 100).toFixed(2));
    }
    const taxable = Math.max(0, amount - (Number(updated.discountAmount) || 0));
    updated.cgstAmount = String(((taxable * (Number(updated.cgstPercent) || 0)) / 100).toFixed(2));
    updated.sgstAmount = String(((taxable * (Number(updated.sgstPercent) || 0)) / 100).toFixed(2));
    updated.igstAmount = String(((taxable * (Number(updated.igstPercent) || 0)) / 100).toFixed(2));

    const singletaxable = Math.max(0, rate - (Number(updated.discountAmountsing) || 0));
    updated.cgstAmountsig = String(((singletaxable * (Number(updated.cgstPercent) || 0)) / 100).toFixed(2));
    updated.sgstAmountsig = String(((singletaxable * (Number(updated.sgstPercent) || 0)) / 100).toFixed(2));
    updated.igstAmountsig = String(((singletaxable * (Number(updated.igstPercent) || 0)) / 100).toFixed(2));

    const purchaseratewithtax =
      (Number(updated.purchaseRate) || 0)
      - (Number(updated.discountAmountsing) || 0)
      + (Number(updated.cgstAmountsig) || 0)
      + (Number(updated.sgstAmountsig) || 0)
      + (Number(updated.igstAmountsig) || 0);

    updated.purchaseRateInclTax = purchaseratewithtax.toFixed(2);
    updated.dpAmount = purchaseratewithtax.toFixed(2);

    const purchaseratewithtaxa = Number(updated.purchaseRateInclTax) || 0;
    const sellingprice = Number(updated.salePrice) || 0;

    updated.profitAmount = (sellingprice - purchaseratewithtaxa).toFixed(2);
    updated.profitPercent = purchaseratewithtaxa > 0
      ? (((sellingprice - purchaseratewithtaxa) / purchaseratewithtaxa) * 100).toFixed(2)
      : "0.00";

    updated.salesGstPercent = (Number(updated.cgstPercent || 0))
      + (Number(updated.sgstPercent || 0))
      + (Number(updated.igstPercent || 0));

    return updated;
  };

  const handleDraftChange = (field, value) => {
    setDraftItem(prev => computeItem(prev, field, value));
  };

  const handleAddItem = () => {
    if (!draftItem.productName.trim()) return showToast('error', 'Enter a product name');
    if (!draftItem.purchaseRate) return showToast('error', 'Enter a purchase rate');

    if (editingIndex !== null) {
      setItems(prev => prev.map((it, i) => (i === editingIndex ? draftItem : it)));
      setEditingIndex(null);
      showToast('success', 'Item updated in list');
    } else {
      setItems(prev => [...prev, draftItem]);
      showToast('success', 'Item added to list');
    }
    setDraftItem(newItem());
    productRef.current?.focus();
  };

  const editItem = (idx) => {
    setDraftItem(items[idx]);
    setEditingIndex(idx);
    itemFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    productRef.current?.focus();
  };

  const cancelEdit = () => {
    setEditingIndex(null);
    setDraftItem(newItem());
  };

  const removeItem = (idx) => {
    setItems(prev => prev.filter((_, i) => i !== idx));
    if (editingIndex === idx) cancelEdit();
  };

  // Derived totals — all auto-computed from items
  const grossAmount = items.reduce((s, it) => s + (Number(it.amount) || 0), 0);
  const totalDiscount = items.reduce((s, it) => s + (Number(it.discountAmount) || 0), 0);
  const totalCgst = items.reduce((s, it) => s + (Number(it.cgstAmount) || 0), 0);
  const totalSgst = items.reduce((s, it) => s + (Number(it.sgstAmount) || 0), 0);
  const totalIgst = items.reduce((s, it) => s + (Number(it.igstAmount) || 0), 0);
  const otherCharges = Number(form.otherCharges) || 0;
  const netAmount = grossAmount - totalDiscount + totalCgst + totalSgst + totalIgst + otherCharges;
  const totalQty = items.reduce((s, it) => s + (Number(it.qty) || 0), 0);

  const handleSelect = (p) => {
    clearDraft(DRAFT_KEY);
    setSelected(p);
    setForm({
      type: p.type || '',
      billType: p.billType || 'GST',
      invoiceNo: p.invoiceNo || '',
      invoiceDate: p.invoiceDate ? p.invoiceDate.split('T')[0] : '',
      receivedDate: p.receivedDate ? p.receivedDate.split('T')[0] : '',
      supplierId: String(p.supplierId || ''),
      otherCharges: String(p.otherCharges || 0),
      remarks: p.remarks || '',
    });
    if (p.purchaseItems?.length) {
      setItems(p.purchaseItems.map(it => {
        const base = {
          ...newItem(),
          company: it.company || 'Single',
          barcode: it.barcode || '',
          productId: String(it.productId || ''),
          productName: it.productName || '',
          hsnCode: it.hsnCode || '',
          productCategory: it.productCategory || '',
          brand: it.brand || '',
          model: it.model || '',
          color: it.colour || '',
          qty: String(it.qty || 1),
          purchaseRate: String(it.purchaseRate || ''),
          discountPercent: String(it.discountPercent || 0),
          discountAmount: String(it.discountAmount || 0),
          cgstPercent: String(it.cgstPercent || 0),
          cgstAmount: String(it.cgstAmount || 0),
          sgstPercent: String(it.sgstPercent || 0),
          sgstAmount: String(it.sgstAmount || 0),
          igstPercent: String(it.igstPercent || 0),
          igstAmount: String(it.igstAmount || 0),
          dpAmount: String(it.dpAmount || 0),
          salePrice: String(it.salePrice || 0),
          salesGstPercent: String(it.salesGstPercent || 0),
          trackingType: it.imeis?.[0]?.trackingType || "IMEI",
          trackingNumber: it.imeis?.[0]?.trackingNumber || "",
          amount: String(it.amount || 0),
        };
        // Backend only stores percentages + totals, not our per-unit "sig"
        // fields — rebuild them via the same calculator used during entry.
        return computeItem(base, 'qty', base.qty);
      }));
    } else {
      setItems([]);
    }
    setDraftItem(newItem());
    setEditingIndex(null);
  };

  const handleClear = () => {
    clearDraft(DRAFT_KEY);
    setForm(EMPTY_FORM);
    setItems([]);
    setDraftItem(newItem());
    setEditingIndex(null);
    setSelected(null);
    setOpenId('');
    if (id) navigate('/purchase/entry');
  };

  // Loads a purchase straight from the URL — /purchase/entry/:id
  useEffect(() => {
    if (id) {
      (async () => {
        setLoading(true);
        try {
          const res = await purchaseAPI.getById(Number(id));
          if (res.data) handleSelect(res.data);
        } catch (e) { showToast('error', e.message); }
        finally { setLoading(false); }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Shared payload builder — Non-GST purchases zero out tax fields
  // client-side too, matching the backend's defensive normalization,
  // so on-screen totals and what actually gets saved never disagree.
  const buildItemsPayload = () => items.map(it => ({
    company: it.company,
    barcode: it.barcode,
    productId: it.productId ? Number(it.productId) : undefined,
    productName: it.productName,
    hsnCode: form.billType === 'NON_GST' ? null : it.hsnCode,
    productCategory: it.productCategory,
    brand: it.brand,
    model: it.model,
    colour: it.color,
    qty: Number(it.qty),
    purchaseRate: Number(it.purchaseRate),
    discountPercent: Number(it.discountPercent),
    discountAmount: Number(it.discountAmount),
    cgstPercent: form.billType === 'NON_GST' ? 0 : Number(it.cgstPercent),
    cgstAmount: form.billType === 'NON_GST' ? 0 : Number(it.cgstAmount),
    sgstPercent: form.billType === 'NON_GST' ? 0 : Number(it.sgstPercent),
    sgstAmount: form.billType === 'NON_GST' ? 0 : Number(it.sgstAmount),
    igstPercent: form.billType === 'NON_GST' ? 0 : Number(it.igstPercent),
    igstAmount: form.billType === 'NON_GST' ? 0 : Number(it.igstAmount),
    gstPercent: form.billType === 'NON_GST'
      ? 0
      : Number(it.cgstPercent) + Number(it.sgstPercent) + Number(it.igstPercent),
    dpAmount: Number(it.dpAmount),
    salePrice: Number(it.salePrice),
    salesGstPercent: Number(it.salesGstPercent),
    imeis: it.trackingNumber
      ? [{ trackingType: it.trackingType, trackingNumber: it.trackingNumber }]
      : [],
    amount: Number(it.amount),
  }));

  const handleCreate = async () => {
    if (form.billType === 'GST' && !form.invoiceNo.trim())
      return showToast('error', 'Invoice No is required for a GST bill');
    if (!form.supplierId) return showToast('error', 'Supplier is required');
    if (items.length === 0) return showToast('error', 'Add at least one item to the list');
    if (items.some(it => !it.productName.trim() || !it.purchaseRate))
      return showToast('error', 'Fill Product Name and Rate for every item');

    setLoading(true);
    try {
      await purchaseAPI.create({
        ...form,
        supplierId: Number(form.supplierId),
        grossAmount,
        discountAmount: totalDiscount,
        cgstAmount: form.billType === 'NON_GST' ? 0 : totalCgst,
        sgstAmount: form.billType === 'NON_GST' ? 0 : totalSgst,
        igstAmount: form.billType === 'NON_GST' ? 0 : totalIgst,
        otherCharges,
        netAmount,
        totalItems: items.length,
        totalQty,
        items: buildItemsPayload(),
      });
      showToast('success', 'Purchase created successfully');
      handleClear();
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  const handleSave = async () => {
    if (!selected) return showToast('error', 'Select a purchase to update');
    if (items.length === 0) return showToast('error', 'Add at least one item to the list');
    if (items.some(it => !it.productName.trim() || !it.purchaseRate))
      return showToast('error', 'Fill Product Name and Rate for every item');

    setLoading(true);
    try {
      await purchaseAPI.update(selected.id, {
        ...form,
        supplierId: Number(form.supplierId),
        grossAmount,
        discountAmount: totalDiscount,
        cgstAmount: form.billType === 'NON_GST' ? 0 : totalCgst,
        sgstAmount: form.billType === 'NON_GST' ? 0 : totalSgst,
        igstAmount: form.billType === 'NON_GST' ? 0 : totalIgst,
        otherCharges,
        netAmount,
        totalItems: items.length,
        totalQty,
        items: buildItemsPayload(),
      });
      showToast('success', 'Purchase updated');
      navigate('/purchase/all');
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  const handleDelete = async () => {
    if (!selected) return showToast('error', 'Select a purchase to delete');
    if (!window.confirm(`Delete purchase "${selected.purchaseNo}"?`)) return;
    setLoading(true);
    try {
      await purchaseAPI.delete(selected.id);
      showToast('success', 'Purchase deleted');
      navigate('/purchase/all');
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  const handleOpenById = () => {
    if (!openId.trim()) return showToast('error', 'Enter a Purchase ID');
    navigate(`/purchase/entry/${openId.trim()}`);
  };

  const fmt = (n) => Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const selectedSupplier = suppliers.find((s) => String(s.id) === String(form.supplierId));
  return (
    <PurchaseLayout>
      {toast && (
        <div className={`ms-toast ms-toast-${toast.type}`}>{toast.msg}</div>
      )}

      <div className="ms-page" ref={pageRef}>

        {/* ── Page Header ───────────────────────── */}
        <div className="ms-page-header">
          <div>
            <h1 className="ms-page-title">Purchase Entry</h1>
            <p className="ms-page-subtitle">
              {selected ? `Editing ${selected.purchaseNo}` : 'Create a new purchase entry'}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div className="pm-search-row">
              <input className="ms-input m-0 pm-id-input"
                placeholder="Pur..Id"
                value={openId}
                onChange={e => setOpenId(e.target.value)}
                data-enter-action="custom"
                onKeyDown={e => e.key === 'Enter' && handleOpenById()} />
              <button className="ms-btn ms-btn-edit" onClick={handleOpenById} disabled={loading}>OPEN</button>
            </div>
            <Link to="/purchase/all" className="ms-btn ms-btn-show">ALL PURCHASES</Link>
            <div className="ms-entry-date-box">
              <span className="ms-entry-label">ENTRY DATE</span>
              <span className="ms-entry-value">{today}</span>
            </div>
          </div>
        </div>

        {/* ── Purchase Header Form ──────────────── */}
        <div className="ms-form-card">
          <div className="pm-section-label">PURCHASE HEADER</div>

          <div className="ms-row">
            <div className="ms-field pm-field-narrow">
              <label className="ms-label">PURCHASE NO</label>
              <input className="ms-input ms-input-disabled"
                value={selected ? selected.purchaseNo : 'AUTO'} readOnly />
            </div>
            <div className="ms-field pm-field-narrow">
              <label className="ms-label">TYPE</label>
              <select className="ms-select" name="type" value={form.type} onChange={handleChange}>
                <option value="">Select</option>
                <option value="NEW">NEW</option>
              </select>
            </div>
            <div className="ms-field">
              <label className="ms-label">INVOICE NO {form.billType === 'GST' ? '*' : ''}</label>
              <input className="ms-input" name="invoiceNo" value={form.invoiceNo}
                onChange={handleChange} placeholder={form.billType === 'GST' ? 'INV-0001' : 'Optional for Non-GST'} />
            </div>
            <div className="ms-field">
              <label className="ms-label">INVOICE DATE *</label>
              <input className="ms-input" name="invoiceDate" type="date"
                value={form.invoiceDate} onChange={handleChange} />
            </div>
            <div className="ms-field">
              <label className="ms-label">RECEIVED DATE</label>
              <input className="ms-input" name="receivedDate" type="date"
                value={form.receivedDate} onChange={handleChange} />
            </div>
          </div>

          <div className="ms-row">
            <div className="ms-field flex-2">
              <label className="ms-label">SUPPLIER *</label>
              <select className="ms-select" name="supplierId" value={form.supplierId}
                onChange={handleSupplierChange}>
                <option value="">Select Supplier</option>
                {suppliers.map(s => (
                  <option key={s.id} value={s.id}>{s.supplierId} — {s.supplierName}</option>
                ))}

                <option value={SUPPLIER_ADD_NEW}>+ Add New Supplier</option>
              </select>

              <div className="ms-field pm-field-narrow">
                <label className="ms-label">BILL TYPE *</label>
                <div className="pm-idtype-toggle">


{/* ms-btn ms-btn-clear */}
                  <button type="button"  
                    className={`ms-btn ms-btn-clear ${form.billType === 'GST' ? 'pm-idtype-active' : ''}`}
                    onClick={() => setForm(f => ({ ...f, billType: 'GST' }))}>
                    GST Bill
                  </button>
                  

                  <button type="button"
                    className={`ms-btn ms-btn-clear ${form.billType === 'NON_GST' ? 'pm-idtype-active' : ''}`}
                    onClick={() => setForm(f => ({ ...f, billType: 'NON_GST' }))}>
                    Non-GST Bill
                  </button>

                </div>
              </div>
            </div>
            <div className="ms-field flex-2">
              <label className="ms-label">GST</label>
              <input className="ms-input" value={selectedSupplier?.gstTin || "----"} readOnly />
            </div>
          </div>
        </div>

        {/* ── Purchase Items (single reusable entry form) ── */}
        <div className="ms-table-card mt-16">
          <div className="ms-table-header">
            <span className="ms-table-title">
              Purchase Items
              <span className="pm-items-meta">
                {items.length} item{items.length !== 1 ? 's' : ''} &nbsp;·&nbsp;
                Qty: {totalQty} &nbsp;·&nbsp;
                Total: ₹{grossAmount.toLocaleString('en-IN')}
              </span>
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              {editingIndex !== null && (
                <button className="ms-btn ms-btn-clear" onClick={cancelEdit}>CANCEL EDIT</button>
              )}
              <button className="ms-btn ms-btn-add pm-add-item-btn" onClick={handleAddItem}>
                {editingIndex !== null ? '✓ UPDATE ITEM' : '+ ADD ITEM'}
              </button>
            </div>
          </div>

          <div className="pm-items-list" ref={itemFormRef}>
            <div className="pm-item-card">

              {/* Card header */}
              <div className="pm-item-card-header">
                <span className="pm-item-card-title">
                  {editingIndex !== null ? `Editing Item #${editingIndex + 1}` : 'New Item'}
                </span>
                <div className="pm-item-card-amount">
                  Amount: <strong>₹{Number(draftItem.amount).toLocaleString('en-IN')}</strong>
                </div>
              </div>

              {/* Row 1: Company + Barcode */}
              <div className="pm-item-row">
                <div className="pm-item-field pm-field-xs">
                  <label className="pm-item-label">COMPANY</label>
                  <select className="ms-select m-0" value={draftItem.company}
                    onChange={e => handleDraftChange('company', e.target.value)}>
                    <option value="Single">Single</option>
                    <option value="Multiple">Multiple</option>
                  </select>
                </div>
                <div className="pm-item-field pm-field-grow">
                  <label className="pm-item-label">COMPANY BARCODE</label>
                  <div className="pm-scan-wrap">
                    <input className="ms-input m-0"
                      ref={barcodeRef}
                      value={draftItem.barcode}
                      onChange={e => handleDraftChange('barcode', e.target.value)}
                      placeholder="Scan or enter barcode..." />

                    <button className="pm-scan-btn" title="Click then scan"
                      onClick={() => {
                        barcodeRef.current?.focus();
                        barcodeRef.current?.select();
                      }}>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="3" width="18" height="18" rx="2" />
                        <line x1="9" y1="3" x2="9" y2="21" /><line x1="15" y1="3" x2="15" y2="21" />
                        <line x1="3" y1="9" x2="21" y2="9" />
                      </svg>
                      SCAN
                    </button>
                  </div>
                </div>

                <div className="pm-item-field pm-field-grow">
                  <label className="pm-item-label">PRODUCT *</label>
                  <input className="ms-input m-0"
                    ref={productRef}
                    value={draftItem.productName}
                    onChange={e => handleDraftChange('productName', e.target.value)}
                    placeholder="Search or enter product name..."
                    list="pn-draft" />
                  <datalist id="pn-draft">
                    {products.map(p => <option key={p.id} value={p.productName} />)}
                  </datalist>
                </div>

                {form.billType === 'GST' && (
                  <div className="pm-item-field pm-field-sm">
                    <label className="pm-item-label">HSN CODE</label>
                    <input className="ms-input m-0"
                      value={draftItem.hsnCode}
                      onChange={e => handleDraftChange('hsnCode', e.target.value)}
                      placeholder="e.g. 8517" />
                  </div>
                )}

                <div className="pm-item-field pm-field-grow">
                  <label className="pm-item-label">PRODUCT CATEGORY</label>
                  <input className="ms-input m-0"
                    value={draftItem.productCategory}
                    onChange={e => handleDraftChange('productCategory', e.target.value)}
                    placeholder="Product Category"
                  />
                </div>
              </div>


              {/* Row 3: Brand + Model + color + QTY*/}
              <div className="pm-item-row">
                <div className="pm-item-field pm-field-md">
                  <label className="pm-item-label">BRAND</label>
                  <input className="ms-input m-0"
                    value={draftItem.brand}
                    onChange={e => handleDraftChange('brand', e.target.value)}
                    placeholder="Brand..." />
                </div>
                <div className="pm-item-field pm-field-md">
                  <label className="pm-item-label">MODEL</label>
                  <input className="ms-input m-0"
                    value={draftItem.model}
                    onChange={e => handleDraftChange('model', e.target.value)}
                    placeholder="Model / Storage..." />
                </div>
                <div className="pm-item-field pm-field-sm">
                  <label className="pm-item-label">COLOR</label>
                  <input className="ms-input m-0"
                    value={draftItem.color}
                    onChange={e => handleDraftChange('color', e.target.value)}
                    placeholder="Color..." />
                </div>
                <div className="pm-item-field pm-field-xs">
                  <label className="pm-item-label">QTY</label>
                  <input className="ms-input m-0" type="number" min="1"
                    value={draftItem.qty}
                    onChange={e => handleDraftChange('qty', e.target.value)} />
                </div>
              </div>

              {/* Row 4: Purchase Rate + Disc + CGST + SGST + IGST (tax fields hidden for Non-GST) */}
              <div className="pm-item-row">

                <div className="pm-item-field pm-field-md">
                  <label className="pm-item-label">PURCHASE RATE (NOT INCL. TAX ₹)</label>
                  <input className="ms-input m-0 pm-rate-input" type="number"
                    value={draftItem.purchaseRate}
                    onChange={e => handleDraftChange('purchaseRate', e.target.value)}
                    placeholder="0.00" />
                </div>
                <div className="pm-item-field pm-field-xs">
                  <label className="pm-item-label">DISC %</label>
                  <input className="ms-input m-0" type="number" min="0" max="100"
                    value={draftItem.discountPercent}
                    onChange={e => handleDraftChange('discountPercent', e.target.value)} />
                </div>
                <div className="pm-item-field pm-field-sm">
                  <label className="pm-item-label">DISC AMOUNT ₹</label>
                  <input className="ms-input m-0" type="number" min="0"
                    value={draftItem.discountAmountsing}
                    onChange={e => handleDraftChange('discountAmountsing', e.target.value)} />
                </div>

                {form.billType === 'GST' && (
                  <>
                    <div className="pm-item-field pm-field-xs">
                      <label className="pm-item-label">CGST %</label>
                      <input className="ms-input m-0" type="number" min="0"
                        value={draftItem.cgstPercent}
                        onChange={e => handleDraftChange('cgstPercent', e.target.value)} />
                    </div>
                    <div className="pm-item-field pm-field-sm">
                      <label className="pm-item-label">CGST AMOUNT ₹ </label>
                      <input className="ms-input m-0 ms-input-disabled" type="text"
                        value={fmt(draftItem.cgstAmountsig)} readOnly />
                    </div>
                    <div className="pm-item-field pm-field-xs">
                      <label className="pm-item-label">SGST %</label>
                      <input className="ms-input m-0" type="number" min="0"
                        value={draftItem.sgstPercent}
                        onChange={e => handleDraftChange('sgstPercent', e.target.value)} />
                    </div>
                    <div className="pm-item-field pm-field-sm">
                      <label className="pm-item-label">SGST AMOUNT ₹ </label>
                      <input className="ms-input m-0 ms-input-disabled" type="text"
                        value={fmt(draftItem.sgstAmountsig)} readOnly />
                    </div>
                    <div className="pm-item-field pm-field-xs">
                      <label className="pm-item-label">IGST %</label>
                      <input className="ms-input m-0" type="number" min="0"
                        value={draftItem.igstPercent}
                        onChange={e => handleDraftChange('igstPercent', e.target.value)} />
                    </div>
                    <div className="pm-item-field pm-field-sm">
                      <label className="pm-item-label">IGST AMOUNT ₹</label>
                      <input className="ms-input m-0 ms-input-disabled" type="text"
                        value={fmt(draftItem.igstAmountsig)} readOnly />
                    </div>
                  </>
                )}

              </div>

              {/* Row 6: PURCHASERATEWITH TAX + DP + Sale Price + Sales GST + saleprfit percent */}
              <div className="pm-item-row">
                <div className="pm-item-field pm-field-md">
                  <label className="pm-item-label">PURCHASE RATE (INCL. TAX ₹)</label>
                  <div className="pm-amount-value pm-val-net">{fmt(draftItem.purchaseRateInclTax)} </div>

                </div>
                <div className="pm-item-field pm-field-md">
                  <label className="pm-item-label">DP AMOUNT ₹</label>
                  <div className="pm-amount-value pm-val-net">{fmt(draftItem.purchaseRateInclTax)} </div>
                </div>
                <div className="pm-item-field pm-field-md">
                  <label className="pm-item-label">SALE PRICE (INCL. TAX ₹)</label>
                  <input className="ms-input m-0 pm-sale-input" type="number"
                    value={draftItem.salePrice}
                    onChange={e => handleDraftChange('salePrice', e.target.value)} />
                </div>
                <div className="pm-item-field pm-field-xs">
                  <label className="pm-item-label">SALES GST %</label>
                  <div className="ms-input m-0">{fmt(draftItem.salesGstPercent) || 0.00}%
                  </div>
                </div>

                <div className="pm-item-field pm-field-sm">
                  <label className="pm-item-label">PROFIT %</label>
                  <div className="ms-input m-0">{fmt(draftItem.profitPercent) || "0.00"}%
                  </div>
                </div>

                <div className="pm-item-field pm-field-md">
                  <label className="pm-item-label">PROFIT AMOUNT ₹</label>
                  <div className="ms-input m-0">{fmt(draftItem.profitAmount) || 0.0}
                  </div>
                </div>

              </div>

              {/* Row 7: IMEI / Serial No */}
              <div className="pm-item-row">
                <div className="pm-item-field pm-field-grow">
                  <label className="pm-item-label">SELECT TYPE</label>
                  <div className="pm-scan-wrap">
                    <select
                      className="ms-select"
                      value={draftItem.trackingType}
                      onChange={(e) => handleDraftChange("trackingType", e.target.value)}
                    >
                      <option value="IMEI">IMEI</option>
                      <option value="SERIAL">SERIAL NUMBER</option>
                      <option value="NONE">NONE</option>
                    </select>

                    <input className="ms-input m-0"
                      ref={imeiRef}
                      value={draftItem.trackingNumber}
                      onChange={e => handleDraftChange('trackingNumber', e.target.value)}
                      placeholder={
                        draftItem.trackingType === "IMEI"
                          ? "Scan or enter IMEI..."
                          : draftItem.trackingType === "SERIAL"
                            ? "Scan or enter Serial Number..."
                            : "No Tracking Required"
                      }
                      disabled={draftItem.trackingType === "NONE"} />

                    <button className="pm-scan-btn" title="Click then Scan"
                      onClick={() => imeiRef.current?.focus()}>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="3" width="18" height="18" rx="2" />
                        <line x1="9" y1="3" x2="9" y2="21" /><line x1="15" y1="3" x2="15" y2="21" />
                        <line x1="3" y1="9" x2="21" y2="9" />
                      </svg>
                      SCAN
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>


        {/* ── Item List (compact summary table) ─── */}
        <div className="ms-table-card mt-16">
          <div className="ms-table-header">
            <span className="ms-table-title">Item List ({items.length})</span>
          </div>
          <div className="ms-table-wrap">
            <table className="ms-table">
              <thead>
                <tr>
                  {['Sr.', 'IMEI / SerialNo', 'Product Name', 'Model', 'Brand', 'Colour', 'Qty',
                    'Purchase Rate', 'Discount (%)', 'Discount (₹)', 'CGST (₹)', 'SGST (₹)', 'IGST (₹)',
                    'Sale Price', 'GST %', 'Amount (₹)', 'Action'].map(h => (
                      <th key={h} className="ms-th">{h}</th>
                    ))}
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr><td colSpan={17} className="ms-empty">No items added</td></tr>
                ) : items.map((item, idx) => (
                  <tr key={idx} className="ms-tr">
                    <td className="ms-td">{idx + 1}</td>
                    <td className="ms-td">
                      {item.trackingType !== 'NONE' && item.trackingNumber
                        ? item.trackingNumber
                        : (item.barcode || '—')}
                    </td>
                    <td className="ms-td">{item.productName || '—'}</td>
                    <td className="ms-td">{item.model || '—'}</td>
                    <td className="ms-td">{item.brand || '—'}</td>
                    <td className="ms-td">{item.color || '—'}</td>
                    <td className="ms-td pm-center">{item.qty || 0}</td>
                    <td className="ms-td pm-amount">{fmt(item.purchaseRate || 0)}</td>
                    <td className="ms-td pm-center">{item.discountPercent || 0}</td>
                    <td className="ms-td pm-amount">{fmt(item.discountAmountsing || 0)}</td>
                    <td className="ms-td pm-amount">{form.billType === 'GST' ? fmt(item.cgstAmountsig || 0) : '—'}</td>
                    <td className="ms-td pm-amount">{form.billType === 'GST' ? fmt(item.sgstAmountsig || 0) : '—'}</td>
                    <td className="ms-td pm-amount">{form.billType === 'GST' ? fmt(item.igstAmountsig || 0) : '—'}</td>
                    <td className="ms-td pm-amount">{fmt(item.salePrice || 0)}</td>
                    <td className="ms-td pm-center">{form.billType === 'GST' ? `${item.salesGstPercent || 0}%` : '—'}</td>
                    <td className="ms-td pm-amount" style={{ fontWeight: 700 }}>{fmt(item.amount || 0)}</td>
                    <td className="ms-td pm-center">
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'center' }}>
                        <button
                          title="Edit item"
                          onClick={() => editItem(idx)}
                          style={{
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            width: 26, height: 26, padding: 0, borderRadius: 6,
                            border: '1px solid #c7d2fe', background: '#eef2ff', color: '#4338ca',
                            cursor: 'pointer',
                          }}>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
                        </button>
                        <button
                          title="Delete item"
                          disabled={items.length <= 1}
                          onClick={() => removeItem(idx)}
                          style={{
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            width: 26, height: 26, padding: 0, borderRadius: 6,
                            border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626',
                            cursor: items.length <= 1 ? 'not-allowed' : 'pointer',
                            opacity: items.length <= 1 ? 0.5 : 1,
                          }}>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /></svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>


        {/* ── Amount Details (auto-computed) ────── */}
        <div className="ms-form- mt-16">
          <div className="pm-section-label">AMOUNT DETAILS</div>
          <div className="pm-amount-grid">
            <div className="pm-amount-field">
              <label className="pm-amount-label">GROSS AMOUNT</label>
              <div className="pm-amount-value">₹{fmt(grossAmount)}</div>
            </div>
            <div className="pm-amount-field">
              <label className="pm-amount-label">TOTAL DISCOUNT</label>
              <div className="pm-amount-value pm-val-discount">−₹{fmt(totalDiscount)}</div>
            </div>
            <div className="pm-amount-field">
              <label className="pm-amount-label">CGST</label>
              <div className="pm-amount-value">₹{fmt(form.billType === 'GST' ? totalCgst : 0)}</div>
            </div>
            <div className="pm-amount-field">
              <label className="pm-amount-label">SGST</label>
              <div className="pm-amount-value">₹{fmt(form.billType === 'GST' ? totalSgst : 0)}</div>
            </div>
            <div className="pm-amount-field">
              <label className="pm-amount-label">IGST</label>
              <div className="pm-amount-value">₹{fmt(form.billType === 'GST' ? totalIgst : 0)}</div>
            </div>
            <div className="pm-amount-field">
              <label className="pm-amount-label">OTHER CHARGES</label>
              <input className="ms-input m-0" name="otherCharges" type="number"
                value={form.otherCharges} onChange={handleChange} placeholder="0.00" />
            </div>
            <div className="pm-amount-field pm-net-field">
              <label className="pm-amount-label">NET AMOUNT</label>
              <div className="pm-amount-value pm-val-net">
                ₹{fmt(form.billType === 'GST' ? netAmount : grossAmount - totalDiscount + otherCharges)}
              </div>
            </div>
          </div>
        </div>

        {/* ── Action Bar ────────────────────────── */}
        <div className="ms-action-bar">
          <div className="ms-action-left">
            <button className="ms-btn ms-btn-add" onClick={handleCreate} disabled={loading || !!selected}><span>+</span> CREATE</button>
            <button className="ms-btn ms-btn-delete" onClick={handleDelete} disabled={loading || !selected}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /></svg>
              DELETE
            </button>
            <button className="ms-btn ms-btn-clear" onClick={handleClear}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" /></svg>
              CLEAR
            </button>
          </div>
          <div className="ms-action-right">
            <button className="ms-btn ms-btn-save" onClick={handleSave} disabled={loading || !selected}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" /><polyline points="17 21 17 13 7 13 7 21" /><polyline points="7 3 7 8 15 8" /></svg>
              SAVE
            </button>
            <button className="ms-btn ms-btn-back" onClick={() => navigate('/purchase/all')}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="19" y1="12" x2="5" y2="12" /><polyline points="12 19 5 12 12 5" /></svg>
              BACK
            </button>
          </div>
        </div>

      </div>
      {showSupplierModal && (
        <AddSupplierModal
          onClose={() => setShowSupplierModal(false)}
          onCreated={handleSupplierCreated}
        />
      )}

    </PurchaseLayout>
  );
}



/* src/pages/PurchaseMaster.css */

.pm-section-label {
  font-size: 10px;
  color: var(--text-muted);
  letter-spacing: 0.12em;
  text-transform: uppercase;
  font-weight: 600;
  margin-bottom: 14px;
}

/* ── Field widths ─────────────────────── */
.pm-field-narrow { max-width: 150px; }

/* Bill Type toggle needs a touch more room than a plain narrow field
   so "GST Bill" / "Non-GST Bill" stay on one line each. */
.pm-billtype-field { max-width: 220px; min-width: 200px; }

/* ── Items meta ───────────────────────── */
.mt-16 { margin-top: 16px; }

.pm-items-meta {
  font-size: 11px;
  font-weight: 400;
  color: var(--text-muted);
  margin-left: 10px;
}

.pm-add-item-btn {
  padding: 6px 14px;
  font-size: 11px;
}

/* ── Item Cards ──────────────────────────── */
.pm-items-list {
  padding: 12px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.pm-item-card {
  background: rgba(255,255,255,0.03);
  border: 1px solid var(--border-color, #1e2d3d);
  border-radius: 8px;
  padding: 14px 16px;
}

.pm-item-card-header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 14px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--border-color, #1e2d3d);
}

.pm-item-card-title {
  font-size: 12px;
  font-weight: 700;
  color: #38bdf8;
  letter-spacing: 0.05em;
  flex: 1;
}

.pm-item-card-amount {
  font-size: 12px;
  color: var(--text-muted);
}

.pm-item-card-amount strong {
  color: #4ade80;
  font-weight: 700;
}

/* ── Item row / field ────────────────────── */
.pm-item-row {
  display: flex;
  gap: 10px;
  margin-bottom: 10px;
  flex-wrap: wrap;
  align-items: flex-end;
}

.pm-item-row:last-child { margin-bottom: 0; }

.pm-item-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pm-item-label {
  font-size: 9px;
  font-weight: 700;
  color: var(--text-muted);
  letter-spacing: 0.1em;
  text-transform: uppercase;
  white-space: nowrap;
}

/* Field size variants */
.pm-field-xs   { min-width: 78px;  width: 90px;  }
.pm-field-sm   { min-width: 110px; width: 130px; }
.pm-field-md   { min-width: 150px; width: 190px; }
.pm-field-grow { flex: 1; min-width: 180px; }

/* ── Scan wrap / button ──────────────────── */
.pm-scan-wrap {
  display: flex;
  gap: 6px;
  align-items: stretch;
}

.pm-scan-wrap .ms-input { flex: 1; }

.pm-scan-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 0 10px;
  background: rgba(30, 58, 95, 0.8);
  border: 1px solid #2563eb;
  border-radius: 6px;
  color: #60a5fa;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.05em;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s, color 0.15s;
  height: 34px;
}

.pm-scan-btn:hover {
  background: #1d4ed8;
  color: #fff;
}

/* ── Rate / Sale price inputs ────────────── */
.pm-rate-input {
  border-color: #4f46e5 !important;
  font-weight: 600;
}

.pm-sale-input {
  border-color: #059669 !important;
  font-weight: 600;
  color: #4ade80;
}
.pm-scan-wrap .ms-select {
    width: 130px;
    min-width: 150px;
    flex: 0 0 130px;
}

.pm-scan-wrap .ms-input {
    flex: 1;
    min-width: 0;
}

/* ── Remove button ───────────────────────── */
.pm-remove-btn {
  background: none;
  border: none;
  color: #f87171;
  cursor: pointer;
  font-size: 15px;
  padding: 4px 7px;
  border-radius: 4px;
  transition: background 0.15s;
  line-height: 1;
}

.pm-remove-btn:hover {
  background: rgba(248, 113, 113, 0.12);
}

/* ── Amount Details grid ─────────────────── */
.pm-amount-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  align-items: flex-end;
}

.pm-amount-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 130px;
}

.pm-amount-label {
  font-size: 9px;
  font-weight: 700;
  color: var(--text-muted);
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.pm-amount-value {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary, #e2e8f0);
  padding: 6px 10px;
  background: rgba(255,255,255,0.03);
  border: 1px solid var(--border-color, #1e2d3d);
  border-radius: 6px;
  min-height: 34px;
  display: flex;
  align-items: center;
}

.pm-val-discount { color: #f87171; }

.pm-net-field { flex: 1; min-width: 200px; }

.pm-val-net {
  font-size: 18px;
  font-weight: 800;
  color: #0891b2;
  border-color: #0891b2 !important;
}

/* ── Search row ───────────────────────── */
.pm-search-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.pm-search-input { width: 220px; }
.pm-id-input     { width: 80px; }

.pm-divider {
  color: var(--border-color);
  font-size: 18px;
  line-height: 1;
  user-select: none;
}

/* ── Table cells ──────────────────────── */
.pm-pur-no  { font-weight: 700; color: #38bdf8; }
.pm-center  { text-align: center; }
.pm-amount  { font-weight: 600; }
.pm-sr      { width: 28px; color: var(--text-muted); font-size: 11px; }

/* ── Status badges ────────────────────── */
.pm-badge-saved {
  background: #1e3a5f;
  color: #60a5fa;
  padding: 3px 8px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.05em;
}

.pm-badge-draft {
  background: #2a2a1a;
  color: #facc15;
  padding: 3px 8px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.05em;
}

.pm-badge-cancelled {
  background: #3a1a1a;
  color: #f87171;
  padding: 3px 8px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.05em;
}


/* ═══════════════════════════════════════════════════════════════════════
   COMPACT SINGLE-PAGE PURCHASE ENTRY
   Keeps the existing JSX/business logic unchanged.
   Optimized for desktop ERP screens so header + item entry + totals +
   actions fit in one working page with minimal vertical scrolling.
   ═══════════════════════════════════════════════════════════════════════ */

@media screen and (min-width: 1100px) {

  /* Header */
  .ms-page-header {
    margin-bottom: 10px !important;
  }

  .ms-page-title {
    margin-bottom: 2px !important;
  }

  .ms-page-subtitle {
    margin-top: 0 !important;
  }

  /* Purchase header */
  .ms-form-card {
    padding: 12px 14px !important;
    margin-bottom: 8px !important;
  }

  .ms-form-card .ms-row {
    gap: 8px !important;
    margin-bottom: 8px !important;
  }

  .ms-form-card .ms-field {
    gap: 3px !important;
  }

  .ms-form-card .ms-label {
    font-size: 9px !important;
    margin-bottom: 0 !important;
  }

  .ms-form-card .ms-input,
  .ms-form-card .ms-select {
    height: 30px !important;
    min-height: 30px !important;
    padding: 4px 8px !important;
    font-size: 11px !important;
  }

  /* Bill Type toggle now sits as its own field in the header row —
     match its height to the other 30px inputs so the row stays flush. */
  .pm-idtype-toggle {
    gap: 6px !important;
  }

  .pm-idtype-toggle .ms-btn {
    height: 30px !important;
    padding: 0 10px !important;
    font-size: 10px !important;
    white-space: nowrap;
  }

  .pm-section-label {
    margin-bottom: 8px !important;
    font-size: 9px !important;
  }

  /* Item section */
  .ms-table-card.mt-16 {
    margin-top: 8px !important;
  }

  .ms-table-header {
    min-height: 36px !important;
    padding: 7px 12px !important;
  }

  .pm-items-list {
    padding: 8px 10px 10px !important;
    gap: 6px !important;
  }

  .pm-item-card {
    padding: 9px 10px !important;
    border-radius: 7px !important;
  }

  .pm-item-card-header {
    margin-bottom: 7px !important;
    padding-bottom: 6px !important;
  }

  .pm-item-row {
    display: grid !important;
    grid-template-columns: repeat(12, minmax(0, 1fr)) !important;
    gap: 6px !important;
    margin-bottom: 6px !important;
    align-items: end !important;
    flex-wrap: nowrap !important;
  }

  .pm-item-field {
    min-width: 0 !important;
    width: auto !important;
    max-width: none !important;
    gap: 3px !important;
  }

  /* Existing field-size classes become grid-friendly. */
  .pm-field-xs,
  .pm-field-sm,
  .pm-field-md,
  .pm-field-grow {
    min-width: 0 !important;
    width: auto !important;
    max-width: none !important;
  }

  .pm-field-xs   { grid-column: span 1 !important; }
  .pm-field-sm   { grid-column: span 2 !important; }
  .pm-field-md   { grid-column: span 2 !important; }
  .pm-field-grow { grid-column: span 3 !important; }

  .pm-item-label {
    font-size: 8px !important;
    letter-spacing: .07em !important;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .pm-item-field .ms-input,
  .pm-item-field .ms-select {
    width: 100% !important;
    min-width: 0 !important;
    height: 30px !important;
    min-height: 30px !important;
    padding: 4px 7px !important;
    font-size: 10.5px !important;
    box-sizing: border-box !important;
  }

  .pm-scan-wrap {
    width: 100% !important;
    min-width: 0 !important;
    gap: 4px !important;
  }

  .pm-scan-wrap .ms-select {
    width: 82px !important;
    min-width: 82px !important;
    flex: 0 0 82px !important;
  }

  .pm-scan-wrap .ms-input {
    min-width: 0 !important;
  }

  .pm-scan-btn {
    height: 30px !important;
    padding: 0 7px !important;
    font-size: 9px !important;
  }

  .pm-amount-value {
    min-height: 30px !important;
    height: 30px !important;
    padding: 5px 7px !important;
    font-size: 11px !important;
    box-sizing: border-box !important;
  }

  /* Keep calculated fields compact. */
  .pm-item-field .pm-val-net {
    font-size: 11px !important;
    font-weight: 700 !important;
  }

  /* Make the item summary table compact enough to remain useful without
     consuming most of the screen height. */
  .pm-items-list + .ms-table-wrap {
    max-height: 190px !important;
    overflow: auto !important;
  }

  .ms-table-wrap {
    max-height: 190px;
    overflow: auto;
  }

  .ms-table .ms-th,
  .ms-table .ms-td {
    padding: 5px 6px !important;
    font-size: 10px !important;
    white-space: nowrap;
  }

  /* Amount section */
  .ms-form-.mt-16 {
    margin-top: 8px !important;
  }

  .pm-amount-grid {
    gap: 8px !important;
  }

  .pm-amount-field {
    min-width: 105px !important;
    gap: 3px !important;
  }

  .pm-amount-label {
    font-size: 8px !important;
  }

  .pm-amount-field .ms-input {
    height: 30px !important;
    min-height: 30px !important;
    padding: 4px 7px !important;
    font-size: 11px !important;
  }

  .pm-net-field {
    min-width: 150px !important;
  }

  .pm-val-net {
    font-size: 15px !important;
  }

  /* Bottom actions */
  .ms-action-bar {
    margin-top: 8px !important;
    padding: 8px 0 !important;
  }

  /* Reduce empty vertical space in the page. */
  .mt-16 {
    margin-top: 8px !important;
  }
}

/* 1366px+ screens: slightly tighter columns so the complete item form
   remains visible without horizontal scrolling. */
@media screen and (min-width: 1366px) {
  .pm-field-xs   { grid-column: span 1 !important; }
  .pm-field-sm   { grid-column: span 2 !important; }
  .pm-field-md   { grid-column: span 2 !important; }
  .pm-field-grow { grid-column: span 3 !important; }

  .pm-item-field .ms-input,
  .pm-item-field .ms-select {
    font-size: 10px !important;
  }
}

/* Below desktop width, return to the original flexible/wrapping layout. */
@media screen and (max-width: 1099px) {
  .pm-item-row {
    display: flex;
    flex-wrap: wrap;
  }
}

/* ═══════════════════════════════════════════
   PRINT STYLES
   ═══════════════════════════════════════════ */

/* Hidden on screen */
.pm-print-only { display: none; }

.pm-idtype-toggle{
    display: flex;
    align-items: center;
    gap: 10px;
  }


  .pm-idtype-toggle .ms-btn {
    padding: 8px 16px;
    border: 1px solid #334155;
    background: #1e293b;
    color: #cbd5e1;
    align-items: center;
    
    border-radius: 6px;
    cursor: pointer;
    transition: all 0.2s ease;
}

.pm-idtype-toggle .ms-btn:hover {
    background: #334155;
}

/* Selected button */
.pm-idtype-active {
    background: #2563eb !important;
    color: #fff !important;
    border-color: #2563eb !important;
    box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.3);
}

@media print {
  /* margin:0 kills browser-generated page title & URL lines */
  @page { size: A4 portrait; margin: 0; }

  /* ── Force white background on every dark container ── */
  html, body, #root,
  .app-shell, .app-content,
  .ml-shell,  .ml-content {
    background: #fff !important;
    color: #111 !important;
  }

  /* Force colour printing of backgrounds */
  * { print-color-adjust: exact !important; -webkit-print-color-adjust: exact !important; }

  /* ── Hide all screen chrome ── */
  .app-navbar,
  .app-footer,
  .ml-sidebar,
  .ms-page,
  .ms-toast   { display: none !important; }

  /* ── Flatten flex layout so nothing offsets the print area ── */
  .app-shell,
  .app-content,
  .ml-shell,
  .ml-content {
    display: block !important;
    min-height: 0 !important;
    height: auto !important;
    overflow: visible !important;
    padding: 0 !important;
    margin:  0 !important;
    width: 100% !important;
  }

  /* ── Print container: provides the real page margins ── */
  .pm-print-only {
    display: block !important;
    width: 210mm;
    box-sizing: border-box;
    padding: 10mm 9mm 8mm;   /* usable content: 192mm wide */
    background: #fff;
    color: #111;
    font-family: 'Segoe UI', Arial, sans-serif;
    font-size: 8.5pt;
  }

  /* ── Page header ── */
  .pm-ph-row {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    margin-bottom: 5px;
  }

  .pm-ph-company {
    font-size: 18pt;
    font-weight: 900;
    color: #1e3a5f;
    letter-spacing: -0.02em;
    line-height: 1;
  }

  .pm-ph-tagline {
    font-size: 7pt;
    color: #64748b;
    margin-top: 2px;
  }

  .pm-ph-right { text-align: right; }

  .pm-ph-title {
    font-size: 12pt;
    font-weight: 800;
    color: #0f172a;
    letter-spacing: 0.08em;
  }

  .pm-ph-meta {
    font-size: 7pt;
    color: #64748b;
    margin-top: 2px;
  }

  .pm-ph-filter { color: #2563eb; font-weight: 600; }

  .pm-ph-rule {
    border: none;
    border-top: 2px solid #1e3a5f;
    margin: 5px 0 7px;
  }

  /* ── Summary strip ── */
  .pm-ps-strip {
    display: flex;
    gap: 0;
    border: 1px solid #cbd5e1;
    border-radius: 4px;
    overflow: hidden;
    margin-bottom: 8px;
  }

  .pm-ps-cell {
    flex: 1;
    padding: 5px 6px;
    border-right: 1px solid #cbd5e1;
    background: #f8fafc;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .pm-ps-cell:last-child { border-right: none; }

  .pm-ps-net {
    background: #eff6ff;
    border-left: 2px solid #2563eb;
  }

  .pm-ps-label {
    font-size: 5.5pt;
    font-weight: 700;
    color: #64748b;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .pm-ps-value {
    font-size: 9pt;
    font-weight: 800;
    color: #0f172a;
  }

  .pm-ps-money    { color: #1e3a5f; }
  .pm-ps-discount { color: #dc2626; }

  /* ── Data table ── */
  .pm-pt {
    width: 100%;
    border-collapse: collapse;
    font-size: 6.5pt;          /* small enough to fit 14 cols on A4 portrait */
    margin-bottom: 7px;
    table-layout: fixed;       /* honours col widths strictly */
  }

  /* Column widths — must sum to ≤192mm (usable content width) */
  .pm-pt col.col-sr      { width: 5mm;  }
  .pm-pt col.col-purno   { width: 16mm; }
  .pm-pt col.col-type    { width: 10mm; }
  .pm-pt col.col-invno   { width: 16mm; }
  .pm-pt col.col-invdate { width: 15mm; }
  .pm-pt col.col-supp    { width: 18mm; }
  .pm-pt col.col-items   { width: 8mm;  }
  .pm-pt col.col-qty     { width: 8mm;  }
  .pm-pt col.col-gross   { width: 18mm; }
  .pm-pt col.col-disc    { width: 15mm; }
  .pm-pt col.col-cgst    { width: 15mm; }
  .pm-pt col.col-sgst    { width: 15mm; }
  .pm-pt col.col-net     { width: 18mm; }
  .pm-pt col.col-status  { width: 11mm; }
  /* total: 5+16+10+16+15+18+8+8+18+15+15+15+18+11 = 188mm ✓ */

  .pm-pt-th {
    background: #1e3a5f;
    color: #fff;
    font-weight: 700;
    font-size: 5.5pt;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    padding: 4px 3px;
    border: 1px solid #1e3a5f;
    overflow: hidden;
    word-break: break-word;
  }

  .pm-pt-td {
    padding: 3px 3px;
    border: 1px solid #e2e8f0;
    vertical-align: middle;
    color: #1e293b;
    overflow: hidden;
    word-break: break-word;
  }

  tr.pm-pt-alt .pm-pt-td { background: #f1f5f9; }

  .pm-pt-total .pm-pt-td {
    background: #dbeafe;
    font-weight: 700;
    font-size: 7pt;
    border-color: #93c5fd;
    color: #1e3a5f;
  }

  /* Alignment helpers */
  .pm-pt-sr   { text-align: center; color: #64748b; }
  .pm-pt-c    { text-align: center; }
  .pm-pt-r    { text-align: right; font-variant-numeric: tabular-nums; }
  .pm-pt-bold { font-weight: 700; }
  .pm-pt-blue { color: #1d4ed8; }
  .pm-pt-disc { color: #dc2626; }

  .pm-pt-badge {
    display: inline-block;
    padding: 1px 3px;
    border-radius: 2px;
    font-size: 5pt;
    font-weight: 700;
    background: #dbeafe;
    color: #1e3a5f;
    border: 1px solid #93c5fd;
  }

  /* ── Footer ── */
  .pm-pf-row {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    border-top: 1px solid #cbd5e1;
    padding-top: 5px;
    font-size: 6.5pt;
    color: #64748b;
  }

  .pm-pf-sig {
    font-size: 7pt;
    font-weight: 600;
    color: #374151;
    border-top: 1px solid #374151;
    padding-top: 14px;
    text-align: center;
    min-width: 100px;
  }
  
}
