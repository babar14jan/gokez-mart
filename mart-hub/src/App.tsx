import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Component, Suspense, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { useAuthStore } from './store/authStore';
import { authApi } from './services/api';
import { useThemeStore } from './store/themeStore';
import { useAppUpdate } from './hooks/useAppUpdate';
import { subscribeAdminToPush } from './services/push';
import { configureNativeChrome, setNativeStatusBar } from './services/nativeApp';
import { startOrderStream, stopOrderStream } from './services/realtime';
import Layout from './components/Layout';
import PageSkeleton from './components/PageSkeleton';
import InstallPrompt from './components/InstallPrompt';
import NetworkStatus from './components/NetworkStatus';
import { lazyWithRetry, isChunkLoadError, recoverFromChunkError } from './utils/lazyWithRetry';

const LoginPage = lazyWithRetry(() => import('./pages/LoginPage'));
const DashboardPage = lazyWithRetry(() => import('./pages/DashboardPage'));
const ProductsPage = lazyWithRetry(() => import('./pages/ProductsPage'));
const CategoriesPage = lazyWithRetry(() => import('./pages/CategoriesPage'));
const OrdersPage = lazyWithRetry(() => import('./pages/OrdersPage'));
const CustomersPage = lazyWithRetry(() => import('./pages/CustomersPage'));
const CustomerLeadsPage = lazyWithRetry(() => import('./pages/CustomerLeadsPage'));
const SuggestionsPage = lazyWithRetry(() => import('./pages/SuggestionsPage'));
const AnalyticsPage = lazyWithRetry(() => import('./pages/AnalyticsPage'));
const InstallAnalyticsPage = lazyWithRetry(() => import('./pages/InstallAnalyticsPage'));

const ProfilePage = lazyWithRetry(() => import('./pages/ProfilePage'));
const ChangePasswordPage = lazyWithRetry(() => import('./pages/ChangePasswordPage'));
const StoresPage = lazyWithRetry(() => import('./pages/StoresPage'));
const ZonesPage = lazyWithRetry(() => import('./pages/ZonesPage'));
const SubscriptionsPage = lazyWithRetry(() => import('./pages/SubscriptionsPage'));
const UsersPage = lazyWithRetry(() => import('./pages/UsersPage'));
const CompliancePage = lazyWithRetry(() => import('./pages/CompliancePage'));
const MorePage = lazyWithRetry(() => import('./pages/MorePage'));
const ApplyPage = lazyWithRetry(() => import('./pages/ApplyPage'));
const MerchantTermsPage = lazyWithRetry(() => import('./pages/MerchantTermsPage'));
const LandingPage = lazyWithRetry(() => import('./pages/LandingPage'));
const StoreApplicationsPage = lazyWithRetry(() => import('./pages/StoreApplicationsPage'));
const CatalogPage = lazyWithRetry(() => import('./pages/CatalogPage'));
const DeliveryPage = lazyWithRetry(() => import('./pages/DeliveryPage'));
const InventoryPage = lazyWithRetry(() => import('./pages/InventoryPage'));
const FeedbackPage = lazyWithRetry(() => import('./pages/FeedbackPage'));
const CampaignsPage = lazyWithRetry(() => import('./pages/CampaignsPage'));
const CarouselPage = lazyWithRetry(() => import('./pages/CarouselPage'));
const ImageManagerPage = lazyWithRetry(() => import('./pages/ImageManagerPage'));
const HomeSectionsPage = lazyWithRetry(() => import('./pages/HomeSectionsPage'));
const DailySalesPage = lazyWithRetry(() => import('./pages/DailySalesPage'));
const BillingPosPage = lazyWithRetry(() => import('./pages/BillingPosPage'));
const TopSellingProductsPage = lazyWithRetry(() => import('./pages/TopSellingProductsPage'));
const PromotionsPage = lazyWithRetry(() => import('./pages/PromotionsPage'));
const RestoreOrderPage = lazyWithRetry(() => import('./pages/RestoreOrderPage'));
const ReferralPage = lazyWithRetry(() => import('./pages/ReferralPage'));

// Fallback for the public routes (no app shell yet): same page-shaped
// skeleton as the rest of the hub, so nothing flashes a bare dark screen.
function RouteLoading() {
  return (
    <div className="min-h-screen bg-white p-4 sm:p-6 lg:p-8 dark:bg-slate-900">
      <PageSkeleton />
    </div>
  );
}

class RouteErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; recovering: boolean }> {
  state = { hasError: false, recovering: false };

  static getDerivedStateFromError(error: Error) {
    // Stale-chunk errors after a deploy are not real failures; flag them so the
    // boundary stays blank while it reloads instead of flashing a CTA.
    return { hasError: true, recovering: isChunkLoadError(error) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (this.state.recovering && recoverFromChunkError()) return;
    if (this.state.recovering) this.setState({ recovering: false });
    console.error('Hub route failed to load', error, info);
  }

  render() {
    if (this.state.recovering) return null;
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-white px-6 text-center dark:bg-slate-900">
          <p className="text-sm font-semibold text-gray-900 dark:text-white">Something went wrong.</p>
          <button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700">Reload app</button>
        </div>
      );
    }
    return this.props.children;
  }
}

// Roles mirror mart_admins_role_check in migration 056. store_manager is a real
// role; it used to be listed here while the database still rejected it, which
// made every one of these entries unreachable.
const ROLE_ROUTES: Record<string, string[]> = {
  super_admin:     ['/', '/orders', '/billing-pos', '/products', '/inventory', '/categories', '/customers', '/customer-leads', '/suggestions', '/analytics', '/daily-sales', '/top-selling', '/install-analytics', '/stores', '/zones', '/subscriptions', '/store-applications', '/catalog', '/users', '/compliance', '/feedback', '/campaigns', '/promotions', '/restore-order', '/carousel', '/image-manager', '/home-sections', '/referrals', '/profile', '/change-password', '/more'],
  store_owner:     ['/', '/orders', '/billing-pos', '/products', '/inventory', '/categories', '/analytics', '/daily-sales', '/top-selling', '/catalog', '/stores', '/feedback', '/campaigns', '/home-sections', '/profile', '/change-password', '/more'],
  store_manager:   ['/', '/orders', '/billing-pos', '/products', '/inventory', '/analytics', '/daily-sales', '/top-selling', '/catalog', '/stores', '/feedback', '/profile', '/change-password', '/more'],
  delivery_staff:  ['/', '/orders', '/delivery', '/profile', '/change-password', '/more'],
  staff:           ['/', '/orders', '/billing-pos', '/products', '/inventory', '/delivery', '/profile', '/change-password', '/more'],
};

function ProtectedRoute({ children, path }: { children: React.ReactNode; path: string }) {
  const { isAuthenticated, role, canAccessDailySales } = useAuthStore();
  if (!isAuthenticated) return <Navigate to="/hub" replace />;
  // Daily Sales is a head-store-only surface. The flag is fetched from the
  // backend (login + /admin/me); `false` means the role is right but the store
  // is not a zone head. Unknown (null) is allowed through so a head owner is
  // not bounced before the refresh resolves — the API still enforces access.
  if (path === '/daily-sales' && role !== 'super_admin' && canAccessDailySales === false) {
    return <Navigate to="/hub" replace />;
  }
  // Fail closed: a missing or unrecognised role is granted nothing. It is never
  // promoted to super_admin (the previous `role || 'super_admin'`) and never
  // silently downgraded to the staff allowlist (the previous `|| ROLE_ROUTES.staff`).
  // Redirects to /hub, which is public, so a denied user cannot loop on a
  // protected route. The backend remains the authoritative check regardless.
  const allowed = role ? ROLE_ROUTES[role] : undefined;
  if (!allowed || !allowed.includes(path)) return <Navigate to="/hub" replace />;
  // The Suspense boundary sits INSIDE Layout on purpose. When a page is still
  // a lazily-fetched chunk, only the content area falls back: the header,
  // sidebar and bottom nav stay mounted, so switching pages never blanks the
  // whole screen into the full-page fallback before the content appears.
  return <Layout><Suspense fallback={<PageSkeleton />}>{children}</Suspense></Layout>;
}

export default function App() {
  useAppUpdate();
  const isDark = useThemeStore(s => s.isDark);
  const isAuthenticated = useAuthStore(s => s.isAuthenticated);
  const setCanAccessDailySales = useAuthStore(s => s.setCanAccessDailySales);
  const replaceToken = useAuthStore(s => s.replaceToken);

  // Renew a valid session whenever the installed Hub starts. This keeps a
  // regularly used PWA signed in across app close, background and device lock,
  // while logout still revokes the same server-side session.
  useEffect(() => {
    if (!isAuthenticated) return;
    authApi.refreshSession()
      .then(r => {
        const token = r.data?.data?.token;
        if (typeof token === 'string') replaceToken(token);
        return authApi.getMe();
      })
      .then(r => {
        const value = r.data?.data?.canAccessDailySales;
        if (typeof value === 'boolean') setCanAccessDailySales(value);
      })
      .catch(() => {});
  }, [isAuthenticated, replaceToken, setCanAccessDailySales]);

  // Re-subscribe to push only when authenticated and permission already granted
  useEffect(() => {
    if (isAuthenticated && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      subscribeAdminToPush().catch(() => {});
    }
  }, [isAuthenticated]);

  // Live order stream: gives open hub tabs instant order/status events
  // regardless of web-push delivery (which lags on weak networks).
  useEffect(() => {
    if (isAuthenticated) startOrderStream();
    else stopOrderStream();
    return () => stopOrderStream();
  }, [isAuthenticated]);

  useEffect(() => { configureNativeChrome().catch(() => {}); }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    const themeColor = isDark ? '#18191a' : '#FEB503';
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta: Element) => {
      const m = meta as HTMLMetaElement;
      m.content = themeColor;
    });
    const single = document.querySelector('meta[name="theme-color"]:not([media])');
    if (single) (single as HTMLMetaElement).content = themeColor;
    setNativeStatusBar(themeColor, !isDark).catch(() => {});
  }, [isDark]);

  return (
    <BrowserRouter>
      <NetworkStatus>
        <InstallPrompt />
        <RouteErrorBoundary>
        <Suspense fallback={<RouteLoading />}>
        <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/"                element={<ProtectedRoute path="/"><DashboardPage /></ProtectedRoute>} />
        <Route path="/orders"          element={<ProtectedRoute path="/orders"><OrdersPage /></ProtectedRoute>} />
        <Route path="/billing-pos"     element={<ProtectedRoute path="/billing-pos"><BillingPosPage /></ProtectedRoute>} />
        <Route path="/products"        element={<ProtectedRoute path="/products"><ProductsPage /></ProtectedRoute>} />
        <Route path="/categories"      element={<ProtectedRoute path="/categories"><CategoriesPage /></ProtectedRoute>} />
        <Route path="/customers"       element={<ProtectedRoute path="/customers"><CustomersPage /></ProtectedRoute>} />
        <Route path="/customer-leads"   element={<ProtectedRoute path="/customer-leads"><CustomerLeadsPage /></ProtectedRoute>} />
        <Route path="/suggestions"      element={<ProtectedRoute path="/suggestions"><SuggestionsPage /></ProtectedRoute>} />
        <Route path="/analytics"       element={<ProtectedRoute path="/analytics"><AnalyticsPage /></ProtectedRoute>} />
        <Route path="/install-analytics" element={<ProtectedRoute path="/install-analytics"><InstallAnalyticsPage /></ProtectedRoute>} />
        <Route path="/stores"          element={<ProtectedRoute path="/stores"><StoresPage /></ProtectedRoute>} />
        <Route path="/zones"           element={<ProtectedRoute path="/zones"><ZonesPage /></ProtectedRoute>} />
        <Route path="/subscriptions"   element={<ProtectedRoute path="/subscriptions"><SubscriptionsPage /></ProtectedRoute>} />
        <Route path="/users"           element={<ProtectedRoute path="/users"><UsersPage /></ProtectedRoute>} />
        <Route path="/compliance"      element={<ProtectedRoute path="/compliance"><CompliancePage /></ProtectedRoute>} />
        <Route path="/profile"         element={<ProtectedRoute path="/profile"><ProfilePage /></ProtectedRoute>} />
        <Route path="/change-password" element={<ProtectedRoute path="/change-password"><ChangePasswordPage /></ProtectedRoute>} />
        <Route path="/more"             element={<ProtectedRoute path="/more"><MorePage /></ProtectedRoute>} />
        <Route path="/apply"            element={<ApplyPage />} />
        <Route path="/merchant-terms"   element={<MerchantTermsPage />} />
        <Route path="/hub"              element={<LandingPage />} />
        <Route path="/landing"          element={<LandingPage />} />
        <Route path="/store-applications" element={<ProtectedRoute path="/store-applications"><StoreApplicationsPage /></ProtectedRoute>} />
        <Route path="/catalog"            element={<ProtectedRoute path="/catalog"><CatalogPage /></ProtectedRoute>} />
        <Route path="/team"              element={<Navigate to="/stores" replace />} />
        <Route path="/delivery"          element={<ProtectedRoute path="/delivery"><DeliveryPage /></ProtectedRoute>} />
        <Route path="/inventory"         element={<ProtectedRoute path="/inventory"><InventoryPage /></ProtectedRoute>} />
        <Route path="/feedback"          element={<ProtectedRoute path="/feedback"><FeedbackPage /></ProtectedRoute>} />
        <Route path="/campaigns"         element={<ProtectedRoute path="/campaigns"><CampaignsPage /></ProtectedRoute>} />
        <Route path="/promotions"        element={<ProtectedRoute path="/promotions"><PromotionsPage /></ProtectedRoute>} />
        <Route path="/restore-order"     element={<ProtectedRoute path="/restore-order"><RestoreOrderPage /></ProtectedRoute>} />
        <Route path="/carousel"          element={<ProtectedRoute path="/carousel"><CarouselPage /></ProtectedRoute>} />
        <Route path="/image-manager"     element={<ProtectedRoute path="/image-manager"><ImageManagerPage /></ProtectedRoute>} />
        <Route path="/home-sections"     element={<ProtectedRoute path="/home-sections"><HomeSectionsPage /></ProtectedRoute>} />
        <Route path="/referrals"        element={<ProtectedRoute path="/referrals"><ReferralPage /></ProtectedRoute>} />
        <Route path="/referral-overview" element={<Navigate to="/referrals?tab=overview" replace />} />
        <Route path="/referral-campaigns" element={<Navigate to="/referrals?tab=campaigns" replace />} />
        <Route path="/referral-records" element={<Navigate to="/referrals?tab=records" replace />} />
        <Route path="/referral-customer-rewards" element={<Navigate to="/referrals?tab=customers" replace />} />
        <Route path="/referral-ledger" element={<Navigate to="/referrals?tab=ledger" replace />} />
        <Route path="/referral-fraud" element={<Navigate to="/referrals?tab=fraud" replace />} />
        <Route path="/referral-reports" element={<Navigate to="/referrals?tab=reports" replace />} />
        <Route path="/daily-sales"      element={<ProtectedRoute path="/daily-sales"><DailySalesPage /></ProtectedRoute>} />
        <Route path="/top-selling"     element={<ProtectedRoute path="/top-selling"><TopSellingProductsPage /></ProtectedRoute>} />
        <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
        </RouteErrorBoundary>
      </NetworkStatus>
    </BrowserRouter>
  );
}
