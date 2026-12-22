'use client';

/**
 * Results screen, "DIAGNOSTIC REPORT" (port of results_screen.dart).
 * Order: verdict (gauge, badge, banner, summary, note identity), security features,
 * notices, checklist, analyst notes, scanned photos, technical details.
 */
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CurrencyRules } from '@/lib/core/rules';
import type { CheckStatus, FeatureCheckModel, VerificationResultModel } from '@/lib/core/models';
import { verdictIsConclusive } from '@/lib/core/models';
import { applyMicroprintCloseUp, reset, useAppState } from '@/lib/store';
import { GhostButton, Glass, NeonButton, SectionHeader } from '@/components/ui';
import {
  Bullet,
  ConfidenceGauge,
  DetectionOverlayCard,
  FakeBanner,
  InconclusivePanel,
  InspectionTile,
  NoteIdentityBanner,
  PartialBanner,
  PenaltyBanner,
  SecurityFeaturesCard,
  SummaryCard,
  VerdictBadge,
  verdictColor,
} from '@/components/result';

const rank: Record<CheckStatus, number> = { fail: 0, inconclusive: 1, warning: 2, pass: 3, skipped: 4, notApplicable: 5 };
const problemsFirst = (checks: readonly FeatureCheckModel[]) =>
  checks
    .map((c, i) => [c, i] as const)
    .sort((a, b) => rank[a[0].status] - rank[b[0].status] || a[1] - b[1])
    .map(([c]) => c);

export default function ResultPage() {
  const s = useAppState();
  const router = useRouter();
  const result = s.result;

  useEffect(() => {
    if (!result) router.replace('/');
  }, [result, router]);
  if (!result) return null;

  const verdict = result.verdict;
  const color = verdictColor(verdict);
  const inconclusive = !verdictIsConclusive(verdict);
  const microprint = result.checks.find((c) => c.id === 'microprint');
  const monumentFail = result.checks.some((c) => c.id === 'monument' && c.status === 'fail');
  const portraitFail = result.checks.some((c) => c.id === 'portrait' && c.status === 'fail');
  const photocopy = result.analysis?.rejectionKind === 'photocopy';
  const scanAnother = () => {
    reset();
    router.replace('/');
  };

  return (
    <div className="pt-2 pb-28">
      <div className="flex items-center justify-between py-2">
        <button onClick={scanAnother} className="text-text-secondary hover:text-text-primary text-xl" aria-label="Close">
          ✕
        </button>
        <div className="label-small">DIAGNOSTIC REPORT</div>
        <span className="w-5" />
      </div>

      <ConfidenceGauge percentage={result.confidence.percentage} verdict={verdict} inconclusive={inconclusive} />
      <div className="text-center">
        <VerdictBadge verdict={verdict} />
      </div>

      <div className="mt-5 flex flex-col gap-4">
        {verdict === 'fake' && (photocopy || monumentFail || portraitFail) && (
          <FakeBanner
            english={
              photocopy
                ? 'This looks like a photocopy or printout on paper.'
                : monumentFail
                  ? `Backside monument mismatch: Rs ${result.denomination ?? ''} must show ${
                      (result.denomination != null && CurrencyRules.monuments[result.denomination]) || 'its monument'
                    }.`
                  : `Front portrait mismatch: the Quaid-e-Azam portrait side does not match a Rs ${result.denomination ?? ''} note.`
            }
          />
        )}
        <SummaryCard result={result} />
        <NoteIdentityBanner
          frontValue={result.analysis?.front?.denomination ?? null}
          backValue={result.analysis?.back?.denomination ?? null}
        />
      </div>

      {result.checks.length > 0 && (
        <>
          <SectionHeader title="SECURITY FEATURES" />
          <SecurityFeaturesCard result={result} />
        </>
      )}

      <div className="flex flex-col gap-4 mt-4">
        {!inconclusive && result.checks.some((c) => c.status === 'skipped') && (
          <PartialBanner skipped={result.checks.filter((c) => c.status === 'skipped')} />
        )}
        {result.confidence.penalty !== 'none' && <PenaltyBanner score={result.confidence} />}
        {inconclusive && <InconclusivePanel result={result} />}
        {microprint && (microprint.status === 'skipped' || microprint.status === 'inconclusive') && (
          <MicroprintCloseUpCard summary={microprint.summary} />
        )}
      </div>

      {result.checks.length > 0 && (
        <>
          <SectionHeader
            title="INSPECTION CHECKLIST"
            right={
              <span className="text-[11px] font-bold tracking-[0.1em]" style={{ color }}>
                {result.passedCount}/{result.applicableCount} PASSED
              </span>
            }
          />
          <div className="flex flex-col gap-2.5">
            {problemsFirst(result.checks).map((c) => (
              <InspectionTile key={c.id} check={c} initiallyExpanded={c.failed} />
            ))}
          </div>
        </>
      )}

      {!inconclusive && result.messages.length > 0 && (
        <>
          <SectionHeader title="ANALYST NOTES" />
          <Glass>
            {result.messages.map((m) => (
              <Bullet key={m} text={m} />
            ))}
          </Glass>
        </>
      )}

      <ScannedNote result={result} frontUrl={s.analysedFront?.url ?? null} backUrl={s.analysedBack?.url ?? null} />

      <details className="mt-5 group">
        <summary className="label-small cursor-pointer list-none flex justify-between">
          TECHNICAL DETAILS <span className="group-open:rotate-180 transition">⌄</span>
        </summary>
        <p className="text-[11px] text-text-muted text-center mt-2 break-words">
          Engine: {result.source.toUpperCase()} (BROWSER) · Raw score {result.confidence.rawScore.toFixed(1)} ·{' '}
          {result.analyzedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          {Object.keys(result.analysis?.timingsMs ?? {}).length > 0 && (
            <>
              <br />
              {Object.entries(result.analysis!.timingsMs)
                .map(([k, v]) => `${k} ${v} ms`)
                .join(' · ')}
            </>
          )}
        </p>
      </details>

      {/* Fixed bottom button */}
      <div className="fixed bottom-0 inset-x-0 z-30 bg-gradient-to-t from-onyx-deep via-onyx-deep/95 to-transparent pt-6 pb-4">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <NeonButton
            tone={inconclusive ? 'cyan' : verdict === 'real' ? 'emerald' : verdict === 'fake' ? 'crimson' : 'amber'}
            onClick={scanAnother}
          >
            {verdict === 'unableToVerify' || verdict === 'incomplete' ? 'RETAKE PHOTOS' : 'SCAN ANOTHER NOTE'}
          </NeonButton>
        </div>
      </div>
    </div>
  );
}

function ScannedNote({ result, frontUrl, backUrl }: { result: VerificationResultModel; frontUrl: string | null; backUrl: string | null }) {
  const d = result.analysis?.detections ?? {};
  if (Object.keys(d).length === 0) return null;
  return (
    <>
      <SectionHeader title="SCANNED NOTE" />
      <p className="text-xs text-text-secondary leading-relaxed mb-2.5">
        Each box marks something the scanner found: the note value, SBP seals, serial numbers, the printed year, the
        security thread, and the security lines or dots. The chips list how many of each were found.
      </p>
      <div className="flex flex-col gap-2.5">
        {d.front && <DetectionOverlayCard side="FRONT" imageUrl={frontUrl} detections={d.front} />}
        {d.back && <DetectionOverlayCard side="BACK" imageUrl={backUrl} detections={d.back} />}
      </div>
    </>
  );
}

/** Rs 5,000 microprint not read from the scan: offer a close-up photo. */
function MicroprintCloseUpCard({ summary }: { summary: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [blurry, setBlurry] = useState<Blob | null>(null);

  async function handle(blob: Blob, force = false) {
    setBusy(true);
    try {
      const r = await applyMicroprintCloseUp(blob, force);
      if (r === 'blurry') setBlurry(blob);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="glass p-4 border-cyan/35 bg-cyan/5">
      <div className="text-cyan text-xs font-black tracking-[0.16em]">🔍 EDGE MICROPRINT</div>
      <p className="text-[12.5px] text-text-secondary mt-1.5">{summary}</p>
      <p className="text-xs text-text-muted mt-1">
        Photograph the note&apos;s border close up so the tiny repeated &quot;5000&quot; text fills the middle of the photo.
      </p>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void handle(f);
        }}
      />
      <NeonButton className="mt-3 h-12" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? 'Reading microprint…' : 'Check microprint close-up'}
      </NeonButton>
      {blurry && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-6">
          <div className="glass max-w-sm w-full p-6 text-center">
            <div className="text-amber text-4xl">◌</div>
            <p className="font-bold mt-3">The photo is not in focus. Move a little closer, hold the phone steady and use good light.</p>
            <NeonButton
              tone="amber"
              className="mt-5 h-12"
              onClick={() => {
                setBlurry(null);
                input.current?.click();
              }}
            >
              RETAKE
            </NeonButton>
            <GhostButton
              className="mt-2"
              onClick={() => {
                const b = blurry;
                setBlurry(null);
                void handle(b, true);
              }}
            >
              Use anyway
            </GhostButton>
          </div>
        </div>
      )}
    </div>
  );
}
