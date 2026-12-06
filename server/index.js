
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

// Use the existing DATABASE_URL if configured.
// Otherwise, use the project's default SQLite database.
if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = 'file:./prisma/local.db';

    // Create the database directory if it doesn't exist.
    fs.mkdirSync(
        path.join(rootDir, 'prisma', 'prisma'),
        { recursive: true }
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

// ── Middleware ─────────────────────────────

app.use(cors());
app.use(express.json());

// ── Routes ─────────────────────────────────

app.use('/api/suppliers', require('./routes/supplier'));
app.use('/api/customers', require('./routes/customer'));
app.use('/api/products', require('./routes/product'));
app.use('/api/items', require('./routes/item'));
app.use('/api/salespersons', require('./routes/salesperson'));
app.use('/api/servicecenters', require('./routes/servicecenter'));

app.use('/api/doa', require('./routes/doa'));
app.use('/api/pricedrop', require('./routes/pricedrop'));
app.use('/api/change', require('./routes/change'));
app.use('/api/report', require('./routes/report'));
app.use('/api/purchases', require('./routes/purchase.route'));
app.use('/api/purchase-returns', require('./routes/purchaseReturn.route'));
app.use('/api/vouchers', require('./routes/voucher.route'));
app.use('/api/pettycash', require('./routes/pettycash.route'));
app.use('/api/supplier-payment', require('./routes/supplierPayment.route'));
app.use('/api/customer-payment', require('./routes/customerPayment.route'));
app.use('/api/sales', require('./routes/sale.route'));
app.use('/api/buyback', require('./routes/buyback.route'));
app.use('/api/financestatus', require('./routes/financeStatus.route'));
app.use('/api/payment-reminder', require('./routes/paymentReminder.route'));
app.use('/api/sale-returns', require('./routes/saleReturn.route'));
app.use('/api/company', require('./routes/company.route'));

// ── Health check ───────────────────────────

app.get('/api/health', (req, res) => {
    res.json({
        status: 'ok',
        time: new Date().toISOString()
    });
});

// ── Error handler ───────────────────────────

app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).json({
        success: false,
        error: 'Internal server error'
    });
});

// ── Start server ────────────────────────────

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`SMART STS Server running on port ${PORT}`);
});

module.exports = app;
