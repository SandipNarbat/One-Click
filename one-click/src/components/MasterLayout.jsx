// src/components/MasterLayout.jsx
import { useLayoutEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import './MasterLayout.css';

const NAV_ITEMS = [
  {
    label: 'Supplier Master',
    route: '/supplier',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
        <polyline points="14 2 14 8 20 8"/>
        <line x1="16" y1="13" x2="8" y2="13"/>
        <line x1="16" y1="17" x2="8" y2="17"/>
        <polyline points="10 9 9 9 8 9"/>
      </svg>
    ),
  },
  {
    label: 'Customer Master',
    route: '/customer',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
        <circle cx="9" cy="7" r="4"/>
        <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>
      </svg>
    ),
  },
  {
    label: 'Product Master',
    route: '/product',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/>
        <rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>
      </svg>
    ),
  },
  {
    label: 'Service centre Master',
    route: '/service-center',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
        <polyline points="14 2 14 8 20 8"/>
      </svg>
    ),
  },
  {
    label: 'Sales Person Master',
    route: '/salesperson',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
        <circle cx="12" cy="7" r="4"/>
      </svg>
    ),
  },
  {
    label: 'Report',
    route: '/report',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <line x1="18" y1="20" x2="18" y2="10"/>
        <line x1="12" y1="20" x2="12" y2="4"/>
        <line x1="6" y1="20" x2="6" y2="14"/>
      </svg>
    ),
  },
  {
    label: 'DOA Replacement',
    route: '/doa-replacement',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="5" y="2" width="14" height="20" rx="2"/>
        <path d="M9 10a3 3 0 0 1 5.2-1.5L15 9.5"/>
        <polyline points="15 7 15 9.5 12.5 9.5"/>
        <path d="M15 14a3 3 0 0 1-5.2 1.5L9 14.5"/>
        <polyline points="9 17 9 14.5 11.5 14.5"/>
      </svg>
    ),
  },
  {
    label: 'Price Adjustment',
    route: '/price-adjustment',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="23 18 13.5 8.5 8.5 13.5 1 6"/>
        <polyline points="17 18 23 18 23 12"/>
      </svg>
    ),
  },
  {
    label: 'Change',
    route: '/change',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21.5 2v6h-6M2.5 22v-6h6"/>
        <path d="M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2"/>
      </svg>
    ),
  },
];

// Make the layout exactly as tall as the space between the top bar and the
// footer — measured, not guessed — so a page that fits the screen never gets
// a scrollbar from the layout itself.
//   1. min-height = window height − layout top − footer − bottom padding
//   2. if the window STILL scrolls (margins/borders we can't see), shrink by
//      exactly the leftover — but keep it only if that removes the scroll
//      (a genuinely long page must still scroll normally)
//   3. run again after the page has sized itself, and on resize / zoom
function useFillAvailableHeight(ref) {
  useLayoutEffect(() => {
    const doc = document.scrollingElement || document.documentElement;
    const overflow = () => doc.scrollHeight - doc.clientHeight;

    const fit = () => {
      const el = ref.current;
      if (!el) return;
      const footer = document.querySelector('.app-footer');
      const main = el.closest('.app-content');
      const padBottom = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
      const top = el.getBoundingClientRect().top + (doc.scrollTop || 0);
      let h = Math.max(0, Math.floor(window.innerHeight - top - (footer ? footer.offsetHeight : 0) - padBottom));
      el.style.minHeight = `${h}px`;

      let extra = overflow();
      for (let i = 0; i < 3 && extra > 0; i++) {
        el.style.minHeight = `${Math.max(0, h - extra)}px`;
        const after = overflow();
        if (after >= extra) { el.style.minHeight = `${h}px`; break; } // didn't help: the page itself is long
        h = Math.max(0, h - extra);
        extra = after;
      }
    };

    let timer;
    const fitSoon = () => { fit(); clearTimeout(timer); timer = setTimeout(fit, 350); }; // after the page's own fit (300ms)
    fitSoon();
    window.addEventListener('resize', fitSoon);
    return () => { clearTimeout(timer); window.removeEventListener('resize', fitSoon); };
  }, [ref]);
}

export default function MasterLayout({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const shellRef = useRef(null);
  useFillAvailableHeight(shellRef);

  return (
    <div ref={shellRef} className="ml-shell">
      {/* Sidebar */}
      <aside className="ml-sidebar">
        <div className="ml-sidebar-header">
          <button
            className="ml-back-btn"
            onClick={() => navigate('/')}
            title="Back to Home"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"/>
              <polyline points="12 19 5 12 12 5"/>
            </svg>
            <span>Back to Home</span>
          </button>
        </div>
        <div className="ml-sidebar-label">MASTER MANAGEMENT</div>
        <nav className="ml-nav">
          {NAV_ITEMS.map((item) => {
            const isActive = location.pathname === item.route;
            return (
              <button
                key={item.route}
                className={`ml-nav-item ${isActive ? 'ml-nav-item-active' : ''}`}
                onClick={() => navigate(item.route)}
              >
                <span className="ml-nav-icon">
                  {item.icon}
                </span>
                <span className="ml-nav-label">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Content */}
      <main className="ml-content">
        {children}
      </main>
    </div>
  );
}
