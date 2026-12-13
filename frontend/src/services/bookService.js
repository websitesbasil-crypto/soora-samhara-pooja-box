import { api } from './apiClient';

export const bookService = {
  getBooks: async () => api.get('/products?category=books'),
  createCartOrder: async (payload) => api.post('/orders/cart', payload)
};
