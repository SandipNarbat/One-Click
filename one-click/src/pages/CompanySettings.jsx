import React, { useEffect, useState } from 'react';
import { useCompany } from '../components/CompanyContext';
import { useNavigate } from "react-router-dom";

import { gstinProblem, panProblem } from '../utils/gst';
import './CompanySettings.css';

const EMPTY_COMPANY = {
  name: '',
  address: '',
  city: '',
  state: '',
  pincode: '',
  phone: '',
  email: '',
  gstin: '',
  pan: '',
  bankName: '',
  accountNo: '',
  ifsc: '',
  branch: '',
  logo: '',
};

export default function CompanySettings() {
  const { company, updateCompany } = useCompany();
  const navigate = useNavigate();


  const [form, setForm] = useState(EMPTY_COMPANY);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (company) {
      setForm({
        ...EMPTY_COMPANY,
        ...company,
      });
      setEditing(false);
    }
  }, [company]);

  const handleChange = (e) => {
    const { name, value } = e.target;

    setForm((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleEdit = () => {
    setMessage('');
    setEditing(true);
  };

  const handleCancel = () => {
    setForm({
      ...EMPTY_COMPANY,
      ...(company || {}),
    });

    setMessage('');
    setEditing(false);
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      setMessage('Company name is required.');
      return;
    }

    // Tax and bank numbers: catch typing mistakes before they reach invoices
    const up = (v) => String(v || '').trim().toUpperCase();
    const clean = { ...form, gstin: up(form.gstin), pan: up(form.pan), ifsc: up(form.ifsc), pincode: String(form.pincode || '').trim() };
    const problem =
      gstinProblem(clean.gstin) ||
      panProblem(clean.pan) ||
      (clean.gstin && clean.pan && clean.gstin.slice(2, 12) !== clean.pan
        ? `The PAN inside the GSTIN (${clean.gstin.slice(2, 12)}) does not match the PAN field (${clean.pan}).` : '') ||
      (clean.ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(clean.ifsc)
        ? 'IFSC must be 11 characters: 4 letters, 0, then 6 letters/digits (e.g. ICIC0001234).' : '') ||
      (clean.pincode && !/^[1-9][0-9]{5}$/.test(clean.pincode) ? 'Pincode must be 6 digits.' : '');
    if (problem) {
      setMessage(problem);
      return;
    }

    try {
      setSaving(true);
      setMessage('');

      await updateCompany(clean);

      setMessage('Company details saved successfully.');
      setEditing(false);
    } catch (error) {
      console.error(error);

      setMessage(
        error.message || 'Failed to save company details.'
      );
    } finally {
      setSaving(false);
    }
  };

  if (!company) {
    return (
      <div className="company-settings-page">
        <div className="company-settings-loading">
          Loading company details...
        </div>
      </div>
    );
  }

  return (
    <div className="company-settings-page">

      {/* Page Header */}
      <div className="company-settings-header">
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
        <div>

          <h1 className="company-settings-title">
            Company Details
          </h1>

          {/* <p className="company-settings-subtitle">
            Manage company information used across invoices,
            reports and print documents
          </p> */}
        </div>
      </div>

      {/* Main Card */}
      <div className="company-settings-card">

        {/* Company Information */}
        <section className="company-settings-section">
          <h2 className="company-settings-section-title">
            Company Information
          </h2>

          <div className="company-settings-row">
            <div className="company-settings-field">
              <label className="company-settings-label">
                Company Name
                <span className="company-settings-required">*</span>
              </label>

              <input
                className="company-settings-input"
                name="name"
                value={form.name}
                onChange={handleChange}
                placeholder="Enter company name"
                disabled={!editing || saving}
              />
            </div>
          </div>

          <div className="company-settings-row">
            <div className="company-settings-field company-settings-field-full">
              <label className="company-settings-label">
                Address
              </label>

              <textarea
                className="company-settings-textarea"
                name="address"
                value={form.address}
                onChange={handleChange}
                placeholder="Enter company address"
                disabled={!editing || saving}
              />
            </div>
          </div>

          <div className="company-settings-row">
            <div className="company-settings-field">
              <label className="company-settings-label">
                City
              </label>

              <input
                className="company-settings-input"
                name="city"
                value={form.city}
                onChange={handleChange}
                placeholder="City"
                disabled={!editing || saving}
              />
            </div>

            <div className="company-settings-field">
              <label className="company-settings-label">
                State
              </label>

              <input
                className="company-settings-input"
                name="state"
                value={form.state}
                onChange={handleChange}
                placeholder="State"
                disabled={!editing || saving}
              />
            </div>

            <div className="company-settings-field">
              <label className="company-settings-label">
                Pincode
              </label>

              <input
                className="company-settings-input"
                name="pincode"
                value={form.pincode}
                onChange={handleChange}
                placeholder="Pincode"
                disabled={!editing || saving}
              />
            </div>
          </div>

          <div className="company-settings-row">
            <div className="company-settings-field">
              <label className="company-settings-label">
                Phone
              </label>

              <input
                className="company-settings-input"
                name="phone"
                value={form.phone}
                onChange={handleChange}
                placeholder="Phone number"
                disabled={!editing || saving}
              />
            </div>

            <div className="company-settings-field">
              <label className="company-settings-label">
                Email
              </label>

              <input
                className="company-settings-input"
                type="email"
                name="email"
                value={form.email}
                onChange={handleChange}
                placeholder="Email address"
                disabled={!editing || saving}
              />
            </div>
          </div>

          <div className="company-settings-row">
            <div className="company-settings-field">
              <label className="company-settings-label">
                GSTIN
              </label>

              <input
                className="company-settings-input"
                name="gstin"
                value={form.gstin}
                onChange={handleChange}
                placeholder="GSTIN"
                disabled={!editing || saving}
              />
            </div>

            <div className="company-settings-field">
              <label className="company-settings-label">
                PAN
              </label>

              <input
                className="company-settings-input"
                name="pan"
                value={form.pan}
                onChange={handleChange}
                placeholder="PAN"
                disabled={!editing || saving}
              />
            </div>
          </div>
        </section>

        {/* Bank Details */}
        <section className="company-settings-section">
          <h2 className="company-settings-section-title">
            Bank Details
          </h2>

          <div className="company-settings-row">
            <div className="company-settings-field">
              <label className="company-settings-label">
                Bank Name
              </label>

              <input
                className="company-settings-input"
                name="bankName"
                value={form.bankName}
                onChange={handleChange}
                placeholder="Bank name"
                disabled={!editing || saving}
              />
            </div>

            <div className="company-settings-field">
              <label className="company-settings-label">
                Branch
              </label>

              <input
                className="company-settings-input"
                name="branch"
                value={form.branch}
                onChange={handleChange}
                placeholder="Branch"
                disabled={!editing || saving}
              />
            </div>
          </div>

          <div className="company-settings-row">
            <div className="company-settings-field">
              <label className="company-settings-label">
                Account Number
              </label>

              <input
                className="company-settings-input"
                name="accountNo"
                value={form.accountNo}
                onChange={handleChange}
                placeholder="Account number"
                disabled={!editing || saving}
              />
            </div>

            <div className="company-settings-field">
              <label className="company-settings-label">
                IFSC
              </label>

              <input
                className="company-settings-input"
                name="ifsc"
                value={form.ifsc}
                onChange={handleChange}
                placeholder="IFSC"
                disabled={!editing || saving}
              />
            </div>
          </div>
        </section>

        {/* Action Bar */}
        <div className="company-settings-actions">

          <div className="company-settings-action-left">
            {message && (
              <span
                className={`company-settings-message ${message.includes('successfully')
                  ? 'company-settings-message-success'
                  : 'company-settings-message-error'
                  }`}
              >
                {message}
              </span>
            )}
          </div>

          <div className="company-settings-action-right">

            {!editing ? (
              <button
                type="button"
                className="company-settings-edit-btn"
                onClick={handleEdit}
                disabled={saving}
              >
                EDIT
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="company-settings-cancel-btn"
                  onClick={handleCancel}
                  disabled={saving}
                >
                  CANCEL
                </button>

                <button
                  type="button"
                  className="company-settings-save-btn"
                  onClick={handleSave}
                  disabled={saving}
                >
                  {saving ? 'SAVING...' : 'SAVE'}
                </button>
              </>
            )}

          </div>
        </div>

      </div>
    </div>
  );
}
