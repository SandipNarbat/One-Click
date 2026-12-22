// server/controllers/expense.controller.js
// Plain JSON responses (not wrapped); errors as { error }.
const svc = require('../services/expense.service');

const handle = (fn) => async (req, res) => {
  try {
    res.json(await fn(req));
  } catch (err) {
    console.error('[expenses]', err);
    res.status(err.statusCode || 500).json({ error: err.message || 'Expense request failed' });
  }
};

module.exports = {
  dashboard:      handle((req) => svc.getDashboard(req.query)),
  categories:     handle((req) => svc.getCategories(req.query)),
  createCategory: handle((req) => svc.createCategory(req.body)),
  updateCategory: handle((req) => svc.updateCategory(req.params.id, req.body)),
  create:         handle((req) => svc.createExpense(req.body)),
  update:         handle((req) => svc.updateExpense(req.params.id, req.body)),
  remove:         handle((req) => svc.deleteExpense(req.params.id)),
  restore:        handle((req) => svc.restoreExpense(req.params.id)),
};
