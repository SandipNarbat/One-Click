// server/index.js
const express = require('express');
const cors = require('cors');
const app = express();

app.use(cors());
app.use(express.json());

// ── Routes ────────────────────────────────
app.use('/api/suppliers', require('./routes/supplier'));
app.use('/api/customers', require('./routes/customer'));
app.use('/api/products', require('./routes/product'));
app.use('/api/items', require('./routes/item'));
app.use('/api/salespersons', require('./routes/salesperson'));
app.use('/api/servicecenters', require('./routes/servicecenter'));

app.use('/api/doa',              require('./routes/doa'));
app.use('/api/price-adjustments', require('./routes/priceAdjustment.route'));
app.use('/api/pricedrop',        require('./routes/pricedrop'));
app.use('/api/doa-replacements', require('./routes/doaReplacement.route'));
app.use('/api/appearance', require('./routes/appearance.route'));

app.use('/api/change',           require('./routes/change'));
app.use('/api/report',           require('./routes/report'));
app.use('/api/purchases',        require('./routes/purchase.route'));
app.use('/api/purchase-returns', require('./routes/purchaseReturn.route'));
app.use('/api/vouchers',         require('./routes/voucher.route'));
app.use('/api/pettycash',        require('./routes/pettycash.route'));
app.use('/api/supplier-payment', require('./routes/supplierPayment.route'));
app.use('/api/customer-payment', require('./routes/customerPayment.route'));
app.use('/api/sales',            require('./routes/sale.route'));
app.use('/api/buyback',          require('./routes/buyback.route'));
app.use('/api/financestatus',    require('./routes/financeStatus.route'));
app.use('/api/payment-reminder', require('./routes/paymentReminder.route'));
app.use('/api/schemes',          require('./routes/scheme.route'));
app.use('/api/expenses',         require('./routes/expense.route'));


app.use('/api/sale-returns',      require('./routes/saleReturn.route'));
app.use('/api/company',           require('./routes/company.route'));





// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// ── Error handler ─────────────────────────
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ success: false, error: 'Internal server error' });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`✅ SMART STS Server running on http://localhost:${PORT}`);
});

module.exports = app;

