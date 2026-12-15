import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import Modal from './Modal';
import Button from '../atoms/Button';
import { adminService } from '../../services/adminService';

export const ExportOrdersModal = ({
  isOpen,
  onClose,
  defaultCategory = 'all',
  defaultStartDate = '',
  defaultEndDate = ''
}) => {
  const [category, setCategory] = useState(defaultCategory);
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [endDate, setEndDate] = useState(defaultEndDate);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setCategory(defaultCategory || 'all');
      setStartDate(defaultStartDate || '');
      setEndDate(defaultEndDate || '');
      setError('');
    }
  }, [isOpen, defaultCategory, defaultStartDate, defaultEndDate]);

  const handleDownload = async (e) => {
    e.preventDefault();
    setError('');
    if (startDate && endDate && startDate > endDate) {
      setError('From Date cannot be after To Date.');
      return;
    }

    setExporting(true);
    try {
      const blob = await adminService.exportOrdersCSV({
        category,
        startDate,
        endDate
      });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const datePart = startDate || endDate
        ? `_${startDate || 'start'}_to_${endDate || 'today'}`
        : '';
      a.download = `sri_sankara_orders_${category}${datePart}_${Date.now()}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to export CSV.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={() => !exporting && onClose()} title="Export Orders (CSV)" maxWidth={460}>
      <form onSubmit={handleDownload} style={{ display: 'grid', gap: 16 }}>
        <p style={{ margin: 0, fontSize: '0.86rem', color: '#64748B', lineHeight: 1.5 }}>
          Choose a category and optional date range to download matching orders as CSV.
        </p>

        {error && (
          <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', padding: '8px 12px', borderRadius: 6, fontSize: '0.84rem' }}>
            {error}
          </div>
        )}

        <div>
          <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#334155', marginBottom: 8 }}>
            Category
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
            {[
              { value: 'all', label: 'All' },
              { value: 'pooja_box', label: 'Pooja Box' },
              { value: 'yaagam', label: 'Yaagam' },
              { value: 'books', label: 'Books' }
            ].map((opt) => {
              const active = category === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setCategory(opt.value)}
                  style={{
                    padding: '9px 12px',
                    borderRadius: 8,
                    border: active ? '1.5px solid #4A0F1B' : '1px solid #CBD5E1',
                    background: active ? '#4A0F1B' : '#FFFFFF',
                    color: active ? '#FFFFFF' : '#334155',
                    fontSize: '0.86rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <label htmlFor="export-from-date" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#334155', marginBottom: 6 }}>
              From Date
            </label>
            <input
              id="export-from-date"
              type="date"
              value={startDate}
              max={endDate || undefined}
              onChange={(e) => setStartDate(e.target.value)}
              className="admin-input"
              style={{ width: '100%' }}
            />
          </div>
          <div>
            <label htmlFor="export-to-date" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#334155', marginBottom: 6 }}>
              To Date
            </label>
            <input
              id="export-to-date"
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(e) => setEndDate(e.target.value)}
              className="admin-input"
              style={{ width: '100%' }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, borderTop: '1px solid #E2E8F0', paddingTop: 14 }}>
          <div>
            {(startDate || endDate) && (
              <button
                type="button"
                onClick={() => {
                  setStartDate('');
                  setEndDate('');
                }}
                style={{ background: 'none', border: 'none', color: '#64748B', fontSize: '0.82rem', cursor: 'pointer', textDecoration: 'underline', padding: 0 }}
              >
                Clear dates
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <Button type="button" variant="secondary" disabled={exporting} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={exporting}>
              <Download size={15} /> Download CSV
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
};

export default ExportOrdersModal;
