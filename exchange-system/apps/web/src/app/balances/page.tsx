'use client';

import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/PageHeader';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import api from '@/lib/api';
import { CurrencyLabel } from '@/components/CurrencyLabel';
import { useAuth } from '@/contexts/AuthContext';
import * as XLSX from 'xlsx';

interface SafeRow {
  currencyId: string;
  currencyCode: string;
  currencyNameEn: string;
  currencyNameAr: string;
  symbol: string;
  countryCode: string | null;
  amount: string;
}

interface SafeLogEntry {
  id: string;
  createdAt: string;
  type: string;
  currencyId: string;
  currencyCode: string;
  delta: string;
  balanceAfter: string;
  commission: string | null;
  note: string | null;
  receiptNumber: string | null;
  user?: { username: string; fullName: string } | null;
}

const TYPE_STYLES: Record<string, string> = {
  BUY: 'bg-green-100 text-green-800',
  SELL: 'bg-red-100 text-red-800',
  CROSS: 'bg-purple-100 text-purple-800',
  MANUAL: 'bg-amber-100 text-amber-800',
  VOID: 'bg-gray-200 text-gray-700',
};

export default function SafePage() {
  const t = useTranslations('balance');
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const qc = useQueryClient();
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);
  const [filterCurrency, setFilterCurrency] = useState('');
  const [filterType, setFilterType] = useState('');
  const [logPage, setLogPage] = useState(1);
  const [logPageSize, setLogPageSize] = useState(15);

  const { data: safe } = useQuery<{ initialized: boolean; rows: SafeRow[] }>({
    queryKey: ['safe'],
    queryFn: () => api.get('/balances/safe').then((r) => r.data),
    refetchInterval: 10_000,
  });

  const { data: logData } = useQuery<{ entries: SafeLogEntry[]; total: number; totalPages: number }>({
    queryKey: ['safe-log', filterCurrency, filterType, logPage, logPageSize],
    queryFn: () =>
      api
        .get('/balances/safe/log', {
          params: {
            ...(filterCurrency ? { currencyId: filterCurrency } : {}),
            ...(filterType ? { type: filterType } : {}),
            page: logPage,
            pageSize: logPageSize,
          },
        })
        .then((r) => r.data),
  });
  const log = logData?.entries ?? [];
  const totalPages = logData?.totalPages ?? 1;

  const mutation = useMutation({
    mutationFn: (entries: Array<{ currencyId: string; amount: string }>) =>
      api.put('/balances/safe', { entries, note: note || undefined }).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['safe'] });
      qc.invalidateQueries({ queryKey: ['safe-log'] });
      qc.invalidateQueries({ queryKey: ['current-balances'] });
      setAmounts({});
      setNote('');
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    },
  });

  const rows = useMemo(() => safe?.rows ?? [], [safe]);

  function handleSave() {
    const entries = rows
      .filter((r) => amounts[r.currencyId] !== undefined && amounts[r.currencyId] !== '' && amounts[r.currencyId] !== r.amount)
      .map((r) => ({ currencyId: r.currencyId, amount: amounts[r.currencyId] }));
    if (entries.length > 0) mutation.mutate(entries);
  }

  function handleExportSafe() {
    const ws = XLSX.utils.json_to_sheet(
      rows.map((r) => ({ Currency: r.currencyCode, Name: r.currencyNameEn, Amount: amounts[r.currencyId] ?? r.amount })),
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'The Safe');
    XLSX.writeFile(wb, `the-safe-${new Date().toISOString().split('T')[0]}.xlsx`);
  }

  async function handleExportLog() {
    const all = await api
      .get('/balances/safe/log', {
        params: {
          ...(filterCurrency ? { currencyId: filterCurrency } : {}),
          ...(filterType ? { type: filterType } : {}),
          page: 1,
          pageSize: 1000,
        },
      })
      .then((r) => r.data.entries as SafeLogEntry[]);
    const ws = XLSX.utils.json_to_sheet(
      all.map((e) => ({
        Date: new Date(e.createdAt).toLocaleString(),
        Type: e.type,
        Currency: e.currencyCode,
        Change: e.delta,
        'Balance After': e.balanceAfter,
        Commission: e.commission ?? '',
        Receipt: e.receiptNumber ?? '',
        Note: e.note ?? '',
        User: e.user?.fullName ?? e.user?.username ?? '',
      })),
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Safe Log');
    XLSX.writeFile(wb, 'safe-log.xlsx');
  }

  return (
    <AppShell>
      <PageHeader title={t('title')} />

      {saved && (
        <div className="bg-green-50 border border-green-200 text-green-700 rounded-lg px-4 py-3 mb-4 text-sm">
          {t('saved')}
        </div>
      )}
      {safe && !safe.initialized && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-4 py-3 mb-4 text-sm">
          {t('freshStart')}
        </div>
      )}

      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
        {/* Currencies listed vertically, one per row */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 mb-6">
          {rows.map((r) => {
            const value = amounts[r.currencyId] ?? r.amount;
            const negative = parseFloat(value) < 0;
            return (
              <div key={r.currencyId} className="flex items-center gap-3 py-2.5 border-b border-gray-100">
                <div className="w-52 shrink-0 text-sm text-gray-700">
                  <CurrencyLabel code={r.currencyCode} nameEn={r.currencyNameEn} countryCode={r.countryCode} />
                </div>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  disabled={!isAdmin}
                  value={value}
                  onChange={(e) => setAmounts((p) => ({ ...p, [r.currencyId]: e.target.value }))}
                  className={`w-48 border rounded-lg px-3 py-2 text-sm text-right focus:outline-none focus:ring-2 focus:ring-[#0a146e] disabled:bg-gray-50 ${
                    negative ? 'border-red-300 text-red-600 font-semibold' : 'border-gray-300'
                  }`}
                />
                {negative && <span className="text-xs text-red-600">{t('negativeWarning')}</span>}
              </div>
            );
          })}
        </div>

        {isAdmin && (
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('notePlaceholder')}
            className="w-full max-w-md border border-gray-300 rounded-lg px-3 py-2 text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-[#0a146e]"
          />
        )}

        <div className="flex gap-3">
          {isAdmin && (
            <button
              onClick={handleSave}
              disabled={mutation.isPending}
              className="bg-[#0a146e] text-white font-semibold px-6 py-2.5 rounded-lg hover:bg-[#070e57] transition-colors disabled:opacity-60"
            >
              {mutation.isPending ? 'Saving…' : t('save')}
            </button>
          )}
          <button
            onClick={handleExportSafe}
            className="bg-green-600 hover:bg-green-700 text-white font-semibold px-6 py-2.5 rounded-lg transition-colors"
          >
            Export Excel
          </button>
        </div>
      </div>

      {/* Safe Log */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm mt-6 overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-100 flex flex-wrap items-center gap-3 justify-between">
          <h3 className="text-sm font-semibold text-gray-700">{t('logTitle')}</h3>
          <div className="flex items-center gap-2">
            <select
              value={filterCurrency}
              onChange={(e) => { setFilterCurrency(e.target.value); setLogPage(1); }}
              className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm"
            >
              <option value="">{t('allCurrencies')}</option>
              {rows.map((r) => (
                <option key={r.currencyId} value={r.currencyId}>{r.currencyCode}</option>
              ))}
            </select>
            <select
              value={filterType}
              onChange={(e) => { setFilterType(e.target.value); setLogPage(1); }}
              className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm"
            >
              <option value="">{t('allTypes')}</option>
              {['BUY', 'SELL', 'CROSS', 'MANUAL', 'VOID'].map((x) => (
                <option key={x} value={x}>{x}</option>
              ))}
            </select>
            <button
              onClick={handleExportLog}
              className="bg-green-600 hover:bg-green-700 text-white text-sm font-medium px-4 py-1.5 rounded-lg transition-colors"
            >
              Export Excel
            </button>
          </div>
        </div>
        {log && log.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 text-gray-500 text-xs uppercase">
                  <th className="text-left px-5 py-3">Date</th>
                  <th className="text-left px-5 py-3">Type</th>
                  <th className="text-left px-5 py-3">Currency</th>
                  <th className="text-right px-5 py-3">Change</th>
                  <th className="text-right px-5 py-3">Balance After</th>
                  <th className="text-left px-5 py-3">Receipt / Note</th>
                  <th className="text-left px-5 py-3">User</th>
                </tr>
              </thead>
              <tbody>
                {log.map((e) => {
                  const delta = parseFloat(e.delta);
                  return (
                    <tr key={e.id} className="border-t border-gray-100 hover:bg-gray-50">
                      <td className="px-5 py-3 text-gray-600">{new Date(e.createdAt).toLocaleString()}</td>
                      <td className="px-5 py-3">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${TYPE_STYLES[e.type] ?? 'bg-gray-100 text-gray-700'}`}>
                          {e.type}
                        </span>
                      </td>
                      <td className="px-5 py-3 font-medium text-gray-900">{e.currencyCode}</td>
                      <td className={`px-5 py-3 text-right font-semibold ${delta >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                        {delta >= 0 ? '+' : ''}{e.delta}
                        {e.commission && <span className="block text-xs font-normal text-gray-400">comm. {e.commission}</span>}
                      </td>
                      <td className={`px-5 py-3 text-right font-semibold ${parseFloat(e.balanceAfter) < 0 ? 'text-red-600' : 'text-gray-900'}`}>
                        {e.balanceAfter}
                      </td>
                      <td className="px-5 py-3 text-gray-600">{e.receiptNumber ?? e.note ?? '—'}</td>
                      <td className="px-5 py-3 text-gray-600">{e.user?.fullName ?? e.user?.username ?? '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-gray-400 text-center py-8">{t('logEmpty')}</p>
        )}
        {logData && logData.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 border-t border-gray-100 text-sm text-gray-600">
            <span>
              {(logPage - 1) * logPageSize + 1}–{Math.min(logPage * logPageSize, logData.total)} / {logData.total}
            </span>
            <div className="flex items-center gap-1">
              <button disabled={logPage <= 1} onClick={() => setLogPage(logPage - 1)}
                className="px-2.5 py-1 rounded-lg border border-gray-300 disabled:opacity-40 hover:bg-gray-50">‹</button>
              {Array.from({ length: totalPages }, (_, i) => i + 1)
                .filter((n) => n === 1 || n === totalPages || Math.abs(n - logPage) <= 2)
                .reduce<Array<number | '…'>>
                  ((acc, n, i, arr) => (i > 0 && n - (arr[i - 1] as number) > 1 ? [...acc, '…', n] : [...acc, n]), [])
                .map((n, i) =>
                  n === '…' ? (
                    <span key={`gap-${i}`} className="px-1 text-gray-400">…</span>
                  ) : (
                    <button key={n} onClick={() => setLogPage(n)}
                      className={`px-2.5 py-1 rounded-lg border ${n === logPage ? 'bg-[#0a146e] text-white border-[#0a146e] font-semibold' : 'border-gray-300 hover:bg-gray-50'}`}>
                      {n}
                    </button>
                  ),
                )}
              <button disabled={logPage >= totalPages} onClick={() => setLogPage(logPage + 1)}
                className="px-2.5 py-1 rounded-lg border border-gray-300 disabled:opacity-40 hover:bg-gray-50">›</button>
            </div>
            <select value={logPageSize}
              onChange={(e) => { setLogPageSize(Number(e.target.value)); setLogPage(1); }}
              className="border border-gray-300 rounded-lg px-2 py-1 text-sm">
              {[10, 15, 25, 50].map((n) => <option key={n} value={n}>{n} / page</option>)}
            </select>
          </div>
        )}
      </div>
    </AppShell>
  );
}
