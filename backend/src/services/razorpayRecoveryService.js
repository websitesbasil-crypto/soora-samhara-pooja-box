import crypto from 'crypto';
import razorpayService from './razorpayService.js';
import brevoService from './brevoService.js';
import msg91Service from './msg91Service.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import Product from '../models/Product.js';
import Customer from '../models/Customer.js';
import AuditLog from '../models/AuditLog.js';
import RecoveryOutreachLog from '../models/RecoveryOutreachLog.js';
import {
  ORDER_STATUS,
  PAYMENT_STATUS,
  PRODUCT_CATEGORIES,
  VALID_PRODUCT_CATEGORIES,
  DEFAULT_PRODUCT
} from '../config/constants.js';
import { POOJA_BOX_CUTOFF_DATE, normalizeCategoryFilter } from '../utils/categoryFilter.js';

const MAX_FETCH_PAGES = 100; // up to 10,000 payments per query window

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

const normalizePhone = (raw) =>
  String(raw || '').trim().replace(/[\s-]/g, '').replace(/^\+?91/, '');

const inferCategory = (notes = {}, capturedAt) => {
  const explicit = String(notes.category || '').trim().toLowerCase();
  if (VALID_PRODUCT_CATEGORIES.includes(explicit)) return explicit;

  const prodName = String(notes.productName || '');
  if (/1000\s*namangal|book/i.test(prodName)) {
    return PRODUCT_CATEGORIES.BOOKS;
  }
  if (/sathru\s*samhara/i.test(prodName) || (capturedAt && capturedAt < POOJA_BOX_CUTOFF_DATE)) {
    return PRODUCT_CATEGORIES.POOJA_BOX;
  }
  return PRODUCT_CATEGORIES.YAAGAM;
};

class RazorpayRecoveryService {
  async fetchCapturedPaymentsInRange({ fromDate, toDate }) {
    const client = razorpayService.getClient();
    if (!client) {
      const err = new Error('Razorpay live credentials are not configured on the server.');
      err.statusCode = 503;
      throw err;
    }

    const fromUnix = Math.floor(fromDate.getTime() / 1000);
    const toUnix = Math.floor(toDate.getTime() / 1000);

    const captured = [];
    let skip = 0;
    const count = 100;

    for (let page = 0; page < MAX_FETCH_PAGES; page += 1) {
      const res = await client.payments.all({
        from: fromUnix,
        to: toUnix,
        count,
        skip
      });
      const items = res?.items || [];
      for (const p of items) {
        if (p.status === 'captured') {
          captured.push(p);
        }
      }
      if (items.length < count) break;
      skip += count;
    }

    return captured;
  }

  async listMissingCapturedPayments({
    from = '2026-11-24',
    to,
    category = 'all',
    scope = 'ssk',
    search = ''
  } = {}) {
    const fromDate = parseDateBoundary(from || '2026-11-24', false);
    const toDate = to ? parseDateBoundary(to, true) : new Date();
    if (fromDate > toDate) {
      const err = new Error('From Date cannot be after To Date.');
      err.statusCode = 400;
      throw err;
    }

    const categoryFilter = normalizeCategoryFilter(category);

    // 1. Fetch captured payments directly from Razorpay (read-only)
    const allCaptured = await this.fetchCapturedPaymentsInRange({ fromDate, toDate });

    // 2. Load existing identifiers from both Orders and Payments with lean projections
    const [existingOrders, existingPayments] = await Promise.all([
      Order.find({}, 'orderNumber razorpayOrderId razorpayPaymentId').lean(),
      Payment.find({}, 'orderNumber razorpayOrderId razorpayPaymentId').lean()
    ]);

    const existingPayIds = new Set();
    const existingRzpOrderIds = new Set();
    const existingOrderNumbers = new Set();

    for (const doc of [...existingOrders, ...existingPayments]) {
      if (doc.razorpayPaymentId) existingPayIds.add(String(doc.razorpayPaymentId).trim());
      if (doc.razorpayOrderId) existingRzpOrderIds.add(String(doc.razorpayOrderId).trim());
      if (doc.orderNumber) existingOrderNumbers.add(String(doc.orderNumber).trim().toUpperCase());
    }

    // 3. Diff: keep ONLY captured Razorpay payments that do NOT exist in MongoDB
    const scopedCaptured = scope === 'all'
      ? allCaptured
      : allCaptured.filter((p) => String(p.notes?.orderNumber || '').toUpperCase().startsWith('SSK-'));

    const missingRaw = [];
    let alreadyInDatabase = 0;

    for (const p of scopedCaptured) {
      const payId = p.id ? String(p.id).trim() : '';
      const rzpOrderId = p.order_id ? String(p.order_id).trim() : '';
      const orderNum = p.notes?.orderNumber ? String(p.notes.orderNumber).trim().toUpperCase() : '';

      const exists =
        (payId && existingPayIds.has(payId)) ||
        (rzpOrderId && existingRzpOrderIds.has(rzpOrderId)) ||
        (orderNum && existingOrderNumbers.has(orderNum));

      if (exists) {
        alreadyInDatabase += 1;
      } else {
        missingRaw.push(p);
      }
    }

    // 4. Map to safe DTOs & apply category/search filters
    const searchLower = String(search || '').trim().toLowerCase();

    const mapped = missingRaw.map((p) => {
      const notes = p.notes || {};
      const capturedAt = new Date((p.created_at || Math.floor(Date.now() / 1000)) * 1000);
      const inferredCategory = inferCategory(notes, capturedAt);
      const orderNumber = notes.orderNumber ? String(notes.orderNumber).trim().toUpperCase() : '';
      const rawPhone = notes.customerPhone || p.contact || '';
      const phone = normalizePhone(rawPhone);

      return {
        razorpayPaymentId: p.id,
        razorpayOrderId: p.order_id || '',
        orderNumber,
        isSskOrder: orderNumber.startsWith('SSK-'),
        category: inferredCategory,
        productName: notes.productName || (inferredCategory === PRODUCT_CATEGORIES.BOOKS
          ? '1000 Namangal 1000 Kathaigal'
          : inferredCategory === PRODUCT_CATEGORIES.POOJA_BOX
            ? 'Sathru Samhara Maha Yagam'
            : 'Maha Sudarshana Yaagam'),
        quantity: Math.max(1, parseInt(notes.quantity || 1, 10) || 1),
        amountInPaise: p.amount || 0,
        amountInRupees: (p.amount || 0) / 100,
        currency: p.currency || 'INR',
        method: p.method || 'online',
        bank: p.bank || null,
        wallet: p.wallet || null,
        vpa: p.vpa || null,
        capturedAt,
        customer: {
          name: (notes.customerName || '').trim(),
          phone,
          email: (notes.customerEmail || p.email || '').trim().toLowerCase(),
          address: (notes.address || '').trim(),
          city: (notes.city || '').trim(),
          state: (notes.state || 'Tamil Nadu').trim(),
          pincode: (notes.pincode || '').trim()
        },
        sankalpamCount: parseInt(notes.sankalpamCount || 0, 10) || 0,
        rawNotes: notes
      };
    });

    const filtered = mapped.filter((item) => {
      if (categoryFilter && item.category !== categoryFilter) return false;
      if (searchLower) {
        const haystack = [
          item.razorpayPaymentId,
          item.razorpayOrderId,
          item.orderNumber,
          item.customer.name,
          item.customer.phone,
          item.customer.email,
          item.customer.city,
          item.vpa
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(searchLower)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => new Date(b.capturedAt) - new Date(a.capturedAt));

    // Attach WhatsApp / outreach tracking metadata if available
    const payIds = filtered.map((f) => f.razorpayPaymentId).filter(Boolean);
    const outreachMap = new Map();
    if (payIds.length > 0) {
      const logs = await RecoveryOutreachLog.find({ razorpayPaymentId: { $in: payIds } }).lean();
      for (const l of logs) {
        outreachMap.set(l.razorpayPaymentId, l);
      }
    }

    const enrichedFiltered = filtered.map((item) => {
      const log = outreachMap.get(item.razorpayPaymentId);
      return {
        ...item,
        outreach: log
          ? {
              lastSentAt: log.lastSentAt,
              lastChannel: log.lastChannel,
              sendCount: log.sendCount || 0
            }
          : { lastSentAt: null, lastChannel: null, sendCount: 0 }
      };
    });

    const totalMissingAmountInPaise = enrichedFiltered.reduce((sum, item) => sum + (item.amountInPaise || 0), 0);

    // 5. Load Razorpay Recovery orders already filled by customers via self-service link
    const completedLogs = await RecoveryOutreachLog.find({
      completedAt: { $ne: null },
      recoveredOrderId: { $ne: null }
    })
      .sort({ completedAt: -1 })
      .populate('recoveredOrderId')
      .lean();

    const filledByCustomerOrders = completedLogs
      .map((log) => {
        const ord = log.recoveredOrderId;
        if (!ord || !ord._id) return null;
        return {
          _id: ord._id,
          orderNumber: ord.orderNumber,
          razorpayPaymentId: ord.razorpayPaymentId || log.razorpayPaymentId,
          razorpayOrderId: ord.razorpayOrderId || log.razorpayOrderId,
          category: ord.category || PRODUCT_CATEGORIES.YAAGAM,
          productName: ord.productName,
          quantity: ord.quantity || 1,
          amountInPaise: ord.totalAmountInPaise || 0,
          amountInRupees: (ord.totalAmountInPaise || 0) / 100,
          capturedAt: ord.createdAt,
          completedAt: log.completedAt || ord.addressRecovery?.completedAt || ord.updatedAt,
          customer: ord.customer || {},
          sankalpamDetails: ord.sankalpamDetails || []
        };
      })
      .filter(Boolean)
      .filter((item) => {
        if (categoryFilter && item.category !== categoryFilter) return false;
        if (item.capturedAt) {
          const cap = new Date(item.capturedAt);
          if (cap < fromDate || cap > toDate) return false;
        }
        if (searchLower) {
          const hay = [
            item.razorpayPaymentId,
            item.orderNumber,
            item.customer?.name,
            item.customer?.phone,
            item.customer?.email,
            item.customer?.address,
            item.customer?.city,
            item.customer?.pincode
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(searchLower)) return false;
        }
        return true;
      });

    return {
      missingPayments: enrichedFiltered,
      filledByCustomerOrders,
      summary: {
        totalCapturedInRange: scopedCaptured.length,
        totalAllGatewayCaptured: allCaptured.length,
        alreadyInDatabase,
        missingCount: enrichedFiltered.length,
        waSentCount: enrichedFiltered.filter((i) => Boolean(i.outreach?.lastSentAt)).length,
        filledByCustomerCount: filledByCustomerOrders.length,
        totalMissingAmountInRupees: totalMissingAmountInPaise / 100
      }
    };
  }

  async recoverMissingOrder({
    razorpayPaymentId,
    category,
    productId,
    customer,
    quantity,
    sankalpamDetails = [],
    sendNotification = false,
    adminNotes = '',
    adminUser
  }) {
    if (!razorpayPaymentId || typeof razorpayPaymentId !== 'string') {
      const err = new Error('Razorpay Payment ID is required.');
      err.statusCode = 400;
      throw err;
    }

    // 1. Validate admin-entered customer details
    if (!customer || !customer.name || customer.name.trim().length < 2) {
      const err = new Error('Enter customer full name (minimum 2 characters).');
      err.statusCode = 400;
      throw err;
    }
    const cleanPhone = normalizePhone(customer.phone);
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      const err = new Error('Enter a valid 10-digit Indian mobile number.');
      err.statusCode = 400;
      throw err;
    }
    if (!customer.address || customer.address.trim().length < 5) {
      const err = new Error('Enter full delivery street address (minimum 5 characters).');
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

    // 2. Fetch live authoritative Razorpay payment record (read-only)
    const gatewayPayment = await razorpayService.fetchPayment(razorpayPaymentId.trim());
    if (!gatewayPayment || gatewayPayment.status !== 'captured') {
      const err = new Error(`Razorpay payment ${razorpayPaymentId} is not in captured status.`);
      err.statusCode = 400;
      throw err;
    }

    const notes = gatewayPayment.notes || {};
    const razorpayOrderId = gatewayPayment.order_id || null;
    const noteOrderNumber = notes.orderNumber ? String(notes.orderNumber).trim().toUpperCase() : null;

    // 3. Atomic Conflict Guard: prevent duplicating/touching any existing Order or Payment
    const conflictOr = [{ razorpayPaymentId: gatewayPayment.id }];
    if (razorpayOrderId) conflictOr.push({ razorpayOrderId });
    if (noteOrderNumber) conflictOr.push({ orderNumber: noteOrderNumber });

    const [existingOrder, existingPayment] = await Promise.all([
      Order.findOne({ $or: conflictOr }).select('_id orderNumber razorpayPaymentId').lean(),
      Payment.findOne({ $or: conflictOr }).select('_id orderNumber razorpayPaymentId').lean()
    ]);

    if (existingOrder || existingPayment) {
      const matchedNum = existingOrder?.orderNumber || existingPayment?.orderNumber || gatewayPayment.id;
      const err = new Error(
        `Conflict: This Razorpay transaction already exists in the database (${matchedNum}). No duplicate was created.`
      );
      err.statusCode = 409;
      throw err;
    }

    // 4. Resolve category & product
    const capturedAt = new Date((gatewayPayment.created_at || Math.floor(Date.now() / 1000)) * 1000);
    const resolvedCategory = VALID_PRODUCT_CATEGORIES.includes(String(category || '').toLowerCase())
      ? String(category).toLowerCase()
      : inferCategory(notes, capturedAt);

    let product = null;
    if (productId) {
      product = await Product.findById(productId);
    }
    if (!product) {
      product = resolvedCategory === PRODUCT_CATEGORIES.BOOKS
        ? await Product.findOne({ category: PRODUCT_CATEGORIES.BOOKS }).sort({ sortOrder: 1 })
        : (await Product.findOne({ slug: DEFAULT_PRODUCT.slug }) || await Product.findOne({ isActive: true }));
    }
    if (!product) {
      const err = new Error('Associated product not found in database.');
      err.statusCode = 400;
      throw err;
    }

    const qty = Math.max(1, parseInt(quantity ?? notes.quantity ?? 1, 10) || 1);
    const totalAmountInPaise = gatewayPayment.amount; // strictly authoritative Razorpay captured amount
    const deliveryChargeInPaise = resolvedCategory === PRODUCT_CATEGORIES.BOOKS
      ? Math.min(totalAmountInPaise, (product.deliveryChargeInPaise || 0) * qty)
      : 0;
    const subtotalInPaise = Math.max(0, totalAmountInPaise - deliveryChargeInPaise);
    const unitPriceInPaise = Math.round(subtotalInPaise / qty);

    const resolvedOrderNumber = noteOrderNumber || `SSK-2026-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const resolvedProductName = notes.productName || product.name;

    const cleanSankalpam = resolvedCategory === PRODUCT_CATEGORIES.BOOKS || !Array.isArray(sankalpamDetails)
      ? []
      : sankalpamDetails
          .slice(0, 4)
          .map((p) => ({
            name: typeof p?.name === 'string' ? p.name.trim() : '',
            natchathiram: typeof p?.natchathiram === 'string' ? p.natchathiram.trim() : ''
          }))
          .filter((p) => p.name.length > 0 || p.natchathiram.length > 0);

    const cleanCustomer = {
      name: customer.name.trim(),
      phone: cleanPhone,
      email: (customer.email || '').trim().toLowerCase(),
      address: customer.address.trim(),
      city: customer.city.trim(),
      state: customer.state.trim(),
      pincode: String(customer.pincode).trim()
    };

    const orderItems = [{
      productId: product._id,
      sku: product.sku || '',
      title: resolvedProductName,
      category: resolvedCategory,
      quantity: qty,
      unitPriceInPaise: resolvedCategory === PRODUCT_CATEGORIES.BOOKS
        ? (product.priceInPaise || unitPriceInPaise)
        : unitPriceInPaise,
      deliveryChargeInPaise: resolvedCategory === PRODUCT_CATEGORIES.BOOKS
        ? (product.deliveryChargeInPaise || 0)
        : 0,
      lineTotalInPaise: totalAmountInPaise
    }];

    // 5. Insert new Order & Payment (preserving original Razorpay payment timestamp)
    const order = new Order({
      orderNumber: resolvedOrderNumber,
      customer: cleanCustomer,
      sankalpamDetails: cleanSankalpam,
      productId: product._id,
      productName: resolvedProductName,
      category: resolvedCategory,
      items: orderItems,
      quantity: qty,
      unitPriceInPaise,
      subtotalInPaise,
      deliveryChargeInPaise,
      discountInPaise: 0,
      totalAmountInPaise,
      currency: gatewayPayment.currency || 'INR',
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.PAID,
      razorpayOrderId: razorpayOrderId || `order_rec_${crypto.randomBytes(5).toString('hex')}`,
      razorpayPaymentId: gatewayPayment.id,
      timeline: [
        {
          status: ORDER_STATUS.PAID,
          note: `Recovered from Razorpay (${gatewayPayment.id}) and completed manually by ${adminUser?.name || 'Admin'}.${adminNotes ? ` Note: ${adminNotes.trim()}` : ''}`,
          timestamp: capturedAt,
          updatedBy: adminUser?.name || 'Admin'
        }
      ],
      createdAt: capturedAt,
      updatedAt: new Date()
    });
    await order.save();

    const payment = new Payment({
      internalPaymentId: `PAY-${order.orderNumber}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      orderId: order._id,
      orderNumber: order.orderNumber,
      category: resolvedCategory,
      razorpayOrderId: order.razorpayOrderId,
      razorpayPaymentId: gatewayPayment.id,
      amountInPaise: totalAmountInPaise,
      currency: order.currency,
      status: PAYMENT_STATUS.CAPTURED,
      method: gatewayPayment.method || 'online',
      bank: gatewayPayment.bank || null,
      wallet: gatewayPayment.wallet || null,
      vpa: gatewayPayment.vpa || null,
      email: gatewayPayment.email || cleanCustomer.email || null,
      contact: gatewayPayment.contact || cleanCustomer.phone || null,
      rawGatewayResponse: gatewayPayment,
      verifiedAt: capturedAt,
      isReconciled: true,
      reconciledAt: new Date()
    });
    await payment.save();

    // 6. Safe Customer upsert (does not overwrite existing passwords or names)
    try {
      let customerRecord = await Customer.findOne({ phone: cleanPhone });
      if (!customerRecord && cleanCustomer.email) {
        customerRecord = await Customer.findOne({ email: cleanCustomer.email });
      }
      if (!customerRecord) {
        customerRecord = new Customer({
          name: cleanCustomer.name,
          phone: cleanPhone,
          email: cleanCustomer.email || `${cleanPhone}@srisankara.shop`,
          addresses: [{
            address: cleanCustomer.address,
            city: cleanCustomer.city,
            state: cleanCustomer.state,
            pincode: cleanCustomer.pincode
          }],
          totalOrders: 1,
          totalSpentInPaise: totalAmountInPaise,
          lastOrderAt: capturedAt
        });
      } else {
        customerRecord.totalOrders += 1;
        customerRecord.totalSpentInPaise += totalAmountInPaise;
        if (!customerRecord.lastOrderAt || capturedAt > customerRecord.lastOrderAt) {
          customerRecord.lastOrderAt = capturedAt;
        }
        const alreadySaved = (customerRecord.addresses || []).some(
          (a) => a.address?.trim() === cleanCustomer.address && a.pincode?.trim() === cleanCustomer.pincode
        );
        if (!alreadySaved) {
          customerRecord.addresses = [
            ...(customerRecord.addresses || []),
            {
              address: cleanCustomer.address,
              city: cleanCustomer.city,
              state: cleanCustomer.state,
              pincode: cleanCustomer.pincode
            }
          ];
        }
      }
      await customerRecord.save();
      order.customerId = customerRecord._id;
      await order.save();
    } catch (custErr) {
      console.warn(`[RazorpayRecovery] Customer upsert warning: ${custErr.message}`);
    }

    // 7. Optional notifications (only if Admin explicitly opted in)
    if (sendNotification) {
      try {
        if (cleanCustomer.email) {
          await brevoService.sendOrderConfirmation(order);
        }
      } catch (e) {
        console.warn(`[RazorpayRecovery] Email send warning: ${e.message}`);
      }
      try {
        if (resolvedCategory === PRODUCT_CATEGORIES.BOOKS) {
          await msg91Service.sendBookOrderConfirmation(order);
        }
      } catch (e) {
        console.warn(`[RazorpayRecovery] WhatsApp send warning: ${e.message}`);
      }
    }

    // 8. Audit Log
    try {
      if (adminUser?._id) {
        await AuditLog.create({
          adminUserId: adminUser._id,
          adminEmail: adminUser.email,
          action: 'RECOVER_MISSING_RAZORPAY_ORDER',
          resourceType: 'ORDER',
          resourceId: order._id.toString(),
          changes: {
            orderNumber: order.orderNumber,
            razorpayPaymentId: gatewayPayment.id,
            category: resolvedCategory,
            amountInRupees: totalAmountInPaise / 100,
            sendNotification: Boolean(sendNotification),
            adminNotes: adminNotes || ''
          }
        });
      }
    } catch (auditErr) {
      console.warn(`[RazorpayRecovery] AuditLog warning: ${auditErr.message}`);
    }

    return { order, payment };
  }
}

export default new RazorpayRecoveryService();
