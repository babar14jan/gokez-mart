import { useEffect, useState } from 'react';
import { Download, Phone, QrCode, Users, TrendingDown } from 'lucide-react';
import {
  customerLeadsApi,
  type FunnelRange,
  type LeadsOverview,
  type LeadsOverviewRow,
} from '../services/api';
import QrSourcesPanel from '../components/QrSourcesPanel';
import { useAuthStore } from '../store/authStore';
import { DateRangeChips, type DateRangeId } from '../components/DateRangeFilter';

const todayInIst = () => {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value || '';
  return `${value('year')}-${value('month')}-${value('day')}`;
};

const yesterdayInIst = () => {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(Date.now() - 86400000));
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value || '';
  return `${value('year')}-${value('month')}-${value('day')}`;
};

interface Lead {
  id: string;
  phone: string;
  name: string | null;
  otpRequestCount: number;
  firstOtpRequestedAt: string;
  lastOtpRequestedAt: string;
  firstQrCodeId?: string | null;
  lastQrCodeId?: string | null;
  firstQrLabel?: string | null;
  lastQrLabel?: string | null;
  firstSource?: string | null;
}

const formatDate = (value: string | null | undefined) => value
  ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  : '-';

const formatMoney = (value: number) =>
  `₹${Math.round(value).toLocaleString('en-IN')}`;

const number = (value: number) => new Intl.NumberFormat('en-IN').format(value || 0);

export default function CustomerLeadsPage() {
  const { isSuperAdmin } = useAuthStore();
  const canAccessLeads = isSuperAdmin();

  const [tab, setTab] = useState<'overview' | 'qr'>('overview');
  const [range, setRange] = useState<FunnelRange>('today');
  const [customFrom, setCustomFrom] = useState(todayInIst);
  const [customTo, setCustomTo] = useState(todayInIst);
  const [distBy, setDistBy] = useState<'qr' | 'channel'>('qr');
  const [overview, setOverview] = useState<LeadsOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [overviewError, setOverviewError] = useState('');

  useEffect(() => {
    if (!canAccessLeads) {
      setLoading(false);
      setOverviewLoading(false);
      setError('Leads and funnel analytics are only available to super admins.');
      return;
    }
    setLoading(true);
    setError('');
    // Only "OTP not completed" prospects belong here. Verified customers and
    // checkout-only contacts are customers, and already live on the Customers page.
    customerLeadsApi.getAll(
      'unverified',
      range,
      range === 'custom' ? customFrom || undefined : undefined,
      range === 'custom' ? customTo || undefined : undefined,
    )
      .then(response => {
        setLeads(response.data.data || []);
        setTotal(response.data.counts?.unverified ?? 0);
      })
      .catch(() => setError('Could not load leads. Please try again.'))
      .finally(() => setLoading(false));
  }, [range, customFrom, customTo, canAccessLeads]);

  useEffect(() => {
    if (!canAccessLeads) return;
    let cancelled = false;
    setOverviewLoading(true);
    setOverviewError('');
    customerLeadsApi.getOverview(
      range,
      range === 'custom' ? customFrom || undefined : undefined,
      range === 'custom' ? customTo || undefined : undefined,
    )
      .then(response => { if (!cancelled) setOverview(response.data.data); })
      .catch(() => { if (!cancelled) setOverviewError('Could not load the leads overview. Please try again.'); })
      .finally(() => { if (!cancelled) setOverviewLoading(false); });
    return () => { cancelled = true; };
  }, [range, customFrom, customTo, canAccessLeads]);

  const handleRangeSelect = (id: DateRangeId) => {
    if (id === 'yesterday') {
      const yesterday = yesterdayInIst();
      setCustomFrom(yesterday);
      setCustomTo(yesterday);
      setRange('custom');
      return;
    }
    if (id === 'custom' && (!customFrom || !customTo)) {
      const today = todayInIst();
      setCustomFrom(today);
      setCustomTo(today);
    }
    setRange(id as FunnelRange);
  };

  const activeRange = range === 'custom'
    && customFrom === yesterdayInIst()
    && customTo === yesterdayInIst()
    ? 'yesterday'
    : range;

  const downloadMarketingCsv = async () => {
    setDownloading(true);
    try {
      const response = await customerLeadsApi.downloadMarketingCsv();
      const url = URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'gokez-marketing-leads.csv';
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setError('Could not download the marketing list. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  const kpis = overview?.kpis;
  const funnel = overview?.funnel ?? [];
  const funnelMax = Math.max(1, ...funnel.map(stage => stage.count));
  const rows = overview?.distributions?.[distBy] ?? [];

  return (
    <div className="space-y-3">
      <div className="flex w-fit items-center gap-1 rounded-xl bg-gray-100 p-1 dark:bg-slate-800" role="tablist" aria-label="Leads sections">
        <button
          type="button"
          role="tab"
          id="leads-tab"
          aria-controls="leads-panel"
          aria-selected={tab === 'overview'}
          tabIndex={tab === 'overview' ? 0 : -1}
          onClick={() => setTab('overview')}
          onKeyDown={event => {
            if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
              event.preventDefault();
              setTab('qr');
              document.getElementById('qr-tab')?.focus();
            }
          }}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${tab === 'overview' ? 'bg-white text-gray-900 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-gray-500 hover:text-gray-800 dark:text-slate-400 dark:hover:text-slate-200'}`}
        >
          <Users className="h-3.5 w-3.5" aria-hidden="true" /> Overview
        </button>
        <button
          type="button"
          role="tab"
          id="qr-tab"
          aria-controls="qr-panel"
          aria-selected={tab === 'qr'}
          tabIndex={tab === 'qr' ? 0 : -1}
          onClick={() => setTab('qr')}
          onKeyDown={event => {
            if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
              event.preventDefault();
              setTab('overview');
              document.getElementById('leads-tab')?.focus();
            }
          }}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${tab === 'qr' ? 'bg-white text-gray-900 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-gray-500 hover:text-gray-800 dark:text-slate-400 dark:hover:text-slate-200'}`}
        >
          <QrCode className="h-3.5 w-3.5" aria-hidden="true" /> QR Sources
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <DateRangeChips active={activeRange} onSelect={handleRangeSelect}
          from={customFrom} to={customTo} onFromChange={setCustomFrom} onToChange={setCustomTo} />
        <div className="flex-1" />
        {tab === 'overview' && (
          <button
            type="button"
            onClick={downloadMarketingCsv}
            disabled={downloading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50"
            title="Download verified customers who granted marketing consent as CSV"
            aria-label="Download verified customers who granted marketing consent as CSV"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {downloading ? 'Preparing...' : 'Marketing list'}
          </button>
        )}
      </div>

      {tab === 'qr' ? (
        <div role="tabpanel" id="qr-panel" aria-labelledby="qr-tab">
          <p className="text-xs text-gray-500 dark:text-slate-400">
            Create, pause and download printed QR codes. Performance for each source is on the Overview tab.
          </p>
          <QrSourcesPanel />
        </div>
      ) : (
        <div role="tabpanel" id="leads-panel" aria-labelledby="leads-tab" className="space-y-4">
          <p className="text-xs text-gray-500 dark:text-slate-400">
            Where shoppers come from, how far they get, and who still needs a follow-up. Times are India time.
          </p>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300" role="alert">
              {error}
            </div>
          )}
          {overviewError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300" role="alert">
              {overviewError}
            </div>
          )}

          {/* 1. KPI strip */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
            {overviewLoading && !kpis ? (
              Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="h-16 animate-pulse rounded-lg bg-gray-100 dark:bg-slate-800" />
              ))
            ) : kpis ? (
              <>
                <OverviewKpi label="Sessions" value={number(kpis.sessions)} sub="Unique visits" />
                <OverviewKpi label="New leads" value={number(kpis.leads)} sub="OTP requested" />
                <OverviewKpi label="Verified" value={number(kpis.verified)} sub="OTP completed" />
                <OverviewKpi label="Orders" value={number(kpis.ordered)} sub="Placed" />
                <OverviewKpi label="Lead → Order" value={`${kpis.leadToOrderPct}%`} sub={`${number(kpis.leadOrdered)} of ${number(kpis.leads)} leads`} />
                <OverviewKpi label="Revenue" value={formatMoney(kpis.revenue)} sub="Excl. cancelled / failed" />
              </>
            ) : null}
          </div>

          {/* 2. Source distribution */}
          <section className="rounded-lg border border-gray-100 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-gray-900 dark:text-white">Where leads come from</h2>
                <p className="text-[11px] text-gray-500 dark:text-slate-400">Visits, leads and orders grouped by source in the selected range.</p>
              </div>
              <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 dark:border-slate-700 dark:bg-slate-900/40" role="group" aria-label="Group distribution by">
                {([
                  { id: 'qr' as const, label: 'By QR code' },
                  { id: 'channel' as const, label: 'By channel' },
                ]).map(option => (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={distBy === option.id}
                    onClick={() => setDistBy(option.id)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                      distBy === option.id
                        ? 'bg-emerald-500 text-white'
                        : 'text-gray-600 hover:text-gray-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {overviewLoading && !overview ? (
              <div className="space-y-2 animate-pulse">
                {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-10 rounded bg-gray-100 dark:bg-slate-700/60" />)}
              </div>
            ) : rows.length === 0 ? (
              <p className="py-6 text-center text-sm text-gray-500 dark:text-slate-400">No activity for this source type in the selected range.</p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left text-xs">
                    <thead className="bg-gray-50 text-[11px] uppercase text-gray-500 dark:bg-slate-900/40 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-semibold" scope="col">Source</th>
                        <th className="px-3 py-2 text-right font-semibold" scope="col">Visits</th>
                        <th className="px-3 py-2 text-right font-semibold" scope="col">Leads</th>
                        <th className="px-3 py-2 text-right font-semibold" scope="col">Verified</th>
                        <th className="px-3 py-2 text-right font-semibold" scope="col">Ordered</th>
                        <th className="px-3 py-2 text-right font-semibold" scope="col">Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                      {rows.map(row => (
                        <DistributionRow key={`${distBy}-${row.key}`} row={row} showQrIcon={distBy === 'qr'} />
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-[11px] text-gray-500 dark:text-slate-400">
                  {distBy === 'qr'
                    ? 'Leads are attributed to the QR that first brought the shopper in. “Direct / unregistered” is traffic without a registered code.'
                    : 'Channel uses the session marketing source. Historical leads without a recorded source count as unattributed.'}
                </p>
              </>
            )}
          </section>

          {/* 3. Compact funnel */}
          <section className="rounded-lg border border-gray-100 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800">
            <h2 className="mb-3 text-sm font-bold text-gray-900 dark:text-white">Journey funnel</h2>
            {overviewLoading && funnel.length === 0 ? (
              <div className="space-y-2 animate-pulse">
                {Array.from({ length: 5 }, (_, i) => <div key={i} className="h-7 rounded bg-gray-100 dark:bg-slate-700/60" />)}
              </div>
            ) : (
              <div className="space-y-2">
                {funnel.map((stage, i) => {
                  const prev = i === 0 ? stage.count : funnel[i - 1].count;
                  const width = stage.count > 0 ? Math.max(6, Math.round((stage.count / funnelMax) * 100)) : 0;
                  return (
                    <div key={stage.key}>
                      {i > 0 && (
                        <p className="mb-0.5 ml-1 flex items-center gap-1 text-[10px] font-semibold text-gray-500 dark:text-slate-400">
                          <TrendingDown className="h-3 w-3" />
                          {prev > 0 ? Math.round((stage.count / prev) * 100) : 0}% from {funnel[i - 1].label.toLowerCase()}
                        </p>
                      )}
                      <div className="flex items-center gap-2">
                        <div className="h-7 flex-1 overflow-hidden rounded-md bg-gray-100 dark:bg-slate-700/60">
                          <div
                            className="flex h-full items-center rounded-md bg-emerald-500 px-2 text-xs font-bold text-white transition-all dark:bg-emerald-600"
                            style={{ width: `${width}%` }}
                          >
                            <span className="truncate">{stage.label}</span>
                          </div>
                        </div>
                        <span className="w-12 shrink-0 text-right text-sm font-bold tabular-nums text-gray-900 dark:text-white">{number(stage.count)}</span>
                      </div>
                    </div>
                  );
                })}
                {funnel.length === 0 && (
                  <p className="py-4 text-center text-sm text-gray-500 dark:text-slate-400">No activity in this period yet.</p>
                )}
              </div>
            )}
            <p className="mt-2 text-[11px] text-gray-500 dark:text-slate-400">
              Every stage counts unique sessions in the selected range, so a session that orders also counts as a visit, cart and checkout.
            </p>
          </section>

          {/* 4. Actionable list */}
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-gray-900 dark:text-white">OTP not completed</h2>
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">{total}</span>
            <span className="text-[11px] text-gray-500 dark:text-slate-400">Follow up — these prospects never verified.</span>
          </div>

          {loading ? (
            <div className="space-y-3 animate-pulse" aria-live="polite">
              <span className="sr-only">Loading leads...</span>
              {Array.from({ length: 5 }, (_, i) => (
                <div key={i} className="h-14 rounded-lg bg-gray-100 dark:bg-slate-800" />
              ))}
            </div>
          ) : leads.length === 0 ? (
            <div className="rounded-lg border border-dashed border-gray-200 bg-white py-16 text-center text-gray-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
              <Users className="mx-auto mb-3 h-10 w-10 opacity-30" aria-hidden="true" />
              <p className="text-sm">No pending leads yet.</p>
            </div>
          ) : (
            <>
              <div className="divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-100 bg-white shadow-sm dark:divide-slate-700 dark:border-slate-700 dark:bg-slate-800 md:hidden" role="list" aria-label="Pending leads list">
                {leads.map(lead => (
                  <LeadCard key={lead.id} lead={lead} />
                ))}
              </div>
              <div className="hidden overflow-x-auto rounded-lg border border-gray-100 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800 md:block">
                <table className="w-full min-w-[680px] text-left text-sm">
                  <thead className="border-b border-gray-100 bg-gray-50 text-xs uppercase text-gray-500 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3 font-semibold" scope="col">Lead</th>
                      <th className="px-4 py-3 font-semibold" scope="col">Source</th>
                      <th className="px-4 py-3 font-semibold" scope="col">Last OTP request</th>
                      <th className="px-4 py-3 font-semibold" scope="col">OTP requests</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                    {leads.map(lead => (
                      <LeadRow key={lead.id} lead={lead} />
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function OverviewKpi({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-lg border border-gray-100 bg-white px-3 py-2.5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
      <p className="text-lg font-bold tabular-nums text-gray-900 dark:text-white">{value}</p>
      <p className="text-[11px] font-semibold text-gray-600 dark:text-slate-300">{label}</p>
      <p className="text-[10px] text-gray-500 dark:text-slate-400">{sub}</p>
    </div>
  );
}

function DistributionRow({ row, showQrIcon }: { row: LeadsOverviewRow; showQrIcon: boolean }) {
  return (
    <tr className="hover:bg-gray-50 dark:hover:bg-slate-700/40">
      <td className="px-3 py-2">
        <div className="flex items-center gap-1.5">
          {showQrIcon && row.key !== '' && <QrCode className="h-3.5 w-3.5 flex-shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />}
          <span className="truncate font-medium text-gray-800 dark:text-slate-200" title={row.key || row.label}>{row.label}</span>
        </div>
      </td>
      <td className="px-3 py-2 text-right tabular-nums text-gray-600 dark:text-slate-300">{number(row.visits)}</td>
      <td className="px-3 py-2 text-right tabular-nums font-semibold text-gray-900 dark:text-white">{number(row.leads)}</td>
      <td className="px-3 py-2 text-right tabular-nums text-gray-600 dark:text-slate-300">{number(row.verified)}</td>
      <td className="px-3 py-2 text-right tabular-nums text-gray-600 dark:text-slate-300">{number(row.ordered)}</td>
      <td className="px-3 py-2 text-right tabular-nums font-medium text-gray-900 dark:text-white">{formatMoney(row.revenue)}</td>
    </tr>
  );
}

function sourceBadge(lead: Lead) {
  const qr = lead.firstQrLabel || lead.firstQrCodeId;
  if (qr) {
    const lastDiffers = Boolean(lead.lastQrCodeId && lead.lastQrCodeId !== lead.firstQrCodeId);
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
        title={lastDiffers ? `Last scan: ${lead.lastQrLabel || lead.lastQrCodeId}` : lead.firstQrCodeId || undefined}
      >
        <QrCode className="h-3 w-3" aria-hidden="true" />{qr}
      </span>
    );
  }
  if (lead.firstSource && lead.firstSource !== 'unattributed') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700 dark:bg-sky-900/30 dark:text-sky-300">
        {lead.firstSource}
      </span>
    );
  }
  return <span className="text-xs text-gray-400 dark:text-slate-500">Direct</span>;
}

function LeadCard({ lead }: { lead: Lead }) {
  return (
    <div className="space-y-2 p-4" role="listitem">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-gray-900 dark:text-white" title={lead.name || 'Unidentified lead'}>{lead.name || 'Unidentified lead'}</p>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-gray-500 dark:text-slate-400">
            <Phone className="h-3 w-3" aria-hidden="true" />{lead.phone}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-amber-100 px-2 py-1 text-[11px] font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">OTP pending</span>
      </div>
      <div>{sourceBadge(lead)}</div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div>
          <p className="text-gray-500 dark:text-slate-400">Last OTP request</p>
          <p className="mt-0.5 font-medium text-gray-800 dark:text-slate-200">{formatDate(lead.lastOtpRequestedAt)}</p>
        </div>
        <div>
          <p className="text-gray-500 dark:text-slate-400">OTP requests</p>
          <p className="mt-0.5 font-medium text-gray-800 dark:text-slate-200">{lead.otpRequestCount}</p>
        </div>
      </div>
    </div>
  );
}

function LeadRow({ lead }: { lead: Lead }) {
  return (
    <tr>
      <td className="px-4 py-3">
        <p className="font-semibold text-gray-900 dark:text-white">{lead.name || 'Unidentified lead'}</p>
        <p className="mt-0.5 text-xs text-gray-500 dark:text-slate-400">{lead.phone}</p>
      </td>
      <td className="px-4 py-3">{sourceBadge(lead)}</td>
      <td className="px-4 py-3 text-gray-600 dark:text-slate-300">{formatDate(lead.lastOtpRequestedAt)}</td>
      <td className="px-4 py-3 font-semibold text-gray-800 dark:text-slate-200">{lead.otpRequestCount}</td>
    </tr>
  );
}
