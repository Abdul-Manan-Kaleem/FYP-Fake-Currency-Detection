/**
 * "Is this really a (whole) banknote?" checks that need no model of their own.
 *
 * - NotePresence: YOLO11s must see a note class AND security features
 *   (port of data/on_device/note_presence.dart).
 * - PartialNoteDetector: the image shape must match a whole note
 *   (port of data/on_device/partial_note_detector.dart).
 */
import { type YoloClass, type YoloDetection, yoloClassIsNote, yoloClassLabel } from './yoloDecoder';

/** Decides whether YOLO actually sees a banknote on one side. */
export abstract class NotePresence {
  /** The six security-feature classes that prove a real note is present. */
  static readonly featureClasses: ReadonlySet<YoloClass> = new Set<YoloClass>([
    'sbpSeal',
    'securityThread',
    'serialNumber',
    'printedYear',
    'securityLines',
    'securityDots',
  ]);

  /** True when YOLO sees a note class and at least one security feature. */
  static looksLikeNote(detections: readonly YoloDetection[]): boolean {
    return (
      detections.some((d) => yoloClassIsNote(d.cls)) &&
      detections.some((d) => NotePresence.featureClasses.has(d.cls))
    );
  }

  /** Different feature types needed on a front (it carries many). */
  static readonly minFrontFeatureTypes = 2;

  /** Different feature types needed on a back (mostly just SBP seals). */
  static readonly minBackFeatureTypes = 1;

  /** Null when [detections] look like a banknote side, otherwise the reason. */
  static rejection(detections: readonly YoloDetection[], o: { isFront: boolean }): string | null {
    const side = o.isFront ? 'FRONT' : 'BACK';
    // Step 1: most confident note box (first one wins ties).
    let note: YoloDetection | null = null;
    for (const d of detections) {
      if (yoloClassIsNote(d.cls) && (note === null || d.score > note.score)) note = d;
    }
    if (note === null) return `${side}: YOLO11s found no banknote`;

    // Step 2: count the different security-feature types.
    const types = new Set<YoloClass>();
    for (const d of detections) if (NotePresence.featureClasses.has(d.cls)) types.add(d.cls);
    const needed = o.isFront ? NotePresence.minFrontFeatureTypes : NotePresence.minBackFeatureTypes;
    if (types.size < needed) {
      return (
        `${side}: no banknote security features found ` +
        `(only "${yoloClassLabel(note.cls)}" ${note.score.toFixed(2)} ` +
        'over the whole image)'
      );
    }
    return null;
  }
}

/**
 * Partial-note check based on the photo's shape (long edge / short edge).
 * Pakistani notes are all 65 mm tall and grow 8 mm in length per value.
 */
export abstract class PartialNoteDetector {
  /** Length x height in mm. */
  static readonly noteSizesMm: Readonly<Record<number, readonly [number, number]>> = {
    10: [115, 65],
    20: [123, 65],
    50: [131, 65],
    100: [139, 65],
    500: [147, 65],
    1000: [155, 65],
    5000: [163, 65],
  };

  /** Below 80% of the expected aspect ratio = part of the note is missing. */
  static readonly tooShortFactor = 0.8;

  /** Above 120% of the expected aspect ratio = top or bottom cut off. */
  static readonly tooLongFactor = 1.2;

  /** Used when YOLO is not sure of the denomination (< 0.5). */
  static readonly genericMinAspect = 1.6;
  static readonly genericMaxAspect = 2.9;

  /** Advice lines shown to the user when a side is rejected. */
  static readonly guidance: readonly string[] = [
    'What to do:',
    '1. Make sure the WHOLE note is in the photo: all four corners visible.',
    '2. Do not fold or cover any part of the note.',
    "3. Crop to the note's own edges (not inside them, not far outside).",
    '4. Scan again: front first, then the back.',
  ];

  /** Real length / height of [denomination], or null if unknown. */
  static expectedAspect(denomination: number | null | undefined): number | null {
    if (denomination === null || denomination === undefined) return null;
    const size = Object.prototype.hasOwnProperty.call(PartialNoteDetector.noteSizesMm, denomination)
      ? PartialNoteDetector.noteSizesMm[denomination]
      : undefined;
    return size === undefined ? null : size[0] / size[1];
  }

  /** Reason this side looks like part of a note, or null if whole. */
  static rejection(o: {
    side: string;
    aspectRatio: number;
    denomination?: number | null;
    noteScore?: number;
  }): string | null {
    const denomination = o.denomination ?? null;
    const noteScore = o.noteScore ?? 0;
    const aspectRatio = o.aspectRatio;
    const expected = noteScore >= 0.5 ? PartialNoteDetector.expectedAspect(denomination) : null;
    const min = expected !== null ? expected * PartialNoteDetector.tooShortFactor : PartialNoteDetector.genericMinAspect;
    const max = expected !== null ? expected * PartialNoteDetector.tooLongFactor : PartialNoteDetector.genericMaxAspect;
    const shape = `${aspectRatio.toFixed(2)} : 1`;
    const full =
      expected === null
        ? 'a whole note is about 1.8–2.5 : 1'
        : `a whole Rs ${denomination} is about ${expected.toFixed(2)} : 1`;

    if (aspectRatio < min) {
      return `${o.side}: only part of the note is in the image (half or cut off). ` + `Image shape ${shape}, ${full}`;
    }
    if (aspectRatio > max) {
      return `${o.side}: the top or bottom of the note is cut off. ` + `Image shape ${shape}, ${full}`;
    }
    return null;
  }
}
