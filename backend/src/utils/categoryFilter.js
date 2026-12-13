import { PRODUCT_CATEGORIES, VALID_PRODUCT_CATEGORIES } from '../config/constants.js';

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
 * Returns a MongoDB filter object `{ category: <val> }` or `{}` for all.
 */
export const buildCategoryQuery = (raw) => {
  const category = normalizeCategoryFilter(raw);
  return category ? { category } : {};
};
