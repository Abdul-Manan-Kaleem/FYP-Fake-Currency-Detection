'use client';

import { useEffect, useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Glass, SectionHeader } from '@/components/ui';
import type { HistoryPoint, LatestRates } from '@/lib/rates/rates';

type Code = LatestRates['rates'][number]['code'];
const ALL = ['PKR', 'USD', 'EUR', 'GBP', 'AED', 'SAR', 'CAD', 'AUD', 'CNY'] as const;
type AnyCode = (typeof ALL)[number];

const fmtPkr = (v: number) => v.toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function fmtAmount(v: number) {
  if (!Number.isFinite(v)) return '—';
  const digits = Math.abs(v) < 1 ? 6 : 2;
  return v.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: Math.min(2, digits) });
}

function timeAgo(iso: string) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

export default function RatesPage() {
  const [latest, setLatest] = useState<LatestRates | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState<7 | 30>(7);
  const [history, setHistory] = useState<Record<number, HistoryPoint[]>>({});
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [chartCode, setChartCode] = useState<Code>('USD');
  const [amount, setAmount] = useState('1000');
  const [from, setFrom] = useState<AnyCode>('PKR');
  const [to, setTo] = useState<AnyCode>('USD');

  useEffect(() => {
    fetch('/api/rates')
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? 'Rates unavailable');
        setLatest(j);
      })
      .catch((e) => setError(String(e.message ?? e)));
  }, []);

  useEffect(() => {
    if (history[days]) return;
    fetch(`/api/rates/history?days=${days}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? 'History unavailable');
        setHistoryError(null);
        setHistory((h) => ({ ...h, [days]: j.points }));
      })
      .catch((e) => setHistoryError(String(e.message ?? e)));
  }, [days, history]);

  /** PKR value of 1 unit of any code. */
  const pkrPer = useMemo(() => {
    const m: Partial<Record<AnyCode, number>> = { PKR: 1 };
    for (const r of latest?.rates ?? []) m[r.code] = r.pkrPerUnit;
    return m;
  }, [latest]);

  const converted = useMemo(() => {
    const a = Number(amount.replace(/,/g, ''));
    const f = pkrPer[from];
    const t = pkrPer[to];
    if (!Number.isFinite(a) || !f || !t) return NaN;
    return (a * f) / t;
  }, [amount, from, to, pkrPer]);

  const series = useMemo(
    () => (history[days] ?? []).map((p) => ({ date: p.date.slice(5), value: p.values[chartCode] ?? null })),
    [history, days, chartCode],
  );
  /** Day-by-day change of the selected currency, newest first. */
  const dailyChanges = useMemo(() => {
    const pts = (history[days] ?? [])
      .map((p) => ({ date: p.date, value: p.values[chartCode] }))
      .filter((p): p is { date: string; value: number } => typeof p.value === 'number');
    return pts
      .map((p, i) => {
        const prev = i > 0 ? pts[i - 1].value : null;
        return { ...p, diff: prev === null ? null : p.value - prev, pct: prev === null ? null : ((p.value - prev) / prev) * 100 };
      })
      .reverse();
  }, [history, days, chartCode]);
  const seriesChange = useMemo(() => {
    const vals = series.map((s) => s.value).filter((v): v is number => typeof v === 'number');
    if (vals.length < 2) return null;
    return ((vals[vals.length - 1] - vals[0]) / vals[0]) * 100;
  }, [series]);

  return (
    <div className="pt-6">
      <div className="label-small">Daily currency rates</div>
      <h1 className="text-2xl font-semibold mt-1">PKR exchange rates</h1>
      {latest && (
        <p className="text-sm text-text-secondary mt-1">
          Rates for <span className="text-text-primary">{latest.date}</span> · last updated{' '}
          {timeAgo(latest.fetchedAt)} · source {latest.source}
          {latest.stale && <span className="text-amber"> · could not refresh, showing the last saved rates</span>}
        </p>
      )}
      {error && <Glass className="mt-4 border-crimson/40 text-crimson text-sm">{error}</Glass>}
      {!latest && !error && <p className="text-text-secondary mt-6">Loading rates…</p>}

      {latest && (
        <>
          {/* Rate cards: PKR for one unit, with the change since the previous day */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5">
            {latest.rates.map((r) => {
              const ch = r.change24hPct;
              const up = (ch ?? 0) > 0.0001;
              const down = (ch ?? 0) < -0.0001;
              return (
                <button
                  key={r.code}
                  onClick={() => setChartCode(r.code)}
                  className={`glass p-3 text-left transition ${
                    chartCode === r.code ? 'ring-1 ring-cyan/60' : 'hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-sm text-text-secondary">
                    <span>{r.flag}</span>
                    <span className="font-semibold text-text-primary">{r.code}</span>
                  </div>
                  <div className="text-lg font-semibold mt-1 tabular-nums">Rs {fmtPkr(r.pkrPerUnit)}</div>
                  <div
                    className={`text-xs mt-0.5 tabular-nums ${
                      up ? 'text-crimson' : down ? 'text-emerald' : 'text-text-secondary'
                    }`}
                    title="Change of the PKR price against the previous day"
                  >
                    {ch === null ? '24h: —' : `${up ? '▲' : down ? '▼' : '■'} ${Math.abs(ch).toFixed(2)}% 24h`}
                  </div>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-text-muted mt-2">
            Rs = Pakistani rupees for 1 unit. ▲ red: the currency costs more rupees than yesterday (rupee weaker);
            ▼ green: it costs fewer.
          </p>

          {/* Converter */}
          <SectionHeader title="Currency converter" />
          <Glass>
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-3 items-end">
              <label className="block">
                <span className="text-xs text-text-secondary">Amount</span>
                <div className="mt-1 flex rounded-xl border border-white/15 bg-black/20 overflow-hidden">
                  <input
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="flex-1 min-w-0 bg-transparent px-3 h-11 outline-none tabular-nums"
                    aria-label="Amount"
                  />
                  <select
                    value={from}
                    onChange={(e) => setFrom(e.target.value as AnyCode)}
                    className="bg-surface-high px-2 outline-none"
                    aria-label="From currency"
                  >
                    {ALL.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </label>
              <button
                onClick={() => {
                  setFrom(to);
                  setTo(from);
                }}
                className="h-11 px-3 rounded-xl border border-white/15 text-cyan hover:bg-cyan/10 justify-self-center"
                aria-label="Swap currencies"
              >
                ⇄
              </button>
              <label className="block">
                <span className="text-xs text-text-secondary">Converted</span>
                <div className="mt-1 flex rounded-xl border border-white/15 bg-black/20 overflow-hidden">
                  <div className="flex-1 px-3 h-11 flex items-center tabular-nums font-semibold text-cyan">
                    {fmtAmount(converted)}
                  </div>
                  <select
                    value={to}
                    onChange={(e) => setTo(e.target.value as AnyCode)}
                    className="bg-surface-high px-2 outline-none"
                    aria-label="To currency"
                  >
                    {ALL.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </label>
            </div>
            {from !== to && pkrPer[from] && pkrPer[to] && (
              <p className="text-xs text-text-secondary mt-3 tabular-nums">
                1 {from} = {fmtAmount(pkrPer[from]! / pkrPer[to]!)} {to}
              </p>
            )}
          </Glass>

          {/* Trend chart */}
          <SectionHeader
            title={`${chartCode} trend (Rs per 1 ${chartCode})`}
            right={
              <div className="flex gap-1">
                {([7, 30] as const).map((d) => (
                  <button
                    key={d}
                    onClick={() => setDays(d)}
                    className={`px-3 py-1 rounded-full text-xs ${
                      days === d ? 'bg-cyan/15 text-cyan' : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {d} days
                  </button>
                ))}
              </div>
            }
          />
          <Glass>
            <div className="flex flex-wrap gap-1 mb-3">
              {latest.rates.map((r) => (
                <button
                  key={r.code}
                  onClick={() => setChartCode(r.code)}
                  className={`px-2.5 py-1 rounded-full text-xs ${
                    chartCode === r.code ? 'bg-white/10 text-text-primary' : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {r.code}
                </button>
              ))}
            </div>
            {historyError && <p className="text-crimson text-sm">{historyError}</p>}
            {!history[days] && !historyError && <p className="text-text-secondary text-sm h-56">Loading {days}-day history…</p>}
            {history[days] && (
              <>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                      <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                      <XAxis dataKey="date" tick={{ fill: '#8b949e', fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={16} />
                      <YAxis
                        domain={['auto', 'auto']}
                        tick={{ fill: '#8b949e', fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                        width={56}
                        tickFormatter={(v: number) => v.toFixed(v < 100 ? 2 : 1)}
                      />
                      <Tooltip
                        contentStyle={{ background: '#161b22', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12 }}
                        labelStyle={{ color: '#8b949e' }}
                        formatter={(v) => [`Rs ${fmtPkr(Number(v))}`, chartCode]}
                      />
                      <Line type="monotone" dataKey="value" stroke="#00e5ff" strokeWidth={2} dot={false} connectNulls />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                {seriesChange !== null && (
                  <p className="text-xs text-text-secondary mt-2 tabular-nums">
                    {days}-day change: {seriesChange >= 0 ? '+' : ''}
                    {seriesChange.toFixed(2)}% ({series.length} daily points)
                  </p>
                )}
              </>
            )}
          </Glass>
          {/* Daily changes: one row per day for the selected currency */}
          <SectionHeader title={`${chartCode} daily changes (last ${days} days)`} />
          <div className="glass overflow-hidden">
            {dailyChanges.length === 0 ? (
              <p className="text-text-secondary text-sm p-4">{historyError ?? 'Loading daily changes…'}</p>
            ) : (
              <div className="max-h-96 overflow-y-auto">
                <table className="w-full text-sm tabular-nums">
                  <thead className="sticky top-0 bg-surface text-text-secondary text-xs">
                    <tr>
                      <th className="text-left font-medium px-4 py-2.5">Date</th>
                      <th className="text-right font-medium px-4 py-2.5">Rs per 1 {chartCode}</th>
                      <th className="text-right font-medium px-4 py-2.5">Change (Rs)</th>
                      <th className="text-right font-medium px-4 py-2.5">Change (%)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dailyChanges.map((d) => {
                      const up = (d.diff ?? 0) > 0.00005;
                      const down = (d.diff ?? 0) < -0.00005;
                      const color = up ? 'text-crimson' : down ? 'text-emerald' : 'text-text-secondary';
                      const arrow = up ? '▲' : down ? '▼' : '■';
                      return (
                        <tr key={d.date} className="border-t border-white/5">
                          <td className="px-4 py-2 text-text-secondary">{d.date}</td>
                          <td className="px-4 py-2 text-right">{fmtPkr(d.value)}</td>
                          <td className={`px-4 py-2 text-right ${color}`}>
                            {d.diff === null ? '—' : `${arrow} ${d.diff >= 0 ? '+' : '-'}${Math.abs(d.diff).toFixed(4)}`}
                          </td>
                          <td className={`px-4 py-2 text-right ${color}`}>
                            {d.pct === null ? '—' : `${d.pct >= 0 ? '+' : '-'}${Math.abs(d.pct).toFixed(2)}%`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <p className="text-xs text-text-muted mt-3">
            Free daily reference rates (not bank buying/selling rates). Updated once a day; cached for one hour.
          </p>
        </>
      )}
    </div>
  );
}
