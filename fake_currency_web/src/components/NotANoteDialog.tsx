'use client';

/** "Not a note" dialog (port of not_a_note_dialog.dart). Closes only with RETAKE SCAN. */
import { PartialNoteDetector } from '@/lib/core/presence';
import { NeonButton } from './ui';

const TITLE: Record<string, string> = { paper: 'NOT A PROPER IMAGE', partial: 'INCOMPLETE NOTE IMAGE' };
const SUBTITLE: Record<string, string> = { paper: 'PAPER / A4 PAGE DETECTED', partial: 'HALF / PARTIAL NOTE DETECTED' };
const BODY: Record<string, string> = {
  paper:
    'You scanned a sheet of paper (an A4 page, printout or photocopy), not a real banknote. Paper images cannot be verified.',
  partial:
    'Only part of the note is in the image. The app checks the whole note, so a half or cut-off note cannot be verified.',
};

export function NotANoteDialog({
  kind,
  messages,
  onRetake,
}: {
  kind: string | null;
  messages: readonly string[];
  onRetake: () => void;
}) {
  // First message repeats the body; the rest are reasons or "what to do" steps.
  const rest = messages.slice(1);
  const guide = new Set<string>(PartialNoteDetector.guidance);
  const reasons = rest.filter((m) => !guide.has(m));
  const steps = rest.filter((m) => guide.has(m));
  const k = kind ?? '';
  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-6">
      <div className="glass max-w-md w-full p-6 text-center border border-crimson/60 shadow-[0_0_40px_rgb(255_23_68/0.25)]">
        <div className="text-5xl text-crimson">⊘</div>
        <div className="mt-3 font-bold tracking-[0.15em] text-crimson">{TITLE[k] ?? 'FAKE NOTE'}</div>
        <div className="mt-1 text-xs tracking-[0.15em] text-amber font-semibold">{SUBTITLE[k] ?? 'NO SECURITY FEATURE FOUND'}</div>
        <p className="mt-3 text-text-primary">{BODY[k] ?? 'The uploaded image is not of Pakistani currency.'}</p>
        {reasons.length > 0 && (
          <div className="mt-3 space-y-1">
            {reasons.map((r) => (
              <p key={r} className="text-xs text-text-muted">
                {r}
              </p>
            ))}
          </div>
        )}
        {steps.length > 0 && (
          <div className="mt-4 text-left rounded-xl border border-white/10 bg-white/5 p-3">
            {steps.map((st, i) => (
              <p key={st} className={i === 0 ? 'text-sm font-semibold mb-1' : 'text-xs text-text-secondary'}>
                {st}
              </p>
            ))}
          </div>
        )}
        <NeonButton tone="crimson" className="mt-6" onClick={onRetake}>
          RETAKE SCAN
        </NeonButton>
      </div>
    </div>
  );
}
