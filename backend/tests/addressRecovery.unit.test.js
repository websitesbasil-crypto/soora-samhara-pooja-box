process.env.NODE_ENV = 'test';

import { jest } from '@jest/globals';

const ordersStore = [];
const customersStore = [];
const paymentsStore = [];
const outreachStore = [];
const auditStore = [];

const clone = (val) => JSON.parse(JSON.stringify(val));

const wrapDoc = (data, store) => {
  const doc = {
    ...data,
    _id: data._id || `id_${store.length + 1}_${Math.random().toString(16).slice(2)}`,
    timeline: data.timeline ? [...data.timeline] : [],
    markModified: jest.fn(),
    save: jest.fn(async () => {
      const idx = store.findIndex((x) => x._id === doc._id);
      if (idx === -1) store.push(doc);
      else store[idx] = doc;
      return doc;
    })
  };
  return doc;
};

const makeChain = (items) => {
  const chain = {
    sort: () => chain,
    select: () => chain,
    lean: async () => clone(items)
  };
  return chain;
};

class MockOrder {
  constructor(data) {
    return wrapDoc(data, ordersStore);
  }
  static find(query = {}) {
    const filtered = ordersStore.filter((o) => {
      if (Array.isArray(query._id?.$in) && !query._id.$in.includes(o._id)) return false;
      if (query['addressRecovery.isManualTestEntry']?.$ne === true && o.addressRecovery?.isManualTestEntry === true) return false;
      if (query['addressRecovery.isManualTestEntry'] === true && o.addressRecovery?.isManualTestEntry !== true) return false;
      if (query.createdAt?.$gte && new Date(o.createdAt) < new Date(query.createdAt.$gte)) return false;
      if (Array.isArray(query.paymentStatus?.$in) && !query.paymentStatus.$in.includes(o.paymentStatus)) return false;
      if (query['customer.address']?.$nin && query['customer.address'].$nin.includes(o.customer?.address)) return false;
      if (Array.isArray(query.$or)) {
        const matchesOr = query.$or.some((clause) => {
          if (clause['customer.address']?.$in) {
            return clause['customer.address'].$in.includes(o.customer?.address);
          }
          if (clause['addressRecovery.originallyMissingAddress'] === true) {
            return o.addressRecovery?.originallyMissingAddress === true;
          }
          if (clause['addressRecovery.completedAt']?.$ne === null) {
            return o.addressRecovery?.completedAt != null;
          }
          if (clause['addressRecovery.lastSentAt']?.$ne === null) {
            return o.addressRecovery?.lastSentAt != null;
          }
          return false;
        });
        if (!matchesOr) return false;
      }
      return true;
    });
    const chain = {
      sort: () => chain,
      select: () => chain,
      lean: async () => clone(filtered),
      then: (resolve, reject) => Promise.resolve(filtered).then(resolve, reject)
    };
    return chain;
  }
  static findById(id) {
    const found = ordersStore.find((o) => String(o._id) === String(id)) || null;
    return {
      lean: async () => (found ? clone(found) : null),
      then: (resolve, reject) => Promise.resolve(found).then(resolve, reject)
    };
  }
  static findOne(query = {}) {
    const found = ordersStore.find((o) => {
      if (query.orderNumber && o.orderNumber !== query.orderNumber) return false;
      if (Array.isArray(query.$or)) {
        return query.$or.some((c) => (c.razorpayPaymentId && o.razorpayPaymentId === c.razorpayPaymentId) || (c.orderNumber && o.orderNumber === c.orderNumber));
      }
      return true;
    }) || null;
    return {
      lean: async () => (found ? clone(found) : null),
      then: (resolve, reject) => Promise.resolve(found).then(resolve, reject)
    };
  }
  static async deleteOne(query = {}) {
    const idx = ordersStore.findIndex((o) => String(o._id) === String(query._id));
    if (idx !== -1) ordersStore.splice(idx, 1);
    return { deletedCount: idx !== -1 ? 1 : 0 };
  }
}

class MockCustomer {
  constructor(data) {
    return wrapDoc(data, customersStore);
  }
  static find() {
    return makeChain(customersStore);
  }
  static async findOne(query = {}) {
    return customersStore.find((c) => (query.phone ? c.phone === query.phone : false)) || null;
  }
}

const mockSendRecoveryBatch = jest.fn(async (items) => ({
  success: true,
  sentCount: items.length,
  simulated: true
}));

jest.unstable_mockModule('../src/models/Order.js', () => ({ default: MockOrder }));
jest.unstable_mockModule('../src/models/Customer.js', () => ({ default: MockCustomer }));
jest.unstable_mockModule('../src/models/Payment.js', () => ({
  default: class MockPayment {
    constructor(data) {
      return wrapDoc(data, paymentsStore);
    }
    static async findOne(query = {}) {
      return paymentsStore.find((p) => (query.orderId ? String(p.orderId) === String(query.orderId) : false)) || null;
    }
  }
}));
jest.unstable_mockModule('../src/models/Product.js', () => ({
  default: {
    findOne: () => ({
      sort: async () => ({
        _id: 'prod_1',
        name: 'Maha Sudarshana Yaagam',
        sku: 'SSK-01',
        category: 'yaagam'
      }),
      then: (resolve) => Promise.resolve({
        _id: 'prod_1',
        name: 'Maha Sudarshana Yaagam',
        sku: 'SSK-01',
        category: 'yaagam'
      }).then(resolve)
    })
  }
}));
jest.unstable_mockModule('../src/models/RecoveryOutreachLog.js', () => ({
  default: {
    findOneAndUpdate: jest.fn(async (filter, update) => {
      const idx = outreachStore.findIndex((x) => x.razorpayPaymentId === filter.razorpayPaymentId);
      const entry = {
        razorpayPaymentId: filter.razorpayPaymentId,
        ...(update.$set || {}),
        sendCount: (idx >= 0 ? (outreachStore[idx].sendCount || 0) : 0) + (update.$inc?.sendCount || 0)
      };
      if (idx === -1) outreachStore.push(entry);
      else outreachStore[idx] = entry;
      return entry;
    }),
    updateOne: jest.fn(async () => ({ acknowledged: true })),
    find: () => makeChain(outreachStore)
  }
}));
jest.unstable_mockModule('../src/models/AuditLog.js', () => ({
  default: { create: jest.fn(async (d) => { auditStore.push(d); return d; }) }
}));
jest.unstable_mockModule('../src/services/msg91Service.js', () => ({
  default: {
    hasRecoveryTemplate: () => true,
    formatRecipientPhone: (p) => {
      const d = String(p || '').replace(/\D/g, '');
      return d.length === 10 ? `91${d}` : d;
    },
    sendAddressRecoveryWhatsAppBatch: mockSendRecoveryBatch
  }
}));
jest.unstable_mockModule('../src/services/brevoService.js', () => ({
  default: {
    sendAddressRecoveryEmail: jest.fn(async () => ({ status: 'SENT' }))
  }
}));
jest.unstable_mockModule('../src/services/razorpayService.js', () => ({
  default: {
    fetchPayment: jest.fn(async (id) => ({
      id,
      amount: 250000,
      status: 'captured',
      currency: 'INR',
      created_at: Math.floor(new Date('2026-12-17T10:00:00+05:30').getTime() / 1000),
      notes: {
        orderNumber: 'SSK-2026-REC999',
        customerName: 'Ramesh',
        customerPhone: '9840123456',
        city: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '600001'
      }
    }))
  }
}));
const mockRecoverMissingOrder = jest.fn(async ({ customer, sankalpamDetails }) => {
  const newOrd = wrapDoc({
    orderNumber: 'SSK-2026-REC999',
    category: 'yaagam',
    customer,
    sankalpamDetails,
    paymentStatus: 'PAID',
    totalAmountInPaise: 250000
  }, ordersStore);
  await newOrd.save();
  return { order: newOrd, payment: {} };
});
jest.unstable_mockModule('../src/services/razorpayRecoveryService.js', () => ({
  default: {
    recoverMissingOrder: mockRecoverMissingOrder
  }
}));
jest.unstable_mockModule('../src/services/orderService.js', () => ({
  default: {
    upsertCustomerForOrder: jest.fn(async () => null)
  }
}));

const { default: addressRecoveryService } = await import('../src/services/addressRecoveryService.js');

describe('AddressRecoveryService Unit Tests', () => {
  beforeEach(() => {
    ordersStore.length = 0;
    customersStore.length = 0;
    paymentsStore.length = 0;
    outreachStore.length = 0;
    auditStore.length = 0;
    mockSendRecoveryBatch.mockClear();
    mockRecoverMissingOrder.mockClear();
  });

  test('lists affected orders from 16 Dec, tracks stats, and isolates Books vs Yaagam', async () => {
    ordersStore.push(
      wrapDoc({
        _id: 'ord_pre16',
        orderNumber: 'SSK-2026-PRE001',
        createdAt: new Date('2026-12-10T10:00:00+05:30'),
        category: 'yaagam',
        productName: 'Maha Sudarshana Yaagam',
        paymentStatus: 'PAID',
        totalAmountInPaise: 250000,
        customer: {
          name: 'Mythili R',
          phone: '9080181421',
          address: '42 Raja Mill Road, Pollachi',
          city: 'Pollachi',
          state: 'Tamil Nadu',
          pincode: '642003'
        }
      }, ordersStore),
      wrapDoc({
        _id: 'ord_yaagam_miss',
        orderNumber: 'SSK-2026-YGM001',
        createdAt: new Date('2026-12-17T10:00:00+05:30'),
        category: 'yaagam',
        productName: 'Maha Sudarshana Yaagam',
        paymentStatus: 'PAID',
        totalAmountInPaise: 250000,
        customer: {
          name: 'Mythili R',
          phone: '9080181421',
          address: 'Verified via checkout',
          city: 'Pollachi',
          state: 'Tamil Nadu',
          pincode: '642003'
        }
      }, ordersStore),
      wrapDoc({
        _id: 'ord_books_miss',
        orderNumber: 'SSK-2026-BK001',
        createdAt: new Date('2026-12-18T11:00:00+05:30'),
        category: 'books',
        productName: '1000 Namangal 1000 Kathaigal',
        paymentStatus: 'PAID',
        totalAmountInPaise: 30000,
        customer: {
          name: 'Suresh K',
          phone: '9840998877',
          address: 'Verified via checkout',
          city: 'Chennai',
          state: 'Tamil Nadu',
          pincode: '600004'
        }
      }, ordersStore)
    );

    const res = await addressRecoveryService.listMissingAddressOrders({ from: '2026-12-16', status: 'all' });
    expect(res.summary.totalAffected).toBe(2);
    expect(res.summary.pendingCount).toBe(2);
    expect(res.summary.repeatRecoverableCount).toBe(1);

    // Auto-fill repeat customer (Mythili R matches pre-16 Dec address)
    const backfill = await addressRecoveryService.backfillRepeatCustomers({ from: '2026-12-16' });
    expect(backfill.updatedCount).toBe(1);
    expect(ordersStore.find((o) => o._id === 'ord_yaagam_miss').customer.address).toBe('42 Raja Mill Road, Pollachi');

    // Remaining Books order: send bulk/single MSG91 WhatsApp
    await addressRecoveryService.sendMissingAddressOutreach({ orderIds: ['ord_books_miss'], channel: 'msg91' });
    expect(mockSendRecoveryBatch).toHaveBeenCalledTimes(1);

    // Verify customer submits full structured address (without Natchathiram since it is Books)
    const token = addressRecoveryService.createOrderRecoveryToken(ordersStore.find((o) => o._id === 'ord_books_miss'));
    const verifyInfo = await addressRecoveryService.verifyCustomerRecoveryLink(token);
    expect(verifyInfo.category).toBe('books');
    expect(verifyInfo.customer.address).toBe('');

    const submitRes = await addressRecoveryService.submitCustomerRecoveryDetails({
      token,
      doorFlat: 'Flat 4B, Lotus Enclave',
      streetArea: 'Luz Church Road, Mylapore',
      landmark: 'Near Luz Corner',
      city: 'Chennai',
      state: 'Tamil Nadu',
      pincode: '600004'
    });
    expect(submitRes.alreadyCompleted).toBe(false);
    expect(submitRes.customer.address).toBe('Flat 4B, Lotus Enclave, Luz Church Road, Mylapore, Near Luz Corner');

    const finalStats = await addressRecoveryService.listMissingAddressOrders({ from: '2026-12-16', status: 'all' });
    expect(finalStats.summary.pendingCount).toBe(0);
    expect(finalStats.summary.completedCount).toBe(2);
    expect(finalStats.summary.filledByCustomerCount).toBe(1);
    expect(finalStats.summary.autoFilledOrAdminCount).toBe(1);
    expect(finalStats.summary.waSentCount).toBe(1);
  });

  test('Yaagam /update-details requires full structured address while keeping Natchathiram optional', async () => {
    const ord = wrapDoc({
      _id: 'ord_y_opt',
      orderNumber: 'SSK-2026-YOPT1',
      createdAt: new Date('2026-12-18T12:00:00+05:30'),
      category: 'yaagam',
      productName: 'Maha Sudarshana Yaagam',
      paymentStatus: 'PAID',
      totalAmountInPaise: 250000,
      customer: {
        name: 'Kavitha',
        phone: '9840111222',
        address: 'Verified via checkout',
        city: 'Madurai',
        state: 'Tamil Nadu',
        pincode: '625001'
      }
    }, ordersStore);
    ordersStore.push(ord);

    const token = addressRecoveryService.createOrderRecoveryToken(ord);

    // Reject incomplete address (missing streetArea)
    await expect(
      addressRecoveryService.submitCustomerRecoveryDetails({
        token,
        doorFlat: '12',
        streetArea: 'ab',
        city: 'Madurai',
        state: 'Tamil Nadu',
        pincode: '625001'
      })
    ).rejects.toThrow(/Street Name/i);

    // Accept complete address even if Natchathiram is omitted (optional)
    const saved = await addressRecoveryService.submitCustomerRecoveryDetails({
      token,
      doorFlat: 'Door 12, Meenakshi Illam',
      streetArea: 'West Masi Street, Madurai',
      city: 'Madurai',
      state: 'Tamil Nadu',
      pincode: '625001',
      sankalpamDetails: []
    });
    expect(saved.customer.address).toBe('Door 12, Meenakshi Illam, West Masi Street, Madurai');
  });

  test('Razorpay Recovery sends common WhatsApp template and recovers missing order on submit', async () => {
    const waRes = await addressRecoveryService.sendRazorpayRecoveryWhatsApp({
      payments: [{
        razorpayPaymentId: 'pay_missing_99',
        razorpayOrderId: 'order_missing_99',
        orderNumber: 'SSK-2026-REC999',
        category: 'yaagam',
        productName: 'Maha Sudarshana Yaagam',
        amountInRupees: 2500,
        customer: { name: 'Ramesh', phone: '9840123456' }
      }],
      channel: 'msg91'
    });
    expect(waRes.sentCount).toBe(1);
    expect(outreachStore).toHaveLength(1);
    expect(mockSendRecoveryBatch).toHaveBeenCalledTimes(1);

    const token = addressRecoveryService.createRazorpayRecoveryToken({
      razorpayPaymentId: 'pay_missing_99',
      orderNumber: 'SSK-2026-REC999',
      category: 'yaagam',
      quantity: 1
    });

    const recovered = await addressRecoveryService.submitCustomerRecoveryDetails({
      token,
      doorFlat: 'Plot 8, Sai Nagar',
      streetArea: 'Adyar Main Road, Chennai',
      city: 'Chennai',
      state: 'Tamil Nadu',
      pincode: '600020'
    });
    expect(mockRecoverMissingOrder).toHaveBeenCalledTimes(1);
    expect(recovered.orderNumber).toBe('SSK-2026-REC999');
  });

  test('Manual Test Entry is isolated from live stats, supports delete & promote to Main', async () => {
    const testOrd = await addressRecoveryService.createManualTestOrder({
      name: 'Test Devotee',
      phone: '9840123456',
      category: 'yaagam',
      amountInRupees: 2500
    });
    expect(testOrd.orderNumber).toMatch(/^SSK-TEST-/);
    expect(testOrd.addressRecovery.isManualTestEntry).toBe(true);

    // Live pending view & summary exclude manual test entries; manual_test view lists it
    const liveList = await addressRecoveryService.listMissingAddressOrders({ from: '2026-12-16', status: 'pending' });
    expect(liveList.summary.totalAffected).toBe(0);
    expect(liveList.summary.manualTestCount).toBe(1);

    const testList = await addressRecoveryService.listMissingAddressOrders({ from: '2026-12-16', status: 'manual_test' });
    expect(testList.orders).toHaveLength(1);

    // Promote to Main
    const promoted = await addressRecoveryService.promoteManualTestOrderToMain(testOrd._id, { _id: 'adm1', email: 'a@b.com', name: 'Super Admin' });
    expect(promoted.orderNumber).toMatch(/^SSK-2026-/);
    expect(promoted.addressRecovery.isManualTestEntry).toBe(false);
    expect(paymentsStore).toHaveLength(1);

    // Cannot delete non-test order via deleteManualTestOrder
    await expect(addressRecoveryService.deleteManualTestOrder(promoted._id)).rejects.toThrow(/Only Manual Test Entries/i);

    // Create another test entry and delete cleanly
    const testOrd2 = await addressRecoveryService.createManualTestOrder({
      name: 'Delete Me',
      phone: '9840123457',
      category: 'books',
      amountInRupees: 300
    });
    const delRes = await addressRecoveryService.deleteManualTestOrder(testOrd2._id);
    expect(delRes.deletedOrderNumber).toBe(testOrd2.orderNumber);
  });

  test('Compare Existing & Push matches existing customer address and pushes decision cleanly', async () => {
    ordersStore.push(
      wrapDoc({
        _id: 'old_ord_1',
        orderNumber: 'SSK-2026-OLD1',
        createdAt: new Date('2026-12-10T10:00:00+05:30'),
        category: 'yaagam',
        productName: 'Maha Sudarshana Yaagam',
        paymentStatus: 'PAID',
        totalAmountInPaise: 250000,
        customer: {
          name: 'Radha Krishnan',
          phone: '9840223344',
          email: 'radha@example.com',
          address: '14 Gandhi Road, Salem',
          city: 'Salem',
          state: 'Tamil Nadu',
          pincode: '636001'
        }
      }, ordersStore),
      wrapDoc({
        _id: 'new_ord_1',
        orderNumber: 'SSK-2026-NEW1',
        createdAt: new Date('2026-12-18T10:00:00+05:30'),
        category: 'books',
        productName: '1000 Namangal Books',
        paymentStatus: 'PAID',
        totalAmountInPaise: 30000,
        customer: {
          name: 'Radha Krishnan',
          phone: '9840223344',
          email: 'radha@example.com',
          address: 'Verified via checkout',
          city: 'Salem',
          state: 'Tamil Nadu',
          pincode: '636001'
        }
      }, ordersStore)
    );

    const cmp = await addressRecoveryService.listCustomerComparisons({ from: '2026-12-16' });
    expect(cmp.comparisons).toHaveLength(1);
    expect(cmp.comparisons[0].comparisonStatus).toBe('pending_push_existing');
    expect(cmp.comparisons[0].existingDetails.address).toBe('14 Gandhi Road, Salem');

    const pushed = await addressRecoveryService.pushComparisonDecision({
      orderId: 'new_ord_1',
      action: 'use_existing',
      existingDetails: cmp.comparisons[0].existingDetails,
      adminUser: { _id: 'adm1', email: 'a@b.com', name: 'Super Admin' }
    });
    expect(pushed.customer.address).toBe('14 Gandhi Road, Salem');
    expect(pushed.addressRecovery.completedVia).toBe('compare_push_existing');
  });
});
