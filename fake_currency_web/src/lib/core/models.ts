/**
 * Data models of the verification feature: raw detector output
 * (NoteAnalysisModel), per-feature checks, the confidence score and the final
 * result. Every model can be read from / written to JSON with the SAME
 * snake_case keys as the Flutter app (history and API compatible).
 *
 * Port of lib/features/verification/data/models/*.dart.
 */
import {
  type JsonMap,
  asListOrNull,
  asNum,
  asString,
  asStringOrNull,
  byName,
  dartToString,
  intTryParse,
  isMap,
} from './dartCompat';

// ---------------------------------------------------------------------------
// JSON helpers (note_analysis_model.dart)
// ---------------------------------------------------------------------------

/** Reads [v] as a double. Returns [fallback] if it is not a number. */
function _d(v: unknown, fallback = 0): number {
  return typeof v === 'number' ? v : fallback;
}

/** Reads [v] as an int. Accepts numbers and number text; otherwise null. */
function _i(v: unknown): number | null {
  if (typeof v === 'number') return Math.trunc(v);
  return intTryParse(v === null || v === undefined ? '' : String(v));
}

/** Finds an enum value by its name. Returns [fallback] if the name is unknown. */
function _enumByName<T extends string>(values: readonly T[], name: unknown, fallback: T): T {
  const found = values.find((e) => e === name);
  return found === undefined ? fallback : found;
}

// ===========================================================================
// confidence_score_model.dart
// ===========================================================================

/** Which score range the percentage falls in. `inconclusive` means no usable score. */
export type ScoreBand = 'authentic' | 'counterfeit' | 'inconclusive';
export const ScoreBandValues = ['authentic', 'counterfeit', 'inconclusive'] as const;

/** Why the raw score was reduced, if it was. */
export type PenaltyType = 'none' | 'criticalFailure' | 'featureFailure';
export const PenaltyTypeValues = ['none', 'criticalFailure', 'featureFailure'] as const;

/** The final confidence score plus how it was worked out. */
export class ConfidenceScoreModel {
  /** Final, displayed authenticity confidence (0-100). */
  readonly percentage: number;
  /** Weighted sum of all feature scores before penalties (0-100). */
  readonly rawScore: number;
  /** Score range the final percentage belongs to. */
  readonly band: ScoreBand;
  /** Which penalty (if any) lowered the raw score. */
  readonly penalty: PenaltyType;
  /** Short text explaining the penalty. Null when there was no penalty. */
  readonly penaltyReason: string | null;

  constructor(o: {
    percentage: number;
    rawScore: number;
    band: ScoreBand;
    penalty?: PenaltyType;
    penaltyReason?: string | null;
  }) {
    this.percentage = o.percentage;
    this.rawScore = o.rawScore;
    this.band = o.band;
    this.penalty = o.penalty ?? 'none';
    this.penaltyReason = o.penaltyReason ?? null;
  }

  /** A "no score" value: 0%, inconclusive band, no penalty. */
  static inconclusive(): ConfidenceScoreModel {
    return new ConfidenceScoreModel({ percentage: 0, rawScore: 0, band: 'inconclusive' });
  }

  /** 85 and above = authentic, anything lower = counterfeit. */
  static bandFor(percentage: number): ScoreBand {
    return percentage >= 85 ? 'authentic' : 'counterfeit';
  }

  /** Rebuilds the score from saved JSON. */
  static fromJson(json: JsonMap): ConfidenceScoreModel {
    return new ConfidenceScoreModel({
      percentage: Math.trunc(asNum(json['percentage'], 'percentage')),
      rawScore: asNum(json['raw_score'], 'raw_score'),
      band: byName(ScoreBandValues, asString(json['band'], 'band')),
      // Older saved data may have no penalty field, so default to 'none'.
      penalty: byName(PenaltyTypeValues, asStringOrNull(json['penalty'], 'penalty') ?? 'none'),
      penaltyReason: asStringOrNull(json['penalty_reason'], 'penalty_reason'),
    });
  }

  /** Converts the score to JSON (enums are stored by name). */
  toJson(): JsonMap {
    return {
      percentage: this.percentage,
      raw_score: this.rawScore,
      band: this.band,
      penalty: this.penalty,
      penalty_reason: this.penaltyReason,
    };
  }
}

// ===========================================================================
// feature_check_model.dart
// ===========================================================================

/** Which security check a FeatureCheckModel is about. */
export type FeatureCheckId =
  | 'denomination'
  | 'serialNumber'
  | 'sbpSeals'
  | 'linesDots'
  | 'securityThread'
  | 'printedYear'
  | 'surfaceAnomaly'
  | 'counterfeitCnn'
  | 'smallCnn'
  | 'microprint'
  | 'monument'
  | 'portrait';
export const FeatureCheckIdValues = [
  'denomination',
  'serialNumber',
  'sbpSeals',
  'linesDots',
  'securityThread',
  'printedYear',
  'surfaceAnomaly',
  'counterfeitCnn',
  'smallCnn',
  'microprint',
  'monument',
  'portrait',
] as const;

/**
 * `skipped`: could not run. `notApplicable`: the note has no such feature.
 * `warning`: finding from a not-yet-verified model (no score effect).
 * `pass` / `fail`: clear answer. `inconclusive`: ran but unclear.
 */
export type CheckStatus = 'pass' | 'fail' | 'inconclusive' | 'skipped' | 'notApplicable' | 'warning';
export const CheckStatusValues = ['pass', 'fail', 'inconclusive', 'skipped', 'notApplicable', 'warning'] as const;

/** One key/value row inside an expanded inspection tile. */
export class CheckDetailModel {
  /** Left-hand text of the row. */
  readonly label: string;
  /** Right-hand text of the row. */
  readonly value: string;
  /** `null` when the row is informational only. */
  readonly ok: boolean | null;

  constructor(o: { label: string; value: string; ok?: boolean | null }) {
    this.label = o.label;
    this.value = o.value;
    this.ok = o.ok ?? null;
  }

  static fromJson(json: JsonMap): CheckDetailModel {
    const ok = json['ok'];
    if (ok !== null && ok !== undefined && typeof ok !== 'boolean') throw new TypeError("Expected a bool for 'ok'");
    return new CheckDetailModel({
      label: asString(json['label'], 'label'),
      value: asString(json['value'], 'value'),
      ok: (ok as boolean | null | undefined) ?? null,
    });
  }

  toJson(): JsonMap {
    return { label: this.label, value: this.value, ok: this.ok };
  }
}

/** Character-by-character comparison of the two OCR'd serial numbers. */
export class SerialComparisonModel {
  /** Text read for the first serial number. */
  readonly first: string;
  /** Text read for the second serial number. */
  readonly second: string;

  constructor(o: { first: string; second: string }) {
    this.first = o.first;
    this.second = o.second;
  }

  /** True when both serials have the same number of characters. */
  get lengthMatches(): boolean {
    return this.first.length === this.second.length;
  }

  /** True when both serials are exactly the same text. */
  get matches(): boolean {
    return this.first === this.second;
  }

  /** Index-aligned pairs; a missing character is represented by `null`. */
  get pairs(): Array<[string | null, string | null]> {
    const n = this.first.length > this.second.length ? this.first.length : this.second.length;
    const out: Array<[string | null, string | null]> = [];
    for (let i = 0; i < n; i++) {
      out.push([i < this.first.length ? this.first[i] : null, i < this.second.length ? this.second[i] : null]);
    }
    return out;
  }

  /** How many positions differ (a missing character counts as different). */
  get mismatchCount(): number {
    return this.pairs.filter((p) => p[0] !== p[1]).length;
  }

  static fromJson(json: JsonMap): SerialComparisonModel {
    return new SerialComparisonModel({
      first: asString(json['first'], 'first'),
      second: asString(json['second'], 'second'),
    });
  }

  /** 'matches' and 'mismatch_count' are saved for reading only. */
  toJson(): JsonMap {
    return {
      first: this.first,
      second: this.second,
      matches: this.matches,
      mismatch_count: this.mismatchCount,
    };
  }
}

/** The outcome of one security check, with its score and explanation. */
export class FeatureCheckModel {
  readonly id: FeatureCheckId;
  /** Name shown on the tile. */
  readonly title: string;
  readonly status: CheckStatus;
  /** Share of the total score (percentage points). */
  readonly weight: number;
  /** Points earned out of [weight]. */
  readonly earned: number;
  /** One-line explanation shown under the title. */
  readonly summary: string;
  /** True for core checks: a failure lowers the score much more. */
  readonly isCritical: boolean;
  /** Extra rows shown when the tile is expanded. */
  readonly details: readonly CheckDetailModel[];
  /** Only set for the serial number check. */
  readonly serialComparison: SerialComparisonModel | null;

  constructor(o: {
    id: FeatureCheckId;
    title: string;
    status: CheckStatus;
    weight: number;
    earned: number;
    summary: string;
    isCritical?: boolean;
    details?: readonly CheckDetailModel[];
    serialComparison?: SerialComparisonModel | null;
  }) {
    this.id = o.id;
    this.title = o.title;
    this.status = o.status;
    this.weight = o.weight;
    this.earned = o.earned;
    this.summary = o.summary;
    this.isCritical = o.isCritical ?? false;
    this.details = o.details ?? [];
    this.serialComparison = o.serialComparison ?? null;
  }

  /** True when the check passed. */
  get passed(): boolean {
    return this.status === 'pass';
  }

  /** True when the check clearly failed. */
  get failed(): boolean {
    return this.status === 'fail';
  }

  static fromJson(json: JsonMap): FeatureCheckModel {
    const sc = json['serial_comparison'];
    return new FeatureCheckModel({
      // Unknown names fall back to a safe default instead of crashing.
      id: _enumByName(FeatureCheckIdValues, json['id'], 'denomination'),
      title: asString(json['title'], 'title'),
      status: _enumByName(CheckStatusValues, json['status'], 'inconclusive'),
      weight: asNum(json['weight'], 'weight'),
      earned: asNum(json['earned'], 'earned'),
      summary: asString(json['summary'], 'summary'),
      isCritical: json['is_critical'] === true,
      details: (asListOrNull(json['details'], 'details') ?? []).map((d) => {
        if (!isMap(d)) throw new TypeError("Expected a Map in 'details'");
        return CheckDetailModel.fromJson(d);
      }),
      serialComparison: isMap(sc) ? SerialComparisonModel.fromJson(sc) : null,
    });
  }

  toJson(): JsonMap {
    return {
      id: this.id,
      title: this.title,
      status: this.status,
      weight: this.weight,
      earned: this.earned,
      summary: this.summary,
      is_critical: this.isCritical,
      details: this.details.map((d) => d.toJson()),
      serial_comparison: this.serialComparison?.toJson() ?? null,
    };
  }
}

// ===========================================================================
// note_analysis_model.dart
// ===========================================================================

/** Per-side capture quality metrics, each normalised to 0..1. */
export class ImageQualityModel {
  /** 0 = razor sharp, 1 = unusable. */
  readonly blurScore: number;
  /** 0 = no glare, 1 = fully blown-out highlights. */
  readonly glareScore: number;
  /** Mean luminance, 0 = black, 1 = white. */
  readonly brightness: number;

  static readonly maxBlur = 0.6;
  static readonly maxGlare = 0.6;
  static readonly minBrightness = 0.15;
  static readonly maxBrightness = 0.92;

  constructor(o: { blurScore: number; glareScore: number; brightness: number }) {
    this.blurScore = o.blurScore;
    this.glareScore = o.glareScore;
    this.brightness = o.brightness;
  }

  /** Plain-English list of problems with this photo (empty if it is fine). */
  get issues(): string[] {
    const out: string[] = [];
    if (this.blurScore > ImageQualityModel.maxBlur) out.push('High blur');
    if (this.glareScore > ImageQualityModel.maxGlare) out.push('Severe glare');
    if (this.brightness < ImageQualityModel.minBrightness) out.push('Too dark');
    if (this.brightness > ImageQualityModel.maxBrightness) out.push('Over-exposed');
    return out;
  }

  /** True when the photo has no quality issues. */
  get isUsable(): boolean {
    return this.issues.length === 0;
  }

  /** Missing brightness defaults to 0.5 (mid-grey). */
  static fromJson(json: JsonMap): ImageQualityModel {
    return new ImageQualityModel({
      blurScore: _d(json['blur_score']),
      glareScore: _d(json['glare_score']),
      brightness: _d(json['brightness'], 0.5),
    });
  }

  toJson(): JsonMap {
    return { blur_score: this.blurScore, glare_score: this.glareScore, brightness: this.brightness };
  }
}

/** A counted YOLO feature class (seals, threads, lines, dots). */
export class FeatureDetectionModel {
  /** Detections at or above the confirmation threshold. */
  readonly count: number;
  /** Detections seen below the confirmation threshold. */
  readonly uncertainCount: number;
  /** For lines/dots: individual marks counted inside the best YOLO box. */
  readonly markCount: number | null;
  /** Lowest confidence among the detections that make up [count]. */
  readonly confidence: number;

  constructor(o: { count: number; confidence: number; uncertainCount?: number; markCount?: number | null }) {
    this.count = o.count;
    this.confidence = o.confidence;
    this.uncertainCount = o.uncertainCount ?? 0;
    this.markCount = o.markCount ?? null;
  }

  /** Number of individual lines/dots actually seen: max(markCount, count). */
  get observedMarks(): number {
    return this.markCount !== null && this.markCount > this.count ? this.markCount : this.count;
  }

  static fromJson(json: JsonMap): FeatureDetectionModel {
    return new FeatureDetectionModel({
      count: _i(json['count']) ?? 0,
      confidence: _d(json['confidence']),
      uncertainCount: _i(json['uncertain_count']) ?? 0,
      markCount: _i(json['mark_count']),
    });
  }

  toJson(): JsonMap {
    return {
      count: this.count,
      confidence: this.confidence,
      uncertain_count: this.uncertainCount,
      mark_count: this.markCount,
    };
  }
}

/** The year printed on the note, as read by the detector and OCR. */
export class PrintedYearModel {
  /** True when a year was found. */
  readonly detected: boolean;
  /** The year text (for example "2019"). Null when none was read. */
  readonly value: string | null;
  /** Detection confidence, 0..1. */
  readonly confidence: number;

  constructor(o: { detected: boolean; confidence: number; value?: string | null }) {
    this.detected = o.detected;
    this.confidence = o.confidence;
    this.value = o.value ?? null;
  }

  static fromJson(json: JsonMap): PrintedYearModel {
    const v = json['value'];
    return new PrintedYearModel({
      detected: json['detected'] === true,
      value: v === null || v === undefined ? null : dartToString(v),
      confidence: _d(json['confidence']),
    });
  }

  toJson(): JsonMap {
    return { detected: this.detected, value: this.value, confidence: this.confidence };
  }
}

/** One serial number region as read by OCR. */
export class SerialReadModel {
  /** The serial number text chosen from the OCR reads. */
  readonly text: string;
  /** Detection confidence for this region, 0..1. */
  readonly confidence: number;
  /** Raw OCR text from each pass over this region, for diagnostics. */
  readonly ocrReads: readonly string[];

  constructor(o: { text: string; confidence: number; ocrReads?: readonly string[] }) {
    this.text = o.text;
    this.confidence = o.confidence;
    this.ocrReads = o.ocrReads ?? [];
  }

  static fromJson(json: JsonMap): SerialReadModel {
    const t = json['text'];
    return new SerialReadModel({
      text: t === null || t === undefined ? '' : dartToString(t),
      confidence: _d(json['confidence']),
      ocrReads: (asListOrNull(json['ocr_reads'], 'ocr_reads') ?? []).map((r) => dartToString(r)),
    });
  }

  toJson(): JsonMap {
    return { text: this.text, confidence: this.confidence, ocr_reads: [...this.ocrReads] };
  }
}

/** Everything the detector found on ONE side (front or back) of the note. */
export class SideDetectionModel {
  /** Photo quality (blur, glare, brightness) for this side. */
  readonly quality: ImageQualityModel;
  /** Note value in rupees read on this side. Null if not read. */
  readonly denomination: number | null;
  /** Confidence for [denomination], 0..1. */
  readonly denominationConfidence: number;
  /** SBP seals found. `null` when no detector for this feature is installed. */
  readonly sbpSeals: FeatureDetectionModel | null;
  /** Security thread count. */
  readonly securityThreads: FeatureDetectionModel | null;
  /** Security line count. */
  readonly securityLines: FeatureDetectionModel | null;
  /** Security dot count. */
  readonly securityDots: FeatureDetectionModel | null;
  /** Printed year result. Null when not checked on this side. */
  readonly printedYear: PrintedYearModel | null;
  /** Serial numbers read on this side (the front has two regions). */
  readonly serialNumbers: readonly SerialReadModel[];

  constructor(o: {
    quality: ImageQualityModel;
    denomination: number | null;
    denominationConfidence: number;
    sbpSeals?: FeatureDetectionModel | null;
    securityThreads?: FeatureDetectionModel | null;
    securityLines?: FeatureDetectionModel | null;
    securityDots?: FeatureDetectionModel | null;
    printedYear?: PrintedYearModel | null;
    serialNumbers?: readonly SerialReadModel[];
  }) {
    this.quality = o.quality;
    this.denomination = o.denomination;
    this.denominationConfidence = o.denominationConfidence;
    this.sbpSeals = o.sbpSeals ?? null;
    this.securityThreads = o.securityThreads ?? null;
    this.securityLines = o.securityLines ?? null;
    this.securityDots = o.securityDots ?? null;
    this.printedYear = o.printedYear ?? null;
    this.serialNumbers = o.serialNumbers ?? [];
  }

  /** Reads one optional feature entry. Returns null if it is not a map. */
  private static _feature(json: unknown): FeatureDetectionModel | null {
    return isMap(json) ? FeatureDetectionModel.fromJson(json) : null;
  }

  static fromJson(json: JsonMap): SideDetectionModel {
    const q = json['quality'];
    const py = json['printed_year'];
    const serials: SerialReadModel[] = [];
    for (const s of asListOrNull(json['serial_numbers'], 'serial_numbers') ?? []) {
      if (isMap(s)) serials.push(SerialReadModel.fromJson(s));
    }
    return new SideDetectionModel({
      quality: ImageQualityModel.fromJson(isMap(q) ? q : {}),
      denomination: _i(json['denomination']),
      denominationConfidence: _d(json['denomination_confidence']),
      sbpSeals: SideDetectionModel._feature(json['sbp_seals']),
      securityThreads: SideDetectionModel._feature(json['security_threads']),
      securityLines: SideDetectionModel._feature(json['security_lines']),
      securityDots: SideDetectionModel._feature(json['security_dots']),
      printedYear: isMap(py) ? PrintedYearModel.fromJson(py) : null,
      serialNumbers: serials,
    });
  }

  toJson(): JsonMap {
    return {
      quality: this.quality.toJson(),
      denomination: this.denomination,
      denomination_confidence: this.denominationConfidence,
      sbp_seals: this.sbpSeals?.toJson() ?? null,
      security_threads: this.securityThreads?.toJson() ?? null,
      security_lines: this.securityLines?.toJson() ?? null,
      security_dots: this.securityDots?.toJson() ?? null,
      printed_year: this.printedYear?.toJson() ?? null,
      serial_numbers: this.serialNumbers.map((s) => s.toJson()),
    };
  }
}

/** Result of the surface anomaly model (MobileNetV3). */
export class AnomalyModel {
  /** 0 = consistent surface, 1 = strong anomaly. The worse of the two sides. */
  readonly anomalyScore: number;
  /** Score for the front side only. */
  readonly frontScore: number | null;
  /** Score for the back side only. */
  readonly backScore: number | null;
  /** Scores at or above this are treated as a strong anomaly. */
  readonly threshold: number;
  /** Name of the model that produced the score. */
  readonly model: string;

  constructor(o: {
    anomalyScore: number;
    threshold?: number;
    model?: string;
    frontScore?: number | null;
    backScore?: number | null;
  }) {
    this.anomalyScore = o.anomalyScore;
    this.threshold = o.threshold ?? 0.5;
    this.model = o.model ?? 'MobileNetV3';
    this.frontScore = o.frontScore ?? null;
    this.backScore = o.backScore ?? null;
  }

  /** True when [anomalyScore] reaches the [threshold]. */
  get isStrongAnomaly(): boolean {
    return this.anomalyScore >= this.threshold;
  }

  static fromJson(json: JsonMap): AnomalyModel {
    const m = json['model'];
    const fs = json['front_score'];
    const bs = json['back_score'];
    return new AnomalyModel({
      anomalyScore: _d(json['anomaly_score']),
      threshold: _d(json['threshold'], 0.5),
      model: m === null || m === undefined ? 'MobileNetV3' : dartToString(m),
      frontScore: fs === null || fs === undefined ? null : asNum(fs, 'front_score'),
      backScore: bs === null || bs === undefined ? null : asNum(bs, 'back_score'),
    });
  }

  toJson(): JsonMap {
    return {
      anomaly_score: this.anomalyScore,
      threshold: this.threshold,
      model: this.model,
      front_score: this.frontScore,
      back_score: this.backScore,
    };
  }
}

/** Root payload of the verification endpoint / on-device analysis. */
export class NoteAnalysisModel {
  /** False when the images were judged not to be a banknote. */
  readonly isBanknote: boolean;
  /** Confidence that the image is a banknote, 0..1. */
  readonly banknoteConfidence: number;
  readonly front: SideDetectionModel | null;
  readonly back: SideDetectionModel | null;
  /** Surface anomaly result. Null when the model did not run. */
  readonly anomaly: AnomalyModel | null;
  /** Why the anomaly model did not run. */
  readonly anomalySkipReason: string | null;
  /** Rs 5,000 genuine/counterfeit classifier output. */
  readonly counterfeitCnn: CounterfeitCnnModel | null;
  /** MobileNetV3-Small genuine/fake output for Rs 10-1,000. */
  readonly smallCnn: CounterfeitCnnModel | null;
  /** Set when the Rs 10-1,000 classifier should have run but could not. */
  readonly smallCnnSkipReason: string | null;
  /** Back-side monument check. */
  readonly monument: MonumentResultModel | null;
  /** Front-side Quaid-e-Azam portrait check. */
  readonly portrait: PortraitResultModel | null;
  /** Edge microprint (Rs 5,000 only for now). */
  readonly microprint: MicroprintModel | null;
  /** Set when the note is not Rs 5,000: both Rs 5,000-only CNN checks are N/A. */
  readonly rs5000OnlyReason: string | null;
  /** 'paper', 'photocopy' or 'no_note'. Null when accepted. */
  readonly rejectionKind: string | null;
  /** Why the image was judged not to be a banknote. */
  readonly rejectionReasons: readonly string[];
  /** Stage latencies on the device (stage name -> ms). */
  readonly timingsMs: Readonly<Record<string, number>>;
  /** Post-NMS YOLO boxes per side ("front"/"back"). */
  readonly detections: Readonly<Record<string, SideDetectionsModel>>;

  constructor(o: {
    isBanknote: boolean;
    banknoteConfidence: number;
    front?: SideDetectionModel | null;
    back?: SideDetectionModel | null;
    anomaly?: AnomalyModel | null;
    anomalySkipReason?: string | null;
    counterfeitCnn?: CounterfeitCnnModel | null;
    smallCnn?: CounterfeitCnnModel | null;
    smallCnnSkipReason?: string | null;
    microprint?: MicroprintModel | null;
    monument?: MonumentResultModel | null;
    portrait?: PortraitResultModel | null;
    rs5000OnlyReason?: string | null;
    rejectionKind?: string | null;
    rejectionReasons?: readonly string[];
    timingsMs?: Readonly<Record<string, number>>;
    detections?: Readonly<Record<string, SideDetectionsModel>>;
  }) {
    this.isBanknote = o.isBanknote;
    this.banknoteConfidence = o.banknoteConfidence;
    this.front = o.front ?? null;
    this.back = o.back ?? null;
    this.anomaly = o.anomaly ?? null;
    this.anomalySkipReason = o.anomalySkipReason ?? null;
    this.counterfeitCnn = o.counterfeitCnn ?? null;
    this.smallCnn = o.smallCnn ?? null;
    this.smallCnnSkipReason = o.smallCnnSkipReason ?? null;
    this.microprint = o.microprint ?? null;
    this.monument = o.monument ?? null;
    this.portrait = o.portrait ?? null;
    this.rs5000OnlyReason = o.rs5000OnlyReason ?? null;
    this.rejectionKind = o.rejectionKind ?? null;
    this.rejectionReasons = o.rejectionReasons ?? [];
    this.timingsMs = o.timingsMs ?? {};
    this.detections = o.detections ?? {};
  }

  /** Same analysis with a new microprint reading (close-up capture). */
  withMicroprint(value: MicroprintModel): NoteAnalysisModel {
    return new NoteAnalysisModel({
      isBanknote: this.isBanknote,
      banknoteConfidence: this.banknoteConfidence,
      front: this.front,
      back: this.back,
      anomaly: this.anomaly,
      anomalySkipReason: this.anomalySkipReason,
      counterfeitCnn: this.counterfeitCnn,
      smallCnn: this.smallCnn,
      smallCnnSkipReason: this.smallCnnSkipReason,
      microprint: value,
      monument: this.monument,
      portrait: this.portrait,
      rs5000OnlyReason: this.rs5000OnlyReason,
      rejectionKind: this.rejectionKind,
      rejectionReasons: this.rejectionReasons,
      timingsMs: this.timingsMs,
      detections: this.detections,
    });
  }

  /** Every part is optional except the banknote flag; missing parts become null. */
  static fromJson(json: JsonMap): NoteAnalysisModel {
    const m = (v: unknown): JsonMap | null => (isMap(v) ? v : null);
    const front = m(json['front']);
    const back = m(json['back']);
    const anomaly = m(json['anomaly']);
    const cnn = m(json['counterfeit_cnn']);
    const small = m(json['small_cnn']);
    const monument = m(json['monument']);
    const portrait = m(json['portrait']);
    const microprint = m(json['microprint']);

    const timings: Record<string, number> = {};
    const tj = json['timings_ms'];
    if (tj !== null && tj !== undefined) {
      if (!isMap(tj)) throw new TypeError("Expected a Map for 'timings_ms'");
      for (const [k, v] of Object.entries(tj)) timings[k] = Math.trunc(asNum(v, `timings_ms.${k}`));
    }
    const detections: Record<string, SideDetectionsModel> = {};
    const dj = json['detections'];
    if (dj !== null && dj !== undefined) {
      if (!isMap(dj)) throw new TypeError("Expected a Map for 'detections'");
      for (const [k, v] of Object.entries(dj)) {
        if (!isMap(v)) throw new TypeError(`Expected a Map for 'detections.${k}'`);
        detections[k] = SideDetectionsModel.fromJson(v);
      }
    }

    return new NoteAnalysisModel({
      isBanknote: json['is_banknote'] === true,
      banknoteConfidence: _d(json['banknote_confidence']),
      front: front === null ? null : SideDetectionModel.fromJson(front),
      back: back === null ? null : SideDetectionModel.fromJson(back),
      anomaly: anomaly === null ? null : AnomalyModel.fromJson(anomaly),
      anomalySkipReason: asStringOrNull(json['anomaly_skip_reason'], 'anomaly_skip_reason'),
      counterfeitCnn: cnn === null ? null : CounterfeitCnnModel.fromJson(cnn),
      smallCnn: small === null ? null : CounterfeitCnnModel.fromJson(small),
      smallCnnSkipReason: asStringOrNull(json['small_cnn_skip_reason'], 'small_cnn_skip_reason'),
      monument: monument === null ? null : MonumentResultModel.fromJson(monument),
      portrait: portrait === null ? null : PortraitResultModel.fromJson(portrait),
      microprint: microprint === null ? null : MicroprintModel.fromJson(microprint),
      rs5000OnlyReason: asStringOrNull(json['rs5000_only_reason'], 'rs5000_only_reason'),
      rejectionKind: asStringOrNull(json['rejection_kind'], 'rejection_kind'),
      rejectionReasons: (asListOrNull(json['rejection_reasons'], 'rejection_reasons') ?? []).map((r) =>
        dartToString(r),
      ),
      timingsMs: timings,
      detections,
    });
  }

  /** Converts the whole analysis to JSON (same keys that fromJson reads). */
  toJson(): JsonMap {
    const detections: JsonMap = {};
    for (const [k, v] of Object.entries(this.detections)) detections[k] = v.toJson();
    return {
      is_banknote: this.isBanknote,
      banknote_confidence: this.banknoteConfidence,
      front: this.front?.toJson() ?? null,
      back: this.back?.toJson() ?? null,
      anomaly: this.anomaly?.toJson() ?? null,
      anomaly_skip_reason: this.anomalySkipReason,
      counterfeit_cnn: this.counterfeitCnn?.toJson() ?? null,
      small_cnn: this.smallCnn?.toJson() ?? null,
      small_cnn_skip_reason: this.smallCnnSkipReason,
      microprint: this.microprint?.toJson() ?? null,
      monument: this.monument?.toJson() ?? null,
      portrait: this.portrait?.toJson() ?? null,
      rs5000_only_reason: this.rs5000OnlyReason,
      rejection_kind: this.rejectionKind,
      rejection_reasons: [...this.rejectionReasons],
      timings_ms: { ...this.timingsMs },
      detections,
    };
  }
}

/** One YOLO box, with coordinates as fractions (0-1) of the image. */
export class DetectionBoxModel {
  /** Number of the YOLO class this box belongs to. */
  readonly classId: number;
  /** Class name. */
  readonly label: string;
  /** Detection confidence, 0..1. */
  readonly score: number;
  /** Box edges as fractions (0..1) of the image width / height. */
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;

  constructor(o: {
    classId: number;
    label: string;
    score: number;
    left: number;
    top: number;
    right: number;
    bottom: number;
  }) {
    this.classId = o.classId;
    this.label = o.label;
    this.score = o.score;
    this.left = o.left;
    this.top = o.top;
    this.right = o.right;
    this.bottom = o.bottom;
  }

  /** 'box' is a list: [left, top, right, bottom]. */
  static fromJson(json: JsonMap): DetectionBoxModel {
    const list = json['box'];
    if (!Array.isArray(list)) throw new TypeError("Expected a List for 'box'");
    const b = list.map((v) => asNum(v, 'box'));
    return new DetectionBoxModel({
      classId: _i(json['class_id']) ?? 0,
      label: asString(json['label'], 'label'),
      score: _d(json['score']),
      left: b[0],
      top: b[1],
      right: b[2],
      bottom: b[3],
    });
  }

  toJson(): JsonMap {
    return {
      class_id: this.classId,
      label: this.label,
      score: this.score,
      box: [this.left, this.top, this.right, this.bottom],
    };
  }
}

/** All boxes for one side plus the analysed image size (for aspect ratio). */
export class SideDetectionsModel {
  /** Analysed image width in pixels. */
  readonly width: number;
  /** Analysed image height in pixels. */
  readonly height: number;
  /** All detected boxes on this side. */
  readonly boxes: readonly DetectionBoxModel[];

  constructor(o: { width: number; height: number; boxes: readonly DetectionBoxModel[] }) {
    this.width = o.width;
    this.height = o.height;
    this.boxes = o.boxes;
  }

  /** Missing size defaults to 1 so it never divides by 0. */
  static fromJson(json: JsonMap): SideDetectionsModel {
    return new SideDetectionsModel({
      width: _i(json['width']) ?? 1,
      height: _i(json['height']) ?? 1,
      boxes: (asListOrNull(json['boxes'], 'boxes') ?? []).map((b) => {
        if (!isMap(b)) throw new TypeError("Expected a Map in 'boxes'");
        return DetectionBoxModel.fromJson(b);
      }),
    });
  }

  toJson(): JsonMap {
    return { width: this.width, height: this.height, boxes: this.boxes.map((b) => b.toJson()) };
  }
}

/** Output of a genuine/counterfeit MobileNetV3 classifier. */
export class CounterfeitCnnModel {
  /** P(counterfeit) for the front side. */
  readonly frontCounterfeit: number;
  /** P(counterfeit) for the back side. */
  readonly backCounterfeit: number;
  /** A probability at or above this flags the note as counterfeit. */
  readonly threshold: number;
  /** Name of the model that produced the output. */
  readonly model: string;

  constructor(o: { frontCounterfeit: number; backCounterfeit: number; threshold?: number; model?: string }) {
    this.frontCounterfeit = o.frontCounterfeit;
    this.backCounterfeit = o.backCounterfeit;
    this.threshold = o.threshold ?? 0.5;
    this.model = o.model ?? 'MobileNetV3-Large';
  }

  /** The worse side decides. */
  get counterfeitProbability(): number {
    return this.frontCounterfeit > this.backCounterfeit ? this.frontCounterfeit : this.backCounterfeit;
  }

  /** True when the worse side reaches the [threshold]. */
  get flagsCounterfeit(): boolean {
    return this.counterfeitProbability >= this.threshold;
  }

  static fromJson(json: JsonMap): CounterfeitCnnModel {
    const m = json['model'];
    return new CounterfeitCnnModel({
      frontCounterfeit: _d(json['front_counterfeit']),
      backCounterfeit: _d(json['back_counterfeit']),
      threshold: _d(json['threshold'], 0.5),
      model: m === null || m === undefined ? 'MobileNetV3-Large' : dartToString(m),
    });
  }

  toJson(): JsonMap {
    return {
      front_counterfeit: this.frontCounterfeit,
      back_counterfeit: this.backCounterfeit,
      threshold: this.threshold,
      model: this.model,
    };
  }
}

/** Edge microprint reading: how often the expected value appears on the border. */
export class MicroprintModel {
  /** Denomination the border text must repeat (from YOLO). */
  readonly expected: number;
  /** Times the expected number was read. */
  readonly occurrences: number;
  /** A different denomination clearly repeated instead, if any. */
  readonly conflicting: number | null;
  /** Times the [conflicting] number was read. */
  readonly conflictingOccurrences: number;
  /** 'scan' (border strips of the normal capture) or 'close-up'. */
  readonly source: string;
  /** Short excerpt of what OCR read, for the details row. */
  readonly sample: string;

  constructor(o: {
    expected: number;
    occurrences: number;
    source: string;
    conflicting?: number | null;
    conflictingOccurrences?: number;
    sample?: string;
  }) {
    this.expected = o.expected;
    this.occurrences = o.occurrences;
    this.source = o.source;
    this.conflicting = o.conflicting ?? null;
    this.conflictingOccurrences = o.conflictingOccurrences ?? 0;
    this.sample = o.sample ?? '';
  }

  /** Missing counts become 0, missing source 'scan'. */
  static fromJson(json: JsonMap): MicroprintModel {
    const src = json['source'];
    const sample = json['sample'];
    return new MicroprintModel({
      expected: _i(json['expected']) ?? 0,
      occurrences: _i(json['occurrences']) ?? 0,
      source: src === null || src === undefined ? 'scan' : dartToString(src),
      conflicting: _i(json['conflicting']),
      conflictingOccurrences: _i(json['conflicting_occurrences']) ?? 0,
      sample: sample === null || sample === undefined ? '' : dartToString(sample),
    });
  }

  toJson(): JsonMap {
    return {
      expected: this.expected,
      occurrences: this.occurrences,
      source: this.source,
      conflicting: this.conflicting,
      conflicting_occurrences: this.conflictingOccurrences,
      sample: this.sample,
    };
  }
}

/** Reads a list of denominations, skipping entries that are not ints. */
function _knownDenominations(v: unknown): number[] {
  const out: number[] = [];
  for (const x of asListOrNull(v, 'known_denominations') ?? []) {
    const n = _i(x);
    if (n !== null) out.push(n);
  }
  return out;
}

/** Back-side monument classifier output. */
export class MonumentResultModel {
  /** False when the monument model file is not in the app. */
  readonly modelAvailable: boolean;
  /** Predicted class, e.g. 'monument_100' or 'invalid'. */
  readonly label: string | null;
  /** Confidence of the predicted [label], 0..1. */
  readonly confidence: number;
  /** True only for models with measured per-class accuracy. Unverified never make a note FAKE. */
  readonly verified: boolean;
  /** Denominations the model was trained on. */
  readonly knownDenominations: readonly number[];

  constructor(o: {
    modelAvailable: boolean;
    label?: string | null;
    confidence?: number;
    verified?: boolean;
    knownDenominations?: readonly number[];
  }) {
    this.modelAvailable = o.modelAvailable;
    this.label = o.label ?? null;
    this.confidence = o.confidence ?? 0;
    this.verified = o.verified ?? false;
    this.knownDenominations = o.knownDenominations ?? [];
  }

  /** A "model not installed" result: no label, no confidence. */
  static notInstalled(): MonumentResultModel {
    return new MonumentResultModel({ modelAvailable: false });
  }

  /** Denomination whose monument was recognised; null for 'invalid'. */
  get denomination(): number | null {
    const m = /^monument_(\d+)$/.exec(this.label ?? '');
    return m === null ? null : parseInt(m[1], 10);
  }

  static fromJson(json: JsonMap): MonumentResultModel {
    return new MonumentResultModel({
      modelAvailable: json['model_available'] === true,
      label: asStringOrNull(json['label'], 'label'),
      confidence: _d(json['confidence']),
      verified: json['verified'] === true,
      knownDenominations: _knownDenominations(json['known_denominations']),
    });
  }

  toJson(): JsonMap {
    return {
      model_available: this.modelAvailable,
      label: this.label,
      confidence: this.confidence,
      verified: this.verified,
      known_denominations: [...this.knownDenominations],
    };
  }
}

/** Front-side Quaid-e-Azam portrait classifier output (design + face models). */
export class PortraitResultModel {
  /** True when the face-level model is installed. */
  readonly faceAvailable: boolean;
  /** Face model class: 'genuine' or 'tampered'. */
  readonly faceLabel: string | null;
  /** Confidence of [faceLabel], 0..1. */
  readonly faceConfidence: number;
  /** True when the face model passed its held-out accuracy check. */
  readonly faceVerified: boolean;
  /** False when the portrait model file is not in the app. */
  readonly modelAvailable: boolean;
  /** Predicted class, e.g. 'portrait_100' or 'invalid'. */
  readonly label: string | null;
  /** Confidence of the predicted [label], 0..1. */
  readonly confidence: number;
  /** True only for verified models. Unverified models never make a note FAKE. */
  readonly verified: boolean;
  /** Denominations the model was trained on. */
  readonly knownDenominations: readonly number[];

  constructor(o: {
    modelAvailable: boolean;
    label?: string | null;
    confidence?: number;
    verified?: boolean;
    knownDenominations?: readonly number[];
    faceAvailable?: boolean;
    faceLabel?: string | null;
    faceConfidence?: number;
    faceVerified?: boolean;
  }) {
    this.modelAvailable = o.modelAvailable;
    this.label = o.label ?? null;
    this.confidence = o.confidence ?? 0;
    this.verified = o.verified ?? false;
    this.knownDenominations = o.knownDenominations ?? [];
    this.faceAvailable = o.faceAvailable ?? false;
    this.faceLabel = o.faceLabel ?? null;
    this.faceConfidence = o.faceConfidence ?? 0;
    this.faceVerified = o.faceVerified ?? false;
  }

  /** A "model not installed" result: no label, no confidence. */
  static notInstalled(): PortraitResultModel {
    return new PortraitResultModel({ modelAvailable: false });
  }

  /** Denomination whose portrait design was recognised; null for 'invalid'. */
  get denomination(): number | null {
    const m = /^portrait_(\d+)$/.exec(this.label ?? '');
    return m === null ? null : parseInt(m[1], 10);
  }

  static fromJson(json: JsonMap): PortraitResultModel {
    return new PortraitResultModel({
      modelAvailable: json['model_available'] === true,
      label: asStringOrNull(json['label'], 'label'),
      confidence: _d(json['confidence']),
      verified: json['verified'] === true,
      knownDenominations: _knownDenominations(json['known_denominations']),
      faceAvailable: json['face_available'] === true,
      faceLabel: asStringOrNull(json['face_label'], 'face_label'),
      faceConfidence: _d(json['face_confidence']),
      faceVerified: json['face_verified'] === true,
    });
  }

  toJson(): JsonMap {
    return {
      model_available: this.modelAvailable,
      label: this.label,
      confidence: this.confidence,
      verified: this.verified,
      known_denominations: [...this.knownDenominations],
      face_available: this.faceAvailable,
      face_label: this.faceLabel,
      face_confidence: this.faceConfidence,
      face_verified: this.faceVerified,
    };
  }
}

// ===========================================================================
// verification_result_model.dart
// ===========================================================================

/**
 * App outcomes. The verdict is binary: REAL or FAKE. The other states are
 * not verdicts (retake, side missing, not a note).
 */
export type VerificationVerdict = 'real' | 'fake' | 'unableToVerify' | 'incomplete' | 'notBanknote';
export const VerificationVerdictValues = ['real', 'fake', 'unableToVerify', 'incomplete', 'notBanknote'] as const;

/** Display data per verdict (Dart enum getters label / shortLabel / gaugeCaption). */
export const VerificationVerdictInfo: Readonly<
  Record<VerificationVerdict, { label: string; shortLabel: string; gaugeCaption: string; isConclusive: boolean }>
> = {
  real: { label: 'REAL NOTE', shortLabel: 'REAL', gaugeCaption: 'REAL', isConclusive: true },
  fake: { label: 'FAKE NOTE', shortLabel: 'FAKE', gaugeCaption: 'FAKE', isConclusive: true },
  unableToVerify: {
    label: 'UNABLE TO VERIFY',
    shortLabel: 'UNABLE TO VERIFY',
    gaugeCaption: 'INCONCLUSIVE',
    isConclusive: false,
  },
  incomplete: { label: 'INCOMPLETE', shortLabel: 'INCOMPLETE', gaugeCaption: 'INCONCLUSIVE', isConclusive: false },
  notBanknote: {
    label: 'FAKE NOTE',
    shortLabel: 'FAKE',
    gaugeCaption: 'INCONCLUSIVE',
    isConclusive: false,
  },
};

/** Full text shown on the result screen. */
export function verdictLabel(v: VerificationVerdict): string {
  return VerificationVerdictInfo[v].label;
}

/** Shorter text for small spaces (for example history list). */
export function verdictShortLabel(v: VerificationVerdict): string {
  return VerificationVerdictInfo[v].shortLabel;
}

/** Word shown under the gauge percentage. */
export function verdictGaugeCaption(v: VerificationVerdict): string {
  return VerificationVerdictInfo[v].gaugeCaption;
}

/** True when the app reached a decision (real or fake). */
export function verdictIsConclusive(v: VerificationVerdict): boolean {
  return v === 'real' || v === 'fake';
}

/** Everything about one finished check: verdict, score, each feature check and messages. */
export class VerificationResultModel {
  readonly verdict: VerificationVerdict;
  /** The 0-100 score and how it was built. */
  readonly confidence: ConfidenceScoreModel;
  /** One entry per feature check. */
  readonly checks: readonly FeatureCheckModel[];
  /** Human-readable reasons behind the verdict, most important first. */
  readonly messages: readonly string[];
  /** When the check was done. */
  readonly analyzedAt: Date;
  /** Note value in rupees. Null if it could not be read. */
  readonly denomination: number | null;
  /** The raw detector output this result was built from. */
  readonly analysis: NoteAnalysisModel | null;
  /** Where the analysis ran: 'on-device', 'device', 'client' or 'api'. */
  readonly source: string;

  constructor(o: {
    verdict: VerificationVerdict;
    confidence: ConfidenceScoreModel;
    checks: readonly FeatureCheckModel[];
    messages: readonly string[];
    analyzedAt: Date;
    denomination?: number | null;
    analysis?: NoteAnalysisModel | null;
    source?: string;
  }) {
    this.verdict = o.verdict;
    this.confidence = o.confidence;
    this.checks = o.checks;
    this.messages = o.messages;
    this.analyzedAt = o.analyzedAt;
    this.denomination = o.denomination ?? null;
    this.analysis = o.analysis ?? null;
    this.source = o.source ?? 'on-device';
  }

  /** False only when the image was not a banknote at all. */
  get isBanknote(): boolean {
    return this.verdict !== 'notBanknote';
  }

  /** How many checks passed. */
  get passedCount(): number {
    return this.checks.filter((c) => c.passed).length;
  }

  /** Checks that apply to this note (excludes N/A). */
  get applicableCount(): number {
    return this.checks.filter((c) => c.status !== 'notApplicable').length;
  }

  static fromJson(json: JsonMap): VerificationResultModel {
    const conf = json['confidence'];
    if (!isMap(conf)) throw new TypeError("Expected a Map for 'confidence'");
    const checks = json['checks'];
    if (!Array.isArray(checks)) throw new TypeError("Expected a List for 'checks'");
    const denom = json['denomination'];
    if (denom !== null && denom !== undefined && typeof denom !== 'number') {
      throw new TypeError("Expected an int for 'denomination'");
    }
    const analysis = json['analysis'];
    const analyzedAt = new Date(asString(json['analyzed_at'], 'analyzed_at'));
    if (Number.isNaN(analyzedAt.getTime())) throw new Error('FormatException: Invalid date format');
    return new VerificationResultModel({
      verdict: byName(VerificationVerdictValues, asString(json['verdict'], 'verdict')),
      confidence: ConfidenceScoreModel.fromJson(conf),
      checks: checks.map((c) => {
        if (!isMap(c)) throw new TypeError("Expected a Map in 'checks'");
        return FeatureCheckModel.fromJson(c);
      }),
      messages: (asListOrNull(json['messages'], 'messages') ?? []).map((m) => asString(m, 'messages')),
      analyzedAt,
      denomination: (denom as number | null | undefined) ?? null,
      analysis: isMap(analysis) ? NoteAnalysisModel.fromJson(analysis) : null,
      source: asStringOrNull(json['source'], 'source') ?? 'api',
    });
  }

  /** Dates are stored as ISO-8601 text. */
  toJson(): JsonMap {
    return {
      verdict: this.verdict,
      is_banknote: this.isBanknote,
      confidence: this.confidence.toJson(),
      checks: this.checks.map((c) => c.toJson()),
      messages: [...this.messages],
      analyzed_at: this.analyzedAt.toISOString(),
      denomination: this.denomination,
      analysis: this.analysis?.toJson() ?? null,
      source: this.source,
    };
  }
}
