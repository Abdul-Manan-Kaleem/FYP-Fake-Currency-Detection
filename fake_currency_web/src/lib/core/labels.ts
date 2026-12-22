/**
 * Label helpers of the monument (back) and portrait (front) classifiers,
 * without any model runtime. Port of the pure parts of
 * data/on_device/monument_classifier.dart and portrait_classifier.dart.
 */
import { clamp } from './dartCompat';

/** The monument printed on the back of each Pakistani note. */
export abstract class Monuments {
  /** Denomination in rupees -> name of the building on its back. */
  static readonly byDenomination: Readonly<Record<number, string>> = {
    10: 'Bab-e-Khyber',
    20: 'Mohenjo-daro',
    50: 'K2',
    100: 'Ziarat Residency',
    500: 'Badshahi Mosque',
    1000: 'Islamia College Peshawar',
    5000: 'Faisal Mosque',
  };

  /** Class names the model must use ('invalid' = not a monument from any note). */
  static readonly classNames: readonly string[] = [
    'monument_10',
    'monument_20',
    'monument_50',
    'monument_100',
    'monument_500',
    'monument_1000',
    'monument_5000',
    'invalid',
  ];

  /** 'monument_100' -> 100; 'invalid' or anything else -> null. */
  static denominationOf(label: string): number | null {
    const m = /^monument_(\d+)$/.exec(label.trim());
    const v = m === null ? null : parseInt(m[1], 10);
    return v !== null && Object.prototype.hasOwnProperty.call(Monuments.byDenomination, v) ? v : null;
  }

  /** Parses Teachable Machine's labels.txt ("0 monument_10" per line) or a plain list. */
  static parseLabels(text: string): string[] {
    const out: string[] = [];
    for (const line of text.split(/\r?\n/)) {
      if (line.trim().length > 0) out.push(line.trim().replace(/^\d+\s+/, ''));
    }
    return out;
  }
}

/** One prediction from the monument model. */
export class MonumentPrediction {
  /** Winning class name, e.g. 'monument_100' or 'invalid'. */
  readonly label: string;
  /** Probability of the winning class, 0 to 1. */
  readonly confidence: number;
  /** Probability of every class, keyed by class name. */
  readonly probabilities: Readonly<Record<string, number>>;

  constructor(o: { label: string; confidence: number; probabilities: Readonly<Record<string, number>> }) {
    this.label = o.label;
    this.confidence = o.confidence;
    this.probabilities = o.probabilities;
  }

  /** Denomination of the winning class, or null for 'invalid'. */
  get denomination(): number | null {
    return Monuments.denominationOf(this.label);
  }
}

const _portraitValues: ReadonlySet<number> = new Set([10, 20, 50, 100, 500, 1000, 5000]);

/** Labels of the portrait model. */
export abstract class Portraits {
  /** Class names the model must use ('invalid' = not the front of a note). */
  static readonly classNames: readonly string[] = [
    'portrait_10',
    'portrait_20',
    'portrait_50',
    'portrait_100',
    'portrait_500',
    'portrait_1000',
    'portrait_5000',
    'invalid',
  ];

  /** 'portrait_100' -> 100; 'invalid' or anything else -> null. */
  static denominationOf(label: string): number | null {
    const m = /^portrait_(\d+)$/.exec(label.trim());
    const v = m === null ? null : parseInt(m[1], 10);
    return v !== null && _portraitValues.has(v) ? v : null;
  }
}

/** One prediction from the portrait model (design or face model). */
export class PortraitPrediction {
  /** Winning class name, e.g. 'portrait_100', 'invalid', 'genuine' or 'tampered'. */
  readonly label: string;
  /** Probability (or calibrated confidence) of the winning class, 0 to 1. */
  readonly confidence: number;
  /** Probability of every class, keyed by class name. */
  readonly probabilities: Readonly<Record<string, number>>;

  constructor(o: { label: string; confidence: number; probabilities: Readonly<Record<string, number>> }) {
    this.label = o.label;
    this.confidence = o.confidence;
    this.probabilities = o.probabilities;
  }

  /** Denomination of the winning class, or null for 'invalid'. */
  get denomination(): number | null {
    return Portraits.denominationOf(this.label);
  }

  /** Face-level model only: true when the label is 'genuine'. */
  get isGenuine(): boolean {
    return this.label === 'genuine';
  }
}

/** Probability per label (Dart `{for (i) labels[i]: probs[i]}`). */
function probabilityMap(probs: readonly number[], labels: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; i < labels.length; i++) out[labels[i]] = probs[i];
  return out;
}

/**
 * Highest-probability class (first one wins ties), confidence clamped to
 * 0..1. Same rule as MonumentClassifier.classify / PortraitClassifier.classify
 * (step 4). [probs] and [labels] must have the same length (>= 1).
 */
export function argmaxPrediction(probs: readonly number[], labels: readonly string[]): PortraitPrediction {
  const n = labels.length;
  let best = 0;
  for (let i = 1; i < n; i++) {
    if (probs[i] > probs[best]) best = i;
  }
  return new PortraitPrediction({
    label: labels[best],
    confidence: clamp(probs[best], 0.0, 1.0),
    probabilities: probabilityMap(probs, labels),
  });
}

/** Same as [argmaxPrediction] but typed as a MonumentPrediction. */
export function argmaxMonumentPrediction(probs: readonly number[], labels: readonly string[]): MonumentPrediction {
  const p = argmaxPrediction(probs, labels);
  return new MonumentPrediction({ label: p.label, confidence: p.confidence, probabilities: p.probabilities });
}

/**
 * Face-model rule of PortraitClassifier.classify. With a calibrated
 * [tamperedThreshold] and labels [x, 'tampered']: 'tampered' when
 * P(tampered) >= threshold (confidence = P(tampered)); otherwise 'genuine'
 * with confidence falling from 1.0 (P = 0) to 0.6 (right at the threshold).
 * Without a threshold (or another label layout) it falls back to the plain
 * argmax rule, exactly like the Dart code.
 */
export function faceLabelFromProbs(
  probs: readonly number[],
  labels: readonly string[],
  tamperedThreshold?: number | null,
): PortraitPrediction {
  const thr = tamperedThreshold ?? null;
  const n = labels.length;
  if (thr !== null && n === 2 && labels[1] === 'tampered') {
    const pt = clamp(probs[1], 0.0, 1.0);
    const isTampered = pt >= thr;
    return new PortraitPrediction({
      label: isTampered ? 'tampered' : 'genuine',
      confidence: isTampered ? pt : 0.6 + (0.4 * (thr - pt)) / thr,
      probabilities: probabilityMap(probs, labels),
    });
  }
  return argmaxPrediction(probs, labels);
}

/** Denominations a model knows, from its labels (Dart `knownDenominations`). */
export function knownMonumentDenominations(labels: readonly string[]): number[] {
  const out: number[] = [];
  for (const l of labels) {
    const d = Monuments.denominationOf(l);
    if (d !== null) out.push(d);
  }
  return out;
}

/** Denominations a portrait model knows, from its labels. */
export function knownPortraitDenominations(labels: readonly string[]): number[] {
  const out: number[] = [];
  for (const l of labels) {
    const d = Portraits.denominationOf(l);
    if (d !== null) out.push(d);
  }
  return out;
}
