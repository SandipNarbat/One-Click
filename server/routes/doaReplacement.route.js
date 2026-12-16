// server/routes/doaReplacement.route.js
// Mounted in server/index.js as:
//   app.use('/api/doa-replacements', require('./routes/doaReplacement.route'));
const router = require('express').Router();
const c = require('../controllers/doaReplacement.controller');

router.get('/lookup/old',    c.lookupOld);   // ?imei=
router.get('/lookup/new',    c.lookupNew);   // ?imei=&brand=&model=&oldImei=&colour=
router.get('/stats',         c.stats);
router.get('/',              c.list);
router.get('/:id',           c.getById);
router.post('/',             c.create);
router.post('/:id/replace',  c.replace);
router.post('/:id/reject',   c.reject);
router.post('/:id/cancel',   c.cancel);
router.put('/:id/finance',   c.updateFinance);
router.put('/:id/details',   c.updateDetails);

module.exports = router;
