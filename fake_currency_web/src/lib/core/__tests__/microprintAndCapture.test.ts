// Pure parts of test/microprint_test.dart and test/enhance_test.dart.
// Skipped: microprint 'edge strips' (image cropping) and enhance 'enhancing
// makes a new file' (image file I/O).
import { describe, expect, test } from 'vitest';
import { CaptureState, CapturedImage } from '../capture';
import { VerificationEngine } from '../engine';
import {
  FeatureDetectionModel,
  ImageQualityModel,
  type MicroprintModel,
  NoteAnalysisModel,
  PrintedYearModel,
  SerialReadModel,
  SideDetectionModel,
} from '../models';
import { MicroprintRules } from '../microprint';

const evalMp = (expected: number, texts: string[]) => MicroprintRules.evaluate(expected, texts, { source: 'scan' });

describe('counting the repeated border text', () => {
  test('run-together microprint is counted', () => {
    expect(evalMp(5000, ['500050005000500050005000']).occurrences).toBe(6);
  });

  test('spaced and split across strips', () => {
    expect(evalMp(1000, ['1000 1000', 'x 1000 ·', '1000']).occurrences).toBe(4);
  });

  test('OCR look-alikes are corrected (O→0, I→1)', () => {
    expect(evalMp(1000, ['1OOO I000 1000']).occurrences).toBe(3);
  });

  test('Rs 500 microprint', () => {
    expect(evalMp(500, ['500 500 500 500']).occurrences).toBe(4);
  });

  test('a single corner numeral is not microprint', () => {
    expect(evalMp(5000, ['5000']).occurrences).toBeLessThan(3);
  });

  test('a different value clearly repeated is a conflict', () => {
    const m = evalMp(5000, ['1000100010001000']);
    expect(m.occurrences).toBe(0);
    expect(m.conflicting).toBe(1000);
    expect(m.conflictingOccurrences).toBe(4);
  });

  test('"500" inside "5000" is not a conflict on a Rs 5,000', () => {
    expect(evalMp(5000, ['5000 5000 5000']).conflicting).toBeNull();
  });

  test('no conflict is reported when the expected value is present', () => {
    expect(evalMp(1000, ['1000 1000 1000 5000 5000 5000']).conflicting).toBeNull();
  });
});

describe('microprint engine check', () => {
  const engine = new VerificationEngine({ clock: () => new Date(2026, 9, 25) });
  const q = new ImageQualityModel({ blurScore: 0.1, glareScore: 0.05, brightness: 0.5 });

  const note = (denom: number, microprint: MicroprintModel | null = null) =>
    new NoteAnalysisModel({
      isBanknote: true,
      banknoteConfidence: 0.95,
      front: new SideDetectionModel({
        quality: q,
        denomination: denom,
        denominationConfidence: 0.95,
        sbpSeals: new FeatureDetectionModel({ count: 1, confidence: 0.9 }),
        securityThreads: new FeatureDetectionModel({ count: 1, confidence: 0.9 }),
        securityLines: new FeatureDetectionModel({ count: 0, confidence: 1 }),
        securityDots: new FeatureDetectionModel({ count: 3, confidence: 0.9 }),
        printedYear: new PrintedYearModel({ detected: true, value: '2022', confidence: 0.9 }),
        serialNumbers: [
          new SerialReadModel({ text: 'AK4718263', confidence: 0.9 }),
          new SerialReadModel({ text: 'AK4718263', confidence: 0.9 }),
        ],
      }),
      back: new SideDetectionModel({
        quality: q,
        denomination: denom,
        denominationConfidence: 0.95,
        sbpSeals: new FeatureDetectionModel({ count: 3, confidence: 0.9 }),
      }),
      rs5000OnlyReason: 'Only for Rs 5,000 notes',
      microprint,
    });

  const check = (a: NoteAnalysisModel) => engine.evaluate(a).checks.find((c) => c.id === 'microprint')!;

  test('read 3+ times → pass', () => {
    expect(check(note(5000, evalMp(5000, ['5000 5000 5000 5000']))).status).toBe('pass');
  });

  test('too small to read → not checked (never fake)', () => {
    const a = note(5000, evalMp(5000, ['50']));
    expect(check(a).status).toBe('skipped');
    expect(check(a).summary).toContain('close-up');
  });

  test('different denomination repeated → fail', () => {
    expect(check(note(5000, evalMp(5000, ['1000100010001000']))).status).toBe('fail');
  });

  for (const denom of [10, 20, 50, 100, 500, 1000]) {
    test(`Rs ${denom} → no microprint row`, () => {
      const r = engine.evaluate(note(denom));
      expect(r.checks.some((c) => c.id === 'microprint')).toBe(false);
    });
  }

  test('close-up result replaces the scan result', () => {
    const a = note(5000, evalMp(5000, ['50'])).withMicroprint(
      MicroprintRules.evaluate(5000, ['5000 5000 5000 5000'], { source: 'close-up' }),
    );
    const c = check(a);
    expect(c.status).toBe('pass');
    expect(c.summary).toContain('close-up');
  });
});

describe('manual Enhance switch', () => {
  const photo = (enhanced: string | null = null) =>
    new CapturedImage({
      path: 'orig.jpg',
      side: 'front',
      source: 'camera',
      capturedAt: new Date(2026, 10, 24),
      enhancedPath: enhanced,
    });

  test('OFF by default: the original photo is the one checked', () => {
    expect(new CaptureState().enhance).toBe(false);
    const c = new CaptureState({ front: photo('orig_enhanced.jpg') });
    expect(c.frontToUse!.path).toBe('orig.jpg');
  });

  test('ON uses the enhanced copy, OFF goes back to the original', () => {
    const p = photo('orig_enhanced.jpg');
    expect(p.chosen(true).path).toBe('orig_enhanced.jpg');
    expect(p.chosen(false).path).toBe('orig.jpg');
  });

  test('ON without a copy falls back to the original', () => {
    expect(photo().chosen(true).path).toBe('orig.jpg');
  });

  test('copyWith keeps and changes the switch', () => {
    const on = new CaptureState().copyWith({ enhance: true });
    expect(on.enhance).toBe(true);
    expect(on.copyWith({ busy: true }).enhance).toBe(true);
    expect(on.copyWith({ enhance: false }).enhance).toBe(false);
  });
});
