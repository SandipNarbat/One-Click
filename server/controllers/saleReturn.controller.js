const service = require("../services/saleReturn.service");

// GET /api/sale-returns/search?type=billNo&value=INV-0012
async function searchSale(req, res) {
  try {
    const { type, value } = req.query;
    const results = await service.searchSale(type, value);
    res.status(200).json(results);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

// GET /api/sale-returns/sale/:saleId/items
async function getReturnableItems(req, res) {
  try {
    const data = await service.getReturnableItems(Number(req.params.saleId));
    res.status(200).json(data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

// GET /api/sale-returns/customer/:customerId/items
async function getCustomerItems(req, res) {
  try {
    const data = await service.getCustomerItems(Number(req.params.customerId));
    res.status(200).json(data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

// POST /api/sale-returns
async function createReturn(req, res) {
  try {
    const result = await service.createReturn(req.body);
    res.status(201).json(result);
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: err.message });
  }
}

// GET /api/sale-returns
async function getAllReturns(req, res) {
  try {
    const data = await service.getAllReturns();
    res.status(200).json(data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

// GET /api/sale-returns/:id
async function getReturnById(req, res) {
  try {
    const data = await service.getReturnById(Number(req.params.id));
    if (!data) return res.status(404).json({ error: "Return not found" });
    res.status(200).json(data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

// GET /api/sale-returns/:id/credit-note
async function getCreditNote(req, res) {
  try {
    const data = await service.getCreditNote(Number(req.params.id));
    res.status(200).json(data);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

module.exports = {
  searchSale,
  getReturnableItems,
  getCustomerItems,
  createReturn,
  getAllReturns,
  getReturnById,
  getCreditNote,
};
