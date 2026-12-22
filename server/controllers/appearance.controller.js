// server/controllers/appearance.controller.js — plain JSON; errors as { error }
const svc = require('../services/appearance.service');
const handle = (fn) => async (req, res) => {
  try { res.json(await fn(req)); }
  catch (err) { console.error('[appearance]', err); res.status(err.statusCode || 500).json({ error: err.message || 'Appearance request failed' }); }
};
module.exports = {
  get:   handle(() => svc.getAppearance()),
  save:  handle((req) => svc.saveAppearance(req.body)),
  reset: handle(() => svc.resetAppearance()),
};
