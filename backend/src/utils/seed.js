import dotenv from 'dotenv';
dotenv.config();

import { connectDB, closeDB } from '../config/db.js';
import Product from '../models/Product.js';
import AdminUser from '../models/AdminUser.js';
import Setting from '../models/Setting.js';
import bcrypt from 'bcryptjs';
import { DEFAULT_PRODUCT, ADMIN_ROLES, PRODUCT_CATEGORIES } from '../config/constants.js';

export const seedDatabase = async () => {
  console.log('[Seed] Seeding database...');

  // 1. Seed or update Product
  let product = await Product.findOne({ slug: DEFAULT_PRODUCT.slug });
  if (!product) {
    product = await Product.findOne({ isActive: true });
  }
  const productData = {
    name: 'Maha Sudarshana Yaagam',
    slug: DEFAULT_PRODUCT.slug,
    sku: 'SST-MSY-2026',
    category: PRODUCT_CATEGORIES.YAAGAM,
    tamilTitle: 'மஹா சுதர்சன யாகம்',
    description: 'Register your Sankalpam for the Maha Sudarshana Yaagam, a sacred Vedic fire ritual to Lord Sudarshana, the divine discus of Lord Maha Vishnu, performed by Sri Sankara TV in Tirupathi on the holy day of Vaikunta Ekadesi. Every registered devotee receives a special Sankalpam box of eight sacred items, dispatched by post to the registered address after the Yaagam.',
    priceInPaise: 250000, // ₹2,500.00
    currency: 'INR',
    minQuantity: 1,
    maxQuantity: 20,
    isActive: true,
    eventDate: new Date('2026-12-20T00:00:00+05:30'),
    eventLocation: 'Tirupathi',
    imageUrl: '/Luxury Maroon Murugan Pooja Kit.png',
    contents: [
      { qty: '1×', title: 'Lord Sudarshana & Maha Vishnu Keepsake Idol', description: 'Sacred keepsake idol for your home pooja altar.' },
      { qty: '3×', title: 'Sanctified Brass Prasadam Containers', description: 'Containers with holy offerings blessed during the Yaagam.' },
      { qty: '1×', title: 'Sacred Raksha Thread', description: 'Infused with the protective vibrations of the Sudarshana Maha Mantra.' },
      { qty: '1×', title: 'Sacred Vaikunta Angavastram / Pattu Vastram', description: 'Blessed silk vastram sanctified at the altar.' },
      { qty: '1×', title: 'Authentication Certificate', description: 'Issued by Sri Sankara TV packed inside your box.' }
    ],
    temples: [
      { ta: 'திருப்பதி', en: 'Tirupathi', where: 'Andhra Pradesh', isFinal: true, flag: 'Maha Yaagam · 20 December' }
    ],
    certificateConfig: {
      authority: 'Sri Sankara TV',
      title: 'Authentication Certificate',
      subtitle: 'Maha Sudarshana Yaagam 2026',
      sealText: 'ஓம்',
      caption: 'Illustration of the certificate. Final design may differ.',
      verificationPoints: [
        'Sanctified items blessed at Tirupathi',
        'Box sanctified at the grand Maha Sudarshana Yaagam at Tirupathi on 20 December',
        'Certificate issued by Sri Sankara TV, packed inside your box'
      ]
    },
    insideBoxConfig: {
      eyebrow: 'Inside the box',
      title: '',
      description: 'Everything is packed as one box and sanctified for the divine Maha Sudarshana Yaagam in Tirupathi on 20 December 2026.'
    },
    contactConfig: {
      title: 'Contact Sri Sankara TV',
      tamilTitle: 'தொடர்புக்கு / உதவிக்கு',
      description: 'For any queries regarding the sacred Maha Sudarshana Yaagam Pooja Box, booking assistance, temple travels, or delivery inquiries, our devotional care team is available to assist you.',
      phone1: '95917 47001',
      phone2: '95917 47002',
      email: 'Srisankaratvshop@gmail.com',
      whatsapp: '95917 47001',
      timings: 'Monday – Saturday: 9:00 AM – 8:00 PM IST',
      address: 'Sri Sankara TV Devotional Support Desk'
    }
  };

  if (!product) {
    product = new Product(productData);
    await product.save();
    console.log('[Seed] Created default Maha Sudarshana Yaagam product.');
  } else {
    product.name = productData.name;
    product.tamilTitle = productData.tamilTitle;
    product.description = productData.description;
    product.eventDate = productData.eventDate;
    product.eventLocation = productData.eventLocation;
    if (!product.category) {
      product.category = PRODUCT_CATEGORIES.YAAGAM;
    }
    if (!product.sku) {
      product.sku = productData.sku;
    }
    if (product.certificateConfig) {
      product.certificateConfig.subtitle = productData.certificateConfig.subtitle;
      product.certificateConfig.verificationPoints = productData.certificateConfig.verificationPoints;
    }
    if (product.insideBoxConfig) {
      product.insideBoxConfig.description = productData.insideBoxConfig.description;
    }
    if (product.contactConfig) {
      product.contactConfig.description = productData.contactConfig.description;
    }
    await product.save();
    console.log('[Seed] Updated existing product to Maha Sudarshana Yaagam.');
  }

  // 1b. Seed Book Series: 1000 Namangal 1000 Kathaigal (Volumes 1-6 + Complete Set Bundle)
  // Idempotent: creates only if slug does not exist so admin edits are never overwritten.
  const bookProducts = [
    {
      name: '1000 Namangal 1000 Kathaigal – Volume 1',
      slug: 'book-vol-1',
      sku: 'SST-1000N-V1',
      category: PRODUCT_CATEGORIES.BOOKS,
      tamilTitle: '1000 நாமங்கள் 1000 கதைகள் – பாகம் 1',
      description: 'The opening volume of the series, where the journey through the sacred names and their stories begins.',
      priceInPaise: 35000,
      deliveryChargeInPaise: 5000,
      currency: 'INR',
      minQuantity: 1,
      maxQuantity: 99,
      sortOrder: 1,
      isActive: true,
      imageUrl: '/books/Book 01.png',
      metadata: {
        volume: 1,
        series: '1000 Namangal 1000 Kathaigal',
        subtitle: 'Vishnu Sahasranamam',
        author: 'Dr. U. Ve. Venkatesh',
        language: 'Tamil',
        publisher: 'Sri Sankara TV',
        isBundle: false,
        featured: false
      }
    },
    {
      name: '1000 Namangal 1000 Kathaigal – Volume 2',
      slug: 'book-vol-2',
      sku: 'SST-1000N-V2',
      category: PRODUCT_CATEGORIES.BOOKS,
      tamilTitle: '1000 நாமங்கள் 1000 கதைகள் – பாகம் 2',
      description: 'The journey continues with more divine names and the mythological stories associated with them.',
      priceInPaise: 35000,
      deliveryChargeInPaise: 5000,
      currency: 'INR',
      minQuantity: 1,
      maxQuantity: 99,
      sortOrder: 2,
      isActive: true,
      imageUrl: '/books/Book 02.png',
      metadata: {
        volume: 2,
        series: '1000 Namangal 1000 Kathaigal',
        subtitle: 'Vishnu Sahasranamam',
        author: 'Dr. U. Ve. Venkatesh',
        language: 'Tamil',
        publisher: 'Sri Sankara TV',
        isBundle: false,
        featured: false
      }
    },
    {
      name: '1000 Namangal 1000 Kathaigal – Volume 3',
      slug: 'book-vol-3',
      sku: 'SST-1000N-V3',
      category: PRODUCT_CATEGORIES.BOOKS,
      tamilTitle: '1000 நாமங்கள் 1000 கதைகள் – பாகம் 3',
      description: 'Further names of the Sahasranamam, each paired with a story told in simple, engaging Tamil.',
      priceInPaise: 35000,
      deliveryChargeInPaise: 5000,
      currency: 'INR',
      minQuantity: 1,
      maxQuantity: 99,
      sortOrder: 3,
      isActive: true,
      imageUrl: '/books/Book 03.png',
      metadata: {
        volume: 3,
        series: '1000 Namangal 1000 Kathaigal',
        subtitle: 'Vishnu Sahasranamam',
        author: 'Dr. U. Ve. Venkatesh',
        language: 'Tamil',
        publisher: 'Sri Sankara TV',
        isBundle: false,
        featured: false
      }
    },
    {
      name: '1000 Namangal 1000 Kathaigal – Volume 4',
      slug: 'book-vol-4',
      sku: 'SST-1000N-V4',
      category: PRODUCT_CATEGORIES.BOOKS,
      tamilTitle: '1000 நாமங்கள் 1000 கதைகள் – பாகம் 4',
      description: 'The midpoint of the series: more sacred names and the timeless stories behind them.',
      priceInPaise: 35000,
      deliveryChargeInPaise: 5000,
      currency: 'INR',
      minQuantity: 1,
      maxQuantity: 99,
      sortOrder: 4,
      isActive: true,
      imageUrl: '/books/Book 04.png',
      metadata: {
        volume: 4,
        series: '1000 Namangal 1000 Kathaigal',
        subtitle: 'Vishnu Sahasranamam',
        author: 'Dr. U. Ve. Venkatesh',
        language: 'Tamil',
        publisher: 'Sri Sankara TV',
        isBundle: false,
        featured: false
      }
    },
    {
      name: '1000 Namangal 1000 Kathaigal – Volume 5',
      slug: 'book-vol-5',
      sku: 'SST-1000N-V5',
      category: PRODUCT_CATEGORIES.BOOKS,
      tamilTitle: '1000 நாமங்கள் 1000 கதைகள் – பாகம் 5',
      description: 'Divine names and their stories for devotional reading at home and with family.',
      priceInPaise: 35000,
      deliveryChargeInPaise: 5000,
      currency: 'INR',
      minQuantity: 1,
      maxQuantity: 99,
      sortOrder: 5,
      isActive: true,
      imageUrl: '/books/Book 05.png',
      metadata: {
        volume: 5,
        series: '1000 Namangal 1000 Kathaigal',
        subtitle: 'Vishnu Sahasranamam',
        author: 'Dr. U. Ve. Venkatesh',
        language: 'Tamil',
        publisher: 'Sri Sankara TV',
        isBundle: false,
        featured: false
      }
    },
    {
      name: '1000 Namangal 1000 Kathaigal – Volume 6',
      slug: 'book-vol-6',
      sku: 'SST-1000N-V6',
      category: PRODUCT_CATEGORIES.BOOKS,
      tamilTitle: '1000 நாமங்கள் 1000 கதைகள் – பாகம் 6',
      description: 'The latest release in the series: the newest collection of sacred names and their stories.',
      priceInPaise: 35000,
      deliveryChargeInPaise: 5000,
      currency: 'INR',
      minQuantity: 1,
      maxQuantity: 99,
      sortOrder: 6,
      isActive: true,
      imageUrl: '/books/Book 06.png',
      metadata: {
        volume: 6,
        series: '1000 Namangal 1000 Kathaigal',
        subtitle: 'Vishnu Sahasranamam',
        author: 'Dr. U. Ve. Venkatesh',
        language: 'Tamil',
        publisher: 'Sri Sankara TV',
        isBundle: false,
        featured: true,
        badge: 'Latest Release',
        longDescription: [
          'Volume 6 is the latest release in the 1000 Namangal 1000 Kathaigal series by Dr. U. Ve. Venkatesh, continuing the journey through the sacred names of the Vishnu Sahasranamam and the fascinating stories behind them.',
          'Written in simple, engaging Tamil, it blends Bhakti, Jnana and Itihasa, so readers of every generation can understand the meaning of each divine name and enjoy the story it carries.'
        ],
        highlights: [
          'The newest volume in the series',
          'Divine names explained with their associated stories',
          'Simple and engaging Tamil for all ages',
          'A meaningful book for family reading and gifting'
        ],
        specs: [
          { label: 'Language', value: 'Tamil' },
          { label: 'Author', value: 'Dr. U. Ve. Venkatesh' },
          { label: 'Publisher', value: 'Sri Sankara TV' },
          { label: 'Series', value: 'Volume 6' }
        ]
      }
    },
    {
      name: 'Complete Collection – Volumes 1 to 6',
      slug: 'book-bundle-all-6',
      sku: 'SST-1000N-SET6',
      category: PRODUCT_CATEGORIES.BOOKS,
      tamilTitle: '1000 நாமங்கள் 1000 கதைகள் – முழு தொகுப்பு (பாகங்கள் 1–6)',
      description: 'Own the entire six-volume Tamil spiritual collection of 1000 Namangal 1000 Kathaigal with free delivery across India.',
      priceInPaise: 210000,
      deliveryChargeInPaise: 0,
      currency: 'INR',
      minQuantity: 1,
      maxQuantity: 20,
      sortOrder: 7,
      isActive: true,
      imageUrl: '/books/Book 06.png',
      metadata: {
        series: '1000 Namangal 1000 Kathaigal',
        subtitle: 'Vishnu Sahasranamam',
        author: 'Dr. U. Ve. Venkatesh',
        language: 'Tamil',
        publisher: 'Sri Sankara TV',
        isBundle: true,
        featured: false,
        badge: 'Free Delivery'
      }
    }
  ];

  for (const book of bookProducts) {
    const existingBook = await Product.findOne({ slug: book.slug });
    if (!existingBook) {
      await Product.create(book);
      console.log(`[Seed] Created book product: ${book.sku}`);
    }
  }

  // 2. Seed initial Super Admin
  const adminEmail = (process.env.INITIAL_ADMIN_EMAIL || 'admin@srisankaratv.com').toLowerCase().trim();
  const adminPassword = process.env.INITIAL_ADMIN_PASSWORD || 'SankaraAdmin2026!';
  const adminName = process.env.INITIAL_ADMIN_NAME || 'Super Admin';

  let adminUser = await AdminUser.findOne({ email: adminEmail });
  if (!adminUser) {
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(adminPassword, salt);

    adminUser = new AdminUser({
      name: adminName,
      email: adminEmail,
      passwordHash,
      role: ADMIN_ROLES.SUPER_ADMIN,
      isActive: true
    });
    await adminUser.save();
    console.log(`[Seed] Created initial Super Admin: ${adminEmail}`);
  } else {
    console.log(`[Seed] Super Admin user ${adminEmail} already exists.`);
  }

  // 3. Seed default Settings
  const defaultSettings = [
    { key: 'countdown_target_date', value: '2026-12-20T00:00:00+05:30', category: 'EVENT', description: 'Countdown target date in ISO format', isPublic: true },
    { key: 'order_desk_whatsapp', value: '919840000000', category: 'CONTACT', description: 'WhatsApp order desk number with country code', isPublic: true },
    { key: 'support_phone', value: '+91 44 2498 0000', category: 'CONTACT', description: 'Support helpline phone number', isPublic: true },
    { key: 'support_email', value: 'orders@srisankaratv.com', category: 'CONTACT', description: 'Customer support email address', isPublic: true }
  ];

  for (const s of defaultSettings) {
    const exists = await Setting.findOne({ key: s.key });
    if (!exists) {
      await Setting.create(s);
      console.log(`[Seed] Created setting: ${s.key}`);
    } else if (s.key === 'countdown_target_date' && exists.value === '2026-11-15T00:00:00+05:30') {
      exists.value = s.value;
      await exists.save();
      console.log(`[Seed] Updated setting: ${s.key} to ${s.value}`);
    }
  }

  console.log('[Seed] Database seeding completed successfully.');
};

// If run directly via command line
if (process.argv[1]?.endsWith('seed.js')) {
  (async () => {
    try {
      await connectDB();
      await seedDatabase();
      await closeDB();
      process.exit(0);
    } catch (err) {
      console.error('[Seed] Error during seeding:', err);
      process.exit(1);
    }
  })();
}
