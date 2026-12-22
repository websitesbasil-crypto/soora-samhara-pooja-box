import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import AuditLog from '../models/AuditLog.js';
import Customer from '../models/Customer.js';
import orderService from '../services/orderService.js';
import addressRecoveryService from '../services/addressRecoveryService.js';
import { ORDER_STATUS, PAYMENT_STATUS } from '../config/constants.js';
import { buildOrderCategoryQuery, normalizeCategoryFilter } from '../utils/categoryFilter.js';

export const createCartOrder = async (req, res) => {
  try {
    const { items, customer } = req.body;
    const result = await orderService.createCartOrder({
      items,
      customer,
      customerUser: req.customer
    });
    res.status(201).json({
      success: true,
      message: 'Order created successfully. Please complete payment.',
      data: result
    });
  } catch (err) {
    res.status(400).json({
      success: false,
      message: err.message
    });
  }
};

export const createOrder = async (req, res) => {
  try {
    const { productSlug, quantity, customer, sankalpamDetails } = req.body;
    const result = await orderService.createOrder({
      productSlug,
      quantity,
      customer,
      sankalpamDetails,
      customerUser: req.customer
    });
    res.status(201).json({
      success: true,
      message: 'Order created successfully. Please complete payment.',
      data: result
    });
  } catch (err) {
    res.status(400).json({
      success: false,
      message: err.message
    });
  }
};

export const getOrderStatus = async (req, res) => {
  try {
    const { orderNumber } = req.params;
    const order = await Order.findOne({ orderNumber: orderNumber.toUpperCase() });
    
    if (!order) {
      return res.status(404).json({
        success: false,
        message: `Order ${orderNumber} not found.`
      });
    }

    // Return safe customer-facing view
    res.status(200).json({
      success: true,
      data: {
        orderNumber: order.orderNumber,
        category: order.category || 'yaagam',
        productName: order.productName,
        items: order.items || [],
        customerName: order.customer.name,
        maskedPhone: order.customer.phone.replace(/(\d{2})\d{6}(\d{2})/, '$1******$2'),
        deliveryCity: order.customer.city,
        deliveryState: order.customer.state,
        quantity: order.quantity,
        totalAmountInRupees: order.totalAmountInPaise / 100,
        currency: order.currency,
        orderStatus: order.orderStatus,
        paymentStatus: order.paymentStatus,
        createdAt: order.createdAt,
        sankalpamDetails: order.sankalpamDetails || [],
        tracking: order.tracking,
        timeline: order.timeline.map(t => ({
          status: t.status,
          note: t.note,
          timestamp: t.timestamp
        }))
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const getAdminOrders = async (req, res) => {
  try {
    const { page = 1, limit = 20, search, orderStatus, paymentStatus, startDate, endDate, category } = req.query;

    const query = { ...buildOrderCategoryQuery(category) };

    if (search) {
      const searchRegex = new RegExp(search.trim(), 'i');
      query.$or = [
        { orderNumber: searchRegex },
        { 'customer.name': searchRegex },
        { 'customer.phone': searchRegex },
        { razorpayPaymentId: searchRegex },
        { razorpayOrderId: searchRegex }
      ];
    }

    if (orderStatus) {
      query.orderStatus = orderStatus;
    }

    if (paymentStatus) {
      query.paymentStatus = paymentStatus;
    } else {
      query.paymentStatus = { $in: [PAYMENT_STATUS.PAID, PAYMENT_STATUS.CAPTURED, 'REFUNDED'] };
    }

    if (startDate || endDate) {
      const dateQuery = {};
      if (startDate) {
        const s = new Date(/^\d{4}-\d{2}-\d{2}$/.test(startDate) ? `${startDate}T00:00:00.000+05:30` : startDate);
        if (!Number.isNaN(s.getTime())) dateQuery.$gte = s;
      }
      if (endDate) {
        const e = new Date(/^\d{4}-\d{2}-\d{2}$/.test(endDate) ? `${endDate}T23:59:59.999+05:30` : endDate);
        if (!Number.isNaN(e.getTime())) dateQuery.$lte = e;
      }
      if (Object.keys(dateQuery).length > 0) {
        query.$and = query.$and || [];
        query.$and.push({ createdAt: dateQuery });
      }
    }

    const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    const total = await Order.countDocuments(query);

    const statsAgg = await Order.aggregate([
      { $match: query },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          totalBoxes: { $sum: '$quantity' },
          totalRevenuePaise: {
            $sum: {
              $cond: [{ $eq: ['$paymentStatus', 'PAID'] }, '$totalAmountInPaise', 0]
            }
          },
          paidCount: {
            $sum: {
              $cond: [{ $eq: ['$paymentStatus', 'PAID'] }, 1, 0]
            }
          },
          pendingCount: {
            $sum: {
              $cond: [{ $eq: ['$paymentStatus', 'PENDING'] }, 1, 0]
            }
          }
        }
      }
    ]);

    const stats = statsAgg[0] || {
      totalOrders: total,
      totalBoxes: 0,
      totalRevenuePaise: 0,
      paidCount: 0,
      pendingCount: 0
    };

    const orders = await Order.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit, 10));

    res.status(200).json({
      success: true,
      data: {
        orders,
        stats: {
          totalOrders: stats.totalOrders || total,
          totalBoxes: stats.totalBoxes || 0,
          totalRevenueInRupees: (stats.totalRevenuePaise || 0) / 100,
          paidCount: stats.paidCount || 0,
          pendingCount: stats.pendingCount || 0
        },
        pagination: {
          total,
          page: parseInt(page, 10),
          pages: Math.ceil(total / parseInt(limit, 10)),
          limit: parseInt(limit, 10)
        }
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const getAdminOrderById = async (req, res) => {
  try {
    const { id } = req.params;
    const order = await Order.findById(id);

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    const payment = await Payment.findOne({ orderId: order._id });

    res.status(200).json({
      success: true,
      data: {
        order,
        payment
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const updateOrderStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, note = '', trackingNumber, carrier, dispatchedAt } = req.body;

    if (!Object.values(ORDER_STATUS).includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid order status transition' });
    }

    const order = await Order.findById(id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    const previousStatus = order.orderStatus;
    order.orderStatus = status;

    if (trackingNumber !== undefined) {
      order.tracking.trackingNumber = trackingNumber;
    }
    if (carrier !== undefined) {
      order.tracking.carrier = carrier;
    }
    if (dispatchedAt) {
      const rawDate = String(dispatchedAt).trim();
      const parsedDispatch = new Date(
        /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? `${rawDate}T00:00:00.000+05:30` : rawDate
      );
      if (Number.isNaN(parsedDispatch.getTime())) {
        return res.status(400).json({ success: false, message: 'Invalid Date of Dispatch' });
      }
      order.tracking.dispatchedAt = parsedDispatch;
    } else if (status === ORDER_STATUS.DISPATCHED && !order.tracking.dispatchedAt) {
      order.tracking.dispatchedAt = new Date();
    }
    if (status === ORDER_STATUS.DELIVERED && !order.tracking.deliveredAt) {
      order.tracking.deliveredAt = new Date();
    }

    order.timeline.push({
      status,
      note: note || `Status changed from ${previousStatus} to ${status}`,
      timestamp: new Date(),
      updatedBy: req.adminUser.name
    });

    await order.save();

    // Audit log
    await AuditLog.create({
      adminUserId: req.adminUser._id,
      adminEmail: req.adminUser.email,
      action: 'UPDATE_ORDER_STATUS',
      resourceType: 'ORDER',
      resourceId: order._id.toString(),
      changes: { previousStatus, newStatus: status, note, tracking: order.tracking },
      ipAddress: req.ip,
      userAgent: req.headers['user-agent']
    });

    res.status(200).json({
      success: true,
      message: `Order status updated to ${status}`,
      data: order
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const exportOrdersCSV = async (req, res) => {
  try {
    const categoryFilter = normalizeCategoryFilter(req.query.category);
    const { startDate, endDate } = req.query;
    const categoryQuery = buildOrderCategoryQuery(categoryFilter);
    if (startDate || endDate) {
      const dateQuery = {};
      if (startDate) {
        const s = new Date(/^\d{4}-\d{2}-\d{2}$/.test(startDate) ? `${startDate}T00:00:00.000+05:30` : startDate);
        if (!Number.isNaN(s.getTime())) dateQuery.$gte = s;
      }
      if (endDate) {
        const e = new Date(/^\d{4}-\d{2}-\d{2}$/.test(endDate) ? `${endDate}T23:59:59.999+05:30` : endDate);
        if (!Number.isNaN(e.getTime())) dateQuery.$lte = e;
      }
      if (Object.keys(dateQuery).length > 0) {
        categoryQuery.$and = categoryQuery.$and || [];
        categoryQuery.$and.push({ createdAt: dateQuery });
      }
    }
    const orders = await Order.find({
      ...categoryQuery,
      paymentStatus: { $in: [PAYMENT_STATUS.PAID, PAYMENT_STATUS.CAPTURED, PAYMENT_STATUS.REFUNDED] }
    }).sort({ createdAt: -1 });

    const headers = [
      'Order Number',
      'Category',
      'Product / Items',
      'Created At',
      'Customer Name',
      'Mobile Phone',
      'Email',
      'Address',
      'City',
      'State',
      'Pincode',
      'Quantity',
      'Unit Price (INR)',
      'Delivery (INR)',
      'Total Amount (INR)',
      'Payment Status',
      'Order Status',
      'Razorpay Order ID',
      'Razorpay Payment ID',
      'Date of Dispatch',
      'Courier / Carrier',
      'Tracking Number',
      'Sankalpam Members (Name & Natchathiram)'
    ];

    const escapeCSV = (val) => {
      if (val === null || val === undefined) return '""';
      let str = String(val);
      if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
      }
      return `"${str.replace(/"/g, '""')}"`;
    };

    const rows = orders.map(o => [
      escapeCSV(o.orderNumber),
      escapeCSV(o.category || 'yaagam'),
      escapeCSV(
        Array.isArray(o.items) && o.items.length > 0
          ? o.items.map(it => `${it.title} x${it.quantity}`).join('; ')
          : o.productName
      ),
      escapeCSV(new Date(o.createdAt).toISOString()),
      escapeCSV(o.customer?.name),
      escapeCSV(o.customer?.phone),
      escapeCSV(o.customer?.email || ''),
      escapeCSV(o.customer?.address),
      escapeCSV(o.customer?.city),
      escapeCSV(o.customer?.state),
      escapeCSV(o.customer?.pincode),
      escapeCSV(o.quantity),
      escapeCSV(o.unitPriceInPaise / 100),
      escapeCSV((o.deliveryChargeInPaise || 0) / 100),
      escapeCSV(o.totalAmountInPaise / 100),
      escapeCSV(o.paymentStatus),
      escapeCSV(o.orderStatus),
      escapeCSV(o.razorpayOrderId || ''),
      escapeCSV(o.razorpayPaymentId || ''),
      escapeCSV(o.tracking?.dispatchedAt ? new Date(o.tracking.dispatchedAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) : ''),
      escapeCSV(o.tracking?.carrier || ''),
      escapeCSV(o.tracking?.trackingNumber || ''),
      escapeCSV((o.sankalpamDetails || []).map(p => `${p.name || 'Devotee'} [${p.natchathiram || 'Not Specified'}]`).join('; '))
    ].join(','));

    const csvContent = [headers.join(','), ...rows].join('\n');
    const suffix = categoryFilter || 'all';

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="sri_sankara_orders_${suffix}_${Date.now()}.csv"`);
    res.status(200).send(csvContent);
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

export const deleteAdminOrder = async (req, res) => {
  try {
    const { id } = req.params;
    const order = await Order.findById(id);

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    // Remove linked payments
    await Payment.deleteMany({ orderId: order._id });

    // Remove order
    await Order.findByIdAndDelete(id);

    // Audit log
    await AuditLog.create({
      adminUserId: req.adminUser._id,
      adminEmail: req.adminUser.email,
      action: 'DELETE_ORDER',
      resourceType: 'ORDER',
      resourceId: order._id.toString(),
      changes: {
        orderNumber: order.orderNumber,
        customer: order.customer,
        quantity: order.quantity,
        totalAmountInRupees: order.totalAmountInPaise / 100
      },
      ipAddress: req.ip,
      userAgent: req.headers['user-agent']
    });

    res.status(200).json({
      success: true,
      message: `Order ${order.orderNumber} deleted successfully.`,
      data: { orderId: id, orderNumber: order.orderNumber }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const getCustomerOrders = async (req, res) => {
  try {
    const phone = req.query.phone ? req.query.phone.trim().replace(/[\s-]/g, '').replace(/^\+91/, '') : '';
    const email = req.query.email ? req.query.email.trim().toLowerCase() : '';

    if (!phone && !email) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid phone number or email to view booked orders.'
      });
    }

    const query = { $or: [] };
    if (phone) {
      query.$or.push({ 'customer.phone': phone });
      query.$or.push({ 'customer.phone': `+91${phone}` });
    }
    if (email) {
      query.$or.push({ 'customer.email': email });
    }

    const orders = await Order.find(query).sort({ createdAt: -1 });

    // Customer profile info
    let customer = await Customer.findOne({
      $or: [
        ...(phone ? [{ phone }, { phone: `+91${phone}` }] : []),
        ...(email ? [{ email }] : [])
      ]
    });

    const latestOrder = orders[0];

    const profileData = {
      name: customer?.name || latestOrder?.customer?.name || 'Devotee',
      phone: phone || customer?.phone || latestOrder?.customer?.phone || '',
      email: email || customer?.email || latestOrder?.customer?.email || '',
      address: latestOrder?.customer?.address || '',
      city: latestOrder?.customer?.city || '',
      state: latestOrder?.customer?.state || 'Tamil Nadu',
      pincode: latestOrder?.customer?.pincode || '',
      totalOrders: orders.length,
      totalBoxes: orders.reduce((acc, o) => acc + (o.quantity || 0), 0),
      totalSpentInRupees: orders
        .filter(o => o.paymentStatus === 'PAID' || o.paymentStatus === 'CAPTURED')
        .reduce((acc, o) => acc + ((o.totalAmountInPaise || 0) / 100), 0)
    };

    res.status(200).json({
      success: true,
      data: {
        customer: profileData,
        orders: orders.map(o => ({
          _id: o._id,
          orderNumber: o.orderNumber,
          productName: o.productName,
          quantity: o.quantity,
          unitPriceInRupees: o.unitPriceInPaise / 100,
          totalAmountInRupees: o.totalAmountInPaise / 100,
          paymentStatus: o.paymentStatus,
          orderStatus: o.orderStatus,
          customer: o.customer,
          sankalpamDetails: o.sankalpamDetails || [],
          tracking: o.tracking,
          timeline: o.timeline,
          createdAt: o.createdAt
        }))
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const createManualOrder = async (req, res) => {
  try {
    const {
      category,
      productId,
      items,
      customerName,
      customerPhone,
      customerEmail,
      password,
      address,
      city,
      state,
      pincode,
      quantity,
      amountInRupees,
      paymentReference,
      paymentMethod,
      sankalpamDetails
    } = req.body;

    const order = await orderService.createManualOrder({
      category,
      productId,
      items,
      customerName,
      customerPhone,
      customerEmail,
      password,
      address,
      city,
      state,
      pincode,
      quantity,
      amountInRupees,
      paymentReference,
      paymentMethod,
      sankalpamDetails,
      adminUser: req.adminUser
    });

    res.status(201).json({
      success: true,
      message: `Manual booking ${order.orderNumber} created successfully for ${order.customer.name}!`,
      data: order
    });
  } catch (err) {
    console.error('[OrderController] Error creating manual order:', err);
    res.status(400).json({ success: false, message: err.message });
  }
};

export const getMissingAddressOrders = async (req, res) => {
  try {
    const { from, to, category, status, search } = req.query;
    const data = await addressRecoveryService.listMissingAddressOrders({
      from,
      to,
      category,
      status,
      search
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

export const backfillRepeatAddressOrders = async (req, res) => {
  try {
    const { from, to, category } = req.body || {};
    const result = await addressRecoveryService.backfillRepeatCustomers({
      from,
      to,
      category,
      adminUser: req.adminUser
    });
    res.status(200).json({
      success: true,
      message: result.updatedCount > 0
        ? `Auto-filled addresses for ${result.updatedCount} repeat customer order(s).`
        : 'No pending orders matched an earlier saved customer address.',
      data: result
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

export const sendMissingAddressOutreach = async (req, res) => {
  try {
    const { orderIds, channel = 'msg91' } = req.body || {};
    const result = await addressRecoveryService.sendMissingAddressOutreach({
      orderIds,
      channel,
      adminUser: req.adminUser
    });
    if (result.templateMissing) {
      return res.status(400).json({
        success: false,
        templateMissing: true,
        message: result.error,
        data: result
      });
    }
    if (result.success === false) {
      return res.status(400).json({
        success: false,
        message: result.error || 'Failed to send outreach.',
        data: result
      });
    }
    res.status(200).json({
      success: true,
      message: `Sent recovery outreach to ${result.sentCount || 0} order(s).`,
      data: result
    });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
};

export const updateAdminCustomerDetails = async (req, res) => {
  try {
    const { id } = req.params;
    const { customer, sankalpamDetails } = req.body || {};
    const order = await addressRecoveryService.updateAdminCustomerDetails({
      orderId: id,
      customer,
      sankalpamDetails,
      adminUser: req.adminUser
    });
    res.status(200).json({
      success: true,
      message: `Updated delivery details for ${order.orderNumber}.`,
      data: order
    });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
};

export const verifyCustomerRecoveryLink = async (req, res) => {
  try {
    const token = req.query.t || req.query.token;
    const data = await addressRecoveryService.verifyCustomerRecoveryLink(token);
    res.status(200).json({ success: true, data });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
};

export const submitCustomerRecoveryDetails = async (req, res) => {
  try {
    const {
      token,
      t,
      doorFlat,
      streetArea,
      landmark,
      address,
      city,
      state,
      pincode,
      sankalpamDetails
    } = req.body || {};
    const result = await addressRecoveryService.submitCustomerRecoveryDetails({
      token: token || t,
      doorFlat,
      streetArea,
      landmark,
      address,
      city,
      state,
      pincode,
      sankalpamDetails
    });
    res.status(200).json({
      success: true,
      message: result.alreadyCompleted
        ? `Address details were already saved for ${result.orderNumber}.`
        : `Thank you! Your delivery details for ${result.orderNumber} have been saved.`,
      data: result
    });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
};

export const createManualTestOrder = async (req, res) => {
  try {
    const order = await addressRecoveryService.createManualTestOrder({
      ...(req.body || {}),
      adminUser: req.adminUser
    });
    res.status(201).json({
      success: true,
      message: `Manual test entry ${order.orderNumber} created cleanly in /missingaddress.`,
      data: order
    });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
};

export const deleteManualTestOrder = async (req, res) => {
  try {
    const result = await addressRecoveryService.deleteManualTestOrder(req.params.id);
    res.status(200).json({
      success: true,
      message: `Deleted manual test entry ${result.deletedOrderNumber}.`,
      data: result
    });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
};

export const promoteManualTestOrder = async (req, res) => {
  try {
    const order = await addressRecoveryService.promoteManualTestOrderToMain(req.params.id, req.adminUser);
    res.status(200).json({
      success: true,
      message: `Promoted ${order.orderNumber} to Main Orders.`,
      data: order
    });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
};

export const getCustomerComparisons = async (req, res) => {
  try {
    const { from, to, category, filter, search } = req.query;
    const data = await addressRecoveryService.listCustomerComparisons({
      from,
      to,
      category,
      filter,
      search
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

export const pushCustomerComparison = async (req, res) => {
  try {
    const { action, existingDetails } = req.body || {};
    const order = await addressRecoveryService.pushComparisonDecision({
      orderId: req.params.id,
      action,
      existingDetails,
      adminUser: req.adminUser
    });
    res.status(200).json({
      success: true,
      message: `Verified & pushed details for ${order.orderNumber}.`,
      data: order
    });
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
};

