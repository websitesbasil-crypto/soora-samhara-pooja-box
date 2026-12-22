import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminService } from '../services/adminService';
import { useCategoryFilter } from '../context/CategoryFilterContext';
import StatCard from '../components/molecules/StatCard';
import Badge from '../components/atoms/Badge';
import Button from '../components/atoms/Button';
import Modal from '../components/molecules/Modal';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  IndianRupee,
  MessageCircle,
  Phone,
  PlusCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  UserCheck
} from 'lucide-react';

const getTodayISO = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const RazorpayRecoveryPage = () => {
  const { activeCategory, categoryLabel, isFiltered } = useCategoryFilter();

  const [fromDate, setFromDate] = useState('2026-11-24');
  const [toDate, setToDate] = useState(getTodayISO);
  const [scope, setScope] = useState('ssk');
  const [search, setSearch] = useState('');

  const [missingPayments, setMissingPayments] = useState([]);
  const [filledOrders, setFilledOrders] = useState([]);
  const [viewTab, setViewTab] = useState('pending'); // 'pending' | 'wa_sent' | 'not_sent' | 'filled_by_customer'
  const [summary, setSummary] = useState({
    totalCapturedInRange: 0,
    totalAllGatewayCaptured: 0,
    alreadyInDatabase: 0,
    missingCount: 0,
    waSentCount: 0,
    filledByCustomerCount: 0,
    totalMissingAmountInRupees: 0
  });
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [recoveredBanner, setRecoveredBanner] = useState(null);

  const [selectedTxIds, setSelectedTxIds] = useState([]);
  const [waSending, setWaSending] = useState(false);

  // Products list for category/product dropdown in completion modal
  const [allProducts, setAllProducts] = useState([]);

  // Active recovery modal state
  const [selectedTx, setSelectedTx] = useState(null);
  const [form, setForm] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  useEffect(() => {
    adminService.getProducts('all')
      .then((res) => {
        if (res?.success && Array.isArray(res.data)) {
          setAllProducts(res.data);
        }
      })
      .catch(() => {});
  }, []);

  const fetchMissing = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setFetchError('');
    try {
      const res = await adminService.getMissingRazorpayPayments({
        from: fromDate,
        to: toDate,
        category: activeCategory,
        scope,
        search
      });
      if (res?.success && res.data) {
        setMissingPayments(res.data.missingPayments || []);
        setFilledOrders(res.data.filledByCustomerOrders || []);
        setSummary(res.data.summary || {
          totalCapturedInRange: 0,
          totalAllGatewayCaptured: 0,
          alreadyInDatabase: 0,
          missingCount: 0,
          waSentCount: 0,
          filledByCustomerCount: 0,
          totalMissingAmountInRupees: 0
        });
        if (!silent) setSelectedTxIds([]);
      }
    } catch (err) {
      setFetchError(err.message || 'Unable to fetch Razorpay transactions.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchMissing();
  }, [activeCategory, scope]);

  const handleSendWhatsAppRecovery = async (txList, channel = 'msg91') => {
    if (!txList || txList.length === 0) return;
    setWaSending(true);
    setFetchError('');
    try {
      const res = await adminService.sendRazorpayRecoveryWhatsApp({
        payments: txList,
        channel
      });
      if (channel === 'whatsapp_link' && res?.data?.waMeUrl) {
        window.open(res.data.waMeUrl, '_blank', 'noopener,noreferrer');
      }
      setRecoveredBanner({
        orderNumber: txList.length === 1 ? (txList[0].orderNumber || txList[0].razorpayPaymentId) : `${txList.length} payments`,
        customerName: txList.length === 1 ? (txList[0].customer?.name || 'Customer') : 'Selected Customers',
        amountInRupees: txList.reduce((s, t) => s + Number(t.amountInRupees || 0), 0),
        customText: `WhatsApp recovery message triggered for ${res?.data?.sentCount || txList.length} Razorpay payment(s).`
      });
      await fetchMissing({ silent: true });
    } catch (err) {
      setFetchError(err.message || 'Failed to send WhatsApp recovery via MSG91.');
    } finally {
      setWaSending(false);
    }
  };

  const toggleSelectTx = (payId) => {
    setSelectedTxIds((prev) =>
      prev.includes(payId) ? prev.filter((id) => id !== payId) : [...prev, payId]
    );
  };

  const toggleSelectAllTx = () => {
    if (selectedTxIds.length === missingPayments.length && missingPayments.length > 0) {
      setSelectedTxIds([]);
    } else {
      setSelectedTxIds(missingPayments.map((t) => t.razorpayPaymentId));
    }
  };

  const openRecoveryModal = (tx) => {
    setSelectedTx(tx);
    setSubmitError('');

    const matchingProd = allProducts.find((p) => p.category === tx.category && p.isActive)
      || allProducts.find((p) => p.category === tx.category)
      || allProducts[0];

    setForm({
      category: tx.category || 'yaagam',
      productId: matchingProd?._id || '',
      quantity: tx.quantity || 1,
      name: tx.customer?.name || '',
      phone: tx.customer?.phone || '',
      email: tx.customer?.email || '',
      address: tx.customer?.address || '',
      city: tx.customer?.city || '',
      state: tx.customer?.state || 'Tamil Nadu',
      pincode: tx.customer?.pincode || '',
      sankalpamDetails: [
        { name: '', natchathiram: '' },
        { name: '', natchathiram: '' },
        { name: '', natchathiram: '' },
        { name: '', natchathiram: '' }
      ],
      adminNotes: '',
      sendNotification: false
    });
  };

  const handleCategoryChange = (nextCategory) => {
    const prod = allProducts.find((p) => p.category === nextCategory && p.isActive)
      || allProducts.find((p) => p.category === nextCategory);
    setForm((prev) => ({
      ...prev,
      category: nextCategory,
      productId: prod?._id || ''
    }));
  };

  const handleSankalpamChange = (idx, field, val) => {
    setForm((prev) => {
      const next = [...prev.sankalpamDetails];
      next[idx] = { ...next[idx], [field]: val };
      return { ...prev, sankalpamDetails: next };
    });
  };

  const handleRecoverSubmit = async (e) => {
    e.preventDefault();
    if (!selectedTx || !form) return;

    setSubmitError('');
    const cleanPhone = String(form.phone || '').replace(/[\s-]/g, '').replace(/^\+?91/, '');
    if (form.name.trim().length < 2) return setSubmitError('Enter customer full name (min 2 characters).');
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) return setSubmitError('Enter a valid 10-digit Indian mobile number.');
    if (form.address.trim().length < 5) return setSubmitError('Enter complete delivery street address.');
    if (form.city.trim().length < 2) return setSubmitError('Enter city.');
    if (form.state.trim().length < 2) return setSubmitError('Enter state.');
    if (!/^\d{6}$/.test(String(form.pincode || '').trim())) return setSubmitError('Enter a valid 6-digit PIN code.');

    setSubmitting(true);
    try {
      const res = await adminService.recoverMissingRazorpayOrder({
        razorpayPaymentId: selectedTx.razorpayPaymentId,
        category: form.category,
        productId: form.productId || undefined,
        quantity: Math.max(1, parseInt(form.quantity, 10) || 1),
        customer: {
          name: form.name.trim(),
          phone: cleanPhone,
          email: form.email.trim(),
          address: form.address.trim(),
          city: form.city.trim(),
          state: form.state.trim(),
          pincode: String(form.pincode).trim()
        },
        sankalpamDetails: form.category === 'books'
          ? []
          : form.sankalpamDetails.filter((s) => s.name.trim() || s.natchathiram.trim()),
        sendNotification: form.sendNotification,
        adminNotes: form.adminNotes.trim()
      });

      if (res?.success && res.data?.order) {
        const createdOrder = res.data.order;
        // Remove recovered item immediately from pending table and update summary
        setMissingPayments((prev) =>
          prev.filter((tx) => tx.razorpayPaymentId !== selectedTx.razorpayPaymentId)
        );
        setSummary((prev) => ({
          ...prev,
          alreadyInDatabase: prev.alreadyInDatabase + 1,
          missingCount: Math.max(0, prev.missingCount - 1),
          totalMissingAmountInRupees: Math.max(
            0,
            prev.totalMissingAmountInRupees - (selectedTx.amountInRupees || 0)
          )
        }));
        setRecoveredBanner({
          orderId: createdOrder._id,
          orderNumber: createdOrder.orderNumber,
          customerName: createdOrder.customer?.name,
          amountInRupees: (createdOrder.totalAmountInPaise || 0) / 100
        });
        setSelectedTx(null);
        setForm(null);
      }
    } catch (err) {
      setSubmitError(err.message || 'Failed to save recovered order.');
      if (err.status === 409) {
        fetchMissing();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-display)', color: '#4A0F1B', fontSize: '1.85rem', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', margin: 0 }}>
            Razorpay Missing Orders Recovery
            {isFiltered && (
              <span style={{ fontSize: '0.78rem', fontFamily: 'inherit', fontWeight: 700, padding: '4px 10px', borderRadius: 999, background: '#4A0F1B', color: '#FFFFFF' }}>
                {categoryLabel}
              </span>
            )}
          </h1>
          <p style={{ color: '#64748B', fontSize: '0.9rem', marginTop: 4 }}>
            Shows captured Razorpay transactions that do not exist in MongoDB yet. Existing database orders are excluded automatically to prevent conflicts.
          </p>
        </div>

        <Button variant="secondary" onClick={fetchMissing} disabled={loading}>
          <RefreshCw size={15} /> {loading ? 'Checking Razorpay...' : 'Refresh from Razorpay'}
        </Button>
      </div>

      {/* KPI Summary Cards */}
      <div className="stat-grid">
        <StatCard
          label="Razorpay Captured (Range)"
          value={summary.totalCapturedInRange}
          subtext={scope === 'ssk' ? `Site orders (${summary.totalAllGatewayCaptured} total on gateway)` : 'All captured payments'}
          icon={CreditCard}
          color="#4A0F1B"
        />
        <StatCard
          label="Already in Database"
          value={summary.alreadyInDatabase}
          subtext="Safely matched & excluded"
          icon={ShieldCheck}
          color="#16A34A"
        />
        <StatCard
          label="Pending Recovery"
          value={summary.missingCount}
          subtext={`WA Sent: ${summary.waSentCount || 0} pending`}
          icon={AlertCircle}
          color="#D97706"
        />
        <StatCard
          label="Filled by Customer"
          value={summary.filledByCustomerCount || 0}
          subtext="Address submitted & saved"
          icon={UserCheck}
          color="#0369A1"
        />
        <StatCard
          label="Pending Recovery Value"
          value={`₹${Number(summary.totalMissingAmountInRupees || 0).toLocaleString('en-IN')}`}
          subtext="Captured amount to reconcile"
          icon={IndianRupee}
          color="#8A3A12"
        />
      </div>

      {/* Success Banner after completing an item */}
      {recoveredBanner && (
        <div
          style={{
            background: '#F0FDF4',
            border: '1px solid #86EFAC',
            color: '#166534',
            padding: '12px 16px',
            borderRadius: 8,
            marginBottom: 16,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <CheckCircle2 size={18} />
            {recoveredBanner.customText ? (
              <span>{recoveredBanner.customText}</span>
            ) : (
              <span>
                Marked complete! Order <strong>{recoveredBanner.orderNumber}</strong> for{' '}
                <strong>{recoveredBanner.customerName}</strong> (₹{recoveredBanner.amountInRupees.toLocaleString('en-IN')}) has been saved.
              </span>
            )}
          </div>
          {recoveredBanner.orderId && (
            <Link
              to={`/admin/orders/${recoveredBanner.orderId}`}
              style={{ fontWeight: 700, color: '#15803D', textDecoration: 'underline', fontSize: '0.88rem' }}
            >
              View Order →
            </Link>
          )}
        </div>
      )}

      {fetchError && (
        <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', padding: '12px 16px', borderRadius: 8, marginBottom: 16 }}>
          {fetchError}
        </div>
      )}

      {/* Filter Bar */}
      <div className="admin-card" style={{ padding: 16 }}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchMissing();
          }}
          className="filter-bar"
          style={{ margin: 0 }}
        >
          <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
            <input
              type="text"
              placeholder="Search payment ID, order #, phone, name, email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="admin-input"
              style={{ width: '100%', paddingLeft: 34 }}
            />
            <Search size={16} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }} />
          </div>

          <select
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="admin-select"
            aria-label="Transaction Scope"
          >
            <option value="ssk">Site Orders (SSK-*)</option>
            <option value="all">All Gateway Captures</option>
          </select>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <label htmlFor="rec-from" style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748B' }}>From</label>
            <input
              id="rec-from"
              type="date"
              value={fromDate}
              max={toDate || undefined}
              onChange={(e) => setFromDate(e.target.value)}
              className="admin-input"
              style={{ padding: '7px 10px' }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <label htmlFor="rec-to" style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748B' }}>To</label>
            <input
              id="rec-to"
              type="date"
              value={toDate}
              min={fromDate || undefined}
              onChange={(e) => setToDate(e.target.value)}
              className="admin-input"
              style={{ padding: '7px 10px' }}
            />
          </div>

          <Button type="submit" variant="primary" loading={loading}>
            Fetch Missing
          </Button>
        </form>
      </div>

      {/* Missing & Filled Transactions Table */}
      <div className="admin-card">
        {(() => {
          const waSentList = missingPayments.filter((t) => Boolean(t.outreach?.lastSentAt));
          const notSentList = missingPayments.filter((t) => !t.outreach?.lastSentAt);
          const visibleMissing =
            viewTab === 'wa_sent' ? waSentList : viewTab === 'not_sent' ? notSentList : missingPayments;

          return (
            <>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
                {[
                  { key: 'pending', label: `Pending Recovery (${missingPayments.length})` },
                  { key: 'wa_sent', label: `WA Sent (${waSentList.length})` },
                  { key: 'not_sent', label: `Not Sent (${notSentList.length})` },
                  { key: 'filled_by_customer', label: `Address Filled by Customer (${filledOrders.length})`, accent: '#0369A1' }
                ].map((tab) => {
                  const active = viewTab === tab.key;
                  const activeBg = tab.accent || '#4A0F1B';
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setViewTab(tab.key)}
                      style={{
                        padding: '6px 12px',
                        borderRadius: 999,
                        border: active ? `1.5px solid ${activeBg}` : '1px solid #CBD5E1',
                        background: active ? activeBg : '#fff',
                        color: active ? '#fff' : (tab.accent || '#334155'),
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {viewTab === 'filled_by_customer' ? (
                <>
                  <div style={{ marginBottom: 12 }}>
                    <h3 style={{ margin: 0 }}>Address Filled by Customer ({filledOrders.length})</h3>
                    <span style={{ fontSize: '0.8rem', color: '#64748B' }}>
                      Razorpay recovery transactions where the customer submitted their full address via WhatsApp link and the order is now saved in MongoDB.
                    </span>
                  </div>
                  <div style={{ overflowX: 'auto' }}>
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Captured / Filled Date</th>
                          <th>Razorpay ID / Order #</th>
                          <th>Customer &amp; Contact</th>
                          <th>Filled Delivery Address</th>
                          <th>Category / Sankalpam</th>
                          <th>Paid (INR)</th>
                          <th>Order</th>
                        </tr>
                      </thead>
                      <tbody>
                        {loading ? (
                          <tr>
                            <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: '#64748B' }}>
                              Loading customer-filled orders...
                            </td>
                          </tr>
                        ) : filledOrders.length === 0 ? (
                          <tr>
                            <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: '#64748B' }}>
                              No Razorpay recovery addresses have been submitted by customers yet in this date/category filter.
                            </td>
                          </tr>
                        ) : (
                          filledOrders.map((ord) => (
                            <tr key={ord._id}>
                              <td style={{ whiteSpace: 'nowrap', fontSize: '0.82rem' }}>
                                <div>{new Date(ord.capturedAt).toLocaleDateString('en-IN')}</div>
                                <span style={{ fontSize: '0.73rem', color: '#0369A1', fontWeight: 600 }}>
                                  Filled: {new Date(ord.completedAt).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                                </span>
                              </td>
                              <td>
                                <div style={{ fontFamily: 'monospace', fontSize: '0.8rem', fontWeight: 700, color: '#1E293B' }}>
                                  {ord.razorpayPaymentId}
                                </div>
                                <Link to={`/admin/orders/${ord._id}`} style={{ fontSize: '0.8rem', color: '#4A0F1B', fontWeight: 700, fontFamily: 'monospace' }}>
                                  {ord.orderNumber}
                                </Link>
                              </td>
                              <td>
                                <div style={{ fontWeight: 600, color: '#1E293B' }}>{ord.customer?.name}</div>
                                <div style={{ fontSize: '0.78rem', color: '#0369A1', fontWeight: 600 }}>{ord.customer?.phone}</div>
                                {ord.customer?.email && <div style={{ fontSize: '0.73rem', color: '#64748B' }}>{ord.customer.email}</div>}
                              </td>
                              <td style={{ maxWidth: 280, fontSize: '0.82rem' }}>
                                <div style={{ color: '#166534', fontWeight: 600 }}>{ord.customer?.address}</div>
                                <div style={{ color: '#475569', fontSize: '0.76rem', marginTop: 2 }}>
                                  {[ord.customer?.city, ord.customer?.state].filter(Boolean).join(', ')} - {ord.customer?.pincode}
                                </div>
                              </td>
                              <td style={{ fontSize: '0.8rem' }}>
                                <Badge status="PAID">
                                  {ord.category === 'pooja_box' ? 'Pooja Box' : ord.category === 'books' ? 'Books' : 'Yaagam'}
                                </Badge>
                                {Array.isArray(ord.sankalpamDetails) && ord.sankalpamDetails.length > 0 && (
                                  <div style={{ fontSize: '0.74rem', color: '#92400E', marginTop: 4 }}>
                                    {ord.sankalpamDetails.map((s) => `${s.name}${s.natchathiram ? ` (${s.natchathiram})` : ''}`).join(', ')}
                                  </div>
                                )}
                              </td>
                              <td style={{ fontWeight: 700, color: '#16A34A', whiteSpace: 'nowrap' }}>
                                ₹{Number(ord.amountInRupees || 0).toLocaleString('en-IN')}
                              </td>
                              <td style={{ whiteSpace: 'nowrap' }}>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#16A34A', fontWeight: 700, fontSize: '0.76rem', marginBottom: 4 }}>
                                  <CheckCircle2 size={14} /> Filled by Customer
                                </span>
                                <div>
                                  <Link to={`/admin/orders/${ord._id}`} style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0369A1', textDecoration: 'underline' }}>
                                    View Order →
                                  </Link>
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
                    <div>
                      <h3 style={{ margin: 0 }}>Missing Razorpay Transactions ({visibleMissing.length})</h3>
                      <span style={{ fontSize: '0.8rem', color: '#64748B' }}>
                        Only unrecorded captured payments are listed · WhatsApp Sent: {summary.waSentCount || 0} · Filled by Customer: {filledOrders.length}
                      </span>
                    </div>
                    {visibleMissing.length > 0 && (
                      <Button
                        variant="primary"
                        onClick={() => {
                          const chosen = selectedTxIds.length > 0
                            ? visibleMissing.filter((m) => selectedTxIds.includes(m.razorpayPaymentId))
                            : visibleMissing;
                          handleSendWhatsAppRecovery(chosen, 'msg91');
                        }}
                        loading={waSending}
                        style={{ background: '#15803D', borderColor: '#15803D', padding: '7px 12px', fontSize: '0.82rem' }}
                      >
                        <MessageCircle size={14} /> Send Bulk WhatsApp ({selectedTxIds.length > 0 ? selectedTxIds.length : visibleMissing.length})
                      </Button>
                    )}
                  </div>

                  <div style={{ overflowX: 'auto' }}>
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th style={{ width: 32 }}>
                            <input
                              type="checkbox"
                              checked={visibleMissing.length > 0 && visibleMissing.every((m) => selectedTxIds.includes(m.razorpayPaymentId))}
                              onChange={() => {
                                const allVisibleSelected = visibleMissing.length > 0 && visibleMissing.every((m) => selectedTxIds.includes(m.razorpayPaymentId));
                                setSelectedTxIds(allVisibleSelected ? [] : visibleMissing.map((t) => t.razorpayPaymentId));
                              }}
                              aria-label="Select all visible missing payments"
                            />
                          </th>
                          <th>Captured Date</th>
                          <th>Razorpay ID / Order #</th>
                          <th>Customer &amp; Contact</th>
                          <th>Location (from Notes)</th>
                          <th>Category / Qty</th>
                          <th>Method</th>
                          <th>Paid (INR)</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {loading ? (
                          <tr>
                            <td colSpan={9} style={{ textAlign: 'center', padding: 36, color: '#64748B' }}>
                              Comparing Razorpay captured payments against database...
                            </td>
                          </tr>
                        ) : visibleMissing.length === 0 ? (
                          <tr>
                            <td colSpan={9} style={{ textAlign: 'center', padding: 36, color: '#16A34A', fontWeight: 600 }}>
                              No missing Razorpay transactions in this tab!
                            </td>
                          </tr>
                        ) : (
                          visibleMissing.map((tx) => {
                            const cleanDigits = String(tx.customer?.phone || '').replace(/\D/g, '');
                            const waDigits = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
                            return (
                              <tr key={tx.razorpayPaymentId}>
                                <td>
                                  <input
                                    type="checkbox"
                                    checked={selectedTxIds.includes(tx.razorpayPaymentId)}
                                    onChange={() => toggleSelectTx(tx.razorpayPaymentId)}
                                    aria-label={`Select ${tx.razorpayPaymentId}`}
                                  />
                                </td>
                                <td style={{ whiteSpace: 'nowrap', fontSize: '0.84rem' }}>
                                  <div>{new Date(tx.capturedAt).toLocaleDateString('en-IN')}</div>
                                  <span style={{ fontSize: '0.75rem', color: '#64748B' }}>
                                    {new Date(tx.capturedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                                  </span>
                                </td>

                                <td>
                                  <div style={{ fontFamily: 'monospace', fontSize: '0.82rem', fontWeight: 700, color: '#1E293B' }}>
                                    {tx.razorpayPaymentId}
                                  </div>
                                  <div style={{ fontSize: '0.78rem', color: '#4A0F1B', fontWeight: 600 }}>
                                    {tx.orderNumber || 'No SSK Order #'}
                                  </div>
                                </td>

                                <td>
                                  <div style={{ fontWeight: 600, color: '#1E293B' }}>
                                    {tx.customer?.name || 'Name not in notes'}
                                  </div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 3, flexWrap: 'wrap' }}>
                                    {tx.customer?.phone && (
                                      <a
                                        href={`tel:${tx.customer.phone}`}
                                        style={{ fontSize: '0.8rem', color: '#0369A1', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 3 }}
                                      >
                                        <Phone size={12} /> {tx.customer.phone}
                                      </a>
                                    )}
                                    {waDigits.length >= 10 && (
                                      <a
                                        href={`https://wa.me/${waDigits}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        style={{ fontSize: '0.75rem', color: '#15803D', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 3 }}
                                      >
                                        <MessageCircle size={12} /> WhatsApp
                                      </a>
                                    )}
                                  </div>
                                  {tx.customer?.email && (
                                    <div style={{ fontSize: '0.75rem', color: '#64748B' }}>{tx.customer.email}</div>
                                  )}
                                </td>

                                <td style={{ fontSize: '0.82rem', color: '#475569' }}>
                                  {[tx.customer?.city, tx.customer?.state].filter(Boolean).join(', ') || '—'}
                                  {tx.customer?.pincode ? ` – ${tx.customer.pincode}` : ''}
                                </td>

                                <td style={{ fontSize: '0.82rem' }}>
                                  <Badge status="PAID">
                                    {tx.category === 'pooja_box' ? 'Pooja Box' : tx.category === 'books' ? 'Books' : 'Yaagam'}
                                  </Badge>
                                  <div style={{ fontSize: '0.76rem', color: '#64748B', marginTop: 4 }}>
                                    Qty: {tx.quantity}
                                    {tx.sankalpamCount > 0 ? ` · ${tx.sankalpamCount} Sankalpam` : ''}
                                  </div>
                                </td>

                                <td style={{ fontSize: '0.82rem' }}>
                                  <span style={{ textTransform: 'uppercase', fontWeight: 600 }}>{tx.method}</span>
                                  {tx.vpa && <div style={{ fontSize: '0.74rem', color: '#64748B' }}>{tx.vpa}</div>}
                                </td>

                                <td style={{ fontWeight: 700, color: '#16A34A', whiteSpace: 'nowrap' }}>
                                  ₹{Number(tx.amountInRupees || 0).toLocaleString('en-IN')}
                                </td>

                                <td>
                                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                                    {waDigits.length >= 10 && (
                                      <Button
                                        variant="primary"
                                        onClick={() => handleSendWhatsAppRecovery([tx], 'msg91')}
                                        disabled={waSending}
                                        style={{ background: '#15803D', borderColor: '#15803D', padding: '7px 10px', fontSize: '0.76rem', whiteSpace: 'nowrap' }}
                                      >
                                        <MessageCircle size={13} /> Send to WhatsApp
                                      </Button>
                                    )}
                                    <Button
                                      variant="alt"
                                      onClick={() => openRecoveryModal(tx)}
                                      style={{ padding: '7px 10px', fontSize: '0.76rem', whiteSpace: 'nowrap' }}
                                    >
                                      <PlusCircle size={13} /> Complete &amp; Add Order
                                    </Button>
                                  </div>
                                  {tx.outreach?.lastSentAt && (
                                    <div style={{ fontSize: '0.72rem', color: '#0369A1', fontWeight: 600, marginTop: 4 }}>
                                      WA Sent ({tx.outreach.sendCount}×) · {new Date(tx.outreach.lastSentAt).toLocaleDateString('en-IN')}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          );
        })()}
      </div>

      {/* COMPLETE & ADD ORDER MODAL */}
      {selectedTx && form && (
        <Modal
          isOpen={Boolean(selectedTx)}
          onClose={() => !submitting && setSelectedTx(null)}
          title={`Recover Order — ${selectedTx.orderNumber || selectedTx.razorpayPaymentId}`}
          maxWidth={700}
        >
          <form onSubmit={handleRecoverSubmit} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', paddingRight: 6 }}>
              {/* Gateway Snapshot */}
              <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 8, padding: '12px 14px', marginBottom: 14, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div style={{ fontSize: '0.76rem', color: '#166534', fontWeight: 700, textTransform: 'uppercase' }}>
                    Verified Razorpay Capture
                  </div>
                  <div style={{ fontFamily: 'monospace', fontSize: '0.85rem', fontWeight: 700, color: '#1E293B' }}>
                    {selectedTx.razorpayPaymentId} · {new Date(selectedTx.capturedAt).toLocaleString('en-IN')}
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '0.75rem', color: '#166534' }}>Authoritative Amount</div>
                  <strong style={{ fontSize: '1.2rem', color: '#15803D' }}>
                    ₹{Number(selectedTx.amountInRupees || 0).toLocaleString('en-IN')}
                  </strong>
                </div>
              </div>

              {submitError && (
                <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', padding: '10px 12px', borderRadius: 6, fontSize: '0.85rem', marginBottom: 14 }}>
                  {submitError}
                </div>
              )}

              {/* Category, Product, Quantity */}
              <div style={{ background: '#FDF2F4', border: '1px solid #FBCFE8', borderRadius: 8, padding: 12, marginBottom: 14 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '150px minmax(0, 1fr) 90px', gap: 10 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#4A0F1B', marginBottom: 4 }}>Category *</label>
                    <select
                      value={form.category}
                      onChange={(e) => handleCategoryChange(e.target.value)}
                      className="admin-select"
                      style={{ width: '100%' }}
                    >
                      <option value="pooja_box">Pooja Box</option>
                      <option value="yaagam">Yaagam</option>
                      <option value="books">Books</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#4A0F1B', marginBottom: 4 }}>Product *</label>
                    <select
                      value={form.productId}
                      onChange={(e) => setForm({ ...form, productId: e.target.value })}
                      className="admin-select"
                      style={{ width: '100%' }}
                    >
                      {allProducts
                        .filter((p) => p.category === form.category || form.category === 'pooja_box')
                        .map((p) => (
                          <option key={p._id} value={p._id}>
                            {p.name} (₹{((p.priceInPaise || 0) / 100).toLocaleString('en-IN')})
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#4A0F1B', marginBottom: 4 }}>Qty *</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={form.quantity}
                      onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                      className="admin-input"
                      style={{ width: '100%' }}
                      required
                    />
                  </div>
                </div>
              </div>

              {/* Customer Contact & Address */}
              <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: 14, marginBottom: 14 }}>
                <h4 style={{ margin: '0 0 10px', fontSize: '0.92rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <UserCheck size={16} color="#4A0F1B" /> Customer & Delivery Details
                </h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, marginBottom: 10 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#475569', marginBottom: 4 }}>Full Name *</label>
                    <input
                      type="text"
                      required
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      className="admin-input"
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#475569', marginBottom: 4 }}>Mobile (10 Digits) *</label>
                    <input
                      type="tel"
                      required
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      className="admin-input"
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#475569', marginBottom: 4 }}>Email Address</label>
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      className="admin-input"
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>

                <div style={{ marginBottom: 10 }}>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#B45309', marginBottom: 4 }}>
                    Complete Delivery Street Address * (Confirm with customer)
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    placeholder="Door No., Flat/Building, Street Name, Landmark"
                    className="admin-input"
                    style={{ width: '100%', fontFamily: 'inherit' }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#475569', marginBottom: 4 }}>City *</label>
                    <input
                      type="text"
                      required
                      value={form.city}
                      onChange={(e) => setForm({ ...form, city: e.target.value })}
                      className="admin-input"
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#475569', marginBottom: 4 }}>State *</label>
                    <input
                      type="text"
                      required
                      value={form.state}
                      onChange={(e) => setForm({ ...form, state: e.target.value })}
                      className="admin-input"
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#475569', marginBottom: 4 }}>PIN Code *</label>
                    <input
                      type="text"
                      maxLength={6}
                      required
                      value={form.pincode}
                      onChange={(e) => setForm({ ...form, pincode: e.target.value.replace(/\D/g, '') })}
                      className="admin-input"
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>
              </div>

              {/* Sankalpam Details (Yaagam / Pooja Box only) */}
              {form.category !== 'books' && (
                <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 8, padding: 12, marginBottom: 14 }}>
                  <h4 style={{ margin: '0 0 8px', fontSize: '0.9rem', color: '#92400E', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Sparkles size={15} color="#D97706" /> Sankalpam Details (Optional — {selectedTx.sankalpamCount || 0} indicated in notes)
                  </h4>
                  <div style={{ display: 'grid', gap: 8 }}>
                    {form.sankalpamDetails.map((p, idx) => (
                      <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        <input
                          type="text"
                          value={p.name}
                          onChange={(e) => handleSankalpamChange(idx, 'name', e.target.value)}
                          placeholder={`Member ${idx + 1} Name`}
                          className="admin-input"
                          style={{ width: '100%', padding: '6px 10px' }}
                        />
                        <input
                          type="text"
                          value={p.natchathiram}
                          onChange={(e) => handleSankalpamChange(idx, 'natchathiram', e.target.value)}
                          placeholder={`Member ${idx + 1} Natchathiram`}
                          className="admin-input"
                          style={{ width: '100%', padding: '6px 10px' }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Notes & Optional Notification */}
              <div style={{ display: 'grid', gap: 10, marginBottom: 8 }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#475569', marginBottom: 4 }}>
                    Admin Verification Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={form.adminNotes}
                    onChange={(e) => setForm({ ...form, adminNotes: e.target.value })}
                    placeholder="e.g. Called devotee and confirmed flat number"
                    className="admin-input"
                    style={{ width: '100%' }}
                  />
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', color: '#334155', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={form.sendNotification}
                    onChange={(e) => setForm({ ...form, sendNotification: e.target.checked })}
                  />
                  Send confirmation email / WhatsApp to customer after saving
                </label>
              </div>
            </div>

            <div style={{ flexShrink: 0, display: 'flex', justifyContent: 'flex-end', gap: 10, borderTop: '1px solid #E2E8F0', paddingTop: 12, marginTop: 10, background: '#fff' }}>
              <Button type="button" variant="secondary" disabled={submitting} onClick={() => setSelectedTx(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={submitting}>
                <CheckCircle2 size={15} /> Save & Mark Complete
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

export default RazorpayRecoveryPage;
