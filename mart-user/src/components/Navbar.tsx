import { useState } from 'react';
import { ChevronDown, Check, ChevronLeft, ShoppingCart, User, Search, Loader2, LocateFixed } from 'lucide-react';
import CategoryGridIcon from './CategoryGridIcon';
import { useCartStore } from '../store/cartStore';
import { useOnDemandCartStore } from '../store/onDemandCartStore';
import { useZoneStore, type ZoneAction } from '../store/zoneStore';

import StartDeliveringFromLabel from './StartDeliveringFromLabel';
import ConfirmDialog from './ConfirmDialog';

type View = 'home' | 'categories' | 'orders' | 'account' | 'fresh' | 'on_demand';

interface NavbarProps {
  onUseMyLocation?: () => void | Promise<ZoneAction | void>;
  activeView: View;
  onNavChange: (v: View) => void;
  onCheckout: () => void;
  onSearchOpen: () => void;
  searchPrompt: string;
  deliveryHidden?: boolean;
  cartActive?: boolean;
  estimatedDelivery?: string;
  /**
   * When the store is closed, the reopening label (e.g. "8:00 AM today")
   * that replaces the "Delivery in ..." ETA line.
   */
  storeClosedResumeLabel?: string | null;
  onDemandEnabled?: boolean;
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
  const totalItems = useCartStore(s => s.totalItems()) + useOnDemandCartStore(s => s.totalItems());
  const clearCart = () => {
    useCartStore.getState().clearCart();
    useOnDemandCartStore.getState().clearCart();
  };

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
              <p className="truncate text-sm font-extrabold leading-tight text-black dark:text-white sm:text-[15px]">{deliveryLine}</p>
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
              <p className="truncate text-sm font-extrabold leading-tight text-black dark:text-white sm:text-[15px]">{deliveryLine}</p>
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
  { id: 'home',       label: 'Home',       homeLogo: true },
  { id: 'categories', label: 'Categories', categoryIcon: true },
  { id: 'fresh',      label: 'Daily Fresh', image: '/Daily.webp' },
  { id: 'on_demand',  label: 'On demand',  image: '/on_demand.webp' },
] as const;

export default function Navbar({ onUseMyLocation, activeView, onNavChange, onCheckout, onSearchOpen, searchPrompt, deliveryHidden = false, cartActive = false, estimatedDelivery, storeClosedResumeLabel, onDemandEnabled = false }: NavbarProps) {
  const totalItems = useCartStore(s => s.totalItems()) + useOnDemandCartStore(s => s.totalItems());

  return (
    <>
    {/* Fixed header band: AppShell renders this ABOVE the scroller, so it
        never scrolls with the page. `relative z-40` (not sticky) — it is a
        flex child of the frame now, and the z-index keeps it above in-page
        sticky content (search rows, cards) that pin at top-0 of the scroller. */}
    <header className={`relative z-40 bg-[#FFD34D] pt-[env(safe-area-inset-top)] shadow-sm dark:bg-[#18191a] ${deliveryHidden ? 'band-collapsed' : ''}`}>

      {/* Row 1 — 44px (2.75rem), the same app-bar height as PageHeader and the
          Profile header so every header matches.

          Auto-hide: grid-rows 1fr↔0fr with a 150ms transition, driven by
          the shared useScrollChrome() state (deliveryHidden prop) — never by
          a local listener. The row is clipped, not unmounted, so the zone
          dropdown keeps its state. sm:grid-rows-[1fr] pins the row open on
          desktop: the centred nav pills live in this row. */}
      <div className={`band-delivery grid transition-[grid-template-rows] duration-150 ${deliveryHidden ? 'grid-rows-[0fr] sm:grid-rows-[1fr]' : 'grid-rows-[1fr]'}`}>
        <div className="min-h-0 overflow-hidden">
          <div className="mx-auto flex min-h-[44px] max-w-6xl items-center gap-3 page-x">

            {/* Location / account identity — left. flex-1 + min-w-0 gives it half of
                the free space so the centred nav never moves when the identity
                changes width (zone picker vs. account greeting). */}
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              {activeView === 'account' ? (
                <button type="button" onClick={() => { if (window.history.length > 1) window.history.back(); else onNavChange('home'); }} className="flex min-w-0 items-center gap-1 text-black dark:text-white">
                  <ChevronLeft className="h-6 w-6 shrink-0" strokeWidth={2.5} />
                  <span className="truncate text-sm font-extrabold leading-tight sm:text-[15px]">Account</span>
                </button>
              ) : (
                <div className="flex min-w-0 items-center">
                  <ZoneDropdown onUseMyLocation={onUseMyLocation} estimatedDelivery={estimatedDelivery} storeClosedResumeLabel={storeClosedResumeLabel} />
                </div>
              )}

            </div>

            {/* ── Desktop layout ── */}
            {/* Center: nav items + Cart. Pinned to the container centre by the two
                equal-width side slots so the nav is stable across views. */}
            <nav className="hidden sm:flex shrink-0 items-center gap-0.5">
              {navItems.filter(item => item.id !== 'on_demand' || onDemandEnabled).map(item => {
                const { id, label } = item;
                const isActive = activeView === id;
                const isDemand = id === 'on_demand';
                return (
                  <button key={id} onClick={() => onNavChange(id)} aria-label={label} aria-current={isActive ? 'page' : undefined}
                    className={`flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gokez-700/50 ${
                      isActive
                        ? (isDemand ? 'bg-purple-700 text-white shadow-sm' : 'bg-gokez-700 text-white shadow-sm')
                        : (isDemand ? 'text-purple-700 hover:bg-purple-100/60 dark:text-purple-300 dark:hover:bg-slate-800' : 'text-black/75 hover:bg-white/35 hover:text-black dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white')
                    }`}>
                    {'homeLogo' in item ? (
                      <span className="relative inline-flex h-[18px] w-[18px] isolate">
                        <img src="/gokez_mart_logo.webp" alt="" className={`h-[18px] w-[18px] object-contain ${isActive ? 'opacity-100' : 'opacity-90 dark:opacity-95'}`} />
                        {isActive && <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-yellow-400" style={{ WebkitMaskImage: 'url(/gokez_mart_logo.webp)', maskImage: 'url(/gokez_mart_logo.webp)', WebkitMaskSize: 'contain', maskSize: 'contain', WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat', WebkitMaskPosition: 'center', maskPosition: 'center', mixBlendMode: 'darken' }} />}
                      </span>
                    ) : 'categoryIcon' in item ? (
                      <CategoryGridIcon className="h-4 w-4" />
                    ) : 'image' in item ? (
                      <img src={item.image} alt="" className={`object-contain ${isDemand ? 'h-5 w-5' : 'h-4 w-4'} ${isActive ? 'opacity-100' : 'opacity-90 dark:opacity-95'}`} />
                    ) : null}
                    <span>{label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Right slot — balances the left identity so the nav stays centred.
                Holds the account button, then the cart at the far right. */}
            <div className="flex shrink-0 items-center justify-end gap-1 sm:flex-1">
              {activeView !== 'account' && (
              <button onClick={() => onNavChange('account')} aria-label="Account"
                className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-sm font-semibold text-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gokez-700/50 dark:text-slate-200 lg:px-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-black shadow-sm ring-1 ring-black/5">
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
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 stroke-[2.5] text-gray-900 dark:text-white" />
            <span className="block w-full overflow-hidden whitespace-nowrap rounded-xl border border-gokez-400 bg-white py-2 pl-9 pr-3 text-[15px] leading-5 text-gray-700 shadow-sm transition-colors hover:bg-cream-50 dark:bg-slate-700 dark:text-slate-300 dark:hover:bg-slate-600"><span key={searchPrompt} className="search-prompt-text">{searchPrompt}</span></span>
          </button>
        </div>
      )}
    </header>
    </>
  );
}
