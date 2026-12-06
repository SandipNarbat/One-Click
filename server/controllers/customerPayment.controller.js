const service = require("../services/customerPayment.service");

async function searchCustomers(req, res) {
  try {
    const customers = await service.searchCustomers(req.query.q);
    res.status(200).json(customers);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

async function getOutstandingSummary(req, res) {
  try {
    const summary = await service.getCustomerOutstandingSummary(Number(req.params.customerId));
    res.status(200).json(summary);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

async function getPendingInvoices(req, res) {
  try {
    const grid = await service.getSaleGrid(Number(req.params.customerId), req.query.filter);
    res.status(200).json(grid);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

async function autoAllocate(req, res) {
  try {
    const { customerId, paymentAmount } = req.body;
    const result = await service.calculateAutoAllocation(Number(customerId), Number(paymentAmount));
    res.status(200).json(result);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

async function listPayments(req, res) {
  try {
    const result = await service.listPayments(req.query);
    res.status(200).json(result);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

async function getPaymentById(req, res) {
  try {
    const payment = await service.getPaymentById(Number(req.params.id));
    res.status(200).json(payment);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

// Form inputs arrive as strings ("5", "1200.50"); the service compares ids
// with === and Prisma needs real numbers, so normalise here once.
async function createPayment(req, res) {
  try {
    const b = req.body || {};
    const input = {
      ...b,
      customerId: Number(b.customerId),
      totalAmount: Number(b.totalAmount),
      items: (b.items || []).map((i) => ({
        saleId: Number(i.saleId),
        allocatedAmount: Number(i.allocatedAmount),
      })),
      payments: (b.payments || []).map((p) => ({ ...p, amount: Number(p.amount) })),
    };
    const payment = await service.createPayment(input);
    res.status(201).json(payment);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

// DELETE = cancel/reversal, not a hard delete. Body: { cancelReason }
async function cancelPayment(req, res) {
  try {
    const payment = await service.cancelPayment(Number(req.params.id), (req.body || {}).cancelReason);
    res.status(200).json(payment);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

async function getPrintData(req, res) {
  try {
    const data = await service.getPrintData(Number(req.params.id));
    res.status(200).json(data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

async function getCustomerLedger(req, res) {
  try {
    const { fromDate, toDate } = req.query;
    const ledger = await service.getCustomerLedger(Number(req.params.customerId), { fromDate, toDate });
    res.status(200).json(ledger);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

module.exports = {
  searchCustomers,
  getOutstandingSummary,
  getPendingInvoices,
  autoAllocate,
  listPayments,
  getPaymentById,
  createPayment,
  cancelPayment,
  getPrintData,
  getCustomerLedger,
};
