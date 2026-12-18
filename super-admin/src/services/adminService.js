import { api } from './apiClient';

const buildQuery = (params = {}) => {
  const clean = {};
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && !(k === 'category' && v === 'all')) {
      clean[k] = v;
    }
  });
  const q = new URLSearchParams(clean).toString();
  return q ? `?${q}` : '';
};

export const adminService = {
  // Authentication
  login: async (credentials) => api.post('/admin/auth/login', credentials),
  logout: async () => api.post('/admin/auth/logout'),
  getMe: async () => api.get('/admin/auth/me'),

  // Dashboard & Analytics
  getDashboard: async (category) => api.get(`/admin/dashboard${buildQuery({ category })}`),

  // Orders
  getOrders: async (params = {}) => {
    return api.get(`/orders/admin/list${buildQuery(params)}`);
  },
  getOrderById: async (id) => api.get(`/orders/admin/${id}`),
  createManualOrder: async (data) => api.post('/orders/admin/manual', data),
  updateOrderStatus: async (id, data) => api.patch(`/orders/admin/${id}/status`, data),
  updateOrderCustomerDetails: async (id, data) => api.patch(`/orders/admin/${id}/customer-details`, data),
  getMissingAddressOrders: async (params = {}) => {
    return api.get(`/orders/admin/missing-address${buildQuery(params)}`);
  },
  backfillRepeatAddresses: async (data = {}) => {
    return api.post('/orders/admin/missing-address/backfill-repeat', data);
  },
  sendMissingAddressOutreach: async (data = {}) => {
    return api.post('/orders/admin/missing-address/send', data);
  },
  createManualTestOrder: async (data = {}) => {
    return api.post('/orders/admin/missing-address/manual-test', data);
  },
  deleteManualTestOrder: async (id) => {
    return api.delete(`/orders/admin/missing-address/manual-test/${id}`);
  },
  promoteManualTestOrder: async (id) => {
    return api.post(`/orders/admin/missing-address/manual-test/${id}/promote`);
  },
  getCustomerComparisons: async (params = {}) => {
    return api.get(`/orders/admin/missing-address/compare${buildQuery(params)}`);
  },
  pushCustomerComparison: async (id, data = {}) => {
    return api.post(`/orders/admin/missing-address/compare/${id}/push`, data);
  },
  deleteOrder: async (id) => api.delete(`/orders/admin/${id}`),
  exportOrdersCSV: async (categoryOrParams) => {
    const params = typeof categoryOrParams === 'string'
      ? { category: categoryOrParams }
      : (categoryOrParams || {});
    return api.get(`/orders/admin/export-csv${buildQuery(params)}`);
  },

  // Products
  getProducts: async (category) => api.get(`/products/admin/all${buildQuery({ category })}`),
  updateProduct: async (id, data) => api.patch(`/products/admin/${id}`, data),

  // Customers
  getCustomers: async (params = {}) => {
    return api.get(`/admin/customers${buildQuery(params)}`);
  },

  // Payments & Refunds
  getPayments: async (params = {}) => {
    return api.get(`/payments/admin/list${buildQuery(params)}`);
  },
  getMissingRazorpayPayments: async (params = {}) => {
    return api.get(`/payments/admin/missing${buildQuery(params)}`);
  },
  sendRazorpayRecoveryWhatsApp: async (data) => {
    return api.post('/payments/admin/missing/send-whatsapp', data);
  },
  recoverMissingRazorpayOrder: async (data) => {
    return api.post('/payments/admin/recover-order', data);
  },
  reconcilePayment: async (id) => api.post(`/payments/admin/${id}/reconcile`),
  refundPayment: async (id, data) => api.post(`/payments/admin/${id}/refund`, data),
  getRefunds: async (params = {}) => {
    return api.get(`/admin/refunds${buildQuery(params)}`);
  },

  // Brevo Email Logs
  getEmailLogs: async (params = {}) => {
    return api.get(`/admin/email-logs${buildQuery(params)}`);
  },
  retryEmail: async (id) => api.post(`/admin/email-logs/${id}/retry`),

  // Content Management
  getContent: async (category) => api.get(`/admin/content${buildQuery({ category })}`),
  updateContent: async (data) => api.patch('/admin/content', data),

  // Staff User Management
  getUsers: async () => api.get('/admin/users'),
  createUser: async (data) => api.post('/admin/users', data),
  updateUser: async (id, data) => api.patch(`/admin/users/${id}`, data),

  // Settings
  getSettings: async () => api.get('/admin/settings'),
  updateSetting: async (key, data) => api.patch(`/admin/settings/${key}`, data),

  // Audit Logs
  getAuditLogs: async (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return api.get(`/admin/audit-logs${q ? `?${q}` : ''}`);
  },

  // Devotee Inquiries
  getInquiries: async (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return api.get(`/inquiries/admin/list${q ? `?${q}` : ''}`);
  },
  updateInquiryStatus: async (id, data) => api.patch(`/inquiries/admin/${id}/status`, data),
  deleteInquiry: async (id) => api.delete(`/inquiries/admin/${id}`)
};
