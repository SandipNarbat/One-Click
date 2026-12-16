// server/controllers/priceAdjustment.controller.js
const svc = require('../services/priceAdjustment.service');

// Plain JSON responses (not wrapped in { success, data }); errors as { error }.
const handle = (fn) => async (req, res) => {
  try {
    res.json(await fn(req));
  } catch (err) {
    console.error('[price-adjustments]', err);
    res.status(err.statusCode || 500).json({ error: err.message || 'Price adjustment failed' });
  }
};

module.exports = {
  options:        handle(() => svc.getOptions()),
  eligible:       handle((req) => svc.getEligible(req.query)),
  saleLines:      handle((req) => svc.getSaleLines(req.query)),
  list:           handle((req) => svc.list(req.query)),
  getById:        handle((req) => svc.getById(req.params.id)),
  create:         handle((req) => svc.create(req.body)),
  updateDocument: handle((req) => svc.updateDocument(req.params.id, req.body)),
  cancel:         handle((req) => svc.cancel(req.params.id, req.body?.reason)),
};
