/**
 * Front/back decision right after each capture.
 *
 * Port of domain/side_classifier.dart (DetectedSide, SideCheck,
 * SideClassifier) and data/on_device/note_side_classifier.dart
 * (NoteSideRules: YOLO features decide, a very confident monument breaks a tie).
 */
import type { MonumentPrediction } from './labels';
import type { YoloClass, YoloDetection } from './yoloDecoder';

/** Which side of a note an image shows. */
export type DetectedSide = 'front' | 'back' | 'unknown';
export const DetectedSideValues = ['front', 'back', 'unknown'] as const;

/** Result of the check run right after each capture. */
export class SideCheck {
  /** Side the image appears to show. */
  readonly side: DetectedSide;
  /** False when the image shows no banknote at all. Defaults to true. */
  readonly looksLikeNote: boolean;
  /** Denomination YOLO11s reads on this side (confident only). */
  readonly noteDenomination: number | null;
  /** Denomination whose back-side monument was recognised (>= 0.60). */
  readonly monumentDenomination: number | null;

  constructor(o: {
    side: DetectedSide;
    noteDenomination?: number | null;
    monumentDenomination?: number | null;
    looksLikeNote?: boolean;
  }) {
    this.side = o.side;
    this.noteDenomination = o.noteDenomination ?? null;
    this.monumentDenomination = o.monumentDenomination ?? null;
    this.looksLikeNote = o.looksLikeNote ?? true;
  }

  /** Default answer when the side could not be worked out. */
  static readonly unknown = new SideCheck({ side: 'unknown' });
}

/**
 * Detects the side (and denomination) of a captured note right after
 * capture. [TInput] is whatever the platform passes (a path in Flutter).
 */
export interface SideClassifier<TInput = string> {
  checkSide(input: TInput): Promise<SideCheck>;
}

/** Front/back decision from YOLO11s features (no extra model). */
export abstract class NoteSideRules {
  /** Feature classes that only appear on the front. */
  static readonly frontOnly: ReadonlySet<YoloClass> = new Set<YoloClass>([
    'serialNumber',
    'printedYear',
    'securityThread',
    'securityLines',
    'securityDots',
  ]);

  /** Boxes this weak are ignored for the side decision. */
  static readonly minScore = 0.35;

  /** Monument predictions used for side decisions must be very confident. */
  static readonly monumentConfidence = 0.9;

  /** YOLO features decide; a confident monument (back only) breaks a tie. */
  static classify(dets: readonly YoloDetection[], monument?: MonumentPrediction | null): DetectedSide {
    const strong = dets.filter((d) => d.score >= NoteSideRules.minScore);
    const frontKinds = new Set<YoloClass>();
    for (const d of strong) if (NoteSideRules.frontOnly.has(d.cls)) frontKinds.add(d.cls);
    const seals = strong.filter((d) => d.cls === 'sbpSeal').length;

    if (frontKinds.size >= 2) return 'front';
    if (frontKinds.size === 0 && seals >= 2) return 'back';
    if (
      frontKinds.size === 0 &&
      monument !== null &&
      monument !== undefined &&
      monument.denomination !== null &&
      monument.confidence >= NoteSideRules.monumentConfidence
    ) {
      return 'back';
    }
    return 'unknown';
  }
}
