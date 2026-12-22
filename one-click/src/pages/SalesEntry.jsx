// src/pages/SalesEntry.jsx
import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { saleAPI, customerAPI, salesPersonAPI, productAPI } from '../api/axios';
import useDialog from '../hooks/useDialog';
import { readDraft, saveDraft, clearDraft } from '../hooks/useDraft';
import Saleslayout from '../components/Saleslayout';
import TaxInvoicePrint from '../components/TaxInvoicePrint';
import { useCompany } from '../components/CompanyContext';
import '../styles/masterStyles.css';
import './SalesEntry.css';
import { balanceTaxToTotal } from '../utils/gst';

// One value per mode — each <option> must have a UNIQUE value, or React
// saves a different mode than the one the user picked.
const PAYMENT_MODES = [
  { value: 'Cash',    label: 'Cash' },
  { value: 'UPI',     label: 'UPI' },
  { value: 'Card',    label: 'Card' },
  { value: 'Cheque',  label: 'Cheque' },
  { value: 'Finance', label: 'Finance (+ down payment)' },
  { value: 'Credit',  label: 'Credit (pay later)' },
];

// Mode-specific fields — cleared whenever the mode changes so a value typed
// under one mode (e.g. Finance's cash collected) never leaks into another.
const PAYMENT_DETAIL_FIELDS = {
  cashTendered: '', changeAmount: '',
  upiNumber: '', upiType: '', bankName: '',
  chequeNo: '', chequeDate: '', chequeBankName: '',
  cashCollected: '', financeAmt: '', financeName: '', emiType: '', docNo: '',
  dueDate: '',
};

// Local date — toISOString() is UTC and gives yesterday's date before 5:30 AM IST
const todayLocal = () => new Date().toLocaleDateString('en-CA');

// Same rules as the backend: strip spaces/dashes/+91/leading 0 → 10 digits
const normalizeMobile = (v) => {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
};
const isValidMobile = (m) => /^[6-9]\d{9}$/.test(m);
// Same as the backend: "Mr. AMAN  Gupta" → "aman gupta"
const normalizeName = (v) => String(v || '').toLowerCase()
  .replace(/[^a-z0-9\s]/g, ' ')
  .replace(/\b(mr|mrs|ms|miss|dr|shri|smt|kum)\b/g, ' ')
  .replace(/\s+/g, ' ').trim();

const EMPTY_FORM = {
  invoiceDate: todayLocal(),
  saleType: 'Retail',
  paymentType: 'Cash',
  taxJurisdiction: 'INTRA', // INTRA = CGST+SGST, INTER = IGST — set once per invoice
  priceList: 'Default',
  customerId: '',
  customerName: '',
  customerMobile: '',
  customerEmail: '',
  customerGstNo: '',
  salesPersonId: '',
  referenceNo: '',
  cashTendered: '',
  changeAmount: '',
  upiNumber: '',
  upiType: '',
  bankName: '',
  chequeNo: '',
  chequeDate: '',
  chequeBankName: '',
  cashCollected: '',
  financeAmt: '',
  financeName: '',
  emiType: '',
  docNo: '',
  orderNo: '',
  dueDate: '',
  transport: '',
  vehicleNo: '',
  lrAwbNo: '',
  ewayBillNo: '',
  deliveryAddress: '',
  notes: '',
};

const DRAFT_KEY = 'sales-entry';

const newItem = () => ({
  productId: '',
  barcode: '',
  itemName: '',
  brand: '',
  model: '',
  color: '',
  hsnCode: '',
  unit: 'Nos',
  qty: '1',
  price: '',
  discountPercent: '0',
  discountAmount: '0',
  applyScheme: false,
  schemeDiscountPercent: '0',
  taxType: 'GST',
  gstPercent: '18',
  cgstPercent: '9',
  cgstAmount: '0',
  sgstPercent: '9',
  sgstAmount: '0',
  igstPercent: '0',
  igstAmount: '0',
  trackingType: 'NONE',
  trackingNumber: '',
  amount: '0',
  purchasePrice: '',
  purchasePriceInclTax: ''
});
// console.log(item.model);


export default function SalesEntry() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [form, setForm] = useState(() => { const d = readDraft(DRAFT_KEY); return d?.form ? { ...EMPTY_FORM, ...d.form } : EMPTY_FORM; });
  const [items, setItems] = useState(() => { const d = readDraft(DRAFT_KEY); return d?.items?.length ? d.items : []; });
  const [draftItem, setDraftItem] = useState(() => { const d = readDraft(DRAFT_KEY); return d?.draftItem ? { ...newItem(), ...d.draftItem } : newItem(); });
  const [editingIndex, setEditingIndex] = useState(null);
  const [selectedItemIndex, setSelectedItemIndex] = useState(null);
  const [hasDraft] = useState(() => { const d = readDraft(DRAFT_KEY); return !!(d?.form && Object.values(d.form).some(v => v !== '' && v !== null)); });
  const [customers, setCustomers] = useState([]);
  const [salesPersons, setSalesPersons] = useState([]);
  const [products, setProducts] = useState([]);
  const [selected, setSelected] = useState(null);
  const { askConfirm, dialog } = useDialog();
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [openId, setOpenId] = useState('');
  const [otherOpen, setOtherOpen] = useState(false);
  const [stockInfo, setStockInfo] = useState(null);
  const [imeiConfirmed, setImeiConfirmed] = useState(false);
  const [scanValue, setScanValue] = useState('');
  const [scanSuggestions, setScanSuggestions] = useState([]);
  const [finalRateInput, setFinalRateInput] = useState('');
  const [showTaxInvoice, setShowTaxInvoice] = useState(false);

  const scanRef = useRef(null);
  const itemNameRef = useRef(null);
  const qtyRef = useRef(null);
  const rateRef = useRef(null);
  const discRef = useRef(null);
  const gstRef = useRef(null);
  const imeiRef = useRef(null);
  const openIdRef = useRef(null);
  const customerNameRef = useRef(null);
  const pageRef = useRef(null);

  const { company } = useCompany();   //COMPANY DETAILS
  const today = new Date().toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
  }).replace(/ /g, '/');

  const showToast = (type, msg) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 3500);
  };

  const loadCustomers = useCallback(async () => {
    try {
      const res = await customerAPI.getAll();

      setCustomers(res.data || []);
    } catch { }
  }, []);
  const loadSalesPersons = useCallback(async () => {
    try {
      const res = await salesPersonAPI.getAll();
      console.log("Sales Persons API res: ", res.data);
      setSalesPersons(res.data || []);
    } catch { }
  }, []);
  const loadProducts = useCallback(async () => {
    try {
      const res = await productAPI.getAll();
      console.log("product api :", res.data)
      setProducts(res.data || []);
    } catch { }
  }, []);

  useEffect(() => {
    loadCustomers();
    loadSalesPersons();
    loadProducts();
  }, [loadCustomers, loadSalesPersons, loadProducts]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (hasDraft && !id) showToast('info', 'Draft restored — you have unsaved changes'); }, []);
  useEffect(() => {
    if (!selected) {
      const hasData = Object.keys(EMPTY_FORM).some(k => form[k] !== EMPTY_FORM[k])
        || items.length > 0
        || draftItem.itemName || draftItem.price;
      hasData ? saveDraft(DRAFT_KEY, { form, items, draftItem }) : clearDraft(DRAFT_KEY);
    }
  }, [form, items, draftItem, selected]); // eslint-disable-line

  useEffect(() => {
  const afterPrint = () => setShowTaxInvoice(false);
  window.addEventListener('afterprint', afterPrint);
  return () => window.removeEventListener('afterprint', afterPrint);
}, []);


  // Fields a known customer brings onto the bill (empty bill fields only)
  const customerFields = (c, cur) => ({
    customerId: String(c.id),
    customerName: c.customerName || cur.customerName,
    customerEmail: cur.customerEmail || c.email || '',
    customerGstNo: cur.customerGstNo || c.gstTin || '',
    deliveryAddress: cur.deliveryAddress || c.address || '',
  });

  const pickCustomer = (c) => setForm(f => ({ ...f, ...customerFields(c, f) }));

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm(f => {
      const next = { ...f, [name]: value };

      if (name === 'paymentType' && value !== f.paymentType) {
        Object.assign(next, PAYMENT_DETAIL_FIELDS);
      }

      // If the user selects/types an exact customer name from the datalist,
      // populate optional contact/GST information when the customer master
      // provides it. These fields remain editable.
      if (name === 'customerName') {
        // Same name can belong to several customers — prefer the one whose
        // mobile matches what's typed; link only when it's unambiguous.
        const sameName = customers.filter(c => normalizeName(c.customerName) === normalizeName(value));
        const typedMobile = normalizeMobile(f.customerMobile);
        const match = sameName.find(c => isValidMobile(typedMobile) &&
            (normalizeMobile(c.mobileNo) === typedMobile || normalizeMobile(c.contactNo) === typedMobile))
          || (sameName.length === 1 && !isValidMobile(typedMobile) ? sameName[0] : null);
        if (match) {
          next.customerId = String(match.id || '');
          next.customerMobile = match.mobileNo || match.mobile || match.phone || match.contact || '';
          next.customerEmail = match.email || '';
          next.customerGstNo = match.gstTin || match.gstNo || match.gstin || match.gstNumber || '';
        } else {
          // Name edited away from a known customer — unlink it, otherwise the
          // bill (and any credit balance) stays tied to the previous customer.
          next.customerId = '';
        }
      }

      // Typing a known mobile links the bill only when it's certain who it is:
      // the typed name matches one of the customers on that number, or the
      // name is still empty and only one customer has the number. Otherwise
      // the chooser under the mobile field lets the cashier decide.
      if (name === 'customerMobile') {
        const m = normalizeMobile(value);
        if (isValidMobile(m)) {
          const onNumber = customers.filter(c => normalizeMobile(c.mobileNo) === m || normalizeMobile(c.contactNo) === m);
          const typed = normalizeName(next.customerName);
          const match = onNumber.find(c => typed && normalizeName(c.customerName) === typed)
            || (!typed && onNumber.length === 1 ? onNumber[0] : null);
          if (match) Object.assign(next, customerFields(match, next));
        }
      }

      return next;
    });
  };

  // Splits a combined GST% into CGST+SGST (intra-state) or IGST
  // (inter-state) based on the invoice-level jurisdiction toggle, so each
  // grid row only needs ONE gst input instead of three.
  const splitGst = (updated, gstPct) => {
    const pct = Number(gstPct) || 0;
    if (form.taxJurisdiction === 'INTER') {
      updated.igstPercent = String(pct);
      updated.cgstPercent = '0';
      updated.sgstPercent = '0';
    } else {
      updated.igstPercent = '0';
      updated.cgstPercent = String(pct / 2);
      updated.sgstPercent = String(pct / 2);
    }
  };

  // Pure calculator — mirrors sale.service.js exactly. `amount` is the
  // tax-inclusive line total (qty × price − discount + GST).
  const computeItem = (item, field, value) => {
    const updated = { ...item, [field]: value };

    if (field === 'productId') {
      const p = products.find(pr => String(pr.id) === String(value));
      if (p) {
        updated.itemName = p.productName || updated.itemName;
        updated.hsnCode = p.hsnCode || updated.hsnCode;
        if (p.gstPercentage) updated.gstPercent = String(p.gstPercentage);
      }
    }
    if (field === 'itemName') {
      const p = products.find(pr => pr.productName === value);
      updated.productId = p ? String(p.id) : updated.productId;
      if (p) {
        updated.hsnCode = p.hsnCode || updated.hsnCode;
        if (p.gstPercentage) updated.gstPercent = String(p.gstPercentage);
      }
    }
    if (field === 'taxType' && value === 'Exempt') {
      updated.gstPercent = '0';
    }

    if (field === 'gstPercent') {
      splitGst(updated, value);
    } else {
      // Keep cgst/sgst/igst in sync with gstPercent + jurisdiction even
      // when a different field changed (qty, price, discount, etc.)
      splitGst(updated, updated.gstPercent);
    }

    const qty = Number(updated.qty) || 0;
    const price = Number(updated.price) || 0;
    const gross = qty * price;

    // "Apply Scheme" is a simplified stand-in — no real promo/rules engine
    // exists yet, so it's just an extra flat discount % that stacks with
    // the regular Disc%, folded into the same discountAmount sent to the
    // backend (no schema change needed for this simplification).
    const schemePct = updated.applyScheme ? (Number(updated.schemeDiscountPercent) || 0) : 0;

    if (field === 'discountPercent') {
      const pct = Number(value) || 0;
      updated.discountAmount = gross > 0 ? String(((gross * (pct + schemePct)) / 100).toFixed(2)) : '0';
    } else if (field === 'discountAmount') {
      updated.discountPercent = gross > 0 ? String((((Number(value) || 0) / gross) * 100).toFixed(2)) : '0';
    } else if (field === 'qty' || field === 'price' || field === 'schemeDiscountPercent' || field === 'applyScheme') {
      const pct = (Number(updated.discountPercent) || 0) + schemePct;
      updated.discountAmount = String(((gross * pct) / 100).toFixed(2));
    }

    const taxable = Math.max(0, gross - (Number(updated.discountAmount) || 0));
    const isExempt = updated.taxType === 'Exempt';
    updated.cgstAmount = isExempt ? '0' : String(((taxable * (Number(updated.cgstPercent) || 0)) / 100).toFixed(2));
    updated.sgstAmount = isExempt ? '0' : String(((taxable * (Number(updated.sgstPercent) || 0)) / 100).toFixed(2));
    updated.igstAmount = isExempt ? '0' : String(((taxable * (Number(updated.igstPercent) || 0)) / 100).toFixed(2));

    updated.amount = (
      taxable + Number(updated.cgstAmount) + Number(updated.sgstAmount) + Number(updated.igstAmount)
    ).toFixed(2);

    return updated;
  };

  const handleDraftChange = (field, value) => {
    setDraftItem(prev => computeItem(prev, field, value));
  };

  // Final Rate is the ONLY editable selling-price control.
  // Purchase Price, Product Name, Model and Selling Rate are reference/derived
  // values and must not be manually edited in the grid.
  //
  // Reverse calculator for the "Amount / Final Rate" cell — type the exact
  // total you want to charge (e.g. a round number like ₹20,000) and this
  // solves backward for the Selling Rate needed to hit that total after
  // discount + GST, then recomputes CGST/SGST/IGST from that rate. Mirrors
  // the "Final Rate" box in the reference software.
  const handleFinalAmountChange = (value) => {
    // Keep exactly what the user is typing so select-all + replacement
    // does not get interrupted by React's calculated amount.
    setFinalRateInput(value);

    setDraftItem(prev => {
      if (value === '' || Number.isNaN(Number(value))) {
        return { ...prev, amount: value };
      }

      const target = Number(value);
      const qty = Number(prev.qty) || 1;
      const schemePct = prev.applyScheme ? (Number(prev.schemeDiscountPercent) || 0) : 0;
      const discPct = (Number(prev.discountPercent) || 0) + schemePct;
      const gstPct = prev.taxType === 'Exempt' ? 0 : (Number(prev.gstPercent) || 0);

      const divisor = qty * (1 - discPct / 100) * (1 + gstPct / 100);
      if (divisor <= 0) {
        return { ...prev, amount: value };
      }

      const solvedPrice = target / divisor;
      let updated = computeItem(
        { ...prev, price: solvedPrice.toFixed(2) },
        'price',
        solvedPrice.toFixed(2)
      );

      // The rate above is rounded to paise, so rate × GST% can be a paisa off
      // the typed total. Make the tax = total − taxable so the bill adds up.
      updated = balanceTaxToTotal(updated, target);

      // Preserve the exact value typed by the user in Final Rate.
      updated.amount = value;
      return updated;
    });
  };

  // Flipping Intra/Inter state at the header re-splits GST for every row
  // already in the grid, not just the one currently being typed.
  useEffect(() => {
    setItems(prev => prev.map(it => computeItem(it, 'qty', it.qty)));
    setDraftItem(prev => computeItem(prev, 'qty', prev.qty));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.taxJurisdiction]);

  const fetchStockInfo = async (productId) => {
    if (!productId) { setStockInfo(null); return; }
    try {
      const res = await saleAPI.getStockInfo(productId);
      setStockInfo(res.data);
    } catch {
      setStockInfo(null);
    }
  };

  // Populates the entry row from a resolved match — whether that match
  // came from an exact barcode/IMEI lookup or a product-name search.
  const applyLookupResult = (found, scannedCode) => {
    setFinalRateInput('');
    let updated = { ...newItem(), barcode: found.barcode || '' };
    updated.productId = found.productId ? String(found.productId) : '';
    updated.itemName = found.itemName || '';
    updated.brand = found.brand || '';
    updated.model = found.model || '';
    updated.color = found.colour || '';
    updated.hsnCode = found.hsnCode || '';

    updated.price = String(found.suggestedPrice || '');
    updated.purchasePrice = String(found.lastPurchaseRate || '');
    updated.purchasePriceInclTax = String(found.lastPurchaseRateInclTax || '');
    updated.gstPercent = String(found.gstPercent || '18');
    if (found.trackingType && found.trackingType !== 'NONE') {
      updated.trackingType = found.trackingType;
      updated.trackingNumber = found.trackingNumber || scannedCode || '';
      updated.qty = '1';
      setImeiConfirmed(true);
    } else {

      setImeiConfirmed(false);
    }
    updated = computeItem(updated, 'price', updated.price);
    setFinalRateInput(updated.amount || '');
    setDraftItem(updated);
    if (found.productId) fetchStockInfo(found.productId);

    setTimeout(() => {
      if (found.trackingType && found.trackingType !== 'NONE') {
        // IMEI/Serial is already validated. Let the user change Final Rate
        // before committing the row.
        const finalInput = document.querySelector('.se-final-rate-input');
        if (finalInput) {
          finalInput.focus();
          finalInput.select();
        } else {
          rateRef.current?.focus();
          rateRef.current?.select();
        }
      } else {
        qtyRef.current?.focus();
        qtyRef.current?.select();
      }
    }, 0);
  };

  const lookupByCode = async (code, { silent = false } = {}) => {
    const trimmed = code.trim();
    if (!trimmed) return false;
    try {
      const res = await saleAPI.lookup(trimmed);
      console.log("SALE API", res.data);
      applyLookupResult(res.data, trimmed);
      return true;
    } catch (err) {
      if (!silent) {
        showToast('error', err.message || `No item found for "${trimmed}"`);
        setDraftItem({ ...newItem(), barcode: trimmed });
        setStockInfo(null);
        setTimeout(() => itemNameRef.current?.focus(), 0);
      }
      return false;
    }
  };

  // Client-side product-name match, used as the omnibox's fallback when
  // the typed text isn't a recognized barcode/IMEI.
  const applyProductMatch = (p) => {
    applyLookupResult({
      productId: p.id,
      itemName: p.productName,
      hsnCode: p.hsnCode,
      gstPercent: p.gstPercentage,
      trackingType: 'NONE',
    }, '');
  };

  // Live "search as you type" suggestions from the loaded product master.
  useEffect(() => {
    const q = scanValue.trim().toLowerCase();
    if (q.length < 2) { setScanSuggestions([]); return; }
    setScanSuggestions(products.filter(p => p.productName?.toLowerCase().includes(q)).slice(0, 8));
  }, [scanValue, products]);

  // The one omnibox: scan a barcode, scan an IMEI/Serial, or type a
  // product name — whichever resolves first wins.
  const handleScanSubmit = async () => {
    const trimmed = scanValue.trim();
    if (!trimmed) return;

    const matchedByCode = await lookupByCode(trimmed, { silent: true });
    if (matchedByCode) {
      setScanValue('');
      setScanSuggestions([]);
      return;
    }

    if (scanSuggestions.length >= 1) {
      applyProductMatch(scanSuggestions[0]);
      setScanValue('');
      setScanSuggestions([]);
    } else {
      showToast('error', `No item found for "${trimmed}"`);
    }
  };

  const handleAddItem = () => {
    if (!draftItem.itemName.trim()) return showToast('error', 'Enter an item name');
    if (!draftItem.price) return showToast('error', 'Enter a price');
    if (draftItem.trackingType !== 'NONE' && !draftItem.trackingNumber.trim()) {
      return showToast('error', 'Scan or enter the IMEI / Serial No.');
    }
    if (draftItem.trackingType !== 'NONE' && !imeiConfirmed) {
      return showToast('error', 'Press Enter in the IMEI/Serial field to validate it first');
    }
    // Soft client-side stock guard — server still re-validates authoritatively.
    if (draftItem.trackingType === 'NONE' && stockInfo && Number(draftItem.qty) > stockInfo.availableQty) {
      return showToast('error', `Only ${stockInfo.availableQty} in stock`);
    }

    if (editingIndex !== null) {
      setItems(prev => prev.map((it, i) => (i === editingIndex ? draftItem : it)));
      setEditingIndex(null);
      setSelectedItemIndex(null);
      showToast('success', 'Item updated');
    } else {
      setItems(prev => [...prev, draftItem]);
      showToast('success', 'Item added');
    }
    setDraftItem(newItem());
    setFinalRateInput('');
    setStockInfo(null);
    setImeiConfirmed(false);
    scanRef.current?.focus();
  };

  const editItem = (idx) => {
    setSelectedItemIndex(idx);
    setDraftItem(items[idx]);
    setEditingIndex(idx);
    if (items[idx].productId) fetchStockInfo(items[idx].productId);
    setImeiConfirmed(items[idx].trackingType !== 'NONE' && !!items[idx].trackingNumber);
    itemNameRef.current?.focus();
  };

  const cancelEdit = () => {
    setEditingIndex(null);
    setDraftItem(newItem());
    setFinalRateInput('');
    setStockInfo(null);
    setImeiConfirmed(false);
  };

  const removeItem = (idx) => {
    setItems(prev => prev.filter((_, i) => i !== idx));
    if (editingIndex === idx) cancelEdit();
    setSelectedItemIndex(prev => {
      if (prev === null) return null;
      if (prev === idx) return null;
      return prev > idx ? prev - 1 : prev;
    });
  };

  const handleToolbarEdit = () => {
    if (selectedItemIndex === null || !items[selectedItemIndex]) return showToast('error', 'Select an item first');
    editItem(selectedItemIndex);
  };

  const handleToolbarDelete = () => {
    if (selectedItemIndex === null || !items[selectedItemIndex]) return showToast('error', 'Select an item first');
    const item = items[selectedItemIndex];
    removeItem(selectedItemIndex);
    showToast('info', `Removed "${item.itemName}"`);
  };

  const fmt = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const totalsItems = (() => {
    const draftIsValid = !!draftItem.itemName?.trim() && Number(draftItem.price) > 0;

    if (editingIndex !== null) {
      return items.map((it, i) => (i === editingIndex ? draftItem : it));
    }

    return draftIsValid ? [...items, draftItem] : items;
  })();

  const subTotal = totalsItems.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.price) || 0), 0);
  const totalDiscount = totalsItems.reduce((s, it) => s + (Number(it.discountAmount) || 0), 0);
  const taxableAmount = subTotal - totalDiscount;
  const totalCgst = totalsItems.reduce((s, it) => s + (Number(it.cgstAmount) || 0), 0);
  const totalSgst = totalsItems.reduce((s, it) => s + (Number(it.sgstAmount) || 0), 0);
  const totalIgst = totalsItems.reduce((s, it) => s + (Number(it.igstAmount) || 0), 0);
  const netBeforeRound = taxableAmount + totalCgst + totalSgst + totalIgst;
  const grandTotal = Math.round(netBeforeRound);
  const roundOff = Number((grandTotal - netBeforeRound).toFixed(2));
  const totalQty = totalsItems.reduce((s, it) => s + (Number(it.qty) || 0), 0);

  const committedSubTotal = items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.price) || 0), 0);
  const committedDiscount = items.reduce((s, it) => s + (Number(it.discountAmount) || 0), 0);
  const committedTaxable = committedSubTotal - committedDiscount;
  const committedCgst = items.reduce((s, it) => s + (Number(it.cgstAmount) || 0), 0);
  const committedSgst = items.reduce((s, it) => s + (Number(it.sgstAmount) || 0), 0);
  const committedIgst = items.reduce((s, it) => s + (Number(it.igstAmount) || 0), 0);
  const committedNetBeforeRound = committedTaxable + committedCgst + committedSgst + committedIgst;
  const committedGrandTotal = Math.round(committedNetBeforeRound);
  const committedRoundOff = Number((committedGrandTotal - committedNetBeforeRound).toFixed(2));
  const committedQty = items.reduce((s, it) => s + (Number(it.qty) || 0), 0);

  const marginAmount = stockInfo ? (Number(draftItem.price) || 0) - (stockInfo.lastPurchaseRate || 0) : null;
  const marginPercent = stockInfo && stockInfo.lastPurchaseRate > 0
    ? ((marginAmount / stockInfo.lastPurchaseRate) * 100).toFixed(1)
    : null;

  const handleSelect = (s) => {
    clearDraft(DRAFT_KEY);
    setSelected(s);
    setForm({
      invoiceDate: s.invoiceDate ? s.invoiceDate.split('T')[0] : '',
      saleType: s.saleType || 'Retail',
      paymentType: s.paymentType || 'Cash',
      taxJurisdiction: s.saleItems?.some(it => Number(it.igstPercent) > 0) ? 'INTER' : 'INTRA',
      priceList: s.priceList || 'Default',
      customerId: String(s.customerId || ''),
      customerName: s.customerName || 'Walk-in Customer',
      customerMobile: s.customerMobile || '',
      customerEmail: s.customerEmail || s.customer?.email || '',
      customerGstNo: s.customerGstNo || s.customer?.gstTin || s.customer?.gstNo || s.customer?.gstin || '',
      salesPersonId: String(s.salesPersonId || ''),
      referenceNo: s.referenceNo || '',
      cashTendered: s.cashTendered ?? '',
      changeAmount: s.changeAmount ?? '',
      upiNumber: s.upiNumber || '',
      upiType: s.upiType || '',
      bankName: s.bankName || '',
      chequeNo: s.chequeNo || '',
      chequeDate: s.chequeDate ? s.chequeDate.split('T')[0] : '',
      chequeBankName: s.chequeBankName || '',
      cashCollected: s.cashCollected ?? '',
      financeAmt: s.financeAmt ?? '',
      financeName: s.financeName || '',
      emiType: s.emiType || '',
      docNo: s.docNo || '',
      orderNo: s.orderNo || '',
      dueDate: s.dueDate ? s.dueDate.split('T')[0] : '',
      transport: s.transport || '',
      vehicleNo: s.vehicleNo || '',
      lrAwbNo: s.lrAwbNo || '',
      ewayBillNo: s.ewayBillNo || '',
      deliveryAddress: s.deliveryAddress || '',
      notes: s.notes || '',
    });
    if (s.saleItems?.length) {
      setItems(s.saleItems.map(it => ({
        ...newItem(),
        productId: String(it.productId || ''),
        barcode: it.barcode || '',
        itemName: it.itemName || '',
        brand: it.brand || '',
        model: it.model || '',
        color: it.colour || '',
        purchasePrice: it.purchasePrice ?? '',
        purchasePriceInclTax: it.purchasePriceInclTax ?? '',
        hsnCode: it.hsnCode || '',
        unit: it.unit || 'Nos',
        qty: String(it.qty || 1),
        price: String(it.price || ''),
        discountPercent: String(it.discountPercent || 0),
        discountAmount: String(it.discountAmount || 0),
        taxType: it.taxType || 'GST',
        gstPercent: String((Number(it.cgstPercent) || 0) + (Number(it.sgstPercent) || 0) + (Number(it.igstPercent) || 0)),
        cgstPercent: String(it.cgstPercent || 0),
        cgstAmount: String(it.cgstAmount || 0),
        sgstPercent: String(it.sgstPercent || 0),
        sgstAmount: String(it.sgstAmount || 0),
        igstPercent: String(it.igstPercent || 0),
        igstAmount: String(it.igstAmount || 0),
        trackingType: it.imeis?.[0]?.trackingType || 'NONE',
        trackingNumber: it.imeis?.[0]?.trackingNumber || '',
        amount: String(it.amount || 0),
      })));
    } else {
      setItems([]);
    }
    setDraftItem(newItem());
    setEditingIndex(null);
    setStockInfo(null);
    setImeiConfirmed(false);
  };

  const handleClear = () => {
    clearDraft(DRAFT_KEY);
    setForm(EMPTY_FORM);
    setItems([]);
    setDraftItem(newItem());
    setEditingIndex(null);
    setSelectedItemIndex(null);
    setStockInfo(null);
    setImeiConfirmed(false);
    setFinalRateInput('');
    setSelected(null);
    setOpenId('');
    if (id) navigate('/sales/entry');
  };

  useEffect(() => {
    if (id) {
      (async () => {
        setLoading(true);

        try {
          const res = await saleAPI.getById(Number(id));

          const sale = res?.data ?? res;
           if (!sale || !sale.id) {
          throw new Error(`Sale with ID ${id} was not found`);
        }
          handleSelect(sale);
        }

        //   if (res.data) handleSelect(res.data);
        // } 
        catch (e) { showToast('error', e.message || 'Unable to load sale'); }
        finally { setLoading(false); }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const buildPayload = () => ({
    ...form,
    customerId: form.customerId ? Number(form.customerId) : undefined,
    salesPersonId: form.salesPersonId ? Number(form.salesPersonId) : undefined,
    dueDate: form.dueDate || undefined,
    chequeDate: form.chequeDate || undefined,
    totalQty: committedQty,
    subTotal: committedSubTotal,
    discountAmount: committedDiscount,
    taxableAmount: committedTaxable,
    cgstAmount: committedCgst,
    sgstAmount: committedSgst,
    igstAmount: committedIgst,
    roundOff: committedRoundOff,
    grandTotal: committedGrandTotal,
    items: items.map(it => ({
      productId: it.productId ? Number(it.productId) : undefined,
      barcode: it.barcode,
      itemName: it.itemName,
      brand: it.brand,
      model: it.model,
      colour: it.color,
      purchasePrice: it.purchasePrice || null,
      purchasePriceInclTax: it.purchasePriceInclTax || null,
      hsnCode: it.hsnCode,
      unit: it.unit,
      qty: Number(it.qty),
      price: Number(it.price),
      discountPercent: Number(it.discountPercent),
      discountAmount: Number(it.discountAmount),
      taxType: it.taxType,
      cgstPercent: Number(it.cgstPercent),
      cgstAmount: Number(it.cgstAmount),
      sgstPercent: Number(it.sgstPercent),
      sgstAmount: Number(it.sgstAmount),
      igstPercent: Number(it.igstPercent),
      igstAmount: Number(it.igstAmount),
      amount: Number(it.amount),
      imeis: it.trackingType !== 'NONE' && it.trackingNumber
        ? [{ trackingType: it.trackingType, trackingNumber: it.trackingNumber }]
        : [],
    })),
  });

  // Mode-specific checks the backend would otherwise reject with a raw error.
  const validatePayment = () => {
    if (form.paymentType === 'Credit') {
      const down = Number(form.cashCollected) || 0;
      if (down < 0) return 'Down payment cannot be negative';
      if (down > committedGrandTotal) return `Down payment ₹${fmt(down)} is more than the bill total ₹${fmt(committedGrandTotal)}`;
    }
    if (form.paymentType === 'Finance') {
      const down = Number(form.cashCollected) || 0;
      const fin = Number(form.financeAmt) || 0;
      if (fin > 0 && Math.abs(down + fin - committedGrandTotal) > 1) {
        return `Cash collected + finance amount (₹${fmt(down + fin)}) should equal the bill total ₹${fmt(committedGrandTotal)}`;
      }
    }
    return null;
  };

  // Customers already saved on the typed mobile (a family can share one)
  const typedMobile = normalizeMobile(form.customerMobile);
  const numberMatches = isValidMobile(typedMobile)
    ? customers.filter(c => normalizeMobile(c.mobileNo) === typedMobile || normalizeMobile(c.contactNo) === typedMobile)
    : [];
  const nameMatchesNumber = numberMatches.some(c => normalizeName(c.customerName) === normalizeName(form.customerName));

  // Mobile is compulsory on every saved bill — it is how the customer is
  // found again (or created) in the customer list. Drafts can skip it.
  const validateCustomer = (status) => {
    if (!form.customerName.trim() && !form.customerId) return 'Customer name is required';
    if (status === 'HOLD') return null;
    const m = normalizeMobile(form.customerMobile);
    if (!m) return 'Customer mobile number is required';
    if (!isValidMobile(m)) return 'Enter a valid 10-digit mobile number';
    return null;
  };

  const confirmNewOnSharedNumber = async () => {
    if (form.customerId || numberMatches.length === 0 || nameMatchesNumber || !form.customerName.trim()) return true;
    return askConfirm({
      title: 'This mobile is already saved',
      message:
        `${typedMobile} belongs to: ${numberMatches.map(c => `${c.customerName} (${c.customerId})`).join(', ')}.\n\n` +
        `Save "${form.customerName.trim()}" as a new customer on the same number?`,
      confirmText: 'Save as new customer',
      cancelText: 'Go back',
    });
  };

  const handleCreate = async (status = 'SAVED') => {
    const custErr = validateCustomer(status);
    if (custErr) return showToast('error', custErr);
    if (status !== 'HOLD' && !(await confirmNewOnSharedNumber())) return;
    if (items.length === 0) return showToast('error', 'Add at least one item to the list');
    if (items.some(it => !it.itemName.trim() || !it.price))
      return showToast('error', 'Fill Item Name and Price for every item');
    const payErr = validatePayment();
    if (payErr) return showToast('error', payErr);

    setLoading(true);
    try {
      const res = await saleAPI.create({ ...buildPayload(), status });
      const saved = res?.data ?? res;
      if (status === 'HOLD') showToast('success', 'Sale saved as draft');
      else if (saved?.newCustomer) {
        showToast('success', `Sale created · new customer ${saved.newCustomer.customerId} (${saved.newCustomer.customerName}) saved`);
        loadCustomers();
      } else showToast('success', 'Sale created successfully');
      handleClear();
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  const handleSave = async () => {
    if (!selected) return showToast('error', 'Select a sale to update');
    const custErr = validateCustomer(selected.status === 'HOLD' ? 'HOLD' : 'SAVED');
    if (custErr) return showToast('error', custErr);
    if (selected.status !== 'HOLD' && !(await confirmNewOnSharedNumber())) return;
    if (items.length === 0) return showToast('error', 'Add at least one item to the list');
    if (items.some(it => !it.itemName.trim() || !it.price))
      return showToast('error', 'Fill Item Name and Price for every item');
    const payErr = validatePayment();
    if (payErr) return showToast('error', payErr);

    setLoading(true);
    try {
      await saleAPI.update(selected.id, buildPayload());
      showToast('success', 'Sale updated');
      navigate('/sales/all');
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  const handleDelete = async () => {
    if (!selected) return showToast('error', 'Select a sale to delete');
    const ok = await askConfirm({
      title: `Delete invoice ${selected.invoiceNo}?`,
      message: 'Any sold IMEIs and stock on this bill go back to available. This cannot be undone.',
      confirmText: 'Delete invoice',
      cancelText: 'Keep it',
      danger: true,
    });
    if (!ok) return;
    setLoading(true);
    try {
      await saleAPI.delete(selected.id);
      showToast('success', 'Sale deleted');
      navigate('/sales/all');
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  const handleOpenById = () => {
    if (!openId.trim()) return showToast('error', 'Enter a Sale ID');
    navigate(`/sales/entry/${openId.trim()}`);
  };

  useEffect(() => {
    const container = pageRef.current;
    if (!container) return;

    const handleEnterNavigation = (e) => {
      if (e.key !== 'Enter') return;

      const target = e.target;

      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      if (target?.dataset?.enterAction === 'custom') return;

      if (
        target.tagName === 'BUTTON' ||
        target.closest('button') ||
        target.tagName === 'TEXTAREA'
      ) {
        return;
      }

      const isSupportedField =
        target.tagName === 'INPUT' ||
        target.tagName === 'SELECT';

      if (!isSupportedField) return;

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

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'F2') {
        e.preventDefault();
        selected ? handleSave() : handleCreate('SAVED');
      } else if (e.key === 'F3') {
        e.preventDefault();
        handleClear();
      } else if (e.key === 'F4') {
        e.preventDefault();
        scanRef.current?.focus();
        scanRef.current?.select();
      } else if (e.key === 'F5') {
        e.preventDefault();
        customerNameRef.current?.focus();
        customerNameRef.current?.select();
      } else if (e.key === 'F8') {
        e.preventDefault();
        if (editingIndex !== null) {
          removeItem(editingIndex);
          showToast('info', 'Item removed');
        } else if (items.length > 0) {
          const last = items[items.length - 1];
          removeItem(items.length - 1);
          showToast('info', `Removed "${last.itemName}"`);
        } else {
          showToast('error', 'No item to delete');
        }
      } else if (e.key === 'F9') {
        e.preventDefault();
        window.print();
      } else if (e.key === 'F12') {
        e.preventDefault();
        showToast('info', 'Settings / Configure page not built yet');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, items, form, draftItem, editingIndex]);


  return (
    <Saleslayout>
      {dialog}
      {toast && (
        <div className={`ms-toast ms-toast-${toast.type}`}>{toast.msg}</div>
      )}

      <div className="ms-page" ref={pageRef}>

        {/* ── Page Header ───────────────────────── */}
        <div className="ms-page-header">
          <div>
            <h1 className="ms-page-title">Sales Entry</h1>
            <p className="se-page-subtitle">
              {selected ? `Editing ${selected.invoiceNo}` : 'Create a new sales invoice'}
              <span className="se-shortcut-hint">F2 Save · F3 New · F4 Scan · F5 Party · F8 Del Item · F9 Print · F12 Config</span>
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="se-search-row">
              <input className="ms-input m-0 se-id-input"
                ref={openIdRef}
                placeholder="Open Sale by ID…"
                value={openId}
                onChange={e => setOpenId(e.target.value)}
                data-enter-action="custom"
                onKeyDown={e => e.key === 'Enter' && handleOpenById()} />
              <button className="ms-btn ms-btn-edit" onClick={handleOpenById} disabled={loading}>OPEN</button>
            </div>
            <Link to="/sales/all" className="ms-btn ms-btn-show">ALL SALES</Link>
          </div>
        </div>

        {/* ── Main layout: left content + sticky right totals ──── */}
        <div className="se-layout">
          <div className="se-layout-main">

            {/* ── Counter-style Invoice + Customer Header ─────────── */}
            <div className="ms-form-card se-header-compact">
              <div className="se-counter-top-row">
                <div className="se-hfield se-counter-invoice-no">
                  <label className="se-hlabel">INVOICE NO</label>
                  <input className="ms-input ms-input-disabled" value={selected ? selected.invoiceNo : 'AUTO'} readOnly />
                </div>
                <div className="se-hfield">
                  <label className="se-hlabel">INVOICE DATE *</label>
                  <input className="ms-input" name="invoiceDate" type="date" value={form.invoiceDate} onChange={handleChange} />
                </div>



                <div className="se-hfield">
                  <label className="se-hlabel">SALES PERSON</label>
                  <select className="ms-select" name="salesPersonId" value={form.salesPersonId} onChange={handleChange}>
                    <option value="">Select</option>
                    {salesPersons.map(sp => <option key={sp.id} value={sp.id}>{sp.name}</option>)}
                  </select>
                </div>
                <div className="se-hfield se-customer-name">
                  <label className="se-hlabel">CUSTOMER *</label>

                  <input className="ms-input" name="customerName" value={form.customerName}
                    ref={customerNameRef}
                    onChange={handleChange} placeholder="Walk-in Customer" list="cust-dl" />
                  <datalist id="cust-dl">
                    {customers.map(c => <option key={c.id} value={c.customerName} label={`${c.customerId || ''} · ${c.mobileNo || 'no mobile'}`} />)}
                  </datalist>
                </div>

                <div className="se-hfield">
                  <label className="se-hlabel">MOBILE *</label>
                  <input className="ms-input" name="customerMobile" value={form.customerMobile}
                    onChange={handleChange} placeholder="98765 43210" inputMode="tel" maxLength={15} />
                  {!form.customerId && numberMatches.length > 0 && (
                    <div className="se-number-matches">
                      <span>Saved on this number:</span>
                      {numberMatches.map(c => (
                        <button type="button" key={c.id} className="se-number-chip" onClick={() => pickCustomer(c)}>
                          {c.customerName} <small>{c.customerId}</small>
                        </button>
                      ))}
                      {form.customerName.trim() && !nameMatchesNumber && (
                        <span className="se-number-new">or save "{form.customerName.trim()}" as new</span>
                      )}
                    </div>
                  )}
                  {!form.customerId && numberMatches.length === 0 && isValidMobile(typedMobile) && form.customerName.trim() && (
                    <span className="se-hlabel" style={{ color: '#047857', textTransform: 'none', marginTop: 3 }}>New customer — will be saved with this bill</span>
                  )}
                </div>
                <div className="se-hfield">
                  <label className="se-hlabel">EMAIL</label>
                  <input className="ms-input" name="customerEmail" value={form.customerEmail}
                    onChange={handleChange} placeholder="customer@email.com" />
                </div>
                <div className="se-hfield se-customer-address">
                  <label className="se-hlabel">ADDRESS</label>
                  <input className="ms-input" name="deliveryAddress" value={form.deliveryAddress}
                    onChange={handleChange} placeholder="Customer / delivery address" />
                </div>
              </div>
              {/* Customer details are kept above the item table, like a counter sale. */}
              <div className="se-customer-row">
                <div className="se-hfield">
                  <label className="se-hlabel">CUSTOMER GST NO.</label>
                  <input className="ms-input" name="customerGstNo" value={form.customerGstNo}
                    onChange={handleChange} placeholder="Optional GSTIN" />
                </div>
              </div>
            </div>

            {/* ── Unified editable invoice grid ─────── */}
            <div className="ms-table-card mt-16">
              <div className="ms-table-header">
                <span className="ms-table-title">
                  Invoice Items
                  <span className="se-items-meta">
                    {items.length} item{items.length !== 1 ? 's' : ''} &nbsp;·&nbsp; Qty: {totalQty}
                  </span>
                </span>
                {editingIndex !== null && (
                  <button className="ms-btn ms-btn-clear" onClick={cancelEdit}>CANCEL EDIT</button>
                )}
              </div>

              <div className="se-scan-bar-wrap">
                <div className="se-scan-toolbar">
                  <div className="se-scan-bar">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                    <input
                      ref={scanRef}
                      className="se-scan-input"
                      value={scanValue}
                      onChange={e => setScanValue(e.target.value)}
                      data-enter-action="custom"
                      onKeyDown={e => {
                        if (e.key === 'Enter') { e.preventDefault(); handleScanSubmit(); }
                        if (e.key === 'Escape') { setScanValue(''); setScanSuggestions([]); }
                      }}
                      placeholder="Scan Barcode / IMEI or Search Item Name (F4)" />
                  </div>
                  <div className="se-item-toolbar">
                    <button type="button" className="se-toolbar-btn se-toolbar-edit" onClick={handleToolbarEdit} disabled={selectedItemIndex === null}>✏ EDIT</button>
                    <button type="button" className="se-toolbar-btn se-toolbar-delete" onClick={handleToolbarDelete} disabled={selectedItemIndex === null}>🗑 DELETE</button>
                    <button type="button" className="se-toolbar-btn se-toolbar-add" onClick={handleAddItem}>+ ADD</button>
                  </div>
                </div>
                {scanSuggestions.length > 0 && (
                  <div className="se-scan-suggestions">
                    {scanSuggestions.map(p => (
                      <div key={p.id} className="se-scan-suggestion-row"
                        onClick={() => { applyProductMatch(p); setScanValue(''); setScanSuggestions([]); }}>
                        <span className="se-scan-sugg-name">{p.productName}</span>
                        {p.hsnCode && <span className="se-scan-sugg-meta">HSN {p.hsnCode}</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="ms-table-wrap">
                <table className="ms-table se-grid">
                  <thead>
                    <tr>
                      {['Sr.', 'Barcode', 'Product.N', 'Model', 'Qty', 'Purchase RATE (₹)', 'Selling RATE (₹)', 'Final Rate (₹)', 'Disc %', 'GST %', 'IMEI / Serial'].map(h => (
                        <th key={h} className="ms-th">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item, idx) => (
                      <tr key={idx} className={`ms-tr se-grid-row-saved ${selectedItemIndex === idx ? 'se-grid-row-selected' : ''}`} onClick={() => setSelectedItemIndex(idx)}>
                        <td className="ms-td">{idx + 1}</td>
                        <td className="ms-td">{item.barcode || '—'}</td>
                        <td className="ms-td">
                          {item.itemName}
                          {item.brand && <span className="se-grid-sub"> — {item.brand}</span>}
                          {item.color && <span className="se-grid-sub"> · {item.color}</span>}
                        </td>
                        <td className="ms-td">{item.model || '—'}</td>
                        <td className="ms-td se-center">{item.qty}</td>
                        <td className="ms-td se-amount">
                          {fmt(item.purchasePrice)}
                          {item.purchasePriceInclTax > 0 && (
                            <div className="se-grid-sub">incl. tax {fmt(item.purchasePriceInclTax)}</div>
                          )}
                        </td>
                        <td className="ms-td se-amount">{fmt(item.price)}</td>
                        <td className="ms-td se-amount" style={{ fontWeight: 700 }}>{fmt(item.amount)}</td>
                        <td className="ms-td se-center">
                          {item.discountPercent}
                          {item.applyScheme && <div className="se-grid-sub">+{item.schemeDiscountPercent} scheme</div>}
                        </td>
                        <td className="ms-td se-center">
                          {(Number(item.cgstPercent) + Number(item.sgstPercent) + Number(item.igstPercent)) || 0}
                          <div className="se-grid-sub">
                            {Number(item.igstPercent) > 0
                              ? `IGST ${item.igstPercent}`
                              : `C${item.cgstPercent} + S${item.sgstPercent}`}
                          </div>
                        </td>
                        <td className="ms-td">
                          {item.trackingType !== 'NONE' && item.trackingNumber ? item.trackingNumber : '—'}
                        </td>
                      </tr>
                    ))}

                    {/* ── Entry row — always the last row, spreadsheet-style ── */}
                    <tr className="se-grid-row-entry">
                      <td className="ms-td se-center">{editingIndex !== null ? `#${editingIndex + 1}` : '+'}</td>
                      <td className="ms-td se-cell-readonly">{draftItem.barcode || '—'}</td>
                      <td className="ms-td">
                        <input className="ms-input m-0 se-cell-input se-cell-readonly-input"
                          ref={itemNameRef}
                          value={draftItem.itemName}
                          readOnly
                          placeholder="Product name" list="item-dl"
                          title="Product Name is selected from barcode/product lookup and cannot be edited here" />
                        <datalist id="item-dl">
                          {products.map(p => <option key={p.id} value={p.productName} />)}
                        </datalist>
                      </td>
                      <td className="ms-td">
                        <input className="ms-input m-0 se-cell-input se-cell-readonly-input"
                          value={draftItem.model}
                          readOnly
                          placeholder="Model" />
                      </td>
                      <td className="ms-td">
                        <input className="ms-input m-0 se-cell-input se-cell-center" type="number" min="1"
                          ref={qtyRef}
                          value={draftItem.qty}
                          disabled={draftItem.trackingType !== 'NONE'}
                          onChange={e => handleDraftChange('qty', e.target.value)} />
                      </td>


                      <td className="ms-td se-cell-readonly se-purchase-rate-readonly">
                        {draftItem.purchasePrice ? fmt(draftItem.purchasePrice) : '—'}
                        {draftItem.purchasePriceInclTax > 0 && (
                          <div className="se-grid-sub">incl. tax {fmt(draftItem.purchasePriceInclTax)}</div>
                        )}
                      </td>

                      <td className="ms-td">
                        <input className="ms-input m-0 se-cell-input se-cell-right se-cell-readonly-input"
                          type="number"
                          ref={rateRef}
                          value={draftItem.price}
                          readOnly
                          title="Selling Rate is calculated automatically from Final Rate" />
                      </td>


                      <td className="ms-td">
                        <input
                          className="ms-input m-0 se-cell-input se-cell-right se-final-rate-input"
                          type="text"
                          inputMode="decimal"
                          value={finalRateInput !== '' ? finalRateInput : (draftItem.amount ?? '')}
                          onChange={e => handleFinalAmountChange(e.target.value)}
                          onFocus={e => {
                            e.target.select();
                            setFinalRateInput(String(draftItem.amount ?? ''));
                          }}
                          onBlur={() => {
                            setFinalRateInput(String(draftItem.amount ?? ''));
                          }}
                          data-enter-action="custom"
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              e.stopPropagation();
                              handleAddItem();
                              return;
                            }
                            if (e.key === 'Escape') {
                              setFinalRateInput(String(draftItem.amount ?? ''));
                              e.currentTarget.blur();
                            }
                          }}
                          title="Type the final price — Selling Rate and GST will adjust automatically"
                        />
                      </td>
                      <td className="ms-td">
                        <input className="ms-input m-0 se-cell-input se-cell-center" type="number" min="0" max="100"
                          ref={discRef}
                          value={draftItem.discountPercent}
                          onChange={e => handleDraftChange('discountPercent', e.target.value)} />
                        <label className="se-scheme-toggle">
                          <input type="checkbox"
                            checked={draftItem.applyScheme}
                            onChange={e => handleDraftChange('applyScheme', e.target.checked)} />
                          Scheme
                          {draftItem.applyScheme && (
                            <input className="se-scheme-pct" type="number" min="0" max="100"
                              value={draftItem.schemeDiscountPercent}
                              onChange={e => handleDraftChange('schemeDiscountPercent', e.target.value)}
                              onClick={e => e.stopPropagation()} />
                          )}
                        </label>
                      </td>
                      <td className="ms-td">
                        <input className="ms-input m-0 se-cell-input se-cell-center" type="number" min="0"
                          ref={gstRef}
                          value={draftItem.gstPercent}
                          disabled={draftItem.taxType === 'Exempt'}
                          onChange={e => handleDraftChange('gstPercent', e.target.value)}
                          data-enter-action="custom"
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              if (draftItem.trackingType !== 'NONE') { imeiRef.current?.focus(); }
                              else { handleAddItem(); }
                            }
                          }} />
                        <div className="se-grid-sub">
                          {Number(draftItem.igstPercent) > 0
                            ? `IGST ${draftItem.igstPercent}`
                            : `C${draftItem.cgstPercent} + S${draftItem.sgstPercent}`}
                        </div>
                      </td>
                      <td className="ms-td">
                        <div className="se-scan-wrap">
                          {/* <select className="ms-select m-0" value={draftItem.trackingType}
                            onChange={e => handleDraftChange('trackingType', e.target.value)}>
                            <option value="NONE">NONE</option>
                            <option value="IMEI">IMEI</option>
                            <option value="SERIAL">SERIAL</option>
                          </select> */}
                          <input className="ms-input m-0 se-cell-input"
                            ref={imeiRef}
                            data-enter-action="custom"
                            value={draftItem.trackingNumber}
                            onChange={e => {
                              const val = e.target.value;
                              setImeiConfirmed(false);
                              if (val && draftItem.trackingType === 'NONE') {
                                setDraftItem(prev => computeItem({ ...prev, trackingType: 'IMEI' }, 'trackingNumber', val));
                              } else {
                                handleDraftChange('trackingNumber', val);
                              }
                            }}
                            onKeyDown={async e => {
                              if (e.key !== 'Enter') return;
                              e.preventDefault();
                              e.stopPropagation();
                              const val = e.target.value.trim();
                              if (draftItem.trackingType === 'NONE' || !val) return;

                              if (imeiConfirmed) {
                                handleAddItem();
                              } else {
                                const ok = await lookupByCode(val);
                                if (ok) {
                                  setImeiConfirmed(true);
                                  setTimeout(() => {
                                    const finalInput = document.querySelector('.se-final-rate-input');
                                    finalInput?.focus();
                                    finalInput?.select();
                                  }, 0);
                                }
                              }
                            }}
                            placeholder={draftItem.trackingType === 'NONE' ? 'No tracking required' : 'Scan or enter IMEI / Serial…'}
                            disabled={draftItem.trackingType === 'NONE'}
                            list="imei-dl" />
                          <datalist id="imei-dl">
                            {(stockInfo?.availableImeis || []).map(i => (
                              <option key={i.trackingNumber} value={i.trackingNumber} />
                            ))}
                          </datalist>
                        </div>
                      </td>
                    </tr>

                    {/* ── Live stock / margin / IMEI strip ── */}
                    {stockInfo && (
                      <tr className="se-stock-strip">
                        <td colSpan={11}>
                          <span className="se-stock-chip">
                            📦 In Stock: <strong>{stockInfo.availableQty}</strong>
                          </span>
                          <span className="se-stock-chip">
                            Last Cost: <strong>₹{fmt(stockInfo.lastPurchaseRate)}</strong>
                          </span>
                          {marginAmount !== null && (
                            <span className={`se-stock-chip ${marginAmount < 0 ? 'se-stock-chip-warn' : ''}`}>
                              Margin: <strong>₹{fmt(marginAmount)} ({marginPercent}%)</strong>
                            </span>
                          )}
                          {stockInfo.availableImeis.length > 0 && (
                            <span className="se-stock-chip">
                              Available IMEIs: <strong>{stockInfo.availableImeis.length}</strong>
                            </span>
                          )}
                          {draftItem.trackingType === 'NONE' && stockInfo.availableQty <= 0 && (
                            <span className="se-stock-chip se-stock-chip-warn">⚠ Out of stock</span>
                          )}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* ── Counter Totals + Payment Details ─────────────── */}
            <div className="se-counter-bottom">
              <div className="se-counter-totals">
                <div className="se-bottom-cell">
                  <span>SUB TOTAL</span>
                  <strong>₹{fmt(subTotal)}</strong>
                </div>
                <div className="se-bottom-cell">
                  <span>TOTAL TAX</span>
                  <strong>₹{fmt(totalCgst + totalSgst + totalIgst)}</strong>
                </div>
                <div className="se-bottom-cell">
                  <span>DISCOUNT</span>
                  <strong>−₹{fmt(totalDiscount)}</strong>
                </div>
                <div className="se-bottom-cell">
                  <span>QTY</span>
                  <strong>{totalQty}</strong>
                </div>
                <div className="se-bottom-cell se-bottom-grand">
                  <span>TOTAL AMOUNT</span>
                  <strong>₹{fmt(grandTotal)}</strong>
                </div>
              </div>

              <div className="se-counter-tax-row">
                <div className="se-bottom-cell"><span>CGST</span><strong>₹{fmt(totalCgst)}</strong></div>
                <div className="se-bottom-cell"><span>SGST</span><strong>₹{fmt(totalSgst)}</strong></div>
                <div className="se-bottom-cell"><span>IGST</span><strong>₹{fmt(totalIgst)}</strong></div>
                <div className="se-bottom-cell"><span>ROUND OFF</span><strong>{roundOff >= 0 ? '+' : ''}{fmt(roundOff)}</strong></div>
              </div>

              <div className="se-payment-section">
                <div className="se-payment-row">
                  <div className="se-payment-field">
                    <label className="se-hlabel">PAYMENT MODE</label>
                    <select className="ms-select" name="paymentType" value={form.paymentType} onChange={handleChange}>
                      {PAYMENT_MODES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                    </select>
                  </div>

                  {form.paymentType === 'Cash' && (
                    <>
                      <div className="se-payment-field">
                        <label className="se-hlabel">CASH TENDERED</label>
                        <input className="ms-input" name="cashTendered" type="number" value={form.cashTendered} onChange={handleChange} placeholder="0.00" />
                      </div>
                      <div className="se-payment-field">
                        <label className="se-hlabel">CHANGE</label>
                        <input className="ms-input" name="changeAmount" type="number" value={form.changeAmount} onChange={handleChange} placeholder="0.00" />
                      </div>
                    </>
                  )}

                  {form.paymentType === 'UPI' && (
                    <>
                      <div className="se-payment-field">
                        <label className="se-hlabel">UPI NUMBER</label>
                        <input className="ms-input" name="upiNumber" value={form.upiNumber} onChange={handleChange} placeholder="UPI reference" />
                      </div>
                      <div className="se-payment-field">
                        <label className="se-hlabel">UPI TYPE</label>
                        <select className="ms-select" name="upiType" value={form.upiType} onChange={handleChange}>
                          <option value="">Select</option>
                          <option value="GPAY">GPay</option>
                          <option value="PhonePe">PhonePe</option>
                          <option value="Paytm">Paytm</option>
                          <option value="Other">Other</option>
                        </select>
                      </div>
                      <div className="se-payment-field">
                        <label className="se-hlabel">BANK NAME</label>
                        <input className="ms-input" name="bankName" value={form.bankName} onChange={handleChange} />
                      </div>
                    </>
                  )}

                  {form.paymentType === 'Cheque' && (
                    <>
                      <div className="se-payment-field">
                        <label className="se-hlabel">CHEQUE NO</label>
                        <input className="ms-input" name="chequeNo" value={form.chequeNo} onChange={handleChange} />
                      </div>
                      <div className="se-payment-field">
                        <label className="se-hlabel">CHEQUE DATE</label>
                        <input className="ms-input" name="chequeDate" type="date" value={form.chequeDate} onChange={handleChange} />
                      </div>
                      <div className="se-payment-field">
                        <label className="se-hlabel">CHEQUE BANK</label>
                        <input className="ms-input" name="chequeBankName" value={form.chequeBankName} onChange={handleChange} />
                      </div>
                    </>
                  )}

                  {form.paymentType === 'Card' && (
                    <div className="se-payment-field">
                      <label className="se-hlabel">BANK / CARD NAME</label>
                      <input className="ms-input" name="bankName" value={form.bankName} onChange={handleChange} placeholder="e.g. HDFC Visa" />
                    </div>
                  )}

                  {form.paymentType === 'Credit' && (
                    <>
                      <div className="se-payment-field">
                        <label className="se-hlabel">DOWN PAYMENT</label>
                        <input className="ms-input" name="cashCollected" type="number" min="0" value={form.cashCollected} onChange={handleChange} placeholder="0.00" />
                      </div>
                      <div className="se-payment-field">
                        <label className="se-hlabel">BALANCE DUE</label>
                        <input className="ms-input ms-input-disabled" readOnly
                          value={`₹${fmt(Math.max(0, committedGrandTotal - (Number(form.cashCollected) || 0)))}`} />
                      </div>
                      <div className="se-payment-field">
                        <label className="se-hlabel">DUE DATE</label>
                        <input className="ms-input" name="dueDate" type="date" value={form.dueDate} onChange={handleChange} />
                      </div>
                      {!form.customerId && !isValidMobile(normalizeMobile(form.customerMobile)) && (
                        <div className="se-payment-field">
                          <label className="se-hlabel" style={{ color: '#dc2626' }}>CUSTOMER REQUIRED</label>
                          <span className="se-hlabel" style={{ color: '#dc2626', textTransform: 'none' }}>
                            Enter the customer's name and 10-digit mobile
                          </span>
                        </div>
                      )}
                    </>
                  )}

                  {form.paymentType === 'Finance' && (
                    <>
                      <div className="se-payment-field">
                        <label className="se-hlabel">CASH COLLECTED</label>
                        <input className="ms-input" name="cashCollected" type="number" value={form.cashCollected} onChange={handleChange} />
                      </div>
                      <div className="se-payment-field">
                        <label className="se-hlabel">FINANCE AMT</label>
                        <input className="ms-input" name="financeAmt" type="number" value={form.financeAmt} onChange={handleChange} />
                      </div>
                      <div className="se-payment-field">
                        <label className="se-hlabel">FINANCE NAME</label>
                        <input className="ms-input" name="financeName" value={form.financeName} onChange={handleChange} />
                      </div>
                      <div className="se-payment-field">
                        <label className="se-hlabel">EMI TYPE</label>
                        <input className="ms-input" name="emiType" value={form.emiType} onChange={handleChange} />
                      </div>
                      <div className="se-payment-field">
                        <label className="se-hlabel">DOC NO</label>
                        <input
                          className="ms-input"
                          name="docNo"
                          value={form.docNo}
                          onChange={handleChange}
                          placeholder="Document No."
                        />
                      </div>

                    </>
                  )}

                  <div className="se-payment-field se-payment-remarks">
                    <label className="se-hlabel">REMARKS</label>
                    <input className="ms-input" name="notes" value={form.notes} onChange={handleChange} placeholder="Remarks / notes" />
                  </div>
                </div>
              </div>
            </div>

            {/* ── Bottom action bar (secondary actions) ── */}
            <div className="ms-action-bar">
              <div className="ms-action-left">
                <button className="ms-btn ms-btn-delete" onClick={handleDelete} disabled={loading || !selected}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /></svg>
                  DELETE
                </button>
                <button className="ms-btn ms-btn-clear" onClick={handleClear}>CLEAR</button>
              </div>
              <div className="ms-action-right">
                <button className="ms-btn ms-btn-back" onClick={() => navigate('/sales/all')}>BACK</button>
              </div>
            </div>

          </div>

          {/* ── Sticky totals + primary actions panel ─────── */}
          <div className="se-summary-sidebar">
            <div className="se-summary-box">
              <div className="se-summary-row"><span>Total Items</span><span>{items.length}</span></div>
              <div className="se-summary-row"><span>Total Qty</span><span>{totalQty}</span></div>
              <div className="se-summary-row"><span>Sub Total</span><span>₹{fmt(subTotal)}</span></div>
              <div className="se-summary-row se-discount"><span>Discount</span><span>(-) ₹{fmt(totalDiscount)}</span></div>
              <div className="se-summary-rule" />
              <div className="se-summary-row"><span>Taxable Amount</span><span>₹{fmt(taxableAmount)}</span></div>
              <div className="se-summary-row"><span>CGST</span><span>₹{fmt(totalCgst)}</span></div>
              <div className="se-summary-row"><span>SGST</span><span>₹{fmt(totalSgst)}</span></div>
              <div className="se-summary-row"><span>IGST</span><span>₹{fmt(totalIgst)}</span></div>
              <div className="se-summary-row"><span>Round Off</span><span>{roundOff >= 0 ? '+' : ''}{fmt(roundOff)}</span></div>
              <div className="se-summary-rule-strong" />
              <div className="se-summary-total">
                <span>Grand Total (₹)</span><span className="se-total-value">₹{fmt(grandTotal)}</span>
              </div>
            </div>

            <button className="ms-btn ms-btn-add se-primary-btn" onClick={() => handleCreate('SAVED')} disabled={loading || !!selected}>
              <span>+</span> CREATE (F2)
            </button>
            <button className="ms-btn se-primary-btn se-draft-btn" onClick={() => handleCreate('HOLD')} disabled={loading || !!selected}>
              DRAFT
            </button>
            <button className="ms-btn ms-btn-save se-primary-btn" onClick={handleSave} disabled={loading || !selected}>
              SAVE (F2)
            </button>
            <button className="ms-btn se-primary-btn se-print-btn" onClick={() => {
              if (!items.length) {
                showToast('error', 'Add at least one item before printing');
                return;
              }
              setShowTaxInvoice(true);
              setTimeout(() => window.print(), 100);
            }}>
              PRINT (F9)
            </button>
          </div>
          
        </div>

      </div>
      {showTaxInvoice && (
  <TaxInvoicePrint
    form={form}
    items={items}
    invoiceNo={selected?.invoiceNo || 'AUTO'}
    company={company}
  />
)}
    </Saleslayout>
  );
}