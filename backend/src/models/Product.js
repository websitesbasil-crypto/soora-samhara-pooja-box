import mongoose from 'mongoose';
import { PRODUCT_CATEGORIES, VALID_PRODUCT_CATEGORIES } from '../config/constants.js';

const ProductContentSchema = new mongoose.Schema({
  qty: { type: String, default: '1×' },
  title: { type: String, default: '' },
  description: { type: String, default: '' }
}, { _id: false });

const TempleSchema = new mongoose.Schema({
  ta: { type: String, default: '' },
  en: { type: String, default: '' },
  where: { type: String, default: '' },
  isFinal: { type: Boolean, default: false },
  flag: { type: String, default: null }
}, { _id: false });

const ProductSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  sku: { type: String, trim: true, uppercase: true, sparse: true, index: true },
  category: {
    type: String,
    enum: VALID_PRODUCT_CATEGORIES,
    default: PRODUCT_CATEGORIES.YAAGAM,
    index: true
  },
  tamilTitle: { type: String, default: 'மஹா சுதர்சன யாகம்' },
  description: { type: String, required: true },
  priceInPaise: { type: Number, required: true, min: 0 }, // e.g. 250000 = ₹2,500.00
  mrpInPaise: { type: Number, default: null, min: 0 },
  deliveryChargeInPaise: { type: Number, default: 0, min: 0 },
  currency: { type: String, default: 'INR', uppercase: true },
  minQuantity: { type: Number, default: 1, min: 1 },
  maxQuantity: { type: Number, default: 20, max: 100 },
  sortOrder: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true, index: true },
  stockCapacity: { type: Number, default: null }, // null = unlimited
  reservedCount: { type: Number, default: 0 },
  eventDate: { type: Date, default: new Date('2026-12-20T00:00:00+05:30') },
  eventLocation: { type: String, default: 'Tirupathi' },
  imageUrl: { type: String, default: '/hero-product-kit.png' },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  contents: [ProductContentSchema],
  insideBoxConfig: {
    eyebrow: { type: String, default: 'Inside the box' },
    title: { type: String, default: '' },
    description: {
      type: String,
      default: 'Everything is packed as one box and sanctified for the divine Maha Sudarshana Yaagam in Tirupathi on 20 December 2026.'
    }
  },
  temples: [TempleSchema],
  certificateConfig: {
    authority: { type: String, default: 'Sri Sankara TV' },
    title: { type: String, default: 'Authentication Certificate' },
    subtitle: { type: String, default: 'Maha Sudarshana Yaagam 2026' },
    sealText: { type: String, default: 'ஓம்' },
    caption: { type: String, default: 'Illustration of the certificate. Final design may differ.' },
    verificationPoints: {
      type: [String],
      default: [
        'Sanctified items blessed at Tirupathi',
        'Box sanctified at the grand Maha Sudarshana Yaagam at Tirupathi on 20 December',
        'Certificate issued by Sri Sankara TV, packed inside your box'
      ]
    }
  },
  contactConfig: {
    title: { type: String, default: 'Contact Sri Sankara TV' },
    tamilTitle: { type: String, default: 'தொடர்புக்கு / உதவிக்கு' },
    description: {
      type: String,
      default: 'For any queries regarding the sacred Maha Sudarshana Yaagam Pooja Box, booking assistance, temple travels, or delivery inquiries, our devotional care team is available to assist you.'
    },
    phone1: { type: String, default: '95917 47001' },
    phone2: { type: String, default: '95917 47002' },
    email: { type: String, default: 'Srisankaratvshop@gmail.com' },
    whatsapp: { type: String, default: '95917 47001' },
    timings: { type: String, default: 'Monday – Saturday: 9:00 AM – 8:00 PM IST' },
    address: { type: String, default: 'Sri Sankara TV Devotional Support Desk' }
  }
}, {
  timestamps: true
});

ProductSchema.virtual('priceInRupees').get(function () {
  return this.priceInPaise / 100;
});

export default mongoose.model('Product', ProductSchema);
