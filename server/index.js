
// server/index.js

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const app = express();

// ── Database setup and Prisma synchronization ──

const rootDir = path.resolve(__dirname, '..');
const schemaPath = path.join(rootDir, 'prisma', 'schema.prisma');

if (!process.env.DATABASE_URL) {
    throw new Error(
        'DATABASE_URL is not set. For testing, set it to the Neon Postgres connection string (see NEON_TESTING.md).'
    );
}

function syncDatabaseSchema() {
    console.log('Starting Prisma database synchronization...');

    const prismaCLI = path.join(
        rootDir,
        'node_modules',
        'prisma',
        'build',
        'index.js'
    );

    if (!fs.existsSync(prismaCLI)) {
        throw new Error('Prisma CLI not found. Check production dependencies.');
    }

    const result = spawnSync(
        process.execPath,
        [
            prismaCLI,
            'db',
            'push',
            '--schema',
            schemaPath
        ],
        {
            cwd: rootDir,
            env: process.env,
            stdio: 'inherit'
        }
    );

    if (result.error) {
        throw result.error;
    }

    if (result.status !== 0) {
        throw new Error(
            `Prisma synchronization failed with exit code ${result.status}`
        );
    }

    console.log('Prisma database synchronization completed successfully.');
}

// Do not start the application if database synchronization fails.
syncDatabaseSchema();

// ── Middleware ──

app.use(cors());
app.use(express.json());

// ── Existing routes ──

app.use('/api/suppliers', require('./routes/supplier'));
app.use('/api/customers', require('./routes/customer'));
app.use('/api/products', require('./routes/product'));
app.use('/api/items', require('./routes/item'));
app.use('/api/salespersons', require('./routes/salesperson'));
app.use('/api/servicecenters', require('./routes/servicecenter'));

app.use('/api/doa', require('./routes/doa'));
app.use('/api/pricedrop', require('./routes/pricedrop'));

// ── Khetlosys routes ──

app.use('/api/price-adjustments', require('./routes/priceAdjustment.route'));
app.use('/api/doa-replacements', require('./routes/doaReplacement.route'));
app.use('/api/schemes', require('./routes/scheme.route'));
app.use('/api/appearance', require('./routes/appearance.route'));
app.use('/api/expenses', require('./routes/expense.route'));

// ── Remaining existing routes ──

app.use('/api/change', require('./routes/change'));
app.use('/api/report', require('./routes/report'));
app.use('/api/purchases', require('./routes/purchase.route'));
app.use('/api/purchase-returns', require('./routes/purchaseReturn.route'));
app.use('/api/vouchers', require('./routes/voucher.route'));
app.use('/api/pettycash', require('./routes/pettycash.route'));
app.use('/api/sales', require('./routes/sale.route'));
app.use('/api/sale-returns', require('./routes/saleReturn.route'));
app.use('/api/supplier-payment', require('./routes/supplierPayment.route'));
app.use('/api/customer-payment', require('./routes/customerPayment.route'));
app.use('/api/payment-reminder', require('./routes/paymentReminder.route'));
app.use('/api/financestatus', require('./routes/financeStatus.route'));
app.use('/api/buyback', require('./routes/buyback.route'));
app.use('/api/company', require('./routes/company.route'));

// ── Health check ──

app.get('/api/health', (req, res) => {
    res.json({
        status: 'ok',
        time: new Date().toISOString()
    });
});

// ── Error handler ──

app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).json({
        success: false,
        error: 'Internal server error'
    });
});

// ── Start server ──

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`SMART STS Server running on port ${PORT}`);
});

module.exports = app;
