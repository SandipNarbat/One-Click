import React, { useMemo, useState } from "react";
import "./FinanceStatus.css";

const initialRows = [
  {
    invoiceNo: "000158/26-27",
    invDate: "01/Sep/2026",
    customerName: "PRIYA PANDEY",
    mobileNo: "7021138864",
    salesCode: "MANOJ NAGAR",
    itemId: "000100005005",
    prodName: "MOBILES",
    model: "GALAXY A17 5G",
    brand: "SAMSUNG",
    amount: 25000,
    received: 0,
  },
  {
    invoiceNo: "000171/26-27",
    invDate: "20/Aug/2026",
    customerName: "ASMA SATHE",
    mobileNo: "8390930255",
    salesCode: "MANOJ NAGAR",
    itemId: "000100005006",
    prodName: "MOBILES",
    model: "GALAXY F36 5G",
    brand: "SAMSUNG",
    amount: 42000,
    received: 0,
  },
  {
    invoiceNo: "000175/26-27",
    invDate: "23/Aug/2026",
    customerName: "HARESH RAMANLAL",
    mobileNo: "9867979044",
    salesCode: "MANOJ NAGAR",
    itemId: "000100005028",
    prodName: "MOBILES",
    model: "GALAXY A07 5G",
    brand: "SAMSUNG",
    amount: 35000,
    received: 0,
  },
  {
    invoiceNo: "000176/26-27",
    invDate: "23/Aug/2026",
    customerName: "ASHLEY AGNELO DSOU",
    mobileNo: "8286581617",
    salesCode: "MANOJ NAGAR",
    itemId: "000100005072",
    prodName: "MOBILES",
    model: "GALAXY S26",
    brand: "SAMSUNG",
    amount: 42780.60,
    received: 0,
  },
  {
    invoiceNo: "000189/26-27",
    invDate: "01/Sep/2026",
    customerName: "LAXMI RANJEET KUMARI",
    mobileNo: "7249364504",
    salesCode: "MANOJ NAGAR",
    itemId: "000100005049",
    prodName: "MOBILES",
    model: "GALAXY A17 5G",
    brand: "SAMSUNG",
    amount: 23592.88,
    received: 0,
  },
];

const money = (value) =>
  Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export default function FinanceStatus() {
  const [financeName, setFinanceName] = useState("BAJAJ FINANCE");
  const [status, setStatus] = useState("ALL");
  const [includeDate, setIncludeDate] = useState(true);

  const [fromDate, setFromDate] = useState("2026-09-01");
  const [toDate, setToDate] = useState("2026-09-15");

  const [rows, setRows] = useState(initialRows);

  const filteredRows = useMemo(() => {
    if (status === "PENDING") {
      return rows.filter((r) => r.received < r.amount);
    }

    if (status === "RECEIVED") {
      return rows.filter((r) => r.received >= r.amount);
    }

    return rows;
  }, [rows, status]);

  const totalAmount = filteredRows.reduce(
    (sum, row) => sum + Number(row.amount || 0),
    0
  );

  const amountReceived = filteredRows.reduce(
    (sum, row) => sum + Number(row.received || 0),
    0
  );

  const amountBalance = totalAmount - amountReceived;

  const handleShow = () => {
    // Replace this with your API call.
    console.log({
      financeName,
      status,
      includeDate,
      fromDate,
      toDate,
    });
  };

  const handleClear = () => {
    setFinanceName("");
    setStatus("ALL");
    setIncludeDate(true);
    setFromDate("2026-09-01");
    setToDate("2026-09-15");
    setRows([]);
  };

  const handleExport = () => {
    console.log("Export finance status");
  };

  return (
    <div className="finance-page">

      {/* PAGE HEADER */}
      <div className="finance-page-header">
        <div>
          <h1>Finance Status</h1>
          <span>Finance tracking & payment status</span>
        </div>

        <button
          className="finance-back-btn"
          onClick={() => window.history.back()}
        >
          ← Back
        </button>
      </div>

      {/* FILTER PANEL */}
      <section className="finance-card finance-filter-card">

        <div className="finance-section-title">
          Finance Status
        </div>

        <div className="finance-filter-grid">

          {/* Finance */}
          <div className="finance-field finance-company-field">
            <label>Select Finance Name</label>

            <select
              value={financeName}
              onChange={(e) => setFinanceName(e.target.value)}
            >
              <option value="">Select Finance</option>
              <option value="BAJAJ FINANCE">BAJAJ FINANCE</option>
              <option value="HDFC FINANCE">HDFC FINANCE</option>
              <option value="ICICI FINANCE">ICICI FINANCE</option>
              <option value="HOME CREDIT">HOME CREDIT</option>
              <option value="IDFC FIRST BANK">IDFC FIRST BANK</option>
            </select>
          </div>

          {/* Status */}
          <div className="finance-status-group">

            <label className="finance-radio">
              <input
                type="radio"
                name="finance-status"
                checked={status === "ALL"}
                onChange={() => setStatus("ALL")}
              />
              <span>All</span>
            </label>

            <label className="finance-radio">
              <input
                type="radio"
                name="finance-status"
                checked={status === "PENDING"}
                onChange={() => setStatus("PENDING")}
              />
              <span>Pending</span>
            </label>

            <label className="finance-radio">
              <input
                type="radio"
                name="finance-status"
                checked={status === "RECEIVED"}
                onChange={() => setStatus("RECEIVED")}
              />
              <span>Received</span>
            </label>

          </div>

          {/* Date */}
          <div className="finance-date-group">

            <label className="finance-date-check">
              <input
                type="checkbox"
                checked={includeDate}
                onChange={(e) => setIncludeDate(e.target.checked)}
              />
              <span>Includes Date</span>
            </label>

            <div className="finance-date-field">
              <label>From</label>
              <input
                type="date"
                value={fromDate}
                disabled={!includeDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </div>

            <div className="finance-date-field">
              <label>To</label>
              <input
                type="date"
                value={toDate}
                disabled={!includeDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>

          </div>

          {/* Buttons */}
          <div className="finance-action-group">

            <button
              className="finance-btn finance-btn-primary"
              onClick={handleShow}
            >
              🔍 Show
            </button>

            <button
              className="finance-btn"
              onClick={handleExport}
            >
              ↓ Export
            </button>

            <button
              className="finance-btn"
              onClick={handleClear}
            >
              × Clear
            </button>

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
                <th>Sales Code</th>
                <th>ItemId</th>
                <th>ProdName</th>
                <th>Model</th>
                <th>Brand</th>
                <th className="amount-column">Amount</th>
                <th className="amount-column">Received</th>
                <th className="amount-column">Balance</th>
              </tr>
            </thead>

            <tbody>
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan="13"
                    className="finance-empty"
                  >
                    No finance records found
                  </td>
                </tr>
              ) : (
                filteredRows.map((row, index) => {

                  const balance =
                    Number(row.amount || 0) -
                    Number(row.received || 0);

                  return (
                    <tr key={`${row.invoiceNo}-${index}`}>

                      <td>{index + 1}</td>

                      <td className="invoice-cell">
                        {row.invoiceNo}
                      </td>

                      <td>{row.invDate}</td>

                      <td className="customer-cell">
                        {row.customerName}
                      </td>

                      <td>{row.mobileNo}</td>

                      <td>{row.salesCode}</td>

                      <td>{row.itemId}</td>

                      <td>{row.prodName}</td>

                      <td>{row.model}</td>

                      <td>{row.brand}</td>

                      <td className="amount-column">
                        ₹{money(row.amount)}
                      </td>

                      <td className="amount-column received">
                        ₹{money(row.received)}
                      </td>

                      <td
                        className={`amount-column ${
                          balance > 0
                            ? "balance-pending"
                            : "balance-clear"
                        }`}
                      >
                        ₹{money(balance)}
                      </td>

                    </tr>
                  );
                })
              )}
            </tbody>

          </table>

        </div>

        {/* SUMMARY */}
        <div className="finance-summary">

          <div className="finance-summary-spacer" />

          <div className="finance-summary-item">
            <span>Total Amount</span>
            <strong>
              ₹{money(totalAmount)}
            </strong>
          </div>

          <div className="finance-summary-item">
            <span>Amount Received</span>
            <strong className="received-value">
              ₹{money(amountReceived)}
            </strong>
          </div>

          <div className="finance-summary-item">
            <span>Amount Balance</span>
            <strong className="balance-value">
              ₹{money(amountBalance)}
            </strong>
          </div>

        </div>

      </section>

    </div>
  );
}