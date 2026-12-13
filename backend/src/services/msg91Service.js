import 'dotenv/config';
import Product from '../models/Product.js';
import { PRODUCT_CATEGORIES } from '../config/constants.js';

const MSG91_BULK_ENDPOINT = 'https://api.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/';

class Msg91Service {
  constructor() {
    this.refreshConfig();
  }

  refreshConfig() {
    this.authKey = process.env.MSG91_AUTH_KEY || '';
    this.integratedNumber = process.env.MSG91_WHATSAPP_NUMBER || '15553509988';
    this.bookTemplateName =
      process.env.MSG91_BOOK_TEMPLATE_NAME ||
      process.env.MSG91_WHATSAPP_TEMPLATE ||
      'book_order_confirmed';
    this.bookTemplateLang = process.env.MSG91_BOOK_TEMPLATE_LANG || 'en';
    this.bookTemplateNamespace =
      process.env.MSG91_BOOK_TEMPLATE_NAMESPACE ||
      process.env.MSG91_WHATSAPP_NAMESPACE ||
      null;
    this.publicSiteUrl = (process.env.PUBLIC_SITE_URL || process.env.FRONTEND_URL || '').replace(/\/+$/, '');

    this.isConfigured = Boolean(
      process.env.NODE_ENV !== 'test' &&
      this.authKey &&
      !this.authKey.includes('your_msg91_auth_key')
    );
  }

  formatRecipientPhone(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.length === 10) return `91${digits}`;
    if (digits.length === 12 && digits.startsWith('91')) return digits;
    return digits;
  }

  buildPublicImageUrl(imagePath) {
    const raw = imagePath || '/books/Book 06.png';
    if (/^https?:\/\//i.test(raw)) {
      return encodeURI(raw);
    }
    const base = this.publicSiteUrl || 'http://localhost:5173';
    const normalizedPath = raw.startsWith('/') ? raw : `/${raw}`;
    return encodeURI(`${base}${normalizedPath}`);
  }

  async resolveBookImageUrl(order) {
    if (order?.productId) {
      const product = await Product.findById(order.productId).select('imageUrl');
      if (product?.imageUrl) {
        return this.buildPublicImageUrl(product.imageUrl);
      }
    }
    return this.buildPublicImageUrl('/books/Book 06.png');
  }

  buildBooksSummary(order) {
    if (Array.isArray(order?.items) && order.items.length > 0) {
      return order.items
        .map((it) => {
          const shortTitle = String(it.title || 'Book')
            .replace(/^1000 Namangal 1000 Kathaigal\s*[–-]\s*/i, '')
            .trim();
          return `${shortTitle} x${it.quantity || 1}`;
        })
        .join(', ');
    }
    return `${order?.productName || 'Book'} x${order?.quantity || 1}`;
  }

  async sendBookOrderConfirmation(order) {
    if (!order || order.category !== PRODUCT_CATEGORIES.BOOKS) {
      return null;
    }

    this.refreshConfig();

    const recipient = this.formatRecipientPhone(order?.customer?.phone);
    if (!recipient) {
      console.warn(`[Msg91Service] Skipping WhatsApp for ${order?.orderNumber}: invalid phone.`);
      return null;
    }

    const imageUrl = await this.resolveBookImageUrl(order);
    const booksSummary = this.buildBooksSummary(order);
    const totalPaid = String(Math.round((order.totalAmountInPaise || 0) / 100));
    const deliveryTo = [
      order.customer?.city,
      order.customer?.state
    ].filter(Boolean).join(', ') + (order.customer?.pincode ? ` - ${order.customer.pincode}` : '');

    const body = {
      integrated_number: this.integratedNumber,
      content_type: 'template',
      payload: {
        messaging_product: 'whatsapp',
        type: 'template',
        template: {
          name: this.bookTemplateName,
          language: {
            code: this.bookTemplateLang,
            policy: 'deterministic'
          },
          namespace: this.bookTemplateNamespace || null,
          to_and_components: [
            {
              to: [recipient],
              components: {
                header_1: {
                  type: 'image',
                  value: imageUrl
                },
                body_1: {
                  type: 'text',
                  value: String(order.customer?.name || 'Devotee')
                },
                body_2: {
                  type: 'text',
                  value: String(order.orderNumber || '')
                },
                body_3: {
                  type: 'text',
                  value: booksSummary
                },
                body_4: {
                  type: 'text',
                  value: totalPaid
                },
                body_5: {
                  type: 'text',
                  value: deliveryTo || 'India'
                }
              }
            }
          ]
        }
      }
    };

    if (!this.isConfigured) {
      console.log('\n================ SIMULATED MSG91 WHATSAPP ================');
      console.log(`To: ${recipient}`);
      console.log(`Template: ${this.bookTemplateName} (${this.bookTemplateLang})`);
      console.log(`Image: ${imageUrl}`);
      console.log(`Values: ${order.customer?.name} | ${order.orderNumber} | ${booksSummary} | ₹${totalPaid} | ${deliveryTo}`);
      console.log('==========================================================\n');
      return { simulated: true, to: recipient };
    }

    try {
      const response = await fetch(MSG91_BULK_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authkey: this.authKey
        },
        body: JSON.stringify(body)
      });

      const text = await response.text();
      if (!response.ok) {
        throw new Error(`MSG91 HTTP ${response.status}: ${text}`);
      }

      console.log(`[Msg91Service] WhatsApp sent for ${order.orderNumber} to ${recipient}: ${text}`);
      return { success: true, response: text };
    } catch (err) {
      console.error(`[Msg91Service] WhatsApp send failed for ${order.orderNumber}:`, err.message);
      return { success: false, error: err.message };
    }
  }
}

export default new Msg91Service();
