'use client';

/**
 * Capture screen (port of capture_screen.dart): FRONT -> flip -> BACK -> review.
 * Photo comes from the phone camera or the gallery, then a manual crop.
 */
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CropModal } from '@/components/CropModal';
import { Glass, GhostButton, NeonButton } from '@/components/ui';
import {
  capture,
  chosen,
  clearError,
  confirmFlip,
  goToStep,
  reset,
  setEnhance,
  useAppState,
  verify,
  type CaptureSource,
  type NoteSide,
} from '@/lib/store';
import { warmUpModels } from '@/lib/pipeline/runtime';
import { formatRupees } from '@/lib/core/rules';

const sideLabel = (s: NoteSide) => (s === 'front' ? 'FRONT' : 'BACK');
const CHECKS = ['Denomination', 'Serial OCR', 'SBP seals', 'Lines / dots', 'Thread', 'Year', 'Portrait', 'Monument'];

export default function CapturePage() {
  const s = useAppState();
  const router = useRouter();
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ side: NoteSide; source: CaptureSource } | null>(null);
  const [toCrop, setToCrop] = useState<{ file: File; side: NoteSide; source: CaptureSource } | null>(null);
  const [retakeSide, setRetakeSide] = useState<NoteSide | null>(null);

  useEffect(() => warmUpModels(), []);

  const open = (side: NoteSide, source: CaptureSource) => {
    setPending({ side, source });
    (source === 'camera' ? camRef : galRef).current?.click();
  };
  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const fromCamera = e.target === camRef.current;
    e.target.value = '';
    if (!file) return;
    // The side follows the current step when the picker was not opened by a button.
    const target = pending ?? {
      side: (s.step === 'back' || s.step === 'flip' ? 'back' : 'front') as NoteSide,
      source: (fromCamera ? 'camera' : 'gallery') as CaptureSource,
    };
    setToCrop({ file, side: target.side, source: target.source });
    setPending(null);
  };
  const analyze = () => {
    void verify();
    router.push('/analyze');
  };

  const stepIndex = s.step === 'front' ? 0 : s.step === 'review' ? 2 : 1;

  return (
    <div className="pt-4">
      <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onFile} />
      <input ref={galRef} type="file" accept="image/*" className="hidden" onChange={onFile} />

      {/* Step indicator FRONT - BACK - ANALYZE, with Start over */}
      <div className="flex items-center gap-2 mb-5">
        {['FRONT', 'BACK', 'ANALYZE'].map((label, i) => (
          <div key={label} className="flex items-center gap-2 flex-1 last:flex-none">
            <div
              className={`w-6 h-6 rounded-full border-2 flex items-center justify-center text-[10px] ${
                i < stepIndex ? 'border-emerald bg-emerald/20 text-emerald' : i === stepIndex ? 'border-cyan text-cyan' : 'border-white/15 text-text-muted'
              }`}
            >
              {i < stepIndex ? '✓' : ''}
            </div>
            <span className={`text-[11px] tracking-[0.15em] font-semibold ${i === stepIndex ? 'text-cyan' : 'text-text-muted'}`}>{label}</span>
            {i < 2 && <div className={`h-px flex-1 ${i < stepIndex ? 'bg-emerald/50' : 'bg-white/10'}`} />}
          </div>
        ))}
        {s.step !== 'front' && (
          <button onClick={reset} className="ml-2 text-xs text-text-secondary hover:text-text-primary" title="Start over">
            ↺ Start over
          </button>
        )}
      </div>

      {(s.step === 'front' || s.step === 'back') && (
        <CaptureStepView
          side={s.step}
          busy={s.busy}
          busyMessage={s.busyMessage}
          onScan={(side) => open(side, 'camera')}
          onGallery={(side) => open(side, 'gallery')}
          onBackToFront={s.step === 'back' ? () => goToStep(s.front ? 'flip' : 'front') : undefined}
          onSkipBack={s.step === 'back' ? analyze : undefined}
        />
      )}

      {s.step === 'flip' && s.front && (
        <div className="flex flex-col gap-4">
          <div className="text-center">
            <div className="label-small text-emerald">FRONT CAPTURED</div>
            {s.front.denomination && (
              <div className="mt-2 inline-block px-3 py-1 rounded-full bg-emerald/10 text-emerald text-sm font-semibold">
                PAKISTANI BANKNOTE · {formatRupees(s.front.denomination)}
              </div>
            )}
          </div>
          <FlipCard url={s.front.url} />
          <h2 className="text-xl font-semibold text-center">Now flip the banknote to the BACK side</h2>
          <p className="text-sm text-text-secondary text-center">
            Both sides are mandatory. The back is checked for the matching denomination and 3 SBP seals.
          </p>
          <NeonButton
            onClick={() => {
              confirmFlip();
              open('back', 'camera');
            }}
          >
            SCAN BACK
          </NeonButton>
          <GhostButton
            onClick={() => {
              confirmFlip();
              open('back', 'gallery');
            }}
          >
            Upload back from gallery
          </GhostButton>
        </div>
      )}

      {s.step === 'review' && (
        <div className="flex flex-col gap-4">
          <div>
            <div className="label-small">DUAL PREVIEW</div>
            <h2 className="text-2xl font-semibold mt-1">Both sides staged</h2>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {(['front', 'back'] as const).map((side) => {
              const img = chosen(s[side], s.enhance);
              return (
                <div key={side} className="glass p-2 relative">
                  <div className="flex items-center justify-between px-1 pb-1.5">
                    <span className="label-small">{sideLabel(side)}</span>
                    <span className="text-[10px] text-text-muted">{img?.source === 'gallery' ? 'GALLERY' : 'CAMERA'}</span>
                  </div>
                  {img ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={img.url} alt={`${side} of the note`} className="w-full aspect-[16/9] object-contain rounded-xl bg-black/40" />
                  ) : (
                    <div className="w-full aspect-[16/9] rounded-xl bg-black/40 flex items-center justify-center text-text-muted text-sm">Missing</div>
                  )}
                  <button
                    onClick={() => setRetakeSide(side)}
                    className="absolute top-9 right-3.5 w-8 h-8 rounded-full bg-black/60 text-cyan text-sm"
                    title={`Retake ${sideLabel(side)}`}
                  >
                    ↻
                  </button>
                </div>
              );
            })}
          </div>
          {/* Manual Enhance switch: OFF (default) = the original photos are checked */}
          <Glass className="flex items-center justify-between gap-3">
            <div>
              <div className="font-medium">Enhance photos</div>
              <div className="text-xs text-text-secondary">
                {s.enhance ? 'ON: the enhanced photos are checked' : 'OFF: the original photos are checked'}
              </div>
            </div>
            <button
              role="switch"
              aria-checked={s.enhance}
              disabled={!(s.front && s.back) || s.busy}
              onClick={() => void setEnhance(!s.enhance)}
              className={`w-12 h-7 rounded-full p-1 transition disabled:opacity-40 ${s.enhance ? 'bg-cyan' : 'bg-white/15'}`}
            >
              <span className={`block w-5 h-5 rounded-full bg-white transition ${s.enhance ? 'translate-x-5' : ''}`} />
            </button>
          </Glass>
          <Glass>
            <div className="label-small mb-2.5">PIPELINE</div>
            <div className="flex flex-wrap gap-2">
              {CHECKS.map((c) => (
                <span key={c} className="px-2.5 py-1 rounded-full border border-cyan/30 bg-cyan/5 text-cyan text-xs font-semibold">
                  {c}
                </span>
              ))}
            </div>
          </Glass>
          {s.busy && <p className="text-sm text-cyan text-center">{s.busyMessage}</p>}
          <NeonButton tone="emerald" disabled={!(s.front && s.back) || s.busy} onClick={analyze}>
            ANALYZE BANKNOTE
          </NeonButton>
        </div>
      )}

      {s.error && (
        <Glass className="mt-4 border-crimson/40 text-sm text-crimson flex justify-between gap-3">
          <span>{s.error}</span>
          <button onClick={clearError} className="text-text-secondary">✕</button>
        </Glass>
      )}

      {/* Retake sheet: camera or gallery */}
      {retakeSide && (
        <div className="fixed inset-0 z-40 bg-black/60 flex items-end sm:items-center justify-center" onClick={() => setRetakeSide(null)}>
          <div className="glass w-full max-w-md p-5 flex flex-col gap-3 m-0 sm:m-4 rounded-b-none sm:rounded-b-[20px]" onClick={(e) => e.stopPropagation()}>
            <div className="label-small text-center">RETAKE {sideLabel(retakeSide)}</div>
            <NeonButton
              onClick={() => {
                const side = retakeSide;
                setRetakeSide(null);
                open(side, 'camera');
              }}
            >
              SCAN WITH CAMERA
            </NeonButton>
            <GhostButton
              onClick={() => {
                const side = retakeSide;
                setRetakeSide(null);
                open(side, 'gallery');
              }}
            >
              Upload from gallery
            </GhostButton>
          </div>
        </div>
      )}

      {toCrop && (
        <CropModal
          file={toCrop.file}
          title={`CROP ${sideLabel(toCrop.side)}`}
          onCancel={() => setToCrop(null)}
          onDone={(blob) => {
            const { side, source } = toCrop;
            setToCrop(null);
            void capture(side, blob, source);
          }}
        />
      )}

      {/* Wrong side / not a note pop-up */}
      {s.sideError && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-6">
          <div
            className={`glass max-w-md w-full p-6 text-center border ${
              s.sideError.notBanknote ? 'border-crimson/60' : 'border-amber/60'
            }`}
          >
            <div className={`text-4xl ${s.sideError.notBanknote ? 'text-crimson' : 'text-amber'}`}>
              {s.sideError.notBanknote ? '⊘' : '⇆'}
            </div>
            <div className={`mt-3 font-bold tracking-[0.15em] ${s.sideError.notBanknote ? 'text-crimson' : 'text-amber'}`}>
              {s.sideError.title}
            </div>
            <p className="mt-3 text-text-secondary">{s.sideError.english}</p>
            <NeonButton tone="amber" className="mt-6" onClick={clearError}>
              OK
            </NeonButton>
          </div>
        </div>
      )}
    </div>
  );
}

function CaptureStepView({
  side,
  busy,
  busyMessage,
  onScan,
  onGallery,
  onBackToFront,
  onSkipBack,
}: {
  side: NoteSide;
  busy: boolean;
  busyMessage: string | null;
  onScan: (s: NoteSide) => void;
  onGallery: (s: NoteSide) => void;
  onBackToFront?: () => void;
  onSkipBack?: () => void;
}) {
  const label = sideLabel(side);
  return (
    <div className="flex flex-col gap-4">
      <Glass>
        <div className="label-small text-cyan">STEP {side === 'front' ? 1 : 2} / 2</div>
        <h2 className="text-lg font-semibold mt-1">Align {label} of Pakistani Note within frame</h2>
        <p className="text-sm text-text-secondary mt-1">
          Place the note flat on a contrasting surface in good light. Take the photo, then crop it so only the note
          is inside.
        </p>
      </Glass>
      {/* Scanner frame (ScannerHud): tap to scan */}
      <button
        onClick={() => !busy && onScan(side)}
        className="relative w-full aspect-[16/9] rounded-3xl border border-cyan/20 bg-black/30 overflow-hidden group"
      >
        {['top-3 left-3 border-t-2 border-l-2', 'top-3 right-3 border-t-2 border-r-2', 'bottom-3 left-3 border-b-2 border-l-2', 'bottom-3 right-3 border-b-2 border-r-2'].map(
          (c) => (
            <span key={c} className={`absolute w-8 h-8 border-cyan rounded-sm ${c}`} />
          ),
        )}
        <span className="absolute inset-x-6 h-0.5 bg-cyan/70 shadow-[0_0_12px_#00e5ff] animate-[sweep_2.4s_ease-in-out_infinite]" />
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-2">
          <span className="text-cyan text-3xl">⌖</span>
          <span className="text-sm font-semibold tracking-[0.2em] text-cyan">
            {busy ? busyMessage ?? 'Working…' : `TAP TO SCAN ${label}`}
          </span>
          <span className="text-[10px] tracking-[0.2em] text-text-muted">WHOLE NOTE IN FRAME</span>
        </span>
      </button>
      <NeonButton disabled={busy} onClick={() => onScan(side)}>
        SCAN {label}
      </NeonButton>
      <GhostButton disabled={busy} onClick={() => onGallery(side)}>
        Upload from gallery
      </GhostButton>
      {(onBackToFront || onSkipBack) && (
        <div className="flex justify-between text-sm">
          {onBackToFront ? (
            <button onClick={onBackToFront} className="text-text-secondary hover:text-text-primary">
              ← Back
            </button>
          ) : (
            <span />
          )}
          {onSkipBack && (
            <button onClick={onSkipBack} className="text-text-secondary hover:text-text-primary">
              Analyze front only
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Captured FRONT turning over (FlipPrompt). */
function FlipCard({ url }: { url: string }) {
  return (
    <div className="mx-auto w-64 aspect-[16/9] [perspective:800px]">
      <div className="relative w-full h-full animate-[flip_3s_ease-in-out_infinite] [transform-style:preserve-3d]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt="Front captured" className="absolute inset-0 w-full h-full object-cover rounded-xl [backface-visibility:hidden]" />
        <span className="absolute top-1.5 left-1.5 text-[10px] px-1.5 rounded bg-emerald/80 text-onyx-deep font-bold [backface-visibility:hidden]">FRONT ✓</span>
        <div className="absolute inset-0 rounded-xl bg-surface-high border border-cyan/40 flex items-center justify-center text-cyan font-bold [transform:rotateY(180deg)] [backface-visibility:hidden]">
          BACK ?
        </div>
      </div>
    </div>
  );
}
