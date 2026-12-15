import Product from '../models/Product.js';
import AuditLog from '../models/AuditLog.js';
import { DEFAULT_PRODUCT, PRODUCT_CATEGORIES } from '../config/constants.js';
import { buildProductCategoryQuery, normalizeCategoryFilter } from '../utils/categoryFilter.js';

export const getPublicProductsByCategory = async (req, res) => {
  try {
    const categoryQuery = buildProductCategoryQuery(req.query.category);
    const products = await Product.find({ isActive: true, ...categoryQuery }).sort({ sortOrder: 1, createdAt: 1 });
    res.status(200).json({ success: true, data: products });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

export const getPublicProduct = async (req, res) => {
  try {
    // If ?category= is passed on GET /products, return the list of active products for that category
    if (!req.params.slug && req.query.category) {
      return getPublicProductsByCategory(req, res);
    }

    const slug = req.params.slug;
    let product = null;
    if (slug) {
      product = await Product.findOne({ slug, isActive: true });
    }
    if (!product) {
      product = await Product.findOne({ category: PRODUCT_CATEGORIES.YAAGAM, isActive: true })
        || await Product.findOne({ isActive: true });
    }
    if (!product) {
      // Return default configuration if not yet seeded
      return res.status(200).json({
        success: true,
        data: {
          name: DEFAULT_PRODUCT.name,
          slug: DEFAULT_PRODUCT.slug,
          category: PRODUCT_CATEGORIES.YAAGAM,
          tamilTitle: DEFAULT_PRODUCT.eventTamilTitle,
          description: 'Register your Sankalpam for the Maha Sudarshana Yaagam, a sacred Vedic fire ritual to Lord Sudarshana, the divine discus of Lord Maha Vishnu, performed by Sri Sankara TV in Tirupathi on the holy day of Vaikunta Ekadesi. Every registered devotee receives a special Sankalpam box of eight sacred items, dispatched by post to the registered address after the Yaagam.',
          priceInPaise: DEFAULT_PRODUCT.priceInPaise,
          priceInRupees: DEFAULT_PRODUCT.priceInPaise / 100,
          currency: DEFAULT_PRODUCT.currency,
          eventDate: DEFAULT_PRODUCT.eventDate,
          eventLocation: DEFAULT_PRODUCT.eventLocation,
          minQuantity: 1,
          maxQuantity: 20,
          insideBoxConfig: DEFAULT_PRODUCT.insideBoxConfig,
          contactConfig: DEFAULT_PRODUCT.contactConfig
        }
      });
    }

    res.status(200).json({
      success: true,
      data: product
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

export const getAdminProducts = async (req, res) => {
  try {
    const categoryQuery = buildProductCategoryQuery(req.query.category);
    const products = await Product.find(categoryQuery).sort({ sortOrder: 1, createdAt: -1 });
    res.status(200).json({ success: true, data: products });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

export const updateProduct = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      name,
      tamilTitle,
      description,
      priceInPaise,
      deliveryChargeInPaise,
      mrpInPaise,
      imageUrl,
      category,
      isActive,
      eventDate,
      eventLocation,
      stockCapacity,
      certificateConfig,
      contactConfig,
      insideBoxConfig,
      metadata
    } = req.body;

    const product = await Product.findById(id);
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    const previousData = product.toObject();

    if (name !== undefined) product.name = name;
    if (tamilTitle !== undefined) product.tamilTitle = tamilTitle;
    if (description !== undefined) product.description = description;
    if (priceInPaise !== undefined) {
      const parsedPrice = Number(priceInPaise);
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        return res.status(400).json({ success: false, message: 'Invalid priceInPaise' });
      }
      product.priceInPaise = Math.round(parsedPrice);
    }
    if (deliveryChargeInPaise !== undefined) {
      const parsedDelivery = Number(deliveryChargeInPaise);
      if (!Number.isFinite(parsedDelivery) || parsedDelivery < 0) {
        return res.status(400).json({ success: false, message: 'Invalid deliveryChargeInPaise' });
      }
      product.deliveryChargeInPaise = Math.round(parsedDelivery);
    }
    if (mrpInPaise !== undefined) {
      product.mrpInPaise = mrpInPaise === null || mrpInPaise === '' ? null : Math.round(Number(mrpInPaise));
    }
    if (imageUrl !== undefined) product.imageUrl = imageUrl;
    if (category !== undefined) {
      const normalized = normalizeCategoryFilter(category);
      if (!normalized) {
        return res.status(400).json({ success: false, message: 'Valid category is required' });
      }
      product.category = normalized;
    }
    if (isActive !== undefined) product.isActive = Boolean(isActive);
    if (eventDate) product.eventDate = new Date(eventDate);
    if (eventLocation !== undefined) product.eventLocation = eventLocation;
    if (stockCapacity !== undefined) product.stockCapacity = stockCapacity;
    if (insideBoxConfig) {
      product.insideBoxConfig = { ...(product.insideBoxConfig?.toObject?.() || product.insideBoxConfig), ...insideBoxConfig };
      product.markModified('insideBoxConfig');
    }
    if (certificateConfig) {
      product.certificateConfig = { ...(product.certificateConfig?.toObject?.() || product.certificateConfig), ...certificateConfig };
      product.markModified('certificateConfig');
    }
    if (contactConfig) {
      product.contactConfig = { ...(product.contactConfig?.toObject?.() || product.contactConfig), ...contactConfig };
      product.markModified('contactConfig');
    }
    if (metadata && typeof metadata === 'object') {
      product.metadata = { ...(product.metadata || {}), ...metadata };
      product.markModified('metadata');
    }

    await product.save();

    // Audit log
    await AuditLog.create({
      adminUserId: req.adminUser._id,
      adminEmail: req.adminUser.email,
      action: 'UPDATE_PRODUCT',
      resourceType: 'PRODUCT',
      resourceId: product._id.toString(),
      changes: { previous: previousData, updated: product.toObject() },
      ipAddress: req.ip,
      userAgent: req.headers['user-agent']
    });

    res.status(200).json({
      success: true,
      message: 'Product updated successfully',
      data: product
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
