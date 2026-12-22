// Port of test/verification_engine_test.dart.
import { describe, expect, test } from 'vitest';
import { VerificationEngine } from '../engine';
import {
  AnomalyModel,
  CounterfeitCnnModel,
  type FeatureCheckId,
  type FeatureCheckModel,
  FeatureDetectionModel,
  ImageQualityModel,
  NoteAnalysisModel,
  PrintedYearModel,
  SerialReadModel,
  SideDetectionModel,
  VerificationResultModel,
} from '../models';
import { kSmallCnnEnabled } from '../rules';
import { type SampleAnalysis, sampleAnalysis } from './fixtures/sampleAnalyses';

const engine = new VerificationEngine({ clock: () => new Date(2026, 9, 8) });

const run = (s: SampleAnalysis): VerificationResultModel =>
  engine.evaluate(NoteAnalysisModel.fromJson(sampleAnalysis(s).toJson()));

const find = (r: VerificationResultModel, id: FeatureCheckId): FeatureCheckModel => {
  const c = r.checks.find((x) => x.id === id);
  if (c === undefined) throw new Error(`no check ${id}`);
  return c;
};

describe('sample detector outputs score as expected', () => {
  test('clean Rs 5000 → PASSED APP CHECKS at 96%', () => {
    const r = run('authentic5000');
    expect(r.verdict).toBe('real');
    expect(r.confidence.percentage).toBe(96);
    expect(r.denomination).toBe(5000);
    expect(r.checks.filter((c) => c.status !== 'skipped').every((c) => c.passed)).toBe(true);
  });

  test('mismatched serials → FAKE at 32%', () => {
    const r = run('mismatchedSerials');
    expect(r.verdict).toBe('fake');
    expect(r.confidence.percentage).toBe(32);
    const serial = find(r, 'serialNumber');
    expect(serial.failed).toBe(true);
    expect(serial.serialComparison!.mismatchCount).toBe(2);
  });

  test('missing back seals → FAKE at 58%', () => {
    const r = run('missingBackSeals');
    expect(r.verdict).toBe('fake');
    expect(r.confidence.percentage).toBe(58);
  });

  test('blurry → unable to verify at 0%', () => {
    const r = run('blurry');
    expect(r.verdict).toBe('unableToVerify');
    expect(r.confidence.percentage).toBe(0);
  });

  test('not a banknote → rejection', () => {
    const r = run('notBanknote');
    expect(r.verdict).toBe('notBanknote');
    expect(r.isBanknote).toBe(false);
  });
});

describe('rules', () => {
  const front = (
    o: {
      denom?: number;
      lines?: number;
      dots?: number;
      threads?: number;
      seals?: number;
      serials?: string[];
      serialConf?: number;
      year?: string | null;
    } = {},
  ): SideDetectionModel => {
    const year = o.year === undefined ? '2020' : o.year;
    return new SideDetectionModel({
      quality: new ImageQualityModel({ blurScore: 0.1, glareScore: 0.1, brightness: 0.5 }),
      denomination: o.denom ?? 100,
      denominationConfidence: 0.95,
      sbpSeals: new FeatureDetectionModel({ count: o.seals ?? 1, confidence: 0.95 }),
      securityThreads: new FeatureDetectionModel({ count: o.threads ?? 1, confidence: 0.95 }),
      securityLines: new FeatureDetectionModel({ count: o.lines ?? 3, confidence: 0.95 }),
      securityDots: new FeatureDetectionModel({ count: o.dots ?? 0, confidence: 0.95 }),
      printedYear: year === null ? null : new PrintedYearModel({ detected: true, value: year, confidence: 0.95 }),
      serialNumbers: (o.serials ?? ['AB4718263', 'AB4718263']).map(
        (s) => new SerialReadModel({ text: s, confidence: o.serialConf ?? 0.95 }),
      ),
    });
  };

  const back = (o: { denom?: number; seals?: number } = {}): SideDetectionModel =>
    new SideDetectionModel({
      quality: new ImageQualityModel({ blurScore: 0.1, glareScore: 0.1, brightness: 0.5 }),
      denomination: o.denom ?? 100,
      denominationConfidence: 0.95,
      sbpSeals: new FeatureDetectionModel({ count: o.seals ?? 3, confidence: 0.95 }),
    });

  const evalNote = (f: SideDetectionModel, b: SideDetectionModel, anomaly = 0.05) =>
    engine.evaluate(
      new NoteAnalysisModel({
        isBanknote: true,
        banknoteConfidence: 0.99,
        front: f,
        back: b,
        anomaly: new AnomalyModel({ anomalyScore: anomaly }),
      }),
    );

  test('all-pass note is always ≥ 85%', () => {
    const r = evalNote(front(), back());
    expect(r.verdict).toBe('real');
    expect(r.confidence.percentage).toBeGreaterThanOrEqual(85);
  });

  for (const s of [
    'AB0000000',
    'AB1111111',
    'AB2222222',
    'AB1234567',
    'AB7654321',
    'AB8901234',
    'AB1212121',
    '0000000000',
    '1234567890',
  ]) {
    test(`patterned serial "${s}" on both sides → FAKE`, () => {
      const r = evalNote(front({ serials: [s, s] }), back());
      expect(r.verdict).toBe('fake');
      expect(r.confidence.percentage).toBeLessThan(40);
      const serial = find(r, 'serialNumber');
      expect(serial.status).toBe('fail');
      expect(serial.summary).toContain('not random');
    });
  }

  for (const s of ['AB4718263', 'ATG8159424', 'GH3381902', 'RQ6604175']) {
    test(`random serial "${s}" is accepted`, () => {
      expect(VerificationEngine.serialPatternName(s)).toBeNull();
      expect(evalNote(front({ serials: [s, s] }), back()).verdict).toBe('real');
    });
  }

  test('the verdict is only ever real or fake for a clear photograph', () => {
    for (const f of [front(), front({ seals: 0 }), front({ lines: 0 }), front({ threads: 0 }), front({ year: null })]) {
      const v = evalNote(f, back()).verdict;
      expect(v === 'real' || v === 'fake', `got ${v}`).toBe(true);
    }
  });

  test('a missing required security feature is FAKE', () => {
    expect(evalNote(front({ lines: 0 }), back()).verdict).toBe('fake');
    expect(evalNote(front({ threads: 0 }), back()).verdict).toBe('fake');
    expect(evalNote(front({ denom: 500, lines: 0, dots: 0 }), back({ denom: 500 })).verdict).toBe('fake');
  });

  test('denomination mismatch drops below 40%', () => {
    const r = evalNote(front(), back({ denom: 50 }));
    expect(r.verdict).toBe('fake');
    expect(r.confidence.percentage).toBeLessThan(40);
  });

  for (const [a, b] of [
    ['12345678', '1234567'],
    ['12345678', '12345679'],
    ['12345678', '123456789'],
  ]) {
    test(`serial ${a} vs ${b} fails`, () => {
      const r = evalNote(front({ serials: [a, b] }), back());
      expect(r.confidence.percentage).toBeLessThan(40);
    });
  }

  const markCheck = (r: VerificationResultModel) => find(r, 'linesDots');

  for (const [denom, lines, dots, thread] of [
    [10, 0, 0, 0],
    [20, 1, 0, 0],
    [50, 2, 0, 0],
    [100, 3, 0, 1],
    [500, 0, 1, 1],
    [1000, 0, 2, 1],
    [5000, 0, 3, 1],
  ]) {
    test(`Rs ${denom} with exactly the required marks passes`, () => {
      const r = evalNote(front({ denom, lines, dots, threads: thread }), back({ denom }));
      expect(markCheck(r).status).toBe('pass');
      expect(r.verdict).toBe('real');
    });
  }

  test('Rs 5000 with 2 dots instead of 3 is FAKE even if all else passes', () => {
    const r = evalNote(front({ denom: 5000, lines: 0, dots: 2 }), back({ denom: 5000 }));
    expect(markCheck(r).status).toBe('fail');
    expect(r.verdict).toBe('fake');
  });

  test('Rs 100 with 2 lines instead of 3 is FAKE', () => {
    const r = evalNote(front({ lines: 2 }), back());
    expect(markCheck(r).status).toBe('fail');
    expect(r.verdict).toBe('fake');
  });

  test('Rs 1000 with 3 dots instead of 2 is FAKE', () => {
    const r = evalNote(front({ denom: 1000, lines: 0, dots: 3 }), back({ denom: 1000 }));
    expect(markCheck(r).status).toBe('fail');
    expect(r.verdict).toBe('fake');
  });

  test('Rs 20 with 2 lines instead of 1 is FAKE', () => {
    const r = evalNote(front({ denom: 20, lines: 2, threads: 0 }), back({ denom: 20 }));
    expect(r.verdict).toBe('fake');
  });

  test('Rs 10 with a line or a dot is FAKE', () => {
    expect(evalNote(front({ denom: 10, lines: 1, threads: 0 }), back({ denom: 10 })).verdict).toBe('fake');
    expect(evalNote(front({ denom: 10, lines: 0, dots: 1, threads: 0 }), back({ denom: 10 })).verdict).toBe('fake');
  });

  test('one grouped region is counted by its marks: 3 dots in one box pass', () => {
    const r = engine.evaluate(
      new NoteAnalysisModel({
        isBanknote: true,
        banknoteConfidence: 0.95,
        front: new SideDetectionModel({
          quality: new ImageQualityModel({ blurScore: 0.1, glareScore: 0.1, brightness: 0.5 }),
          denomination: 5000,
          denominationConfidence: 0.95,
          sbpSeals: new FeatureDetectionModel({ count: 1, confidence: 0.95 }),
          securityThreads: new FeatureDetectionModel({ count: 1, confidence: 0.95 }),
          securityLines: new FeatureDetectionModel({ count: 0, confidence: 1 }),
          securityDots: new FeatureDetectionModel({ count: 1, confidence: 0.9, markCount: 3 }),
          printedYear: new PrintedYearModel({ detected: true, value: '2020', confidence: 0.95 }),
          serialNumbers: [
            new SerialReadModel({ text: 'AB4718263', confidence: 0.95 }),
            new SerialReadModel({ text: 'AB4718263', confidence: 0.95 }),
          ],
        }),
        back: back({ denom: 5000 }),
        rs5000OnlyReason: 'Only for Rs 5,000 notes',
      }),
    );
    expect(markCheck(r).status).toBe('pass');
  });

  test('more line regions than lines is fake', () => {
    const r = evalNote(front({ lines: 4 }), back());
    expect(r.verdict).not.toBe('real');
    expect(r.confidence.percentage).toBeLessThanOrEqual(84);
  });

  test('dots on a lines note (Rs 100) is fake', () => {
    expect(evalNote(front({ lines: 1, dots: 1 }), back()).verdict).toBe('fake');
  });

  test('no line region on Rs 100 is fake', () => {
    expect(evalNote(front({ lines: 0 }), back()).verdict).toBe('fake');
  });

  test('Rs 1000 with a single dots region and no count is FAKE (needs 2)', () => {
    const r = evalNote(front({ denom: 1000, lines: 0, dots: 1 }), back({ denom: 1000 }));
    expect(find(r, 'linesDots').status).toBe('fail');
  });

  for (const [denom, lines] of [
    [10, 0],
    [20, 1],
    [50, 2],
  ]) {
    test(`Rs ${denom}: thread is not applicable`, () => {
      const r = evalNote(front({ denom, lines, threads: 0 }), back({ denom }));
      expect(find(r, 'securityThread').status).toBe('notApplicable');
      expect(r.verdict).toBe('real');
    });
  }

  test('Rs 50 uses lines, not dots', () => {
    expect(evalNote(front({ denom: 50, lines: 0, dots: 1, threads: 0 }), back({ denom: 50 })).verdict).toBe('fake');
  });

  test('Rs 1000 with no thread at all is fake', () => {
    expect(evalNote(front({ denom: 1000, lines: 0, dots: 1, threads: 0 }), back({ denom: 1000 })).verdict).toBe(
      'fake',
    );
  });

  test('two threads fail', () => {
    const r = evalNote(front({ threads: 2 }), back());
    expect(find(r, 'securityThread').failed).toBe(true);
  });

  test('dots expected for Rs 1000', () => {
    expect(evalNote(front({ denom: 1000, lines: 0, dots: 2 }), back({ denom: 1000 })).verdict).toBe('real');
  });

  test('OCR failure → unable to verify, not fake', () => {
    expect(evalNote(front({ serialConf: 0.2 }), back()).verdict).toBe('unableToVerify');
  });

  test('missing printed year fails', () => {
    expect(evalNote(front({ year: null }), back()).verdict).not.toBe('real');
  });

  test('strong MobileNetV3 anomaly → fake', () => {
    expect(evalNote(front(), back(), 0.8).verdict).not.toBe('real');
  });

  test('single side → INCOMPLETE', () => {
    expect(engine.incomplete({ hasFront: true }).verdict).toBe('incomplete');
  });

  test('result JSON round-trips', () => {
    const r = run('authentic5000');
    // Through a real JSON string, as stored in history.
    const restored = VerificationResultModel.fromJson(JSON.parse(JSON.stringify(r.toJson())));
    expect(restored.confidence.percentage).toBe(r.confidence.percentage);
    expect(restored.checks.length).toBe(r.checks.length);
    expect(restored.analyzedAt.getTime()).toBe(r.analyzedAt.getTime());
  });
});

describe('analysis without YOLO feature counts', () => {
  const sharp = new ImageQualityModel({ blurScore: 0.1, glareScore: 0.05, brightness: 0.5 });

  const analysis = (
    o: { serials?: string[]; altered?: number; backDenom?: number; year?: string | null } = {},
  ): NoteAnalysisModel => {
    const year = o.year === undefined ? '2022' : o.year;
    const altered = o.altered ?? 0.1;
    return new NoteAnalysisModel({
      isBanknote: true,
      banknoteConfidence: 1,
      front: new SideDetectionModel({
        quality: sharp,
        denomination: 5000,
        denominationConfidence: 0.85,
        printedYear: new PrintedYearModel({ detected: true, value: year, confidence: year === null ? 0 : 0.9 }),
        serialNumbers: (o.serials ?? ['AK4718263', 'AK4718263']).map(
          (s) => new SerialReadModel({ text: s, confidence: s.length === 0 ? 0 : 0.9 }),
        ),
      }),
      back: new SideDetectionModel({
        quality: sharp,
        denomination: o.backDenom ?? 5000,
        denominationConfidence: 0.85,
      }),
      anomaly: new AnomalyModel({ anomalyScore: altered, frontScore: altered, backScore: altered }),
      counterfeitCnn: new CounterfeitCnnModel({ frontCounterfeit: 0.1, backCounterfeit: 0.1 }),
    });
  };

  test('YOLO-only checks are skipped, not passed', () => {
    const r = engine.evaluate(analysis());
    const skipped = new Set(r.checks.filter((c) => c.status === 'skipped').map((c) => c.id));
    expect(skipped).toEqual(
      new Set<FeatureCheckId>(['sbpSeals', 'linesDots', 'securityThread', 'microprint', 'monument', 'portrait']),
    );
    expect(r.verdict).toBe('real');
    expect(r.messages.some((m) => m.startsWith('Not checked'))).toBe(true);
  });

  test('Rs 5000 CNN altered probability above 0.5 is not PASSED', () => {
    const r = engine.evaluate(analysis({ altered: 0.83 }));
    expect(r.verdict).not.toBe('real');
    expect(find(r, 'surfaceAnomaly').failed).toBe(true);
  });

  test('one serial unread → unable to verify', () => {
    expect(engine.evaluate(analysis({ serials: ['AK4718263', ''] })).verdict).toBe('unableToVerify');
  });

  test('year not read → unable to verify, not fake', () => {
    expect(engine.evaluate(analysis({ year: null })).verdict).toBe('unableToVerify');
  });

  test('rejection reasons reach the result', () => {
    const r = engine.evaluate(
      new NoteAnalysisModel({
        isBanknote: false,
        banknoteConfidence: 0,
        rejectionReasons: ['FRONT: shape 1.41 : 1'],
      }),
    );
    expect(r.verdict).toBe('notBanknote');
    expect(r.messages).toContain('FRONT: shape 1.41 : 1');
  });
});

describe('uncertain YOLO boxes', () => {
  const sharp = new ImageQualityModel({ blurScore: 0.1, glareScore: 0.05, brightness: 0.5 });

  const withBackSeals = (confirmed: number, uncertain: number) =>
    engine.evaluate(
      new NoteAnalysisModel({
        isBanknote: true,
        banknoteConfidence: 0.9,
        front: new SideDetectionModel({
          quality: sharp,
          denomination: 5000,
          denominationConfidence: 0.9,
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
          quality: sharp,
          denomination: 5000,
          denominationConfidence: 0.9,
          sbpSeals: new FeatureDetectionModel({ count: confirmed, confidence: 0.9, uncertainCount: uncertain }),
        }),
        anomaly: new AnomalyModel({ anomalyScore: 0.1 }),
      }),
    );

  test('3 confirmed back seals pass', () => {
    expect(withBackSeals(3, 0).verdict).toBe('real');
  });

  test('2 confirmed + 1 low-confidence → unable to verify, not fake', () => {
    expect(withBackSeals(2, 1).verdict).toBe('unableToVerify');
  });

  test('2 confirmed and nothing else → fake', () => {
    expect(withBackSeals(2, 0).verdict).toBe('fake');
  });

  test('low-confidence boxes never add to a count', () => {
    expect(withBackSeals(1, 5).verdict).not.toBe('real');
  });
});

test('Rs 1000 thread only faintly seen → unable to verify, not fake', () => {
  const q = new ImageQualityModel({ blurScore: 0.1, glareScore: 0.05, brightness: 0.5 });
  const r = engine.evaluate(
    new NoteAnalysisModel({
      isBanknote: true,
      banknoteConfidence: 0.9,
      front: new SideDetectionModel({
        quality: q,
        denomination: 1000,
        denominationConfidence: 0.96,
        sbpSeals: new FeatureDetectionModel({ count: 1, confidence: 0.69 }),
        securityThreads: new FeatureDetectionModel({ count: 0, confidence: 1, uncertainCount: 1 }),
        securityLines: new FeatureDetectionModel({ count: 0, confidence: 1 }),
        securityDots: new FeatureDetectionModel({ count: 1, confidence: 0.79, markCount: 2 }),
        printedYear: new PrintedYearModel({ detected: true, value: '2025', confidence: 0.7 }),
        serialNumbers: [
          new SerialReadModel({ text: 'ATG8159424', confidence: 0.9 }),
          new SerialReadModel({ text: 'ATG8159424', confidence: 0.9 }),
        ],
      }),
      back: new SideDetectionModel({
        quality: q,
        denomination: 1000,
        denominationConfidence: 0.89,
        sbpSeals: new FeatureDetectionModel({ count: 3, confidence: 0.78 }),
      }),
    }),
  );
  expect(r.verdict).toBe('unableToVerify');
  const mark = find(r, 'linesDots');
  expect(mark.status).toBe('pass');
  expect(mark.summary).toBe('Security dots: 2 of 2 counted');
});

describe.skipIf(!kSmallCnnEnabled)('Rs 10–1,000 MobileNetV3-Small CNN (switched off)', () => {
  const q = new ImageQualityModel({ blurScore: 0.1, glareScore: 0.05, brightness: 0.5 });

  const rs100 = (o: { small?: CounterfeitCnnModel; skip?: string; denom?: number } = {}): NoteAnalysisModel =>
    new NoteAnalysisModel({
      isBanknote: true,
      banknoteConfidence: 0.95,
      front: new SideDetectionModel({
        quality: q,
        denomination: o.denom ?? 100,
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
        denomination: o.denom ?? 100,
        denominationConfidence: 0.95,
        sbpSeals: new FeatureDetectionModel({ count: 3, confidence: 0.9 }),
      }),
      rs5000OnlyReason: 'Only for Rs 5,000 notes',
      smallCnn: o.small ?? null,
      smallCnnSkipReason: o.skip ?? null,
    });

  const small = (r: VerificationResultModel) => find(r, 'smallCnn');
  const hasSmall = (r: VerificationResultModel) => r.checks.some((c) => c.id === 'smallCnn');

  test('genuine-like on both sides → passes', () => {
    const r = engine.evaluate(
      rs100({ small: new CounterfeitCnnModel({ frontCounterfeit: 0.04, backCounterfeit: 0.1 }) }),
    );
    expect(small(r).status).toBe('pass');
    expect(r.verdict).toBe('real');
  });

  test('fake ≥ 0.5 on either side → fails, never PASSED', () => {
    const r = engine.evaluate(
      rs100({ small: new CounterfeitCnnModel({ frontCounterfeit: 0.04, backCounterfeit: 0.93 }) }),
    );
    expect(small(r).status).toBe('fail');
    expect(r.verdict).toBe('fake');
  });

  test('classifier could not run → UNABLE TO VERIFY, not a pass', () => {
    const r = engine.evaluate(rs100({ skip: 'could not run' }));
    expect(small(r).status).toBe('inconclusive');
    expect(r.verdict).toBe('unableToVerify');
  });

  test('Rs 5,000 never uses the small classifier', () => {
    expect(hasSmall(engine.evaluate(rs100({ denom: 5000 })))).toBe(false);
  });

  test('JSON round trip keeps the output and skip reason', () => {
    const a = NoteAnalysisModel.fromJson(
      rs100({ small: new CounterfeitCnnModel({ frontCounterfeit: 0.2, backCounterfeit: 0.3 }), skip: 'x' }).toJson(),
    );
    expect(a.smallCnn!.backCounterfeit).toBeCloseTo(0.3, 9);
    expect(a.smallCnnSkipReason).toBe('x');
  });
});

describe('Rs 5,000 genuine/counterfeit CNN', () => {
  const q = new ImageQualityModel({ blurScore: 0.1, glareScore: 0.05, brightness: 0.5 });
  const rs5000 = (o: { front?: number; back?: number; notApplicable?: string } = {}): NoteAnalysisModel =>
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
      counterfeitCnn:
        o.notApplicable !== undefined
          ? null
          : new CounterfeitCnnModel({ frontCounterfeit: o.front ?? 0.05, backCounterfeit: o.back ?? 0.05 }),
      rs5000OnlyReason: o.notApplicable ?? null,
    });

  const cnn = (r: VerificationResultModel) => find(r, 'counterfeitCnn');

  test('genuine on both sides → passes', () => {
    const r = engine.evaluate(rs5000());
    expect(cnn(r).status).toBe('pass');
    expect(r.verdict).toBe('real');
  });

  test('counterfeit ≥ 0.5 on either side → fails, never PASSED', () => {
    const r = engine.evaluate(rs5000({ back: 0.81 }));
    expect(cnn(r).status).toBe('fail');
    expect(r.verdict).toBe('fake');
  });

  test('other denominations → both CNN checks N/A, not partial', () => {
    const r = engine.evaluate(rs5000({ notApplicable: 'Only for Rs 5,000 notes' }));
    expect(cnn(r).status).toBe('notApplicable');
    expect(find(r, 'surfaceAnomaly').status).toBe('notApplicable');
    expect(
      r.checks.some(
        (c) => c.status === 'skipped' && c.id !== 'microprint' && c.id !== 'monument' && c.id !== 'portrait',
      ),
    ).toBe(false);
  });

  test('JSON round trip keeps the classifier output', () => {
    const restored = NoteAnalysisModel.fromJson(rs5000({ back: 0.3 }).toJson());
    expect(restored.counterfeitCnn!.backCounterfeit).toBeCloseTo(0.3, 9);
  });
});
