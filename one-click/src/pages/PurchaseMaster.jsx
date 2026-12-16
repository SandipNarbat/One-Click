// src/pages/Purchasemaster.jsx
import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { purchaseAPI, supplierAPI, productAPI } from '../api/axios';
import { readDraft, saveDraft, clearDraft } from '../hooks/useDraft';
import PurchaseLayout from '../components/PurchaseLayout';
import AddSupplierModal from '../components/AddSupplierModal';
import useDialog from '../hooks/useDialog';
import '../styles/masterStyles.css';
import './PurchaseMaster.css';

const EMPTY_FORM = {
  type: '',
  billType: 'GST',
  invoiceNo: '',
  invoiceDate: new Date().toLocaleDateString('en-CA'),
  receivedDate: new Date().toLocaleDateString('en-CA'),
  supplierId: '',
  otherCharges: '0',
  remarks: '',
};

const DRAFT_KEY = 'purchase-master';

// IMEIs/serials on a line. Older saved drafts kept only one number in
// trackingNumber, so fall back to that.
const imeisOf = (it) => (it.trackingType === 'NONE'
  ? []
  : Array.isArray(it.imeiList) ? it.imeiList : (it.trackingNumber ? [it.trackingNumber] : []));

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
  trackingNumber: "",   // what is being typed / scanned right now
  imeiList: [],         // every IMEI/serial on this line — qty follows its length
  lockedImeis: [],      // already sold/returned (only when editing a saved bill) — can't be removed
  returnedQty: 0,       // units already sent back on a purchase return
  origProductId: '',    // product this saved line had, to stop it being swapped once locked
  amount: '0',
});

// A saved line becomes partly fixed once a phone from it is sold or returned.
const isLockedLine = (it) => (it.lockedImeis?.length || 0) > 0 || Number(it.returnedQty || 0) > 0;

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
  const { askConfirm, dialog } = useDialog();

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
      updated.imeiList = [];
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
    if (field === 'trackingType' && draftItem.lockedImeis?.length) {
      return showToast('error', 'Tracking type can\'t change — phones from this line are already sold/returned');
    }
    setDraftItem(prev => computeItem(prev, field, value));
  };

  // ── Several IMEIs on one line ──
  // Each scan (scanners send Enter) or pasted list adds numbers to the line;
  // qty is set to the count so it can never disagree with the IMEIs.
  const addScannedNumbers = () => {
    const raw = String(draftItem.trackingNumber || '');
    const numbers = raw.split(/[\s,;]+/).map(x => x.trim()).filter(Boolean);
    if (numbers.length === 0) return;
    const isImei = draftItem.trackingType === 'IMEI';
    const bad = isImei ? numbers.find(n => !/^\d{15}$/.test(n)) : null;
    if (bad) return showToast('error', `"${bad}" is not a 15-digit IMEI`);

    const current = imeisOf(draftItem);
    const onOtherLines = new Set(items.filter((_, i) => i !== editingIndex).flatMap(imeisOf));
    const added = [];
    for (const n of numbers) {
      if (current.includes(n) || added.includes(n)) return showToast('error', `${n} is already scanned on this line`);
      if (onOtherLines.has(n)) return showToast('error', `${n} is already on another line of this bill`);
      added.push(n);
    }
    setDraftItem(prev => {
      const list = [...imeisOf(prev), ...added];
      return computeItem({ ...prev, imeiList: list, trackingNumber: '' }, 'qty', String(list.length));
    });
    imeiRef.current?.focus();
  };

  const removeScannedNumber = (n) => {
    if (draftItem.lockedImeis?.includes(n)) {
      return showToast('error', `${n} is already sold/returned — it stays on this bill`);
    }
    setDraftItem(prev => {
      const list = imeisOf(prev).filter(x => x !== n);
      return computeItem({ ...prev, imeiList: list }, 'qty', String(Math.max(list.length, 1)));
    });
  };

  const handleAddItem = () => {
    if (!draftItem.productName.trim()) return showToast('error', 'Enter a product name');
    if (!draftItem.purchaseRate) return showToast('error', 'Enter a purchase rate');
    if (isLockedLine(draftItem) && String(draftItem.productId || '') !== String(draftItem.origProductId || '')) {
      return showToast('error', 'Product can\'t be changed — phones from this line are already sold/returned');
    }
    if (Number(draftItem.qty) < Number(draftItem.returnedQty || 0)) {
      return showToast('error', `Qty can't go below ${draftItem.returnedQty} — already returned to the supplier`);
    }
    if (draftItem.trackingType !== 'NONE') {
      if (String(draftItem.trackingNumber || '').trim()) {
        return showToast('error', 'Press Enter (or Add) to add the number typed in the IMEI box first');
      }
      const n = imeisOf(draftItem).length;
      if (n === 0) return showToast('error', `Scan at least one ${draftItem.trackingType === 'IMEI' ? 'IMEI' : 'serial number'}, or set type to NONE`);
      if (n !== Number(draftItem.qty)) return showToast('error', `Qty is ${draftItem.qty} but ${n} number(s) are scanned`);
    }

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
    if (isLockedLine(items[idx])) {
      return showToast('error', `"${items[idx].productName}" can't be removed — phones from it are already sold/returned`);
    }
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
          id: it.id,
          lockedImeis: (it.imeis || []).filter(m => m.status && m.status !== 'available').map(m => m.trackingNumber),
          returnedQty: Number(it.returnedQty || 0),
          origProductId: String(it.productId || ''),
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
          trackingType: it.imeis?.length ? (it.imeis[0].trackingType || "IMEI") : "NONE",
          trackingNumber: "",
          imeiList: (it.imeis || []).map(m => m.trackingNumber),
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

  const handlePrintPurchase = () => {
    if (!selected) return showToast('error', 'Open a purchase invoice first');
    window.print();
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
    id: it.id || undefined,   // saved line → updated in place; no id → new line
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
    imeis: imeisOf(it).map(n => ({ trackingType: it.trackingType, trackingNumber: n })),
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
    const ok = await askConfirm({
      title: `Delete purchase ${selected.purchaseNo}?`,
      message: 'Its stock and IMEIs are removed, and the supplier ledger entry is reversed. This cannot be undone.',
      confirmText: 'Delete purchase',
      cancelText: 'Keep it',
      danger: true,
    });
    if (!ok) return;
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
      {dialog}
      {toast && (
        <div className={`ms-toast ms-toast-${toast.type}`}>{toast.msg}</div>
      )}

      <div className="ms-page pm-fit" ref={pageRef}>

        {/* ── Page Header ───────────────────────── */}
        <div className="ms-page-header">
          <div>
            <h1 className="ms-page-title">Purchase Entry</h1>
            <p className="ms-page-subtitle">
              {selected ? `Editing ${selected.purchaseNo}` : 'Create a new purchase entry'}
              {selected && items.some(isLockedLine) && (
                <span className="pm-lock-note"
                  title="You can still correct rates, invoice details and add or remove unsold items — sold IMEIs stay as they are.">
                  🔒 Some phones on this bill are sold — sold IMEIs can't be removed
                </span>
              )}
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

        {/* ── Purchase Header — 3-column card layout ──────────── */}
        <div className="pm-header-grid">

          {/* Purchase Details card */}
          <div className="ms-form-card pm-card">
            <div className="pm-section-label">PURCHASE DETAILS</div>
            <div className="pm-card-field-list">
              <div className="ms-field">
                <label className="ms-label">PURCHASE NO</label>
                <input className="ms-input ms-input-disabled"
                  value={selected ? selected.purchaseNo : 'AUTO'} readOnly />
              </div>
              <div className="ms-field">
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
          </div>

          {/* Supplier Details card */}
          <div className="ms-form-card pm-card">
            <div className="pm-section-label">SUPPLIER DETAILS</div>
            <div className="pm-card-field-list">
              <div className="ms-field">
                <label className="ms-label">SUPPLIER *</label>
                <select className="ms-select" name="supplierId" value={form.supplierId}
                  onChange={handleSupplierChange}>
                  <option value="">Select Supplier</option>
                  {suppliers.map(s => (
                    <option key={s.id} value={s.id}>{s.supplierId} — {s.supplierName}</option>
                  ))}

                  <option value={SUPPLIER_ADD_NEW}>+ Add New Supplier</option>
                </select>
              </div>
              <div className="ms-field">
                <label className="ms-label">GST</label>
                <input className="ms-input" value={selectedSupplier?.gstTin || "----"} readOnly />
              </div>
              <div className="ms-field">
                <label className="ms-label">BILL TYPE *</label>
                <div className="pm-idtype-toggle">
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
          </div>

          {/* Summary card — same computed totals as before, now shown
              as a running summary panel instead of a separate bottom
              section. Other Charges is still the one live input. */}
          <div className="ms-form-card pm-card pm-card-summary">
            <div className="pm-section-label">SUMMARY</div>
            <div className="pm-summary-list">
              <div className="pm-summary-row">
                <span className="pm-summary-label">Items Total</span>
                <span className="pm-summary-value">₹{fmt(grossAmount)}</span>
              </div>
              <div className="pm-summary-row">
                <span className="pm-summary-label">Discount</span>
                <span className="pm-summary-value pm-val-discount">−₹{fmt(totalDiscount)}</span>
              </div>
              <div className="pm-summary-row">
                <span className="pm-summary-label">CGST</span>
                <span className="pm-summary-value">₹{fmt(form.billType === 'GST' ? totalCgst : 0)}</span>
              </div>
              <div className="pm-summary-row">
                <span className="pm-summary-label">SGST</span>
                <span className="pm-summary-value">₹{fmt(form.billType === 'GST' ? totalSgst : 0)}</span>
              </div>
              <div className="pm-summary-row">
                <span className="pm-summary-label">IGST</span>
                <span className="pm-summary-value">₹{fmt(form.billType === 'GST' ? totalIgst : 0)}</span>
              </div>
              <div className="pm-summary-row pm-summary-row-input">
                <span className="pm-summary-label">Other Charges</span>
                <input className="ms-input m-0 pm-summary-input" name="otherCharges" type="number"
                  value={form.otherCharges} onChange={handleChange} placeholder="0.00" />
              </div>
              {/* <div className="pm-summary-row pm-summary-total">
                <span className="pm-summary-label">Grand Total</span>
                <span className="pm-summary-value pm-val-net">
                  ₹{fmt(form.billType === 'GST' ? netAmount : grossAmount - totalDiscount + otherCharges)}
                </span>
              </div> */}
            </div>
          </div>

        </div>

        {/* ── Purchase Items (single reusable entry form) ── */}
        <div className="ms-table-card mt-16">
          <div className="ms-table-header">
            <span className="ms-table-title">
              {editingIndex !== null ? `Editing Item #${editingIndex + 1}` : 'New Item'}
              <span className="pm-items-meta">
                Amount: <strong>₹{Number(draftItem.amount).toLocaleString('en-IN')}</strong> &nbsp;|&nbsp; Bill:&nbsp;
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
                  <input className={`ms-input m-0 ${draftItem.trackingType !== 'NONE' ? 'ms-input-disabled' : ''}`} type="number" min="1"
                    value={draftItem.qty}
                    readOnly={draftItem.trackingType !== 'NONE'}
                    title={draftItem.trackingType !== 'NONE' ? 'Set automatically from the number of IMEIs scanned' : undefined}
                    onChange={e => handleDraftChange('qty', e.target.value)} />
                </div>
                <div className="pm-item-field pm-field-track">
                  <label className="pm-item-label">IMEI / SERIAL — TYPE &amp; SCAN</label>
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
                      data-enter-action="custom"
                      value={draftItem.trackingNumber}
                      onChange={e => handleDraftChange('trackingNumber', e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addScannedNumbers(); } }}
                      placeholder={
                        draftItem.trackingType === "IMEI"
                          ? "Scan IMEI — Enter adds each (or paste a list)"
                          : draftItem.trackingType === "SERIAL"
                            ? "Scan serial no. — Enter adds each"
                            : "No Tracking Required"
                      }
                      disabled={draftItem.trackingType === "NONE"} />

                    <button type="button" className="pm-scan-btn" title="Add the typed number(s)"
                      disabled={draftItem.trackingType === "NONE"}
                      onClick={() => (String(draftItem.trackingNumber || '').trim() ? addScannedNumbers() : imeiRef.current?.focus())}>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="3" width="18" height="18" rx="2" />
                        <line x1="9" y1="3" x2="9" y2="21" /><line x1="15" y1="3" x2="15" y2="21" />
                        <line x1="3" y1="9" x2="21" y2="9" />
                      </svg>
                      {String(draftItem.trackingNumber || '').trim() ? 'ADD' : 'SCAN'}
                    </button>
                  </div>
                </div>
              </div>
              {draftItem.trackingType !== 'NONE' && imeisOf(draftItem).length > 0 && (
                <div className="pm-imei-list">
                  <span className="pm-imei-count">{imeisOf(draftItem).length} scanned</span>
                  {imeisOf(draftItem).map(n => (
                    draftItem.lockedImeis?.includes(n)
                      ? <span key={n} className="pm-imei-chip pm-imei-locked" title="Already sold/returned — stays on this bill">{n} 🔒</span>
                      : <span key={n} className="pm-imei-chip">
                          {n}
                          <button type="button" aria-label={`Remove ${n}`} onClick={() => removeScannedNumber(n)}>×</button>
                        </span>
                  ))}
                </div>
              )}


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

            </div>
          </div>
        </div>


        {/* ── Item List (compact summary table) ─── */}
        <div className="ms-table-card mt-16 pm-itemlist-card">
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
                      {imeisOf(item).length
                        ? <span title={imeisOf(item).join('\n')}>
                            {imeisOf(item)[0]}{imeisOf(item).length > 1 ? ` +${imeisOf(item).length - 1} more` : ''}
                            {item.lockedImeis?.length ? <span className="pm-sold-note"> · {item.lockedImeis.length} sold 🔒</span> : null}
                          </span>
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
            <button className="ms-btn pm-print-btn" onClick={handlePrintPurchase} disabled={loading || !selected} title="Print purchase invoice">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="6 9 6 2 18 2 18 9" />
                <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                <rect x="6" y="14" width="12" height="8" />
              </svg>
              PRINT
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

      {selected && (
        <div className="pm-print-only">
          <div className="pm-print-header">
            <div>
              <div className="pm-print-title">PURCHASE INVOICE</div>
              <div className="pm-print-subtitle">Purchase Entry</div>
            </div>
            <div className="pm-print-meta">
              <div><strong>Purchase No:</strong> {selected.purchaseNo || '—'}</div>
              <div><strong>Invoice No:</strong> {form.invoiceNo || '—'}</div>
              <div><strong>Invoice Date:</strong> {form.invoiceDate || '—'}</div>
              <div><strong>Received Date:</strong> {form.receivedDate || '—'}</div>
            </div>
          </div>

          <div className="pm-print-parties">
            <div className="pm-print-box">
              <div className="pm-print-box-title">SUPPLIER</div>
              <div className="pm-print-supplier-name">{selectedSupplier?.supplierName || '—'}</div>
              <div>GSTIN: {selectedSupplier?.gstTin || '—'}</div>
              <div>Supplier ID: {selectedSupplier?.supplierId || '—'}</div>
            </div>
            <div className="pm-print-box">
              <div className="pm-print-box-title">PURCHASE DETAILS</div>
              <div>Type: {form.type || '—'}</div>
              <div>Bill Type: {form.billType || '—'}</div>
              {form.remarks && <div>Remarks: {form.remarks}</div>}
            </div>
          </div>

          <table className="pm-print-table">
            <thead><tr>
              {['Sr.', 'IMEI / Serial', 'Product', 'Model', 'Brand', 'Qty', 'Rate', 'Disc.', 'CGST', 'SGST', 'IGST', 'Sale Price', 'Amount'].map(h => <th key={h}>{h}</th>)}
            </tr></thead>
            <tbody>
              {items.map((item, idx) => (
                <tr key={idx}>
                  <td>{idx + 1}</td>
                  <td>{imeisOf(item).length ? imeisOf(item).join(', ') : (item.barcode || '—')}</td>
                  <td>{item.productName || '—'}</td>
                  <td>{item.model || '—'}</td>
                  <td>{item.brand || '—'}</td>
                  <td className="pm-print-right">{item.qty || 0}</td>
                  <td className="pm-print-right">₹{fmt(item.purchaseRate || 0)}</td>
                  <td className="pm-print-right">₹{fmt(item.discountAmountsing || 0)}</td>
                  <td className="pm-print-right">{form.billType === 'GST' ? `₹${fmt(item.cgstAmountsig || 0)}` : '—'}</td>
                  <td className="pm-print-right">{form.billType === 'GST' ? `₹${fmt(item.sgstAmountsig || 0)}` : '—'}</td>
                  <td className="pm-print-right">{form.billType === 'GST' ? `₹${fmt(item.igstAmountsig || 0)}` : '—'}</td>
                  <td className="pm-print-right">₹{fmt(item.salePrice || 0)}</td>
                  <td className="pm-print-right pm-print-strong">₹{fmt(item.amount || 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="pm-print-summary">
            <div><strong>Total Items:</strong> {items.length}<br /><strong>Total Qty:</strong> {totalQty}</div>
            <div className="pm-print-summary-right">
              <div><span>Items Total</span><strong>₹{fmt(grossAmount)}</strong></div>
              <div><span>Discount</span><strong>₹{fmt(totalDiscount)}</strong></div>
              <div><span>CGST</span><strong>₹{fmt(form.billType === 'GST' ? totalCgst : 0)}</strong></div>
              <div><span>SGST</span><strong>₹{fmt(form.billType === 'GST' ? totalSgst : 0)}</strong></div>
              <div><span>IGST</span><strong>₹{fmt(form.billType === 'GST' ? totalIgst : 0)}</strong></div>
              <div><span>Other Charges</span><strong>₹{fmt(otherCharges)}</strong></div>
              <div className="pm-print-grand-total"><span>NET TOTAL</span><strong>₹{fmt(form.billType === 'GST' ? netAmount : grossAmount - totalDiscount + otherCharges)}</strong></div>
            </div>
          </div>
        </div>
      )}

    </PurchaseLayout>
  );
}