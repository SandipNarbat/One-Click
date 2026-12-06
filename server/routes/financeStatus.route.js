const express = require("express");
const controller = require("../controllers/financeStatus.controller");

const router = express.Router();

// Fixed paths first, before any /:param route
router.get("/finance-names", controller.getFinanceNames);
router.get("/receipts/:saleId", controller.getFinanceReceipts);
router.get("/", controller.getFinanceStatus);
router.post("/receipt", controller.recordFinanceReceipt);

module.exports = router;
