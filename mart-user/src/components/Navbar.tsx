import { useState } from 'react';
import { ChevronDown, Check, Compass, Home, ShoppingCart, LayoutGrid, User, Search, Loader2, LocateFixed } from 'lucide-react';
import { useCartStore } from '../store/cartStore';
import { useCustomerAuthStore } from '../store/customerAuthStore';
import { useZoneStore, type ZoneAction } from '../store/zoneStore';

import StartDeliveringFromLabel from './StartDeliveringFromLabel';
import ConfirmDialog from './ConfirmDialog';

type View = 'home' | 'categories' | 'orders' | 'account' | 'fresh' | 'explore';

interface NavbarProps {
  onUseMyLocation?: () => void | Promise<ZoneAction | void>;
  activeView: View;
  onNavChange: (v: View) => void;
  onCheckout: () => void;
  onSearchOpen: () => void;
  searchPrompt: string;
  /**
   * Driven by the app-wide useScrollChrome() hook (App.tsx) — NOT by a local
   * listener. Passing the shared boolean in is what guarantees the delivery
   * row flips in the same commit as the rest of the chrome.
   */
  deliveryHidden?: boolean;
  cartActive?: boolean;
  estimatedDelivery?: string;
  /**
   * When the store is closed, the reopening label (e.g. "8:00 AM today")
   * that replaces the "Delivery in ..." ETA line.
   */
  storeClosedResumeLabel?: string | null;
}

interface ZoneDropdownProps {
  onUseMyLocation?: () => void | Promise<ZoneAction | void>;
  estimatedDelivery?: string;
  storeClosedResumeLabel?: string | null;
}

function ZoneDropdown({ onUseMyLocation, estimatedDelivery, storeClosedResumeLabel }: ZoneDropdownProps) {
  const zones = useZoneStore(s => s.zones);
  const selectedZone = useZoneStore(s => s.selectedZone);
  const locationBusy = useZoneStore(s => s.locating);
  const [zoneOpen, setZoneOpen] = useState(false);
  const [pendingZone, setPendingZone] = useState<(typeof zones)[number] | null>(null);
  const totalItems = useCartStore(s => s.totalItems());
  const clearCart = useCartStore(s => s.clearCart);

  const deliveryEta = estimatedDelivery?.trim() || '10-15 mins';
  // While the store is closed there is no ETA to promise; the line says
  // when delivery starts instead, matching the closed-store notice.
  const deliveryLine = storeClosedResumeLabel
    ? <StartDeliveringFromLabel label={storeClosedResumeLabel} />
    : `Delivery in ${deliveryEta}`;

  const zoneLogo = (
    <img
      src="/gokez_mart_logo.webp"
      alt=""
      width={26}
      height={26}
      decoding="async"
      className={`h-[26px] w-[26px] flex-shrink-0 object-contain ${locationBusy ? 'animate-pulse' : ''}`}
    />
  );

  const selectZone = (zone: (typeof zones)[number]) => {
    if (zone.id !== selectedZone?.id && totalItems > 0) {
      setPendingZone(zone);
      setZoneOpen(false);
      return;
    }
    useZoneStore.getState().chooseZone(zone);
    setZoneOpen(false);
  };

  const confirmZoneChange = () => {
    if (!pendingZone) return;
    clearCart();
    useZoneStore.getState().chooseZone(pendingZone);
    setPendingZone(null);
  };

  const triggerMyLocation = async () => {
    if (!onUseMyLocation || locationBusy) return;
    setZoneOpen(false);
    const result = await onUseMyLocation();
    // GPS never dead-ends: if it couldn't resolve a delivery area (no match,
    // blocked, unavailable or error) reopen the picker so the customer can
    // choose one manually from the dropdown.
    if (result && result.status !== 'applied' && result.status !== 'kept' && result.status !== 'busy') {
      setZoneOpen(true);
    }
  };

  return (
    <>
      {zones.length <= 1 ? (
        selectedZone && (
          <button type="button" onClick={triggerMyLocation} className="flex min-w-0 items-center gap-1.5 hover:opacity-80 transition-opacity">
            {zoneLogo}
            <div className="min-w-0 text-left">
              <p className="whitespace-nowrap text-sm font-extrabold leading-tight text-black dark:text-white sm:text-[15px]">{deliveryLine}</p>
              <p className="truncate text-[12px] font-normal leading-tight text-black/80 dark:text-slate-300">
                {selectedZone.name}
              </p>
            </div>
          </button>
        )
      ) : (
        <div className="relative">
          <button onClick={() => setZoneOpen(o => !o)}
            className="flex min-w-0 items-center gap-1.5 hover:opacity-80 transition-opacity">
            {zoneLogo}
            <div className="min-w-0 text-left">
              <p className="whitespace-nowrap text-sm font-extrabold leading-tight text-black dark:text-white sm:text-[15px]">{deliveryLine}</p>
              <p className="truncate text-[12px] font-normal leading-tight text-black/80 dark:text-slate-300">
                {selectedZone ? selectedZone.name : 'Select area'}
              </p>
            </div>
            <ChevronDown className={`w-3 h-3 self-end mb-0.5 text-black/70 flex-shrink-0 transition-transform dark:text-slate-300 ${zoneOpen ? 'rotate-180' : ''}`} />
          </button>

          {zoneOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setZoneOpen(false)} />
              <div className="absolute left-0 top-full z-20 mt-2 max-h-[70vh] w-64 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl border border-cream-200 bg-white py-1.5 shadow-lift dark:border-slate-700 dark:bg-slate-800">
                <p className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-gray-500">Delivery areas</p>
                {onUseMyLocation && (
                  <button onClick={triggerMyLocation} disabled={locationBusy}
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-left transition-colors hover:bg-gokez-50 disabled:opacity-60 dark:hover:bg-slate-700">
                    {locationBusy
                      ? <Loader2 className="h-4 w-4 flex-shrink-0 animate-spin text-gokez-700" />
                      : <LocateFixed className="h-4 w-4 flex-shrink-0 text-gokez-700" />}
                    <span className="text-label font-semibold text-gray-900 dark:text-white">{locationBusy ? 'Finding location...' : 'Use my location'}</span>
                  </button>
                )}
                <div className="my-1 border-t border-cream-200 dark:border-slate-700" />
                {zones.map(zone => (
                  <button key={zone.id} onClick={() => selectZone(zone)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-gokez-50 dark:hover:bg-slate-700">
                    <div className="min-w-0 text-left">
                      <p className="truncate text-label font-semibold text-gray-900 dark:text-white">{zone.name}</p>
                      <p className="text-[11px] text-gray-500">{zone.radiusKm} km radius</p>
                    </div>
                    {selectedZone?.id === zone.id && <Check className="h-4 w-4 flex-shrink-0 text-gokez-700" />}
                  </button>
                ))}
                {zones.length === 0 && <p className="px-3 py-2 text-xs text-gray-500">No areas available</p>}
              </div>
            </>
          )}
        </div>
      )}

      {pendingZone && (
        <ConfirmDialog
          title="Change delivery area?"
          message={`Your cart was built for ${selectedZone?.name || 'the current area'}. Switching to ${pendingZone.name} will clear it because products and prices can differ by area.`}
          confirmLabel="Change and clear cart"
          cancelLabel="Keep current area"
          danger={false}
          onConfirm={confirmZoneChange}
          onCancel={() => setPendingZone(null)}
        />
      )}
    </>
  );
}

// Nav items — all including Cart and Profile in center
const navItems = [
  { id: 'home',       label: 'Home',       Icon: Home },
  { id: 'categories', label: 'Categories', Icon: LayoutGrid },
  { id: 'fresh',      label: 'Freshness',  image: '/Daily.webp' },
  { id: 'explore',    label: 'Explore',    Icon: Compass },
] as const;

export default function Navbar({ onUseMyLocation, activeView, onNavChange, onCheckout, onSearchOpen, searchPrompt, deliveryHidden = false, cartActive = false, estimatedDelivery, storeClosedResumeLabel }: NavbarProps) {
  const totalItems = useCartStore(s => s.totalItems());
  const name = useCustomerAuthStore(s => s.name);
  const isLoggedIn = useCustomerAuthStore(s => s.isLoggedIn);
  const firstName = (name || '').trim().split(/\s+/)[0] || '';

  return (
    <>
    {/* Fixed header band: AppShell renders this ABOVE the scroller, so it
        never scrolls with the page. `relative z-40` (not sticky) — it is a
        flex child of the frame now, and the z-index keeps it above in-page
        sticky content (search rows, cards) that pin at top-0 of the scroller. */}
    <header className={`relative z-40 bg-[#FFD34D] pt-[env(safe-area-inset-top)] shadow-sm dark:bg-[#18191a] ${deliveryHidden ? 'band-collapsed' : ''}`}>

      {/* Row 1 — 44px (2.75rem), the same app-bar height as PageHeader and the
          Profile header so every header matches.

          Auto-hide: the row's height is written per scroll event as the
          --band-collapse custom property (useScrollChrome), so it leaves and
          returns in step with the finger instead of on a timer — this row is
          in flow above the scroller, so a timed collapse moved the page
          content (a 44px bump under a centred product card). The row is
          clipped, not unmounted, so the zone dropdown keeps its state, and
          desktop pins it open: the centred nav pills live in this row. */}
      <div className="band-delivery grid">
        <div className="band-slide min-h-0 overflow-hidden">
          <div className="mx-auto flex min-h-[44px] max-w-6xl items-center gap-3 page-x">

            {/* Location / account identity — left. flex-1 + min-w-0 gives it half of
                the free space so the centred nav never moves when the identity
                changes width (zone picker vs. account greeting). */}
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              {activeView === 'account' ? (
                <span className="truncate text-sm font-extrabold leading-tight text-black dark:text-white sm:text-[15px]">
                  Hi, {isLoggedIn && firstName ? firstName : 'Guest'}
                </span>
              ) : (
                <div className="flex min-w-0 items-center">
                  <ZoneDropdown onUseMyLocation={onUseMyLocation} estimatedDelivery={estimatedDelivery} storeClosedResumeLabel={storeClosedResumeLabel} />
                </div>
              )}

            </div>

            {/* ── Desktop layout ── */}
            {/* Center: nav items + Cart. Pinned to the container centre by the two
                equal-width side slots so the nav is stable across views. */}
            <nav className="hidden sm:flex shrink-0 items-center gap-1">
              {navItems.map(item => {
                const { id, label } = item;
                const isActive = activeView === id;
                return (
                  <button key={id} onClick={() => onNavChange(id)} aria-label={label}
                    className={`flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gokez-700/50 lg:px-4 ${
                      isActive ? 'bg-gokez-700 text-white shadow-sm' : 'text-black/75 hover:bg-white/35 hover:text-black dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white'
                    }`}>
                    {'Icon' in item
                      ? <item.Icon className="w-4 h-4" />
                      : <img src={item.image} alt="" className={`h-5 w-5 object-contain transition-[filter,opacity] duration-200 ${isActive ? 'opacity-100 grayscale-0' : 'opacity-60 grayscale'}`} />}
                    <span className="hidden lg:inline">{label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Right slot — balances the left identity so the nav stays centred.
                Holds the account button, then the cart at the far right. */}
            <div className="flex flex-1 items-center justify-end gap-1">
              {activeView !== 'account' && (
              <button onClick={() => onNavChange('account')} aria-label="Account"
                className="hidden items-center gap-1.5 rounded-full px-2 py-1 text-sm font-semibold text-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gokez-700/50 dark:text-slate-200 sm:flex lg:px-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/5 text-black dark:bg-white/10 dark:text-white">
                  <User className="h-5 w-5" fill="currentColor" />
                </span>
                <span className="hidden lg:inline">Account</span>
              </button>
              )}
              <button onClick={onCheckout} aria-label="Cart"
                className={`relative hidden items-center gap-1.5 rounded-full px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gokez-700/50 sm:flex lg:px-4 ${
                  cartActive ? 'bg-gokez-700 font-bold text-white shadow-sm' : 'font-semibold text-black/75 hover:bg-white/35 hover:text-black dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white'
                }`}>
                <ShoppingCart className="w-4 h-4" />
                <span className="hidden lg:inline">Cart</span>
                {totalItems > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-white px-1 text-[10px] font-bold text-gokez-800 shadow-sm">
                    {totalItems > 9 ? '9+' : totalItems}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Pages that own a search row in the band (Fresh, Categories, Orders) portal it
          into this slot, so it sits where Home's row 2 sits — full-bleed,
          outside the scroller (no scrollbar indicator can overlap it), and it
          stays put while the delivery row collapses. The band's own
          border/shadow then closes the green section, same as on Home. */}
      {(activeView === 'fresh' || activeView === 'categories' || activeView === 'orders' || activeView === 'home') && <div id="band-search-slot" />}

      {/* Row 2: Search — the Categories view owns its own category-scoped filter. */}
      {activeView !== 'account' && activeView !== 'orders' && activeView !== 'categories' && activeView !== 'fresh' && (
        <div className="band-row sm:hidden page-x pb-1">
          <button type="button" onClick={onSearchOpen} className="relative block w-full text-left">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 stroke-[2.5] text-gray-900 dark:text-white" />
            <span className="block w-full overflow-hidden whitespace-nowrap rounded-xl border border-gokez-400 bg-white py-2.5 pl-10 pr-3 text-base leading-5 text-gray-700 shadow-sm transition-colors hover:bg-cream-50 dark:bg-slate-700 dark:text-slate-300 dark:hover:bg-slate-600"><span key={searchPrompt} className="search-prompt-text">{searchPrompt}</span></span>
          </button>
        </div>
      )}
    </header>
    </>
  );
}
