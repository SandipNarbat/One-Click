// src/pages/BuyBack.jsx
import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { buybackAPI } from "../api/axios";
import useEnterNavigation from '../hooks/useEnterNavigation';

import "../styles/masterStyles.css";
import "./BuyBack.css";

// ── Constants ─────────────────────────────────────────────────
const CONDITIONS = ["Excellent", "Good", "Fair", "Poor"];
const PAYMENT_MODES = ["Cash", "UPI", "Bank Transfer", "Cheque", "NEFT", "RTGS"];
const STORAGE_OPTIONS = ["32 GB", "64 GB", "128 GB", "256 GB", "512 GB", "1 TB"];
const RAM_OPTIONS = ["2 GB", "3 GB", "4 GB", "6 GB", "8 GB", "12 GB", "16 GB"];

const fmt = (n) =>
    n != null ? `₹${Number(n).toLocaleString("en-IN")}` : "—";

const fmtDate = (d) =>
    d ? new Date(d).toLocaleDateString("en-GB") : "—";

// ── Empty form states ─────────────────────────────────────────
const emptyBuybackForm = {
    buybackDate: new Date().toISOString().slice(0, 10),
    sellerName: "",
    sellerMobile: "",
    sellerEmail: "",
    sellerAddress: "",
    sellerAadhar: "",
    brand: "",
    model: "",
    variant: "",
    imei1: "",
    imei2: "",
    serialNumber: "",
    storage: "",
    ram: "",
    color: "",
    condition: "",
    batteryHealth: "",
    accessories: "",
    visibleDamage: "",
    warrantyInfo: "",
    description: "",
    buybackPrice: "",
};

const emptySellForm = {
    buyerName: "",
    buyerMobile: "",
    buyerEmail: "",
    buyerAddress: "",
    buyerAadhar: "",
    salePrice: "",
    saleDate: new Date().toISOString().slice(0, 10),
    salePaymentMode: "Cash",
    discount: "0",
    saleRemarks: "",
};

// ══════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ══════════════════════════════════════════════════════════════
export default function BuyBack() {
    const navigate = useNavigate();
    const pageRef = useRef(null);
    useEnterNavigation(pageRef);

    // ── Data states ──
    const [buybacks, setBuybacks] = useState([]);
    const [summary, setSummary] = useState(null);
    const [loading, setLoading] = useState(false);
    const [toast, setToast] = useState(null);

    // ── Filter states ──
    const [filterStatus, setFilterStatus] = useState("");
    const [filterSearch, setFilterSearch] = useState("");

    // ── Modal states ──
    const [showAddModal, setShowAddModal] = useState(false);
    const [showSellModal, setShowSellModal] = useState(false);
    const [showViewModal, setShowViewModal] = useState(false);
    const [showEditModal, setShowEditModal] = useState(false);

    // ── Form states ──
    const [buybackForm, setBuybackForm] = useState({ ...emptyBuybackForm });
    const [sellForm, setSellForm] = useState({ ...emptySellForm });
    const [selectedBuyback, setSelectedBuyback] = useState(null);
    const [editForm, setEditForm] = useState({ ...emptyBuybackForm });
    const [saving, setSaving] = useState(false);

    // ── Toast helper ──
    const showToast = (type, msg) => {
        setToast({ type, msg });
        setTimeout(() => setToast(null), 3500);
    };

    // ── Load data ──
    const loadBuybacks = useCallback(async () => {
        setLoading(true);
        try {
            const params = {};
            if (filterStatus) params.status = filterStatus;
            if (filterSearch) params.search = filterSearch;
            const res = await buybackAPI.getAll(params);
            setBuybacks(res.data || []);
        } catch (e) {
            showToast("error", e.message);
        } finally {
            setLoading(false);
        }
    }, [filterStatus, filterSearch]);

    const loadSummary = useCallback(async () => {
        try {
            const res = await buybackAPI.getSummary();
            setSummary(res.data);
        } catch { }
    }, []);

    useEffect(() => {
        loadBuybacks();
        loadSummary();
    }, [loadBuybacks, loadSummary]);

    // ── Add BuyBack ──
    const handleAddSubmit = async () => {
        if (!buybackForm.sellerName.trim()) return showToast("error", "Seller Name is required");
        if (!buybackForm.brand.trim()) return showToast("error", "Brand is required");
        if (!buybackForm.model.trim()) return showToast("error", "Model is required");
        if (!buybackForm.buybackPrice || Number(buybackForm.buybackPrice) < 0) {
            return showToast("error", "Buyback price must be ≥ 0");
        }

        if (buybackForm.imei1 && !/^\d{15}$/.test(buybackForm.imei1)) {
            return showToast("error", "IMEI 1 must be exactly 15 digits");
        }
        if (buybackForm.imei2 && !/^\d{15}$/.test(buybackForm.imei2)) {
            return showToast("error", "IMEI 2 must be exactly 15 digits");
        }

        setSaving(true);
        try {
            await buybackAPI.create(buybackForm);
            showToast("success", "BuyBack created successfully!");
            setShowAddModal(false);
            setBuybackForm({ ...emptyBuybackForm });
            loadBuybacks();
            loadSummary();
        } catch (e) {
            showToast("error", e.message);
        } finally {
            setSaving(false);
        }
    };

    // ── Edit BuyBack ──
    const openEditModal = (bb) => {
        setSelectedBuyback(bb);
        setEditForm({
            buybackDate: bb.buybackDate ? bb.buybackDate.slice(0, 10) : "",
            sellerName: bb.sellerName || "",
            sellerMobile: bb.sellerMobile || "",
            sellerEmail: bb.sellerEmail || "",
            sellerAddress: bb.sellerAddress || "",
            sellerAadhar: bb.sellerAadhar || "",
            brand: bb.brand || "",
            model: bb.model || "",
            variant: bb.variant || "",
            imei1: bb.imei1 || "",
            imei2: bb.imei2 || "",
            serialNumber: bb.serialNumber || "",
            storage: bb.storage || "",
            ram: bb.ram || "",
            color: bb.color || "",
            condition: bb.condition || "",
            batteryHealth: bb.batteryHealth || "",
            accessories: bb.accessories || "",
            visibleDamage: bb.visibleDamage || "",
            warrantyInfo: bb.warrantyInfo || "",
            description: bb.description || "",
            buybackPrice: bb.buybackPrice || "",
        });
        setShowEditModal(true);
    };

    const handleEditSubmit = async () => {
        if (!editForm.sellerName.trim()) return showToast("error", "Seller Name is required");
        if (!editForm.brand.trim()) return showToast("error", "Brand is required");
        if (!editForm.model.trim()) return showToast("error", "Model is required");
        if (!editForm.buybackPrice || Number(editForm.buybackPrice) < 0) {
            return showToast("error", "Buyback price must be ≥ 0");
        }

        setSaving(true);
        try {
            await buybackAPI.update(selectedBuyback.id, editForm);
            showToast("success", "BuyBack updated successfully!");
            setShowEditModal(false);
            loadBuybacks();
            loadSummary();
        } catch (e) {
            showToast("error", e.message);
        } finally {
            setSaving(false);
        }
    };

    // ── Sell BuyBack ──
    const openSellModal = (bb) => {
        setSelectedBuyback(bb);
        setSellForm({ ...emptySellForm });
        setShowSellModal(true);
    };

    const handleSellSubmit = async () => {
        if (!sellForm.buyerName.trim()) return showToast("error", "Buyer Name is required");
        if (!sellForm.salePrice || Number(sellForm.salePrice) < 0) {
            return showToast("error", "Sale price must be ≥ 0");
        }

        setSaving(true);
        try {
            await buybackAPI.sell(selectedBuyback.id, sellForm);
            showToast("success", "Phone sold successfully!");
            setShowSellModal(false);
            loadBuybacks();
            loadSummary();
        } catch (e) {
            showToast("error", e.message);
        } finally {
            setSaving(false);
        }
    };

    // ── Cancel BuyBack ──
    const handleCancel = async (bb) => {
        if (!window.confirm(`Cancel BuyBack ${bb.buybackNo}? This cannot be undone.`)) return;
        try {
            await buybackAPI.cancel(bb.id);
            showToast("success", "BuyBack cancelled");
            loadBuybacks();
            loadSummary();
        } catch (e) {
            showToast("error", e.message);
        }
    };

    // ── View details ──
    const openViewModal = (bb) => {
        setSelectedBuyback(bb);
        setShowViewModal(true);
    };

    // ── Search ──
    const handleSearch = () => loadBuybacks();
    const clearSearch = () => {
        setFilterStatus("");
        setFilterSearch("");
    };

    // ── Computed display values ──
    const resultsLabel = useMemo(
        () => `${buybacks.length} Record${buybacks.length !== 1 ? "s" : ""}`,
        [buybacks.length]
    );

    // ══════════════════════════════════════════════════════════════
    // RENDER
    // ══════════════════════════════════════════════════════════════
    return (
        <div  ref={pageRef} className="ms-page">
            {/* Toast */}
            {toast && (
                <div className={`ms-toast ms-toast-${toast.type}`}>{toast.msg}</div>
            )}

            {/* ── Page Header ──────────────────────────── */}
            <div className="ms-page-header">
                <div className="ms-page-header-wrapper">

                    <button
                        className="ms-btn ms-btn-clear"
                        onClick={() => navigate("/")}
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            marginBottom: 12,
                            padding: "6px 12px",
                            fontSize: 13,
                            fontWeight: 600,
                            cursor: "pointer",
                        }}
                    >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <line x1="19" y1="12" x2="5" y2="12" />
                            <polyline points="12 19 5 12 12 5" />
                        </svg>
                    </button>
                    <div className="ms-page-title-wrapper">
                        <h1 className="ms-page-title">Buy Back</h1>
                        <p className="ms-page-subtitle" style={{ marginTop: 8 }}>
                            Purchase used phones from sellers and track resale profit/loss
                        </p>
                    </div>
                </div>
                <div style={{ display: "flex", gap: 10, alignItems: "flex-end" }}>
                    <button
                        className="ms-btn ms-btn-add" style={{ padding: "24px 16px", fontSize: 14, fontWeight: 600, cursor: "pointer", borderRadius: 12 }}
                        onClick={() => {
                            setBuybackForm({ ...emptyBuybackForm });
                            setShowAddModal(true);
                        }}
                    >
                        <span>+</span> ADD BUY BACK
                    </button>
                </div>
            </div>

            {/* ── Summary Cards ────────────────────────── */}
            {summary && (
                <div className="bb-summary-grid">
                    <div className="bb-summary-card">
                        <span className="bb-summary-label">Total BuyBacks</span>
                        <span className="bb-summary-value">{summary.totalBuyBacks}</span>
                    </div>
                    <div className="bb-summary-card bb-card-available">
                        <span className="bb-summary-label">Available</span>
                        <span className="bb-summary-value">{summary.available}</span>
                    </div>
                    <div className="bb-summary-card bb-card-sold">
                        <span className="bb-summary-label">Sold</span>
                        <span className="bb-summary-value">{summary.sold}</span>
                    </div>
                    <div className="bb-summary-card">
                        <span className="bb-summary-label">Total BuyBack Cost</span>
                        <span className="bb-summary-value">{fmt(summary.totalBuybackCost)}</span>
                    </div>
                    <div className="bb-summary-card">
                        <span className="bb-summary-label">Sales Revenue</span>
                        <span className="bb-summary-value">{fmt(summary.totalSalesRevenue)}</span>
                    </div>
                    <div className="bb-summary-card bb-card-pl">
                        <span className="bb-summary-label">Net Profit / Loss</span>
                        <span
                            className={`bb-summary-value ${summary.netProfitLoss >= 0 ? "bb-profit" : "bb-loss"
                                }`}
                        >
                            {summary.netProfitLoss >= 0 ? "+" : "−"}
                            {fmt(Math.abs(summary.netProfitLoss))}
                        </span>
                    </div>
                </div>
            )}

            {/* ── Filters Bar ─────────────────────────── */}
            <div className="ms-card mt-16">
                <div className="bb-filter-bar">
                    <div className="ms-field" style={{ flex: 2, minWidth: 200 }}>
                        <label className="ms-label">Search</label>
                        <input
                            className="ms-input"
                            placeholder="Search by BB No, Seller, Buyer, Brand, Model, IMEI…"
                            value={filterSearch}
                            onChange={(e) => setFilterSearch(e.target.value)}
                            onKeyDown={(e) => e.key === "Enter" && handleSearch()}
                        />
                    </div>
                    <div className="ms-field" style={{ flex: 1, minWidth: 140 }}>
                        <label className="ms-label">Status Filter</label>
                        <select
                            className="ms-select"
                            value={filterStatus}
                            onChange={(e) => setFilterStatus(e.target.value)}
                        >
                            <option value="">All Statuses</option>
                            <option value="AVAILABLE">Available</option>
                            <option value="SOLD">Sold</option>
                            <option value="CANCELLED">Cancelled</option>
                        </select>
                    </div>
                    <div style={{ display: "flex", gap: 8, alignItems: "flex-end", marginTop: 12 }}>
                        <button className="ms-btn ms-btn-show" onClick={handleSearch} disabled={loading}>
                            SEARCH
                        </button>
                        <button className="ms-btn ms-btn-clear" onClick={clearSearch}>
                            CLEAR
                        </button>
                    </div>
                </div>
            </div>

            {/* ── BuyBack Table ────────────────────────── */}
            <div className="ms-table-card mt-16">
                <div className="ms-table-header">
                    <span className="ms-table-title">
                        BuyBack Records
                        <span className="ms-badge" style={{ marginLeft: 10 }}>
                            {resultsLabel}
                        </span>
                    </span>
                </div>

                <div className="ms-table-wrap">
                    <table className="ms-table">
                        <thead>
                            <tr>
                                {[
                                    "Sr.",
                                    "Date",
                                    "BB No",
                                    "Seller",
                                    "Phone",
                                    "IMEI",
                                    "BuyBack Price",
                                    "Status",
                                    "Sold To",
                                    "Sale Price",
                                    "Profit/Loss",
                                    "Actions",
                                ].map((h) => (
                                    <th key={h} className="ms-th">
                                        {h}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {buybacks.length === 0 ? (
                                <tr>
                                    <td colSpan={12} className="ms-empty">
                                        {loading ? "Loading…" : "No BuyBack records found"}
                                    </td>
                                </tr>
                            ) : (
                                buybacks.map((bb, i) => (
                                    <tr key={bb.id} className="ms-tr">
                                        <td className="ms-td">{i + 1}</td>
                                        <td className="ms-td">{fmtDate(bb.buybackDate)}</td>
                                        <td className="ms-td" style={{ fontWeight: 700, color: "#a78bfa" }}>
                                            {bb.buybackNo}
                                        </td>
                                        <td className="ms-td">
                                            {bb.sellerName || "—"}
                                            {bb.sellerMobile && (
                                                <div style={{ fontSize: 10, color: "var(--text-muted)", marginTop: 4 }}>
                                                    {bb.sellerMobile}
                                                </div>
                                            )}
                                        </td>
                                        <td className="ms-td bb-td-phone">
                                            {bb.brand} {bb.model}
                                            {bb.variant && ` ${bb.variant}`}
                                            {bb.storage && (
                                                <div style={{ fontSize: 10, color: "var(--text-muted)", marginTop: 4 }}>
                                                    {bb.storage}{bb.ram ? ` / ${bb.ram}` : ""}{bb.color ? ` / ${bb.color}` : ""}
                                                </div>
                                            )}
                                        </td>
                                        <td className="ms-td" style={{ fontSize: 11, fontFamily: "monospace" }}>
                                            {bb.imei1 || "—"}
                                        </td>
                                        <td className="ms-td bb-td-amount">{fmt(bb.buybackPrice)}</td>
                                        <td className="ms-td">
                                            <span className={`bb-badge bb-badge-${bb.status.toLowerCase()}`}>
                                                {bb.status}
                                            </span>
                                        </td>
                                        <td className="ms-td">
                                            {bb.status === "SOLD" ? (
                                                <>
                                                    {bb.buyerName || "—"}
                                                    {bb.buyerMobile && (
                                                        <div style={{ fontSize: 10, color: "var(--text-muted)", marginTop: 4 }}>
                                                            {bb.buyerMobile}
                                                        </div>
                                                    )}
                                                </>
                                            ) : (
                                                "—"
                                            )}
                                        </td>
                                        <td className="ms-td bb-td-amount">
                                            {bb.status === "SOLD" ? fmt(bb.salePrice) : "—"}
                                        </td>
                                        <td className="ms-td">
                                            {bb.status === "SOLD" ? (
                                                <span className={bb.profitLoss >= 0 ? "bb-profit" : "bb-loss"}>
                                                    {bb.profitLoss >= 0 ? "+" : "−"}
                                                    {fmt(Math.abs(bb.profitLoss))}
                                                    <span style={{ fontSize: 10, marginLeft: 4, opacity: 0.7 }}>
                                                        ({bb.profitLossPercent >= 0 ? "+" : ""}
                                                        {bb.profitLossPercent?.toFixed(1)}%)
                                                    </span>
                                                </span>
                                            ) : (
                                                <span className="bb-na">N/A</span>
                                            )}
                                        </td>
                                        <td className="ms-td">
                                            <div className="bb-actions">
                                                <button className="bb-act-btn bb-act-view" onClick={() => openViewModal(bb)}>
                                                    VIEW
                                                </button>
                                                {bb.status === "AVAILABLE" && (
                                                    <>
                                                        <button className="bb-act-btn bb-act-edit" onClick={() => openEditModal(bb)}>
                                                            EDIT
                                                        </button>
                                                        <button className="bb-act-btn bb-act-sell" onClick={() => openSellModal(bb)}>
                                                            SELL
                                                        </button>
                                                        <button className="bb-act-btn bb-act-cancel" onClick={() => handleCancel(bb)}>
                                                            CANCEL
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
                <div className="ms-table-footer">
                    Total Records: {buybacks.length}
                </div>
            </div>

            {/* ══════════════════════════════════════════════════════════════
          ADD BUYBACK MODAL
          ══════════════════════════════════════════════════════════════ */}
            {showAddModal && (
                <div className="bb-modal-overlay" onClick={() => setShowAddModal(false)}>
                    <div className="bb-modal bb-modal-lg" onClick={(e) => e.stopPropagation()}>
                        <div className="bb-modal-header">
                            <span className="bb-modal-title">Add Buy Back</span>
                            <button className="bb-modal-close" onClick={() => setShowAddModal(false)}>×</button>
                        </div>

                        {/* Seller Details */}
                        <div className="bb-form-section">
                            <div className="bb-form-section-title">Seller Details (Entered at Buy Time)</div>
                            <div className="bb-form-grid">
                                <div className="ms-field">
                                    <label className="ms-label">Seller Name *</label>
                                    <input
                                        className="ms-input"
                                        value={buybackForm.sellerName}
                                        onChange={(e) => setBuybackForm((f) => ({ ...f, sellerName: e.target.value }))}
                                        placeholder="Enter seller full name"
                                    />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Mobile Number</label>
                                    <input
                                        className="ms-input"
                                        value={buybackForm.sellerMobile}
                                        onChange={(e) => setBuybackForm((f) => ({ ...f, sellerMobile: e.target.value }))}
                                        placeholder="10-digit mobile number"
                                    />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Email</label>
                                    <input
                                        className="ms-input"
                                        type="email"
                                        value={buybackForm.sellerEmail}
                                        onChange={(e) => setBuybackForm((f) => ({ ...f, sellerEmail: e.target.value }))}
                                        placeholder="seller@example.com"
                                    />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Aadhar Card No</label>
                                    <input
                                        className="ms-input"
                                        value={buybackForm.sellerAadhar}
                                        onChange={(e) => setBuybackForm((f) => ({ ...f, sellerAadhar: e.target.value }))}
                                        placeholder="12-digit Aadhar number"
                                    />
                                </div>
                                <div className="ms-field bb-form-full">
                                    <label className="ms-label">Address</label>
                                    <input
                                        className="ms-input"
                                        value={buybackForm.sellerAddress}
                                        onChange={(e) => setBuybackForm((f) => ({ ...f, sellerAddress: e.target.value }))}
                                        placeholder="Seller full address"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Phone Details */}
                        <div className="bb-form-section">
                            <div className="bb-form-section-title">Phone Details</div>
                            <div className="bb-form-grid">
                                <div className="ms-field">
                                    <label className="ms-label">Brand *</label>
                                    <input className="ms-input" value={buybackForm.brand} onChange={(e) => setBuybackForm((f) => ({ ...f, brand: e.target.value }))} placeholder="e.g. Apple, Samsung" />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Model *</label>
                                    <input className="ms-input" value={buybackForm.model} onChange={(e) => setBuybackForm((f) => ({ ...f, model: e.target.value }))} placeholder="e.g. iPhone 14 Pro" />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Variant</label>
                                    <input className="ms-input" value={buybackForm.variant} onChange={(e) => setBuybackForm((f) => ({ ...f, variant: e.target.value }))} placeholder="e.g. Pro Max" />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">IMEI 1</label>
                                    <input className="ms-input" value={buybackForm.imei1} onChange={(e) => setBuybackForm((f) => ({ ...f, imei1: e.target.value }))} placeholder="15-digit IMEI" maxLength={15} />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">IMEI 2</label>
                                    <input className="ms-input" value={buybackForm.imei2} onChange={(e) => setBuybackForm((f) => ({ ...f, imei2: e.target.value }))} placeholder="15-digit IMEI" maxLength={15} />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Serial Number</label>
                                    <input className="ms-input" value={buybackForm.serialNumber} onChange={(e) => setBuybackForm((f) => ({ ...f, serialNumber: e.target.value }))} />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Storage</label>
                                    <select className="ms-select" value={buybackForm.storage} onChange={(e) => setBuybackForm((f) => ({ ...f, storage: e.target.value }))}>
                                        <option value="">Select</option>
                                        {STORAGE_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                                    </select>
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">RAM</label>
                                    <select className="ms-select" value={buybackForm.ram} onChange={(e) => setBuybackForm((f) => ({ ...f, ram: e.target.value }))}>
                                        <option value="">Select</option>
                                        {RAM_OPTIONS.map((r) => <option key={r} value={r}>{r}</option>)}
                                    </select>
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Color</label>
                                    <input className="ms-input" value={buybackForm.color} onChange={(e) => setBuybackForm((f) => ({ ...f, color: e.target.value }))} placeholder="e.g. Black" />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Condition</label>
                                    <select className="ms-select" value={buybackForm.condition} onChange={(e) => setBuybackForm((f) => ({ ...f, condition: e.target.value }))}>
                                        <option value="">Select</option>
                                        {CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                                    </select>
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Battery Health</label>
                                    <input className="ms-input" value={buybackForm.batteryHealth} onChange={(e) => setBuybackForm((f) => ({ ...f, batteryHealth: e.target.value }))} placeholder="e.g. 87%" />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Warranty Info</label>
                                    <input className="ms-input" value={buybackForm.warrantyInfo} onChange={(e) => setBuybackForm((f) => ({ ...f, warrantyInfo: e.target.value }))} placeholder="e.g. 3 months remaining" />
                                </div>
                            </div>
                        </div>

                        {/* Financial Details */}
                        <div className="bb-form-section">
                            <div className="bb-form-section-title">Financial Details</div>
                            <div className="bb-form-grid">
                                <div className="ms-field">
                                    <label className="ms-label">BuyBack Date *</label>
                                    <input className="ms-input" type="date" value={buybackForm.buybackDate} onChange={(e) => setBuybackForm((f) => ({ ...f, buybackDate: e.target.value }))} />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">BuyBack Price (₹) *</label>
                                    <div className="ms-rupee-wrap">
                                        <span className="ms-rupee-prefix">₹</span>
                                        <input className="ms-input radius-right-only" type="number" min="0" step="1" value={buybackForm.buybackPrice} onChange={(e) => setBuybackForm((f) => ({ ...f, buybackPrice: e.target.value }))} placeholder="0" />
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Additional Details */}
                        <div className="bb-form-section">
                            <div className="bb-form-section-title">Additional Details</div>
                            <div className="bb-form-grid">
                                <div className="ms-field">
                                    <label className="ms-label">Accessories Received</label>
                                    <input className="ms-input" value={buybackForm.accessories} onChange={(e) => setBuybackForm((f) => ({ ...f, accessories: e.target.value }))} placeholder="e.g. Charger, Box, Earphones" />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Visible Damage</label>
                                    <input className="ms-input" value={buybackForm.visibleDamage} onChange={(e) => setBuybackForm((f) => ({ ...f, visibleDamage: e.target.value }))} placeholder="e.g. Screen scratch, dent" />
                                </div>
                                <div className="ms-field bb-form-full">
                                    <label className="ms-label">Description / Remarks</label>
                                    <textarea className="ms-textarea" value={buybackForm.description} onChange={(e) => setBuybackForm((f) => ({ ...f, description: e.target.value }))} placeholder="Additional notes about this buyback…" rows={3} />
                                </div>
                            </div>
                        </div>

                        <div className="bb-modal-actions">
                            <button className="ms-btn ms-btn-clear" onClick={() => setShowAddModal(false)}>CANCEL</button>
                            <button className="ms-btn ms-btn-add" onClick={handleAddSubmit} disabled={saving}>
                                {saving ? "SAVING…" : "SAVE BUY BACK"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════
          EDIT BUYBACK MODAL
          ══════════════════════════════════════════════════════════════ */}
            {showEditModal && selectedBuyback && (
                <div className="bb-modal-overlay" onClick={() => setShowEditModal(false)}>
                    <div className="bb-modal bb-modal-lg" onClick={(e) => e.stopPropagation()}>
                        <div className="bb-modal-header">
                            <span className="bb-modal-title">Edit BuyBack — {selectedBuyback.buybackNo}</span>
                            <button className="bb-modal-close" onClick={() => setShowEditModal(false)}>×</button>
                        </div>

                        {/* Seller Details */}
                        <div className="bb-form-section">
                            <div className="bb-form-section-title">Seller Details</div>
                            <div className="bb-form-grid">
                                <div className="ms-field">
                                    <label className="ms-label">Seller Name *</label>
                                    <input
                                        className="ms-input"
                                        value={editForm.sellerName}
                                        onChange={(e) => setEditForm((f) => ({ ...f, sellerName: e.target.value }))}
                                    />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Mobile Number</label>
                                    <input
                                        className="ms-input"
                                        value={editForm.sellerMobile}
                                        onChange={(e) => setEditForm((f) => ({ ...f, sellerMobile: e.target.value }))}
                                    />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Email</label>
                                    <input
                                        className="ms-input"
                                        type="email"
                                        value={editForm.sellerEmail}
                                        onChange={(e) => setEditForm((f) => ({ ...f, sellerEmail: e.target.value }))}
                                    />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Aadhar Card No</label>
                                    <input
                                        className="ms-input"
                                        value={editForm.sellerAadhar}
                                        onChange={(e) => setEditForm((f) => ({ ...f, sellerAadhar: e.target.value }))}
                                    />
                                </div>
                                <div className="ms-field bb-form-full">
                                    <label className="ms-label">Address</label>
                                    <input
                                        className="ms-input"
                                        value={editForm.sellerAddress}
                                        onChange={(e) => setEditForm((f) => ({ ...f, sellerAddress: e.target.value }))}
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Phone Details */}
                        <div className="bb-form-section">
                            <div className="bb-form-section-title">Phone Details</div>
                            <div className="bb-form-grid">
                                <div className="ms-field">
                                    <label className="ms-label">Brand *</label>
                                    <input className="ms-input" value={editForm.brand} onChange={(e) => setEditForm((f) => ({ ...f, brand: e.target.value }))} />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Model *</label>
                                    <input className="ms-input" value={editForm.model} onChange={(e) => setEditForm((f) => ({ ...f, model: e.target.value }))} />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Variant</label>
                                    <input className="ms-input" value={editForm.variant} onChange={(e) => setEditForm((f) => ({ ...f, variant: e.target.value }))} />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">IMEI 1</label>
                                    <input className="ms-input" value={editForm.imei1} onChange={(e) => setEditForm((f) => ({ ...f, imei1: e.target.value }))} maxLength={15} />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">IMEI 2</label>
                                    <input className="ms-input" value={editForm.imei2} onChange={(e) => setEditForm((f) => ({ ...f, imei2: e.target.value }))} maxLength={15} />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Serial Number</label>
                                    <input className="ms-input" value={editForm.serialNumber} onChange={(e) => setEditForm((f) => ({ ...f, serialNumber: e.target.value }))} />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Storage</label>
                                    <select className="ms-select" value={editForm.storage} onChange={(e) => setEditForm((f) => ({ ...f, storage: e.target.value }))}>
                                        <option value="">Select</option>
                                        {STORAGE_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                                    </select>
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">RAM</label>
                                    <select className="ms-select" value={editForm.ram} onChange={(e) => setEditForm((f) => ({ ...f, ram: e.target.value }))}>
                                        <option value="">Select</option>
                                        {RAM_OPTIONS.map((r) => <option key={r} value={r}>{r}</option>)}
                                    </select>
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Color</label>
                                    <input className="ms-input" value={editForm.color} onChange={(e) => setEditForm((f) => ({ ...f, color: e.target.value }))} />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Condition</label>
                                    <select className="ms-select" value={editForm.condition} onChange={(e) => setEditForm((f) => ({ ...f, condition: e.target.value }))}>
                                        <option value="">Select</option>
                                        {CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                                    </select>
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Battery Health</label>
                                    <input className="ms-input" value={editForm.batteryHealth} onChange={(e) => setEditForm((f) => ({ ...f, batteryHealth: e.target.value }))} />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Warranty Info</label>
                                    <input className="ms-input" value={editForm.warrantyInfo} onChange={(e) => setEditForm((f) => ({ ...f, warrantyInfo: e.target.value }))} />
                                </div>
                            </div>
                        </div>

                        {/* Financial */}
                        <div className="bb-form-section">
                            <div className="bb-form-section-title">Financial Details</div>
                            <div className="bb-form-grid">
                                <div className="ms-field">
                                    <label className="ms-label">BuyBack Date *</label>
                                    <input className="ms-input" type="date" value={editForm.buybackDate} onChange={(e) => setEditForm((f) => ({ ...f, buybackDate: e.target.value }))} />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">BuyBack Price (₹) *</label>
                                    <div className="ms-rupee-wrap">
                                        <span className="ms-rupee-prefix">₹</span>
                                        <input className="ms-input radius-right-only" type="number" min="0" step="1" value={editForm.buybackPrice} onChange={(e) => setEditForm((f) => ({ ...f, buybackPrice: e.target.value }))} />
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Additional */}
                        <div className="bb-form-section">
                            <div className="bb-form-section-title">Additional Details</div>
                            <div className="bb-form-grid">
                                <div className="ms-field">
                                    <label className="ms-label">Accessories Received</label>
                                    <input className="ms-input" value={editForm.accessories} onChange={(e) => setEditForm((f) => ({ ...f, accessories: e.target.value }))} />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Visible Damage</label>
                                    <input className="ms-input" value={editForm.visibleDamage} onChange={(e) => setEditForm((f) => ({ ...f, visibleDamage: e.target.value }))} />
                                </div>
                                <div className="ms-field bb-form-full">
                                    <label className="ms-label">Description / Remarks</label>
                                    <textarea className="ms-textarea" value={editForm.description} onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))} rows={3} />
                                </div>
                            </div>
                        </div>

                        <div className="bb-modal-actions">
                            <button className="ms-btn ms-btn-clear" onClick={() => setShowEditModal(false)}>CANCEL</button>
                            <button className="ms-btn ms-btn-add" onClick={handleEditSubmit} disabled={saving}>
                                {saving ? "SAVING…" : "UPDATE BUY BACK"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════
          SELL MODAL
          ══════════════════════════════════════════════════════════════ */}
            {showSellModal && selectedBuyback && (
                <div className="bb-modal-overlay" onClick={() => setShowSellModal(false)}>
                    <div className="bb-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="bb-modal-header">
                            <span className="bb-modal-title">
                                Sell Phone — {selectedBuyback.brand} {selectedBuyback.model}
                            </span>
                            <button className="bb-modal-close" onClick={() => setShowSellModal(false)}>×</button>
                        </div>

                        {/* Phone summary */}
                        <div style={{ padding: "12px 16px", background: "var(--bg-input)", borderRadius: 8, marginBottom: 18, border: "1px solid var(--border-color)" }}>
                            <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 4 }}>
                                {selectedBuyback.buybackNo} · Purchased from {selectedBuyback.sellerName}
                            </div>
                            <div style={{ fontSize: 16, fontWeight: 700, color: "var(--text-heading)" }}>
                                {selectedBuyback.brand} {selectedBuyback.model} {selectedBuyback.variant || ""}
                                {selectedBuyback.storage ? ` · ${selectedBuyback.storage}` : ""}
                            </div>
                            <div style={{ fontSize: 13, color: "#f59e0b", fontWeight: 700, marginTop: 4 }}>
                                BuyBack Price: {fmt(selectedBuyback.buybackPrice)}
                            </div>
                        </div>

                        {/* Buyer */}
                        <div className="bb-form-section">
                            <div className="bb-form-section-title">Buyer Details (Entered at Sale Time)</div>
                            <div className="bb-form-grid">
                                <div className="ms-field">
                                    <label className="ms-label">Buyer Name *</label>
                                    <input
                                        className="ms-input"
                                        value={sellForm.buyerName}
                                        onChange={(e) => setSellForm((f) => ({ ...f, buyerName: e.target.value }))}
                                        placeholder="Enter buyer full name"
                                    />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Mobile Number</label>
                                    <input
                                        className="ms-input"
                                        value={sellForm.buyerMobile}
                                        onChange={(e) => setSellForm((f) => ({ ...f, buyerMobile: e.target.value }))}
                                        placeholder="10-digit mobile number"
                                    />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Email</label>
                                    <input
                                        className="ms-input"
                                        type="email"
                                        value={sellForm.buyerEmail}
                                        onChange={(e) => setSellForm((f) => ({ ...f, buyerEmail: e.target.value }))}
                                        placeholder="buyer@example.com"
                                    />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Aadhar Card No</label>
                                    <input
                                        className="ms-input"
                                        value={sellForm.buyerAadhar}
                                        onChange={(e) => setSellForm((f) => ({ ...f, buyerAadhar: e.target.value }))}
                                        placeholder="12-digit Aadhar number"
                                    />
                                </div>
                                <div className="ms-field bb-form-full">
                                    <label className="ms-label">Address</label>
                                    <input
                                        className="ms-input"
                                        value={sellForm.buyerAddress}
                                        onChange={(e) => setSellForm((f) => ({ ...f, buyerAddress: e.target.value }))}
                                        placeholder="Buyer full address"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Sale Details */}
                        <div className="bb-form-section">
                            <div className="bb-form-section-title">Sale Details</div>
                            <div className="bb-form-grid">
                                <div className="ms-field">
                                    <label className="ms-label">Selling Price (₹) *</label>
                                    <div className="ms-rupee-wrap">
                                        <span className="ms-rupee-prefix">₹</span>
                                        <input className="ms-input radius-right-only" type="number" min="0" step="1" value={sellForm.salePrice} onChange={(e) => setSellForm((f) => ({ ...f, salePrice: e.target.value }))} placeholder="0" />
                                    </div>
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Discount (₹)</label>
                                    <div className="ms-rupee-wrap">
                                        <span className="ms-rupee-prefix">₹</span>
                                        <input className="ms-input radius-right-only" type="number" min="0" step="1" value={sellForm.discount} onChange={(e) => setSellForm((f) => ({ ...f, discount: e.target.value }))} placeholder="0" />
                                    </div>
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Sale Date</label>
                                    <input className="ms-input" type="date" value={sellForm.saleDate} onChange={(e) => setSellForm((f) => ({ ...f, saleDate: e.target.value }))} />
                                </div>
                                <div className="ms-field">
                                    <label className="ms-label">Payment Mode</label>
                                    <select className="ms-select" value={sellForm.salePaymentMode} onChange={(e) => setSellForm((f) => ({ ...f, salePaymentMode: e.target.value }))}>
                                        {PAYMENT_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
                                    </select>
                                </div>
                                <div className="ms-field bb-form-full">
                                    <label className="ms-label">Remarks</label>
                                    <textarea className="ms-textarea" value={sellForm.saleRemarks} onChange={(e) => setSellForm((f) => ({ ...f, saleRemarks: e.target.value }))} placeholder="Optional sale notes…" rows={2} />
                                </div>
                            </div>
                        </div>

                        {/* P/L Preview */}
                        {sellForm.salePrice && (
                            <div style={{ padding: "12px 16px", borderRadius: 8, border: "1px solid var(--border-color)", background: "var(--bg-input)", marginBottom: 8 }}>
                                <div style={{ fontSize: 10, fontWeight: 700, color: "var(--text-muted)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 6 }}>
                                    Estimated Profit/Loss
                                </div>
                                {(() => {
                                    const sp = Number(sellForm.salePrice) - Number(sellForm.discount || 0);
                                    const bp = selectedBuyback.buybackPrice;
                                    const pl = sp - bp;
                                    const pct = bp > 0 ? ((pl / bp) * 100).toFixed(1) : 0;
                                    return (
                                        <div style={{ fontSize: 20, fontWeight: 800 }} className={pl >= 0 ? "bb-profit" : "bb-loss"}>
                                            {pl >= 0 ? "+" : "−"}{fmt(Math.abs(pl))}
                                            <span style={{ fontSize: 13, marginLeft: 8, opacity: 0.7 }}>
                                                ({pl >= 0 ? "+" : ""}{pct}%)
                                            </span>
                                        </div>
                                    );
                                })()}
                            </div>
                        )}

                        <div className="bb-modal-actions">
                            <button className="ms-btn ms-btn-clear" onClick={() => setShowSellModal(false)}>CANCEL</button>
                            <button className="ms-btn ms-btn-add" onClick={handleSellSubmit} disabled={saving} style={{ background: "#10b981" }}>
                                {saving ? "PROCESSING…" : "CONFIRM SALE"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════
          VIEW DETAIL MODAL
          ══════════════════════════════════════════════════════════════ */}
            {showViewModal && selectedBuyback && (
                <div className="bb-modal-overlay" onClick={() => setShowViewModal(false)}>
                    <div className="bb-modal bb-modal-lg" onClick={(e) => e.stopPropagation()}>
                        <div className="bb-modal-header">
                            <span className="bb-modal-title">
                                BuyBack Details — {selectedBuyback.buybackNo}
                                <span className={`bb-badge bb-badge-${selectedBuyback.status.toLowerCase()}`} style={{ marginLeft: 12 }}>
                                    {selectedBuyback.status}
                                </span>
                            </span>
                            <button className="bb-modal-close" onClick={() => setShowViewModal(false)}>×</button>
                        </div>

                        {/* Seller Section */}
                        <div className="bb-form-section">
                            <div className="bb-form-section-title">Seller Information</div>
                            <div className="bb-detail-grid">
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">Seller Name</span>
                                    <span className="bb-detail-value">{selectedBuyback.sellerName || "—"}</span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">Mobile</span>
                                    <span className="bb-detail-value">{selectedBuyback.sellerMobile || "—"}</span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">Email</span>
                                    <span className="bb-detail-value">{selectedBuyback.sellerEmail || "—"}</span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">Aadhar No</span>
                                    <span className="bb-detail-value">{selectedBuyback.sellerAadhar || "—"}</span>
                                </div>
                                <div className="bb-detail-item" style={{ gridColumn: "1 / -1" }}>
                                    <span className="bb-detail-label">Address</span>
                                    <span className="bb-detail-value">{selectedBuyback.sellerAddress || "—"}</span>
                                </div>
                            </div>
                        </div>

                        {/* Phone Section */}
                        <div className="bb-form-section">
                            <div className="bb-form-section-title">Phone Details</div>
                            <div className="bb-detail-grid">
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">Brand</span>
                                    <span className="bb-detail-value">{selectedBuyback.brand}</span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">Model</span>
                                    <span className="bb-detail-value">{selectedBuyback.model}</span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">Variant</span>
                                    <span className="bb-detail-value">{selectedBuyback.variant || "—"}</span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">IMEI 1</span>
                                    <span className="bb-detail-value" style={{ fontFamily: "monospace" }}>{selectedBuyback.imei1 || "—"}</span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">IMEI 2</span>
                                    <span className="bb-detail-value" style={{ fontFamily: "monospace" }}>{selectedBuyback.imei2 || "—"}</span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">Serial Number</span>
                                    <span className="bb-detail-value">{selectedBuyback.serialNumber || "—"}</span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">Storage</span>
                                    <span className="bb-detail-value">{selectedBuyback.storage || "—"}</span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">RAM</span>
                                    <span className="bb-detail-value">{selectedBuyback.ram || "—"}</span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">Color</span>
                                    <span className="bb-detail-value">{selectedBuyback.color || "—"}</span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">Condition</span>
                                    <span className="bb-detail-value">{selectedBuyback.condition || "—"}</span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">Battery Health</span>
                                    <span className="bb-detail-value">{selectedBuyback.batteryHealth || "—"}</span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">Warranty</span>
                                    <span className="bb-detail-value">{selectedBuyback.warrantyInfo || "—"}</span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">Accessories</span>
                                    <span className="bb-detail-value">{selectedBuyback.accessories || "—"}</span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">Visible Damage</span>
                                    <span className="bb-detail-value">{selectedBuyback.visibleDamage || "—"}</span>
                                </div>
                                {selectedBuyback.description && (
                                    <div className="bb-detail-item" style={{ gridColumn: "1 / -1" }}>
                                        <span className="bb-detail-label">Description / Remarks</span>
                                        <span className="bb-detail-value">{selectedBuyback.description}</span>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Financial Section */}
                        <div className="bb-form-section">
                            <div className="bb-form-section-title">Financial</div>
                            <div className="bb-detail-grid">
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">BuyBack Date</span>
                                    <span className="bb-detail-value">{fmtDate(selectedBuyback.buybackDate)}</span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">BuyBack Price</span>
                                    <span className="bb-detail-value bb-big" style={{ color: "#f59e0b" }}>{fmt(selectedBuyback.buybackPrice)}</span>
                                </div>
                                {selectedBuyback.status === "SOLD" && (
                                    <>
                                        <div className="bb-detail-item">
                                            <span className="bb-detail-label">Selling Price</span>
                                            <span className="bb-detail-value bb-big" style={{ color: "#34d399" }}>{fmt(selectedBuyback.salePrice)}</span>
                                        </div>
                                        {selectedBuyback.discount > 0 && (
                                            <div className="bb-detail-item">
                                                <span className="bb-detail-label">Discount</span>
                                                <span className="bb-detail-value">{fmt(selectedBuyback.discount)}</span>
                                            </div>
                                        )}
                                        <div className="bb-detail-item">
                                            <span className="bb-detail-label">Profit / Loss</span>
                                            <span className={`bb-detail-value bb-big ${selectedBuyback.profitLoss >= 0 ? "bb-profit" : "bb-loss"}`}>
                                                {selectedBuyback.profitLoss >= 0 ? "+" : "−"}{fmt(Math.abs(selectedBuyback.profitLoss))}
                                                <span style={{ fontSize: 13, marginLeft: 6 }}>
                                                    ({selectedBuyback.profitLossPercent >= 0 ? "+" : ""}{selectedBuyback.profitLossPercent?.toFixed(1)}%)
                                                </span>
                                            </span>
                                        </div>
                                    </>
                                )}
                                {selectedBuyback.status === "AVAILABLE" && (
                                    <div className="bb-detail-item">
                                        <span className="bb-detail-label">Profit / Loss</span>
                                        <span className="bb-detail-value bb-na">N/A — Not yet sold</span>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Sale Information (if sold) */}
                        {selectedBuyback.status === "SOLD" && (
                            <div className="bb-form-section">
                                <div className="bb-form-section-title">Sale Information</div>
                                <div className="bb-detail-grid">
                                    <div className="bb-detail-item">
                                        <span className="bb-detail-label">Buyer Name</span>
                                        <span className="bb-detail-value">{selectedBuyback.buyerName || "—"}</span>
                                    </div>
                                    <div className="bb-detail-item">
                                        <span className="bb-detail-label">Buyer Mobile</span>
                                        <span className="bb-detail-value">{selectedBuyback.buyerMobile || "—"}</span>
                                    </div>
                                    <div className="bb-detail-item">
                                        <span className="bb-detail-label">Buyer Email</span>
                                        <span className="bb-detail-value">{selectedBuyback.buyerEmail || "—"}</span>
                                    </div>
                                    <div className="bb-detail-item">
                                        <span className="bb-detail-label">Buyer Aadhar</span>
                                        <span className="bb-detail-value">{selectedBuyback.buyerAadhar || "—"}</span>
                                    </div>
                                    <div className="bb-detail-item">
                                        <span className="bb-detail-label">Sale Date</span>
                                        <span className="bb-detail-value">{fmtDate(selectedBuyback.saleDate)}</span>
                                    </div>
                                    <div className="bb-detail-item">
                                        <span className="bb-detail-label">Payment Mode</span>
                                        <span className="bb-detail-value">{selectedBuyback.salePaymentMode || "—"}</span>
                                    </div>
                                    <div className="bb-detail-item" style={{ gridColumn: "1 / -1" }}>
                                        <span className="bb-detail-label">Buyer Address</span>
                                        <span className="bb-detail-value">{selectedBuyback.buyerAddress || "—"}</span>
                                    </div>
                                    {selectedBuyback.saleRemarks && (
                                        <div className="bb-detail-item" style={{ gridColumn: "1 / -1" }}>
                                            <span className="bb-detail-label">Sale Remarks</span>
                                            <span className="bb-detail-value">{selectedBuyback.saleRemarks}</span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* Audit */}
                        <div className="bb-form-section" style={{ marginBottom: 0 }}>
                            <div className="bb-form-section-title">Audit</div>
                            <div className="bb-detail-grid">
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">Created At</span>
                                    <span className="bb-detail-value" style={{ fontSize: 12 }}>
                                        {selectedBuyback.createdAt
                                            ? new Date(selectedBuyback.createdAt).toLocaleString("en-IN")
                                            : "—"}
                                    </span>
                                </div>
                                <div className="bb-detail-item">
                                    <span className="bb-detail-label">Last Updated</span>
                                    <span className="bb-detail-value" style={{ fontSize: 12 }}>
                                        {selectedBuyback.updatedAt
                                            ? new Date(selectedBuyback.updatedAt).toLocaleString("en-IN")
                                            : "—"}
                                    </span>
                                </div>
                            </div>
                        </div>

                        <div className="bb-modal-actions">
                            <button className="ms-btn ms-btn-clear" onClick={() => setShowViewModal(false)}>CLOSE</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}