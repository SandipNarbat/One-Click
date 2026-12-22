// src/api/axios.js
import axios from 'axios';

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const api = axios.create({
  baseURL: BASE_URL,
  timeout: 10000,
  headers: { 'Content-Type': 'application/json' }
});

// Request interceptor
api.interceptors.request.use(
  (config) => config,
  (error) => Promise.reject(error)
);

// Response interceptor — unwrap { success, data }
api.interceptors.response.use(
  (response) => response.data,
  (error) => {
    const message = error.response?.data?.error || 'Network error';
    return Promise.reject(new Error(message));
  }
);

// ── Supplier API ──────────────────────────
export const supplierAPI = {
  getAll:     ()       => api.get('/suppliers'),
  getById:    (id)     => api.get(`/suppliers/${id}`),
  getNextId:  ()       => api.get('/suppliers/generate/next-id'),
  create:     (data)   => api.post('/suppliers', data),
  update:     (id, data) => api.put(`/suppliers/${id}`, data),
  delete:     (id)     => api.delete(`/suppliers/${id}`),
  search:     (query)  => api.get(`/suppliers/search/${query}`),
};

// ── Customer API ──────────────────────────
export const customerAPI = {
  getAll:     ()       => api.get('/customers'),
  getById:    (id)     => api.get(`/customers/${id}`),
  getNextId:  ()       => api.get('/customers/generate/next-id'),
  create:     (data)   => api.post('/customers', data),
  update:     (id, data) => api.put(`/customers/${id}`, data),
  delete:     (id)     => api.delete(`/customers/${id}`),
  search:     (query)  => api.get(`/customers/search/${query}`),
};

// ── Product API ───────────────────────────
export const productAPI = {
  getAll:     ()       => api.get('/products'),
  getById:    (id)     => api.get(`/products/${id}`),
  create:     (data)   => api.post('/products', data),
  update:     (id, data) => api.put(`/products/${id}`, data),
  delete:     (id)     => api.delete(`/products/${id}`),
  search:     (query)  => api.get(`/products/search/${query}`),
  getItems:   (id)     => api.get(`/products/${id}/items`),
};

// ── Item API ──────────────────────────────
export const itemAPI = {
  getAll:     ()          => api.get('/items'),
  getById:    (id)        => api.get(`/items/${id}`),
  getNextId:  ()          => api.get('/items/generate/next-id'),
  create:     (data)      => api.post('/items', data),
  update:     (id, data)  => api.put(`/items/${id}`, data),
  delete:     (id)        => api.delete(`/items/${id}`),
  search:     (query)     => api.get(`/items/search/${query}`),
};

// ── Sales Person API ──────────────────────
export const salesPersonAPI = {
  getAll:    ()          => api.get('/salespersons'),
  getById:   (id)        => api.get(`/salespersons/${id}`),
  getNextId: ()          => api.get('/salespersons/generate/next-id'),
  create:    (data)      => api.post('/salespersons', data),
  update:    (id, data)  => api.put(`/salespersons/${id}`, data),
  delete:    (id)        => api.delete(`/salespersons/${id}`),
  search:    (query)     => api.get(`/salespersons/search/${query}`),
};

// ── Service Center API ────────────────────
export const serviceCenterAPI = {
  getAll:          ()         => api.get('/servicecenters'),
  getById:         (id)       => api.get(`/servicecenters/${id}`),
  getNextSerial:   ()         => api.get('/servicecenters/generate/next-serial'),
  getProductTypes: ()         => api.get('/servicecenters/options/product-types'),
  getBrands:       ()         => api.get('/servicecenters/options/brands'),
  create:          (data)     => api.post('/servicecenters', data),
  update:          (id, data) => api.put(`/servicecenters/${id}`, data),
  delete:          (id)       => api.delete(`/servicecenters/${id}`),
};

// ── DOA API ───────────────────────────────
export const doaAPI = {
  getAll:           (supplierId) => api.get('/doa', { params: { supplierId } }),
  getById:          (id)         => api.get(`/doa/${id}`),
  getBySupplier:    (supplierId) => api.get(`/doa/supplier/${supplierId}`),
  getSupplierStats: (supplierId) => api.get(`/doa/stats/supplier/${supplierId}`),
  create:           (data)       => api.post('/doa', data),
  update:           (id, data)   => api.put(`/doa/${id}`, data),
  delete:           (id)         => api.delete(`/doa/${id}`),
};

// ── Price Drop API ────────────────────────
export const priceDropAPI = {
  getItems:      (params) => api.get('/pricedrop/items', { params }),
  getModels:     (params) => api.get('/pricedrop/options/models', { params }),
  getBrands:     (params) => api.get('/pricedrop/options/brands', { params }),
  applyDrop:     (data)   => api.post('/pricedrop/apply', data),
  getHistory:    (itemId) => api.get(`/pricedrop/history/${itemId}`),
  getAllHistory:  (params) => api.get('/pricedrop/history', { params }),
};

// ── Change Master API ─────────────────────
export const changeAPI = {
  getItems:          (params)    => api.get('/change/items', { params }),
  getItemById:       (itemId)    => api.get(`/change/item/${itemId}`),
  getModels:         ()          => api.get('/change/options/models'),
  getBrands:         ()          => api.get('/change/options/brands'),
  getColours:        ()          => api.get('/change/options/colours'),
  changeSalePrice:   (id, data)  => api.put(`/change/sale-price/${id}`, data),
  changeSalePriceBulk: (data)    => api.put('/change/sale-price-bulk', data),
  changeProductDetails:(id, data)=> api.put(`/change/product-details/${id}`, data),
  changeImei:        (id, data)  => api.put(`/change/imei/${id}`, data),
};

// ── Report API ────────────────────────────
export const reportAPI = {
  getReport:        (params) => api.get('/report', { params }),
  getSuppliers:     ()       => api.get('/report/options/suppliers'),
  getProducts:      ()       => api.get('/report/options/products'),
  getBrands:        ()       => api.get('/report/options/brands'),
  getModels:        ()       => api.get('/report/options/models'),
  getSummaryStats:  ()       => api.get('/report/stats/summary'),
  createSale:       (data)   => api.post('/report', data),
  updateSale:       (id, data) => api.put(`/report/${id}`, data),
  deleteSale:       (id)     => api.delete(`/report/${id}`),
};

// ── Purchase API ──────────────────────────
export const purchaseAPI = {
  getAll:   ()           => api.get('/purchases/all'),
  getById:  (id)         => api.get(`/purchases/view/${id}`),
  create:   (data)       => api.post('/purchases/new', data),
  update:   (id, data)   => api.put(`/purchases/update/${id}`, data),
  delete:   (id)         => api.delete(`/purchases/delete/${id}`),
  search:   (query)      => api.get(`/purchases/search/${query}`),
};

// ── SALES API ──────────────────────────
export const saleAPI = {
  getAll:   ()           => api.get('/sales'),
  getById:  (id)         => api.get(`/sales/${id}`),
  create:   (data)       => api.post('/sales', data),
  update:   (id, data)   => api.put(`/sales/${id}`, data),
  delete:   (id)         => api.delete(`/sales/${id}`),

  search:   (query)      => api.get('/sales/search', {
    params: { q: query }
  }),
  lookup: (code) =>
    api.get(`/sales/lookup/${code}`),

  getStockInfo: (productId) =>
    api.get(`/sales/stock-info/${productId}`),
  

};
// ── APPREANCE API ──────────────────────────

export const appearanceAPI = {
  get:   ()     => api.get('/appearance'),
  save:  (data) => api.put('/appearance', data),
  reset: ()     => api.delete('/appearance'),
};



// ── Voucher API ───────────────────────────
export const voucherAPI = {
  getAll:    ()           => api.get('/vouchers/all'),
  getById:   (id)         => api.get(`/vouchers/view/${id}`),
  getNextNo: ()           => api.get('/vouchers/next-no'),
  create:    (data)       => api.post('/vouchers/new', data),
  update:    (id, data)   => api.put(`/vouchers/update/${id}`, data),
  confirm:   (id)         => api.put(`/vouchers/confirm/${id}`),
  delete:    (id)         => api.delete(`/vouchers/delete/${id}`),
  search:    (query)      => api.get(`/vouchers/search/${query}`),
};

// ── Petty Cash API ────────────────────────
export const pettyCashAPI = {
  getAll:    ()           => api.get('/pettycash/all'),
  getById:   (id)         => api.get(`/pettycash/view/${id}`),
  getNextNo: ()           => api.get('/pettycash/next-no'),
  create:    (data)       => api.post('/pettycash/new', data),
  update:    (id, data)   => api.put(`/pettycash/update/${id}`, data),
  confirm:   (id)         => api.put(`/pettycash/confirm/${id}`),
  delete:    (id)         => api.delete(`/pettycash/delete/${id}`),
  search:    (query)      => api.get(`/pettycash/search/${query}`),
};

// ── Purchase Return API ───────────────────
// Backend wraps responses as { success, data } — read `.data` off the result.
export const purchaseReturnAPI = {
  search:             (type, value) => api.get('/purchase-returns/search', { params: { type, value } }),
  getReturnableItems: (purchaseId)  => api.get(`/purchase-returns/purchase/${purchaseId}/items`),
  getSupplierItems:   (supplierId)  => api.get(`/purchase-returns/supplier/${supplierId}/items`),
  create:             (data)        => api.post('/purchase-returns/new', data),
  getAll:             ()            => api.get('/purchase-returns/all'),
  getById:            (id)          => api.get(`/purchase-returns/view/${id}`),
  getDebitNote:       (id)          => api.get(`/purchase-returns/debit-note/${id}`),
};

// ── Supplier Payment API ──────────────────
// Backend returns raw JSON (arrays/objects) — NOT wrapped in { success, data }.
export const supplierPaymentAPI = {
  searchSuppliers: (q)                 => api.get('/supplier-payment/suppliers/search', { params: { q } }),
  getOutstanding:  (supplierId)        => api.get(`/supplier-payment/outstanding/${supplierId}`),
  getPending:      (supplierId, filter, range = {}) =>
    api.get(`/supplier-payment/pending/${supplierId}`, {
      params: { filter, fromDate: range.fromDate, toDate: range.toDate },
    }),
  autoAllocate:    (data)              => api.post('/supplier-payment/auto-allocate', data),
  getLedger:       (supplierId, range = {}) =>
    api.get(`/supplier-payment/ledger/${supplierId}`, {
      params: { fromDate: range.fromDate, toDate: range.toDate },
    }),
  list:            (params)            => api.get('/supplier-payment', { params }),
  getById:         (id)                => api.get(`/supplier-payment/${id}`),
  create:          (data)              => api.post('/supplier-payment', data),
  update:          (id, data)          => api.put(`/supplier-payment/${id}`, data),
  cancel:          (id, cancelReason)  => api.delete(`/supplier-payment/${id}`, { data: { cancelReason } }),
  getPrint:        (id)                => api.get(`/supplier-payment/${id}/print`),
};

// ── BuyBack API ──────────────────────────────
export const buybackAPI = {
  getAll:     (params)    => api.get('/buyback', { params }),
  getById:    (id)        => api.get(`/buyback/${id}`),
  getSummary: ()          => api.get('/buyback/summary'),
  create:     (data)      => api.post('/buyback', data),
  update:     (id, data)  => api.put(`/buyback/${id}`, data),
  sell:       (id, data)  => api.post(`/buyback/${id}/sell`, data),
  cancel:     (id)        => api.post(`/buyback/${id}/cancel`),
};

//---- FinanceStatusAPI=-----------------
export const financeStatusAPI = {
  getFinanceNames:      ()       => api.get('/financestatus/finance-names'),
  getFinanceStatus:     (params) => api.get('/financestatus', { params }),
  // payload: { saleId, amount, receiptDate, mode, referenceNo, remarks }
  recordFinanceReceipt: (payload) => api.post('/financestatus/receipt', payload),
  getReceipts:          (saleId) => api.get(`/financestatus/receipts/${saleId}`),
};

//===CUSTOMERPAYMENT API -----//////

export const customerPaymentAPI = {
  searchCustomers:       (q)                  => api.get('/customer-payment/customers/search', { params: { q } }),
  getOutstandingSummary: (customerId)         => api.get(`/customer-payment/outstanding/${customerId}`),
  getPendingInvoices:    (customerId, filter) => api.get(`/customer-payment/pending/${customerId}`, { params: { filter } }),
  autoAllocate:          (customerId, paymentAmount) =>
    api.post('/customer-payment/auto-allocate', { customerId, paymentAmount }),
  getLedger:             (customerId, params) => api.get(`/customer-payment/ledger/${customerId}`, { params }),
  listPayments:          (params)             => api.get('/customer-payment', { params }),
  getById:               (id)                 => api.get(`/customer-payment/${id}`),
  create:                (payload)            => api.post('/customer-payment', payload),
  cancel:                (id, cancelReason)   => api.delete(`/customer-payment/${id}`, { data: { cancelReason } }),
  getPrintData:          (id)                 => api.get(`/customer-payment/${id}/print`),
};

//===PAYMENT REMINDER API -----//////

export const paymentReminderAPI = {
  getCustomerDues: (params)  => api.get('/payment-reminder/customers', { params }),
  getFinanceDues:  ()        => api.get('/payment-reminder/finance'),
  getFollowUps:    (params)  => api.get('/payment-reminder/follow-ups', { params }),
  // payload: { kind: 'CUSTOMER'|'FINANCE', saleId | financeName, channel, note, nextFollowUpDate }
  addFollowUp:     (payload) => api.post('/payment-reminder/follow-ups', payload),
};

//=== SCHEME API-----//////

export const schemeAPI = {
  list:          (params)           => api.get('/schemes', { params }),
  getById:       (id)               => api.get(`/schemes/${id}`),
  create:        (data)             => api.post('/schemes', data),
  update:        (id, data)         => api.put(`/schemes/${id}`, data),
  delete:        (id)               => api.delete(`/schemes/${id}`),
  duplicate:     (id, data)         => api.post(`/schemes/${id}/duplicate`, data),
  tracker:       (id)               => api.get(`/schemes/${id}/tracker`),
  setGate:       (id, achieved)     => api.put(`/schemes/${id}/gate`, { achieved }),
  setModelPrice: (id, payload)      => api.put(`/schemes/${id}/model-price`, payload), // { model, basePrice, label }
};

//=== PRICE DROP API-----//////

export const priceAdjustmentAPI = {
  options:        ()           => api.get('/price-adjustments/options'),
  eligible:       (params)     => api.get('/price-adjustments/eligible', { params }),
  saleLines:      (params)     => api.get('/price-adjustments/sale-lines', { params }),
  list:           (params)     => api.get('/price-adjustments', { params }),
  getById:        (id)         => api.get(`/price-adjustments/${id}`),
  create:         (data)       => api.post('/price-adjustments', data),
  updateDocument: (id, data)   => api.put(`/price-adjustments/${id}/document`, data),
  cancel:         (id, reason) => api.post(`/price-adjustments/${id}/cancel`, { reason }),
};
//=== PRICE Adjustment API-----//////
export const doaReplacementAPI = {
  lookupOld:     (imei)       => api.get('/doa-replacements/lookup/old', { params: { imei } }),
  lookupNew:     (params)     => api.get('/doa-replacements/lookup/new', { params }),
  stats:         ()           => api.get('/doa-replacements/stats'),
  list:          (params)     => api.get('/doa-replacements', { params }),
  getById:       (id)         => api.get(`/doa-replacements/${id}`),
  create:        (data)       => api.post('/doa-replacements', data),
  replace:       (id, data)   => api.post(`/doa-replacements/${id}/replace`, data),
  reject:        (id, reason) => api.post(`/doa-replacements/${id}/reject`, { reason }),
  cancel:        (id, reason) => api.post(`/doa-replacements/${id}/cancel`, { reason }),
  updateFinance: (id, data)   => api.put(`/doa-replacements/${id}/finance`, data),
  updateDetails: (id, data)   => api.put(`/doa-replacements/${id}/details`, data),
};

//=== EXPENSES MANAGEMENT API-----//////
export const expenseAPI = {
  dashboard:      (date)     => api.get('/expenses/dashboard', { params: { date } }),
  categories:     (all)      => api.get('/expenses/categories', { params: all ? { all: true } : {} }),
  createCategory: (data)     => api.post('/expenses/categories', data),
  updateCategory: (id, data) => api.put(`/expenses/categories/${id}`, data),
  create:         (data)     => api.post('/expenses', data),
  update:         (id, data) => api.put(`/expenses/${id}`, data),
  remove:         (id)       => api.delete(`/expenses/${id}`),
  restore:        (id)       => api.post(`/expenses/${id}/restore`),
};



// -- SALES RETURN API -------------------

export const saleReturnAPI = {
  search: (type, value) =>
    api.get('/sale-returns/search', {
      params: { type, value }
    }),

  getReturnableItems: (saleId) =>
    api.get(`/sale-returns/sale/${saleId}/items`),

  getCustomerItems: (customerId) =>
    api.get(`/sale-returns/customer/${customerId}/items`),

  create: (data) =>
    api.post('/sale-returns', data),

  getAll: () =>
    api.get('/sale-returns'),

  getCreditNote: (id) =>
    api.get(`/sale-returns/${id}/credit-note`),

  getById: (id) =>
    api.get(`/sale-returns/${id}`),
};

// =---- COMPANY API -----//

export const companyAPI = {
  get: () => api.get('/company'),
  update: (data) => api.put('/company', data),
};




export default api;
