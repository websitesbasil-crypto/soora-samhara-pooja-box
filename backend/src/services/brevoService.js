import 'dotenv/config';
import EmailLog from '../models/EmailLog.js';
import { EMAIL_TEMPLATES } from '../config/constants.js';

class BrevoService {
  constructor() {
    this.refreshConfig();
  }

  refreshConfig() {
    this.apiKey = process.env.BREVO_API_KEY || '';
    this.senderEmail = process.env.BREVO_SENDER_EMAIL || 'orders@srisankaratv.com';
    this.senderName = process.env.BREVO_SENDER_NAME || 'Sri Sankara TV';
    this.adminNotificationEmail = process.env.BREVO_ORDER_NOTIFICATION_EMAIL || 'admin@srisankaratv.com';

    this.isConfigured = Boolean(
      process.env.NODE_ENV !== 'test' &&
      this.apiKey &&
      !this.apiKey.includes('your-brevo-api-key')
    );

    if (this.isConfigured) {
      console.log('[BrevoService] Initialized with live Brevo API credentials');
    } else {
      console.warn('[BrevoService] API key not configured. Running in simulated email mode for local development.');
    }
  }

  formatINR(paise) {
    return `₹${((paise || 0) / 100).toLocaleString('en-IN')}`;
  }

  escapeHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  buildItemsHtml(order) {
    if (!Array.isArray(order.items) || order.items.length === 0) {
      return `<li>${this.escapeHtml(order.productName)} &times; ${order.quantity}</li>`;
    }
    return order.items
      .map(
        (it) =>
          `<li style="margin-bottom: 6px;"><strong>${this.escapeHtml(it.title)}</strong> &times; ${it.quantity} &mdash; ${this.formatINR((it.unitPriceInPaise || 0) * (it.quantity || 1))}${(it.deliveryChargeInPaise || 0) > 0 ? ` (+ ${this.formatINR(it.deliveryChargeInPaise * it.quantity)} delivery)` : ' (Free delivery)'}</li>`
      )
      .join('');
  }

  async sendEmail({ toEmail, toName, subject, htmlContent, templateType, order = null }) {
    if (!toEmail) {
      console.warn(`[BrevoService] Skipping email: No recipient email provided for ${templateType}`);
      return null;
    }

    // Check idempotency: If this exact template was already sent successfully for this order, avoid duplicates
    if (order && templateType) {
      const existingSuccess = await EmailLog.findOne({
        orderId: order._id,
        templateType,
        recipientEmail: toEmail,
        status: { $in: ['SENT', 'DELIVERED'] }
      });

      if (existingSuccess) {
        console.log(`[BrevoService] Idempotency check: ${templateType} already sent to ${toEmail} for order ${order.orderNumber}`);
        return existingSuccess;
      }
    }

    const emailLog = new EmailLog({
      orderId: order ? order._id : null,
      orderNumber: order ? order.orderNumber : '',
      recipientEmail: toEmail,
      recipientName: toName || '',
      templateType,
      subject,
      status: 'PENDING',
      retryCount: 0
    });

    if (!this.isConfigured) {
      // Simulated delivery
      console.log(`\n================ SIMULATED BREVO EMAIL ================`);
      console.log(`To: ${toName} <${toEmail}>`);
      console.log(`From: ${this.senderName} <${this.senderEmail}>`);
      console.log(`Subject: ${subject}`);
      console.log(`Template: ${templateType}`);
      console.log(`=======================================================\n`);

      emailLog.status = 'SENT';
      emailLog.brevoMessageId = `sim_msg_${Date.now()}`;
      emailLog.sentAt = new Date();
      await emailLog.save();
      return emailLog;
    }

    try {
      const payload = {
        sender: { name: this.senderName, email: this.senderEmail },
        to: [{ email: toEmail, name: toName || '' }],
        subject,
        htmlContent
      };

      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'accept': 'application/json',
          'api-key': this.apiKey,
          'content-type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || `Brevo HTTP error ${response.status}`);
      }

      emailLog.status = 'SENT';
      emailLog.brevoMessageId = data.messageId || null;
      emailLog.sentAt = new Date();
      await emailLog.save();

      return emailLog;
    } catch (err) {
      console.error(`[BrevoService] Email sending failed:`, err);
      emailLog.status = 'FAILED';
      emailLog.errorMessage = err.message;
      await emailLog.save();
      return emailLog;
    }
  }

  async sendOrderConfirmation(order) {
    if (!order.customer.email) {
      console.log(`[BrevoService] Customer did not provide email for order ${order.orderNumber}. Skipping customer receipt.`);
      return null;
    }

    const isBooks = order.category === 'books';
    const esc = (v) => this.escapeHtml(v);

    const subject = isBooks
      ? `Order Confirmed: 1000 Namangal 1000 Kathaigal Books (${order.orderNumber})`
      : `Order Confirmed: Sri Sankara TV Maha Sudarshana Yaagam (${order.orderNumber})`;

    const htmlContent = isBooks
      ? `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #2A1610; line-height: 1.6; border: 1px solid #E4D6BA; border-radius: 6px; overflow: hidden;">
        <div style="background-color: #34070B; color: #FCF7EE; padding: 24px; text-align: center;">
          <h1 style="color: #E6CD91; margin: 0; font-size: 24px;">Sri Sankara TV</h1>
          <p style="margin: 8px 0 0; color: #F4E8D0; font-size: 14px;">1000 நாமங்கள் 1000 கதைகள் · ஸ்ரீ விஷ்ணு சஹஸ்ரநாமம்</p>
        </div>
        <div style="padding: 24px; background-color: #FCF7EE;">
          <h2 style="color: #6E1218; margin-top: 0;">Namaskaram ${esc(order.customer.name)},</h2>
          <p>Thank you for ordering <strong>1000 Namangal 1000 Kathaigal</strong> from Sri Sankara TV. Your payment of <strong>${this.formatINR(order.totalAmountInPaise)}</strong> has been verified and confirmed.</p>

          <div style="background: #FFFFFF; border: 1px solid #E4D6BA; padding: 18px; border-radius: 4px; margin: 20px 0;">
            <p style="margin: 0 0 10px;"><strong>Order Number:</strong> ${esc(order.orderNumber)}</p>
            <p style="margin: 0 0 8px;"><strong>Books Ordered (${order.quantity} item${order.quantity === 1 ? '' : 's'}):</strong></p>
            <ul style="margin: 0 0 12px; padding-left: 18px; font-size: 14px;">
              ${this.buildItemsHtml(order)}
            </ul>
            <p style="margin: 0 0 6px;"><strong>Subtotal:</strong> ${this.formatINR(order.subtotalInPaise ?? (order.totalAmountInPaise - (order.deliveryChargeInPaise || 0)))}</p>
            <p style="margin: 0 0 6px;"><strong>Delivery:</strong> ${(order.deliveryChargeInPaise || 0) === 0 ? 'Free' : this.formatINR(order.deliveryChargeInPaise)}</p>
            <p style="margin: 0 0 10px;"><strong>Total Paid:</strong> ${this.formatINR(order.totalAmountInPaise)}</p>
            <p style="margin: 0 0 10px;"><strong>Payment Status:</strong> <span style="color: #16A34A; font-weight: bold;">PAID</span></p>
            <p style="margin: 0;"><strong>Delivery To:</strong><br/>
              ${esc(order.customer.name)}<br/>
              ${esc(order.customer.address)}, ${esc(order.customer.city)}, ${esc(order.customer.state)} - ${esc(order.customer.pincode)}<br/>
              Phone: ${esc(order.customer.phone)}
            </p>
          </div>

          <p>Your books will be carefully packed and dispatched to your delivery address. You will receive another email with tracking details once dispatched.</p>
          <p style="margin-top: 24px; font-size: 14px; color: #695042;">With warm regards,<br/><strong>Sri Sankara TV</strong></p>
        </div>
        <div style="background-color: #34070B; color: #E6CD91; text-align: center; padding: 16px; font-size: 12px;">
          Sri Sankara TV · 1000 Namangal 1000 Kathaigal
        </div>
      </div>
    `
      : `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #2B1B18; line-height: 1.6; border: 1px solid #E4D6BA; border-radius: 6px; overflow: hidden;">
        <div style="background-color: #2F0A12; color: #F6EBD6; padding: 24px; text-align: center;">
          <h1 style="color: #E4B655; margin: 0; font-size: 24px;">Sri Sankara TV</h1>
          <p style="margin: 8px 0 0; color: #D8C3A5; font-size: 14px;">மஹா சுதர்சன யாகம் 2026</p>
        </div>
        <div style="padding: 24px; background-color: #FAF4E8;">
          <h2 style="color: #4A0F1B; margin-top: 0;">Namaskaram ${esc(order.customer.name)},</h2>
          <p>Thank you for reserving the blessed <strong>Maha Sudarshana Yaagam 2026</strong>. Your payment of <strong>${this.formatINR(order.totalAmountInPaise)}</strong> has been verified and confirmed.</p>
          
          <div style="background: #FFFFFF; border: 1px solid #E4D6BA; padding: 18px; border-radius: 4px; margin: 20px 0;">
            <p style="margin: 0 0 10px;"><strong>Order Number:</strong> ${esc(order.orderNumber)}</p>
            <p style="margin: 0 0 10px;"><strong>Quantity:</strong> ${order.quantity} box(es)</p>
            <p style="margin: 0 0 10px;"><strong>Amount Paid:</strong> ${this.formatINR(order.totalAmountInPaise)}</p>
            <p style="margin: 0 0 10px;"><strong>Payment Status:</strong> <span style="color: #16A34A; font-weight: bold;">PAID</span></p>
            <p style="margin: 0;"><strong>Delivery To:</strong><br/>
              ${esc(order.customer.name)}<br/>
              ${esc(order.customer.address)}, ${esc(order.customer.city)}, ${esc(order.customer.state)} - ${esc(order.customer.pincode)}<br/>
              Phone: ${esc(order.customer.phone)}
            </p>
          </div>

          <p>Your pooja box will be sanctified at the grand <strong>Maha Sudarshana Yaagam at Tirupathi on 20 December 2026</strong>. Following the Yaagam, it will be dispatched to your doorstep complete with the official Sri Sankara TV Authentication Certificate.</p>
          
          <p style="margin-top: 24px; font-size: 14px; color: #6A5750;">May Lord Sudarshana and Lord Maha Vishnu bestow divine health, protection, prosperity, and spiritual peace upon you and your family.</p>
        </div>
        <div style="background-color: #2F0A12; color: #D8C3A5; text-align: center; padding: 16px; font-size: 12px;">
          Sri Sankara TV · Tirupathi Yaagam, 20 December 2026
        </div>
      </div>
    `;

    return this.sendEmail({
      toEmail: order.customer.email,
      toName: order.customer.name,
      subject,
      htmlContent,
      templateType: EMAIL_TEMPLATES.PAYMENT_SUCCESS,
      order
    });
  }

  async sendAdminNewOrderAlert(order) {
    if (!this.adminNotificationEmail) return null;

    const isBooks = order.category === 'books';
    const esc = (v) => this.escapeHtml(v);
    const adminBaseUrl = process.env.ADMIN_URL || process.env.SUPER_ADMIN_URL || 'http://localhost:5174';

    const subject = isBooks
      ? `[NEW BOOK ORDER] ${order.orderNumber} - ${order.quantity} item(s) - ${this.formatINR(order.totalAmountInPaise)}`
      : `[NEW ORDER] ${order.orderNumber} - ${order.quantity} box(es) - ${this.formatINR(order.totalAmountInPaise)}`;

    const htmlContent = `
      <div style="font-family: Arial, sans-serif; color: #333; line-height: 1.6;">
        <h2 style="color: #4A0F1B;">${isBooks ? 'New Verified Book Order Received' : 'New Verified Order Received'}</h2>
        <p>${isBooks ? 'A new order has been paid and verified for 1000 Namangal 1000 Kathaigal Books.' : 'A new order has been paid and verified for the Maha Sudarshana Yaagam 2026.'}</p>
        <ul>
          <li><strong>Order Number:</strong> ${esc(order.orderNumber)}</li>
          <li><strong>Category:</strong> ${esc((order.category || 'yaagam').toUpperCase())}</li>
          <li><strong>Customer:</strong> ${esc(order.customer.name)} (${esc(order.customer.phone)})</li>
          <li><strong>Quantity:</strong> ${order.quantity}</li>
          <li><strong>Total Amount:</strong> ${this.formatINR(order.totalAmountInPaise)}</li>
          <li><strong>City & State:</strong> ${esc(order.customer.city)}, ${esc(order.customer.state)}</li>
          <li><strong>Razorpay Payment ID:</strong> ${esc(order.razorpayPaymentId || 'N/A')}</li>
        </ul>
        ${isBooks ? `<p><strong>Items Ordered:</strong></p><ul>${this.buildItemsHtml(order)}</ul>` : ''}
        <p><a href="${adminBaseUrl}/admin/orders/${order._id}">View Order in Admin Dashboard</a></p>
      </div>
    `;

    return this.sendEmail({
      toEmail: this.adminNotificationEmail,
      toName: 'Order Desk Admin',
      subject,
      htmlContent,
      templateType: EMAIL_TEMPLATES.ADMIN_NEW_ORDER_ALERT,
      order
    });
  }

  async sendOrderStatusUpdate(order) {
    if (!order.customer.email) return null;

    const isBooks = order.category === 'books';
    const esc = (v) => this.escapeHtml(v);
    const label = isBooks ? '1000 Namangal 1000 Kathaigal Books' : 'Sri Sankara TV Maha Sudarshana Yaagam';
    const subject = `Order Update: ${label} (${order.orderNumber}) is ${order.orderStatus}`;
    const htmlContent = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #E4D6BA;">
        <h2 style="color: #4A0F1B;">Order Status Update</h2>
        <p>Namaskaram ${esc(order.customer.name)},</p>
        <p>Your order <strong>${esc(order.orderNumber)}</strong> has been updated to: <strong>${esc(order.orderStatus)}</strong>.</p>
        ${order.tracking?.dispatchedAt ? `<p><strong>Date of Dispatch:</strong> ${esc(new Date(order.tracking.dispatchedAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }))}</p>` : ''}
        ${order.tracking?.trackingNumber ? `<p><strong>Tracking Number:</strong> ${esc(order.tracking.trackingNumber)} (${esc(order.tracking.carrier || 'Postal/Courier')})</p>` : ''}
        <p>Thank you for your devotion and patience.</p>
        <p>Sri Sankara TV</p>
      </div>
    `;

    return this.sendEmail({
      toEmail: order.customer.email,
      toName: order.customer.name,
      subject,
      htmlContent,
      templateType: EMAIL_TEMPLATES.ORDER_STATUS_UPDATE,
      order
    });
  }

  async sendPasswordResetOtp({ toEmail, toName, otpCode }) {
    if (!toEmail) return null;

    const subject = `${otpCode} is your Sri Sankara TV Password Reset Code`;
    const htmlContent = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #E4D6BA; border-radius: 8px; background-color: #FFFDF9;">
        <div style="text-align: center; border-bottom: 2px solid #E4B655; padding-bottom: 16px; margin-bottom: 20px;">
          <h2 style="color: #4A0F1B; margin: 0; font-size: 22px;">ஸ்ரீ சங்கரா டிவி • சத்ரு சம்ஹார மஹா யாகம்</h2>
          <p style="color: #8C2D19; margin: 6px 0 0; font-size: 14px; font-weight: bold;">Sri Sankara TV Devotional Services</p>
        </div>

        <p style="color: #333333; font-size: 15px;">Dear Devotee${toName ? ` <strong>${toName}</strong>` : ''},</p>
        <p style="color: #555555; font-size: 14px; line-height: 1.6;">
          We received a request to reset your password for your devotee account on Sri Sankara TV. Please use the 6-digit verification code below:
        </p>

        <div style="text-align: center; margin: 28px 0;">
          <div style="display: inline-block; background: #3A0E18; color: #E4B655; font-size: 32px; font-weight: bold; letter-spacing: 8px; padding: 14px 28px; border-radius: 8px; border: 1px solid #E4B655;">
            ${otpCode}
          </div>
          <p style="color: #888888; font-size: 13px; margin-top: 10px;">This code is valid for <strong>15 minutes</strong>.</p>
        </div>

        <p style="color: #666666; font-size: 13px; line-height: 1.5;">
          If you did not request this password reset, you can safely ignore this email. Your account password will remain unchanged.
        </p>

        <div style="margin-top: 28px; padding-top: 16px; border-top: 1px solid #EFE4D2; font-size: 12px; color: #888888; text-align: center;">
          <p style="margin: 0;">May the blessings of Lord Murugan always be upon you and your family.</p>
          <p style="margin: 4px 0 0; font-weight: bold; color: #4A0F1B;">Sri Sankara TV Support Desk</p>
        </div>
      </div>
    `;

    return this.sendEmail({
      toEmail,
      toName: toName || 'Devotee',
      subject,
      htmlContent,
      templateType: EMAIL_TEMPLATES.PASSWORD_RESET_OTP,
      order: null
    });
  }

  async sendAddressRecoveryEmail({ toEmail, toName, orderRefLabel, updateUrl, order = null }) {
    if (!toEmail) return null;

    const esc = (v) => this.escapeHtml(v);
    const subject = `Delivery Address Confirmation — ${orderRefLabel}`;
    const htmlContent = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #2A1610; line-height: 1.6; border: 1px solid #E4D6BA; border-radius: 6px; overflow: hidden;">
        <div style="background-color: #34070B; color: #FCF7EE; padding: 22px; text-align: center;">
          <h1 style="color: #E6CD91; margin: 0; font-size: 22px;">Sri Sankara TV</h1>
          <p style="margin: 6px 0 0; color: #F4E8D0; font-size: 13px;">Delivery Details Confirmation</p>
        </div>
        <div style="padding: 24px; background-color: #FCF7EE;">
          <h2 style="color: #6E1218; margin-top: 0;">Namaskaram ${esc(toName || 'Devotee')},</h2>
          <p>Thank you for your Sri Sankara TV order (<strong>${esc(orderRefLabel)}</strong>). Your order &amp; payment are already confirmed.</p>
          <p>To ensure timely dispatch, please confirm your complete door/street delivery address (and Natchathiram for Yaagam orders) using the button below:</p>
          <div style="text-align: center; margin: 24px 0;">
            <a href="${esc(updateUrl)}" style="display: inline-block; background: #6E1218; color: #FCF7EE; text-decoration: none; font-weight: bold; padding: 12px 24px; border-radius: 6px;">
              Confirm Delivery Address
            </a>
          </div>
          <p style="font-size: 12px; color: #6B5344; word-break: break-all;">If the button does not open, copy this link: ${esc(updateUrl)}</p>
        </div>
      </div>
    `;

    return this.sendEmail({
      toEmail,
      toName: toName || 'Devotee',
      subject,
      htmlContent,
      templateType: EMAIL_TEMPLATES.ADDRESS_RECOVERY_REQUEST,
      order
    });
  }

  async retryEmail(emailLogId) {
    const emailLog = await EmailLog.findById(emailLogId).populate('orderId');
    if (!emailLog) {
      throw new Error('Email log record not found');
    }

    emailLog.retryCount += 1;
    await emailLog.save();

    // Resend using the stored template logic
    if (emailLog.orderId) {
      if (emailLog.templateType === EMAIL_TEMPLATES.PAYMENT_SUCCESS) {
        return this.sendOrderConfirmation(emailLog.orderId);
      }
      if (emailLog.templateType === EMAIL_TEMPLATES.ADMIN_NEW_ORDER_ALERT) {
        return this.sendAdminNewOrderAlert(emailLog.orderId);
      }
      if (emailLog.templateType === EMAIL_TEMPLATES.ORDER_STATUS_UPDATE) {
        return this.sendOrderStatusUpdate(emailLog.orderId);
      }
    }

    return emailLog;
  }
}

export default new BrevoService();
