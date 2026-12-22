/**
 * Data classes for the photo-capture flow: which side was photographed, how,
 * and the current state of the capture screen.
 * Port of lib/features/scanner/domain/capture_models.dart.
 */

/** The two sides of a banknote. */
export type NoteSide = 'front' | 'back';
export const NoteSideValues = ['front', 'back'] as const;

/** Upper-case name, such as "FRONT", for showing on screen. */
export function noteSideLabel(side: NoteSide): string {
  return side.toUpperCase();
}

/** How a photo was obtained: document scanner, plain camera, or gallery. */
export type CaptureSource = 'documentScanner' | 'camera' | 'gallery';
export const CaptureSourceValues = ['documentScanner', 'camera', 'gallery'] as const;

/** Steps of the guided two-sided capture flow: front, flip, back, review. */
export type CaptureStep = 'front' | 'flip' | 'back' | 'review';
export const CaptureStepValues = ['front', 'flip', 'back', 'review'] as const;

/** One saved photo of a note side, with details about it. */
export class CapturedImage {
  /** Path / URL of the ORIGINAL image (never changed by the app). */
  readonly path: string;
  /** Enhanced copy made only after the user turned Enhance ON, else null. */
  readonly enhancedPath: string | null;
  /** Which side of the note this photo shows. */
  readonly side: NoteSide;
  /** How the photo was taken. */
  readonly source: CaptureSource;
  /** When the photo was taken. */
  readonly capturedAt: Date;
  /** Denomination recognised right after capture, if confident. */
  readonly denomination: number | null;

  constructor(o: {
    path: string;
    side: NoteSide;
    source: CaptureSource;
    capturedAt: Date;
    denomination?: number | null;
    enhancedPath?: string | null;
  }) {
    this.path = o.path;
    this.side = o.side;
    this.source = o.source;
    this.capturedAt = o.capturedAt;
    this.denomination = o.denomination ?? null;
    this.enhancedPath = o.enhancedPath ?? null;
  }

  /** Returns this photo with the enhanced copy attached. */
  withEnhanced(enhanced: string): CapturedImage {
    return new CapturedImage({
      path: this.path,
      side: this.side,
      source: this.source,
      capturedAt: this.capturedAt,
      denomination: this.denomination,
      enhancedPath: enhanced,
    });
  }

  /**
   * The photo to show and analyse: the enhanced copy when [enhance] is ON and
   * the copy exists, otherwise the original. The result points at the chosen
   * file in [path].
   */
  chosen(enhance: boolean): CapturedImage {
    const e = this.enhancedPath;
    if (!enhance || e === null) return this;
    return new CapturedImage({
      path: e,
      side: this.side,
      source: this.source,
      capturedAt: this.capturedAt,
      denomination: this.denomination,
      enhancedPath: e,
    });
  }
}

/** Wrong-side / rejected-photo message (English). */
export class SideError {
  /** The message shown to the user. */
  readonly english: string;
  /** Heading of the pop-up. */
  readonly title: string;
  /** True when the photograph shows no banknote at all. */
  readonly notBanknote: boolean;

  constructor(o: { english: string; title?: string; notBanknote?: boolean }) {
    this.english = o.english;
    this.title = o.title ?? 'WRONG SIDE';
    this.notBanknote = o.notBanknote ?? false;
  }

  /** The photograph is not a banknote. */
  static readonly notABanknote = new SideError({
    title: 'FAKE NOTE',
    notBanknote: true,
    english: 'No security feature was found. The uploaded image is not of Pakistani currency.',
  });

  /** The user scanned the back when the front was expected. */
  static readonly backOnFront = new SideError({
    english: 'This is the BACK of the note. Please scan the FRONT ' + '(Quaid-e-Azam portrait side) first.',
  });

  /** The user scanned the front when the back was expected. */
  static readonly frontOnBack = new SideError({
    english: 'This is the FRONT. Now scan the BACK (building side).',
  });

  /** The back shows another note's monument than the front's denomination. */
  static wrongNote(o: { found: number; scanning: number }): SideError {
    return new SideError({
      english:
        `This back belongs to a Rs ${o.found} note, but the front you ` +
        `scanned is Rs ${o.scanning}. Scan the back of the same note.`,
    });
  }

  /** The front was already scanned and the user scanned the front again. */
  static readonly sameSideTwice = new SideError({
    english: 'You already scanned this side. Now scan the BACK (building side).',
  });
}

/** Options accepted by CaptureState.copyWith. */
export interface CaptureStateCopy {
  front?: CapturedImage | null;
  back?: CapturedImage | null;
  step?: CaptureStep | null;
  busy?: boolean | null;
  error?: string | null;
  basicCameraSide?: NoteSide | null;
  busyMessage?: string | null;
  sideError?: SideError | null;
  enhance?: boolean | null;
  clearError?: boolean;
  clearBusyMessage?: boolean;
}

/** Everything the capture screen needs to know right now (immutable). */
export class CaptureState {
  /** Manual Enhance switch. OFF by default. */
  readonly enhance: boolean;
  /** Accepted photo of the front, or null if not taken yet. */
  readonly front: CapturedImage | null;
  /** Accepted photo of the back, or null if not taken yet. */
  readonly back: CapturedImage | null;
  /** Which step of the flow the user is on. */
  readonly step: CaptureStep;
  /** True while a scan or side check is running. */
  readonly busy: boolean;
  /** Error text to show, if something failed. */
  readonly error: string | null;
  /** Shown on the scanner HUD while busy. */
  readonly busyMessage: string | null;
  /** Wrong side scanned: shown as a pop-up, the photo is not kept. */
  readonly sideError: SideError | null;
  /** Set when the document scanner failed for this side and the plain camera can be offered. */
  readonly basicCameraSide: NoteSide | null;

  constructor(
    o: {
      front?: CapturedImage | null;
      back?: CapturedImage | null;
      step?: CaptureStep;
      busy?: boolean;
      error?: string | null;
      basicCameraSide?: NoteSide | null;
      busyMessage?: string | null;
      sideError?: SideError | null;
      enhance?: boolean;
    } = {},
  ) {
    this.front = o.front ?? null;
    this.back = o.back ?? null;
    this.step = o.step ?? 'front';
    this.busy = o.busy ?? false;
    this.error = o.error ?? null;
    this.basicCameraSide = o.basicCameraSide ?? null;
    this.busyMessage = o.busyMessage ?? null;
    this.sideError = o.sideError ?? null;
    this.enhance = o.enhance ?? false;
  }

  /** The front photo as it will be shown and analysed. */
  get frontToUse(): CapturedImage | null {
    return this.front?.chosen(this.enhance) ?? null;
  }

  /** The back photo as it will be shown and analysed. */
  get backToUse(): CapturedImage | null {
    return this.back?.chosen(this.enhance) ?? null;
  }

  /** True when both sides have been captured. */
  get isComplete(): boolean {
    return this.front !== null && this.back !== null;
  }

  /** Returns the photo for the given [side], or null if missing. */
  imageFor(side: NoteSide): CapturedImage | null {
    return side === 'front' ? this.front : this.back;
  }

  /**
   * Returns a copy with the given fields changed. A null/omitted argument
   * keeps the old value; use [clearError] / [clearBusyMessage] to empty those
   * fields. [clearError] also clears basicCameraSide and sideError.
   */
  copyWith(o: CaptureStateCopy = {}): CaptureState {
    const clearError = o.clearError ?? false;
    const clearBusyMessage = o.clearBusyMessage ?? false;
    return new CaptureState({
      enhance: o.enhance ?? this.enhance,
      front: o.front ?? this.front,
      back: o.back ?? this.back,
      step: o.step ?? this.step,
      busy: o.busy ?? this.busy,
      error: clearError ? null : (o.error ?? this.error),
      basicCameraSide: clearError ? null : (o.basicCameraSide ?? this.basicCameraSide),
      busyMessage: clearBusyMessage ? null : (o.busyMessage ?? this.busyMessage),
      sideError: clearError ? null : (o.sideError ?? this.sideError),
    });
  }
}
