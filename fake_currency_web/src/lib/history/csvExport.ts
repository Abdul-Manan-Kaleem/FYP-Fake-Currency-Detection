/** Turns saved scans into CSV text (port of csv_export.dart). Opens in Excel / Google Sheets. */
import { RECORDED_FEATURES, columnOf, type ScanRecord } from './scanRecord';

/** Escapes one cell: quotes when it holds a comma, quote or line break; doubles quotes. */
export function csvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const csvHeader = (): string[] => [
  'id',
  'timestamp',
  'denomination_rs',
  'final_result',
  'confidence_percent',
  'raw_score_percent',
  'penalty',
  ...RECORDED_FEATURES.map(columnOf),
  'reasons',
];

export const csvRow = (r: ScanRecord): unknown[] => [
  r.id,
  r.scannedAt,
  r.denomination,
  r.verdict,
  r.confidencePct,
  r.rawScore,
  r.penalty,
  ...RECORDED_FEATURES.map((f) => r.features[f] ?? 'notRun'),
  r.summary,
];

/** Whole CSV text: header, then one line per scan, CRLF line ends (RFC 4180). */
export function scansToCsv(records: ScanRecord[]): string {
  const lines = [csvHeader().map(csvCell).join(','), ...records.map((r) => csvRow(r).map(csvCell).join(','))];
  return `${lines.join('\r\n')}\r\n`;
}
