import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, MapPin, Navigation, AlertTriangle, HelpCircle, Loader2, ShieldCheck, X } from 'lucide-react';
import { orderService } from '../services/orderService';
import { NAKSHATRAS } from '../constants/nakshatras';
import { Title } from '../components/atoms/Typography';
import { Button } from '../components/atoms/Button';

const REVERSE_GEOCODE_URL = 'https://nominatim.openstreetmap.org/reverse';

export const UpdateOrderDetailsPage = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('t') || searchParams.get('token') || '';

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [orderInfo, setOrderInfo] = useState(null);

  const [doorFlat, setDoorFlat] = useState('');
  const [streetArea, setStreetArea] = useState('');
  const [landmark, setLandmark] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('Tamil Nadu');
  const [pincode, setPincode] = useState('');
  const [sankalpamList, setSankalpamList] = useState([{ name: '', natchathiram: '' }]);

  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [completedResult, setCompletedResult] = useState(null);

  // GPS Location detection + Preview confirmation modal state
  const [detectingLoc, setDetectingLoc] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [locationPreview, setLocationPreview] = useState(null);

  useEffect(() => {
    if (!token) {
      setLoadError('Invalid or incomplete link. Please tap the exact link from your Sri Sankara TV WhatsApp message or contact support.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    orderService
      .verifyRecoveryLink(token)
      .then((res) => {
        if (cancelled) return;
        const data = res?.data;
        if (!data) {
          setLoadError('Could not load order details.');
          return;
        }
        setOrderInfo(data);
        setCity(data.customer?.city || '');
        setStateName(data.customer?.state || 'Tamil Nadu');
        setPincode(data.customer?.pincode || '');
        if (Array.isArray(data.sankalpamDetails) && data.sankalpamDetails.length > 0) {
          setSankalpamList(data.sankalpamDetails.slice(0, 4));
        } else if (data.customer?.name && data.customer.name !== 'Devotee') {
          setSankalpamList([{ name: data.customer.name, natchathiram: '' }]);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err.message || 'This link has expired or is invalid.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  const isBooks = orderInfo?.category === 'books';

  const handleUseCurrentLocation = () => {
    setLocationError('');
    if (!navigator.geolocation) {
      setLocationError('Location detection is not supported on this browser. Please enter your address above.');
      return;
    }

    setDetectingLoc(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const { latitude, longitude } = position.coords;
          const url = `${REVERSE_GEOCODE_URL}?format=jsonv2&lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}&addressdetails=1`;
          const response = await fetch(url, {
            headers: { 'Accept-Language': 'en' }
          });
          if (!response.ok) {
            throw new Error('Address lookup failed');
          }
          const geo = await response.json();
          const addr = geo?.address || {};

          const detectedDoor = [addr.house_number, addr.building, addr.house_name]
            .filter(Boolean)
            .join(', ');
          const detectedStreet = [
            addr.road,
            addr.neighbourhood,
            addr.suburb || addr.quarter || addr.residential || addr.locality
          ]
            .filter(Boolean)
            .join(', ');
          const detectedCity = addr.city || addr.town || addr.village || addr.city_district || addr.state_district || '';
          const detectedState = addr.state || stateName || 'Tamil Nadu';
          const detectedPin = String(addr.postcode || '').replace(/\D/g, '').slice(0, 6);

          setLocationPreview({
            doorFlat: detectedDoor || doorFlat,
            streetArea: detectedStreet || geo.display_name || '',
            landmark: landmark || '',
            city: detectedCity || city,
            state: detectedState,
            pincode: detectedPin || pincode,
            rawDisplay: geo.display_name || ''
          });
        } catch {
          setLocationError('Could not convert your GPS coordinates into an address. Please enter your address manually.');
        } finally {
          setDetectingLoc(false);
        }
      },
      (geoErr) => {
        setDetectingLoc(false);
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setLocationError('Location permission was denied. Please allow location access in browser settings or type your address manually.');
        } else {
          setLocationError('Unable to detect your current location. Please enter your address manually.');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleConfirmLocationPreview = () => {
    if (!locationPreview) return;
    if (locationPreview.doorFlat !== undefined) setDoorFlat(locationPreview.doorFlat);
    if (locationPreview.streetArea !== undefined) setStreetArea(locationPreview.streetArea);
    if (locationPreview.landmark !== undefined) setLandmark(locationPreview.landmark);
    if (locationPreview.city) setCity(locationPreview.city);
    if (locationPreview.state) setStateName(locationPreview.state);
    if (locationPreview.pincode) setPincode(locationPreview.pincode);
    setFieldErrors({});
    setLocationPreview(null);
  };

  const handleSankalpamChange = (idx, field, val) => {
    setSankalpamList((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], [field]: val };
      return next;
    });
  };

  const validateForm = () => {
    const errs = {};
    if (!doorFlat.trim()) errs.doorFlat = 'Door / Flat No. or Building Name is required.';
    if (streetArea.trim().length < 4) errs.streetArea = 'Please enter Street Name and Area / Locality (min 4 characters).';
    if (city.trim().length < 2) errs.city = 'City / Town is required.';
    if (stateName.trim().length < 2) errs.state = 'State is required.';
    if (!/^[1-9]\d{5}$/.test(pincode.trim())) errs.pincode = 'Enter a valid 6-digit PIN code.';
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError('');
    if (!validateForm()) return;

    const cleanSankalpam = isBooks
      ? []
      : sankalpamList
          .slice(0, 4)
          .map((p) => ({ name: (p.name || '').trim(), natchathiram: (p.natchathiram || '').trim() }))
          .filter((p) => p.name.length > 0 || p.natchathiram.length > 0);

    setSubmitting(true);
    try {
      const res = await orderService.submitRecoveryDetails({
        token,
        doorFlat: doorFlat.trim(),
        streetArea: streetArea.trim(),
        landmark: landmark.trim(),
        city: city.trim(),
        state: stateName.trim(),
        pincode: pincode.trim(),
        sankalpamDetails: cleanSankalpam
      });
      setCompletedResult(res?.data || {
        orderNumber: orderInfo.orderNumber,
        customer: {
          address: [doorFlat.trim(), streetArea.trim(), landmark.trim()].filter(Boolean).join(', '),
          city: city.trim(),
          state: stateName.trim(),
          pincode: pincode.trim()
        },
        sankalpamDetails: cleanSankalpam
      });
    } catch (err) {
      setSubmitError(err.message || 'Unable to save details. Please check your entries and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const buildContactUrl = () => {
    const params = new URLSearchParams();
    if (orderInfo?.customer?.name) params.set('name', orderInfo.customer.name);
    if (orderInfo?.customer?.phone) params.set('phone', orderInfo.customer.phone);
    if (orderInfo?.customer?.email) params.set('email', orderInfo.customer.email);
    if (orderInfo?.orderNumber) params.set('orderNumber', orderInfo.orderNumber);
    if (orderInfo?.razorpayPaymentId) params.set('paymentId', orderInfo.razorpayPaymentId);
    params.set(
      'category',
      orderInfo?.mode === 'razorpay_recovery' ? 'Payment & Billing Assistance' : 'Delivery & Courier Tracking'
    );
    return `/contact?${params.toString()}#inquiry-form`;
  };

  return (
    <div className="band" style={{ paddingTop: 'calc(28px + 1.5vw)', paddingBottom: 72, minHeight: '82vh' }}>
      <div className="wrap" style={{ maxWidth: 680, margin: '0 auto' }}>
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <span style={{
            display: 'inline-block',
            fontSize: '0.78rem',
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            color: 'var(--gold-bright, #D6A342)',
            fontWeight: 700,
            marginBottom: 8
          }}>
            Sri Sankara TV · Order Confirmation
          </span>
          <Title>Confirm Your Delivery Details</Title>
          <p style={{ color: 'var(--muted)', fontSize: '0.94rem', marginTop: 6 }}>
            Please review your paid order below and provide your complete postal delivery address.
          </p>
        </div>

        {loading && (
          <div className="card" style={{ textAlign: 'center', padding: 40 }}>
            <Loader2 size={28} style={{ animation: 'spin 1s linear infinite', margin: '0 auto 12px', color: 'var(--gold)' }} />
            <p style={{ margin: 0, color: 'var(--muted)' }}>Loading your order details...</p>
          </div>
        )}

        {!loading && loadError && (
          <div className="card" style={{ textAlign: 'center', padding: 32, borderColor: '#FCA5A5' }}>
            <AlertTriangle size={36} color="#DC2626" style={{ margin: '0 auto 12px' }} />
            <h3 style={{ color: 'var(--head)', marginTop: 0 }}>Unable to Open Link</h3>
            <p style={{ color: 'var(--muted)', lineHeight: 1.6 }}>{loadError}</p>
            <div style={{ marginTop: 20 }}>
              <Link to="/contact#inquiry-form" className="btn">
                Contact Sri Sankara TV Support
              </Link>
            </div>
          </div>
        )}

        {!loading && !loadError && orderInfo && (
          <>
            {/* Paid Order Summary Card */}
            <div className="card" style={{ marginBottom: 20, background: 'rgba(228, 182, 85, 0.06)', border: '1px solid rgba(228, 182, 85, 0.35)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12, paddingBottom: 14, borderBottom: '1px solid var(--line)' }}>
                <div>
                  <span style={{ fontSize: '0.74rem', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                    {orderInfo.mode === 'razorpay_recovery' ? 'Payment Reference' : 'Order Reference'}
                  </span>
                  <div style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--head)', fontFamily: 'monospace' }}>
                    {orderInfo.orderNumber}
                  </div>
                  {orderInfo.razorpayPaymentId && orderInfo.razorpayPaymentId !== orderInfo.orderNumber && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>Payment ID: {orderInfo.razorpayPaymentId}</div>
                  )}
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    background: '#DCFCE7',
                    color: '#166534',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    padding: '4px 10px',
                    borderRadius: 12
                  }}>
                    <ShieldCheck size={14} /> PAYMENT CONFIRMED
                  </span>
                  <div style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--head)', marginTop: 4 }}>
                    ₹{Number(orderInfo.totalAmountInRupees || 0).toLocaleString('en-IN')}
                  </div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, paddingTop: 14 }}>
                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--muted)', display: 'block' }}>Devotee Name</span>
                  <strong style={{ color: 'var(--head)' }}>{orderInfo.customer?.name}</strong>
                </div>
                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--muted)', display: 'block' }}>Mobile Number</span>
                  <strong style={{ color: 'var(--head)' }}>{orderInfo.customer?.phone || 'On file'}</strong>
                </div>
                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--muted)', display: 'block' }}>Booking Item(s)</span>
                  <strong style={{ color: 'var(--head)' }}>
                    {orderInfo.productName} × {orderInfo.quantity}
                  </strong>
                </div>
              </div>

              {isBooks && Array.isArray(orderInfo.items) && orderInfo.items.length > 0 && (
                <ul style={{ margin: '12px 0 0', paddingLeft: 18, fontSize: '0.86rem', color: 'var(--muted)' }}>
                  {orderInfo.items.map((it, i) => (
                    <li key={i}>{it.title} × {it.quantity}</li>
                  ))}
                </ul>
              )}
            </div>

            {/* Completed / Already Saved State */}
            {(completedResult || orderInfo.alreadyCompleted) ? (
              <div className="card" style={{ textAlign: 'center', padding: 32, border: '1px solid #86EFAC', background: 'rgba(22, 163, 74, 0.06)' }}>
                <CheckCircle2 size={44} color="#16A34A" style={{ margin: '0 auto 12px' }} />
                <h3 style={{ color: 'var(--head)', marginTop: 0 }}>
                  {completedResult ? 'Delivery Details Saved Successfully' : 'Delivery Details Already Confirmed'}
                </h3>
                <p style={{ color: 'var(--muted)', maxWidth: '46ch', margin: '0 auto 18px', lineHeight: 1.6 }}>
                  Thank you! Your delivery address for <strong>{completedResult?.orderNumber || orderInfo.orderNumber}</strong> is recorded with Sri Sankara TV.
                </p>
                <div style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--line)',
                  borderRadius: 6,
                  padding: 16,
                  textAlign: 'left',
                  maxWidth: 480,
                  margin: '0 auto 20px',
                  fontSize: '0.9rem'
                }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--muted)', textTransform: 'uppercase' }}>Confirmed Delivery Address</div>
                  <strong style={{ color: 'var(--head)', display: 'block', marginTop: 4 }}>
                    {(completedResult?.customer?.address || orderInfo.customer?.address)}, {(completedResult?.customer?.city || orderInfo.customer?.city)}, {(completedResult?.customer?.state || orderInfo.customer?.state)} - {(completedResult?.customer?.pincode || orderInfo.customer?.pincode)}
                  </strong>
                </div>
                <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
                  <Link to={`/orders/track`} className="btn">
                    Track My Order
                  </Link>
                  <Link to={buildContactUrl()} className="btn alt">
                    <HelpCircle size={16} style={{ marginRight: 6 }} /> Need Changes? Contact Us
                  </Link>
                </div>
              </div>
            ) : (
              /* Active Self-Service Form */
              <form className="card" onSubmit={handleSubmit} noValidate>
                <h3 style={{ marginTop: 0, color: 'var(--head)', fontFamily: 'var(--font-display)', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <MapPin size={18} /> Complete Delivery Address <span style={{ color: '#DC2626' }}>*</span>
                </h3>
                <p style={{ fontSize: '0.84rem', color: 'var(--muted)', marginTop: 2, marginBottom: 14 }}>
                  Enter your complete postal address (Door/Flat No., Street, Area, City, State &amp; PIN code) for dispatch.
                </p>

                {submitError && (
                  <div style={{ padding: '10px 14px', background: '#FEE2E2', border: '1px solid #FCA5A5', color: '#991B1B', borderRadius: 4, marginBottom: 14, fontSize: '0.88rem' }}>
                    {submitError}
                  </div>
                )}

                <div className="fld">
                  <label htmlFor="rec-door">
                    Door / Flat / House No. &amp; Building Name <span style={{ color: '#DC2626' }}>*</span>
                  </label>
                  <input
                    id="rec-door"
                    type="text"
                    placeholder="e.g. Flat 3B, Sri Sai Apartments, Door No. 42"
                    value={doorFlat}
                    onChange={(e) => {
                      setDoorFlat(e.target.value);
                      if (fieldErrors.doorFlat) setFieldErrors((p) => ({ ...p, doorFlat: '' }));
                    }}
                    maxLength={120}
                    required
                  />
                  {fieldErrors.doorFlat && <span className="err">{fieldErrors.doorFlat}</span>}
                </div>

                <div className="fld">
                  <label htmlFor="rec-street">
                    Street Name &amp; Area / Locality <span style={{ color: '#DC2626' }}>*</span>
                  </label>
                  <textarea
                    id="rec-street"
                    rows={2}
                    placeholder="e.g. West Mada Street, Mylapore / Main Road, Sector 2"
                    value={streetArea}
                    onChange={(e) => {
                      setStreetArea(e.target.value);
                      if (fieldErrors.streetArea) setFieldErrors((p) => ({ ...p, streetArea: '' }));
                    }}
                    maxLength={180}
                    required
                  />
                  {fieldErrors.streetArea && <span className="err">{fieldErrors.streetArea}</span>}
                </div>

                <div className="fld">
                  <label htmlFor="rec-landmark">Landmark (Optional)</label>
                  <input
                    id="rec-landmark"
                    type="text"
                    placeholder="e.g. Near Kapaleeshwarar Temple"
                    value={landmark}
                    onChange={(e) => setLandmark(e.target.value)}
                    maxLength={100}
                  />
                </div>

                <div className="two">
                  <div className="fld">
                    <label htmlFor="rec-city">City / Town <span style={{ color: '#DC2626' }}>*</span></label>
                    <input
                      id="rec-city"
                      type="text"
                      value={city}
                      onChange={(e) => {
                        setCity(e.target.value);
                        if (fieldErrors.city) setFieldErrors((p) => ({ ...p, city: '' }));
                      }}
                      maxLength={50}
                      required
                    />
                    {fieldErrors.city && <span className="err">{fieldErrors.city}</span>}
                  </div>
                  <div className="fld">
                    <label htmlFor="rec-state">State <span style={{ color: '#DC2626' }}>*</span></label>
                    <input
                      id="rec-state"
                      type="text"
                      value={stateName}
                      onChange={(e) => {
                        setStateName(e.target.value);
                        if (fieldErrors.state) setFieldErrors((p) => ({ ...p, state: '' }));
                      }}
                      maxLength={50}
                      required
                    />
                    {fieldErrors.state && <span className="err">{fieldErrors.state}</span>}
                  </div>
                </div>

                <div className="fld" style={{ maxWidth: 220 }}>
                  <label htmlFor="rec-pin">6-Digit PIN Code <span style={{ color: '#DC2626' }}>*</span></label>
                  <input
                    id="rec-pin"
                    type="text"
                    inputMode="numeric"
                    placeholder="600001"
                    value={pincode}
                    onChange={(e) => {
                      setPincode(e.target.value.replace(/\D/g, '').slice(0, 6));
                      if (fieldErrors.pincode) setFieldErrors((p) => ({ ...p, pincode: '' }));
                    }}
                    maxLength={6}
                    required
                  />
                  {fieldErrors.pincode && <span className="err">{fieldErrors.pincode}</span>}
                </div>

                {/* GPS "Use My Current Address" Helper Button */}
                <div style={{
                  marginTop: 6,
                  marginBottom: 18,
                  padding: '12px 14px',
                  borderRadius: 6,
                  border: '1px dashed rgba(228, 182, 85, 0.5)',
                  background: 'rgba(228, 182, 85, 0.06)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                    <span style={{ fontSize: '0.84rem', color: 'var(--muted)' }}>
                      Want to auto-detect your street, area, city &amp; PIN?
                    </span>
                    <button
                      type="button"
                      className="btn alt"
                      onClick={handleUseCurrentLocation}
                      disabled={detectingLoc}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', fontSize: '0.86rem' }}
                    >
                      {detectingLoc ? <Loader2 size={15} /> : <Navigation size={15} />}
                      {detectingLoc ? 'Detecting Location...' : 'Use My Current Address'}
                    </button>
                  </div>
                  {locationError && (
                    <p style={{ color: '#DC2626', fontSize: '0.8rem', margin: '8px 0 0' }}>{locationError}</p>
                  )}
                </div>

                {/* Optional Sankalpam & Natchathiram Section (Yaagam / Pooja Box ONLY) */}
                {!isBooks && (
                  <div style={{
                    background: 'rgba(228, 182, 85, 0.05)',
                    border: '1px solid rgba(228, 182, 85, 0.25)',
                    borderRadius: 6,
                    padding: '14px 16px',
                    marginBottom: 18
                  }}>
                    <h4 style={{ margin: '0 0 4px', color: 'var(--head)', fontSize: '1rem', fontFamily: 'var(--font-display)' }}>
                      🪔 Sankalpam &amp; Natchathiram Details <span style={{ fontSize: '0.78rem', fontWeight: 400, color: 'var(--muted)' }}>(Optional)</span>
                    </h4>
                    <p style={{ margin: '0 0 12px', fontSize: '0.8rem', color: 'var(--muted)' }}>
                      Optionally share Name &amp; Birth Star (Natchathiram) for up to 4 family members, or skip directly to save your address.
                    </p>

                    <div style={{ display: 'grid', gap: 10 }}>
                      {sankalpamList.map((person, idx) => (
                        <div key={idx} style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 6, padding: 10 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                            <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--head)' }}>
                              Person {idx + 1}
                            </span>
                            {idx > 0 && (
                              <button
                                type="button"
                                onClick={() => setSankalpamList((p) => p.filter((_, i) => i !== idx))}
                                style={{ background: 'none', border: 'none', color: '#EF4444', fontSize: '0.78rem', cursor: 'pointer' }}
                              >
                                ✕ Remove
                              </button>
                            )}
                          </div>
                          <div className="two" style={{ gap: 10 }}>
                            <input
                              type="text"
                              placeholder="Devotee Name"
                              value={person.name}
                              onChange={(e) => handleSankalpamChange(idx, 'name', e.target.value)}
                              maxLength={60}
                            />
                            <input
                              type="text"
                              list="recovery-nakshatra-options"
                              placeholder="Natchathiram (e.g. Rohini)"
                              value={person.natchathiram}
                              onChange={(e) => handleSankalpamChange(idx, 'natchathiram', e.target.value)}
                              maxLength={50}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    {sankalpamList.length < 4 && (
                      <button
                        type="button"
                        onClick={() => setSankalpamList((p) => [...p, { name: '', natchathiram: '' }])}
                        style={{
                          marginTop: 10,
                          width: '100%',
                          padding: '8px 12px',
                          background: 'transparent',
                          border: '1px dashed var(--gold)',
                          color: 'var(--head)',
                          borderRadius: 4,
                          fontSize: '0.84rem',
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        + Add Family Member
                      </button>
                    )}

                    <datalist id="recovery-nakshatra-options">
                      {NAKSHATRAS.map((star) => (
                        <option key={star} value={star} />
                      ))}
                    </datalist>
                  </div>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
                  <Button type="submit" loading={submitting} disabled={submitting}>
                    Submit Delivery Details
                  </Button>
                  <Link
                    to={buildContactUrl()}
                    className="btn alt"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  >
                    <HelpCircle size={16} /> Contact Us / Any Issue?
                  </Link>
                </div>
              </form>
            )}
          </>
        )}
      </div>

      {/* Location Preview & Edit Confirmation Modal */}
      {locationPreview && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.65)',
            display: 'grid',
            placeItems: 'center',
            padding: 16,
            zIndex: 1000
          }}
        >
          <div className="card" style={{ maxWidth: 520, width: '100%', padding: 24, position: 'relative' }}>
            <button
              type="button"
              onClick={() => setLocationPreview(null)}
              aria-label="Close location preview"
              style={{ position: 'absolute', top: 14, right: 14, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)' }}
            >
              <X size={20} />
            </button>

            <h3 style={{ marginTop: 0, color: 'var(--head)', fontFamily: 'var(--font-display)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Navigation size={18} /> Review Detected Address
            </h3>
            <p style={{ fontSize: '0.84rem', color: 'var(--muted)', marginBottom: 14 }}>
              Check or adjust your detected address below (add your Door / Flat No. if missing). Press <strong>OK, Use This Address</strong> to fill it into the form — you can still edit any field before submitting.
            </p>

            {locationPreview.rawDisplay && (
              <div style={{ fontSize: '0.78rem', color: 'var(--muted)', background: 'rgba(228,182,85,0.08)', padding: '8px 10px', borderRadius: 4, marginBottom: 12 }}>
                Detected: {locationPreview.rawDisplay}
              </div>
            )}

            <div className="fld">
              <label>Door / Flat No. &amp; Building</label>
              <input
                type="text"
                placeholder="Add Door / Flat No. (e.g. No. 12, Flat 2A)"
                value={locationPreview.doorFlat}
                onChange={(e) => setLocationPreview((p) => ({ ...p, doorFlat: e.target.value }))}
              />
            </div>
            <div className="fld">
              <label>Street &amp; Area</label>
              <input
                type="text"
                value={locationPreview.streetArea}
                onChange={(e) => setLocationPreview((p) => ({ ...p, streetArea: e.target.value }))}
              />
            </div>
            <div className="two">
              <div className="fld">
                <label>City</label>
                <input
                  type="text"
                  value={locationPreview.city}
                  onChange={(e) => setLocationPreview((p) => ({ ...p, city: e.target.value }))}
                />
              </div>
              <div className="fld">
                <label>State</label>
                <input
                  type="text"
                  value={locationPreview.state}
                  onChange={(e) => setLocationPreview((p) => ({ ...p, state: e.target.value }))}
                />
              </div>
            </div>
            <div className="fld" style={{ maxWidth: 200 }}>
              <label>PIN Code</label>
              <input
                type="text"
                maxLength={6}
                value={locationPreview.pincode}
                onChange={(e) => setLocationPreview((p) => ({ ...p, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
              />
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 14 }}>
              <Button variant="alt" type="button" onClick={() => setLocationPreview(null)}>
                Cancel
              </Button>
              <Button type="button" onClick={handleConfirmLocationPreview}>
                OK, Use This Address
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default UpdateOrderDetailsPage;
