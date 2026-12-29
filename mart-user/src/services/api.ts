import axios from 'axios';
import {
  buildCacheKey, getEntry, setEntry, getInflight, startInflight,
  clearHttpCache, getCacheGeneration, CACHE_FRESH_MS, CACHE_MAX_AGE_MS,
} from './httpCache';

const configuredApiUrl = (import.meta as any).env?.VITE_API_URL?.trim();
const isDevelopment = Boolean((import.meta as any).env?.DEV);
export const API_URL = configuredApiUrl || (isDevelopment ? 'http://localhost:3004/api/v1' : '');

export const isApiConfigured = Boolean(API_URL);

declare module 'axios' {
  export interface AxiosRequestConfig {
    /** Bypass the in-memory cache read (response is still cached). Live/polling paths use this. */
    fresh?: boolean;
  }
}

export { clearHttpCache };

export const api = axios.create({ baseURL: API_URL, timeout: 10000 });

// Stale-while-revalidate cache: a GET answered recently resolves instantly from
// memory instead of re-querying the backend on every tab switch or remount. A
// stale entry is still served immediately (no skeleton) while a background
// refresh updates the cache for the next reader. `fresh: true` skips the cache
// read — used by live polling paths that must hit the server. Concurrent
// identical GETs share one network request (the checkout overlay mounts twice).
api.interceptors.request.use(config => {
  const method = (config.method || 'get').toLowerCase();
  if (method !== 'get') return config;
  // Record the generation this read started in, before any early return, so the
  // response interceptor can refuse to cache it if a mutation cleared the cache
  // while it was in flight.
  (config as any).__martCacheGen = getCacheGeneration();
  if (config.fresh) return config;
  // Only cache JSON GETs; the connectivity probe must always reach the network.
  if (config.responseType && config.responseType !== 'json') return config;
  if ((config.url || '').includes('/health')) return config;

  const key = buildCacheKey(config);
  const entry = getEntry(key);
  if (entry) {
    const age = Date.now() - entry.cachedAt;
    if (age < CACHE_MAX_AGE_MS) {
      if (age >= CACHE_FRESH_MS && !entry.revalidating) {
        entry.revalidating = true;
        api.request({ ...config, fresh: true })
          .catch(() => { /* keep serving the stale copy */ })
          .finally(() => {
            const current = getEntry(key);
            if (current) current.revalidating = false;
          });
      }
      // Short-circuit; the response error interceptor resolves it as a success.
      const cacheHit: any = new Error('mart http cache hit');
      cacheHit.isCacheHit = true;
      cacheHit.config = config;
      cacheHit.cachedResponse = {
        data: entry.response.data,
        status: entry.response.status,
        statusText: entry.response.statusText,
        headers: entry.response.headers,
        config,
      };
      return Promise.reject(cacheHit);
    }
  }

  // De-duplicate concurrent identical network GETs: the second caller joins the
  // first one's promise instead of issuing a second request.
  const existing = getInflight(key);
  if (existing) {
    const join: any = new Error('mart http request in flight');
    join.inflightPromise = existing.promise;
    join.config = config;
    return Promise.reject(join);
  }
  (config as any).__martInflightKey = key;
  startInflight(key);
  return config;
});

// Inject customer token if available
api.interceptors.request.use(config => {
  try {
    const stored = localStorage.getItem('mart-customer-auth');
    if (stored) {
      const { state } = JSON.parse(stored);
      if (state?.token) config.headers.Authorization = `Bearer ${state.token}`;
    }
  } catch {}
  return config;
});

// A 401 means the stored token is no longer valid (expired, or the customer was
// signed out elsewhere). Without this the app keeps isLoggedIn=true forever and
// every authenticated call — including the address book — fails silently, so a
// shopper sees "saved" but nothing persists. Drop the session instead of lying.
api.interceptors.response.use(
  response => {
    const method = (response.config.method || 'get').toLowerCase();
    if (method === 'get') {
      if (!response.config.responseType || response.config.responseType === 'json') {
        const key = buildCacheKey(response.config);
        // Only write back if no mutation cleared the cache since this read
        // started; otherwise we would re-seed pre-mutation data (and serve it
        // "fresh" for the next 20s).
        if ((response.config as any).__martCacheGen === getCacheGeneration()) {
          setEntry(key, {
            data: response.data,
            status: response.status,
            statusText: response.statusText,
            headers: response.headers as Record<string, unknown>,
          });
        }
        getInflight(key)?.resolve(response);
      }
    } else {
      // A mutation happened: drop every cached GET so the next read is real.
      clearHttpCache();
    }
    return response;
  },
  async error => {
    // Joiners and cache hits arrive through the error channel — settle them
    // before the failure handling below, or they would look like outages.
    if (error?.inflightPromise) {
      return error.inflightPromise;
    }
    if (error?.isCacheHit && error.cachedResponse) {
      return Promise.resolve(error.cachedResponse);
    }
    // The owning request failed: propagate to whoever joined its promise.
    const ownerKey = error?.config?.__martInflightKey;
    if (ownerKey) getInflight(ownerKey)?.reject(error);

    const status = error?.response?.status;
    const url: string = error?.config?.url || '';
    // OTP verification answers 401 for a wrong code while nobody is signed in;
    // the generic handler must not treat that as an expired session.
    if (status === 401 && !url.includes('/auth/send-otp') && !url.includes('/auth/verify-otp')) {
      try {
        const { useCustomerAuthStore } = await import('../store/customerAuthStore');
        if (useCustomerAuthStore.getState().isLoggedIn) {
          useCustomerAuthStore.getState().logout();
          window.dispatchEvent(new CustomEvent('mart:auth-expired'));
        }
      } catch {}
    }
    // Feed the global offline/server screen with real request outcomes, so it
    // reacts the moment a call actually fails instead of waiting for its own
    // /health probe to time out. A transport-level failure (no HTTP response at
    // all) is reported as `offline`; NetworkStatus resolves it against
    // navigator.onLine, so a dead backend behind an otherwise healthy connection
    // (DNS gone, connection refused) still gets the backend notice rather than
    // "You're offline". An HTTP 5xx means the backend answered but is unhealthy.
    // 4xx is left alone: that is a request problem, not a connectivity one.
    if (typeof window !== 'undefined') {
      try {
        if (!error?.response) {
          const timedOut = error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT';
          window.dispatchEvent(new CustomEvent('mart:api-failed', {
            detail: timedOut ? { timeout: true } : { offline: true },
          }));
        } else if ((status ?? 0) >= 500) {
          window.dispatchEvent(new CustomEvent('mart:api-failed', { detail: { server: true } }));
        }
      } catch {}
    }
    return Promise.reject(error);
  }
);

export interface Category {
  id: string; name: string; slug: string; icon: string; productCount: number;
  sortOrder?: number;
}

export interface Subcategory {
  id: string; categoryId: string; subcategoryCode: string; name: string; slug: string;
  isActive: boolean; isVisible: boolean; displayOrder: number; categoryName?: string;
}

export interface ProductCatalogDetails {
  brand?: string | null; variant?: string | null; netQuantity?: string | null; netWeight?: string | null;
  quantityValue?: number | null; quantityUnit?: string | null; unit?: string | null; shelfLife?: string | null;
  countryOfOrigin?: string | null; manufacturerName?: string | null; manufacturerAddress?: string | null;
  ingredients?: string | null; nutritionalInformation?: string | null; allergenInformation?: string | null;
  disclaimer?: string | null; showcaseDescription?: string | null; fullDescription?: string | null;
  foodType?: 'veg' | 'non_veg' | 'egg' | 'na' | null; mrp?: number | null; soldBy?: string | null; dimensions?: string | null;
}

export interface Product {
  id: string; name: string; localName: string | null; description: string | null;
  /** Fulfilling store for a zone catalogue listing; never displayed to customers. */
  storeId?: string;
  searchAliases: string[];
  photoUrl: string | null; smallUrl?: string | null; thumbnailUrl?: string | null; largeUrl?: string | null; price: number; unit: string;
  approxWeight: string | null;
  weightOptions: Array<{ label: string; price: number; discountPercent?: number; approxWeight?: string | null }> | null;
  discountPercent: number; isAvailable: boolean;
  availabilityStatus: 'available' | 'out_of_stock' | 'hidden';
  categoryId: string; subcategoryId?: string | null; categoryName: string; categorySlug?: string;
  /** Catalog photo gallery. Falls back to the primary photo when absent. */
  photos?: string[] | null;
  /** Responsive image URLs, ordered to match the photo gallery. */
  photoVariants?: Array<{ smallUrl?: string | null; thumbnailUrl: string; largeUrl: string }> | null;
  /** A fixed combo/bundle sold as one product. Drives the "Today's Combos" section. */
  isBundle: boolean;
  isOnDemand?: boolean;
  deliverInAmount?: number | null;
  deliverInUnit?: 'hours' | 'days' | null;
  foodType?: 'veg' | 'non_veg' | 'egg' | 'na' | null;
  sortOrder?: number;
  catalogDetails?: ProductCatalogDetails | null;
}

/**
 * A configurable homepage section, ordered by the backend. `kind` selects
 * how the storefront renders it; `config` carries per-section settings.
 * When served publicly, `items` may be pre-resolved by the server.
 */
export interface HomeSection {
  id: string;
  kind?: 'manual' | 'category' | 'combo' | 'deals' | 'bestsellers' | 'new_arrivals' | 'buy_again' | 'banner' | 'referral_banner' | 'category_tiles' | 'fresh' | 'on_demand' | string;
  sectionKey?: 'todays_combos' | 'fresh_vegetables' | 'deals' | 'top_picks' | string;
  title: string;
  subtitle: string | null;
  sortOrder: number;
  isEnabled: boolean;
  layout?: 'row' | 'grid' | 'hero' | 'tiles' | null;
  badge?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  visibilityRule?: string | null;
  config: {
    categorySlug?: string | null;
    categorySlugs?: string[];
    productIds?: string[];
    productId?: string | null;
    excludeProductIds?: string[];
    limit?: number | null;
    layout?: 'row' | 'grid' | 'hero' | 'tiles' | null;
    fallback?: 'none' | 'bestsellers' | 'new_arrivals';
    sort?: 'catalogue' | 'discount' | 'price_asc' | 'price_desc' | 'newest' | 'bestselling';
    inStockOnly?: boolean;
    minDiscount?: number;
    windowDays?: number;
    imageUrl?: string | null;
    aspectRatio?: string | null;
    buttonColor?: string | null;
    href?: string | null;
    alt?: string | null;
    columns?: number | null;
    buttonText?: string | null;
    cta?: string | null;
    showOnHome?: boolean;
    showTitleInBanner?: boolean;
  };
  items?: Product[];
}

/**
 * Open/closed state, computed by the server from the store's posted hours and
 * the manual open/closed switch. The browser deliberately does not re-derive
 * this: a single implementation means the customer is never told one thing
 * while the order is recorded as another.
 */
export interface StoreOpenState {
  isOpen: boolean;
  closedReason: 'manual' | 'outside_hours' | 'never_opens' | null;
  /** ISO instant the store next opens. Null after a manual closure, when no
   *  reopening time was ever promised. */
  nextOpenAt: string | null;
  /** Preformatted IST label, e.g. "9:00 AM tomorrow". */
  nextOpenLabel: string | null;
  /** When a scheduled closure lifts, as an absolute IST label
   *  ("22 Oct, 6:00 PM"). Fills the "{until}" placeholder in the store's own
   *  banner message. Null unless the store is closed by a scheduled closure. */
  closedUntilLabel?: string | null;
  closesAtLabel: string | null;
}

export type StoreOpeningHours =
  Record<string, { open?: string; close?: string; closed?: boolean } | null | undefined> | null;

export interface PublicSettings {
  store_name: string; store_address: string; delivery_charge: string;
  free_delivery_above: string; min_order_amount: string;
  delivery_area: string; store_open: string; estimated_delivery: string;
  cod_enabled: string; upi_enabled: string; phonepay_enabled: string;
  inventory_tracking: string; auto_out_of_stock: string;
  phonepay_qr_url: string; upi_phone: string; upi_id: string;
  whatsapp_number: string; support_name: string; support_phone: string;
  /** The store's own wording for the closed notice, set in the hub. Empty
   *  means the storefront uses its default wording. */
  store_closed_message: string;
  /** The store's greeting for the closed notice. Replaces the default heading. */
  store_closed_greeting: string;
  /** The closure the store scheduled, as the local times it was typed in. */
  store_closed_from: string;
  store_closed_until: string;
  openState?: StoreOpenState;
  openingHours?: StoreOpeningHours;
  on_demand_enabled?: string;
}

export interface MartZone {
  id: string;
  storeId: string;
  name: string;
  lat: number;
  lng: number;
  radiusKm: number;
  isActive: boolean;
}

export const authApi = {
  // `funnelSessionId` / `qrCodeId` are additive attribution only: the backend
  // uses them to stamp the lead with the QR source that brought the shopper in
  // and ignores them if absent, so authentication behaviour is unchanged.
  sendOtp: (phone: string, funnelSessionId?: string, qrCodeId?: string) =>
    api.post('/auth/send-otp', {
      phone,
      ...(funnelSessionId ? { funnelSessionId } : {}),
      ...(qrCodeId ? { qrCodeId } : {}),
    }),
  // `funnelSessionId` is optional and additive: the backend uses it to link the
  // anonymous session to the customer for attribution and ignores it if absent,
  // so authentication behaviour is unchanged either way. `trackingTokens` lets
  // the server move this device's guest push subscriptions onto the new customer
  // id, so a guest-then-login device gets one push per order, not two.
  verifyOtp: (phone: string, otp: string, funnelSessionId?: string, trackingTokens?: string[], referralCode?: string) =>
    api.post('/auth/verify-otp', {
      phone, otp,
      ...(funnelSessionId ? { funnelSessionId } : {}),
      ...(trackingTokens && trackingTokens.length ? { trackingTokens } : {}),
      ...(referralCode ? { referralCode } : {}),
    }),
  logout: () => api.post('/auth/logout'),
  getMe: () => api.get('/auth/me'),
  // `token` is supplied only by the new-customer name capture, which runs before
  // the login is committed (see LoginFlow). Everywhere else the request
  // interceptor attaches the stored token as usual.
  updateProfile: async (data: { name?: string; address?: string; address2?: string; photoUrl?: string }, token?: string) => {
    const effectiveToken = token || (() => {
      try {
        const stored = localStorage.getItem('mart-customer-auth');
        const { state } = JSON.parse(stored || '{}');
        return state?.token || null;
      } catch { return null; }
    })();
    if (!effectiveToken) return Promise.reject(new Error('No auth token available'));
    return api.put('/auth/profile', data, { headers: { Authorization: `Bearer ${effectiveToken}` } });
  },
  getOrders: (opts?: FetchOpts) => api.get('/auth/orders', { fresh: opts?.fresh }),
  uploadPhoto: (file: File) => {
    const form = new FormData();
    form.append('photo', file);
    return api.post('/auth/upload/photo', form, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  cancelOrder: (orderId: string, reason?: string) => api.put(`/auth/orders/${orderId}/cancel`, { reason }),
  requestCancellation: (orderId: string, reason: string) => api.post(`/auth/orders/${orderId}/cancellation-request`, { reason }),
  requestDeletion: (reason?: string) => api.post('/compliance/deletion', { reason }),
  getDeletionStatus: () => api.get('/compliance/deletion'),
  submitGrievance: (subject: string, description: string, idempotencyKey: string) => api.post('/compliance/grievances', { subject, description }, { headers: { 'Idempotency-Key': idempotencyKey } }),
  getGrievances: () => api.get('/compliance/grievances'),
  requestDataExport: () => api.post('/compliance/data-export'),
  getDataExport: () => api.get('/compliance/data-export'),
  getMarketingConsent: () => api.get('/compliance/marketing-consent'),
  updateMarketingConsent: (granted: boolean) => api.put('/compliance/marketing-consent', { granted }),
  updateGuestMarketingConsent: (trackingToken: string, granted: boolean) =>
    api.put('/push/guest-consent', { trackingToken, granted }),
};

export interface AddressBookEntry {
  id: string; label: string; addressLine: string; latitude: number | null; longitude: number | null;
  isDefault: boolean; createdAt: string;
}

export const addressApi = {
  list:       () => api.get<{ success: boolean; data: AddressBookEntry[] }>('/auth/addresses'),
  add:        (label: string, addressLine: string, isDefault?: boolean, latitude?: number | null, longitude?: number | null) =>
    api.post<{ success: boolean; data: AddressBookEntry }>('/auth/addresses', { label, addressLine, isDefault, latitude, longitude }),
  update:     (id: string, label: string, addressLine: string, latitude?: number | null, longitude?: number | null) =>
    api.put<{ success: boolean; data: AddressBookEntry }>(`/auth/addresses/${id}`, { label, addressLine, latitude, longitude }),
  remove:     (id: string) => api.delete(`/auth/addresses/${id}`),
  setDefault: (id: string) => api.put(`/auth/addresses/${id}/default`),
};

export interface FetchOpts { fresh?: boolean }

export const storeApi = {
  getCategories: (opts?: FetchOpts) =>
    api.get<{ success: boolean; data: Category[] }>('/categories', { fresh: opts?.fresh }),
  getSubcategories: (categoryId?: string, opts?: FetchOpts) =>
    api.get<{ success: boolean; data: Subcategory[] }>('/subcategories', {
      params: categoryId ? { categoryId } : {},
      fresh: opts?.fresh,
    }),
  getProducts: (categoryId?: string, storeId?: string, opts?: FetchOpts, zoneId?: string, onDemand?: 'exclude' | 'include' | 'only') =>
    api.get<{ success: boolean; data: Product[] }>('/products', {
      params: { ...(categoryId ? { categoryId } : {}), ...(storeId ? { storeId } : {}), ...(zoneId ? { zoneId } : {}), ...(onDemand ? { onDemand } : {}) },
      fresh: opts?.fresh,
    }),
  getProduct: (id: string, storeId?: string, opts?: FetchOpts) =>
    api.get<{ success: boolean; data: Product }>(`/products/${id}`, { params: storeId ? { storeId } : {}, fresh: opts?.fresh }),
  getSettings: (storeId?: string, opts?: FetchOpts, zoneId?: string) => api.get<{ success: boolean; data: PublicSettings }>('/settings/public', {
    params: { ...(storeId ? { storeId } : {}), ...(zoneId ? { zoneId } : {}) },
    fresh: opts?.fresh,
  }),
  getHomeSections: (storeId?: string, opts?: FetchOpts, zoneId?: string) =>
    api.get<{ success: boolean; data: HomeSection[] }>('/home-sections', {
      params: { ...(storeId ? { storeId } : {}), ...(zoneId ? { zoneId } : {}) },
      fresh: opts?.fresh,
    }),
  /**
   * A tiny fingerprint of the whole public catalog. The catalog poll compares
   * this and skips the four heavy fetches entirely when nothing changed.
   */
  getCatalogStamp: (storeId?: string, zoneId?: string) =>
    api.get<{ success: boolean; data: { stamp: string } }>('/catalog/stamp', {
      params: { ...(storeId ? { storeId } : {}), ...(zoneId ? { zoneId } : {}) },
    }),
  getZones: () => api.get<{ success: boolean; data: MartZone[] }>('/zones'),
  placeOrder: (data: {
    guestName: string; guestPhone: string; guestAddress: string;
    guestAddressLabel?: string;
    latitude?: number | null; longitude?: number | null;
    zoneId?: string; zoneName?: string; storeId?: string;
    deliveryPreference?: string; deliveryNote?: string;
    /** ISO instant for a customer-chosen "Scheduled" delivery window. */
    scheduledFor?: string;
    items: Array<{ productId: string; productName: string; unit: string; price: number; quantity: number; sourceStoreId?: string }>;
    paymentMethod?: 'cod' | 'upi' | 'phonepay'; notes?: string;
    campaignId?: string; couponCode?: string;
    /** Reserved referral reward applied instead of a campaign/coupon. */
    referralCreditId?: string;
    /** Closes the cart funnel. Optional; the server ignores a malformed value. */
    funnelSessionId?: string;
  }, idempotencyKey: string) => api.post('/orders', data, { headers: { 'Idempotency-Key': idempotencyKey } }),
  /**
   * Persists a guest's latest name/phone/address server-side, so the hub shows
   * an edit made before the next order lands. Only writes for phones that have
   * not verified via OTP (signed-in customers edit their own profile).
   */
  saveGuestDetails: (data: {
    phone: string; name?: string; address: string; label?: string;
    latitude?: number | null; longitude?: number | null;
  }) => api.post('/guest-details', data),
  trackOrdersByTokens: (tokens: string[], opts?: FetchOpts) =>
    api.get('/orders/track/tokens', { params: { tokens: tokens.join(',') }, fresh: opts?.fresh }),
  cancelOrderByToken: (orderId: string, trackingToken: string, reason?: string) =>
    api.post(`/orders/track/${orderId}/cancel`, { trackingToken, reason }),
  requestCancellationByToken: (orderId: string, trackingToken: string, reason: string) =>
    api.post(`/orders/track/${orderId}/cancellation-request`, { trackingToken, reason }),
};

// ── Feedback ────────────────────────────────────────────────────────────────────────────────
export const feedbackApi = {
  submit: (data: { rating: number; category: string; message?: string; storeId?: string; orderId?: string }, idempotencyKey: string) =>
    api.post('/feedback', data, { headers: { 'Idempotency-Key': idempotencyKey } }),
};

// ── Product suggestions ("Suggest products") ────────────────────────────────────────────────
// Guests and signed-in customers can both submit; identity is picked up from the
// auth token when present. Zone/store are captured at submit so the hub can see
// demand by area and buyer type.
export const suggestionApi = {
  submit: (data: {
    suggestedProduct: string;
    detail?: string;
    zoneId?: string | null;
    zoneName?: string | null;
    storeId?: string | null;
    storeName?: string | null;
    contactConsent?: boolean;
  }) => api.post<{ success: boolean; data: { id: string } }>('/suggestions', data),
};

// ── Recommendations ─────────────────────────────────────────────────────────
export interface RecommendationResult {
  mode: 'free_delivery' | 'discovery';
  remainingForFreeDelivery: number;
  freeDeliveryThreshold: number;
  deliveryCharge: number;
  products: Product[];
}

export const recommendationApi = {
  get: (storeId: string, cartItems: Array<{ productId: string }>, cartSubtotal: number, guestPhone?: string) =>
    api.post<{ success: boolean; data: RecommendationResult }>('/recommendations', {
      storeId, cartItems, cartSubtotal, guestPhone: guestPhone || undefined,
    }),
};

// ── Campaigns (public) ────────────────────────────────────────────────────────────────────────────────
type CampaignCartItem = {
  categoryId?: string | null;
  price?: number | string;
  quantity?: number;
};

export const campaignApi = {
  /** Pre-login welcome teaser. Includes coupon-code offers; grants no authority. */
  getWelcome: (cartTotal: number, storeId: string, zoneId?: string, cartItems: CampaignCartItem[] = []) =>
    api.get("/campaigns/welcome", { params: { cartTotal, storeId, zoneId, cartItems: JSON.stringify(cartItems) } }),
  getEligible: (cartTotal: number, storeId: string, zoneId?: string, cartItems: CampaignCartItem[] = []) =>
    api.get("/campaigns/eligible", { params: { cartTotal, storeId, zoneId, cartItems: JSON.stringify(cartItems) } }),
  validateCode: (code: string, cartTotal: number, storeId: string, zoneId?: string, cartItems: CampaignCartItem[] = []) =>
    api.post("/campaigns/validate", { code, cartTotal, storeId, zoneId, cartItems }),
  getCarousel: () => api.get("/carousel"),
  getCarouselSettings: () => api.get("/carousel/settings"),
};

// ── Referral & Earn (customer) ───────────────────────────────────────────────────────────────
export interface ReferralCredit {
  id: string;
  benefitType: 'first_order' | 'reward';
  referralId: string | null;
  rewardId?: string | null;
  amount: number;
  status: string;
  stageNumber: number | null;
  redemptionMinOrderAmount?: number | null;
  redeemableNow?: boolean;
  unlockedAt: string | null;
  expiresAt: string | null;
  reservationExpiresAt: string | null;
  orderId: string | null;
}

export interface ReferralCampaign {
  name: string;
  status: string;
  totalRewardAmount: number;
  rewardStages: Array<{ stage: number; amount: number }>;
  redemptionMinOrderAmount?: number | null;
  expiryDays: number;
  maxReferralsPerReferrer: number;
}

export interface ReferralStats {
  totalEarned: number;
  available: number;
  redeemableNow?: number;
  used: number;
  pending: number;
  expired: number;
  reversed: number;
  successfulReferrals: number;
  pendingReferrals: number;
}

export interface ReferralRecord {
  id: string;
  role: 'referrer' | 'referee';
  status: string;
  attributedAt: string | null;
  rewardedAt: string | null;
  qualifyingOrderId: string | null;
  firstOrderCreditId: string | null;
  notes: string | null;
}

export interface ReferralMeData {
  code: string;
  campaign: ReferralCampaign;
  minimumOrderAmount: number;
  redemptionMinimum?: number;
  stats: ReferralStats;
  eligibleForCode: boolean;
  credits: ReferralCredit[];
  referrals: ReferralRecord[];
}

export interface ReferralValidateData {
  valid: boolean;
  reason?: string;
  [key: string]: unknown;
}

export interface ReferralReservation {
  id: string;
  amount: number;
  status: string;
  reservationExpiresAt: string | null;
  duplicate?: boolean;
}

export const referralApi = {
  getMe: () => api.get<{ success: boolean; data: ReferralMeData }>('/referrals/me'),
  validate: (code: string) => api.post<{ success: boolean; data: ReferralValidateData }>('/referrals/validate', { code }),
  getCredits: (opts?: FetchOpts) => api.get<{ data: { items: ReferralCredit[]; total: number } }>('/referrals/credits', { fresh: opts?.fresh }),
  reserve: (creditId: string, idempotencyKey: string) =>
    api.post<{ data: ReferralReservation }>('/referrals/credits/reserve', { creditId, idempotencyKey }),
  release: (id: string) => api.post<{ data: { status: 'available' } }>(`/referrals/credits/${encodeURIComponent(id)}/release`, {}),
};
