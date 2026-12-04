import { useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck, ShoppingBag, Users, Search, X, ChevronDown,
  TrendingUp, Repeat, UserPlus, ClipboardList, PackageCheck, Ban,
  CalendarClock, MapPin, LogIn,
} from 'lucide-react';
import {
  customersApi,
  type CustomerSort,
  type CustomerStats,
  type SummaryRange,
  type HubCustomer,
  type CustomerActivity,
  type CustomerLoginFilter,
  type CustomerAddressSource,
} from '../services/api';
import PageSkeleton from '../components/PageSkeleton';
import { CustomDateInputs, istDay } from '../components/DateRangeFilter';

interface CustomerCounts {
  total: number;
  signedIn: number;
  guestCheckout: number;
}

interface CustomerPagination {
  offset: number;
  total: number;
  hasMore: boolean;
}

type CustomerRange = SummaryRange | 'yesterday';

const PAGE_SIZE = 50;

const SORT_OPTIONS: { id: CustomerSort; label: string }[] = [
  { id: 'delivered_desc', label: 'Most delivered' },
  { id: 'last_delivered_desc', label: 'Last delivered' },
  { id: 'last_cancelled_desc', label: 'Last cancelled' },
  { id: 'last_login_desc', label: 'Last login' },
  { id: 'orders_desc', label: 'Most orders' },
  { id: 'spend_desc', label: 'Highest spend' },
  { id: 'name_asc', label: 'Name (A–Z)' },
  { id: 'newest', label: 'Newest' },
];

const RANGE_OPTIONS: { id: CustomerRange; label: string; mobileLabel?: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday', mobileLabel: "Y'Day" },
  { id: '7d', label: '7 days', mobileLabel: '7D' },
  { id: '30d', label: '30 days', mobileLabel: '30D' },
  { id: 'custom', label: 'Custom' },
];

const ACTIVITY_OPTIONS: { id: CustomerActivity; label: string }[] = [
  { id: 'all', label: 'All activity' },
  { id: 'delivered', label: 'Delivered' },
  { id: 'never_delivered', label: 'No delivery' },
  { id: 'cancelled', label: 'Cancelled' },
];

const LOGIN_OPTIONS: { id: CustomerLoginFilter; label: string }[] = [
  { id: 'all', label: 'Any login' },
  { id: 'logged_in', label: 'Logged in' },
  { id: 'never_logged_in', label: 'Never logged in' },
];

const ADDRESS_SOURCE_LABEL: Record<NonNullable<CustomerAddressSource>, string> = {
  delivered: 'Last delivery address',
  saved: 'Saved address',
  cancelled: 'Last cancellation address',
};

const DATE_FORMAT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
});

const EMPTY_STATS: CustomerStats = {
  totalCustomers: 0, totalRevenue: 0, totalOrders: 0,
  repeatCustomers: 0, newCustomers: 0,
  signupCustomers: 0, signupWithOrders: 0, signupWithoutOrders: 0,
  avgOrderValue: 0, avgOrders: 0,
  deliveredCustomers: 0, neverDeliveredCustomers: 0,
  cancelledCustomers: 0, loggedInCustomers: 0,
};

const formatDate = (value: string | null | undefined) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : DATE_FORMAT.format(date);
};

const formatMoney = (value: number | null | undefined) => {
  if (value === null || value === undefined) return '—';
  return `₹${Math.round(Number(value) || 0).toLocaleString('en-IN')}`;
};

export default function CustomersPage() {
  const [customers, setCustomers] = useState<HubCustomer[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [activeTab, setActiveTab] = useState<'all' | HubCustomer['identityType']>('all');
  const [activity, setActivity] = useState<CustomerActivity>('all');
  const [login, setLogin] = useState<CustomerLoginFilter>('all');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sort, setSort] = useState<CustomerSort>('delivered_desc');
  const [sortOpen, setSortOpen] = useState(false);
  const [counts, setCounts] = useState<CustomerCounts>({ total: 0, signedIn: 0, guestCheckout: 0 });
  const [stats, setStats] = useState<CustomerStats>(EMPTY_STATS);
  const [pagination, setPagination] = useState<CustomerPagination>({ offset: 0, total: 0, hasMore: false });
  const [error, setError] = useState('');
  const [range, setRange] = useState<CustomerRange>('all');
  const [customFrom, setCustomFrom] = useState(istDay());
  const [customTo, setCustomTo] = useState(istDay());

  const rangeParams = () => ({
    range: range === 'yesterday' ? 'custom' : range,
    from: range === 'yesterday' ? istDay(-1) : range === 'custom' ? customFrom : undefined,
    to: range === 'yesterday' ? istDay(-1) : range === 'custom' ? customTo : undefined,
  });

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setError('');
    setRefreshing(true);
    customersApi.getAll({
      identity: activeTab,
      activity,
      login,
      search: debouncedSearch,
      sort,
      limit: PAGE_SIZE,
      offset: 0,
      ...rangeParams(),
    })
      .then(r => {
        if (cancelled) return;
        setCustomers(r.data.data || []);
        setCounts(r.data.counts || { total: 0, signedIn: 0, guestCheckout: 0 });
        setStats(r.data.stats || EMPTY_STATS);
        setPagination(r.data.pagination || { offset: 0, total: 0, hasMore: false });
      })
      .catch(() => { if (!cancelled) setError('Could not load customers. Please try again.'); })
      .finally(() => { if (!cancelled) { setRefreshing(false); setLoading(false); } });
    return () => { cancelled = true; };
  }, [activeTab, activity, login, sort, debouncedSearch, range, customFrom, customTo]);

  const loadMore = async () => {
    if (loadingMore || !pagination.hasMore) return;
    setLoadingMore(true);
    setError('');
    try {
      const response = await customersApi.getAll({
        identity: activeTab,
        activity,
        login,
        search: debouncedSearch,
        sort,
        limit: PAGE_SIZE,
        offset: customers.length,
        ...rangeParams(),
      });
      setCustomers(current => [...current, ...(response.data.data || [])]);
      setCounts(response.data.counts || counts);
      setStats(response.data.stats || stats);
      setPagination(response.data.pagination || pagination);
    } catch {
      setError('Could not load more customers. Please try again.');
    } finally { setLoadingMore(false); }
  };

  const repeatShare = stats.totalCustomers > 0 ? Math.round((stats.repeatCustomers / stats.totalCustomers) * 100) : 0;

  const kpis = useMemo(() => ([
    { label: 'Total Customers', value: counts.total.toLocaleString('en-IN'), sub: `${counts.signedIn} signed in · ${counts.guestCheckout} guest`, icon: Users, gradient: 'from-cyan-500 to-cyan-600' },
    { label: 'Delivered Customers', value: stats.deliveredCustomers.toLocaleString('en-IN'), sub: `${stats.totalOrders} delivered orders`, icon: PackageCheck, gradient: 'from-emerald-500 to-emerald-600' },
    { label: 'No Delivery Yet', value: stats.neverDeliveredCustomers.toLocaleString('en-IN'), sub: 'Never completed an order', icon: ClipboardList, gradient: 'from-slate-500 to-slate-600' },
    { label: 'Cancelled Customers', value: stats.cancelledCustomers.toLocaleString('en-IN'), sub: 'At least one stopped order', icon: Ban, gradient: 'from-rose-500 to-rose-600' },
    { label: 'Logged In', value: stats.loggedInCustomers.toLocaleString('en-IN'), sub: 'Successful OTP verification', icon: LogIn, gradient: 'from-indigo-500 to-indigo-600' },
    { label: 'New Customers', value: stats.signupCustomers.toLocaleString('en-IN'), sub: `${stats.signupWithOrders} ordered · ${stats.signupWithoutOrders} no order`, icon: UserPlus, gradient: 'from-violet-500 to-violet-600' },
    { label: 'Returning Customers', value: stats.repeatCustomers.toLocaleString('en-IN'), sub: `${repeatShare}% of buyers`, icon: Repeat, gradient: 'from-amber-500 to-amber-600' },
    { label: 'Avg Order Value', value: `₹${stats.avgOrderValue.toFixed(0)}`, sub: `${stats.avgOrders} orders per buyer`, icon: TrendingUp, gradient: 'from-blue-500 to-blue-600' },
  ]), [stats, repeatShare, counts]);

  if (loading) return <PageSkeleton />;

  const tabs = [
    { id: 'all' as const, label: 'All', count: counts.total },
    { id: 'signed_in' as const, label: 'Signed In', count: counts.signedIn },
    { id: 'guest_checkout' as const, label: 'Guest', count: counts.guestCheckout },
  ];

  const activeSort = SORT_OPTIONS.find(o => o.id === sort) || SORT_OPTIONS[0];

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-500 dark:text-slate-400">Separate OTP-signed-in customers from direct guest checkout customers and track their latest activity.</p>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex shrink-0 flex-wrap gap-1 rounded-lg border border-gray-200 bg-gray-50 p-1 dark:border-slate-700 dark:bg-slate-900/40">
          {RANGE_OPTIONS.map(option => (
            <button key={option.id} type="button" aria-pressed={range === option.id} onClick={() => setRange(option.id)}
              className={`inline-flex items-center justify-center whitespace-nowrap rounded-md border px-2 py-1.5 text-xs font-bold transition-colors sm:px-2.5 ${
                range === option.id
                  ? 'border-emerald-500 bg-emerald-500 text-white'
                  : 'border-gray-200 text-gray-600 dark:border-slate-600 dark:text-slate-300'
              }`}>
              {option.mobileLabel ? (
                <>
                  <span className="hidden sm:inline">{option.label}</span>
                  <span className="sm:hidden">{option.mobileLabel}</span>
                </>
              ) : option.label}
            </button>
          ))}
        </div>
        <CustomDateInputs active={range} from={customFrom} to={customTo} onFromChange={setCustomFrom} onToChange={setCustomTo} />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3 items-stretch">
        {kpis.map(k => (
          <div key={k.label} className="kpi-card h-full cursor-default">
            <div className="flex items-center gap-3 w-full min-w-0">
              <div className={`w-8 h-8 rounded-lg bg-gradient-to-br ${k.gradient} flex items-center justify-center flex-shrink-0`}>
                <k.icon className="w-4 h-4 text-white" />
              </div>
              <p className="min-w-0 break-words text-lg font-bold leading-tight text-gray-900 dark:text-white sm:text-xl">{k.value}</p>
            </div>
            <div className="min-w-0 w-full">
              <p className="break-words text-xs font-semibold leading-snug text-gray-600 dark:text-slate-300">{k.label}</p>
              <p className="mt-1 break-words text-xs font-semibold leading-snug text-gray-500 dark:text-slate-400">{k.sub}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="inline-flex w-full rounded-lg border border-gray-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-800 sm:w-auto" role="tablist" aria-label="Customer identity filters">
        {tabs.map(tab => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`min-w-0 flex-1 rounded-md px-3 py-2 text-sm font-semibold transition-colors sm:flex-none ${
              activeTab === tab.id
                ? 'bg-emerald-500 text-white'
                : 'text-gray-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-700'
            }`}
          >
            {tab.label} <span className="ml-1 text-xs opacity-80">{tab.count}</span>
          </button>
        ))}
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        <FilterChips label="Activity" value={activity} options={ACTIVITY_OPTIONS} onChange={setActivity} />
        <FilterChips label="Login" value={login} options={LOGIN_OPTIONS} onChange={setLogin} />
      </div>

      <div className="flex items-center gap-2">
        <div className="relative inline-block flex-shrink-0">
          <button
            type="button"
            onClick={() => setSortOpen(o => !o)}
            aria-haspopup="listbox"
            aria-expanded={sortOpen}
            className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-300 border border-gray-200 dark:border-slate-700 hover:border-gray-400 transition-all"
          >
            <TrendingUp className="w-3.5 h-3.5 text-gray-400" />
            Sort: {activeSort.label}
            <ChevronDown className={`w-3.5 h-3.5 text-gray-400 transition-transform ${sortOpen ? 'rotate-180' : ''}`} />
          </button>
          {sortOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setSortOpen(false)} />
              <div className="absolute top-full mt-1.5 left-0 w-48 bg-white dark:bg-slate-800 rounded-2xl shadow-xl border border-gray-100 dark:border-slate-700 py-1.5 z-20">
                {SORT_OPTIONS.map(option => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => { setSort(option.id); setSortOpen(false); }}
                    className={`w-full flex items-center px-3 py-2 text-xs font-semibold transition-colors ${
                      sort === option.id
                        ? 'bg-gray-50 dark:bg-slate-700 text-gray-900 dark:text-white'
                        : 'text-gray-600 dark:text-slate-400 hover:bg-gray-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    <span className="flex-1 text-left">{option.label}</span>
                    {sort === option.id && <span className="text-emerald-500">✓</span>}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search name, mobile, saved or delivery address"
            className="w-full pl-9 pr-8 py-2 text-xs bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-300 border border-gray-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
          />
          {search && (
            <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2">
              <X className="w-3.5 h-3.5 text-gray-400" />
            </button>
          )}
        </div>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300" role="alert">{error}</div>}

      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm overflow-hidden">
        {refreshing && customers.length > 0 && (
          <div className="flex items-center justify-center gap-2 py-2 text-xs text-gray-500 dark:text-slate-400 border-b border-gray-50 dark:border-slate-700">
            <div className="w-3.5 h-3.5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            Updating…
          </div>
        )}
        {customers.length === 0 ? (
          <div className="text-center py-16 text-gray-500 dark:text-slate-400">
            <Users className="w-10 h-10 mx-auto mb-3 opacity-30" />
            <p className="text-sm">
              {debouncedSearch
                ? `No customers match “${debouncedSearch}”.`
                : `No ${activeTab === 'all' ? '' : activeTab === 'signed_in' ? 'signed-in ' : 'guest checkout '}customers match these filters.`}
            </p>
          </div>
        ) : (
          <>
            <div className="divide-y divide-gray-50 dark:divide-slate-700 md:hidden">
              {customers.map(customer => <CustomerCard key={customer.id} customer={customer} />)}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[1240px] text-left text-sm">
                <thead className="border-b border-gray-100 bg-gray-50 text-xs uppercase text-gray-500 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-400">
                  <tr>
                    <th scope="col" className="sticky left-0 z-10 bg-gray-50 px-4 py-3 font-semibold dark:bg-slate-900/40">Customer</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Address</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Delivered</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Last delivered</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Last cancelled</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Last login</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Spend (range)</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Joined</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50 dark:divide-slate-700">
                  {customers.map(customer => <CustomerRow key={customer.id} customer={customer} />)}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
      {customers.length > 0 && pagination.hasMore && (
        <div className="flex justify-center">
          <button type="button" onClick={loadMore} disabled={loadingMore}
            className="min-h-10 rounded-lg border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
            {loadingMore ? 'Loading...' : `Load more (${customers.length} of ${pagination.total})`}
          </button>
        </div>
      )}
    </div>
  );
}

function FilterChips<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-800">
      <span className="px-2 text-[11px] font-bold uppercase text-gray-400">{label}</span>
      {options.map(option => (
        <button key={option.id} type="button" aria-pressed={value === option.id} onClick={() => onChange(option.id)}
          className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
            value === option.id
              ? 'bg-emerald-500 text-white'
              : 'text-gray-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-700'
          }`}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

function IdentityBadge({ identity }: { identity: HubCustomer['identityType'] }) {
  const signedIn = identity === 'signed_in';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
      signedIn
        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
        : 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300'
    }`}>
      {signedIn ? <ShieldCheck className="h-3 w-3" /> : <ShoppingBag className="h-3 w-3" />}
      {signedIn ? 'Signed in' : 'Guest checkout'}
    </span>
  );
}

function CustomerAvatar({ customer }: { customer: HubCustomer }) {
  return (
    <div className={`w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 ${
      customer.identityType === 'signed_in' ? 'bg-emerald-100' : 'bg-violet-100'
    }`}>
      <span className={`text-sm font-bold ${customer.identityType === 'signed_in' ? 'text-emerald-700' : 'text-violet-700'}`}>
        {(customer.name || customer.phone)[0].toUpperCase()}
      </span>
    </div>
  );
}

function AddressCell({ customer }: { customer: HubCustomer }) {
  const address = customer.effectiveAddress || customer.address;
  if (!address) return <span className="text-xs text-gray-400 dark:text-slate-500">No address</span>;
  const source = customer.addressSource ? ADDRESS_SOURCE_LABEL[customer.addressSource] : 'On file';
  return (
    <div className="min-w-0">
      <p className="truncate text-xs text-gray-700 dark:text-slate-200" title={address}>{address}</p>
      <p className="mt-0.5 text-[10px] text-gray-400 dark:text-slate-500">{source}</p>
    </div>
  );
}

function Metric({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0 rounded-lg bg-gray-50 px-2 py-1.5 dark:bg-slate-900/40">
      <p className="truncate text-[10px] font-semibold uppercase text-gray-400">{label}</p>
      <p className="truncate text-xs font-bold text-gray-800 dark:text-slate-100" title={value}>{value}</p>
      {sub && <p className="truncate text-[10px] text-gray-500 dark:text-slate-400">{sub}</p>}
    </div>
  );
}

function CustomerCard({ customer }: { customer: HubCustomer }) {
  return (
    <details className="group px-4 py-3">
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        <div className="flex items-start gap-3">
          <CustomerAvatar customer={customer} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-gray-900 dark:text-white">{customer.name || 'Customer'}</p>
              <IdentityBadge identity={customer.identityType} />
            </div>
            <p className="mt-0.5 text-xs text-gray-500 dark:text-slate-400">{customer.phone}</p>
            <div className="mt-1 flex items-start gap-1 text-xs text-gray-500 dark:text-slate-400">
              <MapPin className="mt-0.5 h-3 w-3 flex-shrink-0" />
              <span className="line-clamp-2">{customer.effectiveAddress || customer.address || 'No address on file'}</span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Metric label="Delivered" value={`${customer.lifetimeDeliveredOrders} orders`} sub={formatMoney(customer.lifetimeSpent)} />
              <Metric label="Last delivered" value={formatDate(customer.lastDeliveredAt)} sub={formatMoney(customer.lastDeliveredValue)} />
              <Metric label="Last cancelled" value={formatDate(customer.lastCancelledAt)} sub={formatMoney(customer.lastCancelledValue)} />
              <Metric label="Last login" value={formatDate(customer.lastLoginAt)} />
            </div>
            <div className="mt-2 flex items-center justify-between text-[10px] font-semibold text-gray-400">
              <span>{customer.lifetimeCanceledOrders} cancelled · {formatMoney(customer.totalSpent)} in range</span>
              <span className="text-emerald-600 dark:text-emerald-400">Details {customer.effectiveAddress ? '· address' : ''}</span>
            </div>
          </div>
        </div>
      </summary>
      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-gray-100 pt-3 dark:border-slate-700">
        <Metric label="Cancelled orders" value={`${customer.lifetimeCanceledOrders}`} />
        <Metric label="Range spend" value={formatMoney(customer.totalSpent)} />
        <Metric label="Last delivery address" value={customer.lastDeliveredAddress || '—'} />
        <Metric label="Last cancellation address" value={customer.lastCancelledAddress || '—'} />
        <Metric label="Address source" value={customer.addressSource ? ADDRESS_SOURCE_LABEL[customer.addressSource] : '—'} />
        <Metric label="Customer since" value={formatDate(customer.createdAt)} />
      </div>
    </details>
  );
}

function CustomerRow({ customer }: { customer: HubCustomer }) {
  return (
    <tr className="hover:bg-gray-50 dark:hover:bg-slate-700/40">
      <td className="sticky left-0 z-10 bg-white px-4 py-3 dark:bg-slate-800">
        <div className="flex items-center gap-3">
          <CustomerAvatar customer={customer} />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">{customer.name || 'Customer'}</p>
            <p className="text-xs text-gray-500 dark:text-slate-400">{customer.phone}</p>
            <div className="mt-1"><IdentityBadge identity={customer.identityType} /></div>
          </div>
        </div>
      </td>
      <td className="max-w-[260px] px-4 py-3"><AddressCell customer={customer} /></td>
      <td className="px-4 py-3">
        <p className="text-sm font-bold text-gray-900 dark:text-white">{customer.lifetimeDeliveredOrders}</p>
        <p className="text-xs text-gray-500 dark:text-slate-400">{customer.lifetimeCanceledOrders} cancelled</p>
      </td>
      <td className="whitespace-nowrap px-4 py-3">
        <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400">{formatMoney(customer.lastDeliveredValue)}</p>
        <p className="text-xs text-gray-500 dark:text-slate-400">{formatDate(customer.lastDeliveredAt)}</p>
      </td>
      <td className="whitespace-nowrap px-4 py-3">
        <p className="text-sm font-bold text-rose-600 dark:text-rose-400">{formatMoney(customer.lastCancelledValue)}</p>
        <p className="text-xs text-gray-500 dark:text-slate-400">{formatDate(customer.lastCancelledAt)}</p>
      </td>
      <td className="whitespace-nowrap px-4 py-3">
        <div className="flex items-center gap-1.5 text-xs text-gray-700 dark:text-slate-200">
          <CalendarClock className="h-3.5 w-3.5 text-gray-400" />
          {formatDate(customer.lastLoginAt)}
        </div>
      </td>
      <td className="whitespace-nowrap px-4 py-3">
        <p className="text-sm font-bold text-gray-900 dark:text-white">{formatMoney(customer.totalSpent)}</p>
        <p className="text-xs text-gray-500 dark:text-slate-400">{customer.completedOrders} completed</p>
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500 dark:text-slate-400">{formatDate(customer.createdAt)}</td>
    </tr>
  );
}
