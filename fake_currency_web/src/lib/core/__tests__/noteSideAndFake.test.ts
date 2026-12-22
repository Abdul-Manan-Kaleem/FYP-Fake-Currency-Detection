// Port of test/note_side_and_fake_test.dart.
import { describe, expect, test } from 'vitest';
import { SideError } from '../capture';
import { VerificationEngine } from '../engine';
import {
  AnomalyModel,
  CounterfeitCnnModel,
  FeatureDetectionModel,
  ImageQualityModel,
  MicroprintModel,
  NoteAnalysisModel,
  PrintedYearModel,
  SerialReadModel,
  SideDetectionModel,
  verdictIsConclusive,
  verdictLabel,
} from '../models';
import { NoteSideRules } from '../side';
import { BoxRect, type YoloClass, YoloDetection } from '../yoloDecoder';

const d = (c: YoloClass, s = 0.8) => new YoloDetection(c, s, new BoxRect(0, 0, 10, 10));

describe('front / back from YOLO features', () => {
  test('front: serials + year + thread (all notes with a thread)', () => {
    expect(
      NoteSideRules.classify([
        d('rs5000', 0.95),
        d('serialNumber'),
        d('serialNumber'),
        d('printedYear'),
        d('securityThread'),
        d('sbpSeal'),
      ]),
    ).toBe('front');
  });

  test('front of Rs 10 (no thread, no lines/dots): serials + year', () => {
    expect(NoteSideRules.classify([d('rs10'), d('serialNumber'), d('printedYear')])).toBe('front');
  });

  test('back: three seals and no front-only feature', () => {
    expect(
      NoteSideRules.classify([d('rs1000', 0.89), d('sbpSeal', 0.93), d('sbpSeal', 0.78), d('sbpSeal', 0.93)]),
    ).toBe('back');
  });

  test('weak front-only boxes do not turn a back into a front', () => {
    expect(
      NoteSideRules.classify([
        d('sbpSeal'),
        d('sbpSeal'),
        d('sbpSeal'),
        d('serialNumber', 0.2),
        d('printedYear', 0.3),
      ]),
    ).toBe('back');
  });

  test('nothing recognisable → unknown (analysis decides)', () => {
    expect(NoteSideRules.classify([d('rs500', 0.6)])).toBe('unknown');
    expect(NoteSideRules.classify([])).toBe('unknown');
  });
});

test('wrong-side messages are English and non-empty', () => {
  expect(SideError.backOnFront.english).toContain('BACK of the note');
  expect(SideError.frontOnBack.english).toContain('building side');
  expect(SideError.sameSideTwice.english).toContain('already scanned');
  for (const e of [SideError.backOnFront, SideError.frontOnBack, SideError.sameSideTwice]) {
    expect(e.english.length).toBeGreaterThan(0);
  }
});

describe('photocopy → Fake note', () => {
  const engine = new VerificationEngine({ clock: () => new Date(2026, 9, 31) });

  test('any denomination on paper is FAKE with an English message', () => {
    const r = engine.evaluate(
      new NoteAnalysisModel({
        isBanknote: false,
        banknoteConfidence: 0,
        rejectionKind: 'photocopy',
        rejectionReasons: ['FRONT: white paper border / printer paper around the note'],
      }),
    );
    expect(r.verdict).toBe('fake');
    expect(verdictLabel(r.verdict)).toBe('FAKE NOTE');
    expect(verdictIsConclusive(r.verdict)).toBe(true);
    expect(r.confidence.band).toBe('counterfeit');
    expect(r.messages[0]).toContain('photocopy or printout');
    expect(r.messages.join(' ')).not.toContain('A4');
  });

  test('a page with no note is still "not a note", not fake', () => {
    const r = engine.evaluate(
      new NoteAnalysisModel({
        isBanknote: false,
        banknoteConfidence: 0,
        rejectionKind: 'no_note',
        rejectionReasons: ['FRONT: YOLO11s found no banknote'],
      }),
    );
    expect(r.verdict).toBe('notBanknote');
  });
});

test('Rs 5,000 passes with unreadable microprint and says so', () => {
  const engine = new VerificationEngine({ clock: () => new Date(2026, 9, 31) });
  const q = new ImageQualityModel({ blurScore: 0.1, glareScore: 0.05, brightness: 0.5 });
  const r = engine.evaluate(
    new NoteAnalysisModel({
      isBanknote: true,
      banknoteConfidence: 0.95,
      front: new SideDetectionModel({
        quality: q,
        denomination: 5000,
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
        denomination: 5000,
        denominationConfidence: 0.95,
        sbpSeals: new FeatureDetectionModel({ count: 3, confidence: 0.9 }),
      }),
      anomaly: new AnomalyModel({ anomalyScore: 0.05 }),
      counterfeitCnn: new CounterfeitCnnModel({ frontCounterfeit: 0.05, backCounterfeit: 0.05 }),
      microprint: new MicroprintModel({ expected: 5000, occurrences: 0, source: 'scan' }),
    }),
  );
  expect(r.verdict).toBe('real');
  expect(r.confidence.percentage).toBeGreaterThanOrEqual(85);
  expect(r.checks.find((c) => c.id === 'microprint')!.status).toBe('skipped');
  expect(r.messages.join(' ')).toContain('Microprint could not be read');
});
