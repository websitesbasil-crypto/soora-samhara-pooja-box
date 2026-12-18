import express from 'express';
import rateLimit from 'express-rate-limit';
import {
  createOrder,
  createCartOrder,
  getOrderStatus,
  getCustomerOrders,
  getAdminOrders,
  getAdminOrderById,
  updateOrderStatus,
  deleteAdminOrder,
  exportOrdersCSV,
  createManualOrder,
  getMissingAddressOrders,
  backfillRepeatAddressOrders,
  sendMissingAddressOutreach,
  updateAdminCustomerDetails,
  verifyCustomerRecoveryLink,
  submitCustomerRecoveryDetails,
  createManualTestOrder,
  deleteManualTestOrder,
  promoteManualTestOrder,
  getCustomerComparisons,
  pushCustomerComparison
} from '../controllers/orderController.js';
import { verifyAdminToken, requireRole } from '../middleware/auth.js';
import { verifyCustomerToken, optionalCustomerToken } from '../middleware/customerAuth.js';
import { ADMIN_ROLES } from '../config/constants.js';

const router = express.Router();

const orderCreationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 mins
  max: 30, // max 30 orders per 15 min per IP
  message: { success: false, message: 'Too many order requests. Please try again later.' }
});

// Customer Public Endpoints
router.post('/', orderCreationLimiter, optionalCustomerToken, createOrder);
router.post('/cart', orderCreationLimiter, verifyCustomerToken, createCartOrder);
router.get('/customer/my-orders', getCustomerOrders);
router.get('/missing-address/verify-link', verifyCustomerRecoveryLink);
router.post('/missing-address/submit', orderCreationLimiter, submitCustomerRecoveryDetails);
router.get('/:orderNumber/status', getOrderStatus);

// Admin endpoints
router.post('/admin/manual', verifyAdminToken, requireRole([ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ORDER_MANAGER]), createManualOrder);
router.get('/admin/missing-address', verifyAdminToken, requireRole([ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ORDER_MANAGER]), getMissingAddressOrders);
router.post('/admin/missing-address/backfill-repeat', verifyAdminToken, requireRole([ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ORDER_MANAGER]), backfillRepeatAddressOrders);
router.post('/admin/missing-address/send', verifyAdminToken, requireRole([ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ORDER_MANAGER]), sendMissingAddressOutreach);
router.post('/admin/missing-address/manual-test', verifyAdminToken, requireRole([ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ORDER_MANAGER]), createManualTestOrder);
router.post('/admin/missing-address/manual-test/:id/promote', verifyAdminToken, requireRole([ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ORDER_MANAGER]), promoteManualTestOrder);
router.delete('/admin/missing-address/manual-test/:id', verifyAdminToken, requireRole([ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ORDER_MANAGER]), deleteManualTestOrder);
router.get('/admin/missing-address/compare', verifyAdminToken, requireRole([ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ORDER_MANAGER]), getCustomerComparisons);
router.post('/admin/missing-address/compare/:id/push', verifyAdminToken, requireRole([ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ORDER_MANAGER]), pushCustomerComparison);
router.get('/admin/list', verifyAdminToken, getAdminOrders);
router.get('/admin/export-csv', verifyAdminToken, exportOrdersCSV);
router.patch('/admin/:id/customer-details', verifyAdminToken, requireRole([ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ORDER_MANAGER]), updateAdminCustomerDetails);
router.get('/admin/:id', verifyAdminToken, getAdminOrderById);
router.patch('/admin/:id/status', verifyAdminToken, requireRole([ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ORDER_MANAGER]), updateOrderStatus);
router.delete('/admin/:id', verifyAdminToken, requireRole([ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ORDER_MANAGER]), deleteAdminOrder);

export default router;
