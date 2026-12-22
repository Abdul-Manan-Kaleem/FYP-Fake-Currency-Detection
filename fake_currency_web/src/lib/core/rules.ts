/**
 * Fixed facts about Pakistani banknotes and the scoring numbers.
 *
 * The rule engine (VerificationEngine) reads these tables to decide what a
 * genuine note of each value should show. Change numbers here, not there.
 * Port of lib/features/verification/domain/currency_rules.dart.
 */

/** Which kind of mark a note carries next to its value: none, lines or dots. */
export type DenominationMark = 'none' | 'lines' | 'dots';
export const DenominationMarkValues = ['none', 'lines', 'dots'] as const;

/**
 * MobileNetV3-Small genuine/fake classifier (Rs 10-1,000). Switched off for
 * now: it does not run and its row is not shown.
 */
export const kSmallCnnEnabled: boolean = false;

/** What a genuine note of one value must show. */
export class DenominationSpec {
  /** Note value in rupees (10, 20, ... 5000). */
  readonly value: number;
  /** Number of security lines on the note (0 = none). */
  readonly lines: number;
  /** Number of security dots on the note (0 = none). */
  readonly dots: number;
  /** Rs 10, 20 and 50 carry no security thread. */
  readonly hasThread: boolean;

  constructor(
    value: number,
    opts: { lines?: number; dots?: number; hasThread?: boolean } = {},
  ) {
    this.value = value;
    this.lines = opts.lines ?? 0;
    this.dots = opts.dots ?? 0;
    this.hasThread = opts.hasThread ?? true;
  }

  /** Whether this note uses dots, lines or neither. Dots win if both are set. */
  get mark(): DenominationMark {
    return this.dots > 0 ? 'dots' : this.lines > 0 ? 'lines' : 'none';
  }

  /** How many individual lines/dots the note carries. */
  get markCount(): number {
    return this.dots > 0 ? this.dots : this.lines;
  }
}

/** Looks up [key] in a numeric-keyed record; null/undefined keys give undefined. */
function lookup<T>(map: Readonly<Record<number, T>>, key: number | null | undefined): T | undefined {
  if (key === null || key === undefined) return undefined;
  return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
}

/** The rule tables: what each Pakistani note should show. */
export abstract class CurrencyRules {
  /** Expected marks per note value. */
  static readonly denominations: Readonly<Record<number, DenominationSpec>> = {
    10: new DenominationSpec(10, { hasThread: false }),
    20: new DenominationSpec(20, { lines: 1, hasThread: false }),
    50: new DenominationSpec(50, { lines: 2, hasThread: false }),
    100: new DenominationSpec(100, { lines: 3 }),
    500: new DenominationSpec(500, { dots: 1 }),
    1000: new DenominationSpec(1000, { dots: 2 }),
    5000: new DenominationSpec(5000, { dots: 3 }),
  };

  /** Notes that carry a thread have exactly one. Never 2 or 3. */
  static readonly securityThreads = 1;

  /** A class that never produced a box but still scored this high counts as "faintly seen". */
  static readonly faintDetectionScore = 0.1;

  /** SBP seals expected on the front of a note. */
  static readonly frontSbpSeals = 1;

  /** SBP seals expected on the back of a note. */
  static readonly backSbpSeals = 3;

  /** Serial number areas expected on the front (the note prints two). */
  static readonly frontSerialRegions = 2;

  /** Detections below this confidence never silently count as confirmed. */
  static readonly minDetectionConfidence = 0.5;

  /** Earliest believable printed year (Pakistan's independence year). */
  static readonly earliestPrintedYear = 1947;

  /** Notes whose border microprint is checked. For now Rs 5,000 only. */
  static readonly microprintDenominations: ReadonlySet<number> = new Set([5000]);

  /** Repeats needed to count as microprint rather than one corner numeral. */
  static readonly microprintMinOccurrences = 3;

  /** True when this note value has its microprint checked. */
  static hasMicroprint(value: number | null | undefined): boolean {
    return value !== null && value !== undefined && CurrencyRules.microprintDenominations.has(value);
  }

  /** Monument printed on the back of each note. */
  static readonly monuments: Readonly<Record<number, string>> = {
    10: 'Bab-e-Khyber',
    20: 'Mohenjo-daro',
    50: 'K2',
    100: 'Ziarat Residency',
    500: 'Badshahi Mosque',
    1000: 'Islamia College Peshawar',
    5000: 'Faisal Mosque',
  };

  /** Monument predictions below this never fail a note. */
  static readonly monumentMinConfidence = 0.6;

  /** Quaid-e-Azam portrait predictions below this never fail a note. */
  static readonly portraitMinConfidence = 0.6;

  /** True when this value is one of the seven supported notes. */
  static isSupported(value: number | null | undefined): boolean {
    return lookup(CurrencyRules.denominations, value) !== undefined;
  }

  /** Spec for [value] (Dart `denominations[value]`), or undefined. */
  static specFor(value: number | null | undefined): DenominationSpec | undefined {
    return lookup(CurrencyRules.denominations, value);
  }

  /** Monument name for [value] (Dart `monuments[value]`), or undefined. */
  static monumentFor(value: number | null | undefined): string | undefined {
    return lookup(CurrencyRules.monuments, value);
  }
}

/** Weighted contribution of each feature to the authenticity score (points out of 100). */
export abstract class ScoreWeights {
  /** Note value read correctly. */
  static readonly denomination = 20;
  /** Two front serial numbers read and matching. */
  static readonly serialNumber = 25;
  /** SBP seals found in the right numbers. */
  static readonly sbpSeals = 15;
  /** Correct security lines / dots for this note value. */
  static readonly linesDots = 15;
  /** Security thread present (where the note should have one). */
  static readonly securityThread = 10;
  /** A valid printed year. */
  static readonly printedYear = 5;
  /** Surface looks consistent (no strong anomaly). */
  static readonly surfaceAnomaly = 10;
  /** Rs 5,000 genuine/counterfeit classifier says genuine. */
  static readonly counterfeitCnn = 10;
  /** MobileNetV3-Small genuine/fake check for Rs 10-1,000 (see kSmallCnnEnabled). */
  static readonly smallCnn = 10;
  /** Border microprint repeats the right value. */
  static readonly microprint = 5;
  /** Back-side monument. A confident mismatch also overrides the verdict to FAKE. */
  static readonly monument = 20;
  /** Front-side Quaid-e-Azam portrait. A confident mismatch overrides the verdict to FAKE. */
  static readonly portrait = 10;
  /** Multiplier applied when a core requirement (serial or denomination) fails. */
  static readonly criticalPenalty = 0.45;
  /** Highest percentage allowed after a critical failure (just under 40). */
  static readonly criticalCap = 39;
  /** Multiplier applied per failed non-critical feature. */
  static readonly featurePenalty = 0.7;
  /** Highest percentage allowed after a feature failure (just under 85). */
  static readonly featureCap = 84;
}

/** Formats a rupee amount with thousands commas, e.g. 5000 -> "Rs 5,000". */
export function formatRupees(value: number): string {
  const s = String(value);
  let buf = '';
  for (let i = 0; i < s.length; i++) {
    // Put a comma before every group of three digits (counted from the end).
    if (i > 0 && (s.length - i) % 3 === 0) buf += ',';
    buf += s[i];
  }
  return `Rs ${buf}`;
}
