const prisma = require('../prisma/prisma');

const DEFAULT_COMPANY_ID = 1;

const getCompany = async () => {
  let company = await prisma.company.findUnique({
    where: {
      id: DEFAULT_COMPANY_ID,
    },
  });

  // Create default company if it doesn't exist
  if (!company) {
    company = await prisma.company.create({
      data: {
        id: DEFAULT_COMPANY_ID,
        name: 'My Company',
      },
    });
  }

  return company;
};

const updateCompany = async (data) => {
  return prisma.company.upsert({
    where: {
      id: DEFAULT_COMPANY_ID,
    },
    update: {
      name: data.name,
      address: data.address || null,
      city: data.city || null,
      state: data.state || null,
      pincode: data.pincode || null,
      phone: data.phone || null,
      email: data.email || null,
      gstin: data.gstin || null,
      pan: data.pan || null,

      bankName: data.bankName || null,
      accountNo: data.accountNo || null,
      ifsc: data.ifsc || null,
      branch: data.branch || null,

      logo: data.logo || null,
    },
    create: {
      id: DEFAULT_COMPANY_ID,
      name: data.name,
      address: data.address || null,
      city: data.city || null,
      state: data.state || null,
      pincode: data.pincode || null,
      phone: data.phone || null,
      email: data.email || null,
      gstin: data.gstin || null,
      pan: data.pan || null,

      bankName: data.bankName || null,
      accountNo: data.accountNo || null,
      ifsc: data.ifsc || null,
      branch: data.branch || null,

      logo: data.logo || null,
    },
  });
};

module.exports = {
  getCompany,
  updateCompany,
};