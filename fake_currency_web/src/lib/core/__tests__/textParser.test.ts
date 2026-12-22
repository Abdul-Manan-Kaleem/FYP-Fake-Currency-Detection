// Port of test/note_text_parser_test.dart.
import { describe, expect, test } from 'vitest';
import { NoteTextParser, OcrLine, SerialRead } from '../textParser';

const lines = (t: string[]) => t.map((s) => new OcrLine(s, 0.9));
const read = (t: string[]) => NoteTextParser.serialFromCrop(lines(t)).text;

describe('serialFromCrop', () => {
  test('plain serial', () => expect(read(['ATG8159424'])).toBe('ATG8159424'));

  test('spaces and punctuation', () => {
    expect(read(['ATG 815-9424'])).toBe('ATG8159424');
  });

  test('ML Kit splits letters and digits into two lines', () => {
    expect(read(['ATG', '8159424'])).toBe('ATG8159424');
  });

  test('progressive serial split into small and large digits', () => {
    expect(read(['ATG815', '9424'])).toBe('ATG8159424');
  });

  test('letter look-alikes inside the digits are corrected', () => {
    expect(read(['ATG8I59O24'])).toBe('ATG8159024');
    expect(read(['ATG8l5S424'])).toBe('ATG8155424');
    expect(read(['ATGB159424'])).toBe('ATG8159424');
  });

  test('digit look-alikes inside the prefix are corrected', () => {
    expect(read(['A7G8159424'])).toBe('ATG8159424');
    expect(read(['0K4718263'])).toBe('OK4718263');
  });

  test('neighbouring note text in the crop is ignored', () => {
    expect(read(['1000', 'ATG8159424'])).toBe('ATG8159424');
    expect(read(['ATG8159424', 'RUPEES'])).toBe('ATG8159424');
  });

  test('two-letter serials', () => expect(read(['AK 4718263'])).toBe('AK4718263'));

  test('does not take 7 digits out of a longer number', () => {
    expect(read(['12345678901'])).toBe('');
  });

  test('genuinely different serials stay different', () => {
    expect(read(['GH3381902']) === read(['GH3381907'])).toBe(false);
  });

  test('nothing usable → empty with zero confidence', () => {
    const r = NoteTextParser.serialFromCrop(lines(['A1']));
    expect(r.isEmpty).toBe(true);
    expect(r.confidence).toBe(0);
    expect(NoteTextParser.serialFromCrop([]).isEmpty).toBe(true);
  });
});

describe('reconcile two OCR passes per region', () => {
  const r = (t: string) => new SerialRead(t, 0.9, { raw: t });

  test('one pass misread, the other matches the second serial → match', () => {
    const [a, b] = NoteTextParser.reconcile([r('ATG8159424'), r('ATG8159421')], [r('ATG8159424'), r('ATG8159424')]);
    expect(a.text).toBe(b.text);
    expect(a.confidence).toBeGreaterThanOrEqual(0.5);
  });

  test('both regions stable but different → real mismatch, confident', () => {
    const [a, b] = NoteTextParser.reconcile([r('GH3381902'), r('GH3381902')], [r('GH3381907'), r('GH3381907')]);
    expect(a.text).toBe('GH3381902');
    expect(b.text).toBe('GH3381907');
    expect(a.confidence).toBeGreaterThanOrEqual(0.5);
    expect(b.confidence).toBeGreaterThanOrEqual(0.5);
  });

  test('passes disagree and nothing lines up → low confidence (unclear)', () => {
    const [a, b] = NoteTextParser.reconcile([r('ATG8159424'), r('ATG8159724')], [r('ATG8159421'), r('ATG8159429')]);
    expect(a.confidence).toBeLessThan(0.5);
    expect(b.confidence).toBeLessThan(0.5);
  });

  test('one pass empty still uses the other', () => {
    const [a, b] = NoteTextParser.reconcile([SerialRead.empty, r('ATG8159424')], [r('ATG8159424'), SerialRead.empty]);
    expect(a.text).toBe('ATG8159424');
    expect(b.text).toBe('ATG8159424');
  });
});

describe('yearFromCrop', () => {
  test('reads a plausible year', () => {
    expect(NoteTextParser.yearFromCrop(lines(['2O22']), { maxYear: 2026 })).toBe('2022');
  });

  test('rejects future or impossible years', () => {
    expect(NoteTextParser.yearFromCrop(lines(['2091']), { maxYear: 2026 })).toBeNull();
  });
});
