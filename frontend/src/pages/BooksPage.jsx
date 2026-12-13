import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  BookOpenText,
  CheckCircle2,
  Flame,
  Flower2,
  Gift,
  Home,
  Landmark,
  Languages,
  ShoppingBag,
  Sparkles,
  Sun,
  Users,
  Zap
} from 'lucide-react';
import { bookService } from '../services/bookService';
import { useBookCart } from '../context/BookCartContext';
import { useCustomerAuth } from '../context/CustomerAuthContext';
import { BookCartDrawer } from '../components/books/BookCartDrawer';
import '../styles/books.css';

const ABOUT_ITEMS = [
  { Icon: Flower2, title: '1000 Sacred Names', text: 'Every name of the Vishnu Sahasranamam.' },
  { Icon: BookOpen, title: '1000 Stories', text: 'A story behind each divine name.' },
  { Icon: Landmark, title: 'Rich Mythological Knowledge', text: 'Drawn from Itihasa and Purana.' },
  { Icon: Languages, title: 'Simple and Engaging Tamil', text: 'Easy to read, a joy to share aloud.' },
  { Icon: Users, title: 'A Collection for Every Generation', text: 'For grandparents, parents and children.' }
];

const WHY_ITEMS = [
  { Icon: Sun, title: 'Divine Knowledge', text: 'Discover the meaning and significance behind sacred names.' },
  { Icon: BookOpenText, title: '1000 Stories', text: 'Explore the mythology and stories associated with divine names.' },
  { Icon: Languages, title: 'Simple Tamil', text: 'Engaging language accessible to all generations.' },
  { Icon: Home, title: 'Family Reading', text: 'Introduce children and younger generations to Indian traditions.' },
  { Icon: Flame, title: 'Daily Spiritual Practice', text: 'A meaningful companion for everyday devotional reading.' },
  { Icon: Gift, title: 'Meaningful Gifting', text: 'An ideal gift for spiritual occasions and festivals.' }
];

const formatINR = (paise) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0
  }).format((paise || 0) / 100);

const BookImage = ({ src, alt, volumeLabel }) => {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className="bk-cover-fallback">
        <span style={{ fontSize: '0.75rem', letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: 8 }}>
          Sri Sankara TV
        </span>
        <strong className="bk-tamil" style={{ fontSize: '1.05rem', lineHeight: 1.4 }}>
          1000 நாமங்கள்<br />1000 கதைகள்
        </strong>
        {volumeLabel && (
          <span style={{ marginTop: 12, fontSize: '0.8rem', borderTop: '1px solid rgba(230,205,145,0.4)', paddingTop: 8 }}>
            {volumeLabel}
          </span>
        )}
      </div>
    );
  }
  return <img src={src} alt={alt} onError={() => setFailed(true)} />;
};

export const BooksPage = () => {
  const { add, buyNow, registerCatalog } = useBookCart();
  const { isAuthenticated, openAuthModal } = useCustomerAuth();

  const handleBuyNow = (book, qty = 1) => {
    if (!isAuthenticated) {
      add(book, qty, { silent: true });
      openAuthModal('login');
      return;
    }
    buyNow(book, qty);
  };
  const [books, setBooks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    window.scrollTo(0, 0);
    const loadBooks = async () => {
      try {
        const res = await bookService.getBooks();
        const list = Array.isArray(res?.data) ? res.data : [];
        setBooks(list);
        registerCatalog(list);
      } catch (err) {
        setError(err.message || 'Unable to load books right now.');
      } finally {
        setLoading(false);
      }
    };
    loadBooks();
  }, [registerCatalog]);

  const volumes = useMemo(
    () => books.filter((b) => !b.metadata?.isBundle).sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)),
    [books]
  );
  const bundle = useMemo(
    () => books.find((b) => b.metadata?.isBundle) || null,
    [books]
  );
  const featuredVol = useMemo(
    () => volumes.find((b) => b.metadata?.featured) || volumes[volumes.length - 1] || null,
    [volumes]
  );

  const scrollToId = (id) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="ss-books-root">
      {/* 1. HERO */}
      <section id="ss-top" className="bk-hero">
        <div className="bk-container">
          <div className="bk-hero-grid">
            <div>
              <div className="bk-hero-badge">
                <Sparkles size={14} /> Sri Sankara TV Spiritual Publication
              </div>
              <p className="bk-hero-tamil bk-tamil">
                1000 நாமங்கள் 1000 கதைகள்
              </p>
              <h1 id="ss-hero-title" className="bk-hero-title">
                1000 Namangal<br />1000 Kathaigal
              </h1>
              <p className="bk-hero-author">
                ஸ்ரீ விஷ்ணு சஹஸ்ரநாமம் · By Dr. U. Ve. Venkatesh
              </p>
              <p className="bk-hero-desc">
                A unique Tamil spiritual collection bringing together 1,000 sacred names and the fascinating stories behind them, celebrating devotion, knowledge and India&apos;s rich spiritual heritage.
              </p>

              <div className="bk-hero-actions">
                <button
                  type="button"
                  className="bk-btn bk-btn-gold"
                  onClick={() => scrollToId('ss-collection')}
                >
                  <BookOpen size={18} /> Explore Volumes 1–6
                </button>
                {bundle && (
                  <button
                    type="button"
                    className="bk-btn bk-btn-outline-light"
                    onClick={() => handleBuyNow(bundle, 1)}
                  >
                    <Zap size={16} /> Order Complete Set · {formatINR(bundle.priceInPaise)}
                  </button>
                )}
              </div>

              <div className="bk-hero-meta">
                <span><strong>6</strong> Hardbound Tamil Volumes</span>
                <span><strong>₹350</strong> per Volume</span>
                <span><strong>Free Delivery</strong> on Complete Set</span>
              </div>
            </div>

            <div className="bk-hero-visual">
              <div className="bk-hero-cover-wrap">
                <BookImage
                  src={featuredVol?.imageUrl || '/books/Book 06.png'}
                  alt="1000 Namangal 1000 Kathaigal Volume 6"
                  volumeLabel="Volume 6"
                />
                <div className="bk-hero-float-pill">
                  Volume 6 · Latest Release
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. ABOUT THE SERIES */}
      <section id="ss-about" className="bk-section bk-section-cream">
        <div className="bk-container">
          <div className="bk-section-head">
            <div className="bk-ornament">
              <span className="bk-ornament-line" />
              <span className="bk-ornament-diamond" />
              <span className="bk-ornament-line" />
            </div>
            <div className="bk-eyebrow">About the Series</div>
            <h2 id="ss-about-title" className="bk-h2">Embrace the Divine Names. Discover the Stories.</h2>
            <p className="bk-subtitle">
              Each volume thoughtfully unites Bhakti, Jnana, and Itihasa in lucid Tamil so every generation can read, understand, and cherish the Vishnu Sahasranamam.
            </p>
          </div>

          <div className="bk-about-grid">
            {ABOUT_ITEMS.map(({ Icon, title, text }) => (
              <div className="bk-feature-card" key={title}>
                <div className="bk-icon-circle"><Icon size={22} /></div>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. COMPLETE COLLECTION GRID */}
      <section id="ss-collection" className="bk-section">
        <div className="bk-container">
          <div className="bk-section-head">
            <div className="bk-ornament">
              <span className="bk-ornament-line" />
              <span className="bk-ornament-diamond" />
              <span className="bk-ornament-line" />
            </div>
            <div className="bk-eyebrow">The Collection</div>
            <h2 id="ss-collection-title" className="bk-h2">Browse All Six Volumes</h2>
            <p className="bk-subtitle">
              Select individual volumes or add the complete six-volume set to enjoy free delivery across India.
            </p>
          </div>

          {loading ? (
            <div style={{ textAlign: 'center', padding: '48px 0', color: '#695042' }}>
              Loading book collection...
            </div>
          ) : error ? (
            <div style={{ textAlign: 'center', padding: '32px', background: '#FEE2E2', borderRadius: 12, color: '#991B1B' }}>
              {error}
            </div>
          ) : volumes.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '48px 0', color: '#695042' }}>
              No books are currently available. Please check back shortly.
            </div>
          ) : (
            <div className="bk-grid">
              {volumes.map((book) => {
                const volNum = book.metadata?.volume;
                const isFeatured = Boolean(book.metadata?.featured);
                return (
                  <article className="bk-card" key={book._id || book.slug}>
                    <div className="bk-card-cover">
                      {volNum && <span className="bk-cover-badge">Volume {volNum}</span>}
                      {isFeatured && <span className="bk-cover-badge latest">{book.metadata?.badge || 'Latest Release'}</span>}
                      <BookImage
                        src={book.imageUrl}
                        alt={book.name}
                        volumeLabel={volNum ? `Volume ${volNum}` : ''}
                      />
                    </div>
                    <div className="bk-card-body">
                      <div className="bk-card-sku">{book.sku}</div>
                      <h3 className="bk-card-title">{book.name}</h3>
                      <p className="bk-card-desc">{book.description}</p>
                      <div className="bk-card-price-row">
                        <span className="bk-price">{formatINR(book.priceInPaise)}</span>
                        <span className="bk-delivery-note">
                          {(book.deliveryChargeInPaise || 0) > 0
                            ? `+ ${formatINR(book.deliveryChargeInPaise)} delivery`
                            : 'Free delivery'}
                        </span>
                      </div>
                      <div className="bk-card-actions">
                        <button
                          type="button"
                          className="bk-btn bk-btn-outline-maroon bk-btn-sm"
                          onClick={() => add(book, 1)}
                        >
                          <ShoppingBag size={15} /> Add to Cart
                        </button>
                        <button
                          type="button"
                          className="bk-btn bk-btn-maroon bk-btn-sm"
                          onClick={() => handleBuyNow(book, 1)}
                        >
                          Buy Now
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* 4. FEATURED VOLUME 6 SPOTLIGHT */}
      {featuredVol && (
        <section id="ss-volume-6" className="bk-section bk-section-cream">
          <div className="bk-container">
            <div className="bk-spotlight">
              <div className="bk-spotlight-cover">
                <BookImage
                  src={featuredVol.imageUrl}
                  alt={featuredVol.name}
                  volumeLabel="Volume 6"
                />
              </div>
              <div>
                <div className="bk-eyebrow">Latest Release</div>
                <h2 id="ss-v6-title" className="bk-h2" style={{ marginBottom: 14 }}>
                  Discover Volume 6
                </h2>
                {(featuredVol.metadata?.longDescription || [
                  'Volume 6 is the latest release in the 1000 Namangal 1000 Kathaigal series by Dr. U. Ve. Venkatesh, continuing the journey through the sacred names of the Vishnu Sahasranamam and the fascinating stories behind them.',
                  'Written in simple, engaging Tamil, it blends Bhakti, Jnana and Itihasa, so readers of every generation can understand the meaning of each divine name and enjoy the story it carries.'
                ]).map((para, idx) => (
                  <p key={idx} style={{ color: '#695042', lineHeight: 1.7, margin: '0 0 12px', fontSize: '0.96rem' }}>
                    {para}
                  </p>
                ))}

                <ul className="bk-highlight-list">
                  {(featuredVol.metadata?.highlights || [
                    'The newest volume in the series',
                    'Divine names explained with their associated stories',
                    'Simple and engaging Tamil for all ages',
                    'A meaningful book for family reading and gifting'
                  ]).map((hl) => (
                    <li key={hl}>
                      <CheckCircle2 size={18} style={{ color: '#967028', flexShrink: 0, marginTop: 2 }} />
                      <span>{hl}</span>
                    </li>
                  ))}
                </ul>

                <div className="bk-specs-grid">
                  {(featuredVol.metadata?.specs || [
                    { label: 'Language', value: 'Tamil' },
                    { label: 'Author', value: 'Dr. U. Ve. Venkatesh' },
                    { label: 'Publisher', value: 'Sri Sankara TV' },
                    { label: 'Series', value: 'Volume 6' }
                  ]).map((spec) => (
                    <div className="bk-spec" key={spec.label}>
                      <span className="bk-spec-label">{spec.label}</span>
                      <span className="bk-spec-value">{spec.value}</span>
                    </div>
                  ))}
                </div>

                <div className="bk-hero-actions">
                  <button
                    type="button"
                    className="bk-btn bk-btn-maroon"
                    onClick={() => handleBuyNow(featuredVol, 1)}
                  >
                    Buy Volume 6 · {formatINR(featuredVol.priceInPaise)}
                  </button>
                  <button
                    type="button"
                    className="bk-btn bk-btn-outline-maroon"
                    onClick={() => add(featuredVol, 1)}
                  >
                    <ShoppingBag size={16} /> Add to Cart
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 5. WHY DEVOTEES LOVE IT */}
      <section className="bk-section">
        <div className="bk-container">
          <div className="bk-section-head">
            <div className="bk-ornament">
              <span className="bk-ornament-line" />
              <span className="bk-ornament-diamond" />
              <span className="bk-ornament-line" />
            </div>
            <div className="bk-eyebrow">Why Readers Love It</div>
            <h2 id="ss-why-title" className="bk-h2">A Timeless Treasure for Every Home</h2>
          </div>

          <div className="bk-why-grid">
            {WHY_ITEMS.map(({ Icon, title, text }) => (
              <div className="bk-feature-card" key={title}>
                <div className="bk-icon-circle"><Icon size={22} /></div>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6. COMPLETE SET BUNDLE OFFER */}
      {bundle && (
        <section id="ss-bundle" className="bk-section" style={{ paddingTop: 12 }}>
          <div className="bk-container">
            <div className="bk-bundle">
              <div>
                <div className="bk-hero-badge" style={{ marginBottom: 14 }}>
                  <Gift size={14} /> Complete Set · Save ₹300 on Delivery
                </div>
                <h2 id="ss-bundle-title" style={{ margin: '0 0 12px', fontFamily: 'var(--font-display, Marcellus, Georgia, serif)', fontWeight: 400, fontSize: 'clamp(1.7rem, 3vw, 2.4rem)', color: '#FFF9EE' }}>
                  {bundle.name}
                </h2>
                <p style={{ margin: '0 0 22px', color: 'rgba(252, 247, 238, 0.85)', lineHeight: 1.7 }}>
                  Bring home all six volumes of <strong>1000 Namangal 1000 Kathaigal</strong> in one beautifully packed set with <strong>FREE delivery</strong> across India.
                </p>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginBottom: 24 }}>
                  <span style={{ fontSize: '2.2rem', fontWeight: 700, color: '#E6CD91' }}>
                    {formatINR(bundle.priceInPaise)}
                  </span>
                  <span style={{ fontSize: '0.9rem', color: 'rgba(252, 247, 238, 0.78)' }}>
                    All 6 volumes · Free Delivery
                  </span>
                </div>
                <div className="bk-hero-actions">
                  <button
                    type="button"
                    className="bk-btn bk-btn-gold"
                    onClick={() => handleBuyNow(bundle, 1)}
                  >
                    <Zap size={16} /> Order Complete Set
                  </button>
                  <button
                    type="button"
                    className="bk-btn bk-btn-outline-light"
                    onClick={() => add(bundle, 1)}
                  >
                    <ShoppingBag size={16} /> Add Set to Cart
                  </button>
                </div>
              </div>

              <div className="bk-bundle-fan" aria-hidden="true">
                {(volumes.length > 0 ? volumes.slice(0, 6) : [
                  { imageUrl: '/books/Book 01.png' },
                  { imageUrl: '/books/Book 02.png' },
                  { imageUrl: '/books/Book 03.png' },
                  { imageUrl: '/books/Book 04.png' },
                  { imageUrl: '/books/Book 05.png' },
                  { imageUrl: '/books/Book 06.png' }
                ]).map((b, i) => {
                  const offset = (i - 2.5) * 34;
                  const rot = (i - 2.5) * 6;
                  return (
                    <img
                      key={b.sku || i}
                      src={b.imageUrl}
                      alt=""
                      style={{
                        transform: `translateX(${offset}px) rotate(${rot}deg)`,
                        zIndex: i + 1
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      )}

      <BookCartDrawer />
    </div>
  );
};

export default BooksPage;
