// Detector outputs used to pin the engine's scoring in tests.
// Port of test/fixtures/sample_analyses.dart.
import {
  AnomalyModel,
  FeatureDetectionModel,
  ImageQualityModel,
  NoteAnalysisModel,
  PrintedYearModel,
  SerialReadModel,
  SideDetectionModel,
} from '../../models';

export type SampleAnalysis = 'authentic5000' | 'mismatchedSerials' | 'missingBackSeals' | 'blurry' | 'notBanknote';
export const SampleAnalysisValues = [
  'authentic5000',
  'mismatchedSerials',
  'missingBackSeals',
  'blurry',
  'notBanknote',
] as const;

const _sharp = new ImageQualityModel({ blurScore: 0.07, glareScore: 0.05, brightness: 0.56 });

const _authentic5000 = new NoteAnalysisModel({
  isBanknote: true,
  banknoteConfidence: 0.99,
  front: new SideDetectionModel({
    quality: _sharp,
    denomination: 5000,
    denominationConfidence: 0.93,
    sbpSeals: new FeatureDetectionModel({ count: 1, confidence: 0.8 }),
    securityThreads: new FeatureDetectionModel({ count: 1, confidence: 0.8 }),
    securityLines: new FeatureDetectionModel({ count: 0, confidence: 0.9 }),
    securityDots: new FeatureDetectionModel({ count: 3, confidence: 0.87 }),
    printedYear: new PrintedYearModel({ detected: true, value: '2022', confidence: 0.85 }),
    serialNumbers: [
      new SerialReadModel({ text: 'AK4718263', confidence: 0.89 }),
      new SerialReadModel({ text: 'AK4718263', confidence: 0.88 }),
    ],
  }),
  back: new SideDetectionModel({
    quality: _sharp,
    denomination: 5000,
    denominationConfidence: 0.92,
    sbpSeals: new FeatureDetectionModel({ count: 3, confidence: 0.86 }),
    securityThreads: new FeatureDetectionModel({ count: 1, confidence: 0.88 }),
  }),
  anomaly: new AnomalyModel({ anomalyScore: 0.16, model: 'MobileNetV3-Large' }),
});

const _mismatchedSerials = new NoteAnalysisModel({
  isBanknote: true,
  banknoteConfidence: 0.97,
  front: new SideDetectionModel({
    quality: _sharp,
    denomination: 1000,
    denominationConfidence: 0.95,
    sbpSeals: new FeatureDetectionModel({ count: 1, confidence: 0.84 }),
    securityThreads: new FeatureDetectionModel({ count: 1, confidence: 0.82 }),
    securityLines: new FeatureDetectionModel({ count: 0, confidence: 0.92 }),
    securityDots: new FeatureDetectionModel({ count: 2, confidence: 0.9 }),
    printedYear: new PrintedYearModel({ detected: true, value: '2019', confidence: 0.88 }),
    serialNumbers: [
      new SerialReadModel({ text: 'GH3381902', confidence: 0.94 }),
      new SerialReadModel({ text: 'GH3381S07', confidence: 0.92 }),
    ],
  }),
  back: new SideDetectionModel({
    quality: _sharp,
    denomination: 1000,
    denominationConfidence: 0.94,
    sbpSeals: new FeatureDetectionModel({ count: 3, confidence: 0.9 }),
    securityThreads: new FeatureDetectionModel({ count: 1, confidence: 0.88 }),
  }),
  anomaly: new AnomalyModel({ anomalyScore: 0.31, model: 'MobileNetV3-Large' }),
});

const _missingBackSeals = new NoteAnalysisModel({
  isBanknote: true,
  banknoteConfidence: 0.98,
  front: new SideDetectionModel({
    quality: _sharp,
    denomination: 500,
    denominationConfidence: 0.93,
    sbpSeals: new FeatureDetectionModel({ count: 1, confidence: 0.9 }),
    securityThreads: new FeatureDetectionModel({ count: 1, confidence: 0.88 }),
    securityLines: new FeatureDetectionModel({ count: 0, confidence: 0.91 }),
    securityDots: new FeatureDetectionModel({ count: 1, confidence: 0.89 }),
    printedYear: new PrintedYearModel({ detected: true, value: '2021', confidence: 0.87 }),
    serialNumbers: [
      new SerialReadModel({ text: 'RQ6604175', confidence: 0.93 }),
      new SerialReadModel({ text: 'RQ6604175', confidence: 0.92 }),
    ],
  }),
  back: new SideDetectionModel({
    quality: _sharp,
    denomination: 500,
    denominationConfidence: 0.92,
    sbpSeals: new FeatureDetectionModel({ count: 1, confidence: 0.84 }),
    securityThreads: new FeatureDetectionModel({ count: 1, confidence: 0.86 }),
  }),
  anomaly: new AnomalyModel({ anomalyScore: 0.22, model: 'MobileNetV3-Large' }),
});

const _blurry = new NoteAnalysisModel({
  isBanknote: true,
  banknoteConfidence: 0.81,
  front: new SideDetectionModel({
    quality: new ImageQualityModel({ blurScore: 0.83, glareScore: 0.71, brightness: 0.62 }),
    denomination: 100,
    denominationConfidence: 0.41,
    sbpSeals: new FeatureDetectionModel({ count: 0, confidence: 0.22 }),
    serialNumbers: [
      new SerialReadModel({ text: '', confidence: 0.12 }),
      new SerialReadModel({ text: '', confidence: 0.09 }),
    ],
  }),
  back: new SideDetectionModel({
    quality: new ImageQualityModel({ blurScore: 0.66, glareScore: 0.18, brightness: 0.48 }),
    denomination: 100,
    denominationConfidence: 0.52,
    sbpSeals: new FeatureDetectionModel({ count: 2, confidence: 0.31 }),
  }),
});

const _notBanknote = new NoteAnalysisModel({ isBanknote: false, banknoteConfidence: 0.03 });

/** Title, subtitle and analysis per sample (Dart enum data). */
export const SampleAnalysisInfo: Readonly<
  Record<SampleAnalysis, { title: string; subtitle: string; analysis: NoteAnalysisModel }>
> = {
  authentic5000: { title: 'Authentic Rs 5000', subtitle: '96% Confidence', analysis: _authentic5000 },
  mismatchedSerials: {
    title: 'Counterfeit: Mismatched Serials',
    subtitle: '32% Confidence',
    analysis: _mismatchedSerials,
  },
  missingBackSeals: {
    title: 'Counterfeit: Missing Back Seals',
    subtitle: '58% Confidence',
    analysis: _missingBackSeals,
  },
  blurry: { title: 'Blurry: Retake Required', subtitle: '0% Confidence', analysis: _blurry },
  notBanknote: { title: 'Not a Banknote', subtitle: 'Triggers Alert Modal', analysis: _notBanknote },
};

/** `'$title ($subtitle)'`. */
export function sampleLabel(s: SampleAnalysis): string {
  return `${SampleAnalysisInfo[s].title} (${SampleAnalysisInfo[s].subtitle})`;
}

/** The detector output of sample [s]. */
export function sampleAnalysis(s: SampleAnalysis): NoteAnalysisModel {
  return SampleAnalysisInfo[s].analysis;
}
