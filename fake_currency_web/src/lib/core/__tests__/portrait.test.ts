// Port of test/portrait_and_history_test.dart (portrait parts only).
// Skipped: the 'scan history' group (ScanRecord / CSV export are not part of core).
import { describe, expect, test } from 'vitest';
import { VerificationEngine } from '../engine';
import { Portraits, argmaxPrediction, faceLabelFromProbs } from '../labels';
import {
  FeatureDetectionModel,
  ImageQualityModel,
  MonumentResultModel,
  NoteAnalysisModel,
  PortraitResultModel,
  PrintedYearModel,
  SerialReadModel,
  SideDetectionModel,
  type VerificationResultModel,
} from '../models';

const engine = new VerificationEngine({ clock: () => new Date(2026, 10, 25) });
const q = new ImageQualityModel({ blurScore: 0.1, glareScore: 0.05, brightness: 0.5 });
const goodMonument = new MonumentResultModel({
  modelAvailable: true,
  verified: true,
  label: 'monument_100',
  confidence: 0.91,
});

/** A Rs 100 note that passes every physical check and the monument check. */
const rs100 = (portrait: PortraitResultModel | null) =>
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
    monument: goodMonument,
    portrait,
  });

const portraitCheck = (r: VerificationResultModel) => r.checks.find((c) => c.id === 'portrait')!;

describe('portrait labels', () => {
  test('label to denomination', () => {
    expect(Portraits.denominationOf('portrait_100')).toBe(100);
    expect(Portraits.denominationOf('portrait_5000')).toBe(5000);
    expect(Portraits.denominationOf('invalid')).toBeNull();
    expect(Portraits.denominationOf('portrait_75')).toBeNull();
  });

  test('all seven values plus invalid', () => {
    expect(Portraits.classNames.length).toBe(8);
  });
});

describe('portrait check', () => {
  test('right portrait: PASS and the note stays REAL', () => {
    const r = engine.evaluate(
      rs100(new PortraitResultModel({ modelAvailable: true, verified: true, label: 'portrait_100', confidence: 0.93 })),
    );
    expect(portraitCheck(r).status).toBe('pass');
    expect(portraitCheck(r).summary).toContain('Quaid-e-Azam portrait matched');
    expect(r.verdict).toBe('real');
  });

  test('wrong portrait design at 0.60+ is FAKE even if all else passes', () => {
    const r = engine.evaluate(
      rs100(new PortraitResultModel({ modelAvailable: true, verified: true, label: 'portrait_5000', confidence: 0.84 })),
    );
    expect(portraitCheck(r).status).toBe('fail');
    expect(r.verdict).toBe('fake');
    expect(r.messages[0]).toContain('Quaid-e-Azam portrait');
  });

  test('invalid (not a front) at 0.60+ is FAKE', () => {
    const r = engine.evaluate(
      rs100(new PortraitResultModel({ modelAvailable: true, verified: true, label: 'invalid', confidence: 0.8 })),
    );
    expect(r.verdict).toBe('fake');
  });

  test('confidence below 0.60 never fails', () => {
    const r = engine.evaluate(
      rs100(new PortraitResultModel({ modelAvailable: true, verified: true, label: 'portrait_5000', confidence: 0.4 })),
    );
    expect(portraitCheck(r).status).toBe('skipped');
    expect(r.verdict).toBe('real');
  });

  test('preliminary (unverified) model: only a warning', () => {
    const r = engine.evaluate(
      rs100(new PortraitResultModel({ modelAvailable: true, label: 'portrait_5000', confidence: 0.95 })),
    );
    expect(portraitCheck(r).status).toBe('warning');
    expect(r.verdict).toBe('real');
  });

  test('model not installed: not checked, nothing breaks', () => {
    const r = engine.evaluate(rs100(PortraitResultModel.notInstalled()));
    expect(portraitCheck(r).status).toBe('skipped');
    expect(r.verdict).toBe('real');
  });

  test('portrait and monument both appear in the checks list', () => {
    const r = engine.evaluate(
      rs100(new PortraitResultModel({ modelAvailable: true, verified: true, label: 'portrait_100', confidence: 0.9 })),
    );
    const ids = r.checks.map((c) => c.id);
    expect(ids).toContain('portrait');
    expect(ids).toContain('monument');
  });

  test('portrait result survives a JSON round trip', () => {
    const a = rs100(
      new PortraitResultModel({ modelAvailable: true, verified: true, label: 'portrait_100', confidence: 0.9 }),
    );
    const b = NoteAnalysisModel.fromJson(JSON.parse(JSON.stringify(a.toJson())));
    expect(b.portrait!.label).toBe('portrait_100');
    expect(b.portrait!.denomination).toBe(100);
  });
});

describe('portrait face check (genuine Quaid-e-Azam vs changed)', () => {
  const face = (
    label: string | null,
    conf: number,
    o: { verified?: boolean; design?: string; designConf?: number } = {},
  ) =>
    new PortraitResultModel({
      modelAvailable: true,
      verified: true,
      label: o.design ?? 'portrait_100',
      confidence: o.designConf ?? 0.93,
      faceAvailable: true,
      faceLabel: label,
      faceConfidence: conf,
      faceVerified: o.verified ?? true,
    });

  test('genuine face and right design: PASS, note stays REAL', () => {
    const r = engine.evaluate(rs100(face('genuine', 0.95)));
    expect(portraitCheck(r).status).toBe('pass');
    expect(r.verdict).toBe('real');
  });

  test('another person / glasses / earrings / nose pin / expression: FAIL, FAKE', () => {
    const r = engine.evaluate(rs100(face('tampered', 0.88)));
    expect(portraitCheck(r).status).toBe('fail');
    expect(portraitCheck(r).summary).toContain('not the genuine Quaid-e-Azam portrait');
    expect(r.verdict).toBe('fake');
  });

  test('tampered even when the front design matches is still FAKE', () => {
    const r = engine.evaluate(rs100(face('tampered', 0.75, { design: 'portrait_100', designConf: 0.99 })));
    expect(r.verdict).toBe('fake');
  });

  test('tampered below 60% is not a fail (take a clearer photo)', () => {
    const r = engine.evaluate(rs100(face('tampered', 0.55)));
    expect(portraitCheck(r).status).toBe('skipped');
    expect(r.verdict).toBe('real');
  });

  test('unverified face model only warns', () => {
    const r = engine.evaluate(rs100(face('tampered', 0.9, { verified: false })));
    expect(portraitCheck(r).status).toBe('warning');
  });

  test('a wrong front design still fails even if the face looks genuine', () => {
    const r = engine.evaluate(rs100(face('genuine', 0.95, { design: 'portrait_5000', designConf: 0.9 })));
    expect(portraitCheck(r).status).toBe('fail');
    expect(r.verdict).toBe('fake');
  });

  test('face result survives a JSON round trip', () => {
    const a = rs100(face('tampered', 0.8));
    const b = NoteAnalysisModel.fromJson(a.toJson());
    expect(b.portrait!.faceAvailable).toBe(true);
    expect(b.portrait!.faceLabel).toBe('tampered');
    expect(b.portrait!.faceConfidence).toBeCloseTo(0.8, 9);
  });
});

// Extra (no Dart counterpart): the pure classify rules of PortraitClassifier.
describe('classifier output rules', () => {
  test('argmax picks the first highest class and clamps the confidence', () => {
    const p = argmaxPrediction([0.1, 0.7, 0.7, 0.2], ['a', 'b', 'c', 'd']);
    expect(p.label).toBe('b');
    expect(p.confidence).toBeCloseTo(0.7, 9);
    expect(p.probabilities).toEqual({ a: 0.1, b: 0.7, c: 0.7, d: 0.2 });
    expect(argmaxPrediction([1.2, 0.1], ['x', 'y']).confidence).toBe(1);
  });

  test('face model with a threshold: tampered at or above it', () => {
    const p = faceLabelFromProbs([0.3, 0.7], ['genuine', 'tampered'], 0.7);
    expect(p.label).toBe('tampered');
    expect(p.confidence).toBeCloseTo(0.7, 9);
  });

  test('face model with a threshold: genuine confidence falls from 1.0 to 0.6', () => {
    expect(faceLabelFromProbs([1, 0], ['genuine', 'tampered'], 0.5).confidence).toBeCloseTo(1, 9);
    const p = faceLabelFromProbs([0.75, 0.25], ['genuine', 'tampered'], 0.5);
    expect(p.label).toBe('genuine');
    expect(p.confidence).toBeCloseTo(0.8, 9);
    expect(faceLabelFromProbs([0.5, 0.4999999], ['genuine', 'tampered'], 0.5).confidence).toBeCloseTo(0.6, 5);
  });

  test('face model without a threshold uses argmax', () => {
    const p = faceLabelFromProbs([0.3, 0.7], ['genuine', 'tampered']);
    expect(p.label).toBe('tampered');
    expect(p.isGenuine).toBe(false);
  });
});
