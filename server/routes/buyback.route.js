const express = require("express");
const router = express.Router();
const buybackController = require("../controllers/buyback.controller");

// NOTE: /summary must be registered before /:id, otherwise Express
// matches "summary" as an :id param.
router.get("/summary", buybackController.getSummary);

router.get("/", buybackController.getAllBuyBacks);
router.get("/:id", buybackController.getBuyBackById);
router.post("/", buybackController.createBuyBack);
router.put("/:id", buybackController.updateBuyBack);
router.post("/:id/sell", buybackController.sellBuyBack);
router.post("/:id/cancel", buybackController.cancelBuyBack);

module.exports = router;
