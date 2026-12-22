'use client';

import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Tone = 'cyan' | 'emerald' | 'crimson' | 'amber' | 'violet';
const toneClass: Record<Tone, string> = {
  cyan: 'bg-cyan text-onyx-deep shadow-[0_0_24px_rgb(0_229_255/0.35)]',
  emerald: 'bg-emerald text-onyx-deep shadow-[0_0_24px_rgb(0_230_118/0.35)]',
  crimson: 'bg-crimson text-white shadow-[0_0_24px_rgb(255_23_68/0.35)]',
  amber: 'bg-amber text-onyx-deep shadow-[0_0_24px_rgb(255_171_0/0.35)]',
  violet: 'bg-violet text-white shadow-[0_0_24px_rgb(124_77_255/0.35)]',
};

/** Filled glowing button (NeonButton in the app). */
export function NeonButton({
  tone = 'cyan',
  icon,
  children,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; icon?: ReactNode }) {
  return (
    <button
      {...rest}
      className={`w-full h-14 rounded-2xl font-bold tracking-[0.15em] text-sm flex items-center justify-center gap-2 transition active:scale-[0.98] disabled:opacity-40 disabled:shadow-none disabled:cursor-not-allowed ${toneClass[tone]} ${className}`}
    >
      {icon}
      {children}
    </button>
  );
}

/** Outlined button (GhostButton in the app). */
export function GhostButton({
  icon,
  children,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: ReactNode }) {
  return (
    <button
      {...rest}
      className={`w-full h-12 rounded-2xl border border-white/15 text-text-secondary hover:text-text-primary hover:border-white/30 text-sm font-medium flex items-center justify-center gap-2 transition disabled:opacity-40 ${className}`}
    >
      {icon}
      {children}
    </button>
  );
}

/** Frosted glass card (GlassContainer in the app). */
export function Glass({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`glass p-4 ${className}`}>{children}</div>;
}

export function SectionHeader({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between mt-6 mb-2.5">
      <div className="label-small">{title}</div>
      {right}
    </div>
  );
}
