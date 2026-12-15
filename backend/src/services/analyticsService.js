import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import { PAYMENT_STATUS, ORDER_STATUS } from '../config/constants.js';
import { buildOrderCategoryQuery, buildPaymentCategoryQuery, normalizeCategoryFilter } from '../utils/categoryFilter.js';

class AnalyticsService {
  async getDashboardSummary(categoryRaw) {
    const normalized = normalizeCategoryFilter(categoryRaw);
    const orderCategoryQuery = buildOrderCategoryQuery(categoryRaw);
    const paymentCategoryQuery = buildPaymentCategoryQuery(categoryRaw);

    // 1. Total order metrics - strictly confirmed paid orders
    const totalOrders = await Order.countDocuments({
      ...orderCategoryQuery,
      paymentStatus: { $in: [PAYMENT_STATUS.PAID, PAYMENT_STATUS.CAPTURED, PAYMENT_STATUS.REFUNDED] }
    });
    
    // 2. Strict revenue aggregation: ONLY orders with paymentStatus === PAID or CAPTURED
    const revenueAgg = await Order.aggregate([
      {
        $match: {
          ...orderCategoryQuery,
          paymentStatus: { $in: [PAYMENT_STATUS.PAID, PAYMENT_STATUS.CAPTURED] }
        }
      },
      {
        $group: {
          _id: null,
          totalVerifiedRevenueInPaise: { $sum: '$totalAmountInPaise' },
          totalBoxesSold: { $sum: '$quantity' }
        }
      }
    ]);

    const totalVerifiedRevenueInPaise = revenueAgg[0]?.totalVerifiedRevenueInPaise || 0;
    const totalBoxesSold = revenueAgg[0]?.totalBoxesSold || 0;

    // 3. Payment counts
    const successfulPayments = await Payment.countDocuments({
      ...paymentCategoryQuery,
      status: { $in: [PAYMENT_STATUS.CAPTURED, PAYMENT_STATUS.PAID] }
    });
    const pendingPayments = await Payment.countDocuments({
      ...paymentCategoryQuery,
      status: PAYMENT_STATUS.PENDING
    });
    const failedPayments = await Payment.countDocuments({
      ...paymentCategoryQuery,
      status: PAYMENT_STATUS.FAILED
    });

    // 4. Refund statistics
    const refundAgg = await Order.aggregate([
      {
        $match: {
          ...orderCategoryQuery,
          'refund.isRefunded': true
        }
      },
      {
        $group: {
          _id: null,
          totalRefundedInPaise: { $sum: { $ifNull: ['$refund.amountInPaise', 0] } }
        }
      }
    ]);
    const totalRefundedInPaise = refundAgg[0]?.totalRefundedInPaise || 0;

    // 5. Order status breakdown
    const statusAgg = await Order.aggregate([
      { $match: { ...orderCategoryQuery } },
      { $group: { _id: '$orderStatus', count: { $sum: 1 } } }
    ]);
    const statusCounts = {};
    for (const status of Object.values(ORDER_STATUS)) {
      statusCounts[status] = 0;
    }
    for (const row of statusAgg) {
      if (row._id && statusCounts[row._id] !== undefined) {
        statusCounts[row._id] = row.count;
      }
    }

    // 6. Recent 10 verified paid orders
    const recentOrders = await Order.find({
      ...orderCategoryQuery,
      paymentStatus: { $in: [PAYMENT_STATUS.PAID, PAYMENT_STATUS.CAPTURED, PAYMENT_STATUS.REFUNDED] }
    })
      .sort({ createdAt: -1 })
      .limit(10)
      .select('orderNumber category productName items customer.name customer.phone quantity totalAmountInPaise paymentStatus orderStatus createdAt');

    // 7. Daily revenue for the last 14 days
    const fourteenDaysAgo = new Date();
    fourteenDaysAgo.setDate(fourteenDaysAgo.getDate() - 14);

    const dailyTrends = await Order.aggregate([
      {
        $match: {
          ...orderCategoryQuery,
          paymentStatus: { $in: [PAYMENT_STATUS.PAID, PAYMENT_STATUS.CAPTURED] },
          createdAt: { $gte: fourteenDaysAgo }
        }
      },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: '+05:30' } },
          totalRevenue: { $sum: '$totalAmountInPaise' },
          boxesCount: { $sum: '$quantity' },
          orderCount: { $sum: 1 }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    return {
      category: normalized || 'all',
      summary: {
        totalOrders,
        totalBoxesSold,
        totalVerifiedRevenueInPaise,
        totalVerifiedRevenueInRupees: totalVerifiedRevenueInPaise / 100,
        successfulPayments,
        pendingPayments,
        failedPayments,
        totalRefundedInPaise,
        totalRefundedInRupees: totalRefundedInPaise / 100
      },
      statusDistribution: statusCounts,
      recentOrders: recentOrders.map(o => ({
        id: o._id,
        orderNumber: o.orderNumber,
        category: o.category || 'yaagam',
        productName: o.productName,
        customerName: o.customer?.name,
        customerPhone: o.customer?.phone,
        quantity: o.quantity,
        totalAmountInRupees: o.totalAmountInPaise / 100,
        paymentStatus: o.paymentStatus,
        orderStatus: o.orderStatus,
        createdAt: o.createdAt
      })),
      revenueTrends: dailyTrends.map(d => ({
        date: d._id,
        revenueInRupees: d.totalRevenue / 100,
        boxesCount: d.boxesCount,
        orderCount: d.orderCount
      }))
    };
  }
}

export default new AnalyticsService();
