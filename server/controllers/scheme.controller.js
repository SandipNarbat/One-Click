const service = require("../services/scheme.service");

const fail = (res, err, code = 500) => res.status(err.statusCode || code).json({ error: err.message });

// GET /api/schemes?filter=RUNNING|UPCOMING|ENDED|ALL&brand=
async function list(req, res) {
  try { res.status(200).json(await service.listSchemes({ filter: req.query.filter, brand: req.query.brand })); }
  catch (err) { fail(res, err); }
}
// GET /api/schemes/:id
async function getOne(req, res) {
  try { res.status(200).json(await service.getScheme(Number(req.params.id))); }
  catch (err) { fail(res, err); }
}
// POST /api/schemes
async function create(req, res) {
  try { res.status(201).json(await service.createScheme(req.body || {})); }
  catch (err) { fail(res, err, 400); }
}
// PUT /api/schemes/:id
async function update(req, res) {
  try { res.status(200).json(await service.updateScheme(Number(req.params.id), req.body || {})); }
  catch (err) { fail(res, err, 400); }
}
// DELETE /api/schemes/:id
async function remove(req, res) {
  try { res.status(200).json(await service.deleteScheme(Number(req.params.id))); }
  catch (err) { fail(res, err, 400); }
}
// POST /api/schemes/:id/duplicate   Body: { name, fromDate, toDate }
async function duplicate(req, res) {
  try { res.status(201).json(await service.duplicateScheme(Number(req.params.id), req.body || {})); }
  catch (err) { fail(res, err, 400); }
}
// GET /api/schemes/:id/tracker
async function tracker(req, res) {
  try { res.status(200).json(await service.getTracker(Number(req.params.id))); }
  catch (err) { fail(res, err); }
}
// PUT /api/schemes/:id/gate   Body: { achieved }
async function gate(req, res) {
  try { res.status(200).json(await service.setGateAchieved(Number(req.params.id), (req.body || {}).achieved)); }
  catch (err) { fail(res, err, 400); }
}
// PUT /api/schemes/:id/model-price   Body: { model, basePrice, label }
async function modelPrice(req, res) {
  try { res.status(200).json(await service.setModelPrice(Number(req.params.id), req.body || {})); }
  catch (err) { fail(res, err, 400); }
}

module.exports = { list, getOne, create, update, remove, duplicate, tracker, gate, modelPrice };