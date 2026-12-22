// server/routes/expense.route.js
// Mounted in server/index.js as:
//   app.use('/api/expenses', require('./routes/expense.route'));
const router = require('express').Router();
const c = require('../controllers/expense.controller');

router.get('/dashboard',        c.dashboard);      // ?date=YYYY-MM-DD
router.get('/categories',       c.categories);     // ?all=true includes hidden
router.post('/categories',      c.createCategory);
router.put('/categories/:id',   c.updateCategory);
router.post('/',                c.create);
router.put('/:id',              c.update);
router.delete('/:id',           c.remove);         // hides it (can be restored)
router.post('/:id/restore',     c.restore);

module.exports = router;
