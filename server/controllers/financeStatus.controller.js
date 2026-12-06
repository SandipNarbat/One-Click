const service = require("../services/financeStatus.service");

// GET /api/financestatus/finance-names
async function getFinanceNames(req, res) {
  try {
    const names = await service.getFinanceNames();
    res.status(200).json(names);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

// GET /api/financestatus?financeName=X&filter=ALL|PENDING|RECEIVED&fromDate=&toDate=
async function getFinanceStatus(req, res) {
  try {
    const { financeName, filter, fromDate, toDate } = req.query;
    const result = await service.getFinanceStatus({ financeName, filter, fromDate, toDate });
    res.status(200).json(result);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

// POST /api/financestatus/receipt
// Body: { saleId, amount, receiptDate, mode, referenceNo, remarks }
async function recordFinanceReceipt(req, res) {
  try {
    const sale = await service.recordFinanceReceipt(req.body || {});
    res.status(200).json(sale);
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: err.message });
  }
}

// GET /api/financestatus/receipts/:saleId
async function getFinanceReceipts(req, res) {
  try {
    const data = await service.getFinanceReceipts(Number(req.params.saleId));
    res.status(200).json(data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

module.exports = {
  getFinanceNames,
  getFinanceStatus,
  recordFinanceReceipt,
  getFinanceReceipts,
};
