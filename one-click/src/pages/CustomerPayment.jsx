// src/pages/CustomerPayment.jsx
import { useState, useEffect, useCallback } from 'react';
// customerPaymentAPI goes through the shared `api` instance, whose response
// interceptor already unwraps axios's response — so every call below
// resolves to the backend's JSON body itself (no extra `.data`).
import { customerPaymentAPI } from '../api/axios';
import { useLocation } from 'react-router-dom';
import useDialog from '../hooks/useDialog';
import '../styles/masterStyles.css';
import './CustomerPayment.css';

const SPLIT_MODES = ['CASH', 'UPI', 'BANK', 'CHEQUE', 'CARD'];

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
// Local date (not UTC) — toISOString() gives yesterday's date before 5:30 AM IST
const todayLocal = () => new Date().toLocaleDateString('en-CA');

const newSplit = () => ({
  mode: 'CASH',
  amount: '',
  bankName: '',
  transactionNo: '',
  referenceNo: '',
  transactionDate: '',
});

export default function CustomerPayment() {
  const { askText, dialog } = useDialog();
  const [search, setSearch] = useState('');
  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [summary, setSummary] = useState(null);

  const [filter, setFilter] = useState('OUTSTANDING_ONLY');
  const [invoices, setInvoices] = useState([]);

  const [selectionMode, setSelectionMode] = useState('MANUAL'); // AUTO | MANUAL
  const [autoAmount, setAutoAmount] = useState('');
  const [allocations, setAllocations] = useState([]); // [{saleId, invoiceNumber, invoiceAmount, balanceAmount, allocatedAmount}]

  const [paymentDate, setPaymentDate] = useState(todayLocal());
  const [remarks, setRemarks] = useState('');
  const [splits, setSplits] = useState([newSplit()]);

  const [recentPayments, setRecentPayments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (type, msg) => { setToast({ type, msg }); setTimeout(() => setToast(null), 3500); };
  const fmt = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // ── Customer search ──
  const runCustomerSearch = async () => {
    if (!search.trim()) return;
    try {
      const res = await customerPaymentAPI.searchCustomers(search.trim());
      setCustomers(Array.isArray(res) ? res : []);
    } catch (e) { showToast('error', e.message); }
  };

  const loadOutstandingAndInvoices = useCallback(async (customerId, activeFilter) => {
    setLoading(true);
    try {
      const [summaryRes, gridRes, paymentsRes] = await Promise.all([
        customerPaymentAPI.getOutstandingSummary(customerId),
        customerPaymentAPI.getPendingInvoices(customerId, activeFilter),
        customerPaymentAPI.listPayments({ customerId }),
      ]);
      setSummary(summaryRes);
      setInvoices(Array.isArray(gridRes) ? gridRes : []);
      setRecentPayments(paymentsRes?.records || []);
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  }, []);

  const selectCustomer = (customer) => {
    setSelectedCustomer(customer);
    setCustomers([]);
    setSearch('');
    setAllocations([]);
    setAutoAmount('');
    setSplits([newSplit()]);
    loadOutstandingAndInvoices(customer.id, filter);
  };

  useEffect(() => {
    if (selectedCustomer) loadOutstandingAndInvoices(selectedCustomer.id, filter);
  }, [filter]); // eslint-disable-line

  // Opened from Payment Reminder's "Collect" button: preselect that customer
  const location = useLocation();
  useEffect(() => {
    const c = location.state?.customer;
    if (c?.id) selectCustomer(c);
  }, []); // eslint-disable-line

  // ── Manual selection: toggle a row in/out of allocations ──
  const isSelected = (saleId) => allocations.some(a => a.saleId === saleId);

  const toggleInvoice = (inv) => {
    if (isSelected(inv.id)) {
      setAllocations(prev => prev.filter(a => a.saleId !== inv.id));
    } else {
      setAllocations(prev => [...prev, {
        saleId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        invoiceAmount: inv.invoiceAmount,
        balanceAmount: inv.balanceAmount,
        allocatedAmount: inv.balanceAmount, // default: pay off in full, user can edit down
      }]);
    }
  };

  const updateAllocationAmount = (saleId, value) => {
    setAllocations(prev => prev.map(a => {
      if (a.saleId !== saleId) return a;
      const capped = Math.min(Number(value) || 0, a.balanceAmount);
      return { ...a, allocatedAmount: capped };
    }));
  };

  // ── Auto Select ──
  const runAutoAllocate = async () => {
    if (!selectedCustomer) return showToast('error', 'Select a customer first');
    if (!autoAmount || Number(autoAmount) <= 0) return showToast('error', 'Enter a payment amount');
    setLoading(true);
    try {
      const res = await customerPaymentAPI.autoAllocate(selectedCustomer.id, Number(autoAmount));
      const nonZero = (res?.allocations || []).filter(a => a.allocatedAmount > 0);
      const withDetails = nonZero.map(a => {
        const inv = invoices.find(i => i.id === a.saleId);
        return {
          saleId: a.saleId,
          invoiceNumber: a.invoiceNumber,
          invoiceAmount: inv?.invoiceAmount || 0,
          balanceAmount: inv?.balanceAmount || a.allocatedAmount,
          allocatedAmount: a.allocatedAmount,
        };
      });
      setAllocations(withDetails);
      if (res?.unallocatedAmount > 0) {
        showToast('info', `₹${fmt(res.unallocatedAmount)} could not be allocated — no more outstanding invoices.`);
      }
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  // ── Splits ──
  const addSplit = () => setSplits(prev => [...prev, newSplit()]);
  const removeSplit = (idx) => setSplits(prev => prev.filter((_, i) => i !== idx));
  const updateSplit = (idx, field, value) => setSplits(prev => prev.map((s, i) => (i === idx ? { ...s, [field]: value } : s)));

  const totalSelected = round2(allocations.reduce((s, a) => s + (Number(a.allocatedAmount) || 0), 0));
  const totalSplits = round2(splits.reduce((s, sp) => s + (Number(sp.amount) || 0), 0));

  // Keep the last split's amount in sync with whatever's still unaccounted
  // for, so a single-split payment (the common case) doesn't require the
  // user to manually type the total twice.
  useEffect(() => {
    if (splits.length === 1) {
      setSplits([{ ...splits[0], amount: totalSelected || '' }]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalSelected]);

  const handleSave = async () => {
    if (!selectedCustomer) return showToast('error', 'Select a customer');
    if (allocations.length === 0) return showToast('error', 'Select at least one invoice');
    const zeroAlloc = allocations.find(a => !(Number(a.allocatedAmount) > 0));
    if (zeroAlloc) return showToast('error', `Enter an amount for ${zeroAlloc.invoiceNumber}, or remove it`);
    if (Math.abs(totalSelected - totalSplits) > 0.01) {
      return showToast('error', `Payment splits (₹${fmt(totalSplits)}) must equal selected invoices total (₹${fmt(totalSelected)})`);
    }
    for (const sp of splits) {
      if (!sp.amount || Number(sp.amount) <= 0) return showToast('error', 'Every payment split needs an amount');
      // Same rule the backend enforces — bank name AND transaction no.
      if (sp.mode !== 'CASH' && (!sp.bankName.trim() || !sp.transactionNo.trim())) {
        return showToast('error', `${sp.mode} split needs a bank name and transaction number`);
      }
    }

    setLoading(true);
    try {
      await customerPaymentAPI.create({
        customerId: selectedCustomer.id,
        paymentDate,
        remarks,
        totalAmount: totalSelected,
        items: allocations.map(a => ({ saleId: a.saleId, allocatedAmount: round2(a.allocatedAmount) })),
        payments: splits.map(s => ({
          mode: s.mode,
          amount: round2(s.amount),
          bankName: s.bankName.trim() || undefined,
          transactionNo: s.transactionNo.trim() || undefined,
          referenceNo: s.referenceNo.trim() || undefined,
          transactionDate: s.transactionDate || undefined,
        })),
      });
      showToast('success', 'Payment recorded successfully');
      setAllocations([]);
      setAutoAmount('');
      setSplits([newSplit()]);
      setRemarks('');
      loadOutstandingAndInvoices(selectedCustomer.id, filter);
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  const handleCancelPayment = async (id) => {
    const reason = await askText({
      title: 'Cancel this payment?',
      message: 'The amount goes back onto the bill as unpaid, and a reversal entry is added to the customer ledger.',
      label: 'Reason',
      placeholder: 'e.g. Wrong amount entered',
      confirmText: 'Cancel payment',
      cancelText: 'Keep payment',
      danger: true,
    });
    if (!reason) return;
    setLoading(true);
    try {
      await customerPaymentAPI.cancel(id, reason);
      showToast('success', 'Payment cancelled');
      loadOutstandingAndInvoices(selectedCustomer.id, filter);
    } catch (e) { showToast('error', e.message); }
    finally { setLoading(false); }
  };

  return (
    <>
      {dialog}
      {toast && <div className={`ms-toast ms-toast-${toast.type}`}>{toast.msg}</div>}

      <div className="ms-page">
        <div className="ms-page-header">

          <div>
          {/* <button className="finance-back-btn" onClick={() => window.history.back()}>←</button> */}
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
            <h1 className="ms-page-title">Customer Payment</h1>
            <p className="ms-page-subtitle">Record payments received against outstanding sales invoices</p>
          </div>
        </div>

        {/* ── Customer selection ── */}
        <div className="cp-header-compact">
          <div className="cp-header-grid">
            <div className="se-hfield se-hfield-grow">
              <label className="se-hlabel">CUSTOMER</label>
              {selectedCustomer ? (
                <div className="cp-selected-customer">
                  <span>{selectedCustomer.customerId} — {selectedCustomer.customerName}</span>
                  <button className="cp-change-btn" onClick={() => { setSelectedCustomer(null); setSummary(null); setInvoices([]); setAllocations([]); setAutoAmount(''); setSplits([newSplit()]); setRecentPayments([]); }}>Change</button>
                </div>
              ) : (
                <div className="cp-scan-wrap">
                  <input className="ms-input m-0" value={search}
                    onChange={e => setSearch(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && runCustomerSearch()}
                    placeholder="Search customer by name / mobile / code..." />
                  <button className="ms-btn ms-btn-show" onClick={runCustomerSearch}>SEARCH</button>
                </div>
              )}
              {customers.length > 0 && (
                <div className="cp-customer-suggestions">
                  {customers.map(c => (
                    <div key={c.id} className="cp-customer-row" onClick={() => selectCustomer(c)}>
                      <span className="cp-cust-name">{c.customerName}</span>
                      <span className="cp-cust-meta">{c.customerId} · {c.mobileNo || '—'}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {selectedCustomer && summary && (
          <>
            {/* ── Outstanding summary strip ── */}
            <div className="cp-summary-strip mt-16">
              <div className="cp-summary-cell">
                <span className="cp-summary-label">TOTAL RECEIVABLE</span>
                <span className="cp-summary-value cp-summary-money">₹{fmt(summary.totalOutstanding)}</span>
              </div>
              <div className="cp-summary-cell">
                <span className="cp-summary-label">PENDING BILLS</span>
                <span className="cp-summary-value">{summary.totalPendingBills}</span>
              </div>
              <div className="cp-summary-cell">
                <span className="cp-summary-label">LAST PAYMENT</span>
                <span className="cp-summary-value">{summary.lastPaymentDate ? new Date(summary.lastPaymentDate).toLocaleDateString('en-GB') : '—'}</span>
              </div>
              <div className="cp-summary-cell">
                <span className="cp-summary-label">0–30 DAYS</span>
                <span className="cp-summary-value">₹{fmt(summary.ageing['0-30'])}</span>
              </div>
              <div className="cp-summary-cell">
                <span className="cp-summary-label">31–60 DAYS</span>
                <span className="cp-summary-value">₹{fmt(summary.ageing['31-60'])}</span>
              </div>
              <div className="cp-summary-cell">
                <span className="cp-summary-label">61–90 DAYS</span>
                <span className="cp-summary-value">₹{fmt(summary.ageing['61-90'])}</span>
              </div>
              <div className="cp-summary-cell cp-summary-warn">
                <span className="cp-summary-label">90+ DAYS</span>
                <span className="cp-summary-value">₹{fmt(summary.ageing['90+'])}</span>
              </div>
            </div>

            <div className="cp-layout mt-16">
              {/* ── LEFT: invoice grid + selection controls ── */}
              <div className="cp-layout-main">
                <div className="ms-table-card">
                  <div className="ms-table-header">
                    <span className="ms-table-title">Outstanding Bills</span>
                    <div className="cp-filter-tabs">
                      {['OUTSTANDING_ONLY', 'FULLY_PAID', 'ALL'].map(f => (
                        <button key={f}
                          className={`cp-filter-tab ${filter === f ? 'cp-filter-tab-active' : ''}`}
                          onClick={() => setFilter(f)}>
                          {f === 'OUTSTANDING_ONLY' ? 'Outstanding' : f === 'FULLY_PAID' ? 'Fully Paid' : 'All'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="cp-select-mode-row">
                    <label className="cp-radio">
                      <input type="radio" checked={selectionMode === 'MANUAL'} onChange={() => setSelectionMode('MANUAL')} />
                      Manual Select
                    </label>
                    <label className="cp-radio">
                      <input type="radio" checked={selectionMode === 'AUTO'} onChange={() => setSelectionMode('AUTO')} />
                      Auto Select
                    </label>
                    {selectionMode === 'AUTO' && (
                      <div className="cp-auto-controls">
                        <input className="ms-input m-0" type="number" placeholder="Enter amount received..."
                          value={autoAmount} onChange={e => setAutoAmount(e.target.value)} />
                        <button className="ms-btn ms-btn-show" onClick={runAutoAllocate} disabled={loading}>ALLOCATE</button>
                      </div>
                    )}
                  </div>

                  <div className="ms-table-wrap">
                    <table className="ms-table">
                      <thead>
                        <tr>
                          {selectionMode === 'MANUAL' && <th className="ms-th cp-th-check"></th>}
                          {['Sr.', 'Invoice No', 'Invoice Date', 'Days', 'Invoice Amount', 'Paid', 'Balance', 'Status'].map(h => (
                            <th key={h} className="ms-th">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {invoices.length === 0 ? (
                          <tr><td colSpan={9} className="ms-empty">No invoices found</td></tr>
                        ) : invoices.map((inv, i) => (
                          <tr key={inv.id} className={`ms-tr ${isSelected(inv.id) ? 'cp-row-selected' : ''}`}>
                            {selectionMode === 'MANUAL' && (
                              <td className="ms-td cp-th-check">
                                <input type="checkbox" checked={isSelected(inv.id)}
                                  disabled={inv.status === 'PAID'}
                                  onChange={() => toggleInvoice(inv)} />
                              </td>
                            )}
                            <td className="ms-td">{i + 1}</td>
                            <td className="ms-td cp-inv-no">{inv.invoiceNumber}</td>
                            <td className="ms-td">{new Date(inv.invoiceDate).toLocaleDateString('en-GB')}</td>
                            <td className="ms-td cp-center">{inv.daysPending}</td>
                            <td className="ms-td cp-amount">{fmt(inv.invoiceAmount)}</td>
                            <td className="ms-td cp-amount">{fmt(inv.paidAmount)}</td>
                            <td className="ms-td cp-amount">{fmt(inv.balanceAmount)}</td>
                            <td className="ms-td">
                              <span className={`ms-badge cp-badge-${inv.status.toLowerCase()}`}>{inv.status}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* ── Recent payments for this customer ── */}
                <div className="ms-table-card mt-16">
                  <div className="ms-table-header">
                    <span className="ms-table-title">Recent Payments</span>
                  </div>
                  <div className="ms-table-wrap">
                    <table className="ms-table">
                      <thead>
                        <tr>{['Voucher No', 'Date', 'Amount', 'Status', 'Action'].map(h => <th key={h} className="ms-th">{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {recentPayments.length === 0 ? (
                          <tr><td colSpan={5} className="ms-empty">No payments recorded yet</td></tr>
                        ) : recentPayments.map(p => (
                          <tr key={p.id} className="ms-tr">
                            <td className="ms-td cp-inv-no">{p.voucherNo}</td>
                            <td className="ms-td">{new Date(p.paymentDate).toLocaleDateString('en-GB')}</td>
                            <td className="ms-td cp-amount">{fmt(p.totalAmount)}</td>
                            <td className="ms-td">
                              <span className={`ms-badge ${p.status === 'CANCELLED' ? 'cp-badge-cancelled' : 'cp-badge-paid'}`}>{p.status}</span>
                            </td>
                            <td className="ms-td">
                              {p.status === 'ACTIVE' && (
                                <button className="cp-cancel-link" onClick={() => handleCancelPayment(p.id)}>Cancel</button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* ── RIGHT: selected invoices + payment entry (sticky) ── */}
              <div className="cp-sidebar">
                <div className="cp-sidebar-box">
                  <div className="se-section-label">SELECTED INVOICES</div>
                  {allocations.length === 0 ? (
                    <div className="cp-empty-note">No invoices selected yet</div>
                  ) : (
                    <table className="cp-alloc-table">
                      <tbody>
                        {allocations.map(a => (
                          <tr key={a.saleId}>
                            <td className="cp-inv-no">{a.invoiceNumber}</td>
                            <td>
                              <input className="ms-input m-0 cp-alloc-input" type="number"
                                value={a.allocatedAmount}
                                max={a.balanceAmount}
                                onChange={e => updateAllocationAmount(a.saleId, e.target.value)} />
                            </td>
                            <td>
                              <button className="cp-remove-alloc" onClick={() => toggleInvoice({ id: a.saleId })}>✕</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  <div className="cp-selected-total">
                    <span>Selected Value</span>
                    <strong>₹{fmt(totalSelected)}</strong>
                  </div>
                </div>

                <div className="cp-sidebar-box">
                  <div className="se-section-label">PAYMENT DETAILS</div>
                  <div className="se-hfield mb-8">
                    <label className="se-hlabel">PAYMENT DATE</label>
                    <input className="ms-input" type="date" value={paymentDate} onChange={e => setPaymentDate(e.target.value)} />
                  </div>

                  {splits.map((sp, idx) => (
                    <div key={idx} className="cp-split-row">
                      <select className="ms-select cp-split-mode" value={sp.mode} onChange={e => updateSplit(idx, 'mode', e.target.value)}>
                        {SPLIT_MODES.map(m => <option key={m} value={m}>{m}</option>)}
                      </select>
                      <input className="ms-input cp-split-amount" type="number" placeholder="Amount"
                        value={sp.amount} onChange={e => updateSplit(idx, 'amount', e.target.value)} />
                      {splits.length > 1 && (
                        <button className="cp-remove-alloc" onClick={() => removeSplit(idx)}>✕</button>
                      )}
                      {sp.mode !== 'CASH' && (
                        <div className="cp-split-detail-row">
                          <input className="ms-input m-0" placeholder="Bank name *" value={sp.bankName} onChange={e => updateSplit(idx, 'bankName', e.target.value)} />
                          <input className="ms-input m-0" placeholder="Transaction No. *" value={sp.transactionNo} onChange={e => updateSplit(idx, 'transactionNo', e.target.value)} />
                          <input className="ms-input m-0" placeholder="Reference No." value={sp.referenceNo} onChange={e => updateSplit(idx, 'referenceNo', e.target.value)} />
                          <input className="ms-input m-0" type="date" title="Transaction date" value={sp.transactionDate} onChange={e => updateSplit(idx, 'transactionDate', e.target.value)} />
                        </div>
                      )}
                    </div>
                  ))}
                  <button className="cp-add-split-btn" onClick={addSplit}>+ Add Split</button>

                  <div className={`cp-split-total ${Math.abs(totalSplits - totalSelected) > 0.01 ? 'cp-split-mismatch' : ''}`}>
                    <span>Split Total</span>
                    <strong>₹{fmt(totalSplits)}</strong>
                  </div>

                  <div className="se-hfield mt-8">
                    <label className="se-hlabel">REMARKS</label>
                    <input className="ms-input" value={remarks} onChange={e => setRemarks(e.target.value)} placeholder="Remarks (optional)" />
                  </div>

                  <button className="ms-btn ms-btn-save cp-save-btn" onClick={handleSave} disabled={loading}>
                    SAVE PAYMENT
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}