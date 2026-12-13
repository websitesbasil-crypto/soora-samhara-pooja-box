import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Trash2, ShoppingBag, ArrowLeft, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { useBookCart } from '../../context/BookCartContext';
import { useCustomerAuth } from '../../context/CustomerAuthContext';
import { bookService } from '../../services/bookService';
import { paymentService } from '../../services/paymentService';
import { api } from '../../services/apiClient';

const formatINR = (val) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0
  }).format(val || 0);

export const BookCartDrawer = () => {
  const navigate = useNavigate();
  const { customer: authCustomer, isAuthenticated, openAuthModal } = useCustomerAuth();
  const { lines, count, subtotal, delivery, total, isOpen, setIsOpen, setQty, remove, clear, toast } = useBookCart();

  const [step, setStep] = useState('cart'); // 'cart' | 'checkout'
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
    city: '',
    state: 'Tamil Nadu',
    pincode: ''
  });

  useEffect(() => {
    if (!authCustomer) return;

    const savedAddr = Array.isArray(authCustomer.addresses) && authCustomer.addresses.length > 0
      ? authCustomer.addresses[authCustomer.addresses.length - 1]
      : null;
    const cleanPhone = (authCustomer.phone || '').replace(/^\+91/, '');

    setForm((prev) => ({
      ...prev,
      name: prev.name || authCustomer.name || '',
      phone: prev.phone || cleanPhone,
      email: prev.email || authCustomer.email || '',
      address: prev.address || savedAddr?.address || '',
      city: prev.city || savedAddr?.city || '',
      state: savedAddr?.state || prev.state || 'Tamil Nadu',
      pincode: prev.pincode || savedAddr?.pincode || ''
    }));

    // If address isn't stored on the customer profile object, pull from their latest order
    if (isOpen && !savedAddr?.address && (cleanPhone || authCustomer.email)) {
      const qs = cleanPhone
        ? `phone=${encodeURIComponent(cleanPhone)}`
        : `email=${encodeURIComponent(authCustomer.email)}`;
      api.get(`/orders/customer/my-orders?${qs}`)
        .then((res) => {
          const profile = res?.data?.customer;
          const latestOrderCust = res?.data?.orders?.[0]?.customer;
          const addr = latestOrderCust?.address || profile?.address || '';
          const city = latestOrderCust?.city || profile?.city || '';
          const state = latestOrderCust?.state || profile?.state || '';
          const pincode = latestOrderCust?.pincode || profile?.pincode || '';
          if (addr || city || pincode) {
            setForm((prev) => ({
              ...prev,
              address: prev.address || addr,
              city: prev.city || city,
              state: prev.state || state || 'Tamil Nadu',
              pincode: prev.pincode || pincode
            }));
          }
        })
        .catch(() => {});
    }
  }, [authCustomer, isOpen]);

  useEffect(() => {
    if (!isOpen) {
      setStep('cart');
      setError('');
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, setIsOpen]);

  const handleCheckoutSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!isAuthenticated) {
      setError('Please sign in or create an account to complete your book order.');
      openAuthModal('login');
      return;
    }

    const cleanPhone = form.phone.replace(/[\s-]/g, '').replace(/^\+91/, '');
    if (form.name.trim().length < 2) return setError('Please enter your full name.');
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) return setError('Please enter a valid 10-digit Indian mobile number.');
    if (form.address.trim().length < 8) return setError('Please enter your full delivery address.');
    if (form.city.trim().length < 2) return setError('Please enter your city.');
    if (form.state.trim().length < 2) return setError('Please enter your state.');
    if (!/^\d{6}$/.test(form.pincode.trim())) return setError('Please enter a valid 6-digit PIN code.');

    setSubmitting(true);
    try {
      const res = await bookService.createCartOrder({
        items: lines.map((l) => ({
          productId: l.productId,
          sku: l.sku,
          slug: l.slug,
          quantity: l.qty
        })),
        customer: {
          ...form,
          phone: cleanPhone
        }
      });

      const orderData = res?.data;
      if (!orderData?.razorpayOrderId) {
        throw new Error('Could not initialize payment order.');
      }

      if (!window.Razorpay) {
        throw new Error('Razorpay payment gateway failed to load. Please refresh and try again.');
      }

      paymentService.openRazorpayCheckout({
        key: orderData.keyId,
        amount: orderData.amountInPaise,
        currency: orderData.currency || 'INR',
        name: 'Sri Sankara TV',
        description: '1000 Namangal 1000 Kathaigal – Books',
        orderId: orderData.razorpayOrderId,
        prefill: {
          name: form.name.trim(),
          contact: cleanPhone,
          email: form.email.trim()
        },
        theme: { color: '#6E1218' },
        onSuccess: async (rzpResponse) => {
          try {
            const verifyRes = await paymentService.verifyPayment({
              orderNumber: orderData.orderNumber,
              razorpayOrderId: rzpResponse.razorpayOrderId,
              razorpayPaymentId: rzpResponse.razorpayPaymentId,
              razorpaySignature: rzpResponse.razorpaySignature,
              orderToken: orderData.orderToken
            });
            if (!verifyRes?.success) {
              throw new Error(verifyRes?.message || 'Payment verification failed.');
            }
            clear();
            setIsOpen(false);
            navigate(`/payment-result?orderNumber=${encodeURIComponent(orderData.orderNumber)}&status=success&category=books`);
          } catch (vErr) {
            setError(vErr.message || 'Payment verification failed.');
            setSubmitting(false);
          }
        },
        onDismiss: () => {
          setSubmitting(false);
        }
      });
    } catch (err) {
      setError(err.message || 'Unable to place order. Please try again.');
      setSubmitting(false);
    }
  };

  return (
    <>
      {toast && (
        <div className="bk-toast" role="status" aria-live="polite">
          <CheckCircle2 size={18} />
          <span>Added to cart: {toast.title}</span>
        </div>
      )}

      {isOpen && (
        <div
          className="bk-drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ss-cart-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsOpen(false);
          }}
        >
          <aside className="bk-drawer">
            <div className="bk-drawer-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {step === 'checkout' && (
                  <button
                    type="button"
                    onClick={() => setStep('cart')}
                    style={{ background: 'none', border: 'none', color: '#E6CD91', cursor: 'pointer', padding: 4 }}
                    aria-label="Back to cart"
                  >
                    <ArrowLeft size={18} />
                  </button>
                )}
                <h3 id="ss-cart-title" style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
                  {step === 'cart' ? `Your Book Cart (${count})` : 'Delivery Details'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close cart"
                style={{ background: 'none', border: 'none', color: '#FCF7EE', cursor: 'pointer', padding: 4 }}
              >
                <X size={20} />
              </button>
            </div>

            <div className="bk-drawer-body">
              {lines.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '48px 12px', color: '#695042' }}>
                  <ShoppingBag size={42} style={{ opacity: 0.35, marginBottom: 12 }} />
                  <p style={{ margin: '0 0 8px', fontWeight: 600, color: '#6E1218' }}>Your cart is empty</p>
                  <p style={{ margin: 0, fontSize: '0.88rem' }}>
                    Add individual volumes or save ₹300 on delivery with the Complete Set.
                  </p>
                </div>
              ) : step === 'cart' ? (
                <div>
                  {lines.map((line) => (
                    <div className="bk-cart-item" key={line.sku}>
                      <img
                        src={line.imageUrl || '/books/Book 06.png'}
                        alt={line.title}
                        className="bk-cart-thumb"
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#2A1610', lineHeight: 1.35 }}>
                          {line.title}
                        </div>
                        <div style={{ fontSize: '0.78rem', color: '#695042', marginTop: 3 }}>
                          {formatINR(line.unitPriceInRupees)}
                          {line.deliveryInRupees > 0 ? ` + ${formatINR(line.deliveryInRupees)} delivery` : ' · Free delivery'}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
                          <div className="bk-qty-stepper">
                            <button type="button" onClick={() => setQty(line.sku, line.qty - 1)} aria-label="Decrease quantity">−</button>
                            <span>{line.qty}</span>
                            <button type="button" onClick={() => setQty(line.sku, line.qty + 1)} aria-label="Increase quantity">+</button>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <strong style={{ fontSize: '0.92rem', color: '#34070B' }}>
                              {formatINR(line.lineSubtotal + line.lineDelivery)}
                            </strong>
                            <button
                              type="button"
                              onClick={() => remove(line.sku)}
                              aria-label={`Remove ${line.title}`}
                              style={{ background: 'none', border: 'none', color: '#991B1B', cursor: 'pointer', padding: 2 }}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <form id="bk-checkout-form" onSubmit={handleCheckoutSubmit} className="bk-form-grid">
                  {error && (
                    <div style={{
                      background: '#FEE2E2',
                      border: '1px solid #FCA5A5',
                      color: '#991B1B',
                      padding: '10px 12px',
                      borderRadius: 8,
                      fontSize: '0.84rem'
                    }}>
                      {error}
                    </div>
                  )}
                  <div className="bk-field">
                    <label htmlFor="bk-name">Full Name *</label>
                    <input
                      id="bk-name"
                      type="text"
                      required
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="Enter your full name"
                    />
                  </div>
                  <div className="bk-field">
                    <label htmlFor="bk-phone">Mobile Number *</label>
                    <input
                      id="bk-phone"
                      type="tel"
                      required
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="10-digit Indian mobile number"
                    />
                  </div>
                  <div className="bk-field">
                    <label htmlFor="bk-email">Email Address (for receipt)</label>
                    <input
                      id="bk-email"
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      placeholder="you@example.com"
                    />
                  </div>
                  <div className="bk-field">
                    <label htmlFor="bk-address">Delivery Address *</label>
                    <textarea
                      id="bk-address"
                      rows={3}
                      required
                      value={form.address}
                      onChange={(e) => setForm({ ...form, address: e.target.value })}
                      placeholder="Door No., Street, Landmark"
                    />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div className="bk-field">
                      <label htmlFor="bk-city">City *</label>
                      <input
                        id="bk-city"
                        type="text"
                        required
                        value={form.city}
                        onChange={(e) => setForm({ ...form, city: e.target.value })}
                        placeholder="Chennai"
                      />
                    </div>
                    <div className="bk-field">
                      <label htmlFor="bk-pincode">PIN Code *</label>
                      <input
                        id="bk-pincode"
                        type="text"
                        maxLength={6}
                        required
                        value={form.pincode}
                        onChange={(e) => setForm({ ...form, pincode: e.target.value.replace(/\D/g, '') })}
                        placeholder="600001"
                      />
                    </div>
                  </div>
                  <div className="bk-field">
                    <label htmlFor="bk-state">State *</label>
                    <input
                      id="bk-state"
                      type="text"
                      required
                      value={form.state}
                      onChange={(e) => setForm({ ...form, state: e.target.value })}
                    />
                  </div>
                </form>
              )}
            </div>

            {lines.length > 0 && (
              <div className="bk-drawer-foot">
                <div className="bk-sum-row">
                  <span>Subtotal</span>
                  <span>{formatINR(subtotal)}</span>
                </div>
                <div className="bk-sum-row">
                  <span>Delivery</span>
                  <span>{delivery === 0 ? 'Free' : formatINR(delivery)}</span>
                </div>
                <div className="bk-sum-total">
                  <span>Total Payable</span>
                  <span>{formatINR(total)}</span>
                </div>

                <div style={{ marginTop: 14 }}>
                  {step === 'cart' ? (
                    isAuthenticated ? (
                      <button
                        type="button"
                        className="bk-btn bk-btn-maroon"
                        style={{ width: '100%' }}
                        onClick={() => setStep('checkout')}
                      >
                        Proceed to Checkout · {formatINR(total)}
                      </button>
                    ) : (
                      <div style={{ display: 'grid', gap: 8 }}>
                        <div style={{ fontSize: '0.8rem', color: '#6E1218', textAlign: 'center', fontWeight: 600 }}>
                          Sign in required to place your book order
                        </div>
                        <button
                          type="button"
                          className="bk-btn bk-btn-maroon"
                          style={{ width: '100%' }}
                          onClick={() => {
                            setIsOpen(false);
                            openAuthModal('login');
                          }}
                        >
                          Sign In to Checkout · {formatINR(total)}
                        </button>
                      </div>
                    )
                  ) : (
                    <button
                      type="submit"
                      form="bk-checkout-form"
                      className="bk-btn bk-btn-gold"
                      style={{ width: '100%' }}
                      disabled={submitting}
                    >
                      <ShieldCheck size={18} />
                      {submitting ? 'Opening Razorpay...' : `Pay ${formatINR(total)} Securely`}
                    </button>
                  )}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
    </>
  );
};

export default BookCartDrawer;
