import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  MapPinOff,
  CheckCircle2,
  MessageCircle,
  UserCheck,
  Clock,
  Copy,
  Edit3,
  Mail,
  Send,
  RefreshCw,
  Search,
  Sparkles,
  ExternalLink,
  PlusCircle,
  Trash2,
  ArrowUpRight,
  GitCompare
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { useCategoryFilter } from '../context/CategoryFilterContext';
import StatCard from '../components/molecules/StatCard';
import Badge from '../components/atoms/Badge';
import Button from '../components/atoms/Button';
import Modal from '../components/molecules/Modal';

const getTodayISO = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const MissingAddressPage = () => {
  const { activeCategory, categoryLabel, isFiltered } = useCategoryFilter();

  const [fromDate, setFromDate] = useState('2026-12-16');
  const [toDate, setToDate] = useState(getTodayISO);
  // 'pending' | 'wa_sent' | 'filled_by_customer' | 'completed' | 'all' | 'manual_test' | 'compare'
  const [statusTab, setStatusTab] = useState('pending');
  const [search, setSearch] = useState('');

  const [orders, setOrders] = useState([]);
  const [summary, setSummary] = useState({
    totalAffected: 0,
    pendingCount: 0,
    waSentCount: 0,
    filledByCustomerCount: 0,
    autoFilledOrAdminCount: 0,
    completedCount: 0,
    repeatRecoverableCount: 0,
    withEmailCount: 0,
    manualTestCount: 0,
    msg91TemplateConfigured: false
  });
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [sendingOrderId, setSendingOrderId] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [banner, setBanner] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedOrderId, setCopiedOrderId] = useState('');

  useEffect(() => {
    if (!banner) return undefined;
    const timer = setTimeout(() => setBanner(null), 4000);
    return () => clearTimeout(timer);
  }, [banner]);

  // Manual edit modal
  const [editingOrder, setEditingOrder] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState('');

  // Manual Test Entry creation modal
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualSubmitting, setManualSubmitting] = useState(false);
  const [manualError, setManualError] = useState('');
  const [manualForm, setManualForm] = useState({
    name: '',
    phone: '',
    email: '',
    category: 'yaagam',
    amountInRupees: '2500',
    city: 'Chennai',
    state: 'Tamil Nadu',
    pincode: '600001'
  });

  // Compare Existing vs New tab state
  const [compareFilter, setCompareFilter] = useState('all'); // 'all' | 'pending_push_existing' | 'customer_diff' | 'verified'
  const [comparisons, setComparisons] = useState([]);
  const [compareSummary, setCompareSummary] = useState({
    totalMatches: 0,
    pendingPushCount: 0,
    diffCount: 0,
    verifiedCount: 0
  });
  const [compareLoading, setCompareLoading] = useState(false);

  const fetchOrders = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setErrorMsg('');
    try {
      const apiStatus = statusTab === 'compare' ? 'pending' : statusTab;
      const res = await adminService.getMissingAddressOrders({
        from: fromDate,
        to: toDate,
        category: activeCategory,
        status: apiStatus,
        search
      });
      if (res?.success && res.data) {
        setOrders(res.data.orders || []);
        setSummary(res.data.summary || summary);
        if (!silent) setSelectedIds([]);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Unable to fetch missing address orders.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const fetchComparisons = async () => {
    setCompareLoading(true);
    setErrorMsg('');
    try {
      const res = await adminService.getCustomerComparisons({
        from: fromDate,
        to: toDate,
        category: activeCategory,
        filter: compareFilter,
        search
      });
      if (res?.success && res.data) {
        setComparisons(res.data.comparisons || []);
        setCompareSummary(res.data.summary || {
          totalMatches: 0,
          pendingPushCount: 0,
          diffCount: 0,
          verifiedCount: 0
        });
      }
    } catch (err) {
      setErrorMsg(err.message || 'Unable to load customer comparison list.');
    } finally {
      setCompareLoading(false);
    }
  };

  const refreshActiveView = async ({ silent = false } = {}) => {
    await fetchOrders({ silent });
    if (statusTab === 'compare') {
      await fetchComparisons();
    }
  };

  useEffect(() => {
    if (statusTab === 'compare') {
      fetchOrders();
      fetchComparisons();
    } else {
      fetchOrders();
    }
  }, [activeCategory, statusTab]);

  useEffect(() => {
    if (statusTab === 'compare') {
      fetchComparisons();
    }
  }, [compareFilter]);

  const completionPct = summary.totalAffected > 0
    ? Math.round((summary.completedCount / summary.totalAffected) * 100)
    : 0;

  const toggleSelect = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllVisible = () => {
    if (selectedIds.length === orders.length && orders.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(orders.map((o) => o._id));
    }
  };

  const handleBackfillRepeat = async () => {
    if (!window.confirm(`Auto-fill addresses for ${summary.repeatRecoverableCount} repeat customer order(s) using saved addresses from earlier orders?`)) {
      return;
    }
    setActionBusy(true);
    setBanner(null);
    setErrorMsg('');
    try {
      const res = await adminService.backfillRepeatAddresses({
        from: fromDate,
        to: toDate,
        category: activeCategory
      });
      setBanner({ type: 'success', text: res.message || 'Repeat customer backfill finished.' });
      await refreshActiveView();
    } catch (err) {
      setErrorMsg(err.message || 'Repeat customer backfill failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSendWhatsAppSingle = async (ord) => {
    setErrorMsg('');
    setSendingOrderId(ord._id);
    try {
      const res = await adminService.sendMissingAddressOutreach({
        orderIds: [ord._id],
        channel: 'msg91'
      });
      const nowIso = new Date().toISOString();
      const wasAlreadySent = Boolean(ord.isWaSent);

      // Update just this row and summary count in place so scroll position & table stay completely still
      setOrders((prev) =>
        prev.map((item) =>
          item._id === ord._id
            ? {
                ...item,
                isWaSent: true,
                addressRecovery: {
                  ...(item.addressRecovery || {}),
                  originallyMissingAddress: true,
                  lastSentAt: nowIso,
                  lastChannel: 'msg91',
                  sendCount: (item.addressRecovery?.sendCount || 0) + 1
                }
              }
            : item
        )
      );

      if (!wasAlreadySent && !ord.isManualTestEntry) {
        setSummary((prev) => ({
          ...prev,
          waSentCount: (prev.waSentCount || 0) + 1
        }));
      }

      setBanner({
        type: 'success',
        text: res?.data?.simulated
          ? `[Simulated Mode] WhatsApp payload prepared for ${ord.customer?.name} (${ord.orderNumber}).`
          : `WhatsApp sent via MSG91 to ${ord.customer?.name} (${ord.customer?.phone}) — ${ord.orderNumber}.`
      });
    } catch (err) {
      setErrorMsg(err.message || 'Failed to dispatch MSG91 WhatsApp message.');
    } finally {
      setSendingOrderId('');
    }
  };

  const handleBulkSend = async (channel) => {
    const targetIds = selectedIds.length > 0
      ? selectedIds
      : orders.filter((o) => o.isMissingAddress).map((o) => o._id);

    if (targetIds.length === 0) {
      setErrorMsg('No pending orders selected to send.');
      return;
    }

    const label = channel === 'email' ? 'Brevo Email' : 'MSG91 WhatsApp Template';
    if (!window.confirm(`Send ${label} recovery link to ${targetIds.length} selected order(s)?`)) {
      return;
    }

    setActionBusy(true);
    setBanner(null);
    setErrorMsg('');
    try {
      const res = await adminService.sendMissingAddressOutreach({
        orderIds: targetIds,
        channel
      });
      setBanner({ type: 'success', text: res.message || `Sent outreach to ${targetIds.length} order(s).` });
      await fetchOrders({ silent: true });
    } catch (err) {
      setErrorMsg(err.message || `Bulk ${label} dispatch failed.`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleCopyLink = async (ord) => {
    try {
      await navigator.clipboard.writeText(ord.updateUrl);
      setCopiedOrderId(ord._id);
      setTimeout(() => setCopiedOrderId(''), 2000);
    } catch {
      window.prompt('Copy self-service update link:', ord.updateUrl);
    }
  };

  const handleCreateManualTest = async (e) => {
    e.preventDefault();
    setManualError('');
    setManualSubmitting(true);
    try {
      const res = await adminService.createManualTestOrder(manualForm);
      setShowManualModal(false);
      setManualForm({
        name: '',
        phone: '',
        email: '',
        category: 'yaagam',
        amountInRupees: '2500',
        city: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '600001'
      });
      setStatusTab('manual_test');
      setBanner({ type: 'success', text: res.message || 'Manual test entry created.' });
      await fetchOrders();
    } catch (err) {
      setManualError(err.message || 'Unable to create manual test entry.');
    } finally {
      setManualSubmitting(false);
    }
  };

  const handlePromoteTestOrder = async (ord) => {
    if (!window.confirm(`Send "${ord.orderNumber}" (${ord.customer?.name}) into Main Orders & Analytics?`)) return;
    setActionBusy(true);
    setErrorMsg('');
    try {
      const res = await adminService.promoteManualTestOrder(ord._id);
      setBanner({ type: 'success', text: res.message || 'Promoted to Main Orders!' });
      await fetchOrders();
    } catch (err) {
      setErrorMsg(err.message || 'Failed to promote test entry.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteTestOrder = async (ord) => {
    if (!window.confirm(`Delete test entry "${ord.orderNumber}" (${ord.customer?.name}) permanently?`)) return;
    setActionBusy(true);
    setErrorMsg('');
    try {
      const res = await adminService.deleteManualTestOrder(ord._id);
      setBanner({ type: 'success', text: res.message || 'Deleted test entry.' });
      await fetchOrders();
    } catch (err) {
      setErrorMsg(err.message || 'Failed to delete test entry.');
    } finally {
      setActionBusy(false);
    }
  };

  const handlePushComparison = async (row, action) => {
    setActionBusy(true);
    setErrorMsg('');
    setBanner(null);
    try {
      const res = await adminService.pushComparisonDecision(row._id, {
        action,
        existingDetails: row.existingDetails
      });
      setBanner({ type: 'success', text: res.message || `Verified & pushed ${row.orderNumber}.` });
      await refreshActiveView();
    } catch (err) {
      setErrorMsg(err.message || 'Failed to push comparison decision.');
    } finally {
      setActionBusy(false);
    }
  };

  const openEditModal = (ord) => {
    setEditingOrder(ord);
    setEditError('');
    setEditForm({
      name: ord.customer?.name || '',
      phone: ord.customer?.phone || '',
      address: ord.isMissingAddress ? '' : (ord.customer?.address || ''),
      city: ord.customer?.city || '',
      state: ord.customer?.state || 'Tamil Nadu',
      pincode: ord.customer?.pincode || '',
      sankalpamDetails: Array.isArray(ord.sankalpamDetails) && ord.sankalpamDetails.length > 0
        ? ord.sankalpamDetails
        : [{ name: ord.customer?.name || '', natchathiram: '' }]
    });
  };

  const handleSaveManualEdit = async (e) => {
    e.preventDefault();
    if (!editingOrder || !editForm) return;
    setEditError('');
    if (!editForm.address.trim() || editForm.address.trim().length < 5) {
      return setEditError('Please enter complete street delivery address.');
    }
    setEditSubmitting(true);
    try {
      await adminService.updateOrderCustomerDetails(editingOrder._id, {
        customer: {
          name: editForm.name,
          phone: editForm.phone,
          address: editForm.address,
          city: editForm.city,
          state: editForm.state,
          pincode: editForm.pincode
        },
        sankalpamDetails: editingOrder.category === 'books' ? [] : editForm.sankalpamDetails
      });
      setEditingOrder(null);
      setBanner({ type: 'success', text: `Saved address details for ${editingOrder.orderNumber}.` });
      await refreshActiveView();
    } catch (err) {
      setEditError(err.message || 'Failed to update customer details.');
    } finally {
      setEditSubmitting(false);
    }
  };

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-display)', color: 'var(--head)', fontSize: '1.8rem', margin: 0 }}>
            Missing Address Recovery {isFiltered && <span style={{ fontSize: '1rem', color: '#8A3A12', fontWeight: 600 }}>({categoryLabel})</span>}
          </h1>
          <p style={{ color: '#64748B', fontSize: '0.88rem', marginTop: 4 }}>
            Orders from 16 Dec onwards showing <strong>"Verified via checkout"</strong> — send customers a 1-click link, test manually, or compare with existing customer records.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Button variant="primary" onClick={() => { setManualError(''); setShowManualModal(true); }}>
            <PlusCircle size={15} /> + Manual Test Entry
          </Button>
          {summary.repeatRecoverableCount > 0 && (
            <Button variant="alt" onClick={handleBackfillRepeat} loading={actionBusy}>
              <Sparkles size={15} /> Auto-Fill Repeat ({summary.repeatRecoverableCount})
            </Button>
          )}
          <Button variant="secondary" onClick={refreshActiveView} loading={loading || compareLoading}>
            <RefreshCw size={15} /> Refresh
          </Button>
        </div>
      </div>

      {/* Live Statistics Strip */}
      <div className="stat-grid" style={{ marginBottom: 16 }}>
        <StatCard
          label="Total Affected (16 Dec+)"
          value={summary.totalAffected}
          subtext={`${completionPct}% completed overall`}
          icon={MapPinOff}
          color="#4A0F1B"
        />
        <StatCard
          label="Pending Address"
          value={summary.pendingCount}
          subtext="Verified via checkout"
          icon={Clock}
          color="#D97706"
        />
        <StatCard
          label="WhatsApp Sent"
          value={summary.waSentCount}
          subtext={summary.msg91TemplateConfigured ? 'MSG91 template ready' : 'Instant wa.me mode'}
          icon={MessageCircle}
          color="#15803D"
        />
        <StatCard
          label="Filled by Customer"
          value={summary.filledByCustomerCount}
          subtext={`${summary.completedCount} total completed`}
          icon={UserCheck}
          color="#0369A1"
        />
      </div>

      {/* Completion Progress Bar */}
      <div className="admin-card" style={{ padding: '12px 16px', marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', fontWeight: 600, color: '#334155', marginBottom: 6 }}>
          <span>Recovery Progress: {summary.completedCount} of {summary.totalAffected} real orders completed</span>
          <span>
            Customer Link: {summary.filledByCustomerCount} · Repeat/Admin: {summary.autoFilledOrAdminCount} · Test Entries: {summary.manualTestCount || 0}
          </span>
        </div>
        <div style={{ width: '100%', height: 8, background: '#E2E8F0', borderRadius: 99, overflow: 'hidden' }}>
          <div style={{ width: `${completionPct}%`, height: '100%', background: '#16A34A', transition: 'width 0.3s ease' }} />
        </div>
      </div>

      {banner && (
        <div
          role="status"
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            zIndex: 1200,
            maxWidth: 420,
            background: '#166534',
            color: '#FFFFFF',
            padding: '12px 16px',
            borderRadius: 8,
            boxShadow: '0 10px 28px rgba(0, 0, 0, 0.25)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            fontSize: '0.88rem',
            fontWeight: 500
          }}
        >
          <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
          <span>{banner.text}</span>
        </div>
      )}

      {errorMsg && (
        <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', padding: '12px 16px', borderRadius: 8, marginBottom: 16 }}>
          {errorMsg}
        </div>
      )}

      {/* Status Tabs + Date + Search + Bulk Outreach Bar */}
      <div className="admin-card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
          {[
            { key: 'pending', label: `Pending (${summary.pendingCount})` },
            { key: 'wa_sent', label: `WA Sent (${summary.waSentCount})` },
            { key: 'filled_by_customer', label: `Filled by Customer (${summary.filledByCustomerCount})` },
            { key: 'completed', label: `All Completed (${summary.completedCount})` },
            { key: 'all', label: `All (${summary.totalAffected})` },
            { key: 'compare', label: `Compare Existing & Push`, accent: '#0369A1' },
            { key: 'manual_test', label: `Manual Test Entries (${summary.manualTestCount || 0})`, accent: '#7C3AED' }
          ].map((tab) => {
            const active = statusTab === tab.key;
            const activeBg = tab.accent || '#4A0F1B';
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusTab(tab.key)}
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

        <form
          onSubmit={(e) => {
            e.preventDefault();
            refreshActiveView();
          }}
          className="filter-bar"
          style={{ margin: 0, marginBottom: statusTab === 'compare' ? 0 : 12 }}
        >
          <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
            <input
              type="text"
              placeholder="Search order #, phone, name, email, city, pincode..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="admin-input"
              style={{ width: '100%', paddingLeft: 34 }}
            />
            <Search size={16} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }} />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <label htmlFor="ma-from" style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748B' }}>From</label>
            <input
              id="ma-from"
              type="date"
              value={fromDate}
              max={toDate || undefined}
              onChange={(e) => setFromDate(e.target.value)}
              className="admin-input"
              style={{ padding: '7px 10px' }}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <label htmlFor="ma-to" style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748B' }}>To</label>
            <input
              id="ma-to"
              type="date"
              value={toDate}
              min={fromDate || undefined}
              onChange={(e) => setToDate(e.target.value)}
              className="admin-input"
              style={{ padding: '7px 10px' }}
            />
          </div>
          <Button type="submit" variant="primary" loading={loading || compareLoading}>Apply</Button>
        </form>

        {/* Bulk Actions (Orders & Manual Test tabs) */}
        {statusTab !== 'compare' && (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', paddingTop: 10, borderTop: '1px solid #F1F5F9' }}>
            <span style={{ fontSize: '0.82rem', color: '#475569', fontWeight: 600 }}>
              {selectedIds.length > 0 ? `${selectedIds.length} selected` : `Bulk Actions (${orders.filter((o) => o.isMissingAddress).length} pending shown):`}
            </span>
            <Button
              variant="primary"
              onClick={() => handleBulkSend('msg91')}
              disabled={actionBusy}
              style={{ background: '#15803D', borderColor: '#15803D', padding: '7px 12px', fontSize: '0.82rem' }}
            >
              <Send size={14} /> Send Bulk WhatsApp (MSG91)
            </Button>
            <Button
              variant="alt"
              onClick={() => handleBulkSend('email')}
              disabled={actionBusy}
              style={{ padding: '7px 12px', fontSize: '0.82rem' }}
            >
              <Mail size={14} /> Send Bulk Email (Brevo)
            </Button>
          </div>
        )}
      </div>

      {/* COMPARE EXISTING VS NEW DETAILS VIEW */}
      {statusTab === 'compare' ? (
        <div className="admin-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                <GitCompare size={18} color="#0369A1" /> Compare Existing Customer Records &amp; Push ({comparisons.length})
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: '#64748B' }}>
                Side-by-side comparison of matched repeat customers — verify old saved addresses vs. newly entered details before pushing.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {[
                { key: 'all', label: `All (${compareSummary.totalMatches})` },
                { key: 'pending_push_existing', label: `Pending — Push Existing (${compareSummary.pendingPushCount})` },
                { key: 'customer_diff', label: `Customer Diff (${compareSummary.diffCount})` },
                { key: 'verified', label: `Verified (${compareSummary.verifiedCount})` }
              ].map((cf) => (
                <button
                  key={cf.key}
                  type="button"
                  onClick={() => setCompareFilter(cf.key)}
                  style={{
                    padding: '5px 10px',
                    borderRadius: 6,
                    border: compareFilter === cf.key ? '1px solid #0369A1' : '1px solid #CBD5E1',
                    background: compareFilter === cf.key ? '#E0F2FE' : '#fff',
                    color: compareFilter === cf.key ? '#0369A1' : '#475569',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  {cf.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Recent 16 Dec+ Order</th>
                  <th>Existing Saved Customer Record</th>
                  <th>Recent / Customer-Submitted Details</th>
                  <th>Verify &amp; Push</th>
                </tr>
              </thead>
              <tbody>
                {compareLoading ? (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', padding: 36, color: '#64748B' }}>
                      Matching orders against existing customer profiles &amp; earlier orders...
                    </td>
                  </tr>
                ) : comparisons.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', padding: 36, color: '#64748B' }}>
                      No matching existing customer records found in this filter.
                    </td>
                  </tr>
                ) : (
                  comparisons.map((row) => (
                    <tr key={row._id}>
                      <td style={{ whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                        <Link to={`/admin/orders/${row._id}`} style={{ fontWeight: 700, color: '#4A0F1B', fontFamily: 'monospace' }}>
                          {row.orderNumber}
                        </Link>
                        <div style={{ fontSize: '0.75rem', color: '#64748B' }}>
                          {new Date(row.createdAt).toLocaleDateString('en-IN')}
                        </div>
                        <div style={{ marginTop: 4 }}>
                          <Badge status="PAID">{row.category === 'books' ? 'Books' : 'Yaagam'}</Badge>
                        </div>
                        <div style={{ fontWeight: 700, color: '#16A34A', marginTop: 4, fontSize: '0.84rem' }}>
                          ₹{Number(row.totalAmountInRupees || 0).toLocaleString('en-IN')}
                        </div>
                      </td>

                      {/* Existing Record Side */}
                      <td style={{ maxWidth: 280, verticalAlign: 'top', background: '#F8FAFC', borderRadius: 6 }}>
                        <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#0369A1', marginBottom: 4 }}>
                          {row.existingDetails.sourceLabel}
                        </div>
                        <div style={{ fontWeight: 600, color: '#1E293B', fontSize: '0.84rem' }}>{row.existingDetails.name}</div>
                        <div style={{ fontSize: '0.78rem', color: '#475569' }}>{row.existingDetails.phone} {row.existingDetails.email ? `· ${row.existingDetails.email}` : ''}</div>
                        <div style={{ fontSize: '0.82rem', color: '#0F172A', marginTop: 6, fontWeight: 500 }}>
                          {row.existingDetails.address}
                        </div>
                        <div style={{ fontSize: '0.76rem', color: '#64748B', marginTop: 2 }}>
                          {[row.existingDetails.city, row.existingDetails.state].filter(Boolean).join(', ')} - {row.existingDetails.pincode}
                        </div>
                      </td>

                      {/* Recent / Customer-Given Side */}
                      <td style={{ maxWidth: 280, verticalAlign: 'top' }}>
                        <div style={{ marginBottom: 4 }}>
                          {row.comparisonStatus === 'pending_push_existing' ? (
                            <span style={{ background: '#FEF3C7', color: '#92400E', fontSize: '0.72rem', fontWeight: 700, padding: '2px 7px', borderRadius: 4 }}>
                              Pending (Verified via checkout)
                            </span>
                          ) : row.comparisonStatus === 'customer_diff' ? (
                            <span style={{ background: '#E0F2FE', color: '#0369A1', fontSize: '0.72rem', fontWeight: 700, padding: '2px 7px', borderRadius: 4 }}>
                              Customer Entered New Address (Differs)
                            </span>
                          ) : (
                            <span style={{ background: '#DCFCE7', color: '#166534', fontSize: '0.72rem', fontWeight: 700, padding: '2px 7px', borderRadius: 4 }}>
                              Matched &amp; Verified
                            </span>
                          )}
                        </div>
                        <div style={{ fontWeight: 600, color: '#1E293B', fontSize: '0.84rem' }}>{row.recentDetails.name}</div>
                        <div style={{ fontSize: '0.78rem', color: '#475569' }}>{row.recentDetails.phone} {row.recentDetails.email ? `· ${row.recentDetails.email}` : ''}</div>
                        <div style={{ fontSize: '0.82rem', color: row.comparisonStatus === 'pending_push_existing' ? '#D97706' : '#166534', marginTop: 6, fontWeight: 600 }}>
                          {row.recentDetails.address}
                        </div>
                        <div style={{ fontSize: '0.76rem', color: '#64748B', marginTop: 2 }}>
                          {[row.recentDetails.city, row.recentDetails.state].filter(Boolean).join(', ')} - {row.recentDetails.pincode}
                        </div>
                      </td>

                      {/* Verify & Push Actions */}
                      <td style={{ verticalAlign: 'top' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {row.comparisonStatus === 'pending_push_existing' && (
                            <Button
                              variant="primary"
                              onClick={() => handlePushComparison(row, 'use_existing')}
                              disabled={actionBusy}
                              style={{ padding: '6px 10px', fontSize: '0.76rem', whiteSpace: 'nowrap' }}
                            >
                              Verify &amp; Push Existing Address
                            </Button>
                          )}
                          {row.comparisonStatus === 'customer_diff' && (
                            <>
                              <Button
                                variant="primary"
                                onClick={() => handlePushComparison(row, 'approve_new_and_sync')}
                                disabled={actionBusy}
                                style={{ background: '#15803D', borderColor: '#15803D', padding: '6px 10px', fontSize: '0.76rem', whiteSpace: 'nowrap' }}
                              >
                                Approve New &amp; Sync Customer
                              </Button>
                              <Button
                                variant="alt"
                                onClick={() => handlePushComparison(row, 'use_existing')}
                                disabled={actionBusy}
                                style={{ padding: '6px 10px', fontSize: '0.76rem', whiteSpace: 'nowrap' }}
                              >
                                Replace With Existing Address
                              </Button>
                            </>
                          )}
                          {row.comparisonStatus === 'matched_verified' && (
                            <span style={{ color: '#16A34A', fontWeight: 700, fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <CheckCircle2 size={14} /> Verified
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* STANDARD & MANUAL TEST ENTRY ORDERS TABLE */
        <div className="admin-card">
          {statusTab === 'manual_test' && (
            <div style={{ background: '#F5F3FF', border: '1px solid #DDD6FE', color: '#5B21B6', padding: '10px 14px', borderRadius: 6, marginBottom: 14, fontSize: '0.84rem' }}>
              <strong>Manual Test Sandbox:</strong> Entries here are hidden from Main Orders, Revenue, Exports, and Customers until you click <strong>Send to Main</strong>. Use <strong>Send to WhatsApp</strong> or <strong>Test Link</strong> to verify the full flow end-to-end.
            </div>
          )}

          <div style={{ overflowX: 'auto' }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th style={{ width: 34 }}>
                    <input
                      type="checkbox"
                      checked={orders.length > 0 && selectedIds.length === orders.length}
                      onChange={toggleSelectAllVisible}
                      aria-label="Select all visible orders"
                    />
                  </th>
                  <th>Order # &amp; Date</th>
                  <th>Customer &amp; Contact</th>
                  <th>Location / Address</th>
                  <th>Category / Paid</th>
                  <th>Recovery Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: '#64748B' }}>
                      Loading missing address records...
                    </td>
                  </tr>
                ) : orders.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: '#16A34A', fontWeight: 600 }}>
                      {statusTab === 'manual_test'
                        ? 'No Manual Test Entries yet. Click "+ Manual Test Entry" above to test your WhatsApp & address link!'
                        : 'No orders found in this view.'}
                    </td>
                  </tr>
                ) : (
                  orders.map((ord) => (
                    <tr key={ord._id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(ord._id)}
                          onChange={() => toggleSelect(ord._id)}
                          aria-label={`Select ${ord.orderNumber}`}
                        />
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {ord.isManualTestEntry ? (
                          <div>
                            <span style={{ fontWeight: 700, color: '#5B21B6', fontFamily: 'monospace' }}>{ord.orderNumber}</span>
                            <span style={{ marginLeft: 6, background: '#EDE9FE', color: '#5B21B6', fontSize: '0.68rem', fontWeight: 700, padding: '2px 6px', borderRadius: 4 }}>
                              TEST
                            </span>
                          </div>
                        ) : (
                          <Link to={`/admin/orders/${ord._id}`} style={{ fontWeight: 700, color: '#4A0F1B', fontFamily: 'monospace' }}>
                            {ord.orderNumber}
                          </Link>
                        )}
                        <div style={{ fontSize: '0.75rem', color: '#64748B' }}>
                          {new Date(ord.createdAt).toLocaleDateString('en-IN')} · {new Date(ord.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, color: '#1E293B' }}>{ord.customer?.name}</div>
                        <div style={{ fontSize: '0.8rem', color: '#0369A1', fontWeight: 600 }}>{ord.customer?.phone}</div>
                        {ord.customer?.email && <div style={{ fontSize: '0.74rem', color: '#64748B' }}>{ord.customer.email}</div>}
                      </td>
                      <td style={{ maxWidth: 260 }}>
                        {ord.isMissingAddress ? (
                          <span style={{ display: 'inline-block', background: '#FEF3C7', color: '#92400E', fontSize: '0.74rem', fontWeight: 700, padding: '2px 8px', borderRadius: 4, marginBottom: 4 }}>
                            {ord.customer?.address || 'Verified via checkout'}
                          </span>
                        ) : (
                          <div style={{ fontSize: '0.82rem', color: '#166534', fontWeight: 500 }}>{ord.customer?.address}</div>
                        )}
                        <div style={{ fontSize: '0.78rem', color: '#475569' }}>
                          {[ord.customer?.city, ord.customer?.state].filter(Boolean).join(', ')} - {ord.customer?.pincode}
                        </div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <Badge status="PAID">
                          {ord.category === 'books' ? 'Books' : ord.category === 'pooja_box' ? 'Pooja Box' : 'Yaagam'}
                        </Badge>
                        <div style={{ fontWeight: 700, color: '#16A34A', marginTop: 4 }}>
                          ₹{Number(ord.totalAmountInRupees || 0).toLocaleString('en-IN')}
                        </div>
                      </td>
                      <td style={{ fontSize: '0.78rem' }}>
                        {ord.isCompleted ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#16A34A', fontWeight: 700 }}>
                            <CheckCircle2 size={14} />
                            {ord.addressRecovery?.completedVia === 'customer_link'
                              ? 'Filled by Customer'
                              : ord.addressRecovery?.completedVia === 'repeat_backfill'
                                ? 'Repeat Auto-Filled'
                                : ord.addressRecovery?.completedVia?.startsWith('compare_')
                                  ? 'Verified & Pushed'
                                  : 'Admin Updated'}
                          </span>
                        ) : ord.addressRecovery?.lastSentAt ? (
                          <div>
                            <span style={{ color: '#0369A1', fontWeight: 700 }}>Sent ({ord.addressRecovery.sendCount}×)</span>
                            <div style={{ color: '#64748B', fontSize: '0.72rem' }}>
                              {new Date(ord.addressRecovery.lastSentAt).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                            </div>
                          </div>
                        ) : (
                          <span style={{ color: '#D97706', fontWeight: 600 }}>Not Sent Yet</span>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <Button
                            variant="primary"
                            onClick={() => handleSendWhatsAppSingle(ord)}
                            disabled={sendingOrderId === ord._id}
                            style={{ background: '#15803D', borderColor: '#15803D', padding: '6px 10px', fontSize: '0.76rem' }}
                          >
                            <MessageCircle size={13} /> {sendingOrderId === ord._id ? 'Sending...' : 'Send to WhatsApp'}
                          </Button>
                          {ord.waMeUrl && summary.msg91TemplateConfigured && (
                            <a
                              href={ord.waMeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Open wa.me chat directly"
                              style={{ padding: '6px 8px', fontSize: '0.75rem', borderRadius: 6, border: '1px solid #CBD5E1', display: 'inline-flex', alignItems: 'center', gap: 4, textDecoration: 'none', color: '#334155' }}
                            >
                              <ExternalLink size={12} /> wa.me
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handleCopyLink(ord)}
                            style={{ padding: '6px 8px', fontSize: '0.75rem', borderRadius: 6, border: '1px solid #CBD5E1', background: '#fff', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <Copy size={12} /> {copiedOrderId === ord._id ? 'Copied!' : 'Copy Link'}
                          </button>

                          {ord.isManualTestEntry ? (
                            <>
                              <a
                                href={ord.updateUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ padding: '6px 8px', fontSize: '0.75rem', borderRadius: 6, border: '1px solid #DDD6FE', background: '#F5F3FF', color: '#5B21B6', textDecoration: 'none', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                              >
                                <ExternalLink size={12} /> Open Form
                              </a>
                              <button
                                type="button"
                                onClick={() => handlePromoteTestOrder(ord)}
                                disabled={actionBusy}
                                style={{ padding: '6px 8px', fontSize: '0.75rem', borderRadius: 6, border: '1px solid #15803D', background: '#F0FDF4', color: '#15803D', cursor: 'pointer', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                              >
                                <ArrowUpRight size={12} /> Send to Main
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteTestOrder(ord)}
                                disabled={actionBusy}
                                style={{ padding: '6px 8px', fontSize: '0.75rem', borderRadius: 6, border: '1px solid #FCA5A5', background: '#FEF2F2', color: '#DC2626', cursor: 'pointer', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                              >
                                <Trash2 size={12} /> Delete
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openEditModal(ord)}
                              style={{ padding: '6px 8px', fontSize: '0.75rem', borderRadius: 6, border: '1px solid #CBD5E1', background: '#fff', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            >
                              <Edit3 size={12} /> Edit
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CREATE MANUAL TEST ENTRY MODAL */}
      {showManualModal && (
        <Modal
          isOpen={showManualModal}
          onClose={() => !manualSubmitting && setShowManualModal(false)}
          title="Create Manual Test Entry (Sandbox)"
          maxWidth={560}
        >
          <form onSubmit={handleCreateManualTest}>
            <p style={{ fontSize: '0.84rem', color: '#64748B', marginTop: 0 }}>
              Creates an isolated test record showing <strong>"Verified via checkout"</strong> in <em>Manual Test Entries</em>. Test WhatsApp &amp; <code>/update-details</code> safely — then promote it with <strong>Send to Main</strong> or <strong>Delete</strong> it.
            </p>
            {manualError && (
              <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', padding: 10, borderRadius: 6, marginBottom: 12, fontSize: '0.84rem' }}>
                {manualError}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 4 }}>Customer Name *</label>
                <input
                  required
                  className="admin-input"
                  style={{ width: '100%' }}
                  placeholder="e.g. Hari Test"
                  value={manualForm.name}
                  onChange={(e) => setManualForm((p) => ({ ...p, name: e.target.value }))}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 4 }}>WhatsApp Mobile (10 digits) *</label>
                <input
                  required
                  className="admin-input"
                  style={{ width: '100%' }}
                  maxLength={10}
                  placeholder="9840123456"
                  value={manualForm.phone}
                  onChange={(e) => setManualForm((p) => ({ ...p, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))}
                />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 110px', gap: 10, marginBottom: 10 }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 4 }}>Email (Optional)</label>
                <input
                  type="email"
                  className="admin-input"
                  style={{ width: '100%' }}
                  placeholder="test@example.com"
                  value={manualForm.email}
                  onChange={(e) => setManualForm((p) => ({ ...p, email: e.target.value }))}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 4 }}>Category *</label>
                <select
                  className="admin-select"
                  style={{ width: '100%' }}
                  value={manualForm.category}
                  onChange={(e) => {
                    const cat = e.target.value;
                    setManualForm((p) => ({
                      ...p,
                      category: cat,
                      amountInRupees: cat === 'books' ? '300' : '2500'
                    }));
                  }}
                >
                  <option value="yaagam">Yaagam</option>
                  <option value="books">Books</option>
                  <option value="pooja_box">Pooja Box</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 4 }}>Amount (₹) *</label>
                <input
                  type="number"
                  min={1}
                  required
                  className="admin-input"
                  style={{ width: '100%' }}
                  value={manualForm.amountInRupees}
                  onChange={(e) => setManualForm((p) => ({ ...p, amountInRupees: e.target.value }))}
                />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 120px', gap: 10, marginBottom: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 4 }}>City</label>
                <input className="admin-input" style={{ width: '100%' }} value={manualForm.city} onChange={(e) => setManualForm((p) => ({ ...p, city: e.target.value }))} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 4 }}>State</label>
                <input className="admin-input" style={{ width: '100%' }} value={manualForm.state} onChange={(e) => setManualForm((p) => ({ ...p, state: e.target.value }))} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 4 }}>Pincode</label>
                <input className="admin-input" style={{ width: '100%' }} maxLength={6} value={manualForm.pincode} onChange={(e) => setManualForm((p) => ({ ...p, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))} />
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <Button variant="alt" type="button" onClick={() => setShowManualModal(false)} disabled={manualSubmitting}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" loading={manualSubmitting}>
                Create Test Entry
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Manual Edit Modal */}
      {editingOrder && editForm && (
        <Modal
          isOpen={Boolean(editingOrder)}
          onClose={() => !editSubmitting && setEditingOrder(null)}
          title={`Update Delivery Address — ${editingOrder.orderNumber}`}
          maxWidth={600}
        >
          <form onSubmit={handleSaveManualEdit}>
            {editError && (
              <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', padding: 10, borderRadius: 6, marginBottom: 12, fontSize: '0.84rem' }}>
                {editError}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 4 }}>Name</label>
                <input className="admin-input" style={{ width: '100%' }} value={editForm.name} onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 4 }}>Phone</label>
                <input className="admin-input" style={{ width: '100%' }} value={editForm.phone} onChange={(e) => setEditForm((p) => ({ ...p, phone: e.target.value }))} />
              </div>
            </div>
            <div style={{ marginBottom: 10 }}>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 4 }}>Full Street Address *</label>
              <textarea
                rows={3}
                className="admin-input"
                style={{ width: '100%' }}
                value={editForm.address}
                onChange={(e) => setEditForm((p) => ({ ...p, address: e.target.value }))}
                placeholder="Door / Flat No., Building, Street, Area"
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 120px', gap: 10, marginBottom: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 4 }}>City *</label>
                <input className="admin-input" style={{ width: '100%' }} value={editForm.city} onChange={(e) => setEditForm((p) => ({ ...p, city: e.target.value }))} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 4 }}>State *</label>
                <input className="admin-input" style={{ width: '100%' }} value={editForm.state} onChange={(e) => setEditForm((p) => ({ ...p, state: e.target.value }))} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, marginBottom: 4 }}>Pincode *</label>
                <input className="admin-input" style={{ width: '100%' }} maxLength={6} value={editForm.pincode} onChange={(e) => setEditForm((p) => ({ ...p, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))} />
              </div>
            </div>

            {editingOrder.category !== 'books' && (
              <div style={{ marginBottom: 14, padding: 10, background: '#FFFDF5', border: '1px solid #FDE68A', borderRadius: 6 }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#92400E', marginBottom: 8 }}>
                  Sankalpam &amp; Natchathiram (Optional)
                </div>
                {(editForm.sankalpamDetails || []).map((person, idx) => (
                  <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 6 }}>
                    <input
                      className="admin-input"
                      placeholder="Devotee Name"
                      value={person.name}
                      onChange={(e) => {
                        const next = [...editForm.sankalpamDetails];
                        next[idx] = { ...next[idx], name: e.target.value };
                        setEditForm((p) => ({ ...p, sankalpamDetails: next }));
                      }}
                    />
                    <input
                      className="admin-input"
                      placeholder="Natchathiram"
                      value={person.natchathiram}
                      onChange={(e) => {
                        const next = [...editForm.sankalpamDetails];
                        next[idx] = { ...next[idx], natchathiram: e.target.value };
                        setEditForm((p) => ({ ...p, sankalpamDetails: next }));
                      }}
                    />
                  </div>
                ))}
                {editForm.sankalpamDetails.length < 4 && (
                  <button
                    type="button"
                    onClick={() => setEditForm((p) => ({ ...p, sankalpamDetails: [...p.sankalpamDetails, { name: '', natchathiram: '' }] }))}
                    style={{ background: 'none', border: 'none', color: '#92400E', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', padding: 0 }}
                  >
                    + Add Family Member
                  </button>
                )}
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <Button variant="alt" type="button" onClick={() => setEditingOrder(null)} disabled={editSubmitting}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" loading={editSubmitting}>
                Save Details
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

export default MissingAddressPage;
