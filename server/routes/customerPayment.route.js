const express = require("express");
const controller = require("../controllers/customerPayment.controller");

const router = express.Router();

// Customer search (name / code / mobile / GST)
router.get("/customers/search", controller.searchCustomers);

// Outstanding summary + ageing, shown when customer is selected
router.get("/outstanding/:customerId", controller.getOutstandingSummary);

// Sale grid — Outstanding Only / Fully Paid / All (default: OUTSTANDING_ONLY)
router.get("/pending/:customerId", controller.getPendingInvoices);

// Auto Allocate — pure calculation, does not persist anything. Body: { customerId, paymentAmount }
router.post("/auto-allocate", controller.autoAllocate);

// Customer Ledger (printable) — ?fromDate&toDate
router.get("/ledger/:customerId", controller.getCustomerLedger);

// CRUD
router.get("/", controller.listPayments);
router.get("/:id", controller.getPaymentById);
router.post("/", controller.createPayment);

// DELETE = cancel/reversal (see service). Body: { cancelReason }
router.delete("/:id", controller.cancelPayment);

// Print
router.get("/:id/print", controller.getPrintData);

module.exports = router;
