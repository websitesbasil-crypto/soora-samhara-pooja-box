import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import Product from '../models/Product.js';
import Customer from '../models/Customer.js';
import AuditLog from '../models/AuditLog.js';
import RecoveryOutreachLog from '../models/RecoveryOutreachLog.js';
import orderService from './orderService.js';
import razorpayService from './razorpayService.js';
import razorpayRecoveryService from './razorpayRecoveryService.js';
import msg91Service from './msg91Service.js';
import brevoService from './brevoService.js';
import { ORDER_STATUS, PAYMENT_STATUS, PRODUCT_CATEGORIES, VALID_PRODUCT_CATEGORIES } from '../config/constants.js';
import { buildOrderCategoryQuery, normalizeCategoryFilter, POOJA_BOX_CUTOFF_DATE } from '../utils/categoryFilter.js';

const TOKEN_EXPIRY = '30d';
const PLACEHOLDER_ADDRESSES = new Set(['Verified via checkout', 'Provided at checkout']);

const getSecret = () =>
  process.env.ADMIN_JWT_SECRET || 'super_secret_jwt_key_sri_sankara_tv_2026_dev_mode';

const getPublicSiteUrl = () =>
  (process.env.PUBLIC_SITE_URL || process.env.FRONTEND_URL || 'https://www.srisankara.shop').replace(/\/+$/, '');

const normalizePhone = (phone) =>
  String(phone || '').trim().replace(/[\s-]/g, '').replace(/^\+?91/, '');

const isPlaceholderAddress = (addr) => {
  const trimmed = String(addr || '').trim();
  return !trimmed || PLACEHOLDER_ADDRESSES.has(trimmed);
};

const parseDateBoundary = (raw, isEnd = false) => {
  if (!raw) return null;
  const str = String(raw).trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(str)
    ? `${str}T${isEnd ? '23:59:59.999' : '00:00:00.000'}+05:30`
    : str;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    const err = new Error(`Invalid date value: "${raw}"`);
    err.statusCode = 400;
    throw err;
  }
  return d;
};

class AddressRecoveryService {
  createOrderRecoveryToken(order) {
    return jwt.sign(
      {
        purpose: 'missing_address_recovery',
        orderId: String(order._id),
        orderNumber: order.orderNumber
      },
      getSecret(),
      { expiresIn: TOKEN_EXPIRY }
    );
  }

  createRazorpayRecoveryToken({ razorpayPaymentId, orderNumber = '', category = 'yaagam', quantity = 1 }) {
    return jwt.sign(
      {
        purpose: 'razorpay_payment_recovery',
        razorpayPaymentId,
        orderNumber: orderNumber || '',
        category: category || 'yaagam',
        quantity: quantity || 1
      },
      getSecret(),
      { expiresIn: TOKEN_EXPIRY }
    );
  }

  buildUpdateUrl(token) {
    return `${getPublicSiteUrl()}/update-details?t=${encodeURIComponent(token)}`;
  }

  buildNeutralOrderLabel(orderOrTx) {
    const orderRef = orderOrTx.orderNumber || orderOrTx.razorpayPaymentId || 'Sri Sankara TV';
    const prodName = orderOrTx.productName || (orderOrTx.category === PRODUCT_CATEGORIES.BOOKS
      ? '1000 Namangal Books'
      : 'Maha Sudarshana Yaagam');
    return `${orderRef} - ${prodName}`;
  }

  buildWaMeUrl({ phone, customerName, orderRefLabel, updateUrl }) {
    const recipient = msg91Service.formatRecipientPhone(phone);
    if (!recipient || recipient.length < 10) return '';
    const text = [
      `Namaskaram ${customerName || 'Devotee'},`,
      '',
      `Thank you for your Sri Sankara TV order (${orderRefLabel}). To ensure timely dispatch, please confirm your complete door/street delivery address (and Natchathiram for Yaagam orders) using the link below:`,
      updateUrl,
      '',
      'Your order & payment are already confirmed.'
    ].join('\n');
    return `https://wa.me/${recipient}?text=${encodeURIComponent(text)}`;
  }

  /**
   * Builds lookup maps of known real customer addresses keyed by customerId, phone, and email
   */
  async buildSavedAddressLookup() {
    const [customers, validOrders] = await Promise.all([
      Customer.find({ 'addresses.0': { $exists: true } }).select('_id phone email addresses').lean(),
      Order.find({
        paymentStatus: { $in: [PAYMENT_STATUS.PAID, PAYMENT_STATUS.CAPTURED, PAYMENT_STATUS.REFUNDED] },
        'customer.address': { $nin: ['', 'Verified via checkout', 'Provided at checkout'] }
      })
        .sort({ createdAt: -1 })
        .select('customerId customer orderNumber createdAt')
        .lean()
    ]);

    const byCustomerId = new Map();
    const byPhone = new Map();
    const byEmail = new Map();

    const register = (keyMap, key, entry) => {
      if (!key || !entry || isPlaceholderAddress(entry.address)) return;
      if (!keyMap.has(key)) {
        keyMap.set(key, entry);
      }
    };

    for (const ord of validOrders) {
      const addrEntry = {
        address: String(ord.customer?.address || '').trim(),
        city: String(ord.customer?.city || '').trim(),
        state: String(ord.customer?.state || '').trim(),
        pincode: String(ord.customer?.pincode || '').trim(),
        sourceOrderNumber: ord.orderNumber
      };
      if (isPlaceholderAddress(addrEntry.address)) continue;

      if (ord.customerId) register(byCustomerId, String(ord.customerId), addrEntry);
      const phone = normalizePhone(ord.customer?.phone);
      if (phone) register(byPhone, phone, addrEntry);
      const email = String(ord.customer?.email || '').trim().toLowerCase();
      if (email) register(byEmail, email, addrEntry);
    }

    for (const cust of customers) {
      const validAddrs = (cust.addresses || []).filter((a) => !isPlaceholderAddress(a.address));
      if (validAddrs.length === 0) continue;
      const latest = validAddrs[validAddrs.length - 1];
      const addrEntry = {
        address: String(latest.address || '').trim(),
        city: String(latest.city || '').trim(),
        state: String(latest.state || '').trim(),
        pincode: String(latest.pincode || '').trim(),
        sourceOrderNumber: 'Saved Customer Profile'
      };
      register(byCustomerId, String(cust._id), addrEntry);
      const phone = normalizePhone(cust.phone);
      if (phone) register(byPhone, phone, addrEntry);
      const email = String(cust.email || '').trim().toLowerCase();
      if (email && !email.endsWith('@srisankara.shop')) register(byEmail, email, addrEntry);
    }

    return { byCustomerId, byPhone, byEmail };
  }

  findMatchedAddress(order, lookup) {
    if (!order || !lookup) return null;
    if (order.customerId) {
      const m = lookup.byCustomerId.get(String(order.customerId));
      if (m) return m;
    }
    const phone = normalizePhone(order.customer?.phone);
    if (phone && lookup.byPhone.has(phone)) {
      return lookup.byPhone.get(phone);
    }
    const email = String(order.customer?.email || '').trim().toLowerCase();
    if (email && lookup.byEmail.has(email)) {
      return lookup.byEmail.get(email);
    }
    return null;
  }

  /**
   * Lists orders from `from` (default 2026-12-16) that have placeholder addresses or were recovered via /missingaddress
   */
  async listMissingAddressOrders({
    from = '2026-12-16',
    to,
    category = 'all',
    status = 'pending',
    search = ''
  } = {}) {
    const fromDate = parseDateBoundary(from || '2026-12-16', false);
    const toDate = to ? parseDateBoundary(to, true) : null;
    if (fromDate && toDate && fromDate > toDate) {
      const err = new Error('From Date cannot be after To Date.');
      err.statusCode = 400;
      throw err;
    }

    const catFilter = normalizeCategoryFilter(category);
    const categoryQuery = buildOrderCategoryQuery(catFilter);
    const dateRange = {};
    if (fromDate) dateRange.$gte = fromDate;
    if (toDate) dateRange.$lte = toDate;

    const baseQuery = {
      ...categoryQuery,
      paymentStatus: { $in: [PAYMENT_STATUS.PAID, PAYMENT_STATUS.CAPTURED, PAYMENT_STATUS.REFUNDED] },
      ...(Object.keys(dateRange).length > 0 ? { createdAt: dateRange } : {}),
      $or: [
        { 'customer.address': { $in: ['', 'Verified via checkout', 'Provided at checkout'] } },
        { 'customer.address': { $exists: false } },
        { 'addressRecovery.originallyMissingAddress': true },
        { 'addressRecovery.completedAt': { $ne: null } },
        { 'addressRecovery.lastSentAt': { $ne: null } }
      ]
    };

    const [allAffected, manualTestDocs, lookup] = await Promise.all([
      Order.find({
        ...baseQuery,
        'addressRecovery.isManualTestEntry': { $ne: true }
      }).sort({ createdAt: -1 }).lean(),
      Order.find({
        ...buildOrderCategoryQuery(catFilter, { includeManualTests: true }),
        'addressRecovery.isManualTestEntry': true
      }).sort({ createdAt: -1 }).lean(),
      this.buildSavedAddressLookup()
    ]);

    let pendingCount = 0;
    let waSentCount = 0;
    let filledByCustomerCount = 0;
    let autoFilledOrAdminCount = 0;
    let completedCount = 0;
    let repeatRecoverableCount = 0;
    let withEmailCount = 0;

    const formatOrderDto = (ord, countStats = false) => {
      const stillMissing = isPlaceholderAddress(ord.customer?.address);
      const completed = !stillMissing;
      const recovery = ord.addressRecovery || {};
      const matchedRepeat = stillMissing && !recovery.isManualTestEntry ? this.findMatchedAddress(ord, lookup) : null;
      const isWaSent = Boolean(
        recovery.lastSentAt && ['msg91', 'whatsapp'].includes(recovery.lastChannel || 'whatsapp')
      );

      if (countStats) {
        if (stillMissing) {
          pendingCount += 1;
          if (matchedRepeat) repeatRecoverableCount += 1;
          if (ord.customer?.email) withEmailCount += 1;
        } else {
          completedCount += 1;
          if (recovery.completedVia === 'customer_link') {
            filledByCustomerCount += 1;
          } else {
            autoFilledOrAdminCount += 1;
          }
        }

        if (isWaSent) {
          waSentCount += 1;
        }
      }

      const token = this.createOrderRecoveryToken(ord);
      const updateUrl = this.buildUpdateUrl(token);
      const orderRefLabel = this.buildNeutralOrderLabel(ord);
      const waMeUrl = this.buildWaMeUrl({
        phone: ord.customer?.phone,
        customerName: ord.customer?.name,
        orderRefLabel,
        updateUrl
      });

      return {
        _id: ord._id,
        orderNumber: ord.orderNumber,
        createdAt: ord.createdAt,
        category: ord.category || PRODUCT_CATEGORIES.YAAGAM,
        productName: ord.productName,
        items: ord.items || [],
        quantity: ord.quantity,
        totalAmountInPaise: ord.totalAmountInPaise,
        totalAmountInRupees: (ord.totalAmountInPaise || 0) / 100,
        customer: ord.customer,
        sankalpamDetails: ord.sankalpamDetails || [],
        isMissingAddress: stillMissing,
        isCompleted: completed,
        isWaSent,
        isManualTestEntry: Boolean(recovery.isManualTestEntry),
        matchedRepeatAddress: matchedRepeat,
        addressRecovery: {
          originallyMissingAddress: Boolean(recovery.originallyMissingAddress || stillMissing),
          isManualTestEntry: Boolean(recovery.isManualTestEntry),
          lastSentAt: recovery.lastSentAt || null,
          lastChannel: recovery.lastChannel || null,
          sendCount: recovery.sendCount || 0,
          completedAt: recovery.completedAt || null,
          completedVia: recovery.completedVia || (completed ? 'manual' : null)
        },
        updateUrl,
        waMeUrl
      };
    };

    const mapped = allAffected.map((ord) => formatOrderDto(ord, true));
    const manualTestOrders = manualTestDocs.map((ord) => formatOrderDto(ord, false));

    const searchLower = String(search || '').trim().toLowerCase();
    const matchesSearch = (item) => {
      if (!searchLower) return true;
      const hay = [
        item.orderNumber,
        item.customer?.name,
        item.customer?.phone,
        item.customer?.email,
        item.customer?.city,
        item.customer?.pincode,
        item.customer?.address
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(searchLower);
    };

    const filtered = status === 'manual_test'
      ? manualTestOrders.filter(matchesSearch)
      : mapped.filter((item) => {
          if (status === 'pending' && !item.isMissingAddress) return false;
          if (status === 'wa_sent' && (!item.isMissingAddress || !item.isWaSent)) return false;
          if (status === 'filled_by_customer' && item.addressRecovery.completedVia !== 'customer_link') return false;
          if (status === 'completed' && !item.isCompleted) return false;
          return matchesSearch(item);
        });

    return {
      orders: filtered,
      summary: {
        totalAffected: mapped.length,
        pendingCount,
        waSentCount,
        filledByCustomerCount,
        autoFilledOrAdminCount,
        completedCount,
        repeatRecoverableCount,
        withEmailCount,
        manualTestCount: manualTestOrders.length,
        msg91TemplateConfigured: msg91Service.hasRecoveryTemplate()
      }
    };
  }

  /**
   * Matches currently pending placeholder-address orders against prior saved real addresses
   */
  async backfillRepeatCustomers({ from = '2026-12-16', to, category = 'all', adminUser } = {}) {
    const fromDate = parseDateBoundary(from || '2026-12-16', false);
    const toDate = to ? parseDateBoundary(to, true) : null;
    const catFilter = normalizeCategoryFilter(category);
    const categoryQuery = buildOrderCategoryQuery(catFilter);
    const dateRange = {};
    if (fromDate) dateRange.$gte = fromDate;
    if (toDate) dateRange.$lte = toDate;

    const [pendingOrders, lookup] = await Promise.all([
      Order.find({
        ...categoryQuery,
        paymentStatus: { $in: [PAYMENT_STATUS.PAID, PAYMENT_STATUS.CAPTURED, PAYMENT_STATUS.REFUNDED] },
        ...(Object.keys(dateRange).length > 0 ? { createdAt: dateRange } : {}),
        $or: [
          { 'customer.address': { $in: ['', 'Verified via checkout', 'Provided at checkout'] } },
          { 'customer.address': { $exists: false } }
        ]
      }),
      this.buildSavedAddressLookup()
    ]);

    let updatedCount = 0;
    const updatedOrderNumbers = [];

    for (const order of pendingOrders) {
      const match = this.findMatchedAddress(order, lookup);
      if (!match || isPlaceholderAddress(match.address)) continue;

      order.customer.address = match.address;
      if (match.city && (!order.customer.city || order.customer.city === 'Chennai')) {
        order.customer.city = match.city;
      }
      if (match.state && (!order.customer.state || order.customer.state === 'Tamil Nadu')) {
        order.customer.state = match.state;
      }
      if (match.pincode && (!order.customer.pincode || order.customer.pincode === '600001')) {
        order.customer.pincode = match.pincode;
      }

      order.addressRecovery = {
        ...(order.addressRecovery || {}),
        originallyMissingAddress: true,
        completedAt: new Date(),
        completedVia: 'repeat_backfill'
      };
      order.markModified('customer');
      order.timeline.push({
        status: order.orderStatus || ORDER_STATUS.PAID,
        note: `Address automatically matched from repeat customer profile (${match.sourceOrderNumber}).`,
        timestamp: new Date(),
        updatedBy: adminUser?.name || 'Admin'
      });
      await order.save();

      updatedCount += 1;
      updatedOrderNumbers.push(order.orderNumber);
    }

    if (adminUser?._id && updatedCount > 0) {
      await AuditLog.create({
        adminUserId: adminUser._id,
        adminEmail: adminUser.email,
        action: 'BACKFILL_REPEAT_CUSTOMER_ADDRESSES',
        resourceType: 'ORDER',
        resourceId: 'bulk_repeat_backfill',
        changes: {
          updatedCount,
          orderNumbers: updatedOrderNumbers.slice(0, 50)
        }
      }).catch(() => {});
    }

    return { updatedCount, orderNumbers: updatedOrderNumbers };
  }

  /**
   * Dispatches single or bulk WhatsApp (MSG91 or instant wa.me tracking) / Email recovery for existing orders
   */
  async sendMissingAddressOutreach({ orderIds = [], channel = 'msg91', adminUser } = {}) {
    if (!Array.isArray(orderIds) || orderIds.length === 0) {
      const err = new Error('Select at least one order.');
      err.statusCode = 400;
      throw err;
    }

    const orders = await Order.find({ _id: { $in: orderIds } });
    if (orders.length === 0) {
      const err = new Error('No matching orders found.');
      err.statusCode = 404;
      throw err;
    }

    const prepared = orders.map((order) => {
      const token = this.createOrderRecoveryToken(order);
      const updateUrl = this.buildUpdateUrl(token);
      const orderRefLabel = this.buildNeutralOrderLabel(order);
      const waMeUrl = this.buildWaMeUrl({
        phone: order.customer?.phone,
        customerName: order.customer?.name,
        orderRefLabel,
        updateUrl
      });
      return { order, token, updateUrl, orderRefLabel, waMeUrl };
    });

    if (channel === 'whatsapp_link') {
      const first = prepared[0];
      first.order.addressRecovery = {
        ...(first.order.addressRecovery || {}),
        originallyMissingAddress: true,
        lastSentAt: new Date(),
        lastChannel: 'whatsapp',
        sendCount: (first.order.addressRecovery?.sendCount || 0) + 1
      };
      await first.order.save();
      return {
        sentCount: 1,
        waMeUrl: first.waMeUrl,
        updateUrl: first.updateUrl,
        orderNumber: first.order.orderNumber
      };
    }

    if (channel === 'email') {
      let sentCount = 0;
      for (const item of prepared) {
        if (!item.order.customer?.email) continue;
        await brevoService.sendAddressRecoveryEmail({
          toEmail: item.order.customer.email,
          toName: item.order.customer.name,
          orderRefLabel: item.orderRefLabel,
          updateUrl: item.updateUrl,
          order: item.order
        });
        item.order.addressRecovery = {
          ...(item.order.addressRecovery || {}),
          originallyMissingAddress: true,
          lastSentAt: new Date(),
          lastChannel: 'email',
          sendCount: (item.order.addressRecovery?.sendCount || 0) + 1
        };
        await item.order.save();
        sentCount += 1;
      }
      return { sentCount, channel: 'email' };
    }

    // Default: MSG91 Bulk / Single WhatsApp Template
    const batchResult = await msg91Service.sendAddressRecoveryWhatsAppBatch(
      prepared.map((item) => ({
        phone: item.order.customer?.phone,
        customerName: item.order.customer?.name,
        orderRefLabel: item.orderRefLabel,
        token: item.token,
        updateUrl: item.updateUrl,
        category: item.order.category,
        productId: item.order.productId,
        productName: item.order.productName,
        items: item.order.items
      }))
    );

    if (!batchResult.success) {
      return {
        ...batchResult,
        sentCount: 0,
        waMeUrl: prepared.length === 1 ? prepared[0].waMeUrl : null
      };
    }

    const now = new Date();
    for (const item of prepared) {
      item.order.addressRecovery = {
        ...(item.order.addressRecovery || {}),
        originallyMissingAddress: true,
        lastSentAt: now,
        lastChannel: 'msg91',
        sendCount: (item.order.addressRecovery?.sendCount || 0) + 1
      };
      await item.order.save();
    }

    if (adminUser?._id) {
      await AuditLog.create({
        adminUserId: adminUser._id,
        adminEmail: adminUser.email,
        action: 'SEND_MISSING_ADDRESS_WHATSAPP',
        resourceType: 'ORDER',
        resourceId: prepared.length === 1 ? prepared[0].order._id.toString() : 'bulk_whatsapp',
        changes: {
          channel: 'msg91',
          sentCount: batchResult.sentCount,
          simulated: Boolean(batchResult.simulated)
        }
      }).catch(() => {});
    }

    return {
      success: true,
      sentCount: batchResult.sentCount,
      simulated: Boolean(batchResult.simulated)
    };
  }

  /**
   * Dispatches single or bulk WhatsApp recovery (using the same common neutral MSG91 template)
   * for unrecorded Razorpay captured transactions on /admin/razorpay-recovery
   */
  async sendRazorpayRecoveryWhatsApp({ payments = [], channel = 'msg91', adminUser } = {}) {
    if (!Array.isArray(payments) || payments.length === 0) {
      const err = new Error('Select at least one Razorpay transaction.');
      err.statusCode = 400;
      throw err;
    }

    const prepared = payments.map((tx) => {
      const token = this.createRazorpayRecoveryToken({
        razorpayPaymentId: tx.razorpayPaymentId,
        orderNumber: tx.orderNumber || '',
        category: tx.category || 'yaagam',
        quantity: tx.quantity || 1
      });
      const updateUrl = this.buildUpdateUrl(token);
      const amountLabel = tx.amountInRupees ? `Rs. ${Number(tx.amountInRupees).toLocaleString('en-IN')}` : '';
      const orderRefLabel = [
        tx.orderNumber || tx.razorpayPaymentId,
        tx.productName || (tx.category === PRODUCT_CATEGORIES.BOOKS ? '1000 Namangal Books' : 'Maha Sudarshana Yaagam'),
        amountLabel
      ].filter(Boolean).join(' - ');

      const waMeUrl = this.buildWaMeUrl({
        phone: tx.customer?.phone,
        customerName: tx.customer?.name,
        orderRefLabel,
        updateUrl
      });

      return { tx, token, updateUrl, orderRefLabel, waMeUrl };
    });

    if (channel === 'whatsapp_link') {
      const first = prepared[0];
      await RecoveryOutreachLog.findOneAndUpdate(
        { razorpayPaymentId: first.tx.razorpayPaymentId },
        {
          $set: {
            razorpayOrderId: first.tx.razorpayOrderId || '',
            orderNumber: first.tx.orderNumber || '',
            phone: normalizePhone(first.tx.customer?.phone),
            lastSentAt: new Date(),
            lastChannel: 'whatsapp'
          },
          $inc: { sendCount: 1 }
        },
        { upsert: true, new: true }
      );
      return {
        success: true,
        sentCount: 1,
        waMeUrl: first.waMeUrl,
        updateUrl: first.updateUrl
      };
    }

    const batchResult = await msg91Service.sendAddressRecoveryWhatsAppBatch(
      prepared.map((item) => ({
        phone: item.tx.customer?.phone,
        customerName: item.tx.customer?.name,
        orderRefLabel: item.orderRefLabel,
        token: item.token,
        updateUrl: item.updateUrl,
        category: item.tx.category,
        productName: item.tx.productName
      }))
    );

    if (!batchResult.success) {
      return {
        ...batchResult,
        sentCount: 0,
        waMeUrl: prepared.length === 1 ? prepared[0].waMeUrl : null
      };
    }

    const now = new Date();
    await Promise.all(
      prepared.map((item) =>
        RecoveryOutreachLog.findOneAndUpdate(
          { razorpayPaymentId: item.tx.razorpayPaymentId },
          {
            $set: {
              razorpayOrderId: item.tx.razorpayOrderId || '',
              orderNumber: item.tx.orderNumber || '',
              phone: normalizePhone(item.tx.customer?.phone),
              lastSentAt: now,
              lastChannel: 'msg91'
            },
            $inc: { sendCount: 1 }
          },
          { upsert: true }
        )
      )
    );

    if (adminUser?._id) {
      await AuditLog.create({
        adminUserId: adminUser._id,
        adminEmail: adminUser.email,
        action: 'SEND_RAZORPAY_RECOVERY_WHATSAPP',
        resourceType: 'PAYMENT',
        resourceId: prepared.length === 1 ? prepared[0].tx.razorpayPaymentId : 'bulk_razorpay_wa',
        changes: {
          sentCount: batchResult.sentCount,
          simulated: Boolean(batchResult.simulated)
        }
      }).catch(() => {});
    }

    return {
      success: true,
      sentCount: batchResult.sentCount,
      simulated: Boolean(batchResult.simulated)
    };
  }

  /**
   * Manual Admin Edit of customer delivery address + Sankalpam details for an existing order
   */
  async updateAdminCustomerDetails({ orderId, customer, sankalpamDetails, adminUser }) {
    const order = await Order.findById(orderId);
    if (!order) {
      const err = new Error('Order not found.');
      err.statusCode = 404;
      throw err;
    }

    if (!customer || !customer.address || isPlaceholderAddress(customer.address) || customer.address.trim().length < 5) {
      const err = new Error('Enter complete delivery street address (minimum 5 characters).');
      err.statusCode = 400;
      throw err;
    }
    if (!customer.city || customer.city.trim().length < 2) {
      const err = new Error('Enter delivery city.');
      err.statusCode = 400;
      throw err;
    }
    if (!customer.state || customer.state.trim().length < 2) {
      const err = new Error('Enter delivery state.');
      err.statusCode = 400;
      throw err;
    }
    if (!customer.pincode || !/^\d{6}$/.test(String(customer.pincode).trim())) {
      const err = new Error('Enter a valid 6-digit PIN code.');
      err.statusCode = 400;
      throw err;
    }

    const wasPlaceholder = isPlaceholderAddress(order.customer?.address);
    order.customer.address = customer.address.trim();
    order.customer.city = customer.city.trim();
    order.customer.state = customer.state.trim();
    order.customer.pincode = String(customer.pincode).trim();
    if (customer.name && customer.name.trim().length >= 2) {
      order.customer.name = customer.name.trim();
    }
    if (customer.phone && /^[6-9]\d{9}$/.test(normalizePhone(customer.phone))) {
      order.customer.phone = normalizePhone(customer.phone);
    }

    if (order.category !== PRODUCT_CATEGORIES.BOOKS && Array.isArray(sankalpamDetails)) {
      order.sankalpamDetails = sankalpamDetails
        .slice(0, 4)
        .map((p) => ({
          name: typeof p?.name === 'string' ? p.name.trim() : '',
          natchathiram: typeof p?.natchathiram === 'string' ? p.natchathiram.trim() : ''
        }))
        .filter((p) => p.name.length > 0 || p.natchathiram.length > 0);
    }

    order.addressRecovery = {
      ...(order.addressRecovery || {}),
      originallyMissingAddress: Boolean(order.addressRecovery?.originallyMissingAddress || wasPlaceholder),
      completedAt: new Date(),
      completedVia: 'admin_manual'
    };
    order.markModified('customer');
    order.timeline.push({
      status: order.orderStatus || ORDER_STATUS.PAID,
      note: 'Delivery address & details updated manually by Admin.',
      timestamp: new Date(),
      updatedBy: adminUser?.name || 'Admin'
    });
    await order.save();
    await orderService.upsertCustomerForOrder(order, { incrementStats: false });

    if (adminUser?._id) {
      await AuditLog.create({
        adminUserId: adminUser._id,
        adminEmail: adminUser.email,
        action: 'UPDATE_ORDER_CUSTOMER_ADDRESS',
        resourceType: 'ORDER',
        resourceId: order._id.toString(),
        changes: {
          orderNumber: order.orderNumber,
          address: order.customer.address,
          city: order.customer.city,
          pincode: order.customer.pincode
        }
      }).catch(() => {});
    }

    return order;
  }

  /**
   * Decodes and verifies a public recovery JWT and returns safe order/payment details for /update-details
   */
  async verifyCustomerRecoveryLink(token) {
    if (!token) {
      const err = new Error('Missing recovery verification token.');
      err.statusCode = 400;
      throw err;
    }

    let decoded;
    try {
      decoded = jwt.verify(String(token).trim(), getSecret());
    } catch {
      const err = new Error('This update link is invalid or has expired. Please contact Sri Sankara TV support.');
      err.statusCode = 400;
      throw err;
    }

    if (decoded.purpose === 'missing_address_recovery') {
      const order = await Order.findById(decoded.orderId).lean();
      if (!order || order.orderNumber !== decoded.orderNumber) {
        const err = new Error('Matching order record not found.');
        err.statusCode = 404;
        throw err;
      }

      const stillMissing = isPlaceholderAddress(order.customer?.address);
      const alreadyCompleted = !stillMissing;

      return {
        mode: 'missing_address',
        orderNumber: order.orderNumber,
        category: order.category || PRODUCT_CATEGORIES.YAAGAM,
        productName: order.productName,
        items: order.items || [],
        quantity: order.quantity || 1,
        totalAmountInRupees: (order.totalAmountInPaise || 0) / 100,
        paymentStatus: order.paymentStatus,
        createdAt: order.createdAt,
        customer: {
          name: order.customer?.name || 'Devotee',
          phone: order.customer?.phone || '',
          email: order.customer?.email || '',
          address: stillMissing ? '' : (order.customer?.address || ''),
          city: order.customer?.city || '',
          state: order.customer?.state || 'Tamil Nadu',
          pincode: order.customer?.pincode || ''
        },
        sankalpamDetails: order.sankalpamDetails || [],
        alreadyCompleted
      };
    }

    if (decoded.purpose === 'razorpay_payment_recovery') {
      const existingOrder = await Order.findOne({
        $or: [
          { razorpayPaymentId: decoded.razorpayPaymentId },
          ...(decoded.orderNumber ? [{ orderNumber: decoded.orderNumber }] : [])
        ]
      }).lean();

      if (existingOrder) {
        const stillMissing = isPlaceholderAddress(existingOrder.customer?.address);
        return {
          mode: 'razorpay_recovery',
          razorpayPaymentId: decoded.razorpayPaymentId,
          orderNumber: existingOrder.orderNumber,
          category: existingOrder.category || decoded.category || PRODUCT_CATEGORIES.YAAGAM,
          productName: existingOrder.productName,
          items: existingOrder.items || [],
          quantity: existingOrder.quantity || 1,
          totalAmountInRupees: (existingOrder.totalAmountInPaise || 0) / 100,
          paymentStatus: existingOrder.paymentStatus,
          createdAt: existingOrder.createdAt,
          customer: {
            name: existingOrder.customer?.name || 'Devotee',
            phone: existingOrder.customer?.phone || '',
            email: existingOrder.customer?.email || '',
            address: stillMissing ? '' : (existingOrder.customer?.address || ''),
            city: existingOrder.customer?.city || '',
            state: existingOrder.customer?.state || 'Tamil Nadu',
            pincode: existingOrder.customer?.pincode || ''
          },
          sankalpamDetails: existingOrder.sankalpamDetails || [],
          alreadyCompleted: !stillMissing
        };
      }

      const gatewayPayment = await razorpayService.fetchPayment(decoded.razorpayPaymentId);
      const notes = gatewayPayment?.notes || {};
      const capturedAt = gatewayPayment?.created_at
        ? new Date(gatewayPayment.created_at * 1000)
        : new Date();
      const category = VALID_PRODUCT_CATEGORIES.includes(String(decoded.category || notes.category || '').toLowerCase())
        ? String(decoded.category || notes.category).toLowerCase()
        : (capturedAt < POOJA_BOX_CUTOFF_DATE ? PRODUCT_CATEGORIES.POOJA_BOX : PRODUCT_CATEGORIES.YAAGAM);

      return {
        mode: 'razorpay_recovery',
        razorpayPaymentId: decoded.razorpayPaymentId,
        orderNumber: decoded.orderNumber || notes.orderNumber || decoded.razorpayPaymentId,
        category,
        productName: notes.productName || (category === PRODUCT_CATEGORIES.BOOKS
          ? '1000 Namangal 1000 Kathaigal'
          : 'Maha Sudarshana Yaagam'),
        items: [],
        quantity: Math.max(1, parseInt(decoded.quantity || notes.quantity || 1, 10) || 1),
        totalAmountInRupees: (gatewayPayment?.amount || 0) / 100,
        paymentStatus: 'PAID',
        createdAt: capturedAt,
        customer: {
          name: (notes.customerName || 'Devotee').trim(),
          phone: normalizePhone(notes.customerPhone || gatewayPayment?.contact || ''),
          email: (notes.customerEmail || gatewayPayment?.email || '').trim().toLowerCase(),
          address: isPlaceholderAddress(notes.address) ? '' : String(notes.address).trim(),
          city: (notes.city || '').trim(),
          state: (notes.state || 'Tamil Nadu').trim(),
          pincode: (notes.pincode || '').trim()
        },
        sankalpamDetails: [],
        alreadyCompleted: false
      };
    }

    const err = new Error('Invalid recovery token purpose.');
    err.statusCode = 400;
    throw err;
  }

  /**
   * Validates structured full address (Door/Flat, Street/Area, City, State, Pincode) + optional Natchathiram
   * and persists onto Order (or creates Order via razorpayRecoveryService)
   */
  async submitCustomerRecoveryDetails({
    token,
    doorFlat,
    streetArea,
    landmark = '',
    address = '',
    city,
    state,
    pincode,
    sankalpamDetails = []
  }) {
    if (!token) {
      const err = new Error('Missing verification token.');
      err.statusCode = 400;
      throw err;
    }

    let decoded;
    try {
      decoded = jwt.verify(String(token).trim(), getSecret());
    } catch {
      const err = new Error('This update link is invalid or has expired.');
      err.statusCode = 400;
      throw err;
    }

    const cleanDoor = String(doorFlat || '').trim();
    const cleanStreet = String(streetArea || '').trim();
    const cleanLandmark = String(landmark || '').trim();

    let combinedAddress = '';
    if (cleanDoor || cleanStreet) {
      if (cleanDoor.length < 1) {
        const err = new Error('Please enter your Door / Flat No. or Building Name.');
        err.statusCode = 400;
        throw err;
      }
      if (cleanStreet.length < 4) {
        const err = new Error('Please enter your Street Name and Area / Locality.');
        err.statusCode = 400;
        throw err;
      }
      combinedAddress = [cleanDoor, cleanStreet, cleanLandmark].filter(Boolean).join(', ');
    } else {
      combinedAddress = String(address || '').trim();
    }

    if (combinedAddress.length < 8 || isPlaceholderAddress(combinedAddress)) {
      const err = new Error('Please enter a valid complete delivery address (Door/Flat No., Street & Area).');
      err.statusCode = 400;
      throw err;
    }

    const cleanCity = String(city || '').trim();
    const cleanState = String(state || '').trim();
    const cleanPincode = String(pincode || '').trim();

    if (cleanCity.length < 2) {
      const err = new Error('Please enter your City / Town.');
      err.statusCode = 400;
      throw err;
    }
    if (cleanState.length < 2) {
      const err = new Error('Please enter your State.');
      err.statusCode = 400;
      throw err;
    }
    if (!/^[1-9]\d{5}$/.test(cleanPincode)) {
      const err = new Error('Please enter a valid 6-digit PIN code.');
      err.statusCode = 400;
      throw err;
    }

    const cleanSankalpam = Array.isArray(sankalpamDetails)
      ? sankalpamDetails
          .slice(0, 4)
          .map((p) => ({
            name: typeof p?.name === 'string' ? p.name.trim() : '',
            natchathiram: typeof p?.natchathiram === 'string' ? p.natchathiram.trim() : ''
          }))
          .filter((p) => p.name.length > 0 || p.natchathiram.length > 0)
      : [];

    if (decoded.purpose === 'missing_address_recovery') {
      const order = await Order.findById(decoded.orderId);
      if (!order || order.orderNumber !== decoded.orderNumber) {
        const err = new Error('Order not found.');
        err.statusCode = 404;
        throw err;
      }

      if (!isPlaceholderAddress(order.customer?.address)) {
        return {
          alreadyCompleted: true,
          orderNumber: order.orderNumber,
          customer: order.customer,
          sankalpamDetails: order.sankalpamDetails || []
        };
      }

      order.customer.address = combinedAddress;
      order.customer.city = cleanCity;
      order.customer.state = cleanState;
      order.customer.pincode = cleanPincode;

      if (order.category !== PRODUCT_CATEGORIES.BOOKS && cleanSankalpam.length > 0) {
        order.sankalpamDetails = cleanSankalpam;
      }

      order.addressRecovery = {
        ...(order.addressRecovery || {}),
        originallyMissingAddress: true,
        completedAt: new Date(),
        completedVia: 'customer_link'
      };
      order.markModified('customer');
      order.timeline.push({
        status: order.orderStatus || ORDER_STATUS.PAID,
        note: 'Delivery address submitted by devotee via self-service update link.',
        timestamp: new Date(),
        updatedBy: 'Customer'
      });
      await order.save();
      if (!order.addressRecovery?.isManualTestEntry) {
        await orderService.upsertCustomerForOrder(order, { incrementStats: false });
      }

      return {
        alreadyCompleted: false,
        orderNumber: order.orderNumber,
        customer: order.customer,
        sankalpamDetails: order.sankalpamDetails || []
      };
    }

    if (decoded.purpose === 'razorpay_payment_recovery') {
      // Idempotency guard: if order already exists & has real address, return safely
      const existingOrder = await Order.findOne({
        $or: [
          { razorpayPaymentId: decoded.razorpayPaymentId },
          ...(decoded.orderNumber ? [{ orderNumber: decoded.orderNumber }] : [])
        ]
      });

      if (existingOrder) {
        if (isPlaceholderAddress(existingOrder.customer?.address)) {
          existingOrder.customer.address = combinedAddress;
          existingOrder.customer.city = cleanCity;
          existingOrder.customer.state = cleanState;
          existingOrder.customer.pincode = cleanPincode;
          if (existingOrder.category !== PRODUCT_CATEGORIES.BOOKS && cleanSankalpam.length > 0) {
            existingOrder.sankalpamDetails = cleanSankalpam;
          }
          existingOrder.addressRecovery = {
            ...(existingOrder.addressRecovery || {}),
            originallyMissingAddress: true,
            completedAt: new Date(),
            completedVia: 'customer_link'
          };
          existingOrder.markModified('customer');
          await existingOrder.save();
        }
        return {
          alreadyCompleted: false,
          orderNumber: existingOrder.orderNumber,
          customer: existingOrder.customer,
          sankalpamDetails: existingOrder.sankalpamDetails || []
        };
      }

      const gatewayPayment = await razorpayService.fetchPayment(decoded.razorpayPaymentId);
      const notes = gatewayPayment?.notes || {};
      const customerPayload = {
        name: (notes.customerName || 'Devotee').trim(),
        phone: normalizePhone(notes.customerPhone || gatewayPayment?.contact || '9999999999'),
        email: (notes.customerEmail || gatewayPayment?.email || '').trim().toLowerCase(),
        address: combinedAddress,
        city: cleanCity,
        state: cleanState,
        pincode: cleanPincode
      };

      const { order } = await razorpayRecoveryService.recoverMissingOrder({
        razorpayPaymentId: decoded.razorpayPaymentId,
        category: decoded.category || notes.category,
        quantity: decoded.quantity || notes.quantity || 1,
        customer: customerPayload,
        sankalpamDetails: cleanSankalpam,
        sendNotification: true,
        adminNotes: 'Completed by devotee via WhatsApp self-service link',
        adminUser: null
      });

      order.addressRecovery = {
        ...(order.addressRecovery || {}),
        originallyMissingAddress: true,
        completedAt: new Date(),
        completedVia: 'customer_link'
      };
      await order.save();

      await RecoveryOutreachLog.findOneAndUpdate(
        { razorpayPaymentId: decoded.razorpayPaymentId },
        {
          $set: {
            razorpayOrderId: order.razorpayOrderId || '',
            orderNumber: order.orderNumber || '',
            phone: order.customer?.phone || '',
            completedAt: new Date(),
            recoveredOrderId: order._id
          }
        },
        { upsert: true }
      ).catch(() => {});

      return {
        alreadyCompleted: false,
        orderNumber: order.orderNumber,
        customer: order.customer,
        sankalpamDetails: order.sankalpamDetails || []
      };
    }

    const err = new Error('Unsupported recovery token.');
    err.statusCode = 400;
    throw err;
  }

  /**
   * Creates an isolated Manual Test Entry inside /missingaddress so Admin can test WhatsApp + /update-details
   * without polluting main Orders/Revenue until promoted via Send to Main
   */
  async createManualTestOrder({
    name,
    phone,
    email = '',
    category = PRODUCT_CATEGORIES.YAAGAM,
    productName,
    quantity = 1,
    amountInRupees = 2500,
    city = 'Chennai',
    state = 'Tamil Nadu',
    pincode = '600001',
    adminUser
  }) {
    const cleanName = String(name || '').trim();
    if (cleanName.length < 2) {
      const err = new Error('Enter customer full name (min 2 characters).');
      err.statusCode = 400;
      throw err;
    }
    const cleanPhone = normalizePhone(phone);
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      const err = new Error('Enter a valid 10-digit Indian mobile number.');
      err.statusCode = 400;
      throw err;
    }
    const cleanPin = String(pincode || '600001').trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      const err = new Error('Enter a valid 6-digit PIN code.');
      err.statusCode = 400;
      throw err;
    }

    const resolvedCategory = VALID_PRODUCT_CATEGORIES.includes(String(category || '').toLowerCase())
      ? String(category).toLowerCase()
      : PRODUCT_CATEGORIES.YAAGAM;

    let product = resolvedCategory === PRODUCT_CATEGORIES.BOOKS
      ? await Product.findOne({ category: PRODUCT_CATEGORIES.BOOKS }).sort({ sortOrder: 1 })
      : await Product.findOne({ category: resolvedCategory }).sort({ sortOrder: 1 });
    if (!product) {
      product = await Product.findOne({ isActive: true }) || await Product.findOne({});
    }
    if (!product) {
      const err = new Error('No product found in database.');
      err.statusCode = 400;
      throw err;
    }

    const qty = Math.max(1, parseInt(quantity, 10) || 1);
    const totalPaise = Math.max(100, Math.round((Number(amountInRupees) || 2500) * 100));
    const unitPaise = Math.round(totalPaise / qty);
    const orderNumber = `SSK-TEST-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const order = new Order({
      orderNumber,
      customer: {
        name: cleanName,
        phone: cleanPhone,
        email: String(email || '').trim().toLowerCase(),
        address: 'Verified via checkout',
        city: String(city || 'Chennai').trim(),
        state: String(state || 'Tamil Nadu').trim(),
        pincode: cleanPin
      },
      sankalpamDetails: [],
      productId: product._id,
      productName: String(productName || product.name).trim(),
      category: resolvedCategory,
      items: [{
        productId: product._id,
        sku: product.sku || '',
        title: String(productName || product.name).trim(),
        category: resolvedCategory,
        quantity: qty,
        unitPriceInPaise: unitPaise,
        deliveryChargeInPaise: 0,
        lineTotalInPaise: totalPaise
      }],
      quantity: qty,
      unitPriceInPaise: unitPaise,
      subtotalInPaise: totalPaise,
      deliveryChargeInPaise: 0,
      discountInPaise: 0,
      totalAmountInPaise: totalPaise,
      currency: 'INR',
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.PAID,
      razorpayOrderId: `order_test_${crypto.randomBytes(5).toString('hex')}`,
      razorpayPaymentId: `pay_test_${crypto.randomBytes(5).toString('hex')}`,
      addressRecovery: {
        originallyMissingAddress: true,
        isManualTestEntry: true
      },
      timeline: [{
        status: ORDER_STATUS.PAID,
        note: `Manual recovery test entry created by ${adminUser?.name || 'Admin'}.`,
        timestamp: new Date(),
        updatedBy: adminUser?.name || 'Admin'
      }]
    });
    await order.save();
    return order;
  }

  /**
   * Deletes ONLY a Manual Test Entry created on /missingaddress
   */
  async deleteManualTestOrder(orderId) {
    const order = await Order.findById(orderId);
    if (!order) {
      const err = new Error('Manual test entry not found.');
      err.statusCode = 404;
      throw err;
    }
    if (!order.addressRecovery?.isManualTestEntry) {
      const err = new Error('Only Manual Test Entries can be deleted from this screen.');
      err.statusCode = 403;
      throw err;
    }
    await Order.deleteOne({ _id: order._id });
    return { deletedOrderNumber: order.orderNumber };
  }

  /**
   * Promotes a Manual Test Entry to a Main Order (visible in Admin Orders, Dashboard, Exports, Customer)
   */
  async promoteManualTestOrderToMain(orderId, adminUser) {
    const order = await Order.findById(orderId);
    if (!order) {
      const err = new Error('Manual test entry not found.');
      err.statusCode = 404;
      throw err;
    }
    if (!order.addressRecovery?.isManualTestEntry) {
      const err = new Error('Order is already in Main Orders.');
      err.statusCode = 400;
      throw err;
    }

    if (String(order.orderNumber).startsWith('SSK-TEST-')) {
      let candidate = `SSK-2026-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      while (await Order.findOne({ orderNumber: candidate }).lean()) {
        candidate = `SSK-2026-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      }
      order.orderNumber = candidate;
    }

    order.addressRecovery = {
      ...(order.addressRecovery || {}),
      isManualTestEntry: false,
      promotedToMainAt: new Date()
    };
    order.timeline.push({
      status: order.orderStatus || ORDER_STATUS.PAID,
      note: `Manual test entry promoted to Main Orders by ${adminUser?.name || 'Admin'}.`,
      timestamp: new Date(),
      updatedBy: adminUser?.name || 'Admin'
    });
    await order.save();

    const existingPay = await Payment.findOne({ orderId: order._id });
    if (!existingPay) {
      const payment = new Payment({
        internalPaymentId: `PAY-${order.orderNumber}-MAN`,
        orderId: order._id,
        orderNumber: order.orderNumber,
        category: order.category || PRODUCT_CATEGORIES.YAAGAM,
        razorpayOrderId: order.razorpayOrderId || `order_man_${crypto.randomBytes(4).toString('hex')}`,
        razorpayPaymentId: order.razorpayPaymentId || `pay_man_${crypto.randomBytes(4).toString('hex')}`,
        amountInPaise: order.totalAmountInPaise,
        currency: order.currency || 'INR',
        status: PAYMENT_STATUS.CAPTURED,
        method: 'manual_admin',
        email: order.customer?.email || null,
        contact: order.customer?.phone || null,
        verifiedAt: new Date(),
        isReconciled: true,
        reconciledAt: new Date()
      });
      await payment.save();
    }

    await orderService.upsertCustomerForOrder(order, { incrementStats: true });

    if (adminUser?._id) {
      await AuditLog.create({
        adminUserId: adminUser._id,
        adminEmail: adminUser.email,
        action: 'PROMOTE_MANUAL_RECOVERY_ORDER',
        resourceType: 'ORDER',
        resourceId: order._id.toString(),
        changes: { orderNumber: order.orderNumber, amountInRupees: (order.totalAmountInPaise || 0) / 100 }
      }).catch(() => {});
    }

    return order;
  }

  /**
   * Lists 16 Dec+ orders alongside matching Existing Customer / Earlier Order details for side-by-side comparison & push
   */
  async listCustomerComparisons({ from = '2026-12-16', to, category = 'all', filter = 'all', search = '' } = {}) {
    const fromDate = parseDateBoundary(from || '2026-12-16', false);
    const toDate = to ? parseDateBoundary(to, true) : null;
    const catFilter = normalizeCategoryFilter(category);
    const categoryQuery = buildOrderCategoryQuery(catFilter);
    const dateRange = {};
    if (fromDate) dateRange.$gte = fromDate;
    if (toDate) dateRange.$lte = toDate;

    const recentQuery = {
      ...categoryQuery,
      paymentStatus: { $in: [PAYMENT_STATUS.PAID, PAYMENT_STATUS.CAPTURED, PAYMENT_STATUS.REFUNDED] },
      ...(Object.keys(dateRange).length > 0 ? { createdAt: dateRange } : {}),
      $or: [
        { 'customer.address': { $in: ['', 'Verified via checkout', 'Provided at checkout'] } },
        { 'customer.address': { $exists: false } },
        { 'addressRecovery.originallyMissingAddress': true },
        { 'addressRecovery.completedAt': { $ne: null } }
      ]
    };

    const [recentOrders, allRealOrders, allCustomers] = await Promise.all([
      Order.find(recentQuery).sort({ createdAt: -1 }).lean(),
      Order.find({
        paymentStatus: { $in: [PAYMENT_STATUS.PAID, PAYMENT_STATUS.CAPTURED, PAYMENT_STATUS.REFUNDED] },
        'addressRecovery.isManualTestEntry': { $ne: true },
        'customer.address': { $nin: ['', 'Verified via checkout', 'Provided at checkout'] }
      })
        .sort({ createdAt: -1 })
        .select('_id orderNumber createdAt customerId customer sankalpamDetails productName category')
        .lean(),
      Customer.find({}).select('_id name phone email addresses totalOrders').lean()
    ]);

    const ordersByPhone = new Map();
    const ordersByEmail = new Map();
    const ordersByCustId = new Map();

    const pushMap = (map, key, val) => {
      if (!key) return;
      const list = map.get(key) || [];
      list.push(val);
      map.set(key, list);
    };

    for (const o of allRealOrders) {
      if (isPlaceholderAddress(o.customer?.address)) continue;
      if (o.customerId) pushMap(ordersByCustId, String(o.customerId), o);
      const p = normalizePhone(o.customer?.phone);
      if (p) pushMap(ordersByPhone, p, o);
      const em = String(o.customer?.email || '').trim().toLowerCase();
      if (em) pushMap(ordersByEmail, em, o);
    }

    const custById = new Map();
    const custByPhone = new Map();
    const custByEmail = new Map();
    for (const c of allCustomers) {
      custById.set(String(c._id), c);
      const p = normalizePhone(c.phone);
      if (p) custByPhone.set(p, c);
      const em = String(c.email || '').trim().toLowerCase();
      if (em && !em.endsWith('@srisankara.shop')) custByEmail.set(em, c);
    }

    const comparisons = [];
    for (const ord of recentOrders) {
      const p = normalizePhone(ord.customer?.phone);
      const em = String(ord.customer?.email || '').trim().toLowerCase();
      const cid = ord.customerId ? String(ord.customerId) : '';

      const priorOrders = [
        ...(cid ? (ordersByCustId.get(cid) || []) : []),
        ...(p ? (ordersByPhone.get(p) || []) : []),
        ...(em ? (ordersByEmail.get(em) || []) : [])
      ].filter((cand) => String(cand._id) !== String(ord._id));

      const matchedPrior = priorOrders[0] || null;
      const custDoc = (cid && custById.get(cid)) || (p && custByPhone.get(p)) || (em && custByEmail.get(em)) || null;
      const savedCustAddrs = (custDoc?.addresses || []).filter((a) => !isPlaceholderAddress(a.address));
      const latestCustAddr = savedCustAddrs.length > 0 ? savedCustAddrs[savedCustAddrs.length - 1] : null;

      if (!matchedPrior && !latestCustAddr) continue;

      const existingSource = matchedPrior
        ? {
            sourceType: 'previous_order',
            sourceLabel: `Order ${matchedPrior.orderNumber}`,
            date: matchedPrior.createdAt,
            name: matchedPrior.customer?.name || custDoc?.name || '',
            phone: matchedPrior.customer?.phone || custDoc?.phone || '',
            email: matchedPrior.customer?.email || custDoc?.email || '',
            address: matchedPrior.customer?.address || '',
            city: matchedPrior.customer?.city || '',
            state: matchedPrior.customer?.state || '',
            pincode: matchedPrior.customer?.pincode || '',
            sankalpamDetails: matchedPrior.sankalpamDetails || [],
            priorOrdersCount: priorOrders.length
          }
        : {
            sourceType: 'customer_profile',
            sourceLabel: `Customer Profile (${custDoc?.totalOrders || 1} order(s))`,
            date: null,
            name: custDoc?.name || '',
            phone: custDoc?.phone || '',
            email: custDoc?.email || '',
            address: latestCustAddr?.address || '',
            city: latestCustAddr?.city || '',
            state: latestCustAddr?.state || '',
            pincode: latestCustAddr?.pincode || '',
            sankalpamDetails: [],
            priorOrdersCount: custDoc?.totalOrders || 0
          };

      if (isPlaceholderAddress(existingSource.address)) continue;

      const recentMissing = isPlaceholderAddress(ord.customer?.address);
      const norm = (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const sameAddress =
        !recentMissing &&
        norm(existingSource.address) === norm(ord.customer?.address) &&
        norm(existingSource.pincode) === norm(ord.customer?.pincode);

      const isAlreadyPushedOrVerified = ['repeat_backfill', 'compare_push_existing', 'compare_verified_new'].includes(
        ord.addressRecovery?.completedVia
      );

      let comparisonStatus = 'matched_verified';
      if (recentMissing) {
        comparisonStatus = 'pending_push_existing';
      } else if (!sameAddress && !isAlreadyPushedOrVerified) {
        comparisonStatus = 'customer_diff';
      }

      comparisons.push({
        _id: ord._id,
        orderNumber: ord.orderNumber,
        createdAt: ord.createdAt,
        category: ord.category || PRODUCT_CATEGORIES.YAAGAM,
        productName: ord.productName,
        totalAmountInRupees: (ord.totalAmountInPaise || 0) / 100,
        comparisonStatus,
        isSameAddress: sameAddress,
        recentDetails: {
          name: ord.customer?.name || '',
          phone: ord.customer?.phone || '',
          email: ord.customer?.email || '',
          address: ord.customer?.address || '',
          city: ord.customer?.city || '',
          state: ord.customer?.state || '',
          pincode: ord.customer?.pincode || '',
          sankalpamDetails: ord.sankalpamDetails || [],
          completedVia: ord.addressRecovery?.completedVia || null
        },
        existingDetails: existingSource
      });
    }

    const searchLower = String(search || '').trim().toLowerCase();
    const filtered = comparisons.filter((row) => {
      if (filter === 'pending_push_existing' && row.comparisonStatus !== 'pending_push_existing') return false;
      if (filter === 'customer_diff' && row.comparisonStatus !== 'customer_diff') return false;
      if (filter === 'verified' && row.comparisonStatus !== 'matched_verified') return false;

      if (searchLower) {
        const hay = [
          row.orderNumber,
          row.recentDetails.name,
          row.recentDetails.phone,
          row.recentDetails.city,
          row.recentDetails.address,
          row.existingDetails.name,
          row.existingDetails.address,
          row.existingDetails.sourceLabel
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }
      return true;
    });

    return {
      comparisons: filtered,
      summary: {
        totalMatches: comparisons.length,
        pendingPushCount: comparisons.filter((c) => c.comparisonStatus === 'pending_push_existing').length,
        diffCount: comparisons.filter((c) => c.comparisonStatus === 'customer_diff').length,
        verifiedCount: comparisons.filter((c) => c.comparisonStatus === 'matched_verified').length
      }
    };
  }

  /**
   * Verifies & pushes chosen side (use_existing OR approve_new_and_sync) after side-by-side comparison
   */
  async pushComparisonDecision({ orderId, action = 'use_existing', existingDetails = null, adminUser }) {
    const order = await Order.findById(orderId);
    if (!order) {
      const err = new Error('Order not found.');
      err.statusCode = 404;
      throw err;
    }

    if (action === 'use_existing') {
      let source = existingDetails;
      if (!source || isPlaceholderAddress(source.address)) {
        const lookup = await this.buildSavedAddressLookup();
        source = this.findMatchedAddress(order, lookup);
      }
      if (!source || isPlaceholderAddress(source.address)) {
        const err = new Error('No valid existing address found to push.');
        err.statusCode = 400;
        throw err;
      }

      order.customer.address = String(source.address).trim();
      if (source.city) order.customer.city = String(source.city).trim();
      if (source.state) order.customer.state = String(source.state).trim();
      if (source.pincode && /^\d{6}$/.test(String(source.pincode).trim())) {
        order.customer.pincode = String(source.pincode).trim();
      }
      order.addressRecovery = {
        ...(order.addressRecovery || {}),
        originallyMissingAddress: true,
        completedAt: new Date(),
        completedVia: 'compare_push_existing'
      };
      order.markModified('customer');
      order.timeline.push({
        status: order.orderStatus || ORDER_STATUS.PAID,
        note: `Verified & pushed existing customer address (${source.sourceLabel || 'saved profile'}) by ${adminUser?.name || 'Admin'}.`,
        timestamp: new Date(),
        updatedBy: adminUser?.name || 'Admin'
      });
      await order.save();
    } else if (action === 'approve_new_and_sync') {
      if (isPlaceholderAddress(order.customer?.address)) {
        const err = new Error('This order still has a placeholder address. Use "Push Existing Address" or Edit instead.');
        err.statusCode = 400;
        throw err;
      }
      order.addressRecovery = {
        ...(order.addressRecovery || {}),
        originallyMissingAddress: true,
        completedAt: order.addressRecovery?.completedAt || new Date(),
        completedVia: 'compare_verified_new'
      };
      order.timeline.push({
        status: order.orderStatus || ORDER_STATUS.PAID,
        note: `Customer-submitted address verified against existing profile and synced by ${adminUser?.name || 'Admin'}.`,
        timestamp: new Date(),
        updatedBy: adminUser?.name || 'Admin'
      });
      await order.save();
      await orderService.upsertCustomerForOrder(order, { incrementStats: false });
    } else {
      const err = new Error('Invalid comparison push action.');
      err.statusCode = 400;
      throw err;
    }

    if (adminUser?._id) {
      await AuditLog.create({
        adminUserId: adminUser._id,
        adminEmail: adminUser.email,
        action: 'COMPARE_AND_PUSH_ADDRESS',
        resourceType: 'ORDER',
        resourceId: order._id.toString(),
        changes: { orderNumber: order.orderNumber, action, address: order.customer.address }
      }).catch(() => {});
    }

    return order;
  }
}

export default new AddressRecoveryService();
