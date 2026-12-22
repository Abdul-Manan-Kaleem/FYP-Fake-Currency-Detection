import { describe, expect, it } from 'vitest';
import { csvCell, csvHeader, scansToCsv } from '../csvExport';
import { RECORDED_FEATURES, type ScanRecord } from '../scanRecord';

const record = (): ScanRecord => ({
  id: 1,
  scannedAt: '2026-12-18T02:36:00.000Z',
  denomination: 500,
  verdict: 'real',
  confidencePct: 97,
  rawScore: 97,
  penalty: 'none',
  features: Object.fromEntries(RECORDED_FEATURES.map((f) => [f, 'pass'])) as ScanRecord['features'],
  summary: 'Passed, all "checks", ok',
  details: [],
});

describe('CSV export', () => {
  it('quotes cells with commas or quotes and doubles quotes', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell(null)).toBe('');
  });
  it('writes a header with portrait and monument columns, one row per scan, CRLF ends', () => {
    const csv = scansToCsv([record()]);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(csvHeader().join(','));
    expect(lines[0]).toContain('portrait');
    expect(lines[0]).toContain('monument');
    expect(lines[0]).toContain('denomination_check');
    expect(lines[1].startsWith('1,2026-12-18T02:36:00.000Z,500,real,97,97,none,pass')).toBe(true);
    expect(lines[1].endsWith('"Passed, all ""checks"", ok"')).toBe(true);
  });
});
