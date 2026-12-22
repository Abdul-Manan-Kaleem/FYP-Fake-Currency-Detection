// Port of test/yolo_decoder_test.dart.
// Skipped: 'letterbox maps boxes back to the image' (Letterbox lives in
// image_preprocessor.dart, which is image code and not part of core).
import { expect, test } from 'vitest';
import {
  YoloClassValues,
  YoloDecoder,
  yoloClassById,
  yoloClassDenomination,
  yoloClassIsNote,
  yoloClassLabel,
} from '../yoloDecoder';

const a = YoloDecoder.anchors;

/** Builds a [1, 17, 8400] channel-major output with the given anchors. */
function output(rows: Array<[number, number[], number, number]>): Float32Array {
  const out = new Float32Array(17 * a);
  for (const [i, box, cls, score] of rows) {
    for (let k = 0; k < 4; k++) out[k * a + i] = box[k];
    out[(4 + cls) * a + i] = score;
  }
  return out;
}

test('class ids match the exported metadata', () => {
  expect(yoloClassLabel(yoloClassById(4))).toBe('5000Rs Note');
  expect(yoloClassDenomination(yoloClassById(4))).toBe(5000);
  expect(yoloClassLabel(yoloClassById(12))).toBe('serial_number');
  expect(YoloClassValues.length).toBe(YoloDecoder.numClasses);
  expect(YoloClassValues.filter((c) => yoloClassIsNote(c)).length).toBe(7);
});

test('normalized boxes are scaled to 640 input pixels', () => {
  const d = YoloDecoder.decode(output([[0, [0.5, 0.5, 0.25, 0.1], 4, 0.9]]), { normalized: true });
  expect(d.length).toBe(1);
  expect(d[0].cls).toBe('rs5000');
  expect(Math.abs(d[0].box.left - 240)).toBeLessThan(1e-3);
  expect(Math.abs(d[0].box.right - 400)).toBeLessThan(1e-3);
  expect(Math.abs(d[0].box.top - 288)).toBeLessThan(1e-3);
});

test('scores at or below 0.25 are dropped', () => {
  const d = YoloDecoder.decode(output([[0, [0.5, 0.5, 0.1, 0.1], 8, 0.25]]), { normalized: true });
  expect(d).toEqual([]);
});

test('NMS removes same-class overlaps but keeps other classes', () => {
  const d = YoloDecoder.decode(
    output([
      [0, [0.5, 0.5, 0.2, 0.2], 8, 0.9],
      [1, [0.505, 0.5, 0.2, 0.2], 8, 0.8], // duplicate seal
      [2, [0.505, 0.5, 0.2, 0.2], 11, 0.7], // thread at the same place
      [3, [0.1, 0.1, 0.05, 0.05], 8, 0.6], // separate seal
    ]),
    { normalized: true },
  );
  expect(d.filter((x) => x.cls === 'sbpSeal').length).toBe(2);
  expect(d.filter((x) => x.cls === 'securityThread').length).toBe(1);
});

// Extra (no Dart counterpart): classMax sees sub-threshold scores.
test('classMax reports the best score per class, even below 0.25', () => {
  const m = YoloDecoder.classMax(output([[5, [0.5, 0.5, 0.1, 0.1], 9, 0.125]]));
  expect(m.length).toBe(13);
  expect(m[9]).toBeCloseTo(0.125, 6);
  expect(m[0]).toBe(0);
});
