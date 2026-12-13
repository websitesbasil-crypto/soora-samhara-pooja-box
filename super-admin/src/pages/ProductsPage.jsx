import React, { useState, useEffect } from 'react';
import { adminService } from '../services/adminService';
import { useCategoryFilter } from '../context/CategoryFilterContext';
import Button from '../components/atoms/Button';
import FormField from '../components/molecules/FormField';
import { Save, Package } from 'lucide-react';

export const ProductsPage = () => {
  const { activeCategory, categoryLabel, isFiltered } = useCategoryFilter();
  const [products, setProducts] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [priceInRupees, setPriceInRupees] = useState(0);
  const [deliveryInRupees, setDeliveryInRupees] = useState(0);

  const selectProduct = (prod) => {
    setSelectedId(prod._id);
    setProduct(prod);
    setPriceInRupees((prod.priceInPaise || 0) / 100);
    setDeliveryInRupees((prod.deliveryChargeInPaise || 0) / 100);
    setMessage('');
  };

  const fetchProducts = async () => {
    try {
      setLoading(true);
      const res = await adminService.getProducts(activeCategory);
      const list = Array.isArray(res?.data) ? res.data : [];
      setProducts(list);
      if (list.length > 0) {
        selectProduct(list[0]);
      } else {
        setSelectedId(null);
        setProduct(null);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProducts();
  }, [activeCategory]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!product) return;

    setSaving(true);
    setMessage('');
    try {
      const updatedPaise = Math.round(Number(priceInRupees) * 100);
      const updatedDeliveryPaise = Math.round(Number(deliveryInRupees || 0) * 100);
      const res = await adminService.updateProduct(product._id, {
        name: product.name,
        tamilTitle: product.tamilTitle,
        description: product.description,
        priceInPaise: updatedPaise,
        deliveryChargeInPaise: updatedDeliveryPaise,
        imageUrl: product.imageUrl,
        isActive: product.isActive,
        eventLocation: product.eventLocation,
        eventDate: product.eventDate
      });

      if (res.success && res.data) {
        setMessage('Product settings saved successfully.');
        setProduct(res.data);
        setProducts((prev) => prev.map((p) => (p._id === res.data._id ? res.data : p)));
      }
    } catch (err) {
      alert('Error updating product: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div style={{ padding: 40, textAlign: 'center' }}>Loading product configuration...</div>;

  return (
    <div>
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ fontFamily: 'var(--font-display)', color: '#4A0F1B', fontSize: '1.85rem', display: 'flex', alignItems: 'center', gap: 10 }}>
          Product Catalog & Pricing
          {isFiltered && (
            <span style={{ fontSize: '0.78rem', fontFamily: 'inherit', fontWeight: 700, padding: '4px 10px', borderRadius: 999, background: '#4A0F1B', color: '#FFFFFF' }}>
              {categoryLabel}
            </span>
          )}
        </h1>
        <p style={{ color: '#64748B', fontSize: '0.9rem', marginTop: 4 }}>
          Manage pricing, delivery fees, cover images, and availability for every SKU in the selected category.
        </p>
      </div>

      {message && (
        <div style={{ padding: 12, background: '#DCFCE7', color: '#166534', borderRadius: 6, marginBottom: 20 }}>
          {message}
        </div>
      )}

      {products.length === 0 ? (
        <div className="admin-card" style={{ textAlign: 'center', padding: 48, color: '#64748B' }}>
          <Package size={36} style={{ opacity: 0.35, marginBottom: 10 }} />
          <p style={{ margin: 0, fontWeight: 600, color: '#1E293B' }}>
            No products found in {categoryLabel}.
          </p>
          <p style={{ margin: '6px 0 0', fontSize: '0.88rem' }}>
            Products added to this category will appear here automatically.
          </p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(240px, 320px) minmax(0, 1fr)', gap: 20, alignItems: 'start' }}>
          {/* Product Selector List */}
          <div className="admin-card" style={{ padding: 12, display: 'grid', gap: 8 }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.06em', padding: '4px 8px' }}>
              {products.length} {products.length === 1 ? 'Product' : 'Products'}
            </div>
            {products.map((p) => {
              const active = p._id === selectedId;
              return (
                <button
                  key={p._id}
                  type="button"
                  onClick={() => selectProduct(p)}
                  style={{
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: active ? '1.5px solid #4A0F1B' : '1px solid #E2E8F0',
                    background: active ? '#FDF2F4' : '#FFFFFF',
                    cursor: 'pointer',
                    display: 'grid',
                    gap: 3
                  }}
                >
                  <strong style={{ fontSize: '0.86rem', color: '#1E293B', lineHeight: 1.3 }}>
                    {p.name}
                  </strong>
                  <span style={{ fontSize: '0.76rem', color: '#64748B' }}>
                    {(p.category || 'yaagam').toUpperCase()} · ₹{((p.priceInPaise || 0) / 100).toLocaleString('en-IN')}
                    {p.sku ? ` · ${p.sku}` : ''}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Selected Product Editor */}
          {product && (
            <form onSubmit={handleSubmit} className="admin-card">
              <div style={{ display: 'grid', gap: 16 }}>
                <FormField
                  id="prod-name"
                  label="Product Title"
                  value={product.name}
                  onChange={(e) => setProduct({ ...product, name: e.target.value })}
                  required
                />

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>
                  <div>
                    <label htmlFor="prod-price" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#475569', marginBottom: 4 }}>
                      Unit Price (INR ₹)
                    </label>
                    <input
                      id="prod-price"
                      type="number"
                      min="0"
                      step="1"
                      value={priceInRupees}
                      onChange={(e) => setPriceInRupees(e.target.value)}
                      className="admin-input"
                      style={{ width: '100%' }}
                      required
                    />
                  </div>

                  <div>
                    <label htmlFor="prod-delivery" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#475569', marginBottom: 4 }}>
                      Delivery Fee (INR ₹)
                    </label>
                    <input
                      id="prod-delivery"
                      type="number"
                      min="0"
                      step="1"
                      value={deliveryInRupees}
                      onChange={(e) => setDeliveryInRupees(e.target.value)}
                      className="admin-input"
                      style={{ width: '100%' }}
                    />
                  </div>

                  <div>
                    <label htmlFor="prod-status" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#475569', marginBottom: 4 }}>
                      Sales Status
                    </label>
                    <select
                      id="prod-status"
                      value={product.isActive ? 'active' : 'inactive'}
                      onChange={(e) => setProduct({ ...product, isActive: e.target.value === 'active' })}
                      className="admin-select"
                      style={{ width: '100%' }}
                    >
                      <option value="active">Active</option>
                      <option value="inactive">Disabled</option>
                    </select>
                  </div>
                </div>

                <FormField
                  id="prod-image"
                  label="Cover / Product Image URL"
                  value={product.imageUrl || ''}
                  onChange={(e) => setProduct({ ...product, imageUrl: e.target.value })}
                />

                <FormField
                  id="prod-desc"
                  label="Product Description"
                  as="textarea"
                  rows={4}
                  value={product.description}
                  onChange={(e) => setProduct({ ...product, description: e.target.value })}
                  required
                />

                {product.category === 'yaagam' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                    <FormField
                      id="event-location"
                      label="Event Destination"
                      value={product.eventLocation || ''}
                      onChange={(e) => setProduct({ ...product, eventLocation: e.target.value })}
                    />

                    <div>
                      <label htmlFor="event-date" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#475569', marginBottom: 4 }}>
                        Event Date
                      </label>
                      <input
                        id="event-date"
                        type="date"
                        value={
                          product.eventDate && !Number.isNaN(new Date(product.eventDate).getTime())
                            ? new Date(product.eventDate).toISOString().split('T')[0]
                            : ''
                        }
                        onChange={(e) =>
                          setProduct({
                            ...product,
                            eventDate: e.target.value ? new Date(e.target.value).toISOString() : null
                          })
                        }
                        className="admin-input"
                        style={{ width: '100%' }}
                      />
                    </div>
                  </div>
                )}

                <Button type="submit" loading={saving} style={{ width: 'max-content', marginTop: 8 }}>
                  <Save size={16} style={{ marginRight: 6 }} /> Save Product Changes
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
};

export default ProductsPage;
