const express = require("express");
const controller = require("../controllers/paymentReminder.controller");

const router = express.Router();

router.get("/customers", controller.getCustomerDues);
router.get("/finance", controller.getFinanceDues);
router.get("/follow-ups", controller.getFollowUps);
router.post("/follow-ups", controller.addFollowUp);

module.exports = router;