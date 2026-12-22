import React from 'react';
import './TaxInvoicePrint.css';
import { GST_STATES, stateCodeFor } from '../utils/gst';

// non-breaking space: ₹ and the amount never split onto two lines
const money = (v) => `₹\u00a0${Number(v || 0).toLocaleString('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})}`;

const n = (v) => Number(v || 0);

function numberToWordsIndian(value) {
  let x = Math.round(Number(value || 0));
  if (x === 0) return 'Zero';

  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const two = (v) => v < 20 ? ones[v] : `${tens[Math.floor(v / 10)]}${v % 10 ? ` ${ones[v % 10]}` : ''}`;
  const under1000 = (v) => v < 100 ? two(v) :
    `${ones[Math.floor(v / 100)]} Hundred${v % 100 ? ` ${two(v % 100)}` : ''}`;

  const parts = [];
  const crore = Math.floor(x / 10000000);
  if (crore) { parts.push(`${under1000(crore)} Crore`); x %= 10000000; }
  const lakh = Math.floor(x / 100000);
  if (lakh) { parts.push(`${under1000(lakh)} Lakh`); x %= 100000; }
  const thousand = Math.floor(x / 1000);
  if (thousand) { parts.push(`${under1000(thousand)} Thousand`); x %= 1000; }
  if (x) parts.push(under1000(x));
  return parts.join(' ');
}

function amountInWords(value) {
  const amount = Number(value || 0);
  const rupees = Math.floor(amount);
  const paise = Math.round((amount - rupees) * 100);
  return `INR ${numberToWordsIndian(rupees)} Rupees${paise ? ` and ${numberToWordsIndian(paise)} Paise` : ''} Only`;
}

const dateText = (v) => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString('en-GB');
};

export default function TaxInvoicePrint({
  form = {},
  items = [],
  invoiceNo = '',
  company = {},
}) {
  const interState = form.taxJurisdiction === 'INTER' ||
    items.some(i => n(i.igstPercent) > 0);

  const totals = items.reduce((a, item) => {
    const cgst = n(item.cgstAmount);
    const sgst = n(item.sgstAmount);
    const igst = n(item.igstAmount);
    const amount = n(item.amount);
    a.qty += n(item.qty);
    a.cgst += cgst;
    a.sgst += sgst;
    a.igst += igst;
    a.total += amount;
    a.discount += n(item.discountAmount);
    a.taxable += Math.max(0, amount - cgst - sgst - igst);
    return a;
  }, { qty: 0, taxable: 0, discount: 0, cgst: 0, sgst: 0, igst: 0, total: 0 });

  // Place of supply: the shop's state for intra-state, the customer's for inter-state
  const shopCode = String(company.gstin || '').slice(0, 2);
  const shopState = company.state || GST_STATES[shopCode] || '';
  const posState = interState ? (form.placeOfSupply || form.customerState || '') : shopState;
  const posCode = interState
    ? (String(form.customerGstNo || '').slice(0, 2) || stateCodeFor(posState))
    : (GST_STATES[shopCode] ? shopCode : stateCodeFor(shopState));
  const placeOfSupply = posState ? `${posState}${posCode ? ` (${posCode})` : ''}` : '—';

  const roundOff = Number((Math.round(totals.total) - totals.total).toFixed(2));
  const grandTotal = Number((totals.total + roundOff).toFixed(2));

  return (
    <div className="tax-print-root">
      <div className="tax-invoice-page">
        <div className="tax-title-row">
          <strong>TAX INVOICE</strong>
          <span>(ORIGINAL FOR RECIPIENT)</span>
        </div>

        <header className="tax-company-header">
          <div>
            <div className="tax-company-name">{company.name || 'SHOP NAME NOT SET — fill in Settings → Company'}</div>
            {company.address && <div>{company.address}</div>}
            {(company.city || company.state || company.pincode) && (
              <div>{[company.city, company.state, company.pincode].filter(Boolean).join(', ')}</div>
            )}
            {company.phone && <div>Phone: {company.phone}</div>}
            {company.email && <div>Email: {company.email}</div>}
            {company.gstin && <div><b>GSTIN:</b> {company.gstin}</div>}
            {company.pan && <div><b>PAN:</b> {company.pan}</div>}
          </div>
          <div className="tax-type-box">
            <b>GST TAX INVOICE</b>
          </div>
        </header>

        <section className="tax-info-grid">
          <div className="tax-party">
            <b>BILL TO</b>
            <div className="tax-party-name">{form.customerName || 'Walk-in Customer'}</div>
            {form.deliveryAddress && <div>{form.deliveryAddress}</div>}
            {form.customerMobile && <div>Mobile: {form.customerMobile}</div>}
            {form.customerEmail && <div>Email: {form.customerEmail}</div>}
            {form.customerGstNo && <div><b>GSTIN:</b> {form.customerGstNo}</div>}
          </div>
          <div className="tax-meta">
            <div><span>Invoice No.</span><b>{invoiceNo || 'AUTO'}</b></div>
            <div><span>Invoice Date</span><b>{dateText(form.invoiceDate)}</b></div>
            {form.dueDate && <div><span>Due Date</span><b>{dateText(form.dueDate)}</b></div>}
            {form.referenceNo && <div><span>Reference No.</span><b>{form.referenceNo}</b></div>}
            {form.orderNo && <div><span>Order No.</span><b>{form.orderNo}</b></div>}
            <div><span>Payment Mode</span><b>{form.paymentType || 'Cash'}</b></div>
            <div><span>Place of Supply</span><b>{placeOfSupply}</b></div>
            {form.ewayBillNo && <div><span>E-Way Bill No.</span><b>{form.ewayBillNo}</b></div>}
          </div>
        </section>

        {(form.transport || form.vehicleNo || form.lrAwbNo) && (
          <div className="tax-transport">
            <div><b>Transport:</b> {form.transport || '-'}</div>
            <div><b>Vehicle No:</b> {form.vehicleNo || '-'}</div>
            <div><b>LR / AWB:</b> {form.lrAwbNo || '-'}</div>
          </div>
        )}

        <table className="tax-items">
          <thead>
            <tr>
              <th className="sr">S.No.</th>
              <th className="desc">Description of Goods</th>
              <th>HSN/SAC</th>
              <th>Qty</th>
              <th>Unit</th>
              <th>Rate</th>
              <th>Disc.</th>
              {!interState && <><th>CGST</th><th>SGST</th></>}
              {interState && <th>IGST</th>}
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, i) => (
              <tr key={item.id || i}>
                <td className="center">{i + 1}</td>
                <td>
                  <b>{item.itemName || '-'}</b>
                  {(item.brand || item.model || item.color) && (
                    <small>{[item.brand, item.model, item.color].filter(Boolean).join(' / ')}</small>
                  )}
                  {item.trackingNumber && (
                    <small><b>{item.trackingType === 'SERIAL' ? 'Serial No.' : 'IMEI'}:</b> {item.trackingNumber}</small>
                  )}
                  {item.barcode && <small>Barcode: {item.barcode}</small>}
                </td>
                <td className="center">{item.hsnCode || '-'}</td>
                <td className="center">{n(item.qty)}</td>
                <td className="center">{item.unit || 'Nos'}</td>
                <td className="right">{money(item.price)}</td>
                <td className="center">{n(item.discountPercent) ? `${n(item.discountPercent)}%` : '-'}</td>
                {!interState && <>
                  <td className="center">{n(item.cgstPercent)}%<br /><b>{money(item.cgstAmount)}</b></td>
                  <td className="center">{n(item.sgstPercent)}%<br /><b>{money(item.sgstAmount)}</b></td>
                </>}
                {interState && (
                  <td className="center">{n(item.igstPercent)}%<br /><b>{money(item.igstAmount)}</b></td>
                )}
                <td className="right"><b>{money(item.amount)}</b></td>
              </tr>
            ))}
            {!items.length && (
              <tr><td colSpan={interState ? 9 : 10} className="empty">No items</td></tr>
            )}
            <tr className="total-row">
              <td colSpan="3" className="right"><b>Total</b></td>
              <td className="center"><b>{totals.qty}</b></td>
              <td colSpan={interState ? 4 : 5}></td>
              <td className="right"><b>{money(totals.total)}</b></td>
            </tr>
          </tbody>
        </table>

        <section className="tax-summary">
          <div className="words">
            <b>Amount Chargeable (in words)</b>
            <div className="words-value">{amountInWords(grandTotal)}</div>
            {form.notes && <><b>Notes</b><div>{form.notes}</div></>}
            <div className="declaration">Subject to the terms and conditions printed on this invoice.</div>
          </div>
          <div className="summary-box">
            <div><span>Taxable Value</span><b>{money(totals.taxable)}</b></div>
            {totals.discount !== 0 && <div><span>Discount</span><b>{money(totals.discount)}</b></div>}
            {totals.cgst !== 0 && <div><span>CGST</span><b>{money(totals.cgst)}</b></div>}
            {totals.sgst !== 0 && <div><span>SGST</span><b>{money(totals.sgst)}</b></div>}
            {totals.igst !== 0 && <div><span>IGST</span><b>{money(totals.igst)}</b></div>}
            {roundOff !== 0 && <div><span>Round Off</span><b>{money(roundOff)}</b></div>}
            <div className="grand"><span>GRAND TOTAL</span><b>{money(grandTotal)}</b></div>
          </div>
        </section>

        <section className="tax-footer">
          <div>
            {company.bankName && <><b>Bank Details</b><div>{company.bankName}</div></>}
            {company.accountNo && <div>A/C No.: {company.accountNo}</div>}
            {company.ifsc && <div>IFSC: {company.ifsc}</div>}
            <div className="terms">
              <b>Terms & Conditions</b>
              <div>1. Goods once sold are subject to company policy.</div>
              <div>2. Please check goods and invoice before leaving.</div>
              <div>3. Subject to jurisdiction.</div>
            </div>
          </div>
          <div className="signature">
            <div>For {company.name || '____________________'}</div>
            <div className="signature-space"></div>
            <b>Authorised Signatory</b>
          </div>
        </section>

        <div className="tax-generated">
          <span>This is a Computer Generated Invoice</span>
          <span>Page 1 of 1</span>
        </div>
      </div>
    </div>
  );
}
