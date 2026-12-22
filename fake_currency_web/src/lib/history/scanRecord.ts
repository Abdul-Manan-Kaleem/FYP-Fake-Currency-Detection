/**
 * One saved scan (port of scan_record.dart): time, denomination, final result, score,
 * and the status of each security feature, including the Quaid-e-Azam portrait and
 * the monument.
 */
import type { VerificationResultModel } from '@/lib/core/models';

/** The security features saved as one column each, in CSV / table order. */
export const RECORDED_FEATURES = [
  'denomination',
  'serialNumber',
  'sbpSeals',
  'linesDots',
  'securityThread',
  'printedYear',
  'portrait',
  'monument',
  'surfaceAnomaly',
  'counterfeitCnn',
  'microprint',
] as const;
export type RecordedFeature = (typeof RECORDED_FEATURES)[number];

/** Column / CSV name of a feature (the denomination CHECK must not clash with the value). */
export const columnOf = (id: RecordedFeature) => (id === 'denomination' ? 'denomination_check' : id);

export interface ScanRecord {
  id?: number;
  scannedAt: string; // ISO time
  denomination: number | null;
  verdict: string;
  confidencePct: number;
  rawScore: number;
  penalty: string;
  features: Record<RecordedFeature, string>;
  summary: string;
  details: Array<{ feature: string; title: string; status: string; weight: number; earned: number; summary: string }>;
}

export function recordFromResult(r: VerificationResultModel): ScanRecord {
  const byId = new Map(r.checks.map((c) => [c.id as string, c]));
  const features = {} as Record<RecordedFeature, string>;
  for (const f of RECORDED_FEATURES) features[f] = byId.get(f)?.status ?? 'notRun';
  return {
    scannedAt: r.analyzedAt.toISOString(),
    denomination: r.denomination ?? null,
    verdict: r.verdict,
    confidencePct: r.confidence.percentage,
    rawScore: r.confidence.rawScore,
    penalty: r.confidence.penalty,
    features,
    summary: r.messages.join(' | '),
    details: r.checks.map((c) => ({
      feature: c.id,
      title: c.title,
      status: c.status,
      weight: c.weight,
      earned: Math.round(c.earned * 100) / 100,
      summary: c.summary,
    })),
  };
}
