import { PRODUCT_CATEGORIES, VALID_PRODUCT_CATEGORIES } from '../config/constants.js';

// Orders before 20 Nov 2026 (IST) belong to Sathru Samhara Maha Yagam (Pooja Box)
export const POOJA_BOX_CUTOFF_DATE = new Date('2026-11-20T00:00:00.000+05:30');

/**
 * Normalizes and validates a `category` query parameter.
 * Returns null when omitted or set to "all" (meaning no filter).
 * Throws an Error with statusCode=400 if an unknown category is passed.
 */
export const normalizeCategoryFilter = (raw) => {
  if (raw === undefined || raw === null) return null;
  const val = String(raw).trim().toLowerCase();
  if (!val || val === PRODUCT_CATEGORIES.ALL) return null;
  if (!VALID_PRODUCT_CATEGORIES.includes(val)) {
    const err = new Error(
      `Invalid category "${raw}". Allowed values: ${PRODUCT_CATEGORIES.ALL}, ${VALID_PRODUCT_CATEGORIES.join(', ')}`
    );
    err.statusCode = 400;
    throw err;
  }
  return val;
};

/**
 * MongoDB query for Order documents (purely query-level, zero DB writes):
 * - books: category === 'books'
 * - pooja_box: explicit pooja_box, Sathru Samhara Maha Yagam, or non-book orders created before Nov 20, 2026
 * - yaagam: non-book/non-pooja_box orders from Nov 20, 2026 onwards (Maha Sudarshana Yaagam)
 */
export const buildOrderCategoryQuery = (raw, { includeManualTests = false } = {}) => {
  const category = normalizeCategoryFilter(raw);
  const manualFilter = includeManualTests ? {} : { 'addressRecovery.isManualTestEntry': { $ne: true } };
  if (!category) return { ...manualFilter };

  if (category === PRODUCT_CATEGORIES.BOOKS) {
    return { category: PRODUCT_CATEGORIES.BOOKS, ...manualFilter };
  }

  if (category === PRODUCT_CATEGORIES.POOJA_BOX) {
    return {
      ...manualFilter,
      $or: [
        { category: PRODUCT_CATEGORIES.POOJA_BOX },
        { productName: /sathru samhara/i },
        {
          category: { $ne: PRODUCT_CATEGORIES.BOOKS },
          createdAt: { $lt: POOJA_BOX_CUTOFF_DATE }
        }
      ]
    };
  }

  // YAAGAM (Maha Sudarshana Yaagam: from Nov 20, 2026 onwards)
  return {
    ...manualFilter,
    category: { $nin: [PRODUCT_CATEGORIES.BOOKS, PRODUCT_CATEGORIES.POOJA_BOX] },
    productName: { $not: /sathru samhara/i },
    createdAt: { $gte: POOJA_BOX_CUTOFF_DATE }
  };
};

/**
 * MongoDB query for Payment documents (purely query-level, zero DB writes).
 */
export const buildPaymentCategoryQuery = (raw) => {
  const category = normalizeCategoryFilter(raw);
  if (!category) return {};

  if (category === PRODUCT_CATEGORIES.BOOKS) {
    return { category: PRODUCT_CATEGORIES.BOOKS };
  }

  if (category === PRODUCT_CATEGORIES.POOJA_BOX) {
    return {
      $or: [
        { category: PRODUCT_CATEGORIES.POOJA_BOX },
        {
          category: { $ne: PRODUCT_CATEGORIES.BOOKS },
          createdAt: { $lt: POOJA_BOX_CUTOFF_DATE }
        }
      ]
    };
  }

  return {
    category: { $nin: [PRODUCT_CATEGORIES.BOOKS, PRODUCT_CATEGORIES.POOJA_BOX] },
    createdAt: { $gte: POOJA_BOX_CUTOFF_DATE }
  };
};

/**
 * MongoDB query for Product documents.
 */
export const buildProductCategoryQuery = (raw) => {
  const category = normalizeCategoryFilter(raw);
  if (!category) return {};

  if (category === PRODUCT_CATEGORIES.YAAGAM) {
    return {
      $or: [
        { category: PRODUCT_CATEGORIES.YAAGAM },
        { category: { $exists: false } },
        { category: null }
      ]
    };
  }

  return { category };
};

export const buildCategoryQuery = buildOrderCategoryQuery;
