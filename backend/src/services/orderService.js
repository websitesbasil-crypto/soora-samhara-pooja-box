import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import Customer from '../models/Customer.js';
import AuditLog from '../models/AuditLog.js';
import razorpayService from './razorpayService.js';
import brevoService from './brevoService.js';
import msg91Service from './msg91Service.js';
import { ORDER_STATUS, PAYMENT_STATUS, DEFAULT_PRODUCT, PRODUCT_CATEGORIES } from '../config/constants.js';

class OrderService {
  generateOrderNumber() {
    const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `SSK-2026-${randomPart}`;
  }

  normalizePhone(phone) {
    return phone.replace(/[\s-]/g, '').replace(/^\+91/, '');
  }

  validatePhone(phone) {
    const cleaned = this.normalizePhone(phone);
    return /^[6-9]\d{9}$/.test(cleaned);
  }

  validatePincode(pin) {
    return /^\d{6}$/.test(pin.trim());
  }

  isPlaceholderAddress(address) {
    const trimmed = String(address || '').trim();
    return !trimmed || trimmed === 'Verified via checkout' || trimmed === 'Provided at checkout';
  }

  serializeSankalpamForNotes(sankalpamDetails = []) {
    if (!Array.isArray(sankalpamDetails) || sankalpamDetails.length === 0) return '';
    const compact = sankalpamDetails
      .slice(0, 4)
      .map((p) => ({
        n: String(p?.name || '').trim().slice(0, 40),
        s: String(p?.natchathiram || '').trim().slice(0, 40)
      }))
      .filter((p) => p.n || p.s);

    // Fit as many complete entries as possible inside Razorpay's 255-char notes value limit
    while (compact.length > 0) {
      const json = JSON.stringify(compact);
      if (json.length <= 255) return json;
      compact.pop();
    }
    return '';
  }

  parseSankalpamFromNotes(notes = {}) {
    const raw = notes?.sankalpam;
    if (!raw || typeof raw !== 'string') return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .slice(0, 4)
        .map((p) => ({
          name: String(p?.n ?? p?.name ?? '').trim(),
          natchathiram: String(p?.s ?? p?.natchathiram ?? '').trim()
        }))
        .filter((p) => p.name || p.natchathiram);
    } catch {
      return [];
    }
  }

  async upsertCustomerForOrder(order, { incrementStats = true } = {}) {
    try {
      if (!order?.customer?.phone) return null;
      let customerRecord = await Customer.findOne({ phone: order.customer.phone });
      const hasRealAddress = !this.isPlaceholderAddress(order.customer.address);
      const addressEntry = hasRealAddress
        ? {
            address: order.customer.address.trim(),
            city: (order.customer.city || 'Chennai').trim(),
            state: (order.customer.state || 'Tamil Nadu').trim(),
            pincode: (order.customer.pincode || '600001').trim()
          }
        : null;

      if (!customerRecord) {
        customerRecord = new Customer({
          name: order.customer.name,
          phone: order.customer.phone,
          email: order.customer.email || `${order.customer.phone}@srisankara.shop`,
          addresses: addressEntry ? [addressEntry] : [],
          totalOrders: incrementStats ? 1 : 0,
          totalSpentInPaise: incrementStats ? order.totalAmountInPaise : 0,
          lastOrderAt: new Date()
        });
      } else {
        if (incrementStats) {
          customerRecord.totalOrders += 1;
          customerRecord.totalSpentInPaise += order.totalAmountInPaise;
          customerRecord.lastOrderAt = new Date();
        }
        if (order.customer.email && (!customerRecord.email || customerRecord.email.endsWith('@srisankara.shop'))) {
          customerRecord.email = order.customer.email;
        }
        if (addressEntry) {
          const alreadyExists = (customerRecord.addresses || []).some(
            (a) => a.address?.trim() === addressEntry.address && a.pincode?.trim() === addressEntry.pincode
          );
          if (!alreadyExists) {
            customerRecord.addresses = [...(customerRecord.addresses || []), addressEntry];
          }
        }
      }

      await customerRecord.save();
      if (!order.customerId || String(order.customerId) !== String(customerRecord._id)) {
        order.customerId = customerRecord._id;
        await order.save();
      }
      return customerRecord;
    } catch (custErr) {
      console.warn(`[OrderService] Error upserting customer: ${custErr.message}`);
      return null;
    }
  }

  async syncOrderDetailsFromVerification(order, {
    resolvedCustomer,
    hasExplicitAddress,
    hasTokenCustomer,
    resolvedSankalpam,
    resolvedItems,
    resolvedCategory,
    resolvedProductName,
    razorpayPaymentId,
    razorpaySignature,
    customerId
  }) {
    let changed = false;

    if (hasExplicitAddress && resolvedCustomer?.address) {
      const currentAddr = String(order.customer?.address || '').trim();
      if (this.isPlaceholderAddress(currentAddr) || resolvedCustomer.address.length > currentAddr.length || hasTokenCustomer) {
        if (currentAddr !== resolvedCustomer.address) {
          order.customer.address = resolvedCustomer.address;
          changed = true;
        }
      }
    }

    if (hasTokenCustomer && resolvedCustomer) {
      if (resolvedCustomer.name && order.customer?.name !== resolvedCustomer.name) {
        order.customer.name = resolvedCustomer.name;
        changed = true;
      }
      if (resolvedCustomer.phone && order.customer?.phone !== resolvedCustomer.phone) {
        order.customer.phone = resolvedCustomer.phone;
        changed = true;
      }
      if (resolvedCustomer.email && !order.customer?.email) {
        order.customer.email = resolvedCustomer.email;
        changed = true;
      }
      if (resolvedCustomer.city && order.customer?.city !== resolvedCustomer.city) {
        order.customer.city = resolvedCustomer.city;
        changed = true;
      }
      if (resolvedCustomer.state && order.customer?.state !== resolvedCustomer.state) {
        order.customer.state = resolvedCustomer.state;
        changed = true;
      }
      if (resolvedCustomer.pincode && order.customer?.pincode !== resolvedCustomer.pincode) {
        order.customer.pincode = resolvedCustomer.pincode;
        changed = true;
      }
    }

    if (Array.isArray(resolvedSankalpam) && resolvedSankalpam.length > 0) {
      const existing = Array.isArray(order.sankalpamDetails) ? order.sankalpamDetails : [];
      const needsSync =
        existing.length < resolvedSankalpam.length ||
        existing.some((p, i) => !p.natchathiram || !p.name || p.name !== resolvedSankalpam[i]?.name || p.natchathiram !== resolvedSankalpam[i]?.natchathiram);
      if (needsSync) {
        order.sankalpamDetails = resolvedSankalpam;
        changed = true;
      }
    }

    if (Array.isArray(resolvedItems) && resolvedItems.length > 0 && (!order.items || order.items.length === 0)) {
      order.items = resolvedItems;
      changed = true;
    }

    if (resolvedCategory && !order.category) {
      order.category = resolvedCategory;
      changed = true;
    }
    if (resolvedProductName && !order.productName) {
      order.productName = resolvedProductName;
      changed = true;
    }
    if (razorpayPaymentId && !order.razorpayPaymentId) {
      order.razorpayPaymentId = razorpayPaymentId;
      changed = true;
    }
    if (razorpaySignature && !order.razorpaySignature) {
      order.razorpaySignature = razorpaySignature;
      changed = true;
    }
    if (customerId && !order.customerId) {
      order.customerId = customerId;
      changed = true;
    }

    if (changed) {
      order.markModified('customer');
      order.timeline.push({
        status: order.orderStatus || ORDER_STATUS.PAID,
        note: 'Full delivery address and Sankalpam details synced via checkout verification.',
        timestamp: new Date(),
        updatedBy: 'RazorpayGateway'
      });
      await order.save();
    }

    return order;
  }

  async getActiveProduct(slug = DEFAULT_PRODUCT.slug) {
    let product = await Product.findOne({ slug, isActive: true });
    if (!product) {
      product = await Product.findOne({ isActive: true });
    }
    return product;
  }

  async createOrder({ productSlug, quantity, customer, sankalpamDetails = [], customerUser = null }) {
    // 1. Validate quantity
    const qty = parseInt(quantity, 10);
    if (isNaN(qty) || qty < 1 || qty > 20) {
      throw new Error('Quantity must be an integer between 1 and 20.');
    }

    // 2. Validate customer details
    if (!customer || !customer.name || customer.name.trim().length < 2) {
      throw new Error('Enter your full name (minimum 2 characters).');
    }
    if (!customer.phone || !this.validatePhone(customer.phone)) {
      throw new Error('Enter a valid 10-digit Indian mobile number.');
    }
    if (!customer.address || customer.address.trim().length < 8) {
      throw new Error('Enter your full delivery address (minimum 8 characters).');
    }
    if (!customer.city || customer.city.trim().length < 2) {
      throw new Error('Enter your city.');
    }
    if (!customer.state || customer.state.trim().length < 2) {
      throw new Error('Enter your state.');
    }
    if (!customer.pincode || !this.validatePincode(customer.pincode)) {
      throw new Error('Enter a valid 6-digit PIN code.');
    }

    // 2b. Sanitize Sankalpam / Archana details (up to 4 family members)
    let cleanSankalpamDetails = [];
    if (Array.isArray(sankalpamDetails)) {
      cleanSankalpamDetails = sankalpamDetails
        .slice(0, 4)
        .map(person => ({
          name: typeof person?.name === 'string' ? person.name.trim() : '',
          natchathiram: typeof person?.natchathiram === 'string' ? person.natchathiram.trim() : ''
        }))
        .filter(person => person.name.length > 0 || person.natchathiram.length > 0);
    }

    // 3. Retrieve active product price from MongoDB (NEVER trust browser pricing)
    const product = await this.getActiveProduct(productSlug);
    if (!product) {
      throw new Error('Product is currently unavailable.');
    }

    // 3b. For Yaagam / Pooja Box orders, require at least one Sankalpam devotee with Natchathiram
    if (product.category !== PRODUCT_CATEGORIES.BOOKS) {
      if (cleanSankalpamDetails.length === 0) {
        throw new Error('Enter at least one devotee name and Natchathiram (Birth Star) for Sankalpam.');
      }
      const incompletePerson = cleanSankalpamDetails.find(
        (person) => person.name.length < 2 || person.natchathiram.length < 2
      );
      if (incompletePerson) {
        throw new Error('Enter both full name and Natchathiram (Birth Star) for every Sankalpam family member.');
      }
    }

    // 4. Calculate total amount in integer paise
    const unitPriceInPaise = product.priceInPaise;
    const subtotalInPaise = qty * unitPriceInPaise;
    const deliveryChargeInPaise = 0; // Free delivery
    const discountInPaise = 0;
    const totalAmountInPaise = subtotalInPaise + deliveryChargeInPaise - discountInPaise;

    // 5. Generate human-readable order number & clean contact
    const orderNumber = this.generateOrderNumber();
    const cleanPhone = this.normalizePhone(customer.phone);

    // 6. Create Razorpay gateway order (DO NOT store in MongoDB until payment succeeds)
    const razorpayOrder = await razorpayService.createOrder({
      orderNumber,
      amountInPaise: totalAmountInPaise,
      currency: product.currency || 'INR',
      notes: {
        orderNumber,
        productName: product.name,
        quantity: String(qty),
        customerName: customer.name.trim(),
        customerPhone: cleanPhone,
        customerEmail: customer.email ? customer.email.trim().toLowerCase() : '',
        address: customer.address.trim().slice(0, 255),
        city: customer.city.trim(),
        state: customer.state.trim() || 'Tamil Nadu',
        pincode: customer.pincode.trim(),
        sankalpamCount: String(cleanSankalpamDetails.length),
        sankalpam: this.serializeSankalpamForNotes(cleanSankalpamDetails)
      }
    });

    // 7. Sign a secure draft order token so order details are verified upon payment return
    const draftPayload = {
      orderNumber,
      razorpayOrderId: razorpayOrder.id,
      productId: product._id,
      productName: product.name,
      productSlug: product.slug,
      category: product.category || PRODUCT_CATEGORIES.YAAGAM,
      items: [{
        productId: product._id,
        sku: product.sku || '',
        title: product.name,
        category: product.category || PRODUCT_CATEGORIES.YAAGAM,
        quantity: qty,
        unitPriceInPaise,
        deliveryChargeInPaise,
        lineTotalInPaise: subtotalInPaise + deliveryChargeInPaise
      }],
      quantity: qty,
      unitPriceInPaise,
      subtotalInPaise,
      deliveryChargeInPaise,
      totalAmountInPaise,
      currency: product.currency || 'INR',
      customer: {
        name: customer.name.trim(),
        phone: cleanPhone,
        email: customer.email ? customer.email.trim().toLowerCase() : '',
        address: customer.address.trim(),
        city: customer.city.trim(),
        state: customer.state.trim() || 'Tamil Nadu',
        pincode: customer.pincode.trim()
      },
      sankalpamDetails: cleanSankalpamDetails,
      customerId: customerUser?._id || null
    };

    const orderToken = jwt.sign(
      draftPayload,
      process.env.ADMIN_JWT_SECRET || 'super_secret_jwt_key_sri_sankara_tv_2026_dev_mode',
      { expiresIn: '24h' }
    );

    // Return session details to frontend. NOTE: No record is created in MongoDB until payment completes.
    return {
      orderNumber,
      razorpayOrderId: razorpayOrder.id,
      amountInPaise: totalAmountInPaise,
      amountInRupees: totalAmountInPaise / 100,
      currency: product.currency || 'INR',
      keyId: razorpayService.getKeyId(),
      productName: product.name,
      quantity: qty,
      customer: draftPayload.customer,
      sankalpamDetails: cleanSankalpamDetails,
      orderToken
    };
  }

  async createCartOrder({ items, customer, customerUser = null }) {
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error('Your cart is empty. Please add at least one item.');
    }

    // Validate customer details
    if (!customer || !customer.name || customer.name.trim().length < 2) {
      throw new Error('Enter your full name (minimum 2 characters).');
    }
    if (!customer.phone || !this.validatePhone(customer.phone)) {
      throw new Error('Enter a valid 10-digit Indian mobile number.');
    }
    if (!customer.address || customer.address.trim().length < 8) {
      throw new Error('Enter your full delivery address (minimum 8 characters).');
    }
    if (!customer.city || customer.city.trim().length < 2) {
      throw new Error('Enter your city.');
    }
    if (!customer.state || customer.state.trim().length < 2) {
      throw new Error('Enter your state.');
    }
    if (!customer.pincode || !this.validatePincode(customer.pincode)) {
      throw new Error('Enter a valid 6-digit PIN code.');
    }

    // Aggregate quantities per identifier so duplicate lines merge cleanly
    const mergedMap = new Map();
    for (const raw of items) {
      const qty = parseInt(raw?.quantity ?? raw?.qty, 10);
      if (isNaN(qty) || qty < 1 || qty > 99) {
        throw new Error('Each item quantity must be between 1 and 99.');
      }
      const key = String(raw?.productId || raw?.sku || raw?.slug || '').trim();
      if (!key) {
        throw new Error('Invalid cart item identifier.');
      }
      const prev = mergedMap.get(key) || { productId: raw?.productId, sku: raw?.sku, slug: raw?.slug, quantity: 0 };
      prev.quantity += qty;
      mergedMap.set(key, prev);
    }

    const resolvedItems = [];
    let subtotalInPaise = 0;
    let deliveryChargeInPaise = 0;
    let totalQuantity = 0;

    for (const entry of mergedMap.values()) {
      let product = null;
      if (entry.productId) {
        product = await Product.findOne({ _id: entry.productId, isActive: true });
      } else if (entry.sku) {
        product = await Product.findOne({ sku: String(entry.sku).toUpperCase().trim(), isActive: true });
      } else if (entry.slug) {
        product = await Product.findOne({ slug: String(entry.slug).toLowerCase().trim(), isActive: true });
      }

      if (!product) {
        throw new Error(`Product "${entry.sku || entry.slug || entry.productId}" is unavailable.`);
      }

      const itemUnitPrice = product.priceInPaise;
      const itemDelivery = product.deliveryChargeInPaise || 0;
      const itemSubtotal = itemUnitPrice * entry.quantity;
      const itemDeliveryTotal = itemDelivery * entry.quantity;

      subtotalInPaise += itemSubtotal;
      deliveryChargeInPaise += itemDeliveryTotal;
      totalQuantity += entry.quantity;

      resolvedItems.push({
        productId: product._id,
        sku: product.sku || '',
        title: product.name,
        category: product.category || PRODUCT_CATEGORIES.BOOKS,
        quantity: entry.quantity,
        unitPriceInPaise: itemUnitPrice,
        deliveryChargeInPaise: itemDelivery,
        lineTotalInPaise: itemSubtotal + itemDeliveryTotal
      });
    }

    const totalAmountInPaise = subtotalInPaise + deliveryChargeInPaise;
    if (totalAmountInPaise <= 0) {
      throw new Error('Order total must be greater than zero.');
    }

    const orderCategory = resolvedItems[0].category || PRODUCT_CATEGORIES.BOOKS;
    const summaryName = resolvedItems.length === 1
      ? resolvedItems[0].title
      : `${resolvedItems[0].category === PRODUCT_CATEGORIES.BOOKS ? '1000 Namangal Books' : 'Multi-item Order'} (${totalQuantity} items)`;

    const orderNumber = this.generateOrderNumber();
    const cleanPhone = this.normalizePhone(customer.phone);
    const cleanCustomer = {
      name: customer.name.trim(),
      phone: cleanPhone,
      email: customer.email ? customer.email.trim().toLowerCase() : '',
      address: customer.address.trim(),
      city: customer.city.trim(),
      state: customer.state.trim() || 'Tamil Nadu',
      pincode: customer.pincode.trim()
    };

    const razorpayOrder = await razorpayService.createOrder({
      orderNumber,
      amountInPaise: totalAmountInPaise,
      currency: 'INR',
      notes: {
        orderNumber,
        category: orderCategory,
        productName: summaryName,
        quantity: String(totalQuantity),
        customerName: cleanCustomer.name,
        customerPhone: cleanCustomer.phone,
        customerEmail: cleanCustomer.email,
        address: cleanCustomer.address.slice(0, 255),
        city: cleanCustomer.city,
        state: cleanCustomer.state,
        pincode: cleanCustomer.pincode
      }
    });

    const draftPayload = {
      orderNumber,
      razorpayOrderId: razorpayOrder.id,
      productId: resolvedItems[0].productId,
      productName: summaryName,
      category: orderCategory,
      items: resolvedItems,
      quantity: totalQuantity,
      unitPriceInPaise: resolvedItems.length === 1
        ? resolvedItems[0].unitPriceInPaise
        : Math.round(subtotalInPaise / totalQuantity),
      subtotalInPaise,
      deliveryChargeInPaise,
      totalAmountInPaise,
      currency: 'INR',
      customer: cleanCustomer,
      sankalpamDetails: [],
      customerId: customerUser?._id || null
    };

    const orderToken = jwt.sign(
      draftPayload,
      process.env.ADMIN_JWT_SECRET || 'super_secret_jwt_key_sri_sankara_tv_2026_dev_mode',
      { expiresIn: '24h' }
    );

    return {
      orderNumber,
      razorpayOrderId: razorpayOrder.id,
      category: orderCategory,
      items: resolvedItems,
      subtotalInPaise,
      deliveryChargeInPaise,
      amountInPaise: totalAmountInPaise,
      amountInRupees: totalAmountInPaise / 100,
      currency: 'INR',
      keyId: razorpayService.getKeyId(),
      productName: summaryName,
      quantity: totalQuantity,
      customer: cleanCustomer,
      orderToken
    };
  }

  async verifyAndConfirmPayment({ orderNumber, razorpayOrderId, razorpayPaymentId, razorpaySignature, orderToken, customer, quantity, sankalpamDetails }) {
    // 1. Verify HMAC-SHA256 signature
    const isValidSignature = razorpayService.verifyPaymentSignature({
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature
    });

    if (!isValidSignature) {
      throw new Error('Payment signature verification failed. The transaction could not be verified.');
    }

    // 2. Fetch authoritative gateway payment record
    const gatewayPayment = await razorpayService.fetchPayment(razorpayPaymentId);

    // 3. Resolve verified order & customer payload from token or request
    let orderData = null;
    if (orderToken) {
      try {
        orderData = jwt.verify(orderToken, process.env.ADMIN_JWT_SECRET || 'super_secret_jwt_key_sri_sankara_tv_2026_dev_mode');
      } catch (tokErr) {
        console.warn(`[OrderService] Token verification note: ${tokErr.message}`);
      }
    }

    const explicitAddress = (orderData?.customer?.address || customer?.address || '').trim();
    const hasExplicitAddress = Boolean(explicitAddress && !this.isPlaceholderAddress(explicitAddress));
    const hasTokenCustomer = Boolean(orderData?.customer);

    const resolvedOrderNumber = orderData?.orderNumber || orderNumber || `SSK-2026-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const cleanPhone = this.normalizePhone(orderData?.customer?.phone || customer?.phone || gatewayPayment?.contact || '9999999999');
    const resolvedCustomer = {
      name: (orderData?.customer?.name || customer?.name || gatewayPayment?.notes?.customerName || 'Devotee').trim(),
      phone: cleanPhone,
      email: (orderData?.customer?.email || customer?.email || gatewayPayment?.notes?.customerEmail || gatewayPayment?.email || '').trim().toLowerCase(),
      address: hasExplicitAddress ? explicitAddress : 'Provided at checkout',
      city: (orderData?.customer?.city || customer?.city || gatewayPayment?.notes?.city || 'Chennai').trim(),
      state: (orderData?.customer?.state || customer?.state || gatewayPayment?.notes?.state || 'Tamil Nadu').trim(),
      pincode: (orderData?.customer?.pincode || customer?.pincode || gatewayPayment?.notes?.pincode || '600001').trim()
    };
    const resolvedItems = Array.isArray(orderData?.items) ? orderData.items : [];
    const resolvedCategory = orderData?.category || PRODUCT_CATEGORIES.YAAGAM;
    const resolvedSankalpam = (Array.isArray(orderData?.sankalpamDetails) && orderData.sankalpamDetails.length > 0)
      ? orderData.sankalpamDetails
      : (Array.isArray(sankalpamDetails) ? sankalpamDetails : []);

    let resolvedProductId = orderData?.productId || null;
    let resolvedProductName = orderData?.productName || null;
    let resolvedQty = parseInt(orderData?.quantity || quantity || gatewayPayment?.notes?.quantity || 1, 10);
    let unitPriceInPaise = orderData?.unitPriceInPaise;
    let subtotalInPaise = orderData?.subtotalInPaise;
    let deliveryChargeInPaise = orderData?.deliveryChargeInPaise || 0;
    let totalAmountInPaise = orderData?.totalAmountInPaise;

    if (!resolvedProductId || !totalAmountInPaise) {
      const product = await this.getActiveProduct(orderData?.productSlug);
      if (!product) {
        throw new Error('Associated product not found.');
      }
      resolvedProductId = product._id;
      resolvedProductName = resolvedProductName || product.name;
      unitPriceInPaise = product.priceInPaise;
      subtotalInPaise = resolvedQty * unitPriceInPaise;
      deliveryChargeInPaise = (product.deliveryChargeInPaise || 0) * resolvedQty;
      totalAmountInPaise = subtotalInPaise + deliveryChargeInPaise;
    } else if (subtotalInPaise === undefined || subtotalInPaise === null) {
      subtotalInPaise = totalAmountInPaise - deliveryChargeInPaise;
    }

    // Strict gateway payment amount & status verification
    if (gatewayPayment?.status && !['captured', 'authorized'].includes(gatewayPayment.status)) {
      throw new Error(`Payment is not captured (status: ${gatewayPayment.status}).`);
    }
    if (typeof gatewayPayment?.amount === 'number' && gatewayPayment.amount !== totalAmountInPaise) {
      throw new Error('Payment amount does not match the verified order total.');
    }

    // 4. Check if order is already saved and paid (e.g. webhook won the race) and enrich any missing details
    let order = await Order.findOne({
      $or: [
        { razorpayOrderId },
        { razorpayPaymentId },
        ...(resolvedOrderNumber ? [{ orderNumber: resolvedOrderNumber }] : [])
      ]
    });

    if (order && (order.paymentStatus === PAYMENT_STATUS.CAPTURED || order.paymentStatus === PAYMENT_STATUS.PAID)) {
      console.log(`[OrderService] Order ${order.orderNumber} is already confirmed; syncing verification details.`);
      const hadCustomerLinked = Boolean(order.customerId);
      await this.syncOrderDetailsFromVerification(order, {
        resolvedCustomer,
        hasExplicitAddress,
        hasTokenCustomer,
        resolvedSankalpam,
        resolvedItems,
        resolvedCategory,
        resolvedProductName,
        razorpayPaymentId,
        razorpaySignature,
        customerId: orderData?.customerId || null
      });
      await Payment.updateOne(
        { razorpayOrderId, razorpaySignature: null },
        { $set: { razorpaySignature, verifiedAt: new Date() } }
      ).catch(() => {});
      await this.upsertCustomerForOrder(order, { incrementStats: !hadCustomerLinked });
      return order;
    }

    // 5. STORE IN DATABASE ONLY NOW (WHEN PAYMENT IS CONFIRMED AND DONE)
    if (!order) {
      order = new Order({
        orderNumber: resolvedOrderNumber,
        customer: resolvedCustomer,
        sankalpamDetails: resolvedSankalpam,
        customerId: orderData?.customerId || null,
        productId: resolvedProductId,
        productName: resolvedProductName || 'Sri Sankara TV Order',
        category: resolvedCategory,
        items: resolvedItems,
        quantity: resolvedQty,
        unitPriceInPaise,
        subtotalInPaise,
        deliveryChargeInPaise,
        discountInPaise: 0,
        totalAmountInPaise,
        currency: orderData?.currency || 'INR',
        paymentStatus: PAYMENT_STATUS.PAID,
        orderStatus: ORDER_STATUS.PAID,
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
        timeline: [
          {
            status: ORDER_STATUS.CREATED,
            note: `Order initiated for ${resolvedQty} item(s).`,
            timestamp: new Date(),
            updatedBy: 'Customer'
          },
          {
            status: ORDER_STATUS.PAID,
            note: `Payment verified successfully via Razorpay (Payment ID: ${razorpayPaymentId}, Method: ${gatewayPayment.method || 'online'}).`,
            timestamp: new Date(),
            updatedBy: 'RazorpayGateway'
          }
        ]
      });
      try {
        await order.save();
      } catch (saveErr) {
        // Simultaneous webhook save race: re-fetch and enrich instead of failing verification
        if (saveErr?.code === 11000) {
          order = await Order.findOne({
            $or: [
              { razorpayOrderId },
              { razorpayPaymentId },
              ...(resolvedOrderNumber ? [{ orderNumber: resolvedOrderNumber }] : [])
            ]
          });
          if (order) {
            const hadCustomerLinked = Boolean(order.customerId);
            await this.syncOrderDetailsFromVerification(order, {
              resolvedCustomer,
              hasExplicitAddress,
              hasTokenCustomer,
              resolvedSankalpam,
              resolvedItems,
              resolvedCategory,
              resolvedProductName,
              razorpayPaymentId,
              razorpaySignature,
              customerId: orderData?.customerId || null
            });
            await this.upsertCustomerForOrder(order, { incrementStats: !hadCustomerLinked });
            return order;
          }
        }
        throw saveErr;
      }
    } else {
      order.paymentStatus = PAYMENT_STATUS.PAID;
      order.orderStatus = ORDER_STATUS.PAID;
      order.razorpayPaymentId = razorpayPaymentId;
      order.razorpaySignature = razorpaySignature;
      await this.syncOrderDetailsFromVerification(order, {
        resolvedCustomer,
        hasExplicitAddress,
        hasTokenCustomer,
        resolvedSankalpam,
        resolvedItems,
        resolvedCategory,
        resolvedProductName,
        razorpayPaymentId,
        razorpaySignature,
        customerId: orderData?.customerId || null
      });
      order.timeline.push({
        status: ORDER_STATUS.PAID,
        note: `Payment verified successfully via Razorpay (Payment ID: ${razorpayPaymentId}).`,
        timestamp: new Date(),
        updatedBy: 'RazorpayGateway'
      });
      await order.save();
    }

    // 6. Create or update internal Payment record
    let payment = await Payment.findOne({ razorpayOrderId });
    if (!payment) {
      const internalPaymentId = `PAY-${order.orderNumber}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      payment = new Payment({
        internalPaymentId,
        orderId: order._id,
        orderNumber: order.orderNumber,
        category: order.category || resolvedCategory,
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
        amountInPaise: order.totalAmountInPaise,
        currency: order.currency,
        status: PAYMENT_STATUS.CAPTURED,
        method: gatewayPayment.method || 'upi',
        bank: gatewayPayment.bank || null,
        wallet: gatewayPayment.wallet || null,
        vpa: gatewayPayment.vpa || null,
        email: gatewayPayment.email || order.customer.email || null,
        contact: gatewayPayment.contact || order.customer.phone || null,
        rawGatewayResponse: gatewayPayment,
        verifiedAt: new Date()
      });
    } else {
      payment.razorpayPaymentId = payment.razorpayPaymentId || razorpayPaymentId;
      payment.razorpaySignature = payment.razorpaySignature || razorpaySignature;
      payment.rawGatewayResponse = payment.rawGatewayResponse || gatewayPayment;
      payment.verifiedAt = payment.verifiedAt || new Date();
    }
    await payment.save();

    // 7. Upsert Customer profile
    await this.upsertCustomerForOrder(order, { incrementStats: true });

    // 8. Trigger transactional notifications via Brevo
    try {
      await brevoService.sendOrderConfirmation(order);
      await brevoService.sendAdminNewOrderAlert(order);
      order.notificationStatus.customerEmailSent = Boolean(order.customer.email);
      order.notificationStatus.adminAlertSent = true;
      order.notificationStatus.lastEmailSentAt = new Date();
      await order.save();
    } catch (emailErr) {
      console.error(`[OrderService] Error triggering Brevo emails: ${emailErr.message}`);
      order.notificationStatus.failureReason = emailErr.message;
      await order.save();
    }

    // 8b. Trigger MSG91 WhatsApp confirmation for Book orders (non-blocking)
    try {
      if (order.category === PRODUCT_CATEGORIES.BOOKS) {
        await msg91Service.sendBookOrderConfirmation(order);
      }
    } catch (waErr) {
      console.warn(`[OrderService] WhatsApp notification error: ${waErr.message}`);
    }

    return order;
  }

  async handleRazorpayWebhook({ rawBody, signature, event }) {
    // 1. Verify signature
    const isValid = razorpayService.verifyWebhookSignature({
      rawBody,
      signature
    });

    if (!isValid) {
      console.error('[OrderService] Webhook signature verification failed');
      throw new Error('Invalid webhook signature');
    }

    const eventId = event.id;
    const eventType = event.event;
    console.log(`[OrderService] Processing webhook event: ${eventType} (ID: ${eventId})`);

    const paymentEntity = event.payload?.payment?.entity;
    if (!paymentEntity) {
      return { received: true, ignored: true, reason: 'No payment entity in payload' };
    }

    const razorpayOrderId = paymentEntity.order_id;
    const razorpayPaymentId = paymentEntity.id;

    // Check idempotency on payment record
    let payment = await Payment.findOne({ razorpayOrderId });
    if (payment && payment.webhookEventIds.includes(eventId)) {
      console.log(`[OrderService] Webhook event ${eventId} already processed (idempotent).`);
      return { received: true, duplicate: true };
    }

    let order = await Order.findOne({ razorpayOrderId });
    
    if (eventType === 'payment.captured' || eventType === 'order.paid') {
      let isNewlyConfirmed = false;
      if (!order) {
        // Devotee paid and webhook arrived first (or browser closed before verify finished).
        // Construct and save order as PAID from Razorpay verified notes
        const notes = paymentEntity.notes || {};
        const inferredCategory =
          notes.category ||
          (/1000\s*namangal|book/i.test(notes.productName || '') ? PRODUCT_CATEGORIES.BOOKS : PRODUCT_CATEGORIES.YAAGAM);

        const product = inferredCategory === PRODUCT_CATEGORIES.BOOKS
          ? (await Product.findOne({ category: PRODUCT_CATEGORIES.BOOKS, isActive: true }).sort({ sortOrder: 1 }) || await this.getActiveProduct())
          : await this.getActiveProduct();

        const quantity = Math.max(1, parseInt(notes.quantity || 1, 10) || 1);
        const totalAmountInPaise = paymentEntity.amount || (quantity * (product?.priceInPaise || 250000));
        const unitPriceInPaise = Math.round(totalAmountInPaise / quantity);
        const parsedSankalpam = this.parseSankalpamFromNotes(notes);
        const noteAddress = String(notes.address || '').trim();

        order = new Order({
          orderNumber: notes.orderNumber || `SSK-2026-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          customer: {
            name: (notes.customerName || 'Devotee').trim(),
            phone: this.normalizePhone(notes.customerPhone || paymentEntity.contact || '9999999999'),
            email: (notes.customerEmail || paymentEntity.email || '').trim().toLowerCase(),
            address: noteAddress || 'Verified via checkout',
            city: (notes.city || 'Chennai').trim(),
            state: (notes.state || 'Tamil Nadu').trim(),
            pincode: (notes.pincode || '600001').trim()
          },
          sankalpamDetails: parsedSankalpam,
          productId: product._id,
          productName: notes.productName || product.name,
          category: inferredCategory,
          quantity,
          unitPriceInPaise,
          subtotalInPaise: totalAmountInPaise,
          deliveryChargeInPaise: 0,
          discountInPaise: 0,
          totalAmountInPaise,
          currency: paymentEntity.currency || 'INR',
          paymentStatus: PAYMENT_STATUS.PAID,
          orderStatus: ORDER_STATUS.PAID,
          razorpayOrderId,
          razorpayPaymentId,
          timeline: [
            {
              status: ORDER_STATUS.PAID,
              note: `Payment confirmed via webhook event ${eventType} (${eventId})`,
              timestamp: new Date(),
              updatedBy: 'RazorpayWebhook'
            }
          ]
        });
        try {
          await order.save();
          isNewlyConfirmed = true;
        } catch (saveErr) {
          if (saveErr?.code === 11000) {
            order = await Order.findOne({ razorpayOrderId });
          } else {
            throw saveErr;
          }
        }
      }

      if (!payment) {
        payment = new Payment({
          internalPaymentId: `PAY-${order.orderNumber}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          orderId: order._id,
          orderNumber: order.orderNumber,
          category: order.category || PRODUCT_CATEGORIES.YAAGAM,
          razorpayOrderId
        });
      }

      payment.razorpayPaymentId = razorpayPaymentId;
      payment.category = order.category || payment.category || PRODUCT_CATEGORIES.YAAGAM;
      payment.amountInPaise = paymentEntity.amount || order.totalAmountInPaise;
      payment.status = PAYMENT_STATUS.CAPTURED;
      payment.method = paymentEntity.method;
      payment.bank = paymentEntity.bank;
      payment.vpa = paymentEntity.vpa;
      if (eventId) payment.webhookEventIds.push(eventId);
      payment.verifiedAt = new Date();
      await payment.save();

      if (order.paymentStatus !== PAYMENT_STATUS.PAID) {
        order.paymentStatus = PAYMENT_STATUS.PAID;
        order.orderStatus = ORDER_STATUS.PAID;
        order.razorpayPaymentId = razorpayPaymentId;
        order.timeline.push({
          status: ORDER_STATUS.PAID,
          note: `Payment confirmed via webhook event ${eventType} (${eventId})`,
          timestamp: new Date(),
          updatedBy: 'RazorpayWebhook'
        });
        await order.save();
        isNewlyConfirmed = true;
      }

      if (isNewlyConfirmed) {
        await this.upsertCustomerForOrder(order, { incrementStats: true });
        try {
          await brevoService.sendOrderConfirmation(order);
          await brevoService.sendAdminNewOrderAlert(order);
        } catch (emailErr) {
          console.warn('[OrderService] Webhook email notification error:', emailErr.message);
        }
        try {
          if (order.category === PRODUCT_CATEGORIES.BOOKS) {
            await msg91Service.sendBookOrderConfirmation(order);
          }
        } catch (waErr) {
          console.warn('[OrderService] Webhook WhatsApp notification error:', waErr.message);
        }
      }
    } else if (eventType === 'payment.failed') {
      // Do not store abandoned or failed orders in the database
      if (order) {
        order.paymentStatus = PAYMENT_STATUS.FAILED;
        order.timeline.push({
          status: PAYMENT_STATUS.FAILED,
          note: `Payment failed: ${paymentEntity.error_description || 'Unknown error'}`,
          timestamp: new Date(),
          updatedBy: 'RazorpayWebhook'
        });
        await order.save();
      }
    }

    return { received: true, eventType };
  }

  async createManualOrder({
    category,
    productId,
    items,
    customerName,
    customerPhone,
    customerEmail,
    password,
    address,
    city,
    state = 'Tamil Nadu',
    pincode,
    quantity = 1,
    amountInRupees = 2500,
    paymentReference = '',
    paymentMethod = 'manual_admin',
    sankalpamDetails = [],
    adminUser
  }) {
    // 1. Validation
    if (!customerName || customerName.trim().length < 2) {
      throw new Error('Enter devotee full name (minimum 2 characters).');
    }
    if (!customerPhone || !this.validatePhone(customerPhone)) {
      throw new Error('Enter a valid 10-digit Indian mobile number.');
    }
    if (!address || address.trim().length < 5) {
      throw new Error('Enter delivery street address (minimum 5 characters).');
    }
    if (!city || city.trim().length < 2) {
      throw new Error('Enter city.');
    }
    if (!pincode || !this.validatePincode(pincode)) {
      throw new Error('Enter a valid 6-digit PIN code.');
    }

    const cleanPhone = this.normalizePhone(customerPhone);
    const cleanEmail = customerEmail ? customerEmail.trim().toLowerCase() : `${cleanPhone}@srisankara.shop`;
    const requestedCategory = ['yaagam', 'books', 'pooja_box'].includes(String(category || '').toLowerCase())
      ? String(category).toLowerCase()
      : PRODUCT_CATEGORIES.YAAGAM;

    // 2. Resolve selected Product (specific productId > category active product > default Yaagam product)
    let product = null;
    if (productId) {
      product = await Product.findById(productId);
      if (!product) {
        throw new Error('Selected product not found in database.');
      }
    } else if (Array.isArray(items) && items.length > 0 && items[0]?.productId) {
      product = await Product.findById(items[0].productId);
    }
    if (!product) {
      product = await Product.findOne({ category: requestedCategory, isActive: true }).sort({ sortOrder: 1 })
        || await this.getActiveProduct();
    }
    if (!product) {
      throw new Error('Active product not found in database.');
    }

    const resolvedCategory = product.category || requestedCategory;
    const qty = Math.max(1, parseInt(quantity, 10) || 1);
    const parsedAmount = parseFloat(amountInRupees);
    const fallbackTotal = ((product.priceInPaise || 0) + (product.deliveryChargeInPaise || 0)) * qty;
    const totalAmountInPaise = Number.isFinite(parsedAmount) && parsedAmount >= 0
      ? Math.round(parsedAmount * 100)
      : fallbackTotal;
    const unitPriceInPaise = Math.round(totalAmountInPaise / qty);
    const deliveryChargeInPaise = resolvedCategory === PRODUCT_CATEGORIES.BOOKS
      ? (product.deliveryChargeInPaise || 0) * qty
      : 0;
    const subtotalInPaise = Math.max(0, totalAmountInPaise - deliveryChargeInPaise);

    const orderItems = [{
      productId: product._id,
      sku: product.sku || '',
      title: product.name,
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

    // 3. Upsert Customer with Password
    let customer = await Customer.findOne({
      $or: [
        { phone: cleanPhone },
        ...(customerEmail ? [{ email: cleanEmail }] : [])
      ]
    });

    if (customer) {
      if (password && password.trim().length >= 6) {
        customer.passwordHash = await bcrypt.hash(password.trim(), 10);
      }
      if (customerEmail && (!customer.email || customer.email.includes('@srisankara.shop'))) {
        customer.email = cleanEmail;
      }
      customer.name = customerName.trim();
      customer.totalOrders += 1;
      customer.totalSpentInPaise += totalAmountInPaise;
      customer.lastOrderAt = new Date();
      await customer.save();
    } else {
      const passwordHash = password && password.trim().length >= 6
        ? await bcrypt.hash(password.trim(), 10)
        : await bcrypt.hash('Sankara2026', 10);

      customer = new Customer({
        name: customerName.trim(),
        phone: cleanPhone,
        email: cleanEmail,
        passwordHash,
        addresses: [{
          address: address.trim(),
          city: city.trim(),
          state: (state || 'Tamil Nadu').trim(),
          pincode: pincode.trim()
        }],
        totalOrders: 1,
        totalSpentInPaise: totalAmountInPaise,
        lastOrderAt: new Date()
      });
      await customer.save();
    }

    // 4. Sanitize Sankalpam Details
    let cleanSankalpamDetails = [];
    if (Array.isArray(sankalpamDetails)) {
      cleanSankalpamDetails = sankalpamDetails
        .slice(0, 4)
        .map(person => ({
          name: typeof person?.name === 'string' ? person.name.trim() : '',
          natchathiram: typeof person?.natchathiram === 'string' ? person.natchathiram.trim() : ''
        }))
        .filter(person => person.name.length > 0 || person.natchathiram.length > 0);
    }

    // 5. Generate Order and Payment IDs
    const orderNumber = this.generateOrderNumber();
    const manualPaymentId = paymentReference?.trim() || `pay_manual_${crypto.randomBytes(5).toString('hex')}`;
    const manualOrderId = `order_manual_${crypto.randomBytes(5).toString('hex')}`;

    // 6. Create Order document
    const order = new Order({
      orderNumber,
      customer: {
        name: customerName.trim(),
        phone: cleanPhone,
        email: customer.email,
        address: address.trim(),
        city: city.trim(),
        state: (state || 'Tamil Nadu').trim(),
        pincode: pincode.trim()
      },
      sankalpamDetails: resolvedCategory === PRODUCT_CATEGORIES.YAAGAM ? cleanSankalpamDetails : [],
      customerId: customer._id,
      productId: product._id,
      productName: product.name,
      category: resolvedCategory,
      items: orderItems,
      quantity: qty,
      unitPriceInPaise,
      subtotalInPaise,
      deliveryChargeInPaise,
      discountInPaise: 0,
      totalAmountInPaise,
      currency: 'INR',
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.PAID,
      razorpayOrderId: manualOrderId,
      razorpayPaymentId: manualPaymentId,
      timeline: [
        {
          status: ORDER_STATUS.CREATED,
          note: `Manual booking created by Admin (${adminUser?.name || 'Super Admin'}).`,
          timestamp: new Date(),
          updatedBy: adminUser?.name || 'Super Admin'
        },
        {
          status: ORDER_STATUS.PAID,
          note: `Payment confirmed directly via Admin (Amount: ₹${totalAmountInPaise / 100}, Ref: ${paymentReference || 'Manual/Offline'}).`,
          timestamp: new Date(),
          updatedBy: adminUser?.name || 'Super Admin'
        }
      ]
    });
    await order.save();

    // 7. Create Payment document
    const internalPaymentId = `PAY-${order.orderNumber}-MANUAL`;
    const payment = new Payment({
      internalPaymentId,
      orderId: order._id,
      orderNumber: order.orderNumber,
      category: resolvedCategory,
      razorpayOrderId: manualOrderId,
      razorpayPaymentId: manualPaymentId,
      amountInPaise: totalAmountInPaise,
      currency: 'INR',
      status: PAYMENT_STATUS.CAPTURED,
      method: paymentMethod || 'manual_admin',
      email: customer.email,
      contact: cleanPhone,
      verifiedAt: new Date(),
      isReconciled: true,
      reconciledAt: new Date(),
      rawGatewayResponse: {
        manualBooking: true,
        createdBy: adminUser?.name || 'Super Admin',
        reference: paymentReference || null
      }
    });
    await payment.save();

    // 8. Brevo Transactional Email Alert
    try {
      if (customer.email && !customer.email.includes('@srisankara.shop')) {
        await brevoService.sendOrderConfirmation(order);
      }
    } catch (emailErr) {
      console.warn('[OrderService] Email error on manual order creation:', emailErr.message);
    }

    // 8b. MSG91 WhatsApp confirmation for manual Book orders
    try {
      if (order.category === PRODUCT_CATEGORIES.BOOKS) {
        await msg91Service.sendBookOrderConfirmation(order);
      }
    } catch (waErr) {
      console.warn('[OrderService] WhatsApp error on manual order creation:', waErr.message);
    }

    // 9. Audit Log
    try {
      if (adminUser) {
        await AuditLog.create({
          adminUserId: adminUser._id,
          adminEmail: adminUser.email,
          action: 'CREATE_MANUAL_ORDER',
          resourceType: 'ORDER',
          resourceId: order._id.toString(),
          changes: {
            orderNumber: order.orderNumber,
            category: resolvedCategory,
            productName: product.name,
            quantity: qty,
            customerName: customer.name,
            customerPhone: customer.phone,
            amountInRupees: totalAmountInPaise / 100,
            paymentReference
          }
        });
      }
    } catch (auditErr) {
      console.warn('[OrderService] Audit log error:', auditErr.message);
    }

    return order;
  }
}

export default new OrderService();
