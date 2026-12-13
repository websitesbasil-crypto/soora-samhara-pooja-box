import dotenv from 'dotenv';
dotenv.config();

import { connectDB, closeDB } from '../config/db.js';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import { PRODUCT_CATEGORIES } from '../config/constants.js';

/**
 * One-time idempotent migration: tags all existing Maha Sudarshana Yaagam
 * products, orders, and payments with category = 'yaagam' (distinct from 'pooja_box').
 */
export const backfillCategories = async () => {
  const missingFilter = {
    $or: [{ category: { $exists: false } }, { category: null }, { category: '' }]
  };

  const [prodRes, orderRes, payRes] = await Promise.all([
    Product.updateMany(missingFilter, { $set: { category: PRODUCT_CATEGORIES.YAAGAM } }),
    Order.updateMany(missingFilter, { $set: { category: PRODUCT_CATEGORIES.YAAGAM } }),
    Payment.updateMany(missingFilter, { $set: { category: PRODUCT_CATEGORIES.YAAGAM } })
  ]);

  console.log('[Backfill] Categories updated to "yaagam":', {
    products: prodRes.modifiedCount,
    orders: orderRes.modifiedCount,
    payments: payRes.modifiedCount
  });
};

if (process.argv[1]?.endsWith('backfillCategories.js')) {
  (async () => {
    try {
      await connectDB();
      await backfillCategories();
      await closeDB();
      process.exit(0);
    } catch (err) {
      console.error('[Backfill] Failed:', err);
      process.exit(1);
    }
  })();
}
