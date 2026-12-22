// server/routes/appearance.route.js
// Mounted in server/index.js as:
//   app.use('/api/appearance', require('./routes/appearance.route'));
const router = require('express').Router();
const c = require('../controllers/appearance.controller');
router.get('/', c.get);
router.put('/', c.save);
router.delete('/', c.reset);   // back to defaults
module.exports = router;
