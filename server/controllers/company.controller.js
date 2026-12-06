const companyService = require('../services/company.service');

const getCompany = async (req, res) => {
  try {
    const company = await companyService.getCompany();

    res.json(company);
  } catch (error) {
    console.error('Get company error:', error);

    res.status(500).json({
      error: error.message || 'Failed to get company details',
    });
  }
};

const updateCompany = async (req, res) => {
  try {
    if (!req.body.name || !req.body.name.trim()) {
      return res.status(400).json({
        error: 'Company name is required',
      });
    }

    const company = await companyService.updateCompany(req.body);

    res.json(company);
  } catch (error) {
    console.error('Update company error:', error);

    res.status(500).json({
      error: error.message || 'Failed to update company details',
    });
  }
};

module.exports = {
  getCompany,
  updateCompany,
};