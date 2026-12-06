const service = require("../services/paymentReminder.service");

function send(res, err, fallback = 500) {
  res.status(err.statusCode || fallback).json({ error: err.message });
}

// GET /api/payment-reminder/customers?filter=OVERDUE|DUE_SOON|FOLLOW_UP|ALL&q=
async function getCustomerDues(req, res) {
  try {
    res.status(200).json(await service.getCustomerDues({ filter: req.query.filter, q: req.query.q }));
  } catch (err) { send(res, err); }
}

// GET /api/payment-reminder/finance
async function getFinanceDues(req, res) {
  try {
    res.status(200).json(await service.getFinanceDues());
  } catch (err) { send(res, err); }
}

// GET /api/payment-reminder/follow-ups?saleId=  or  ?financeName=
async function getFollowUps(req, res) {
  try {
    res.status(200).json(await service.getFollowUps({ saleId: req.query.saleId, financeName: req.query.financeName }));
  } catch (err) { send(res, err, 400); }
}

// POST /api/payment-reminder/follow-ups
// Body: { kind: CUSTOMER|FINANCE, saleId | financeName, channel, note, nextFollowUpDate }
async function addFollowUp(req, res) {
  try {
    res.status(201).json(await service.addFollowUp(req.body || {}));
  } catch (err) { send(res, err, 400); }
}

module.exports = { getCustomerDues, getFinanceDues, getFollowUps, addFollowUp };