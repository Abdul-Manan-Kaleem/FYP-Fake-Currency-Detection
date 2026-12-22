// Port of test/monument_test.dart (labels, engine and side-check parts).
// Skipped: the two MonumentClassifier.teachableMachineInput image tests
// (letterbox / centre-crop preprocessing need images + the TFLite input path).
import { describe, expect, test } from 'vitest';
import { SideError } from '../capture';
import { VerificationEngine } from '../engine';
import { MonumentPrediction, Monuments } from '../labels';
import {
  FeatureDetectionModel,
  ImageQualityModel,
  MonumentResultModel,
  NoteAnalysisModel,
  PrintedYearModel,
  SerialReadModel,
  SideDetectionModel,
  type VerificationResultModel,
} from '../models';
import { NoteSideRules } from '../side';
import { BoxRect, type YoloClass, YoloDetection } from '../yoloDecoder';

const engine = new VerificationEngine({ clock: () => new Date(2026, 9, 31) });
const q = new ImageQualityModel({ blurScore: 0.1, glareScore: 0.05, brightness: 0.5 });

/** A Rs 100 note that passes every physical check. */
const rs100 = (monument: MonumentResultModel | null) =>
  new NoteAnalysisModel({
    isBanknote: true,
    banknoteConfidence: 0.95,
    front: new SideDetectionModel({
      quality: q,
      denomination: 100,
      denominationConfidence: 0.95,
      sbpSeals: new FeatureDetectionModel({ count: 1, confidence: 0.9 }),
      securityThreads: new FeatureDetectionModel({ count: 1, confidence: 0.9 }),
      securityLines: new FeatureDetectionModel({ count: 3, confidence: 0.9 }),
      securityDots: new FeatureDetectionModel({ count: 0, confidence: 1 }),
      printedYear: new PrintedYearModel({ detected: true, value: '2022', confidence: 0.9 }),
      serialNumbers: [
        new SerialReadModel({ text: 'AK4718263', confidence: 0.9 }),
        new SerialReadModel({ text: 'AK4718263', confidence: 0.9 }),
      ],
    }),
    back: new SideDetectionModel({
      quality: q,
      denomination: 100,
      denominationConfidence: 0.95,
      sbpSeals: new FeatureDetectionModel({ count: 3, confidence: 0.9 }),
    }),
    rs5000OnlyReason: 'Only for Rs 5,000 notes',
    monument,
  });

const check = (r: VerificationResultModel) => r.checks.find((c) => c.id === 'monument')!;

describe('labels', () => {
  test('Teachable Machine labels.txt is parsed', () => {
    expect(Monuments.parseLabels('0 monument_10\n1 monument_20\r\n7 invalid\n')).toEqual([
      'monument_10',
      'monument_20',
      'invalid',
    ]);
  });

  test('label to denomination', () => {
    expect(Monuments.denominationOf('monument_100')).toBe(100);
    expect(Monuments.denominationOf('monument_5000')).toBe(5000);
    expect(Monuments.denominationOf('invalid')).toBeNull();
    expect(Monuments.denominationOf('monument_75')).toBeNull();
  });

  test('all seven monuments are mapped', () => {
    expect(Monuments.byDenomination[100]).toBe('Ziarat Residency');
    expect(Monuments.byDenomination[5000]).toBe('Faisal Mosque');
    expect(Object.keys(Monuments.byDenomination).length).toBe(7);
    expect(Monuments.classNames.length).toBe(8);
  });
});

describe('engine', () => {
  test('right monument: PASS, Ziarat Residency matched', () => {
    const r = engine.evaluate(
      rs100(new MonumentResultModel({ modelAvailable: true, verified: true, label: 'monument_100', confidence: 0.91 })),
    );
    expect(check(r).status).toBe('pass');
    expect(check(r).summary).toBe('Back side verified – Ziarat Residency matched');
    expect(r.verdict).toBe('real');
  });

  test('wrong monument at 0.60+ is FAKE even if everything else passes', () => {
    const r = engine.evaluate(
      rs100(new MonumentResultModel({ modelAvailable: true, verified: true, label: 'monument_5000', confidence: 0.83 })),
    );
    expect(check(r).status).toBe('fail');
    expect(r.verdict).toBe('fake');
    expect(r.messages[0]).toBe(
      'Fake note: the monument on the back does not match. A Rs 100 note ' + 'should show Ziarat Residency.',
    );
  });

  test('invalid (blurry copy / no monument) at 0.60+ is FAKE', () => {
    const r = engine.evaluate(
      rs100(new MonumentResultModel({ modelAvailable: true, verified: true, label: 'invalid', confidence: 0.7 })),
    );
    expect(r.verdict).toBe('fake');
  });

  test('confidence below 0.60 never fails and asks for a clearer photo', () => {
    const r = engine.evaluate(
      rs100(new MonumentResultModel({ modelAvailable: true, verified: true, label: 'monument_5000', confidence: 0.45 })),
    );
    expect(check(r).status).toBe('skipped');
    expect(check(r).summary.startsWith('Monument not clear')).toBe(true);
    expect(r.verdict).toBe('real');
  });

  test('unverified model: mismatch is only a WARNING, never FAKE', () => {
    const r = engine.evaluate(
      rs100(new MonumentResultModel({ modelAvailable: true, label: 'monument_5000', confidence: 0.95 })),
    );
    expect(check(r).status).toBe('warning');
    expect(check(r).summary).toContain('preliminary model');
    expect(r.verdict).toBe('real');
  });

  test('denomination the model was not trained on: not checked', () => {
    const r = engine.evaluate(
      rs100(
        new MonumentResultModel({
          modelAvailable: true,
          verified: true,
          label: 'monument_5000',
          confidence: 0.95,
          knownDenominations: [1000, 5000],
        }),
      ),
    );
    expect(check(r).status).toBe('skipped');
    expect(check(r).summary).toContain('not trained on Rs 100');
    expect(r.verdict).toBe('real');
  });

  test('model not installed: not checked, nothing breaks', () => {
    const r = engine.evaluate(rs100(MonumentResultModel.notInstalled()));
    expect(check(r).status).toBe('skipped');
    expect(check(r).summary).toContain('not installed');
    expect(r.verdict).toBe('real');
  });
});

describe('side check with the monument', () => {
  const d = (c: YoloClass, s = 0.8) => new YoloDetection(c, s, new BoxRect(0, 0, 10, 10));
  const m5000 = new MonumentPrediction({ label: 'monument_5000', confidence: 0.9, probabilities: {} });

  test('YOLO unsure + confident monument means back', () => {
    expect(NoteSideRules.classify([d('rs5000', 0.6)], m5000)).toBe('back');
  });

  test('front-only features win over a monument guess', () => {
    expect(NoteSideRules.classify([d('serialNumber'), d('printedYear')], m5000)).toBe('front');
  });

  test('wrong-note message', () => {
    const e = SideError.wrongNote({ found: 5000, scanning: 1000 });
    expect(e.english).toContain('Rs 5000');
    expect(e.english.length).toBeGreaterThan(0);
  });
});
