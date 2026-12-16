// src/pages/FinanceStatus.jsx
import { useCallback, useEffect, useState } from "react";
import { financeStatusAPI } from "../api/axios";
// import Saleslayout from "../components/Saleslayout";
import "./FinanceStatus.css";

const money = (v) =>
  Number(v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString("en-GB") : "—");
// Local dates — toISOString() is UTC and gives yesterday before 5:30 AM IST
const todayLocal = () => new Date().toLocaleDateString("en-CA");
const monthStartLocal = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString("en-CA");
};

const MODES = ["NEFT", "RTGS", "IMPS", "UPI", "CHEQUE", "CASH"];
const emptyReceipt = () => ({ amount: "", receiptDate: todayLocal(), mode: "NEFT", referenceNo: "", remarks: "" });

export default function FinanceStatus() {
  const [financeNames, setFinanceNames] = useState([]);
  const [financeName, setFinanceName] = useState("");
  const [status, setStatus] = useState("PENDING");
  const [includeDate, setIncludeDate] = useState(true);
  const [fromDate, setFromDate] = useState(monthStartLocal());
  const [toDate, setToDate] = useState(todayLocal());

  const [rows, setRows] = useState([]);
  const [totals, setTotals] = useState({ bills: 0, amount: 0, received: 0, balance: 0 });
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);

  // Receive-money dialog + receipt history
  const [receiveFor, setReceiveFor] = useState(null); // primary row
  const [receipt, setReceipt] = useState(emptyReceipt());
  const [history, setHistory] = useState(null); // { sale, receipts }

  const showToast = (type, msg) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 3500);
  };

  const load = useCallback(async () => {
    if (includeDate && fromDate && toDate && fromDate > toDate) {
      return showToast("error", "From date is after To date");
    }
    setLoading(true);
    try {
      const res = await financeStatusAPI.getFinanceStatus({
        financeName: financeName || undefined,
        filter: status,
        fromDate: includeDate ? fromDate : undefined,
        toDate: includeDate ? toDate : undefined,
      });
      setRows(res?.rows || []);
      setTotals(res?.totals || { bills: 0, amount: 0, received: 0, balance: 0 });
    } catch (e) {
      showToast("error", e.message);
    } finally {
      setLoading(false);
    }
  }, [financeName, status, includeDate, fromDate, toDate]);

  useEffect(() => {
    (async () => {
      try {
        const names = await financeStatusAPI.getFinanceNames();
        setFinanceNames(Array.isArray(names) ? names : []);
      } catch (e) {
        showToast("error", e.message);
      }
    })();
  }, []);

  // Reload whenever a filter changes (Show still works as a manual refresh)
  useEffect(() => { load(); }, [load]);

  const handleClear = () => {
    setFinanceName("");
    setStatus("PENDING");
    setIncludeDate(true);
    setFromDate(monthStartLocal());
    setToDate(todayLocal());
  };

  const handleExport = () => {
    if (rows.length === 0) return showToast("error", "Nothing to export");
    const head = ["Sr", "Invoice No", "Inv Date", "Finance", "Doc No", "Customer", "Mobile", "Sales Person",
      "Item Id", "IMEI", "Product", "Model", "Brand", "Bill Total", "Down Payment", "Finance Amt", "Received", "Balance", "Returned"];
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = rows.map((r, i) => [
      i + 1, r.invoiceNo, fmtDate(r.invoiceDate), r.financeName, r.docNo, r.customerName, r.customerMobile,
      r.salesCode, r.itemId, r.imei, r.prodName, r.model, r.brand,
      r.isPrimaryRow ? r.invoiceTotal : "", r.isPrimaryRow ? r.downPayment : "",
      r.isPrimaryRow ? r.amount : "", r.isPrimaryRow ? r.received : "", r.isPrimaryRow ? r.balance : "",
      r.isPrimaryRow && r.returnedAmount ? r.returnedAmount : "",
    ].map(esc).join(","));
    const csv = "﻿" + [head.map(esc).join(","), ...lines].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `finance-status-${todayLocal()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openReceive = (row) => {
    setReceiveFor(row);
    setReceipt({ ...emptyReceipt(), amount: String(row.balance) });
  };

  const saveReceipt = async () => {
    const amt = Number(receipt.amount);
    if (!(amt > 0)) return showToast("error", "Enter the amount received");
    if (amt > receiveFor.balance + 0.005) return showToast("error", `Only ₹${money(receiveFor.balance)} is due on this bill`);
    if (receipt.mode !== "CASH" && !receipt.referenceNo.trim()) return showToast("error", "Enter the UTR / reference number");
    setLoading(true);
    try {
      await financeStatusAPI.recordFinanceReceipt({
        saleId: receiveFor.saleId,
        amount: amt,
        receiptDate: receipt.receiptDate,
        mode: receipt.mode,
        referenceNo: receipt.referenceNo.trim(),
        remarks: receipt.remarks.trim(),
      });
      showToast("success", `₹${money(amt)} received against ${receiveFor.invoiceNo}`);
      setReceiveFor(null);
      await load();
    } catch (e) {
      showToast("error", e.message);
    } finally {
      setLoading(false);
    }
  };

  const openHistory = async (row) => {
    try {
      const data = await financeStatusAPI.getReceipts(row.saleId);
      setHistory(data);
    } catch (e) {
      showToast("error", e.message);
    }
  };

  return (
    // <Saleslayout>
    <>
      {toast && <div className={`ms-toast ms-toast-${toast.type}`}>{toast.msg}</div>}

      <div className="finance-page">
        <div className="finance-page-header">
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
            <h1>Finance Status</h1>
            <span>Amounts due from finance companies on Finance bills</span>
          </div>
         
          {/* <button className="finance-back-btn" onClick={() => window.history.back()}>← Back</button> */}
        </div>

        {/* FILTERS */}
        <section className="finance-card finance-filter-card">
          <div className="finance-section-title">Finance Status</div>
          <div className="finance-filter-grid">
            <div className="finance-field finance-company-field">
              <label>Finance Company</label>
              <select value={financeName} onChange={(e) => setFinanceName(e.target.value)}>
                <option value="">All finance companies</option>
                {financeNames.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>

            <div className="finance-status-group">
              {[["ALL", "All"], ["PENDING", "Pending"], ["RECEIVED", "Received"]].map(([v, label]) => (
                <label key={v} className="finance-radio">
                  <input type="radio" name="finance-status" checked={status === v} onChange={() => setStatus(v)} />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            <div className="finance-date-group">
              <label className="finance-date-check">
                <input type="checkbox" checked={includeDate} onChange={(e) => setIncludeDate(e.target.checked)} />
                <span>Invoice date</span>
              </label>
              <div className="finance-date-field">
                <label>From</label>
                <input type="date" value={fromDate} disabled={!includeDate} onChange={(e) => setFromDate(e.target.value)} />
              </div>
              <div className="finance-date-field">
                <label>To</label>
                <input type="date" value={toDate} disabled={!includeDate} onChange={(e) => setToDate(e.target.value)} />
              </div>
            </div>

            <div className="finance-action-group">
              <button className="finance-btn finance-btn-primary" onClick={load} disabled={loading}>
                {loading ? "Loading…" : "🔍 Show"}
              </button>
              <button className="finance-btn" onClick={handleExport}>↓ Export</button>
              <button className="finance-btn" onClick={handleClear}>× Clear</button>
            </div>
          </div>
        </section>

        {/* TABLE */}
        <section className="finance-card finance-table-card">
          <div className="finance-table-wrapper">
            <table className="finance-table">
              <thead>
                <tr>
                  <th>Sr No</th>
                  <th>Invoice No</th>
                  <th>Inv Date</th>
                  <th>Customer Name</th>
                  <th>Mobile No</th>
                  <th>Finance / Doc No</th>
                  <th>Sales Person</th>
                  <th>Item / IMEI</th>
                  <th>Product</th>
                  <th>Model · Brand</th>
                  <th className="amount-column">Finance Amt</th>
                  <th className="amount-column">Received</th>
                  <th className="amount-column">Balance</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={14} className="finance-empty">{loading ? "Loading…" : "No finance bills for these filters"}</td></tr>
                ) : (
                  rows.map((row, index) => (
                    <tr key={`${row.saleId}-${index}`} className={row.isPrimaryRow ? "" : "finance-sub-row"}>
                      <td>{index + 1}</td>
                      <td className="invoice-cell">{row.isPrimaryRow ? row.invoiceNo : ""}</td>
                      <td>{row.isPrimaryRow ? fmtDate(row.invoiceDate) : ""}</td>
                      <td className="customer-cell">{row.isPrimaryRow ? row.customerName : ""}</td>
                      <td>{row.isPrimaryRow ? row.customerMobile || "—" : ""}</td>
                      <td>
                        {row.isPrimaryRow && (
                          <>
                            {row.financeName || "—"}
                            {row.docNo && <div className="finance-sub">{row.docNo}</div>}
                          </>
                        )}
                      </td>
                      <td>{row.isPrimaryRow ? row.salesCode || "—" : ""}</td>
                      <td>
                        {row.itemId || "—"}
                        {row.imei && <div className="finance-sub">{row.imei}</div>}
                      </td>
                      <td>{row.prodName || "—"}</td>
                      <td>{[row.model, row.brand].filter(Boolean).join(" · ") || "—"}</td>
                      <td className="amount-column">{row.isPrimaryRow ? `₹${money(row.amount)}` : ""}</td>
                      <td className="amount-column received">{row.isPrimaryRow ? `₹${money(row.received)}` : ""}</td>
                      <td className={`amount-column ${row.balance > 0.005 ? "balance-pending" : "balance-clear"}`}>
                        {row.isPrimaryRow && (
                          <>
                            ₹{money(row.balance)}
                            {row.returnedAmount > 0 && (
                              <div className="finance-return-flag" title={row.returnNotes}>Returned ₹{money(row.returnedAmount)}</div>
                            )}
                          </>
                        )}
                      </td>
                      <td>
                        {row.isPrimaryRow && (
                          <div className="finance-row-actions">
                            {row.balance > 0.005 && (
                              <button className="finance-btn finance-btn-primary finance-btn-sm" onClick={() => openReceive(row)}>Receive</button>
                            )}
                            {row.received > 0 && (
                              <button className="finance-btn finance-btn-sm" onClick={() => openHistory(row)}>History</button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="finance-summary">
            <div className="finance-summary-item">
              <span>Bills</span>
              <strong>{totals.bills}</strong>
            </div>
            <div className="finance-summary-item">
              <span>Finance Amount</span>
              <strong>₹{money(totals.amount)}</strong>
            </div>
            <div className="finance-summary-item">
              <span>Amount Received</span>
              <strong className="received-value">₹{money(totals.received)}</strong>
            </div>
            <div className="finance-summary-item">
              <span>Amount Due</span>
              <strong className="balance-value">₹{money(totals.balance)}</strong>
            </div>
          </div>
        </section>
      </div>

      {/* RECEIVE DIALOG */}
      {receiveFor && (
        <div className="finance-modal-backdrop" onClick={() => !loading && setReceiveFor(null)}>
          <div className="finance-modal" onClick={(e) => e.stopPropagation()}>
            <div className="finance-section-title">Receive from {receiveFor.financeName || "finance company"}</div>
            <div className="finance-modal-meta">
              {receiveFor.invoiceNo} · {receiveFor.customerName} · Due <strong>₹{money(receiveFor.balance)}</strong>
            </div>
            <div className="finance-modal-grid">
              <div className="finance-field">
                <label>Amount *</label>
                <input type="number" min="0" value={receipt.amount}
                  onChange={(e) => setReceipt((r) => ({ ...r, amount: e.target.value }))} />
              </div>
              <div className="finance-date-field">
                <label>Received On *</label>
                <input type="date" value={receipt.receiptDate}
                  onChange={(e) => setReceipt((r) => ({ ...r, receiptDate: e.target.value }))} />
              </div>
              <div className="finance-field">
                <label>Mode *</label>
                <select value={receipt.mode} onChange={(e) => setReceipt((r) => ({ ...r, mode: e.target.value }))}>
                  {MODES.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              <div className="finance-field">
                <label>UTR / Reference {receipt.mode !== "CASH" ? "*" : ""}</label>
                <input value={receipt.referenceNo}
                  onChange={(e) => setReceipt((r) => ({ ...r, referenceNo: e.target.value }))} />
              </div>
              <div className="finance-field finance-modal-wide">
                <label>Remarks</label>
                <input value={receipt.remarks}
                  onChange={(e) => setReceipt((r) => ({ ...r, remarks: e.target.value }))} />
              </div>
            </div>
            <div className="finance-modal-actions">
              <button className="finance-btn" onClick={() => setReceiveFor(null)} disabled={loading}>Cancel</button>
              <button className="finance-btn finance-btn-primary" onClick={saveReceipt} disabled={loading}>
                {loading ? "Saving…" : "Save Receipt"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RECEIPT HISTORY */}
      {history && (
        <div className="finance-modal-backdrop" onClick={() => setHistory(null)}>
          <div className="finance-modal" onClick={(e) => e.stopPropagation()}>
            <div className="finance-section-title">Receipts — {history.sale.invoiceNo}</div>
            <div className="finance-modal-meta">
              {history.sale.financeName || "—"} · Financed ₹{money(history.sale.financeAmt)} · Received ₹{money(history.sale.financeReceivedAmt)}
            </div>
            <table className="finance-table finance-history-table">
              <thead>
                <tr><th>Date</th><th>Mode</th><th>Reference</th><th className="amount-column">Amount</th><th>Remarks</th></tr>
              </thead>
              <tbody>
                {history.receipts.length === 0 ? (
                  <tr><td colSpan={5} className="finance-empty">No receipt records (received before history was kept)</td></tr>
                ) : history.receipts.map((r) => (
                  <tr key={r.id}>
                    <td>{fmtDate(r.receiptDate)}</td>
                    <td>{r.mode}</td>
                    <td>{r.referenceNo || "—"}</td>
                    <td className="amount-column">₹{money(r.amount)}</td>
                    <td>{r.remarks || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="finance-modal-actions">
              <button className="finance-btn" onClick={() => setHistory(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
      </>
    // </Saleslayout>
  );
}
