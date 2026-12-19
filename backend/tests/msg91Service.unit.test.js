process.env.NODE_ENV = 'test';

import { jest } from '@jest/globals';

const mockFindById = jest.fn(() => ({
  select: () => ({
    lean: async () => null
  })
}));

const mockFindOne = jest.fn(() => ({
  select: () => ({
    lean: async () => ({ imageUrl: '/Luxury Maroon Murugan Pooja Kit.png' })
  })
}));

jest.unstable_mockModule('../src/models/Product.js', () => ({
  default: {
    findById: mockFindById,
    findOne: mockFindOne
  }
}));

const { default: msg91Service } = await import('../src/services/msg91Service.js');

describe('Msg91Service Recovery Header Image Resolution', () => {
  const originalFetch = global.fetch;
  const originalEnv = process.env.NODE_ENV;

  beforeEach(() => {
    process.env.NODE_ENV = 'development';
    process.env.MSG91_AUTH_KEY = 'test_key';
    process.env.MSG91_RECOVERY_TEMPLATE = 'order_address_update';
    process.env.PUBLIC_SITE_URL = 'https://www.srisankara.shop';
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env.NODE_ENV = originalEnv;
  });

  test('uses book image for book orders and Yaagam box image for Yaagam orders', async () => {
    let capturedBody = null;
    global.fetch = jest.fn(async (_url, opts) => {
      capturedBody = JSON.parse(opts.body);
      return { ok: true, text: async () => '{"status":"success"}' };
    });

    // Enable non-test execution path temporarily to exercise fetch payload construction
    msg91Service.refreshConfig();
    msg91Service.isConfigured = true;

    const result = await msg91Service.sendAddressRecoveryWhatsAppBatch([
      {
        phone: '9840123456',
        customerName: 'Basil',
        orderRefLabel: 'SSK-2026-B3EA4B - 1000 Namangal 1000 Kathaigal - Volume 1 - Rs. 1',
        category: 'books',
        productName: '1000 Namangal 1000 Kathaigal - Volume 1',
        updateUrl: 'https://www.srisankara.shop/update-details?t=tok1'
      },
      {
        phone: '9840987654',
        customerName: 'Mythili',
        orderRefLabel: 'SSK-2026-45F59A - Maha Sudarshana Yaagam',
        category: 'yaagam',
        productName: 'Maha Sudarshana Yaagam',
        updateUrl: 'https://www.srisankara.shop/update-details?t=tok2'
      }
    ]);

    expect(result.success).toBe(true);
    expect(capturedBody).not.toBeNull();
    const entries = capturedBody.payload.template.to_and_components;
    expect(entries).toHaveLength(2);
    expect(entries[0].components.header_1.value).toBe('https://www.srisankara.shop/books/Book%2001.png');
    expect(entries[1].components.header_1.value).toBe('https://www.srisankara.shop/Luxury%20Maroon%20Murugan%20Pooja%20Kit.png');
  });
});
