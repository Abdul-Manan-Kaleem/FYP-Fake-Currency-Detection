'use client';

/**
 * Analysing screen (port of analyzing_screen.dart): radar animation while the models
 * run, then the results, the "not a note" dialog, or an error with RETRY.
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { GhostButton, Glass, NeonButton } from '@/components/ui';
import { NotANoteDialog } from '@/components/NotANoteDialog';
import { reset, resetVerification, useAppState, verify } from '@/lib/store';

const STEPS = [
  'Step 1: Checking front side…',
  'Step 2: Checking back side…',
  'Checking security features: seals, thread, lines/dots…',
  'Reading serial numbers…',
  'Preparing result…',
];

export default function AnalyzingPage() {
  const s = useAppState();
  const router = useRouter();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setTick((v) => v + 1), 1600);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (s.status === 'completed') router.replace('/result');
    if (s.status === 'idle' && !s.front) router.replace('/');
  }, [s.status, s.front, router]);

  const step = STEPS[Math.min(tick, STEPS.length - 1)];

  return (
    <div className="pt-8 flex flex-col items-center gap-6 text-center">
      <div className="label-small">ANALYZING BANKNOTE</div>
      {/* Radar scanner */}
      <div className="relative w-52 h-52 rounded-full border border-cyan/30 bg-cyan/5 overflow-hidden">
        <div className="absolute inset-6 rounded-full border border-cyan/20" />
        <div className="absolute inset-14 rounded-full border border-cyan/20" />
        <div
          className="absolute inset-0 animate-[spin-slow_2.2s_linear_infinite]"
          style={{ background: 'conic-gradient(from 0deg, rgb(0 229 255 / 0.45), transparent 25%)' }}
        />
        <div className="absolute left-1/2 top-1/2 w-2 h-2 -m-1 rounded-full bg-cyan" />
      </div>
      {s.status === 'analyzing' && (
        <>
          <p className="text-cyan font-medium min-h-6">{step}</p>
          <p className="text-xs text-text-muted">ON-DEVICE · YOLO11s + OCR + CNN classifiers (first scan downloads the models)</p>
        </>
      )}
      <div className="grid grid-cols-2 gap-3 w-full max-w-md">
        {[
          { img: s.analysedFront, label: 'FRONT' },
          { img: s.analysedBack, label: 'BACK' },
        ].map(({ img, label }) => (
          <div key={label} className="glass p-2">
            <div className="label-small pb-1">{label}</div>
            {img ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={img.url} alt={label} className="w-full aspect-[16/9] object-contain rounded-lg bg-black/40" />
            ) : (
              <div className="w-full aspect-[16/9] rounded-lg bg-black/40 flex items-center justify-center text-xs text-text-muted">
                Missing
              </div>
            )}
          </div>
        ))}
      </div>

      {s.status === 'failed' && (
        <Glass className="w-full max-w-md border-crimson/40 text-left">
          <div className="text-crimson font-semibold">The check could not finish</div>
          <p className="text-sm text-text-secondary mt-1 break-words">{s.verifyError}</p>
          <div className="flex flex-col gap-2 mt-4">
            <NeonButton onClick={() => void verify()}>RETRY</NeonButton>
            <GhostButton
              onClick={() => {
                resetVerification();
                router.replace('/');
              }}
            >
              Back to capture
            </GhostButton>
          </div>
        </Glass>
      )}

      {s.status === 'rejected' && s.result && (
        <NotANoteDialog
          kind={s.result.analysis?.rejectionKind ?? null}
          messages={s.result.messages}
          onRetake={() => {
            reset();
            router.replace('/');
          }}
        />
      )}
    </div>
  );
}
