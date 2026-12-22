/**
 * Turns the raw YOLO11s output numbers into a list of detections.
 *
 * In: the model's output tensor, channel-major `[1, 4 + 13, 8400]`
 * (value(c, a) = output[c * 8400 + a]; rows 0-3 are cx, cy, w, h, rows 4-16
 * the 13 class scores). Out: a short list of YoloDetection after
 * class-aware NMS. Port of data/on_device/yolo_decoder.dart.
 */

/** Class names (Dart enum members), in model output order. */
export type YoloClass =
  | 'rs1000'
  | 'rs100'
  | 'rs10'
  | 'rs20'
  | 'rs5000'
  | 'rs500'
  | 'rs50'
  | 'printedYear'
  | 'sbpSeal'
  | 'securityDots'
  | 'securityLines'
  | 'securityThread'
  | 'serialNumber';

/** All classes in id order (Dart `YoloClass.values`). */
export const YoloClassValues = [
  'rs1000',
  'rs100',
  'rs10',
  'rs20',
  'rs5000',
  'rs500',
  'rs50',
  'printedYear',
  'sbpSeal',
  'securityDots',
  'securityLines',
  'securityThread',
  'serialNumber',
] as const satisfies readonly YoloClass[];

/** Data carried by each class: id, model label, denomination (notes only). */
export interface YoloClassInfo {
  /** Position of this class in the model output (0-12). */
  readonly id: number;
  /** Name used by the model, also shown in messages. */
  readonly label: string;
  /** Set for the seven note classes, null for security-feature classes. */
  readonly denomination: number | null;
}

/** Class IDs exactly as embedded in the exported model's metadata.json. */
export const YoloClassInfo: Readonly<Record<YoloClass, YoloClassInfo>> = {
  rs1000: { id: 0, label: '1000Rs Note', denomination: 1000 },
  rs100: { id: 1, label: '100Rs Note', denomination: 100 },
  rs10: { id: 2, label: '10Rs Note', denomination: 10 },
  rs20: { id: 3, label: '20Rs Note', denomination: 20 },
  rs5000: { id: 4, label: '5000Rs Note', denomination: 5000 },
  rs500: { id: 5, label: '500Rs Note', denomination: 500 },
  rs50: { id: 6, label: '50Rs Note', denomination: 50 },
  printedYear: { id: 7, label: 'printed_year', denomination: null },
  sbpSeal: { id: 8, label: 'sbp_seal', denomination: null },
  securityDots: { id: 9, label: 'security_dots', denomination: null },
  securityLines: { id: 10, label: 'security_lines', denomination: null },
  securityThread: { id: 11, label: 'security_thread', denomination: null },
  serialNumber: { id: 12, label: 'serial_number', denomination: null },
};

/** Position of [c] in the model output. */
export function yoloClassId(c: YoloClass): number {
  return YoloClassInfo[c].id;
}

/** Model label of [c] (e.g. '5000Rs Note'). */
export function yoloClassLabel(c: YoloClass): string {
  return YoloClassInfo[c].label;
}

/** Denomination of a note class, null for feature classes. */
export function yoloClassDenomination(c: YoloClass): number | null {
  return YoloClassInfo[c].denomination;
}

/** True for the seven denomination classes. */
export function yoloClassIsNote(c: YoloClass): boolean {
  return YoloClassInfo[c].denomination !== null;
}

/** Looks up a class by its model output index (Dart `YoloClass.byId`). Throws when out of range. */
export function yoloClassById(id: number): YoloClass {
  const c = YoloClassValues[id];
  if (c === undefined) throw new RangeError(`Invalid YoloClass id ${id}`);
  return c;
}

/** Axis-aligned box in pixel coordinates of whatever image it refers to. */
export class BoxRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;

  constructor(left: number, top: number, right: number, bottom: number) {
    this.left = left;
    this.top = top;
    this.right = right;
    this.bottom = bottom;
  }

  /** Box width in pixels. */
  get width(): number {
    return this.right - this.left;
  }

  /** Box height in pixels. */
  get height(): number {
    return this.bottom - this.top;
  }

  /** Box area in square pixels (never negative). */
  get area(): number {
    return Math.max(0, this.width) * Math.max(0, this.height);
  }

  /** IoU with [o], from 0 (no overlap) to 1 (identical). */
  iou(o: BoxRect): number {
    const w = Math.min(this.right, o.right) - Math.max(this.left, o.left);
    const h = Math.min(this.bottom, o.bottom) - Math.max(this.top, o.top);
    if (w <= 0 || h <= 0) return 0;
    const inter = w * h;
    return inter / (this.area + o.area - inter);
  }

  /** New box with [fx] applied to the x edges and [fy] to the y edges. */
  map(fx: (v: number) => number, fy: (v: number) => number): BoxRect {
    return new BoxRect(fx(this.left), fy(this.top), fx(this.right), fy(this.bottom));
  }

  toString(): string {
    return `[${this.left.toFixed(0)}, ${this.top.toFixed(0)}, ${this.right.toFixed(0)}, ${this.bottom.toFixed(0)}]`;
  }
}

/** One thing YOLO found: its class, confidence and box. */
export class YoloDetection {
  readonly cls: YoloClass;
  /** Confidence from 0 to 1. */
  readonly score: number;
  readonly box: BoxRect;

  constructor(cls: YoloClass, score: number, box: BoxRect) {
    this.cls = cls;
    this.score = score;
    this.box = box;
  }

  toString(): string {
    return `${yoloClassId(this.cls)}:${yoloClassLabel(this.cls)} ${this.score.toFixed(3)} ${this.box.toString()}`;
  }
}

/**
 * Decodes the raw `[1, 4 + nc, anchors]` Ultralytics head (no NMS in graph).
 * Mirrors Ultralytics `non_max_suppression` defaults: conf 0.25, IoU 0.7,
 * class-aware, max 300.
 */
export abstract class YoloDecoder {
  /** 7 note denominations + 6 security-feature classes. */
  static readonly numClasses = 13;
  /** Candidate box positions per image for a 640x640 YOLO input. */
  static readonly anchors = 8400;
  /** Scores at or below 0.25 are ignored. */
  static readonly defaultConf = 0.25;
  /** Same-class boxes overlapping more than 0.7 IoU are duplicates. */
  static readonly defaultIou = 0.7;
  /** Keep at most this many detections. */
  static readonly maxDetections = 300;

  /** Highest score each class reached on any anchor (including sub-threshold scores). */
  static classMax(output: Float32Array): number[] {
    const anchors = YoloDecoder.anchors;
    const out: number[] = [];
    for (let c = 0; c < YoloDecoder.numClasses; c++) {
      let m = 0.0;
      const base = (4 + c) * anchors;
      for (let a = 0; a < anchors; a++) {
        if (output[base + a] > m) m = output[base + a];
      }
      out.push(m);
    }
    return out;
  }

  /**
   * [output] is channel-major: value(c, a) = output[c * anchors + a].
   * Boxes are cx, cy, w, h; when [normalized] they are 0-1 of [inputSize].
   * Returned boxes are in letterboxed input pixels (0..inputSize).
   */
  static decode(
    output: Float32Array,
    o: { normalized: boolean; inputSize?: number; conf?: number; iou?: number },
  ): YoloDetection[] {
    const anchors = YoloDecoder.anchors;
    const numClasses = YoloDecoder.numClasses;
    const inputSize = o.inputSize ?? 640;
    const conf = o.conf ?? YoloDecoder.defaultConf;
    const iou = o.iou ?? YoloDecoder.defaultIou;
    if (output.length !== (4 + numClasses) * anchors) {
      throw new RangeError(`YOLO output has ${output.length} values, expected ${(4 + numClasses) * anchors}`);
    }
    const scale = o.normalized ? inputSize : 1.0;
    const candidates: YoloDetection[] = [];

    for (let a = 0; a < anchors; a++) {
      let best = -1;
      let bestScore = conf;
      for (let c = 0; c < numClasses; c++) {
        const s = output[(4 + c) * anchors + a];
        if (s > bestScore) {
          bestScore = s;
          best = c;
        }
      }
      if (best < 0) continue;
      const cx = output[a] * scale;
      const cy = output[anchors + a] * scale;
      const w = output[2 * anchors + a] * scale;
      const h = output[3 * anchors + a] * scale;
      candidates.push(
        new YoloDetection(yoloClassById(best), bestScore, new BoxRect(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)),
      );
    }

    // NMS: highest score first; drop same-class boxes overlapping a kept one by > iou.
    // Array.prototype.sort is stable, like Dart's List.sort for this use (ties keep anchor order).
    candidates.sort((x, y) => y.score - x.score);
    const kept: YoloDetection[] = [];
    for (const d of candidates) {
      const suppressed = kept.some((k) => k.cls === d.cls && k.box.iou(d.box) > iou);
      if (!suppressed) kept.push(d);
      if (kept.length >= YoloDecoder.maxDetections) break;
    }
    return kept;
  }
}
