// server/controllers/doaReplacement.controller.js
// Plain JSON responses (not wrapped); errors as { error }.
const svc = require('../services/doaReplacement.service');

const handle = (fn) => async (req, res) => {
  try {
    res.json(await fn(req));
  } catch (err) {
    console.error('[doa-replacements]', err);
    res.status(err.statusCode || 500).json({ error: err.message || 'DOA replacement failed' });
  }
};

module.exports = {
  lookupOld:     handle((req) => svc.lookupOld(req.query.imei)),
  lookupNew:     handle((req) => svc.lookupNew(req.query)),
  stats:         handle(() => svc.stats()),
  list:          handle((req) => svc.list(req.query)),
  getById:       handle((req) => svc.getById(req.params.id)),
  create:        handle((req) => svc.create(req.body)),
  replace:       handle((req) => svc.replace(req.params.id, req.body)),
  reject:        handle((req) => svc.reject(req.params.id, req.body?.reason)),
  cancel:        handle((req) => svc.cancel(req.params.id, req.body?.reason)),
  updateFinance: handle((req) => svc.updateFinance(req.params.id, req.body)),
  updateDetails: handle((req) => svc.updateDetails(req.params.id, req.body)),
};
