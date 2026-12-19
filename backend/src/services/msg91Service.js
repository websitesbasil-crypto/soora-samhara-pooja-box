import 'dotenv/config';
import Product from '../models/Product.js';
import { PRODUCT_CATEGORIES, DEFAULT_PRODUCT } from '../config/constants.js';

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
    this.recoveryTemplateName = process.env.MSG91_RECOVERY_TEMPLATE || 'order_address_update';
    this.recoveryTemplateLang = process.env.MSG91_RECOVERY_TEMPLATE_LANG || 'en';
    this.recoveryTemplateNamespace =
      process.env.MSG91_RECOVERY_TEMPLATE_NAMESPACE ||
      process.env.MSG91_WHATSAPP_NAMESPACE ||
      null;
    this.recoveryLinkMode = process.env.MSG91_RECOVERY_LINK_MODE || 'body_3';
    this.recoveryHeaderImage = process.env.MSG91_RECOVERY_IMAGE_URL || '';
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
    const base = this.publicSiteUrl || 'https://www.srisankara.shop';
    const normalizedPath = raw.startsWith('/') ? raw : `/${raw}`;
    return encodeURI(`${base}${normalizedPath}`);
  }

  async resolveBookImageUrl(order) {
    const firstItemProductId = Array.isArray(order?.items) && order.items.length > 0
      ? order.items[0]?.productId
      : null;
    const targetProductId = order?.productId || firstItemProductId;

    if (targetProductId) {
      try {
        const product = await Product.findById(targetProductId).select('imageUrl').lean();
        if (product?.imageUrl) {
          return this.buildPublicImageUrl(product.imageUrl);
        }
      } catch {
        // Fallback to filename resolution below
      }
    }

    const nameText = String(order?.productName || order?.orderRefLabel || '');
    const volMatch = nameText.match(/Volume\s*(\d+)/i);
    if (volMatch) {
      const vol = Number(volMatch[1]);
      if (vol >= 1 && vol <= 5) {
        return this.buildPublicImageUrl(`/books/Book 0${vol}.png`);
      }
    }

    return this.buildPublicImageUrl('/books/Book 06.png');
  }

  async resolveYaagamBoxImageUrl() {
    if (this.recoveryHeaderImage) {
      return this.buildPublicImageUrl(this.recoveryHeaderImage);
    }
    try {
      const yaagamProd = await Product.findOne({ slug: DEFAULT_PRODUCT.slug }).select('imageUrl').lean();
      if (yaagamProd?.imageUrl) {
        return this.buildPublicImageUrl(yaagamProd.imageUrl);
      }
    } catch {
      // Fallback to default public Maha Yaagam Box image below
    }
    return this.buildPublicImageUrl('/Luxury Maroon Murugan Pooja Kit.png');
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

  hasRecoveryTemplate() {
    this.refreshConfig();
    return Boolean(this.isConfigured && this.recoveryTemplateName);
  }

  /**
   * Sends the common neutral MSG91 recovery WhatsApp template to 1 or many recipients.
   * Each item: { phone, customerName, orderRefLabel, token, updateUrl }
   */
  async sendAddressRecoveryWhatsAppBatch(items = []) {
    this.refreshConfig();

    const validItems = items
      .map((item) => ({
        ...item,
        recipient: this.formatRecipientPhone(item.phone)
      }))
      .filter((item) => item.recipient.length >= 10);

    if (validItems.length === 0) {
      return { success: false, sentCount: 0, error: 'No valid recipient phone numbers provided.' };
    }

    if (!this.recoveryTemplateName) {
      return {
        success: false,
        templateMissing: true,
        sentCount: 0,
        error: 'MSG91_RECOVERY_TEMPLATE is not configured in environment variables yet.'
      };
    }

    const yaagamImageUrl = await this.resolveYaagamBoxImageUrl();

    const toAndComponents = await Promise.all(
      validItems.map(async (item) => {
        const isBook =
          item.category === PRODUCT_CATEGORIES.BOOKS ||
          /1000\s*namangal|book/i.test(String(item.productName || item.orderRefLabel || ''));

        const resolvedHeaderImage = item.imageUrl
          ? String(item.imageUrl)
          : (isBook ? await this.resolveBookImageUrl(item) : yaagamImageUrl);

        const components = {
          header_1: {
            type: 'image',
            value: resolvedHeaderImage
          },
          body_1: {
            type: 'text',
            value: String(item.customerName || 'Devotee').slice(0, 60)
          },
          body_2: {
            type: 'text',
            value: String(item.orderRefLabel || 'Sri Sankara TV Order').slice(0, 120)
          }
        };

        if (this.recoveryLinkMode === 'body_3') {
          components.body_3 = {
            type: 'text',
            value: String(item.updateUrl || '')
          };
        } else {
          components.button_1 = {
            subtype: 'url',
            type: 'text',
            value: String(item.token || '')
          };
        }

        return {
          to: [item.recipient],
          components
        };
      })
    );

    if (!this.isConfigured) {
      console.log('\n============ SIMULATED MSG91 RECOVERY WHATSAPP ===========');
      console.log(`Template: ${this.recoveryTemplateName} (${this.recoveryTemplateLang})`);
      console.log(`Recipients: ${validItems.length}`);
      console.log(`Sample: ${validItems[0].recipient} | ${validItems[0].customerName} | ${validItems[0].orderRefLabel}`);
      console.log('==========================================================\n');
      return { success: true, simulated: true, sentCount: validItems.length };
    }

    try {
      // Chunk in batches of 100 to stay well within MSG91 bulk payload limits
      const responses = [];
      for (let i = 0; i < toAndComponents.length; i += 100) {
        const chunk = toAndComponents.slice(i, i + 100);
        const body = {
          integrated_number: this.integratedNumber,
          content_type: 'template',
          payload: {
            messaging_product: 'whatsapp',
            type: 'template',
            template: {
              name: this.recoveryTemplateName,
              language: {
                code: this.recoveryTemplateLang,
                policy: 'deterministic'
              },
              namespace: this.recoveryTemplateNamespace || null,
              to_and_components: chunk
            }
          }
        };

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
        responses.push(text);
      }

      return { success: true, sentCount: validItems.length, responses };
    } catch (err) {
      console.error('[Msg91Service] Recovery WhatsApp batch failed:', err.message);
      return { success: false, sentCount: 0, error: err.message };
    }
  }
}

export default new Msg91Service();
