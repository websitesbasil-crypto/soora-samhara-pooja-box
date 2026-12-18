process.env.NODE_ENV = 'test';

import { jest } from '@jest/globals';
import crypto from 'crypto';

// Lightweight in-memory stores for unit testing OrderService without MongoMemoryServer
const ordersStore = [];
const paymentsStore = [];
const customersStore = [];

const createDocWrapper = (data, store) => {
  const doc = {
    ...data,
    _id: data._id || `id_${store.length + 1}_${Math.random().toString(16).slice(2)}`,
    timeline: data.timeline ? [...data.timeline] : [],
    markModified: jest.fn(),
    save: jest.fn(async () => {
      const idx = store.findIndex((item) => item._id === doc._id);
      if (idx === -1) {
        store.push(doc);
      } else {
        store[idx] = doc;
      }
      return doc;
    })
  };
  return doc;
};

const matchOrQuery = (doc, query) => {
  if (!query) return true;
  if (Array.isArray(query.$or)) {
    return query.$or.some((clause) => matchOrQuery(doc, clause));
  }
  return Object.entries(query).every(([k, v]) => doc[k] === v);
};

class MockOrder {
  constructor(data) {
    return createDocWrapper(data, ordersStore);
  }
  static async findOne(query) {
    return ordersStore.find((d) => matchOrQuery(d, query)) || null;
  }
}

class MockPayment {
  constructor(data) {
    return createDocWrapper({ webhookEventIds: [], ...data }, paymentsStore);
  }
  static async findOne(query) {
    return paymentsStore.find((d) => matchOrQuery(d, query)) || null;
  }
  static async updateOne() {
    return { acknowledged: true };
  }
}

class MockCustomer {
  constructor(data) {
    return createDocWrapper(data, customersStore);
  }
  static async findOne(query) {
    return customersStore.find((d) => matchOrQuery(d, query)) || null;
  }
}

const mockProduct = {
  _id: 'prod_yaagam_1',
  name: 'Maha Sudarshana Yaagam',
  slug: 'soora-samhara-pooja-box-2026',
  sku: 'SSK-YAAGAM-01',
  category: 'yaagam',
  priceInPaise: 250000,
  deliveryChargeInPaise: 0,
  currency: 'INR',
  isActive: true
};

const mockBookProduct = {
  _id: 'prod_book_1',
  name: '1000 Namangal Vol 1',
  slug: 'book-vol-1',
  sku: 'BOOK-01',
  category: 'books',
  priceInPaise: 30000,
  deliveryChargeInPaise: 5000,
  currency: 'INR',
  isActive: true
};

const mockCreateRazorpayOrder = jest.fn(async ({ orderNumber, amountInPaise, notes }) => ({
  id: `order_mock_${Date.now()}_${Math.random().toString(16).slice(2)}`,
  amount: amountInPaise,
  receipt: orderNumber,
  notes
}));

jest.unstable_mockModule('../src/models/Order.js', () => ({ default: MockOrder }));
jest.unstable_mockModule('../src/models/Payment.js', () => ({ default: MockPayment }));
jest.unstable_mockModule('../src/models/Customer.js', () => ({ default: MockCustomer }));
jest.unstable_mockModule('../src/models/Product.js', () => ({
  default: {
    findOne: jest.fn(async (query) => {
      if (query?.category === 'books' || query?._id === mockBookProduct._id) return mockBookProduct;
      return mockProduct;
    })
  }
}));
jest.unstable_mockModule('../src/models/AuditLog.js', () => ({
  default: { create: jest.fn(async () => ({})) }
}));
jest.unstable_mockModule('../src/services/razorpayService.js', () => ({
  default: {
    keySecret: 'unit_test_secret',
    webhookSecret: 'unit_test_wh_secret',
    getKeyId: () => 'rzp_test_unit',
    createOrder: mockCreateRazorpayOrder,
    verifyPaymentSignature: ({ razorpayOrderId, razorpayPaymentId, razorpaySignature }) => {
      const expected = crypto
        .createHmac('sha256', 'unit_test_secret')
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest('hex');
      return expected === razorpaySignature;
    },
    verifyWebhookSignature: () => true,
    fetchPayment: async (paymentId) => ({
      id: paymentId,
      status: 'captured',
      amount: 250000,
      currency: 'INR',
      method: 'upi'
    })
  }
}));
jest.unstable_mockModule('../src/services/brevoService.js', () => ({
  default: {
    sendOrderConfirmation: jest.fn(async () => null),
    sendAdminNewOrderAlert: jest.fn(async () => null)
  }
}));
jest.unstable_mockModule('../src/services/msg91Service.js', () => ({
  default: {
    sendBookOrderConfirmation: jest.fn(async () => null)
  }
}));

const { default: orderService } = await import('../src/services/orderService.js');

describe('OrderService Address & Natchathiram Persistence Unit Tests', () => {
  beforeEach(() => {
    ordersStore.length = 0;
    paymentsStore.length = 0;
    customersStore.length = 0;
    mockCreateRazorpayOrder.mockClear();
  });

  test('rejects Yaagam order without Natchathiram before payment', async () => {
    await expect(
      orderService.createOrder({
        productSlug: 'soora-samhara-pooja-box-2026',
        quantity: 1,
        customer: {
          name: 'Karthik',
          phone: '9840123456',
          address: '12 Car Street, Mylapore',
          city: 'Chennai',
          state: 'Tamil Nadu',
          pincode: '600004'
        },
        sankalpamDetails: [{ name: 'Karthik', natchathiram: '' }]
      })
    ).rejects.toThrow(/Natchathiram/i);

    await expect(
      orderService.createOrder({
        productSlug: 'soora-samhara-pooja-box-2026',
        quantity: 1,
        customer: {
          name: 'Karthik',
          phone: '9840123456',
          address: 'Short',
          city: 'Chennai',
          state: 'Tamil Nadu',
          pincode: '600004'
        },
        sankalpamDetails: [{ name: 'Karthik', natchathiram: 'Rohini' }]
      })
    ).rejects.toThrow(/delivery address/i);
  });

  test('includes address and sankalpam in Razorpay notes on order creation', async () => {
    const res = await orderService.createOrder({
      productSlug: 'soora-samhara-pooja-box-2026',
      quantity: 1,
      customer: {
        name: 'Mythili R',
        phone: '9080181421',
        email: 'mythili@example.com',
        address: '42 Raja Mill Road, Pollachi',
        city: 'Pollachi',
        state: 'Tamil Nadu',
        pincode: '642003'
      },
      sankalpamDetails: [
        { name: 'Mythili R', natchathiram: 'Swati / சுவாதி' },
        { name: 'Raghavan R', natchathiram: 'Rohini / ரோகிணி' }
      ]
    });

    expect(res.orderNumber).toMatch(/^SSK-2026-/);
    expect(mockCreateRazorpayOrder).toHaveBeenCalledTimes(1);
    const notesArg = mockCreateRazorpayOrder.mock.calls[0][0].notes;
    expect(notesArg.address).toBe('42 Raja Mill Road, Pollachi');
    expect(orderService.parseSankalpamFromNotes(notesArg)).toEqual([
      { name: 'Mythili R', natchathiram: 'Swati / சுவாதி' },
      { name: 'Raghavan R', natchathiram: 'Rohini / ரோகிணி' }
    ]);
  });

  test('webhook-before-verify race backfills full address, Natchathiram, and Customer record', async () => {
    const created = await orderService.createOrder({
      productSlug: 'soora-samhara-pooja-box-2026',
      quantity: 1,
      customer: {
        name: 'Mythili R',
        phone: '9080181421',
        email: 'mythili@example.com',
        address: '42 Raja Mill Road, Near Temple, Pollachi',
        city: 'Pollachi',
        state: 'Tamil Nadu',
        pincode: '642003'
      },
      sankalpamDetails: [{ name: 'Mythili R', natchathiram: 'Swati / சுவாதி' }]
    });

    // Simulate Razorpay webhook arriving first WITHOUT address or sankalpam in notes
    await orderService.handleRazorpayWebhook({
      rawBody: '{}',
      signature: 'valid',
      event: {
        id: 'evt_race_1',
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_race_1',
              order_id: created.razorpayOrderId,
              amount: 250000,
              currency: 'INR',
              status: 'captured',
              method: 'upi',
              notes: {
                orderNumber: created.orderNumber,
                customerName: 'Mythili R',
                customerPhone: '9080181421',
                city: 'Pollachi',
                state: 'Tamil Nadu',
                pincode: '642003'
              }
            }
          }
        }
      }
    });

    expect(ordersStore).toHaveLength(1);
    expect(ordersStore[0].customer.address).toBe('Verified via checkout');
    expect(ordersStore[0].sankalpamDetails).toHaveLength(0);

    // Now browser /payments/verify arrives with the verified orderToken
    const sig = crypto
      .createHmac('sha256', 'unit_test_secret')
      .update(`${created.razorpayOrderId}|pay_race_1`)
      .digest('hex');

    const verifiedOrder = await orderService.verifyAndConfirmPayment({
      orderNumber: created.orderNumber,
      razorpayOrderId: created.razorpayOrderId,
      razorpayPaymentId: 'pay_race_1',
      razorpaySignature: sig,
      orderToken: created.orderToken
    });

    expect(verifiedOrder.customer.address).toBe('42 Raja Mill Road, Near Temple, Pollachi');
    expect(verifiedOrder.sankalpamDetails).toEqual([
      { name: 'Mythili R', natchathiram: 'Swati / சுவாதி' }
    ]);
    expect(verifiedOrder.razorpaySignature).toBe(sig);
    expect(customersStore).toHaveLength(1);
    expect(customersStore[0].totalOrders).toBe(1);
    expect(customersStore[0].addresses).toHaveLength(1);
    expect(customersStore[0].addresses[0].address).toBe('42 Raja Mill Road, Near Temple, Pollachi');
  });

  test('webhook-only flow (browser closed early) saves address and Natchathiram from Razorpay notes', async () => {
    const created = await orderService.createOrder({
      productSlug: 'soora-samhara-pooja-box-2026',
      quantity: 1,
      customer: {
        name: 'Anandhi S',
        phone: '9840778899',
        address: '19 West Tower Street, Madurai',
        city: 'Madurai',
        state: 'Tamil Nadu',
        pincode: '625001'
      },
      sankalpamDetails: [{ name: 'Anandhi S', natchathiram: 'Revati / ரேவதி' }]
    });

    const notesFromCreate = mockCreateRazorpayOrder.mock.calls[0][0].notes;

    await orderService.handleRazorpayWebhook({
      rawBody: '{}',
      signature: 'valid',
      event: {
        id: 'evt_wh_notes_1',
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_wh_notes_1',
              order_id: created.razorpayOrderId,
              amount: 250000,
              currency: 'INR',
              status: 'captured',
              method: 'upi',
              notes: notesFromCreate
            }
          }
        }
      }
    });

    expect(ordersStore).toHaveLength(1);
    expect(ordersStore[0].customer.address).toBe('19 West Tower Street, Madurai');
    expect(ordersStore[0].sankalpamDetails).toEqual([
      { name: 'Anandhi S', natchathiram: 'Revati / ரேவதி' }
    ]);
    expect(customersStore[0].addresses[0].address).toBe('19 West Tower Street, Madurai');
  });

  test('createCartOrder passes full street address in Razorpay notes', async () => {
    await orderService.createCartOrder({
      items: [{ productId: mockBookProduct._id, quantity: 2 }],
      customer: {
        name: 'Venkatesh',
        phone: '9840334455',
        email: 'venkat@example.com',
        address: '7 Anna Salai, Teynampet',
        city: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '600018'
      }
    });

    expect(mockCreateRazorpayOrder).toHaveBeenCalledTimes(1);
    expect(mockCreateRazorpayOrder.mock.calls[0][0].notes.address).toBe('7 Anna Salai, Teynampet');
  });
});
