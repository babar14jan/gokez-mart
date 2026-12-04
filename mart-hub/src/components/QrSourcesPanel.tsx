import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Archive, Check, ChevronDown, Copy, Download, ExternalLink, Loader2, Pause, Pencil, Play, Plus, QrCode, RefreshCw, Search, X,
} from 'lucide-react';
import {
  campaignsApi, qrCodesApi, storesApi, zonesApi,
  type FunnelRange, type QrCodeSource, type QrCodeSummary, type QrStatus, type QrType,
} from '../services/api';

const inp = 'w-full px-3 py-2 text-sm border border-gray-200 dark:border-slate-600 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 bg-white dark:bg-slate-700 text-gray-900 dark:text-white placeholder:text-gray-400';

const TYPE_LABELS: Record<QrType, string> = {
  campaign: 'Campaign',
  store: 'Store',
  event: 'Event',
  general: 'General',
  custom: 'Custom',
};

const STATUS_STYLES: Record<QrStatus, string> = {
  active: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
  paused: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
  archived: 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
};

const EMPTY_SUMMARY: QrCodeSummary = {
  totalSources: 0, activeSources: 0, pausedSources: 0, archivedSources: 0,
  scans: 0, sessions: 0, leads: 0, orders: 0, revenue: 0, unregisteredSessions: 0,
};

const EMPTY_FORM = {
  code: '',
  label: '',
  qrType: 'general' as QrType,
  campaignId: '',
  storeId: '',
  zoneId: '',
  landingPath: '/',
  status: 'active' as QrStatus,
  expiresAt: '',
};

const number = (value: number) => new Intl.NumberFormat('en-IN').format(value || 0);
const money = (value: number) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 0,
}).format(value || 0);
const date = (value: string | null) => value
  ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(value))
  : 'No expiry';

const CODE_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';

const randomCode = () => {
  const bytes = new Uint8Array(9);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else bytes.forEach((_, index) => { bytes[index] = Math.floor(Math.random() * 256); });
  return Array.from(bytes).map(byte => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('');
};

const apiOrigin = () => {
  const configured = (import.meta as any).env?.VITE_API_URL || 'http://localhost:3004/api/v1';
  try {
    return new URL(configured, window.location.origin).origin;
  } catch {
    return window.location.origin;
  }
};

const shortLink = (code: string) => `${apiOrigin()}/q/${code || 'your-code'}`;

async function copyToClipboard(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // fall through to the legacy path (insecure context / permission denied)
  }
  try {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

interface Option { id: string; name: string }

export default function QrSourcesPanel({ range, from, to }: { range: FunnelRange; from?: string; to?: string }) {
  const [rows, setRows] = useState<QrCodeSource[]>([]);
  const [summary, setSummary] = useState<QrCodeSummary>(EMPTY_SUMMARY);
  const [pagination, setPagination] = useState({ total: 0, limit: 100, offset: 0, hasMore: false });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [status, setStatus] = useState<QrStatus | 'all'>('all');
  const [type, setType] = useState<QrType | 'all'>('all');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [actionId, setActionId] = useState('');
  const [copiedCode, setCopiedCode] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<QrCodeSource | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [saved, setSaved] = useState<QrCodeSource | null>(null);
  const [saving, setSaving] = useState(false);
  const [campaigns, setCampaigns] = useState<Option[]>([]);
  const [stores, setStores] = useState<Option[]>([]);
  const [zones, setZones] = useState<Option[]>([]);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const closeModalRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    Promise.allSettled([campaignsApi.getAll(), storesApi.getAll(), zonesApi.getAll()])
      .then(([campaignResult, storeResult, zoneResult]) => {
        if (campaignResult.status === 'fulfilled') {
          setCampaigns((campaignResult.value.data.data || []).map((item: any) => ({ id: item.id, name: item.title })));
        }
        if (storeResult.status === 'fulfilled') {
          setStores((storeResult.value.data.data || []).map((item: any) => ({ id: item.id, name: item.name })));
        }
        if (zoneResult.status === 'fulfilled') {
          setZones((zoneResult.value.data.data || [])
            .filter((item: any) => item.isActive !== false)
            .map((item: any) => ({ id: item.id, name: item.name })));
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    qrCodesApi.list({
      range,
      from: range === 'custom' ? from : undefined,
      to: range === 'custom' ? to : undefined,
      status,
      type,
      search: debouncedSearch || undefined,
      limit: 100,
      offset: 0,
    })
      .then(response => {
        if (cancelled) return;
        setRows(response.data.data?.rows || []);
        setSummary(response.data.data?.summary || EMPTY_SUMMARY);
        setPagination(response.data.data?.pagination || { total: 0, limit: 100, offset: 0, hasMore: false });
      })
      .catch(() => {
        if (!cancelled) setError('Could not load QR sources. Please try again.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [range, from, to, status, type, debouncedSearch, refreshKey]);

  const loadMore = async () => {
    if (loadingMore || !pagination.hasMore) return;
    setLoadingMore(true);
    try {
      const nextOffset = rows.length;
      const response = await qrCodesApi.list({
        range,
        from: range === 'custom' ? from : undefined,
        to: range === 'custom' ? to : undefined,
        status,
        type,
        search: debouncedSearch || undefined,
        limit: pagination.limit,
        offset: nextOffset,
      });
      const data = response.data.data;
      setRows(current => {
        const seen = new Set(current.map(row => row.id));
        return [...current, ...(data?.rows || []).filter(row => !seen.has(row.id))];
      });
      if (data?.pagination) setPagination(data.pagination);
      if (data?.summary) setSummary(data.summary);
    } catch {
      setError('Could not load more QR sources. Please try again.');
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (!modalOpen) return;
    previousFocus.current = (document.activeElement as HTMLElement) || null;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeModalRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      ).filter(el => el.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    const timer = setTimeout(() => {
      const dialog = dialogRef.current;
      const target = dialog?.querySelector<HTMLElement>('input:not([readonly]), button');
      target?.focus();
    }, 0);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      clearTimeout(timer);
      previousFocus.current?.focus?.();
    };
  }, [modalOpen]);

  const refresh = () => setRefreshKey(key => key + 1);
  const previewUrl = editing ? editing.shortUrl : shortLink(form.code);
  const savedSource = saved || editing;
  const savedUrl = savedSource?.shortUrl || previewUrl;
  const codeIsValid = /^[a-z0-9_-]{3,120}$/.test(form.code);

  const openCreate = () => {
    setEditing(null);
    setSaved(null);
    setForm({ ...EMPTY_FORM, code: randomCode() });
    setError('');
    setNotice('');
    setModalOpen(true);
  };

  const openEdit = (row: QrCodeSource) => {
    setEditing(row);
    setSaved(null);
    setForm({
      code: row.code,
      label: row.label,
      qrType: row.qrType,
      campaignId: row.campaignId || '',
      storeId: row.storeId || '',
      zoneId: row.zoneId || '',
      landingPath: row.landingPath,
      status: row.status,
      expiresAt: row.expiresAt ? row.expiresAt.slice(0, 10) : '',
    });
    setError('');
    setNotice('');
    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;
    setModalOpen(false);
    setEditing(null);
    setSaved(null);
  };
  closeModalRef.current = closeModal;

  const copyText = async (value: string, key: string) => {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedCode(key);
      setTimeout(() => setCopiedCode(''), 1800);
    } else {
      setError('Could not copy the link. Select and copy the text instead.');
    }
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing && !codeIsValid) {
      setError('Code must be 3–120 characters using letters, numbers, - or _.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        ...(editing ? {} : { code: form.code }),
        label: form.label,
        qrType: form.qrType,
        campaignId: form.campaignId || null,
        storeId: form.storeId || null,
        zoneId: form.zoneId || null,
        landingPath: form.landingPath || '/',
        status: form.status,
        expiresAt: form.expiresAt || null,
      };
      const response = editing
        ? await qrCodesApi.update(editing.id, payload)
        : await qrCodesApi.create(payload);
      setSaved(response.data?.data || null);
      setNotice(editing ? 'QR source updated.' : 'QR source created.');
      refresh();
    } catch (saveError: any) {
      setError(saveError?.response?.data?.error || 'Could not save this QR source.');
    } finally {
      setSaving(false);
    }
  };

  const setSourceStatus = async (row: QrCodeSource, next: QrStatus) => {
    setActionId(row.id);
    setError('');
    try {
      await qrCodesApi.update(row.id, { status: next });
      setNotice(next === 'active' ? 'QR source resumed.' : 'QR source paused.');
      refresh();
    } catch (updateError: any) {
      setError(updateError?.response?.data?.error || 'Could not update this QR source.');
    } finally {
      setActionId('');
    }
  };

  const archive = async (row: QrCodeSource) => {
    if (!window.confirm(`Archive "${row.label}"? Scans will stop immediately, but historical attribution is kept.`)) return;
    setActionId(row.id);
    setError('');
    try {
      await qrCodesApi.archive(row.id);
      setNotice('QR source archived.');
      refresh();
    } catch (archiveError: any) {
      setError(archiveError?.response?.data?.error || 'Could not archive this QR source.');
    } finally {
      setActionId('');
    }
  };

  const openLink = (row: QrCodeSource) => {
    window.open(row.shortUrl, '_blank', 'noopener,noreferrer');
  };

  const copyLink = async (row: QrCodeSource) => {
    const ok = await copyToClipboard(row.shortUrl);
    if (ok) {
      setCopiedCode(row.code);
      setTimeout(() => setCopiedCode(''), 1800);
    } else {
      setError('Could not copy the link. Open it from the source row instead.');
    }
  };

  const download = async (row: QrCodeSource, format: 'png' | 'svg' = 'png') => {
    setActionId(row.id);
    setError('');
    try {
      const response = await qrCodesApi.image(row.id, format);
      const url = URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `qr-${row.code}.${format}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setError('Could not download the QR image. Please try again.');
    } finally {
      setActionId('');
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[190px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" aria-hidden="true" />
          <input
            value={search}
            onChange={event => setSearch(event.target.value)}
            className={`${inp} pl-8`}
            placeholder="Search label or code"
            aria-label="Search QR sources"
          />
        </div>
        <select value={status} onChange={event => setStatus(event.target.value as QrStatus | 'all')} className={`${inp} w-auto`} aria-label="Filter QR status">
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="paused">Paused</option>
          <option value="archived">Archived</option>
        </select>
        <select value={type} onChange={event => setType(event.target.value as QrType | 'all')} className={`${inp} w-auto`} aria-label="Filter QR type">
          <option value="all">All types</option>
          {Object.entries(TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <div className="flex-1" />
        <button type="button" onClick={openCreate} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-600">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> New QR source
        </button>
      </div>

      {(error || notice) && (
        <div
          className={`rounded-lg border px-3 py-2 text-sm ${error ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300' : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'}`}
          role={error ? 'alert' : 'status'}
        >
          {error || notice}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        <Metric label="Sources" value={number(summary.totalSources)} detail={`${summary.activeSources} active`} />
        <Metric label="Scans" value={number(summary.scans)} />
        <Metric label="Sessions" value={number(summary.sessions)} />
        <Metric label="Leads" value={number(summary.leads)} />
        <Metric label="Orders" value={number(summary.orders)} />
        <Metric label="Revenue" value={money(summary.revenue)} />
        <Metric label="Unregistered" value={number(summary.unregisteredSessions)} detail="sessions" />
      </div>

      <p className="text-xs text-gray-500 dark:text-slate-400">
        Scans, sessions, leads and orders are counted inside the selected date range. Leads are OTP signups attributed to the QR that first brought the shopper in. Only active, unexpired codes redirect.
      </p>

      {loading ? (
        <div className="space-y-3 animate-pulse" aria-live="polite">
          <span className="sr-only">Loading QR sources...</span>
          {Array.from({ length: 4 }, (_, index) => <div key={index} className="h-16 rounded-lg bg-gray-100 dark:bg-slate-800" />)}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-200 bg-white py-16 text-center text-gray-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
          <QrCode className="mx-auto mb-3 h-10 w-10 opacity-30" aria-hidden="true" />
          <p className="text-sm">No QR sources match these filters.</p>
        </div>
      ) : (
        <>
          <div className="space-y-2 md:hidden" role="list" aria-label="QR sources">
            {rows.map(row => (
              <QrCard
                key={row.id}
                row={row}
                busy={actionId === row.id}
                copied={copiedCode === row.code}
                onEdit={() => openEdit(row)}
                onDownload={() => download(row)}
                onCopy={() => copyLink(row)}
                onOpen={() => openLink(row)}
                onToggle={() => setSourceStatus(row, row.status === 'active' ? 'paused' : 'active')}
                onArchive={() => archive(row)}
              />
            ))}
          </div>
          <div className="hidden overflow-x-auto rounded-lg border border-gray-100 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800 md:block">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="border-b border-gray-100 bg-gray-50 text-xs uppercase text-gray-500 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-semibold" scope="col">Source</th>
                  <th className="px-4 py-3 font-semibold" scope="col">Destination</th>
                  <th className="px-4 py-3 text-right font-semibold" scope="col">Scans</th>
                  <th className="px-4 py-3 text-right font-semibold" scope="col">Sessions</th>
                  <th className="px-4 py-3 text-right font-semibold" scope="col">Leads</th>
                  <th className="px-4 py-3 text-right font-semibold" scope="col">Orders</th>
                  <th className="px-4 py-3 text-right font-semibold" scope="col">Revenue</th>
                  <th className="px-4 py-3 text-right font-semibold" scope="col">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                {rows.map(row => (
                  <QrRow
                    key={row.id}
                    row={row}
                    busy={actionId === row.id}
                    copied={copiedCode === row.code}
                    onEdit={() => openEdit(row)}
                    onDownload={() => download(row)}
                    onCopy={() => copyLink(row)}
                    onOpen={() => openLink(row)}
                    onToggle={() => setSourceStatus(row, row.status === 'active' ? 'paused' : 'active')}
                    onArchive={() => archive(row)}
                  />
                ))}
              </tbody>
            </table>
          </div>
          {pagination.hasMore && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={loadMore}
                disabled={loadingMore}
                className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {loadingMore
                  ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  : <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />}
                {loadingMore ? 'Loading...' : `Load more (${number(pagination.total - rows.length)} remaining)`}
              </button>
            </div>
          )}
        </>
      )}

      {modalOpen && (
        <div ref={dialogRef} className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="qr-source-title">
          {savedSource ? (
            <div className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl dark:bg-slate-800 sm:max-w-lg sm:rounded-2xl">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <h2 id="qr-source-title" className="text-base font-bold text-gray-900 dark:text-white">QR source ready</h2>
                  <p className="mt-0.5 text-xs text-gray-500 dark:text-slate-400">Scan the QR or share the short link. It is live now.</p>
                </div>
                <button type="button" onClick={closeModal} className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:text-slate-400 dark:hover:bg-slate-700" aria-label="Close">
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-col gap-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-900/40 dark:bg-emerald-950/20 sm:flex-row sm:items-center">
                <div className="w-fit rounded-xl bg-white p-2 shadow-sm">
                  <QRCodeSVG value={savedUrl} size={104} level="M" marginSize={2} title={`QR code for ${savedSource.label}`} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">Short link</p>
                  <code className="mt-1 block break-all text-xs font-semibold text-gray-900 dark:text-white">{savedUrl}</code>
                  <p className="mt-1 text-[11px] text-gray-500 dark:text-slate-400">Opens the storefront and records attribution under “{savedSource.label}”.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <a href={savedUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600">
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Open link
                    </a>
                    <button type="button" onClick={() => copyText(savedUrl, 'saved')} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-white dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700">
                      {copiedCode === 'saved' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} Copy
                    </button>
                    <button type="button" onClick={() => download(savedSource, 'png')} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-white dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700">
                      <Download className="h-3.5 w-3.5" aria-hidden="true" /> Download PNG
                    </button>
                    <button type="button" onClick={() => download(savedSource, 'svg')} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-white dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700" title="Vector SVG — best quality for printing">
                      <Download className="h-3.5 w-3.5" aria-hidden="true" /> Download SVG
                    </button>
                  </div>
                </div>
              </div>

              <div className="mt-5 flex justify-end">
                <button type="button" onClick={closeModal} className="rounded-xl bg-gray-900 px-4 py-2 text-xs font-semibold text-white hover:bg-gray-700 dark:bg-slate-700 dark:hover:bg-slate-600">Done</button>
              </div>
            </div>
          ) : (
            <form onSubmit={save} className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl dark:bg-slate-800 sm:max-w-lg sm:rounded-2xl">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <h2 id="qr-source-title" className="text-base font-bold text-gray-900 dark:text-white">
                    {editing ? 'Edit QR source' : 'New QR source'}
                  </h2>
                  <p className="mt-0.5 text-xs text-gray-500 dark:text-slate-400">Edit the short code and see the link before saving.</p>
                </div>
                <button type="button" onClick={closeModal} className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:text-slate-400 dark:hover:bg-slate-700" aria-label="Close">
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-3">
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-gray-700 dark:text-slate-300">Label</span>
                  <input required maxLength={120} value={form.label} onChange={event => setForm(current => ({ ...current, label: event.target.value }))} className={inp} placeholder="Diwali flyer · Salt Lake" />
                </label>

                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-gray-700 dark:text-slate-300">Short code {editing && <span className="font-normal text-gray-400">(fixed after save)</span>}</span>
                  <div className="flex items-center gap-2">
                    <input
                      required={!editing}
                      readOnly={Boolean(editing)}
                      maxLength={120}
                      value={form.code}
                      onChange={event => setForm(current => ({ ...current, code: event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '-') }))}
                      className={`${inp} font-mono ${editing ? 'opacity-70' : ''}`}
                      placeholder="salt-lake-diwali"
                    />
                    {!editing && (
                      <button type="button" onClick={() => setForm(current => ({ ...current, code: randomCode() }))} className="rounded-xl border border-gray-200 p-2 text-gray-500 hover:bg-gray-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700" title="Generate another code" aria-label="Generate another code">
                        <RefreshCw className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <span className="mt-1 block text-[11px] text-gray-500 dark:text-slate-400">3–120 characters. Letters, numbers, hyphens and underscores only.</span>
                </label>

                <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-slate-600 dark:bg-slate-900/40">
                  <div className="flex items-start gap-3">
                    <div className="w-fit shrink-0 rounded-lg bg-white p-2 shadow-sm">
                      <QRCodeSVG value={codeIsValid ? previewUrl : shortLink('your-code')} size={88} level="M" marginSize={2} title="QR link preview" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Link preview</p>
                      <code className="mt-1 block break-all text-xs font-semibold text-gray-900 dark:text-white">{previewUrl}</code>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <button type="button" onClick={() => copyText(previewUrl, 'preview')} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2 py-1 text-[11px] font-semibold text-gray-700 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-200">
                          {copiedCode === 'preview' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />} Copy text
                        </button>
                        {!codeIsValid && <span className="text-[11px] text-red-600 dark:text-red-400">Enter a valid code to preview this link.</span>}
                        {!editing && <span className="text-[11px] text-gray-500 dark:text-slate-400">The link works after you save.</span>}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-gray-700 dark:text-slate-300">Type</span>
                    <select value={form.qrType} onChange={event => setForm(current => ({ ...current, qrType: event.target.value as QrType }))} className={inp}>
                      {Object.entries(TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-gray-700 dark:text-slate-300">Status</span>
                    <select value={form.status} onChange={event => setForm(current => ({ ...current, status: event.target.value as QrStatus }))} className={inp}>
                      <option value="active">Active</option>
                      <option value="paused">Paused</option>
                      <option value="archived">Archived</option>
                    </select>
                  </label>
                </div>

                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-gray-700 dark:text-slate-300">Landing path</span>
                  <input required value={form.landingPath} onChange={event => setForm(current => ({ ...current, landingPath: event.target.value }))} className={inp} placeholder="/products?category=vegetables" />
                  <span className="mt-1 block text-[11px] text-gray-500 dark:text-slate-400">Must be a same-site path starting with `/`.</span>
                </label>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-gray-700 dark:text-slate-300">Campaign</span>
                    <select value={form.campaignId} onChange={event => setForm(current => ({ ...current, campaignId: event.target.value }))} className={inp}>
                      <option value="">None</option>
                      {campaigns.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-gray-700 dark:text-slate-300">Expiry</span>
                    <input type="date" value={form.expiresAt} onChange={event => setForm(current => ({ ...current, expiresAt: event.target.value }))} className={inp} />
                  </label>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-gray-700 dark:text-slate-300">Store</span>
                    <select value={form.storeId} onChange={event => setForm(current => ({ ...current, storeId: event.target.value }))} className={inp}>
                      <option value="">All stores</option>
                      {stores.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-gray-700 dark:text-slate-300">Zone</span>
                    <select value={form.zoneId} onChange={event => setForm(current => ({ ...current, zoneId: event.target.value }))} className={inp}>
                      <option value="">All zones</option>
                      {zones.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
                    </select>
                  </label>
                </div>
              </div>

              <div className="mt-5 flex justify-end gap-2">
                <button type="button" onClick={closeModal} disabled={saving} className="rounded-xl border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700">Cancel</button>
                <button type="submit" disabled={saving || (!editing && !codeIsValid)} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50">
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                  {saving ? 'Saving...' : editing ? 'Save changes' : 'Create QR source'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

function Metric({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-lg border border-gray-100 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-slate-800">
      <p className="text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-slate-400">{label}</p>
      <p className="mt-1 truncate text-lg font-bold text-gray-900 dark:text-white">{value}</p>
      {detail && <p className="text-[11px] text-gray-500 dark:text-slate-400">{detail}</p>}
    </div>
  );
}

interface RowActions {
  row: QrCodeSource;
  busy: boolean;
  copied: boolean;
  onEdit: () => void;
  onDownload: () => void;
  onCopy: () => void;
  onOpen: () => void;
  onToggle: () => void;
  onArchive: () => void;
}

function ActionButtons({ row, busy, copied, onEdit, onDownload, onCopy, onOpen, onToggle, onArchive }: RowActions) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      <IconButton label="Open short link" onClick={onOpen} disabled={busy}>
        <ExternalLink className="h-3.5 w-3.5" />
      </IconButton>
      <IconButton label={copied ? 'Copied' : 'Copy short link'} onClick={onCopy} disabled={busy}>
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      </IconButton>
      <IconButton label="Download PNG" onClick={onDownload} disabled={busy}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
      </IconButton>
      <IconButton label="Edit" onClick={onEdit} disabled={busy}><Pencil className="h-3.5 w-3.5" /></IconButton>
      {row.status !== 'archived' && (
        <IconButton label={row.status === 'active' ? 'Pause' : 'Resume'} onClick={onToggle} disabled={busy}>
          {row.status === 'active' ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </IconButton>
      )}
      {row.status !== 'archived' && (
        <IconButton label="Archive" onClick={onArchive} disabled={busy} danger><Archive className="h-3.5 w-3.5" /></IconButton>
      )}
    </div>
  );
}

function IconButton({ label, onClick, disabled, danger, children }: {
  label: string; onClick: () => void; disabled: boolean; danger?: boolean; children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={`rounded-lg p-1.5 transition-colors disabled:opacity-40 ${danger ? 'text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30' : 'text-gray-500 hover:bg-gray-100 dark:text-slate-400 dark:hover:bg-slate-700'}`}
    >
      {children}
    </button>
  );
}

function SourceMeta({ row }: { row: QrCodeSource }) {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold text-gray-900 dark:text-white">{row.label}</span>
        <span className="rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-600 dark:bg-slate-700 dark:text-slate-300">{TYPE_LABELS[row.qrType]}</span>
        <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${STATUS_STYLES[row.status]}`}>{row.status}</span>
      </div>
      <p className="mt-0.5 font-mono text-[11px] text-gray-500 dark:text-slate-400">{row.code}</p>
    </div>
  );
}

function DestinationMeta({ row }: { row: QrCodeSource }) {
  return (
    <div>
      <p className="max-w-[220px] truncate text-xs font-medium text-gray-700 dark:text-slate-200" title={row.landingPath}>{row.landingPath}</p>
      <p className="mt-0.5 text-[11px] text-gray-500 dark:text-slate-400">
        {[row.campaignTitle, row.storeName, row.zoneName].filter(Boolean).join(' · ') || 'No campaign or store'} · {date(row.expiresAt)}
      </p>
    </div>
  );
}

function QrRow({ row, busy, copied, onEdit, onDownload, onCopy, onOpen, onToggle, onArchive }: RowActions) {
  return (
    <tr>
      <td className="px-4 py-3"><SourceMeta row={row} /></td>
      <td className="px-4 py-3"><DestinationMeta row={row} /></td>
      <td className="px-4 py-3 text-right tabular-nums text-gray-700 dark:text-slate-200">{number(row.scans)}</td>
      <td className="px-4 py-3 text-right tabular-nums text-gray-700 dark:text-slate-200">{number(row.sessions)}</td>
      <td className="px-4 py-3 text-right tabular-nums text-gray-700 dark:text-slate-200">{number(row.leads)}</td>
      <td className="px-4 py-3 text-right tabular-nums text-gray-700 dark:text-slate-200">{number(row.orders)}</td>
      <td className="px-4 py-3 text-right tabular-nums font-medium text-gray-900 dark:text-white">{money(row.revenue)}</td>
      <td className="px-4 py-3">
        <ActionButtons row={row} busy={busy} copied={copied} onEdit={onEdit} onDownload={onDownload} onCopy={onCopy} onOpen={onOpen} onToggle={onToggle} onArchive={onArchive} />
      </td>
    </tr>
  );
}

function QrCard({ row, busy, copied, onEdit, onDownload, onCopy, onOpen, onToggle, onArchive }: RowActions) {
  return (
    <div className="rounded-lg border border-gray-100 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-slate-800" role="listitem">
      <SourceMeta row={row} />
      <div className="mt-2"><DestinationMeta row={row} /></div>
      <div className="mt-3 grid grid-cols-5 gap-2 rounded-lg bg-gray-50 p-2 text-center dark:bg-slate-900/40">
        {[
          ['Scans', row.scans],
          ['Sessions', row.sessions],
          ['Leads', row.leads],
          ['Orders', row.orders],
          ['Revenue', row.revenue],
        ].map(([label, value]) => (
          <div key={String(label)}>
            <p className="text-[10px] text-gray-500 dark:text-slate-400">{label}</p>
            <p className="truncate text-xs font-bold text-gray-900 dark:text-white">{label === 'Revenue' ? money(Number(value)) : number(Number(value))}</p>
          </div>
        ))}
      </div>
      <div className="mt-2">
        <ActionButtons row={row} busy={busy} copied={copied} onEdit={onEdit} onDownload={onDownload} onCopy={onCopy} onOpen={onOpen} onToggle={onToggle} onArchive={onArchive} />
      </div>
    </div>
  );
}
