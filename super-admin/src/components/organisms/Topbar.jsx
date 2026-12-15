import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { useCategoryFilter } from '../../context/CategoryFilterContext';
import { LogOut, Menu, LayoutGrid, Flame, BookOpen, Package } from 'lucide-react';
import { Button } from '../atoms/Button';

const CATEGORY_ICONS = {
  all: LayoutGrid,
  pooja_box: Package,
  yaagam: Flame,
  books: BookOpen
};

export const Topbar = ({ onToggleMobile }) => {
  const { adminUser, logout } = useAuth();
  const { activeCategory, setCategory, CATEGORY_OPTIONS } = useCategoryFilter();

  return (
    <header className="admin-topbar" style={{ flexWrap: 'wrap', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <button
          onClick={onToggleMobile}
          style={{
            display: 'none',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: 4
          }}
          className="mobile-btn"
        >
          <Menu size={22} />
        </button>
        <div>
          <span style={{ fontSize: '0.85rem', color: '#64748B' }}>Signed in as: </span>
          <strong style={{ color: '#1E293B' }}>{adminUser?.name || 'Administrator'}</strong>
          <span className="role-pill" style={{ marginLeft: 8 }}>
            {adminUser?.role?.replace('_', ' ') || 'Staff'}
          </span>
        </div>
      </div>

      {/* Global Category Filter Pills */}
      <nav
        aria-label="Filter Admin by Category"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          padding: 4,
          background: '#F1F5F9',
          border: '1px solid #E2E8F0',
          borderRadius: 999
        }}
      >
        {CATEGORY_OPTIONS.map((opt) => {
          const Icon = CATEGORY_ICONS[opt.value] || LayoutGrid;
          const isActive = activeCategory === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => setCategory(opt.value)}
              aria-pressed={isActive}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 14px',
                borderRadius: 999,
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.8rem',
                fontWeight: isActive ? 700 : 500,
                background: isActive ? '#4A0F1B' : 'transparent',
                color: isActive ? '#FFFFFF' : '#475569',
                boxShadow: isActive ? '0 2px 6px rgba(74, 15, 27, 0.25)' : 'none',
                transition: 'all 0.15s ease'
              }}
            >
              <Icon size={14} />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </nav>

      <Button
        variant="secondary"
        onClick={logout}
        style={{ fontSize: '0.82rem', padding: '6px 12px' }}
      >
        <LogOut size={15} style={{ marginRight: 6 }} /> Sign Out
      </Button>
    </header>
  );
};

export default Topbar;
