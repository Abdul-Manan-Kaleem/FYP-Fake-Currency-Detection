'use client';

/**
 * Result-screen widgets (ports of confidence_gauge, verdict_badge, verdict_style,
 * security_features_card, inspection_tile, serial_comparison_view, detection_overlay,
 * note_identity_banner and the private widgets of results_screen.dart).
 */
import { useState } from 'react';
import {
  ImageQualityModel,
  type CheckStatus,
  type ConfidenceScoreModel,
  type FeatureCheckId,
  type FeatureCheckModel,
  type FeatureDetectionModel,
  type SerialComparisonModel,
  type SideDetectionsModel,
  type VerificationResultModel,
  type VerificationVerdict,
  verdictLabel,
  verdictGaugeCaption,
} from '@/lib/core/models';
import { CurrencyRules, formatRupees, type DenominationMark } from '@/lib/core/rules';
import { Glass } from './ui';

// ------------------------------------------------------------------ styles

export const C = {
  emerald: '#00e676',
  crimson: '#ff1744',
  amber: '#ffab00',
  cyan: '#00e5ff',
  violet: '#7c4dff',
  muted: '#545d68',
  secondary: '#8b949e',
};

export function verdictColor(v: VerificationVerdict): string {
  return v === 'real' ? C.emerald : v === 'fake' || v === 'notBanknote' ? C.crimson : C.amber;
}

const verdictIcon: Record<VerificationVerdict, string> = {
  real: '✔',
  fake: '✖',
  unableToVerify: '◌',
  incomplete: '⇆',
  notBanknote: '⊘',
};

export const statusColor: Record<CheckStatus, string> = {
  pass: C.emerald,
  fail: C.crimson,
  inconclusive: C.amber,
  skipped: C.muted,
  notApplicable: C.muted,
  warning: C.amber,
};
export const statusLabel: Record<CheckStatus, string> = {
  pass: 'PASS',
  fail: 'FAIL',
  inconclusive: 'UNCLEAR',
  skipped: 'SKIPPED',
  notApplicable: 'N/A',
  warning: 'WARNING',
};
const statusIcon: Record<CheckStatus, string> = {
  pass: '✓',
  fail: '✕',
  inconclusive: '?',
  skipped: '–',
  notApplicable: '⊘',
  warning: '!',
};
const featureIcon: Partial<Record<FeatureCheckId, string>> = {
  denomination: '💵',
  serialNumber: '#',
  sbpSeals: '◎',
  linesDots: '⋯',
  securityThread: '┃',
  printedYear: '📅',
  surfaceAnomaly: '▦',
  counterfeitCnn: '🧠',
  smallCnn: '🛡',
  microprint: '🔍',
  monument: '🏛',
  portrait: '👤',
};

// ------------------------------------------------------------------ gauge + badge

export function ConfidenceGauge({
  percentage,
  verdict,
  inconclusive,
}: {
  percentage: number;
  verdict: VerificationVerdict;
  inconclusive: boolean;
}) {
  const color = verdictColor(verdict);
  const r = 80;
  const sweep = 240;
  const start = 150; // degrees, arc opens at the bottom
  const len = (2 * Math.PI * r * sweep) / 360;
  const value = Math.max(0, Math.min(100, percentage)) / 100;
  const arc = (from: number, to: number) => {
    const p = (a: number) => [100 + r * Math.cos((a * Math.PI) / 180), 100 + r * Math.sin((a * Math.PI) / 180)];
    const [x1, y1] = p(from);
    const [x2, y2] = p(to);
    return `M ${x1} ${y1} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`;
  };
  return (
    <div className="relative w-52 h-48 mx-auto">
      <svg viewBox="0 0 200 190" className="w-full h-full">
        <path d={arc(start, start + sweep)} stroke="rgba(255,255,255,0.08)" strokeWidth="12" fill="none" strokeLinecap="round" />
        <path
          d={arc(start, start + sweep)}
          stroke={color}
          strokeWidth="12"
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${len * value} ${len}`}
          style={{ filter: `drop-shadow(0 0 6px ${color})`, transition: 'stroke-dasharray 1.2s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center pb-4">
        <div className="text-[10px] tracking-[0.18em] text-text-secondary">APP CHECK SCORE</div>
        <div className="text-5xl font-bold tabular-nums" style={{ color, textShadow: `0 0 18px ${color}66` }}>
          {Math.round(value * 100)}%
        </div>
        <div className="text-xs font-bold tracking-[0.15em]" style={{ color }}>
          {verdictGaugeCaption(verdict)}
        </div>
        {inconclusive && <div className="text-[10px] text-text-muted mt-0.5">(INCONCLUSIVE)</div>}
      </div>
    </div>
  );
}

export function VerdictBadge({ verdict }: { verdict: VerificationVerdict }) {
  const color = verdictColor(verdict);
  return (
    <div
      className="inline-flex items-center gap-2 px-4 py-2 rounded-full font-bold tracking-[0.12em] text-sm"
      style={{ color, background: `${color}1a`, border: `1px solid ${color}80`, boxShadow: `0 0 18px ${color}40` }}
    >
      <span>{verdictIcon[verdict]}</span>
      {verdictLabel(verdict)}
    </div>
  );
}

// ------------------------------------------------------------------ banners and panels

export function Bullet({ text }: { text: string }) {
  return (
    <div className="flex gap-2 text-sm text-text-secondary leading-snug py-0.5">
      <span className="text-cyan">•</span>
      <span>{text}</span>
    </div>
  );
}

export function FakeBanner({ english }: { english: string }) {
  return (
    <div className="glass p-4 flex items-center gap-4 border-crimson/70 bg-crimson/15 shadow-[0_0_30px_rgb(255_23_68/0.35)]">
      <div className="text-4xl text-crimson">⛨</div>
      <div>
        <div className="text-crimson font-black text-lg">Fake Note</div>
        <div className="text-text-primary font-bold text-sm mt-1">{english}</div>
      </div>
    </div>
  );
}

export function SummaryCard({ result }: { result: VerificationResultModel }) {
  const v = result.verdict;
  const color = verdictColor(v);
  const problems = result.checks
    .filter((c) => c.status === 'fail' || c.status === 'inconclusive')
    .map((c) => `${c.title}: ${c.summary}`);
  const headline: Record<VerificationVerdict, string> = {
    real: "The note passed all of the app's checks. It looks REAL.",
    fake: 'This note is FAKE. See the items marked FAIL below.',
    unableToVerify: 'We could not verify this note. This does not mean it is fake.',
    incomplete: 'We could not verify this note. This does not mean it is fake.',
    notBanknote: 'This does not look like a banknote.',
  };
  const action =
    v === 'unableToVerify' || v === 'incomplete'
      ? 'Retake clear photos of both sides: note flat, even light, no glare.'
      : v === 'notBanknote'
        ? 'Photograph the whole note on a plain dark surface.'
        : null;
  const conclusive = v === 'real' || v === 'fake';
  return (
    <div className="glass p-4" style={{ borderColor: `${color}73`, background: `${color}12`, boxShadow: `0 0 24px ${color}2e` }}>
      <div className="font-extrabold text-[15px] leading-snug">{headline[v]}</div>
      {conclusive && result.applicableCount > 0 && (
        <div className="mt-2.5 text-xs font-extrabold tracking-[0.1em]" style={{ color }}>
          {result.passedCount} of {result.applicableCount} checks passed
        </div>
      )}
      {problems.length > 0 && v !== 'notBanknote' && (
        <div className="mt-2.5">
          {problems.slice(0, 4).map((p) => (
            <Bullet key={p} text={p} />
          ))}
          {problems.length > 4 && <div className="text-xs text-text-muted">+{problems.length - 4} more in the checklist below</div>}
        </div>
      )}
      {action && <div className="mt-2.5 text-[12.5px] text-text-secondary">{action}</div>}
      {v === 'real' && (
        <div className="mt-2.5 text-[11.5px] text-text-muted">This is an automated screening result, not a certified authentication.</div>
      )}
    </div>
  );
}

export function NoteIdentityBanner({ frontValue, backValue }: { frontValue: number | null; backValue: number | null }) {
  const f = frontValue;
  const b = backValue;
  const value = f ?? b;
  let detail: string;
  if (f !== null && b !== null) detail = f === b ? 'Same value read on both sides' : `${formatRupees(f)} / ${formatRupees(b)} · The two sides read different values`;
  else if (value !== null) detail = `Value read on the ${f !== null ? 'front' : 'back'} only`;
  else detail = 'A Pakistani banknote was found, but its value could not be read';
  if (f === null && b === null) {
    return (
      <Glass className="border-amber/30">
        <div className="text-amber font-bold tracking-[0.12em] text-sm">PAKISTANI BANKNOTE DETECTED</div>
        <div className="text-xs text-text-secondary mt-1">Value not confirmed · {detail}</div>
      </Glass>
    );
  }
  return (
    <Glass className="border-cyan/30">
      <div className="text-cyan font-bold tracking-[0.12em] text-sm">PAKISTANI BANKNOTE · {formatRupees(value!)}</div>
      <div className="text-xs text-text-secondary mt-1">{detail}</div>
    </Glass>
  );
}

export function PartialBanner({ skipped }: { skipped: FeatureCheckModel[] }) {
  return (
    <div className="glass p-3.5 flex gap-3 border-cyan/35 bg-cyan/5">
      <span className="text-cyan">ⓘ</span>
      <div>
        <div className="text-cyan text-[11px] font-black tracking-[0.16em]">PARTIAL VERIFICATION</div>
        <div className="text-[12.5px] text-text-secondary mt-0.5">
          Not checked: {skipped.map((c) => c.title).join(', ')}. The score covers only the checks that ran.
        </div>
      </div>
    </div>
  );
}

export function PenaltyBanner({ score }: { score: ConfidenceScoreModel }) {
  const critical = score.penalty === 'criticalFailure';
  const color = critical ? C.crimson : C.amber;
  return (
    <div className="glass p-3.5 flex gap-3" style={{ borderColor: `${color}66`, background: `${color}14` }}>
      <span style={{ color }}>{critical ? '⛨' : '↘'}</span>
      <div>
        <div className="text-[11px] font-black tracking-[0.16em]" style={{ color }}>
          {critical ? 'CRITICAL FAILURE PENALTY' : 'FEATURE FAILURE PENALTY'}
        </div>
        <div className="text-[12.5px] text-text-secondary mt-0.5">
          {score.penaltyReason}. Raw {score.rawScore.toFixed(1)}% reduced to {score.percentage}%.
        </div>
      </div>
    </div>
  );
}

function QualityMeter({ side, q }: { side: string; q: ImageQualityModel }) {
  const bar = (label: string, v: number, bad: boolean) => (
    <div className="mt-1.5">
      <div className={`text-[11px] ${bad ? 'text-crimson' : 'text-text-secondary'}`}>
        {label} {Math.round(v * 100)}%
      </div>
      <div className="h-1 rounded bg-white/10 mt-1 overflow-hidden">
        <div className={`h-full ${bad ? 'bg-crimson' : 'bg-emerald'}`} style={{ width: `${Math.round(v * 100)}%` }} />
      </div>
    </div>
  );
  return (
    <div>
      <div className="label-small">{side}</div>
      {bar('Blur', q.blurScore, q.blurScore > ImageQualityModel.maxBlur)}
      {bar('Glare', q.glareScore, q.glareScore > ImageQualityModel.maxGlare)}
    </div>
  );
}

export function InconclusivePanel({ result }: { result: VerificationResultModel }) {
  const a = result.analysis;
  const incomplete = result.verdict === 'incomplete';
  return (
    <div className="glass p-4 border-amber/35 shadow-[0_0_24px_rgb(255_171_0/0.2)]">
      <div className="text-amber font-black tracking-[0.18em]">{incomplete ? '⇆ BOTH SIDES REQUIRED' : '📷 PLEASE RETAKE PHOTO'}</div>
      <div className="mt-2.5">
        {result.messages.map((m) => (
          <Bullet key={m} text={m} />
        ))}
      </div>
      {a?.front && a?.back && (
        <div className="grid grid-cols-2 gap-3 mt-3">
          <QualityMeter side="FRONT" q={a.front.quality} />
          <QualityMeter side="BACK" q={a.back.quality} />
        </div>
      )}
      <div className="text-xs text-text-muted mt-2.5">
        Tips: place the note flat, avoid direct light reflections, hold the phone parallel to the note and keep it steady.
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ security features card

interface Row {
  name: string;
  status: CheckStatus;
  text: string;
}

export function SecurityFeaturesCard({ result }: { result: VerificationResultModel }) {
  const front = result.analysis?.front ?? null;
  const spec = result.denomination != null ? CurrencyRules.denominations[result.denomination] : undefined;

  const markRow = (name: string, found: FeatureDetectionModel | null | undefined, kind: DenominationMark): Row => {
    const word = kind === 'dots' ? 'dots' : 'lines';
    if (!found) return { name, status: 'skipped', text: 'Not checked' };
    if (!spec) return { name, status: 'inconclusive', text: 'Note value not confirmed' };
    const expected = spec.mark === kind ? spec.markCount : 0;
    const seen = found.observedMarks;
    if (expected === 0) {
      return seen > 0
        ? { name, status: 'fail', text: `Found, but this note should not have ${word}` }
        : { name, status: 'notApplicable', text: 'Not on this note' };
    }
    if (seen === 0) {
      return found.uncertainCount > 0
        ? { name, status: 'inconclusive', text: `Only faintly seen · expected ${expected}` }
        : { name, status: 'fail', text: `MISSING · expected ${expected}` };
    }
    if (seen !== expected) return { name, status: 'fail', text: `${seen} found · required ${expected}` };
    return { name, status: 'pass', text: `Found · ${seen} of ${expected}` };
  };
  const fromCheck = (name: string, id: FeatureCheckId): Row => {
    const c = result.checks.find((x) => x.id === id);
    return c ? { name, status: c.status, text: c.summary } : { name, status: 'skipped', text: 'Not checked' };
  };
  const rows: Row[] = [
    markRow('Security dots', front?.securityDots, 'dots'),
    markRow('Security lines', front?.securityLines, 'lines'),
    fromCheck('Security thread', 'securityThread'),
    fromCheck('SBP seals', 'sbpSeals'),
    fromCheck('Serial numbers', 'serialNumber'),
    fromCheck('Printed year', 'printedYear'),
    fromCheck('Quaid-e-Azam portrait (front)', 'portrait'),
    fromCheck('Monument (back)', 'monument'),
  ];
  const missing = rows.some((r) => r.status === 'fail');
  return (
    <Glass>
      <p className="text-xs text-text-secondary leading-relaxed">
        {missing
          ? 'A required security feature is missing, so this note is treated as FAKE.'
          : 'Every security feature this note must show is listed below.'}
      </p>
      <div className="mt-2 divide-y divide-white/5">
        {rows.map((r) => (
          <div key={r.name} className="flex items-start gap-3 py-2.5">
            <span
              className="w-6 h-6 shrink-0 rounded-full flex items-center justify-center text-xs font-bold"
              style={{ color: statusColor[r.status], background: `${statusColor[r.status]}1f` }}
            >
              {statusIcon[r.status]}
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold">{r.name}</div>
              <div className="text-xs mt-0.5" style={{ color: r.status === 'fail' ? C.crimson : C.secondary }}>
                {r.text}
              </div>
            </div>
            <span className="text-[11px] font-bold tracking-[0.1em]" style={{ color: statusColor[r.status] }}>
              {statusLabel[r.status]}
            </span>
          </div>
        ))}
      </div>
    </Glass>
  );
}

// ------------------------------------------------------------------ checklist tile

function SerialComparisonView({ comparison }: { comparison: SerialComparisonModel }) {
  const n = Math.max(comparison.first.length, comparison.second.length);
  const cell = (s: string, i: number, other: string) => {
    const ch = s[i] ?? '∅';
    const bad = s[i] !== other[i];
    return (
      <span
        key={i}
        className={`w-5 h-7 inline-flex items-center justify-center rounded font-mono text-sm ${
          bad ? 'bg-crimson/20 text-crimson' : 'bg-emerald/10 text-emerald'
        }`}
      >
        {ch}
      </span>
    );
  };
  return (
    <div className="mt-2 space-y-1.5">
      {[
        ['SERIAL #1', comparison.first, comparison.second],
        ['SERIAL #2', comparison.second, comparison.first],
      ].map(([label, s, o]) => (
        <div key={label} className="flex items-center gap-2">
          <span className="text-[10px] w-16 text-text-muted tracking-[0.1em]">{label}</span>
          <div className="flex gap-0.5 flex-wrap">{Array.from({ length: n }, (_, i) => cell(s, i, o))}</div>
        </div>
      ))}
      <div className="text-xs text-text-secondary">
        {comparison.mismatchCount === 0 && comparison.lengthMatches
          ? `Exact match · ${comparison.first.length} characters`
          : `${comparison.mismatchCount} mismatched position(s) · ${
              comparison.lengthMatches ? 'same length' : `${comparison.first.length} vs ${comparison.second.length}`
            }`}
      </div>
    </div>
  );
}

export function InspectionTile({ check, initiallyExpanded }: { check: FeatureCheckModel; initiallyExpanded: boolean }) {
  const [open, setOpen] = useState(initiallyExpanded);
  const color = statusColor[check.status];
  return (
    <div className="glass p-0 overflow-hidden">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center gap-3 p-3.5 text-left">
        <span
          className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center text-lg font-bold"
          style={{ color, border: `2px solid ${color}80`, boxShadow: `0 0 12px ${color}33` }}
        >
          {statusIcon[check.status]}
        </span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-text-secondary">{featureIcon[check.id] ?? '•'}</span>
            <span className="font-semibold">{check.title}</span>
            {check.isCritical && (
              <span className="text-[10px] px-1.5 py-0.5 rounded border border-cyan/50 text-cyan font-bold tracking-[0.1em]">CORE</span>
            )}
          </div>
          <div className="text-xs text-text-secondary mt-0.5">{check.summary}</div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-xs font-bold tracking-[0.1em]" style={{ color }}>
            {statusLabel[check.status]}
          </div>
          <div className="text-[11px] text-text-muted tabular-nums">
            {check.earned.toFixed(1)}/{check.weight.toFixed(0)}
          </div>
        </div>
        <span className={`text-text-muted transition ${open ? 'rotate-180' : ''}`}>⌄</span>
      </button>
      {open && (
        <div className="px-4 pb-3.5 pt-0 border-t border-white/5">
          {check.details.length === 0 && !check.serialComparison && (
            <div className="text-xs text-text-muted pt-2.5">No additional detector output for this check.</div>
          )}
          {check.details.map((d) => (
            <div key={d.label} className="flex justify-between gap-3 pt-2 text-xs">
              <span className="text-text-secondary">{d.label}</span>
              <span
                className="text-right font-medium"
                style={{ color: d.ok === true ? C.emerald : d.ok === false ? C.crimson : undefined }}
              >
                {d.value}
              </span>
            </div>
          ))}
          {check.serialComparison && <SerialComparisonView comparison={check.serialComparison} />}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ detection overlay

function detectionColor(classId: number): string {
  if (classId <= 6) return C.cyan;
  return { 7: '#ffffff', 8: C.violet, 9: '#ff4fd8', 10: '#ff4fd8', 11: C.emerald, 12: C.amber }[classId] ?? C.secondary;
}
const shortLabel = (label: string) =>
  label.replace('Rs Note', ' Rs').replace('security_', '').replace('_number', '').replace('printed_', '').replace('sbp_', '');

export function DetectionOverlayCard({
  side,
  imageUrl,
  detections,
}: {
  side: string;
  imageUrl: string | null;
  detections: SideDetectionsModel;
}) {
  const groups = new Map<number, { label: string; confirmed: number; uncertain: number }>();
  for (const b of detections.boxes) {
    const g = groups.get(b.classId) ?? { label: shortLabel(b.label), confirmed: 0, uncertain: 0 };
    if (b.score >= CurrencyRules.minDetectionConfidence) g.confirmed++;
    else g.uncertain++;
    groups.set(b.classId, g);
  }
  const ordered = [...groups.entries()].sort((a, b) => a[0] - b[0]);
  return (
    <Glass>
      <div className="label-small mb-2">{side}</div>
      <div className="relative rounded-xl overflow-hidden bg-black/40" style={{ aspectRatio: `${detections.width} / ${detections.height}` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {imageUrl && <img src={imageUrl} alt={side} className="absolute inset-0 w-full h-full object-fill" />}
        {detections.boxes.map((b, i) => {
          const color = detectionColor(b.classId);
          return (
            <div
              key={i}
              className="absolute border-2"
              style={{
                left: `${b.left * 100}%`,
                top: `${b.top * 100}%`,
                width: `${(b.right - b.left) * 100}%`,
                height: `${(b.bottom - b.top) * 100}%`,
                borderColor: color,
                borderStyle: b.score >= CurrencyRules.minDetectionConfidence ? 'solid' : 'dashed',
              }}
            >
              <span
                className="absolute -top-4 left-0 text-[9px] px-1 rounded-sm font-semibold whitespace-nowrap text-onyx-deep"
                style={{ background: color }}
              >
                {shortLabel(b.label)} {b.score.toFixed(2)}
              </span>
            </div>
          );
        })}
        {detections.boxes.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-text-muted">No detections</div>
        )}
      </div>
      {ordered.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2.5">
          {ordered.map(([id, g]) => {
            const color = detectionColor(id);
            return (
              <span
                key={id}
                className="text-[11px] font-bold px-2 py-1 rounded-xl"
                style={{ color, background: `${color}1a`, border: `1px solid ${color}80` }}
              >
                {g.label} ×{g.confirmed}
                {g.uncertain > 0 ? ` (+${g.uncertain} low)` : ''}
              </span>
            );
          })}
        </div>
      )}
    </Glass>
  );
}
