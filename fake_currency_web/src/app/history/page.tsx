'use client';

/**
 * Scan history (port of history_screen.dart): every saved scan, newest first,
 * details per scan, delete, and CSV export (download or share).
 */
import { useCallback, useEffect, useState } from 'react';
import { Glass, GhostButton, NeonButton } from '@/components/ui';
import { allScans, clearScans, deleteScan, exportCsv } from '@/lib/history/historyDb';
import { RECORDED_FEATURES, type ScanRecord } from '@/lib/history/scanRecord';

const FEATURE_NAMES: Record<string, string> = {
  denomination: 'Denomination',
  serialNumber: 'Serial numbers',
  sbpSeals: 'SBP seals',
  linesDots: 'Dots / lines',
  securityThread: 'Security thread',
  printedYear: 'Printed year',
  portrait: 'Quaid-e-Azam portrait (front)',
  monument: 'Monument (back)',
  surfaceAnomaly: 'Surface check (Rs 5,000)',
  counterfeitCnn: 'Genuine/counterfeit CNN (Rs 5,000)',
  microprint: 'Microprint (Rs 5,000)',
};
const verdictText = (v: string) =>
  ({ real: 'REAL', fake: 'FAKE', unableToVerify: 'UNABLE', incomplete: 'INCOMPLETE' })[v] ?? v.toUpperCase();
const verdictColor = (v: string) => (v === 'real' ? '#00e676' : v === 'fake' ? '#ff1744' : '#ffab00');
const statusText = (s?: string) =>
  ({ pass: 'PASS', fail: 'FAIL', warning: 'WARNING', inconclusive: 'UNCLEAR', skipped: 'NOT CHECKED', notApplicable: 'N/A' })[s ?? ''] ?? '-';
const statusColor = (s?: string) =>
  s === 'pass' ? '#00e676' : s === 'fail' ? '#ff1744' : s === 'warning' || s === 'inconclusive' ? '#ffab00' : '#545d68';
const fmt = (iso: string) => {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}  ${two(d.getHours())}:${two(d.getMinutes())}`;
};

export default function HistoryPage() {
  const [records, setRecords] = useState<ScanRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<ScanRecord | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const reload = useCallback(() => {
    allScans()
      .then(setRecords)
      .catch((e) => setError(`Could not read history: ${String(e)}`));
  }, []);
  useEffect(reload, [reload]);

  async function exportFile() {
    try {
      const csv = await exportCsv();
      const file = new File(['﻿', csv], 'scan_history.csv', { type: 'text/csv' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Scan history (CSV)' });
        return;
      }
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'scan_history.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') setError(`Could not export: ${String(e)}`);
    }
  }

  const real = records?.filter((r) => r.verdict === 'real').length ?? 0;
  const fake = records?.filter((r) => r.verdict === 'fake').length ?? 0;

  return (
    <div className="pt-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="label-small">Saved on this device</div>
          <h1 className="text-2xl font-semibold mt-1">SCAN HISTORY</h1>
        </div>
        <div className="flex gap-2">
          <button onClick={exportFile} className="px-3 py-2 rounded-xl border border-white/15 text-sm text-cyan hover:bg-cyan/10" title="Export all scans as CSV">
            ⇪ CSV
          </button>
          <button onClick={() => setConfirmClear(true)} className="px-3 py-2 rounded-xl border border-white/15 text-sm text-text-secondary hover:text-crimson" title="Delete all">
            🗑
          </button>
        </div>
      </div>
      {error && <Glass className="mt-4 text-sm text-crimson">{error}</Glass>}
      {records === null && !error && <p className="text-text-secondary mt-6">Loading…</p>}
      {records?.length === 0 && (
        <p className="text-text-secondary text-center mt-16">
          No scans saved yet.
          <br />
          Every scan is saved here automatically.
        </p>
      )}
      {records && records.length > 0 && (
        <>
          <p className="text-sm text-text-secondary mt-4 mb-3">
            {records.length} scans · {real} real · {fake} fake
          </p>
          <div className="flex flex-col gap-2.5">
            {records.map((r) => (
              <button key={r.id} onClick={() => setDetail(r)} className="glass p-3.5 flex items-center gap-3 text-left" style={{ borderColor: `${verdictColor(r.verdict)}80` }}>
                <span className="px-2.5 py-1.5 rounded-xl font-bold text-sm" style={{ color: verdictColor(r.verdict), background: `${verdictColor(r.verdict)}26` }}>
                  {verdictText(r.verdict)}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="font-bold">{r.denomination == null ? 'Rs ?' : `Rs ${r.denomination}`}</div>
                  <div className="text-xs text-text-secondary">{fmt(r.scannedAt)}</div>
                  <div className="text-[11.5px] text-text-muted mt-0.5">
                    Portrait: {statusText(r.features.portrait)} · Monument: {statusText(r.features.monument)}
                  </div>
                </div>
                <span className="font-extrabold text-lg tabular-nums" style={{ color: verdictColor(r.verdict) }}>
                  {r.confidencePct}%
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      {detail && (
        <div className="fixed inset-0 z-40 bg-black/60 flex items-end sm:items-center justify-center" onClick={() => setDetail(null)}>
          <div className="glass w-full max-w-lg max-h-[85vh] overflow-y-auto p-5 bg-surface rounded-b-none sm:rounded-b-[20px]" onClick={(e) => e.stopPropagation()}>
            <div className="text-xl font-semibold">
              {verdictText(detail.verdict)} · {detail.denomination == null ? 'Rs ?' : `Rs ${detail.denomination}`} · {detail.confidencePct}%
            </div>
            <div className="text-sm text-text-secondary mt-1">{fmt(detail.scannedAt)}</div>
            <div className="mt-4 divide-y divide-white/5">
              {RECORDED_FEATURES.map((f) => (
                <div key={f} className="flex items-center justify-between py-2 text-sm">
                  <span>{FEATURE_NAMES[f]}</span>
                  <span className="font-semibold" style={{ color: statusColor(detail.features[f]) }}>
                    {statusText(detail.features[f])}
                  </span>
                </div>
              ))}
            </div>
            {detail.summary && <p className="text-sm text-text-secondary mt-3 leading-relaxed">{detail.summary}</p>}
            <GhostButton
              className="mt-4"
              onClick={async () => {
                if (detail.id != null) await deleteScan(detail.id);
                setDetail(null);
                reload();
              }}
            >
              🗑 DELETE THIS SCAN
            </GhostButton>
          </div>
        </div>
      )}

      {confirmClear && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-6">
          <div className="glass max-w-sm w-full p-6">
            <div className="font-semibold text-lg">Delete all saved scans?</div>
            <p className="text-sm text-text-secondary mt-1">This cannot be undone.</p>
            <div className="grid grid-cols-2 gap-3 mt-5">
              <GhostButton onClick={() => setConfirmClear(false)}>CANCEL</GhostButton>
              <NeonButton
                tone="crimson"
                className="h-12"
                onClick={async () => {
                  await clearScans();
                  setConfirmClear(false);
                  reload();
                }}
              >
                DELETE
              </NeonButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
