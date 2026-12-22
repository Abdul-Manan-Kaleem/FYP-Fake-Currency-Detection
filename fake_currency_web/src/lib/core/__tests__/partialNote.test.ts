// Port of test/partial_note_test.dart.
import { describe, expect, test } from 'vitest';
import { PartialNoteDetector } from '../presence';

const check = (aspect: number, denom: number, score = 0.9) =>
  PartialNoteDetector.rejection({ side: 'FRONT', aspectRatio: aspect, denomination: denom, noteScore: score });

const notes = [10, 20, 50, 100, 500, 1000, 5000];

for (const d of notes) {
  const [len, h] = PartialNoteDetector.noteSizesMm[d];
  const ratio = (l: number, hh: number) => (l > hh ? l / hh : hh / l);

  describe(`Rs ${d} (${len}x${h} mm)`, () => {
    test('whole note passes', () => {
      expect(check(ratio(len, h), d)).toBeNull();
    });

    test('whole note with a little background (+6% each way) passes', () => {
      expect(check(ratio(len * 1.06 + 6, h * 1.06 + 6), d)).toBeNull();
    });

    test('left or right half is rejected', () => {
      expect(check(ratio(len / 2, h), d)).toContain('only part');
    });

    test('three quarters is rejected', () => {
      expect(check(ratio(len * 0.72, h), d)).not.toBeNull();
    });

    test('top or bottom half is rejected', () => {
      expect(check(ratio(len, h / 2), d)).toContain('top or bottom');
    });
  });
}

test('uncertain denomination uses the generic note range', () => {
  expect(check(2.2, 5000, 0.3)).toBeNull();
  expect(check(1.2, 5000, 0.3)).not.toBeNull();
});

test('guidance tells the user what to do', () => {
  expect(PartialNoteDetector.guidance[0]).toBe('What to do:');
});
