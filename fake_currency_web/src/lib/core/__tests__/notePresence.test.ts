// Port of test/note_presence_test.dart.
import { describe, expect, test } from 'vitest';
import { NotePresence } from '../presence';
import { BoxRect, type YoloClass, YoloDetection } from '../yoloDecoder';

const d = (c: YoloClass, s: number) => new YoloDetection(c, s, new BoxRect(0, 0, 10, 10));

test('striped graphic seen as "500Rs Note 0.786" is rejected', () => {
  const r = NotePresence.rejection([d('rs500', 0.786)], { isFront: true });
  expect(r).toContain('no banknote security features');
});

test('page of text seen as 100Rs/1000Rs is rejected', () => {
  const r = NotePresence.rejection([d('rs100', 0.476), d('rs1000', 0.342)], { isFront: false });
  expect(r).not.toBeNull();
});

test('nothing detected is rejected', () => {
  expect(NotePresence.rejection([], { isFront: true })).toBe('FRONT: YOLO11s found no banknote');
});

test('front with note class and several feature types passes', () => {
  expect(
    NotePresence.rejection(
      [d('rs5000', 0.93), d('sbpSeal', 0.8), d('serialNumber', 0.9), d('serialNumber', 0.88)],
      { isFront: true },
    ),
  ).toBeNull();
});

test('front with only one feature type is rejected', () => {
  expect(NotePresence.rejection([d('rs5000', 0.93), d('sbpSeal', 0.8)], { isFront: true })).not.toBeNull();
});

describe('looksLikeNote (checked right after the first photo)', () => {
  test('striped graphic seen as a note class but no feature → not a note', () => {
    expect(NotePresence.looksLikeNote([d('rs500', 0.786)])).toBe(false);
  });

  test('nothing detected → not a note', () => {
    expect(NotePresence.looksLikeNote([])).toBe(false);
  });

  test('features without any note class → not a note', () => {
    expect(NotePresence.looksLikeNote([d('sbpSeal', 0.9)])).toBe(false);
  });

  test('note class plus one feature → looks like a note', () => {
    expect(NotePresence.looksLikeNote([d('rs100', 0.9), d('sbpSeal', 0.6)])).toBe(true);
  });
});

test('back with note class and seals passes', () => {
  expect(NotePresence.rejection([d('rs5000', 0.9), d('sbpSeal', 0.7)], { isFront: false })).toBeNull();
});
