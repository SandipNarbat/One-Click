// server/routes/priceAdjustment.route.js
// Mounted in server/index.js as:
//   app.use('/api/price-adjustments', require('./routes/priceAdjustment.route'));
const router = require('express').Router();
const c = require('../controllers/priceAdjustment.controller');

router.get('/options',       c.options);
router.get('/eligible',      c.eligible);
router.get('/sale-lines',    c.saleLines);
router.get('/',              c.list);
router.get('/:id',           c.getById);
router.post('/',             c.create);
router.put('/:id/document',  c.updateDocument);
router.post('/:id/cancel',   c.cancel);

module.exports = router;
