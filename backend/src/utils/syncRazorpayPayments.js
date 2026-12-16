import dotenv from 'dotenv';
dotenv.config();

import crypto from 'crypto';
import { connectDB, closeDB } from '../config/db.js';
import razorpayService from '../services/razorpayService.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import Product from '../models/Product.js';
import { ORDER_STATUS, PAYMENT_STATUS, PRODUCT_CATEGORIES, DEFAULT_PRODUCT } from '../config/constants.js';

const normalizePhone = (raw) =>
  String(raw || '').replace(/[\s-]/g, '').replace(/^\+?91/, '') || '9999999999';

const fetchAllCapturedPayments = async (fromUnix) => {
  const client = razorpayService.getClient();
  if (!client) {
    throw new Error('Razorpay live credentials are not configured in .env');
  }

  const all = [];
  let skip = 0;
  const count = 100;

  while (true) {
    const res = await client.payments.all({
      from: fromUnix,
      count,
      skip
    });
    const items = res?.items || [];
    for (const p of items) {
      if (p.status === 'captured') {
        all.push(p);
      }
    }
    if (items.length < count) break;
    skip += count;
  }

  return all;
};

const run = async () => {
  const apply = process.argv.includes('--apply');
  const fromArg = process.argv.find((a) => a.startsWith('--from='))?.split('=')[1] || '2026-11-24T00:00:00+05:30';
  const fromUnix = Math.floor(new Date(fromArg).getTime() / 1000);

  console.log(`[Sync] Mode: ${apply ? 'APPLY (writes missing orders to MongoDB)' : 'DRY-RUN (read-only)'}`);
  console.log(`[Sync] Fetching captured Razorpay payments from ${fromArg} (unix ${fromUnix})...`);

  await connectDB();

  const captured = await fetchAllCapturedPayments(fromUnix);
  console.log(`[Sync] Total captured payments in Razorpay: ${captured.length}`);

  const sskCaptured = captured.filter((p) => {
    const orderNum = p.notes?.orderNumber || '';
    return String(orderNum).toUpperCase().startsWith('SSK-');
  });
  const otherCaptured = captured.length - sskCaptured.length;
  console.log(`[Sync] Matching SSK-* orders: ${sskCaptured.length} (other/non-SSK: ${otherCaptured})`);

  const defaultYaagamProduct =
    (await Product.findOne({ slug: DEFAULT_PRODUCT.slug })) ||
    (await Product.findOne({ category: PRODUCT_CATEGORIES.YAAGAM })) ||
    (await Product.findOne());
  const defaultBookProduct = await Product.findOne({ category: PRODUCT_CATEGORIES.BOOKS });

  const missing = [];
  for (const p of sskCaptured) {
    const exists = await Order.findOne({
      $or: [
        { razorpayPaymentId: p.id },
        ...(p.order_id ? [{ razorpayOrderId: p.order_id }] : []),
        ...(p.notes?.orderNumber ? [{ orderNumber: String(p.notes.orderNumber).toUpperCase() }] : [])
      ]
    }).select('_id orderNumber');

    if (!exists) {
      missing.push(p);
    }
  }

  console.log(`[Sync] Missing from MongoDB: ${missing.length}`);

  if (missing.length > 0) {
    console.log('\nSample / Missing Orders:');
    missing.slice(0, 20).forEach((p, idx) => {
      console.log(
        `  ${idx + 1}. ${p.notes?.orderNumber} | ${p.id} | ₹${(p.amount / 100).toLocaleString('en-IN')} | ${p.notes?.customerName || 'Devotee'} (${p.notes?.customerPhone || p.contact || 'N/A'}) | ${new Date(p.created_at * 1000).toISOString()}`
      );
    });
    if (missing.length > 20) {
      console.log(`  ... and ${missing.length - 20} more.`);
    }
  }

  if (apply && missing.length > 0) {
    let createdCount = 0;
    for (const p of missing) {
      const notes = p.notes || {};
      const inferredCategory =
        notes.category ||
        (/1000\s*namangal|book/i.test(notes.productName || '') ? PRODUCT_CATEGORIES.BOOKS : PRODUCT_CATEGORIES.YAAGAM);
      const prod = inferredCategory === PRODUCT_CATEGORIES.BOOKS && defaultBookProduct
        ? defaultBookProduct
        : defaultYaagamProduct;

      const qty = Math.max(1, parseInt(notes.quantity || 1, 10) || 1);
      const totalPaise = p.amount || qty * (prod?.priceInPaise || 250000);
      const unitPaise = Math.round(totalPaise / qty);
      const createdAt = new Date(p.created_at * 1000);
      const orderNum = String(notes.orderNumber).toUpperCase();

      const order = new Order({
        orderNumber: orderNum,
        customer: {
          name: (notes.customerName || 'Devotee').trim(),
          phone: normalizePhone(notes.customerPhone || p.contact),
          email: (notes.customerEmail || p.email || '').trim().toLowerCase(),
          address: notes.address || 'Verified via Razorpay Sync',
          city: (notes.city || 'Chennai').trim(),
          state: (notes.state || 'Tamil Nadu').trim(),
          pincode: (notes.pincode || '600001').trim()
        },
        productId: prod._id,
        productName: notes.productName || prod.name,
        category: inferredCategory,
        quantity: qty,
        unitPriceInPaise: unitPaise,
        subtotalInPaise: totalPaise,
        deliveryChargeInPaise: 0,
        discountInPaise: 0,
        totalAmountInPaise: totalPaise,
        currency: p.currency || 'INR',
        paymentStatus: PAYMENT_STATUS.PAID,
        orderStatus: ORDER_STATUS.PAID,
        razorpayOrderId: p.order_id || `order_sync_${crypto.randomBytes(5).toString('hex')}`,
        razorpayPaymentId: p.id,
        timeline: [
          {
            status: ORDER_STATUS.PAID,
            note: `Recovered from Razorpay captured payment (${p.id}) via sync script.`,
            timestamp: createdAt,
            updatedBy: 'RazorpaySync'
          }
        ],
        createdAt,
        updatedAt: createdAt
      });
      await order.save();

      await Payment.create({
        internalPaymentId: `PAY-${order.orderNumber}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        orderId: order._id,
        orderNumber: order.orderNumber,
        category: inferredCategory,
        razorpayOrderId: order.razorpayOrderId,
        razorpayPaymentId: p.id,
        amountInPaise: totalPaise,
        currency: p.currency || 'INR',
        status: PAYMENT_STATUS.CAPTURED,
        method: p.method || 'upi',
        bank: p.bank || null,
        wallet: p.wallet || null,
        vpa: p.vpa || null,
        email: p.email || order.customer.email || null,
        contact: p.contact || order.customer.phone || null,
        verifiedAt: createdAt,
        isReconciled: true,
        reconciledAt: new Date()
      });

      createdCount += 1;
    }
    console.log(`\n[Sync] Successfully recovered ${createdCount} missing orders into MongoDB.`);
  }

  await closeDB();
};

run().catch(async (err) => {
  console.error('[Sync] Error:', err);
  await closeDB();
  process.exit(1);
});
