/**
 * App state shared by the screens (port of capture_controller.dart and
 * verification_controller.dart). Kept in a module so it survives page changes.
 */
'use client';

import { useSyncExternalStore } from 'react';
import { VerificationEngine } from '@/lib/core/engine';
import { MicroprintModel, type VerificationResultModel } from '@/lib/core/models';
import { SideError } from '@/lib/core/capture';
import type { SideCheck } from '@/lib/core/side';
import { analyzeBanknote, checkSide, forget, readMicroprint } from '@/lib/pipeline/pipeline';
import { analyzeCloseUp, CLOSE_UP_SHARP_VARIANCE } from '@/lib/pipeline/image';
import { enhancePhoto } from '@/lib/pipeline/enhance';
import { saveScanQuietly } from '@/lib/history/historyDb';

export type NoteSide = 'front' | 'back';
export type CaptureStep = 'front' | 'flip' | 'back' | 'review';
export type CaptureSource = 'camera' | 'gallery';

export interface CapturedImage {
  key: string;
  blob: Blob;
  url: string;
  side: NoteSide;
  source: CaptureSource;
  capturedAt: Date;
  denomination: number | null;
  enhanced?: { key: string; blob: Blob; url: string };
}

export type VerificationStatus = 'idle' | 'analyzing' | 'completed' | 'rejected' | 'failed';

export interface AppState {
  front: CapturedImage | null;
  back: CapturedImage | null;
  step: CaptureStep;
  busy: boolean;
  busyMessage: string | null;
  sideError: SideError | null;
  error: string | null;
  enhance: boolean;
  status: VerificationStatus;
  result: VerificationResultModel | null;
  verifyError: string | null;
  /** Photos that were analysed (enhanced copies when Enhance was on). */
  analysedFront: CapturedImage | null;
  analysedBack: CapturedImage | null;
}

const initial: AppState = {
  front: null,
  back: null,
  step: 'front',
  busy: false,
  busyMessage: null,
  sideError: null,
  error: null,
  enhance: false,
  status: 'idle',
  result: null,
  verifyError: null,
  analysedFront: null,
  analysedBack: null,
};

let state: AppState = initial;
const listeners = new Set<() => void>();
const set = (patch: Partial<AppState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export function useAppState(): AppState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => initial,
  );
}
export const getState = () => state;

export const engine = new VerificationEngine();
let seq = 0;

/** The photo shown and analysed: the enhanced copy when Enhance is on. */
export function chosen(img: CapturedImage | null, enhance: boolean): CapturedImage | null {
  if (!img) return null;
  if (!enhance || !img.enhanced) return img;
  return { ...img, key: img.enhanced.key, blob: img.enhanced.blob, url: img.enhanced.url };
}

function sideProblem(expected: NoteSide, check: SideCheck): SideError | null {
  const got = check.side;
  if (expected === 'front' && got === 'back') return SideError.backOnFront;
  if (expected === 'back' && got === 'front') return state.front ? SideError.sameSideTwice : SideError.frontOnBack;
  const frontDenom = state.front?.denomination ?? null;
  const monument = check.monumentDenomination;
  if (expected === 'back' && frontDenom !== null && monument !== null && monument !== frontDenom) {
    return SideError.wrongNote({ found: monument, scanning: frontDenom });
  }
  return null;
}

function release(img: CapturedImage | null) {
  if (!img) return;
  URL.revokeObjectURL(img.url);
  if (img.enhanced) URL.revokeObjectURL(img.enhanced.url);
  forget([img.key, ...(img.enhanced ? [img.enhanced.key] : [])]);
}

/** A photo was taken / picked (already cropped) for [side]: check it and store it. */
export async function capture(side: NoteSide, blob: Blob, source: CaptureSource): Promise<void> {
  if (state.busy) return;
  set({ busy: true, busyMessage: 'Checking side…', error: null, sideError: null });
  const key = `img_${Date.now()}_${seq++}`;
  try {
    let check: SideCheck | null = null;
    try {
      check = await checkSide({ key, blob });
    } catch (e) {
      console.warn('Side check failed', e); // never block capture because of the check itself
    }
    if (check && !check.looksLikeNote) {
      forget([key]);
      set({ busy: false, busyMessage: null, sideError: SideError.notABanknote });
      return;
    }
    const problem = check ? sideProblem(side, check) : null;
    if (problem) {
      forget([key]);
      set({ busy: false, busyMessage: null, sideError: problem });
      return;
    }
    const image: CapturedImage = {
      key,
      blob,
      url: URL.createObjectURL(blob),
      side,
      source,
      capturedAt: new Date(),
      denomination: check ? (side === 'front' ? check.noteDenomination : check.monumentDenomination) : null,
    };
    const wasReviewing = state.step === 'review';
    if (side === 'front') {
      release(state.front);
      set({
        front: image,
        enhance: false,
        busy: false,
        busyMessage: null,
        step: wasReviewing || state.back ? 'review' : 'flip',
      });
    } else {
      release(state.back);
      set({ back: image, enhance: false, busy: false, busyMessage: null, step: 'review' });
    }
  } catch (e) {
    set({ busy: false, busyMessage: null, error: `Capture failed: ${String(e)}` });
  }
}

/** Manual Enhance switch: OFF = originals (default); ON = enhanced copies made now. */
export async function setEnhance(on: boolean): Promise<void> {
  if (state.busy) return;
  if (!on) return set({ enhance: false });
  set({ busy: true, busyMessage: 'Enhancing…' });
  try {
    const make = async (img: CapturedImage | null) => {
      if (!img || img.enhanced) return img;
      const blob = await enhancePhoto(img.blob);
      return { ...img, enhanced: { key: `${img.key}_enh`, blob, url: URL.createObjectURL(blob) } };
    };
    const [front, back] = await Promise.all([make(state.front), make(state.back)]);
    set({ front, back, enhance: true, busy: false, busyMessage: null });
  } catch {
    set({ enhance: false, busy: false, busyMessage: null, error: 'Could not enhance the photo. The original is used.' });
  }
}

export const confirmFlip = () => set({ step: 'back' });
export const goToStep = (step: CaptureStep) => set({ step });
export const clearError = () => set({ error: null, sideError: null });

/** Wipes the photos and the result and returns to the FRONT step. */
export function reset() {
  release(state.front);
  release(state.back);
  state = { ...initial };
  listeners.forEach((l) => l());
}

let run = 0;

/** Checks the note from the chosen photos (front only gives INCOMPLETE). */
export async function verify(): Promise<void> {
  const myRun = ++run;
  const front = chosen(state.front, state.enhance);
  const back = chosen(state.back, state.enhance);
  set({ status: 'analyzing', result: null, verifyError: null, analysedFront: front, analysedBack: back });
  try {
    let result: VerificationResultModel;
    if (!front || !back) {
      result = engine.incomplete({ hasFront: front !== null });
    } else {
      const analysis = await analyzeBanknote({ key: front.key, blob: front.blob }, { key: back.key, blob: back.blob });
      result = engine.evaluate(analysis, { source: 'device' });
    }
    if (myRun !== run) return;
    if (result.verdict === 'notBanknote') {
      set({ status: 'rejected', result });
      return;
    }
    await saveScanQuietly(result);
    if (myRun !== run) return;
    set({ status: 'completed', result });
  } catch (e) {
    if (myRun !== run) return;
    set({ status: 'failed', verifyError: String((e as Error)?.message ?? e) });
  }
}

/** Clears the verification result. */
export function resetVerification() {
  run++;
  set({ status: 'idle', result: null, verifyError: null });
}

/**
 * Close-up photo of the Rs 5,000 microprint: checks sharpness first, then reads the
 * microprint and re-runs the rules with the better reading. Returns 'blurry' when the
 * photo is not sharp and [force] is false.
 */
export async function applyMicroprintCloseUp(blob: Blob, force = false): Promise<'ok' | 'blurry'> {
  const current = state.result;
  const analysis = current?.analysis;
  const denom = analysis?.front?.denomination;
  if (!current || !analysis || denom == null) return 'ok';
  const q = await analyzeCloseUp(blob);
  if (q.sharpness < CLOSE_UP_SHARP_VARIANCE && !force) return 'blurry';
  const closeUp: MicroprintModel = await readMicroprint(denom, [q.band], 'close-up');
  const scan = analysis.microprint;
  const better =
    !scan || closeUp.conflicting !== null || closeUp.occurrences >= scan.occurrences ? closeUp : scan;
  const updated = engine.evaluate(analysis.withMicroprint(better), { source: current.source });
  set({ result: updated, status: 'completed' });
  return 'ok';
}
