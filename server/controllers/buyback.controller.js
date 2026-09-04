const buybackService = require("../services/buyback.service");

// POST /api/buyback
async function createBuyBack(req, res) {
  try {
    const buyback = await buybackService.createBuyBack(req.body);
    res.status(201).json({ success: true, data: buyback });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
}

// GET /api/buyback
async function getAllBuyBacks(req, res) {
  try {
    const buybacks = await buybackService.getAllBuyBacks(req.query);
    res.json({ success: true, data: buybacks });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
}

// GET /api/buyback/summary
async function getSummary(req, res) {
  try {
    const summary = await buybackService.getSummary();
    res.json({ success: true, data: summary });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
}

// GET /api/buyback/:id
async function getBuyBackById(req, res) {
  try {
    const id = Number(req.params.id);
    const buyback = await buybackService.getBuyBackById(id);
    if (!buyback) {
      return res
        .status(404)
        .json({ success: false, message: "BuyBack not found" });
    }
    res.json({ success: true, data: buyback });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
}

// PUT /api/buyback/:id
async function updateBuyBack(req, res) {
  try {
    const id = Number(req.params.id);
    const buyback = await buybackService.updateBuyBack(id, req.body);
    res.json({ success: true, data: buyback });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
}

// POST /api/buyback/:id/sell
async function sellBuyBack(req, res) {
  try {
    const id = Number(req.params.id);
    const buyback = await buybackService.sellBuyBack(id, req.body);
    res.json({ success: true, data: buyback });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
}

// POST /api/buyback/:id/cancel
async function cancelBuyBack(req, res) {
  try {
    const id = Number(req.params.id);
    const buyback = await buybackService.cancelBuyBack(id);
    res.json({ success: true, data: buyback });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
}

module.exports = {
  createBuyBack,
  getAllBuyBacks,
  getSummary,
  getBuyBackById,
  updateBuyBack,
  sellBuyBack,
  cancelBuyBack,
};
