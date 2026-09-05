const express = require("express");
const controller = require("../controllers/saleReturn.controller");

const router = express.Router();

// NOTE: all of these must be registered BEFORE /:id, otherwise Express
// matches "search", "sale", "customer" etc. as an :id param and routes
// them to getReturnById instead.
router.get("/search", controller.searchSale);
router.get("/sale/:saleId/items", controller.getReturnableItems);
router.get("/customer/:customerId/items", controller.getCustomerItems);

router.get("/", controller.getAllReturns);
router.post("/", controller.createReturn);

router.get("/:id/credit-note", controller.getCreditNote);
router.get("/:id", controller.getReturnById);

module.exports = router;
