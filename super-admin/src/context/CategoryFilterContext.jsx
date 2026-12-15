import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

const CategoryFilterContext = createContext(null);
const STORAGE_KEY = 'sri_sankara_admin_category';

export const CATEGORY_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'pooja_box', label: 'Pooja Box' },
  { value: 'yaagam', label: 'Yaagam' },
  { value: 'books', label: 'Books' }
];

const VALID_VALUES = new Set(CATEGORY_OPTIONS.map((o) => o.value));

const getInitialCategory = () => {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('category')?.toLowerCase();
    if (fromUrl && VALID_VALUES.has(fromUrl)) return fromUrl;
    const saved = localStorage.getItem(STORAGE_KEY)?.toLowerCase();
    if (saved && VALID_VALUES.has(saved)) return saved;
  } catch {
    // ignore
  }
  return 'all';
};

export const CategoryFilterProvider = ({ children }) => {
  const [activeCategory, setActiveCategoryState] = useState(getInitialCategory);

  const setCategory = useCallback((next) => {
    const normalized = VALID_VALUES.has(next) ? next : 'all';
    setActiveCategoryState(normalized);
    try {
      localStorage.setItem(STORAGE_KEY, normalized);
      const url = new URL(window.location.href);
      if (normalized === 'all') {
        url.searchParams.delete('category');
      } else {
        url.searchParams.set('category', normalized);
      }
      window.history.replaceState({}, '', url.toString());
    } catch {
      // ignore
    }
  }, []);

  const value = useMemo(() => {
    const option = CATEGORY_OPTIONS.find((o) => o.value === activeCategory) || CATEGORY_OPTIONS[0];
    return {
      activeCategory,
      setCategory,
      categoryLabel: option.label,
      isFiltered: activeCategory !== 'all',
      CATEGORY_OPTIONS
    };
  }, [activeCategory, setCategory]);

  return (
    <CategoryFilterContext.Provider value={value}>
      {children}
    </CategoryFilterContext.Provider>
  );
};

export const useCategoryFilter = () => {
  const ctx = useContext(CategoryFilterContext);
  if (!ctx) {
    throw new Error('useCategoryFilter must be used inside CategoryFilterProvider');
  }
  return ctx;
};
