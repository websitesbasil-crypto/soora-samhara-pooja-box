import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eyebrow, Title, Lede } from '../atoms/Typography';
import { OrderSummary } from '../molecules/OrderSummary';
import { QuantityStepper } from '../molecules/QuantityStepper';
import { FormField } from '../molecules/FormField';
import { Button } from '../atoms/Button';
import { orderService } from '../../services/orderService';
import { paymentService } from '../../services/paymentService';
import { useCustomerAuth } from '../../context/CustomerAuthContext';
import { NAKSHATRAS } from '../../constants/nakshatras';

export const OrderForm = ({ product, settings }) => {
  const navigate = useNavigate();
  const { customer, isAuthenticated, openAuthModal, logout } = useCustomerAuth();
  const unitPrice = product?.priceInPaise ? product.priceInPaise / 100 : 2500;

  const [quantity, setQuantity] = useState(1);
  const [formData, setFormData] = useState({
    name: customer?.name || '',
    phone: customer?.phone || '',
    email: customer?.email || '',
    address: '',
    city: '',
    state: 'Tamil Nadu',
    pincode: ''
  });

  const [sankalpamList, setSankalpamList] = useState([
    { name: customer?.name || '', natchathiram: '' }
  ]);

  useEffect(() => {
    if (customer) {
      setFormData((prev) => {
        const lastAddr = customer.addresses && customer.addresses.length > 0
          ? customer.addresses[customer.addresses.length - 1]
          : null;
        return {
          ...prev,
          name: customer.name || prev.name,
          phone: customer.phone || prev.phone,
          email: customer.email || prev.email,
          address: prev.address || lastAddr?.address || '',
          city: prev.city || lastAddr?.city || '',
          state: prev.state || lastAddr?.state || 'Tamil Nadu',
          pincode: prev.pincode || lastAddr?.pincode || ''
        };
      });
      setSankalpamList((prev) => {
        if (prev.length === 1 && !prev[0].name && customer.name) {
          return [{ name: customer.name, natchathiram: prev[0].natchathiram }];
        }
        return prev;
      });
    }
  }, [customer]);

  const [errors, setErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPaying, setIsPaying] = useState(false);
  const [orderResponse, setOrderResponse] = useState(null);
  const [resultText, setResultText] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const inr = (n) => `₹${n.toLocaleString('en-IN')}`;

  const handleAddSankalpamPerson = () => {
    if (sankalpamList.length < 4) {
      setSankalpamList((prev) => [...prev, { name: '', natchathiram: '' }]);
    }
  };

  const handleRemoveSankalpamPerson = (index) => {
    setSankalpamList((prev) => prev.filter((_, i) => i !== index));
    setErrors((prev) => {
      const cleaned = {};
      Object.entries(prev).forEach(([k, v]) => {
        if (!k.startsWith('sankalpam_')) cleaned[k] = v;
      });
      return cleaned;
    });
  };

  const validateSankalpamField = (index, field, value) => {
    const val = (value || '').trim();
    if (field === 'name') {
      if (!val) {
        return index === 0
          ? 'Primary devotee name is required for Sankalpam.'
          : 'Enter family member name or remove this row.';
      }
      if (val.length < 2) return 'Name must be at least 2 characters.';
      return '';
    }
    if (field === 'natchathiram') {
      if (!val) return 'Natchathiram (Birth Star) is required before payment.';
      if (val.length < 2) return 'Enter a valid Natchathiram (Birth Star).';
      return '';
    }
    return '';
  };

  const handleSankalpamChange = (index, field, value) => {
    let val = value;
    if (field === 'name') {
      val = val.replace(/[^a-zA-Z\s.'-]/g, '');
    }

    setSankalpamList((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: val };
      return next;
    });

    const errKey = `sankalpam_${index}_${field}`;
    if (errors[errKey]) {
      const liveErr = validateSankalpamField(index, field, val);
      setErrors((prev) => ({ ...prev, [errKey]: liveErr }));
    }
  };

  const handleSankalpamBlur = (index, field) => () => {
    const errKey = `sankalpam_${index}_${field}`;
    const err = validateSankalpamField(index, field, sankalpamList[index]?.[field]);
    setErrors((prev) => ({ ...prev, [errKey]: err }));
  };

  const validateField = (field, value) => {
    const val = (value || '').trim();
    switch (field) {
      case 'name':
        if (!val) return 'Full name is required.';
        if (val.length < 2) return 'Full name must be at least 2 characters.';
        if (!/^[a-zA-Z\s.'-]+$/.test(val)) return 'Name should contain letters only.';
        return '';

      case 'phone': {
        const digits = val.replace(/\D/g, '');
        if (!digits) return 'Mobile number is required.';
        if (digits.length < 10) return `Enter full 10-digit mobile number (${digits.length}/10 digits).`;
        if (!/^[6-9]/.test(digits)) return 'Indian mobile numbers must start with 6, 7, 8, or 9.';
        if (!/^[6-9]\d{9}$/.test(digits)) return 'Enter a valid 10-digit Indian mobile number.';
        return '';
      }

      case 'email':
        if (val && !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(val)) {
          return 'Enter a valid email address (e.g. name@domain.com).';
        }
        return '';

      case 'address':
        if (!val) return 'Delivery address is required.';
        if (val.length < 8) return 'Enter complete address (door no, street, area - min 8 chars).';
        return '';

      case 'city':
        if (!val) return 'City is required.';
        if (val.length < 2) return 'Enter a valid city name.';
        if (!/^[a-zA-Z\s.-]+$/.test(val)) return 'City name should contain letters only.';
        return '';

      case 'state':
        if (!val) return 'State is required.';
        if (val.length < 2) return 'Enter your state.';
        return '';

      case 'pincode': {
        const pinDigits = val.replace(/\D/g, '');
        if (!pinDigits) return 'Pincode is required.';
        if (pinDigits.length < 6) return `Enter full 6-digit pincode (${pinDigits.length}/6 digits).`;
        if (!/^[1-9]\d{5}$/.test(pinDigits)) return 'Enter a valid 6-digit Indian postal code.';
        return '';
      }

      default:
        return '';
    }
  };

  const validate = () => {
    const errs = {};
    ['name', 'phone', 'email', 'address', 'city', 'state', 'pincode'].forEach((f) => {
      const err = validateField(f, formData[f]);
      if (err) errs[f] = err;
    });

    sankalpamList.slice(0, 4).forEach((person, idx) => {
      const nameErr = validateSankalpamField(idx, 'name', person.name);
      if (nameErr) errs[`sankalpam_${idx}_name`] = nameErr;

      const starErr = validateSankalpamField(idx, 'natchathiram', person.natchathiram);
      if (starErr) errs[`sankalpam_${idx}_natchathiram`] = starErr;
    });

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleBlur = (field) => () => {
    const err = validateField(field, formData[field]);
    setErrors((prev) => ({ ...prev, [field]: err }));
  };

  const handleChange = (field) => (e) => {
    let rawVal = e.target.value;

    // Strict input formatting as user types
    if (field === 'phone') {
      rawVal = rawVal.replace(/\D/g, '').slice(0, 10);
    } else if (field === 'pincode') {
      rawVal = rawVal.replace(/\D/g, '').slice(0, 6);
    } else if (field === 'name') {
      rawVal = rawVal.replace(/[^a-zA-Z\s.'-]/g, '');
      setSankalpamList((prev) => {
        if (prev.length > 0 && (!prev[0].name || prev[0].name === formData.name)) {
          const next = [...prev];
          next[0] = { ...next[0], name: rawVal };
          return next;
        }
        return prev;
      });
    } else if (field === 'city') {
      rawVal = rawVal.replace(/[^a-zA-Z\s.-]/g, '');
    }

    setFormData((prev) => ({ ...prev, [field]: rawVal }));

    if (errors[field]) {
      const liveErr = validateField(field, rawVal);
      setErrors((prev) => ({ ...prev, [field]: liveErr }));
    }
  };

  const buildMessage = (orderNum = '') => {
    const activeSankalpam = sankalpamList.filter((p) => p.name.trim() || p.natchathiram.trim());
    const sankalpamText = activeSankalpam.length > 0
      ? 'Sankalpam & Archana Details:\n' +
        activeSankalpam
          .map((p, idx) => `  ${idx + 1}. ${p.name.trim() || 'Devotee'} [Star: ${p.natchathiram || 'Not Known'}]`)
          .join('\n')
      : '';

    const lines = [
      `${product?.name || 'Maha Sudarshana Yaagam'} – order request`,
      orderNum ? `Order Reference: ${orderNum}` : '',
      `Boxes: ${quantity}`,
      `Box total: ${inr(quantity * unitPrice)}`,
      `Name: ${formData.name.trim()}`,
      `Mobile: ${formData.phone.trim()}`,
      formData.email ? `Email: ${formData.email.trim()}` : '',
      sankalpamText,
      `Address: ${formData.address.trim().replace(/\s*\n\s*/g, ', ')}, ${formData.city.trim()}, ${formData.state.trim()} – ${formData.pincode.trim()}`
    ].filter(Boolean);
    return lines.join('\n');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');

    if (!isAuthenticated) {
      openAuthModal('login');
      return;
    }

    if (!validate()) {
      setErrorMessage('Please enter your delivery address and Natchathiram (Birth Star) details before proceeding to payment.');
      return;
    }

    const cleanSankalpam = sankalpamList
      .slice(0, 4)
      .map((p) => ({ name: p.name.trim(), natchathiram: p.natchathiram.trim() }))
      .filter((p) => p.name.length > 0 || p.natchathiram.length > 0);

    setIsSubmitting(true);
    try {
      const res = await orderService.createOrder({
        productSlug: product?.slug || 'soora-samhara-pooja-box-2026',
        quantity,
        customer: formData,
        sankalpamDetails: cleanSankalpam
      });

      if (res.success && res.data) {
        setOrderResponse(res.data);
        const text = buildMessage(res.data.orderNumber);
        setResultText(text);

        try {
          localStorage.setItem('ssk_devotee_session', JSON.stringify({
            phone: formData.phone.trim(),
            email: formData.email?.trim() || '',
            name: formData.name.trim(),
            lastOrderNumber: res.data.orderNumber
          }));
        } catch (e) {
          console.warn('Could not save session', e);
        }

        // Scroll result into view
        setTimeout(() => {
          const el = document.getElementById('result');
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
      }
    } catch (err) {
      if (err.status === 401 || err.message?.includes('sign in')) {
        openAuthModal('login');
      }
      setErrorMessage(err.message || 'Failed to place order request. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePayNow = () => {
    if (!orderResponse) return;

    setIsPaying(true);
    setErrorMessage('');

    paymentService.openRazorpayCheckout({
      key: orderResponse.keyId,
      amount: orderResponse.amountInPaise,
      currency: orderResponse.currency || 'INR',
      name: 'Sri Sankara TV',
      description: `${product?.name || 'Maha Sudarshana Yaagam'} (${quantity} box${quantity > 1 ? 'es' : ''})`,
      orderId: orderResponse.razorpayOrderId,
      prefill: {
        name: formData.name,
        contact: formData.phone,
        email: formData.email
      },
      theme: { color: '#2F0A12' },
      onSuccess: async (paymentDetails) => {
        try {
          const cleanSankalpam = sankalpamList
            .slice(0, 4)
            .map((p) => ({ name: p.name.trim(), natchathiram: p.natchathiram.trim() }))
            .filter((p) => p.name.length > 0 || p.natchathiram.length > 0);

          const verifyRes = await paymentService.verifyPayment({
            orderNumber: orderResponse.orderNumber,
            razorpayOrderId: paymentDetails.razorpayOrderId,
            razorpayPaymentId: paymentDetails.razorpayPaymentId,
            razorpaySignature: paymentDetails.razorpaySignature,
            orderToken: orderResponse.orderToken,
            customer: formData,
            quantity,
            sankalpamDetails: cleanSankalpam
          });

          if (verifyRes.success) {
            navigate(`/payment-result?orderNumber=${orderResponse.orderNumber}&status=success`);
          }
        } catch (err) {
          navigate(`/payment-result?orderNumber=${orderResponse.orderNumber}&status=failed&error=${encodeURIComponent(err.message)}`);
        } finally {
          setIsPaying(false);
        }
      },
      onDismiss: () => {
        setIsPaying(false);
      }
    });
  };

  const handleCopy = () => {
    if (!navigator.clipboard) {
      setCopyStatus('Select and copy the text above.');
      return;
    }

    navigator.clipboard.writeText(resultText).then(
      () => setCopyStatus('Order details copied.'),
      () => setCopyStatus('Select and copy the text above.')
    );
  };


  return (
    <section className="band order" id="order">
      <div className="wrap order-grid">
        <div>
          <Eyebrow>Reserve your box</Eyebrow>
          <Title>One box, {inr(unitPrice)}</Title>
          <Lede>
            Share your Sankalpam and postal details to register. Every devotee receives the same Sankalpam box of eight sacred items, dispatched by post after the Maha Sudarshana Yaagam.
          </Lede>
          <OrderSummary
            productName={product?.name || 'Maha Sudarshana Yaagam'}
            quantity={quantity}
            unitPrice={unitPrice}
          />
          <p className="small">Price shown is for the box. Delivery details are confirmed when your order is processed.</p>
        </div>

        <div style={{ minWidth: 0 }}>
          {errorMessage && (
            <div style={{ padding: '12px 16px', background: '#FEE2E2', border: '1px solid #FCA5A5', color: '#991B1B', borderRadius: 4, marginBottom: 16 }}>
              {errorMessage}
            </div>
          )}

          {!isAuthenticated ? (
            <div className="card" style={{ textAlign: 'center', padding: '40px 24px', background: 'var(--surface)', border: '1px solid var(--line)' }}>
              <div style={{
                width: 60,
                height: 60,
                borderRadius: '50%',
                background: 'rgba(228, 182, 85, 0.15)',
                border: '1px solid var(--gold)',
                margin: '0 auto 16px',
                display: 'grid',
                placeItems: 'center',
                fontSize: '1.8rem'
              }}>
                🙏
              </div>
              <h3 style={{ fontFamily: 'var(--font-display)', color: 'var(--head)', fontSize: '1.45rem', margin: '0 0 8px' }}>
                Devotee Sign In Required
              </h3>
              <p style={{ color: 'var(--muted)', fontSize: '0.95rem', maxWidth: '44ch', margin: '0 auto 24px', lineHeight: 1.6 }}>
                Lord Sudarshana’s {product?.name || 'Maha Sudarshana Yaagam'} is blessed in your name. Please sign in or create an account with your mobile number, email, and password to place your order.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'center' }}>
                <Button
                  type="button"
                  onClick={() => openAuthModal('login')}
                  style={{ minWidth: 160 }}
                >
                  Sign In to Order
                </Button>
                <button
                  type="button"
                  className="btn alt"
                  onClick={() => openAuthModal('register')}
                  style={{ minWidth: 160 }}
                >
                  Create Account
                </button>
              </div>
            </div>
          ) : !orderResponse ? (
            <form className="card" id="order-form" onSubmit={handleSubmit} noValidate>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: 'rgba(228, 182, 85, 0.1)',
                border: '1px solid rgba(228, 182, 85, 0.3)',
                borderRadius: 4,
                padding: '10px 14px',
                marginBottom: 10
              }}>
                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--muted)', display: 'block', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Authenticated Devotee
                  </span>
                  <strong style={{ color: 'var(--head)', fontSize: '0.95rem' }}>{customer?.name}</strong>
                  <span style={{ fontSize: '0.85rem', color: 'var(--muted)', marginLeft: 8 }}>({customer?.phone})</span>
                </div>
                <button
                  type="button"
                  onClick={logout}
                  style={{ background: 'none', border: 'none', color: 'var(--saffron)', fontSize: '0.8rem', cursor: 'pointer', textDecoration: 'underline' }}
                >
                  Switch account
                </button>
              </div>
              <div className="fld">
                <label htmlFor="f-qty">Number of boxes</label>
                <QuantityStepper
                  value={quantity}
                  onChange={setQuantity}
                  min={1}
                  max={product?.maxQuantity || 20}
                  disabled={isSubmitting}
                />
              </div>

              <div className="two">
                <FormField
                  id="name"
                  label="Full name"
                  placeholder="e.g. Sriram Kalaikumar"
                  value={formData.name}
                  onChange={handleChange('name')}
                  onBlur={handleBlur('name')}
                  error={errors.name}
                  helperText="Devotee name for sankalpam & certificate"
                  maxLength={60}
                  autoComplete="name"
                  required
                />
                <FormField
                  id="phone"
                  label="Mobile number"
                  type="tel"
                  inputMode="numeric"
                  placeholder="10-digit number (e.g. 9043905766)"
                  value={formData.phone}
                  onChange={handleChange('phone')}
                  onBlur={handleBlur('phone')}
                  error={errors.phone}
                  helperText="10-digit Indian mobile number (without +91)"
                  maxLength={10}
                  autoComplete="tel-national"
                  required
                />
              </div>

              <FormField
                id="email"
                label="Email address (optional, for receipt & updates)"
                type="email"
                placeholder="devotee@example.com"
                value={formData.email}
                onChange={handleChange('email')}
                onBlur={handleBlur('email')}
                error={errors.email}
                helperText="To receive blessed pooja certificate & Brevo receipt"
                maxLength={80}
                autoComplete="email"
              />

              {/* Sankalpam / Archana Details (Up to 4 family members) */}
              <div style={{
                background: 'rgba(228, 182, 85, 0.05)',
                border: '1px solid rgba(228, 182, 85, 0.25)',
                borderRadius: 6,
                padding: '16px 18px',
                marginTop: 6,
                marginBottom: 6
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <h4 style={{ margin: 0, color: 'var(--head)', fontSize: '1.05rem', fontFamily: 'var(--font-display)', display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span>🪔</span> Sankalpam & Archana Details (ஸங்கல்பம் & அர்ச்சனை)
                    </h4>
                    <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: 'var(--muted)' }}>
                      Enter Name and Natchathiram (Birth Star) for up to 4 family members to be chanted during the sacred Maha Yagam.
                    </p>
                  </div>
                  <span style={{ fontSize: '0.78rem', background: 'rgba(228, 182, 85, 0.15)', color: 'var(--gold-bright, #D6A342)', padding: '3px 8px', borderRadius: 12, fontWeight: 600 }}>
                    {sankalpamList.length} of 4 Members
                  </span>
                </div>

                <div style={{ display: 'grid', gap: 12 }}>
                  {sankalpamList.map((person, idx) => (
                    <div
                      key={idx}
                      style={{
                        background: 'var(--surface)',
                        border: '1px solid var(--line)',
                        borderRadius: 6,
                        padding: 12
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                        <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--head)' }}>
                          Person {idx + 1} {idx === 0 ? '(Primary Devotee)' : ''}
                        </span>
                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveSankalpamPerson(idx)}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: '#EF4444',
                              fontSize: '0.8rem',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '2px 6px',
                              borderRadius: 4
                            }}
                          >
                            ✕ Remove
                          </button>
                        )}
                      </div>

                      <div className="two" style={{ gap: 12 }}>
                        <div className="fld">
                          <label htmlFor={`sankalpam-name-${idx}`} style={{ fontSize: '0.85rem' }}>
                            Full Name <span style={{ color: '#DC2626' }}>*</span>
                          </label>
                          <input
                            id={`sankalpam-name-${idx}`}
                            type="text"
                            placeholder={idx === 0 ? 'Devotee name' : `Family member ${idx + 1} name`}
                            value={person.name}
                            onChange={(e) => handleSankalpamChange(idx, 'name', e.target.value)}
                            onBlur={handleSankalpamBlur(idx, 'name')}
                            maxLength={60}
                            required
                            aria-invalid={Boolean(errors[`sankalpam_${idx}_name`])}
                            style={{
                              minHeight: 44,
                              padding: '8px 12px',
                              fontSize: '0.92rem',
                              borderColor: errors[`sankalpam_${idx}_name`] ? '#DC2626' : undefined
                            }}
                          />
                          {errors[`sankalpam_${idx}_name`] && (
                            <span role="alert" style={{ display: 'block', color: '#DC2626', fontSize: '0.78rem', marginTop: 4 }}>
                              {errors[`sankalpam_${idx}_name`]}
                            </span>
                          )}
                        </div>

                        <div className="fld">
                          <label htmlFor={`sankalpam-star-${idx}`} style={{ fontSize: '0.85rem' }}>
                            Natchathiram (Birth Star) <span style={{ color: '#DC2626' }}>*</span>
                          </label>
                          <input
                            id={`sankalpam-star-${idx}`}
                            type="text"
                            list="nakshatra-options"
                            placeholder="e.g. Rohini / ரோகிணி"
                            value={person.natchathiram}
                            onChange={(e) => handleSankalpamChange(idx, 'natchathiram', e.target.value)}
                            onBlur={handleSankalpamBlur(idx, 'natchathiram')}
                            maxLength={50}
                            required
                            aria-invalid={Boolean(errors[`sankalpam_${idx}_natchathiram`])}
                            style={{
                              minHeight: 44,
                              padding: '8px 12px',
                              fontSize: '0.92rem',
                              borderColor: errors[`sankalpam_${idx}_natchathiram`] ? '#DC2626' : undefined
                            }}
                          />
                          {errors[`sankalpam_${idx}_natchathiram`] && (
                            <span role="alert" style={{ display: 'block', color: '#DC2626', fontSize: '0.78rem', marginTop: 4 }}>
                              {errors[`sankalpam_${idx}_natchathiram`]}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {sankalpamList.length < 4 && (
                  <div style={{ marginTop: 12 }}>
                    <button
                      type="button"
                      onClick={handleAddSankalpamPerson}
                      style={{
                        background: 'transparent',
                        border: '1px dashed var(--gold)',
                        color: 'var(--head)',
                        borderRadius: 4,
                        padding: '9px 14px',
                        fontSize: '0.86rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6
                      }}
                    >
                      <span style={{ fontSize: '1.1rem', lineHeight: 1 }}>+</span> Add Family Member (Up to 4 people)
                    </button>
                  </div>
                )}
              </div>

              <FormField
                id="addr"
                label="Delivery address"
                as="textarea"
                rows={3}
                placeholder="Door/Flat No., Building, Street Name, Landmark, Area"
                value={formData.address}
                onChange={handleChange('address')}
                onBlur={handleBlur('address')}
                error={errors.address}
                helperText="Complete street address for postal delivery"
                maxLength={250}
                autoComplete="street-address"
                required
              />

              <div className="two">
                <FormField
                  id="city"
                  label="City"
                  placeholder="e.g. Chennai"
                  value={formData.city}
                  onChange={handleChange('city')}
                  onBlur={handleBlur('city')}
                  error={errors.city}
                  maxLength={40}
                  autoComplete="address-level2"
                  required
                />
                <FormField
                  id="state"
                  label="State"
                  placeholder="e.g. Tamil Nadu"
                  value={formData.state}
                  onChange={handleChange('state')}
                  onBlur={handleBlur('state')}
                  error={errors.state}
                  maxLength={40}
                  autoComplete="address-level1"
                  required
                />
              </div>

              <FormField
                id="pin"
                label="Pincode"
                inputMode="numeric"
                placeholder="6 digits (e.g. 600001)"
                value={formData.pincode}
                onChange={handleChange('pincode')}
                onBlur={handleBlur('pincode')}
                error={errors.pincode}
                helperText="6-digit postal code"
                maxLength={6}
                autoComplete="postal-code"
                required
                style={{ maxWidth: 220 }}
              />

              <datalist id="nakshatra-options">
                {NAKSHATRAS.map((star) => (
                  <option key={star} value={star} />
                ))}
              </datalist>

              <Button type="submit" loading={isSubmitting} disabled={isSubmitting}>
                Place order request
              </Button>
            </form>
          ) : (
            <div className="result" id="result">
              <h3>Your order request is ready</h3>
              <p id="result-note">
                Check the details below, then continue to complete your order via Razorpay secure checkout.
              </p>
              <textarea
                id="result-text"
                readOnly
                aria-label="Order details"
                value={resultText}
                rows={8}
              />
              <div className="actions">
                <Button onClick={handlePayNow} loading={isPaying} disabled={isPaying}>
                  Pay with Razorpay ({inr(quantity * unitPrice)})
                </Button>
                <Button variant="alt" onClick={handleCopy}>
                  Copy order details
                </Button>
                <Button
                  variant="alt"
                  onClick={() => navigate(`/profile?phone=${encodeURIComponent(formData.phone.trim())}`)}
                >
                  View in My Profile
                </Button>
                <Button
                  variant="alt"
                  onClick={() => setOrderResponse(null)}
                  disabled={isPaying}
                >
                  Edit details
                </Button>
              </div>
              {copyStatus && (
                <p className="small" id="copy-status" role="status">
                  {copyStatus}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export default OrderForm;
