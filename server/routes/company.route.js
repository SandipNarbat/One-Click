const express = require('express');
const router = express.Router();

const companyController = require('../controllers/company.controller');

router.get('/', companyController.getCompany);
router.put('/', companyController.updateCompany);

module.exports = router;