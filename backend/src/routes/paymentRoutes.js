import express from 'express';
import {
  verifyPayment,
  handleWebhook,
  getAdminPayments,
  reconcilePayment,
  refundPayment,
  getMissingRazorpayPayments,
  recoverMissingRazorpayOrder,
  sendRazorpayRecoveryWhatsApp
} from '../controllers/paymentController.js';
import { verifyAdminToken, requireRole } from '../middleware/auth.js';
import { ADMIN_ROLES } from '../config/constants.js';

const router = express.Router();

// Public endpoints
router.post('/verify', verifyPayment);
router.post('/webhook', handleWebhook);

// Admin endpoints
router.get('/admin/list', verifyAdminToken, getAdminPayments);
router.get('/admin/missing', verifyAdminToken, requireRole([ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ORDER_MANAGER]), getMissingRazorpayPayments);
router.post('/admin/missing/send-whatsapp', verifyAdminToken, requireRole([ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ORDER_MANAGER]), sendRazorpayRecoveryWhatsApp);
router.post('/admin/recover-order', verifyAdminToken, requireRole([ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ORDER_MANAGER]), recoverMissingRazorpayOrder);
router.post('/admin/:id/reconcile', verifyAdminToken, requireRole([ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ORDER_MANAGER]), reconcilePayment);
router.post('/admin/:id/refund', verifyAdminToken, requireRole([ADMIN_ROLES.SUPER_ADMIN]), refundPayment);

export default router;
