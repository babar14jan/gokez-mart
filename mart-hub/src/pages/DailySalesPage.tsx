import { useEffect, useState, useCallback } from 'react';
import { RefreshCw, Loader2, CalendarDays } from 'lucide-react';
import { dailySalesApi, type DailySalesDay, type DailySalesMode, type OfflineSale } from '../services/api';
import { getActiveStoreId } from '../utils/store';
import PageSkeleton from '../components/PageSkeleton';
import { DateRangeChips } from '../components/DateRangeFilter';

const inr = (n: number) => `₹${(Number.isFinite(n) ? n : 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

type Mode = DailySalesMode;

export default function DailySalesPage() {
  const storeId = getActiveStoreId();
  const [mode, setMode] = useState<Mode>('today');
  const [days, setDays] = useState<DailySalesDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [customFrom, setCustomFrom] = useState(todayStr());
  const [customTo, setCustomTo] = useState(todayStr());
  const [entryDate, setEntryDate] = useState(todayStr());
  const [entries, setEntries] = useState<OfflineSale[]>([]);
  const [entriesLoading, setEntriesLoading] = useState(false);
  const [entryError, setEntryError] = useState('');

  const load = useCallback(async (m: Mode, from?: string, to?: string) => {
    setLoading(true);
    try {
      const params: { mode: Mode; from?: string; to?: string; storeId: string } = { mode: m, storeId };
      if (m === 'custom') { params.from = from || todayStr(); params.to = to || todayStr(); }
      const res = await dailySalesApi.getRange(params);
      const rows: DailySalesDay[] = res.data?.data || [];
      setDays(rows);
      if (rows.length > 0) {
        const latest = rows[rows.length - 1].date;
        setEntryDate(prev => rows.some(d => d.date === prev) ? prev : latest);
      }
    } catch {
      setDays([]);
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  const loadEntries = useCallback(async (date: string) => {
    if (!date) return;
    setEntriesLoading(true);
    setEntryError('');
    try {
      const res = await dailySalesApi.getEntries(date, storeId);
      setEntries(res.data?.data || []);
    } catch {
      setEntries([]);
      setEntryError('Could not load POS sales for this day.');
    } finally {
      setEntriesLoading(false);
    }
  }, [storeId]);

  useEffect(() => { load(mode, customFrom, customTo); }, [mode, load]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadEntries(entryDate); }, [entryDate, loadEntries]);

  const refreshAll = () => { load(mode, customFrom, customTo); loadEntries(entryDate); };
  const applyCustom = () => { if (customFrom && customTo) load('custom', customFrom, customTo); };
  const total = (key: keyof DailySalesDay) => days.reduce((s, d) => s + (Number(d[key]) || 0), 0);

  if (loading && days.length === 0) return <PageSkeleton />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Sales Overview</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">App orders and POS counter sales (same order system), by store.</p>
        </div>
        <button onClick={refreshAll} title="Refresh sales" aria-label="Refresh sales"
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-purple-600 text-white shadow-sm hover:bg-purple-700">
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <DateRangeChips
          active={mode === 'month' ? 'all' : mode}
          onSelect={(id) => { const next = (id === 'all' ? 'month' : id) as Mode; setMode(next); if (next !== 'custom') load(next); }}
          from={customFrom}
          to={customTo}
          onFromChange={setCustomFrom}
          onToChange={setCustomTo}
          showCustomInputs={false}
        />
        {mode === 'custom' && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-slate-500 dark:text-slate-400">
              From
              <input type="date" value={customFrom} max={todayStr()} onChange={e => setCustomFrom(e.target.value)}
                className="ml-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100" />
            </label>
            <label className="text-xs text-slate-500 dark:text-slate-400">
              To
              <input type="date" value={customTo} max={todayStr()} onChange={e => setCustomTo(e.target.value)}
                className="ml-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100" />
            </label>
            <button onClick={applyCustom} className="rounded-lg bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-black dark:bg-white dark:text-gray-900">Apply</button>
          </div>
        )}
        <div className="ml-auto text-xs text-slate-400 dark:text-slate-500">Click a row to view that day&apos;s POS sales.</div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="App orders (delivered)" value={String(total('ordersDelivered'))} tone="slate" />
        <SummaryCard label="App net (after coupon)" value={inr(total('orderValueAfterCoupon'))} tone="indigo" />
        <SummaryCard label="POS counter total" value={inr(total('offlineTotal'))} tone="emerald" sub={`Cash ${inr(total('offlineCash'))} · UPI ${inr(total('offlineUpi'))}`} />
        <SummaryCard label="Total day sales" value={inr(total('totalDaySales'))} tone="violet" sub="Store fulfillment + POS counter" />
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-400">
              <th className="px-3 py-3">Date</th>
              <th className="px-3 py-3 text-right">Delivered</th>
              <th className="px-3 py-3 text-right">Cancelled</th>
              <th className="px-3 py-3 text-right">App subtotal</th>
              <th className="px-3 py-3 text-right">Coupon</th>
              <th className="px-3 py-3 text-right">Delivery</th>
              <th className="px-3 py-3 text-right">COD</th>
              <th className="px-3 py-3 text-right">UPI</th>
              <th className="px-3 py-3 text-right">POS cash</th>
              <th className="px-3 py-3 text-right">POS UPI</th>
              <th className="px-3 py-3 text-right">POS total</th>
              <th className="px-3 py-3 text-right">Day total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
            {days.length === 0 && (
              <tr><td colSpan={12} className="px-4 py-10 text-center text-slate-400 dark:text-slate-500">No sales in this period.</td></tr>
            )}
            {days.map(d => {
              const selected = d.date === entryDate;
              return (
                <tr key={d.date} onClick={() => setEntryDate(d.date)}
                  className={`cursor-pointer transition-colors ${selected ? 'bg-indigo-50/70 dark:bg-indigo-900/20' : 'hover:bg-slate-50 dark:hover:bg-slate-700/30'}`}>
                  <td className="whitespace-nowrap px-3 py-2.5 font-medium text-slate-800 dark:text-slate-100">
                    {d.date}{selected && <span className="ml-2 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300">selected</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{d.ordersDelivered}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-500 dark:text-slate-400">{d.ordersCancelled}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{inr(d.subtotalValue)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-amber-600 dark:text-amber-400">{(d.couponDeduction || 0) > 0 ? `- ${inr(d.couponDeduction || 0)}` : '—'}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{inr(d.deliveryCharge)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{inr(d.codValue)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{inr(d.upiValue)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{d.offlineCash > 0 ? inr(d.offlineCash) : '—'}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{d.offlineUpi > 0 ? inr(d.offlineUpi) : '—'}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums font-medium text-emerald-700 dark:text-emerald-400">{d.offlineTotal > 0 ? inr(d.offlineTotal) : '—'}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-slate-900 dark:text-white">{inr(d.totalDaySales)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-700">
          <div>
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">POS sales — {entryDate}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Counter sales recorded via POS Billing (read-only here).</p>
          </div>
          <span className="text-xs text-slate-400 dark:text-slate-500">{entries.length} {entries.length === 1 ? 'bill' : 'bills'}</span>
        </header>
        {entryError && <p className="px-4 py-3 text-sm text-rose-500">{entryError}</p>}
        {entriesLoading ? (
          <div className="flex items-center gap-2 px-4 py-6 text-sm text-slate-500 dark:text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>
        ) : entries.length === 0 ? (
          <p className="px-4 py-6 text-sm text-slate-400 dark:text-slate-500">No POS sales for this day.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-700 dark:bg-slate-900/30 dark:text-slate-400">
                  <th className="px-4 py-2.5">Items</th>
                  <th className="px-4 py-2.5">Payment</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Billed by</th>
                  <th className="px-4 py-2.5">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                {entries.map(e => (
                  <tr key={e.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-700/20">
                    <td className="px-4 py-2.5 text-slate-800 dark:text-slate-100">{e.productName}</td>
                    <td className="px-4 py-2.5"><span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${e.paymentMethod === 'cash' ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' : 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300'}`}>{e.paymentMethod}</span></td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-slate-900 dark:text-white">{inr(e.total)}</td>
                    <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">{e.recordedBy?.name || e.recordedBy?.username || '—'}</td>
                    <td className="max-w-[220px] truncate px-4 py-2.5 text-slate-500 dark:text-slate-400" title={e.notes || ''}>{e.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="flex items-start gap-2 text-xs text-slate-400 dark:text-slate-500">
        <CalendarDays className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        App figures are live from delivered app orders. POS counter figures are live from POS Billing orders (`HUB_POS`). Record new counter sales in POS Billing.
      </p>
    </div>
  );
}

function SummaryCard({ label, value, tone, sub }: { label: string; value: string; tone: 'slate' | 'indigo' | 'emerald' | 'violet'; sub?: string }) {
  const toneClass: Record<string, string> = {
    slate: 'bg-slate-50 text-slate-900 dark:bg-slate-900/40 dark:text-slate-100',
    indigo: 'bg-indigo-50 text-indigo-900 dark:bg-indigo-900/20 dark:text-indigo-200',
    emerald: 'bg-emerald-50 text-emerald-900 dark:bg-emerald-900/20 dark:text-emerald-200',
    violet: 'bg-violet-50 text-violet-900 dark:bg-violet-900/20 dark:text-violet-200',
  };
  return (
    <div className={`rounded-xl border border-slate-200 p-4 dark:border-slate-700 ${toneClass[tone]}`}>
      <p className="text-xs font-medium uppercase tracking-wide opacity-70">{label}</p>
      <p className="mt-2 text-2xl font-bold tabular-nums">{value}</p>
      {sub && <p className="mt-1 text-xs opacity-70">{sub}</p>}
    </div>
  );
}
