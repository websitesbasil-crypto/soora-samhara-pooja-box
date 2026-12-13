import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const BookCartContext = createContext(null);
const STORAGE_KEY = 'sri-sankara-tv-cart-v1';

const loadInitialCart = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((item) => item && item.sku && item.qty > 0) : [];
  } catch {
    return [];
  }
};

export const BookCartProvider = ({ children }) => {
  const [items, setItems] = useState(loadInitialCart);
  const [catalog, setCatalog] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // ignore storage errors
    }
  }, [items]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const registerCatalog = useCallback((books) => {
    if (Array.isArray(books)) {
      setCatalog(books);
    }
  }, []);

  const add = useCallback((book, qty = 1, { silent = false } = {}) => {
    if (!book || !book.sku) return;
    setItems((prev) => {
      const existing = prev.find((i) => i.sku === book.sku);
      if (existing) {
        return prev.map((i) =>
          i.sku === book.sku
            ? { ...i, qty: Math.min(99, i.qty + qty), snapshot: book }
            : i
        );
      }
      return [...prev, { sku: book.sku, slug: book.slug, qty, snapshot: book }];
    });
    if (!silent) {
      setToast({ title: book.name, qty, key: Date.now() });
    }
  }, []);

  const setQty = useCallback((sku, qty) => {
    setItems((prev) =>
      qty <= 0
        ? prev.filter((i) => i.sku !== sku)
        : prev.map((i) => (i.sku === sku ? { ...i, qty: Math.min(99, qty) } : i))
    );
  }, []);

  const remove = useCallback((sku) => {
    setItems((prev) => prev.filter((i) => i.sku !== sku));
  }, []);

  const clear = useCallback(() => {
    setItems([]);
  }, []);

  const buyNow = useCallback((book, qty = 1) => {
    add(book, qty, { silent: true });
    setIsOpen(true);
  }, [add]);

  const lines = useMemo(() => {
    return items
      .map((item) => {
        const live = catalog.find((b) => b.sku === item.sku || b.slug === item.slug) || item.snapshot;
        if (!live) return null;
        const unitPriceInRupees = (live.priceInPaise ?? 0) / 100;
        const deliveryInRupees = (live.deliveryChargeInPaise ?? 0) / 100;
        return {
          productId: live._id,
          sku: live.sku,
          slug: live.slug,
          title: live.name,
          imageUrl: live.imageUrl,
          qty: item.qty,
          unitPriceInRupees,
          deliveryInRupees,
          lineSubtotal: unitPriceInRupees * item.qty,
          lineDelivery: deliveryInRupees * item.qty,
          isBundle: Boolean(live.metadata?.isBundle)
        };
      })
      .filter(Boolean);
  }, [items, catalog]);

  const value = useMemo(() => {
    const count = lines.reduce((sum, l) => sum + l.qty, 0);
    const subtotal = lines.reduce((sum, l) => sum + l.lineSubtotal, 0);
    const delivery = lines.reduce((sum, l) => sum + l.lineDelivery, 0);
    const total = subtotal + delivery;

    return {
      items,
      lines,
      count,
      subtotal,
      delivery,
      total,
      isOpen,
      setIsOpen,
      toast,
      add,
      setQty,
      remove,
      clear,
      buyNow,
      registerCatalog
    };
  }, [items, lines, isOpen, toast, add, setQty, remove, clear, buyNow, registerCatalog]);

  return <BookCartContext.Provider value={value}>{children}</BookCartContext.Provider>;
};

export const useBookCart = () => {
  const ctx = useContext(BookCartContext);
  if (!ctx) {
    throw new Error('useBookCart must be used inside BookCartProvider');
  }
  return ctx;
};
