/**
 * THE INTEGRATION FILE (web): port of on_device_currency_verification_repository.dart.
 *
 * Runs every model on the two photos in the browser and returns the evidence
 * (NoteAnalysisModel). It never decides REAL or FAKE: the VerificationEngine does.
 *  - scanSide / checkSide: YOLO11s + monument right after each photo (cached)
 *  - analyzeBanknote: gates, OCR of serials and year, dots/lines counting, Rs 5,000
 *    microprint + two CNNs, Quaid-e-Azam portrait (design + face), evidence bundle.
 */
import {
  AnomalyModel,
  CounterfeitCnnModel,
  DetectionBoxModel,
  FeatureDetectionModel,
  MicroprintModel,
  MonumentResultModel,
  NoteAnalysisModel,
  PortraitResultModel,
  PrintedYearModel,
  SerialReadModel,
  SideDetectionModel,
  SideDetectionsModel,
  ImageQualityModel,
} from '@/lib/core/models';
import { CurrencyRules, kSmallCnnEnabled } from '@/lib/core/rules';
import {
  YoloDecoder,
  YoloDetection,
  BoxRect,
  yoloClassDenomination,
  yoloClassId,
  yoloClassIsNote,
  yoloClassLabel,
  type YoloClass,
} from '@/lib/core/yoloDecoder';
import { NotePresence, PartialNoteDetector } from '@/lib/core/presence';
import { NoteSideRules, SideCheck } from '@/lib/core/side';
import { NoteTextParser, OcrLine, type SerialRead } from '@/lib/core/textParser';
import { resolveLookalikes } from './lookalikes';
import { MicroprintRules } from '@/lib/core/microprint';
import {
  Monuments,
  Portraits,
  MonumentPrediction,
  faceLabelFromProbs,
  argmaxPrediction,
  argmaxMonumentPrediction,
} from '@/lib/core/labels';
import {
  countMarksIn,
  ocrCrops,
  prepare,
  prepareRs5000,
  teachableMachineInput,
  type PreparedImage,
  type RgbaImage,
} from './image';
import { readLines, readText } from './ocr';
import { classifierMeta, Models } from './runtime';

/** One captured photo. */
export interface NoteImageInput {
  key: string; // unique per captured photo (used for caching)
  blob: Blob;
}

/** Image preparation + YOLO11s + monument for one photo, computed once and reused. */
interface SideScan {
  prepared: PreparedImage;
  detections: YoloDetection[];
  classMax: number[];
  prepareMs: number;
  yoloMs: number;
  monument: MonumentPrediction | null;
  monumentModelAvailable: boolean;
  monumentVerified: boolean;
  monumentKnown: number[];
}

const CONFIRM = CurrencyRules.minDetectionConfidence;
const scans = new Map<string, Promise<SideScan>>();

async function classify(prefix: string, runner: () => Promise<import('./runtime').ModelRunner>, pixels: RgbaImage) {
  const meta = await classifierMeta(prefix);
  if (!meta) return null;
  const model = await runner();
  const size = model.inputShape[1];
  const probs = Array.from(await model.run(teachableMachineInput(pixels, size, meta.letterbox)));
  return { meta, probs };
}

async function scan(input: NoteImageInput): Promise<SideScan> {
  const t0 = performance.now();
  const prepared = await prepare(input.blob);
  const prepareMs = Math.round(performance.now() - t0);
  const yolo = await Models.yolo();
  const raw = await yolo.run(prepared.yoloInput);
  const dets = YoloDecoder.decode(raw, { normalized: true });
  const classMax = YoloDecoder.classMax(raw);
  const yoloMs = Math.round(performance.now() - t0) - prepareMs;
  const lb = prepared.letterbox;
  const detections = dets.map(
    (d) =>
      new YoloDetection(
        d.cls,
        d.score,
        new BoxRect(
          (d.box.left - lb.padX) / lb.scale,
          (d.box.top - lb.padY) / lb.scale,
          (d.box.right - lb.padX) / lb.scale,
          (d.box.bottom - lb.padY) / lb.scale,
        ),
      ),
  );

  let monument: MonumentPrediction | null = null;
  let monumentVerified = false;
  let monumentKnown: number[] = [];
  let monumentModelAvailable = false;
  try {
    const r = await classify('monument', Models.monument, prepared.pixels);
    if (r) {
      monumentModelAvailable = true;
      monumentVerified = r.meta.verified;
      monumentKnown = r.meta.labels.map((l) => Monuments.denominationOf(l)).filter((v): v is number => v !== null);
      monument = argmaxMonumentPrediction(r.probs, r.meta.labels);
    }
  } catch (e) {
    console.warn('Monument classification failed', e);
  }
  return { prepared, detections, classMax, prepareMs, yoloMs, monument, monumentModelAvailable, monumentVerified, monumentKnown };
}

/** Prepares the photo and runs YOLO11s once; later calls reuse it. */
export function scanSide(input: NoteImageInput): Promise<SideScan> {
  let p = scans.get(input.key);
  if (!p) {
    p = scan(input);
    p.catch(() => scans.delete(input.key));
    scans.set(input.key, p);
  }
  return p;
}

/** Drops cached scans of photos that are no longer used. */
export function forget(keys: Iterable<string>) {
  for (const k of keys) scans.delete(k);
}

function bestNote(dets: YoloDetection[]): YoloDetection | null {
  let best: YoloDetection | null = null;
  for (const d of dets) if (yoloClassIsNote(d.cls) && (!best || d.score > best.score)) best = d;
  return best;
}

const confirmed = (dets: YoloDetection[], c: YoloClass) =>
  dets.filter((d) => d.cls === c && d.score >= CONFIRM).sort((a, b) => b.score - a.score);
const uncertain = (dets: YoloDetection[], c: YoloClass) =>
  dets.filter((d) => d.cls === c && d.score < CONFIRM).sort((a, b) => b.score - a.score);

/** Quick check right after a photo: front or back, which note, is it a note at all? */
export async function checkSide(input: NoteImageInput): Promise<SideCheck> {
  const s = await scanSide(input);
  // The monument model is only trusted when the scanner also found at least one note
  // feature: a photo with no security feature (a face, an object) is never a note's back.
  const anyFeature = s.detections.some((d) => d.score >= NoteSideRules.minScore);
  const m = s.monumentVerified && anyFeature ? s.monument : null;
  const side = NoteSideRules.classify(s.detections, m);
  const note = bestNote(s.detections);
  return new SideCheck({
    side,
    noteDenomination: note && note.score >= CONFIRM ? yoloClassDenomination(note.cls) : null,
    monumentDenomination: m && m.confidence >= NoteSideRules.monumentConfidence ? m.denomination : null,
    looksLikeNote:
      NotePresence.looksLikeNote(s.detections) ||
      (m !== null && m.denomination !== null && m.confidence >= NoteSideRules.monumentConfidence),
  });
}

function count(dets: YoloDetection[], c: YoloClass, classMax: number[], markCount?: number | null) {
  const ok = confirmed(dets, c);
  const unsure = uncertain(dets, c).length;
  const faint = ok.length === 0 && unsure === 0 && classMax[yoloClassId(c)] >= CurrencyRules.faintDetectionScore;
  return new FeatureDetectionModel({
    count: ok.length,
    confidence: ok.length === 0 ? 1 : Math.min(...ok.map((d) => d.score)),
    uncertainCount: unsure + (faint ? 1 : 0),
    markCount: markCount ?? null,
  });
}

function sideDetections(dets: YoloDetection[], img: PreparedImage) {
  const c = (v: number) => Math.max(0, Math.min(1, v));
  return new SideDetectionsModel({
    width: img.width,
    height: img.height,
    boxes: dets.map(
      (d) =>
        new DetectionBoxModel({
          classId: yoloClassId(d.cls),
          label: yoloClassLabel(d.cls),
          score: d.score,
          left: c(d.box.left / img.width),
          top: c(d.box.top / img.height),
          right: c(d.box.right / img.width),
          bottom: c(d.box.bottom / img.height),
        }),
    ),
  });
}

const quality = (p: PreparedImage) =>
  new ImageQualityModel({ blurScore: p.quality.blurScore, glareScore: p.quality.glareScore, brightness: p.quality.brightness });

const toOcr = (lines: { text: string; confidence: number }[]) => lines.map((l) => new OcrLine(l.text, l.confidence));

/** Reads the Rs 5,000 microprint from images; stops early once it passes. */
export async function readMicroprint(expected: number, images: RgbaImage[], source: string): Promise<MicroprintModel> {
  const texts: string[] = [];
  for (const img of images) {
    texts.push(await readText(img));
    if (MicroprintRules.evaluate(expected, texts, { source }).occurrences >= MicroprintRules.minOccurrences) break;
  }
  return MicroprintRules.evaluate(expected, texts, { source });
}

/** THE FULL PIPELINE. Collects all evidence for one note. */
export async function analyzeBanknote(
  front: NoteImageInput,
  back: NoteImageInput,
  clock: () => Date = () => new Date(),
): Promise<NoteAnalysisModel> {
  const total = performance.now();
  const timings: Record<string, number> = {};
  let sw = performance.now();
  const lap = () => {
    const ms = Math.round(performance.now() - sw);
    sw = performance.now();
    return ms;
  };

  // ---- Step 0: both side scans (usually already done right after capture)
  const [fs, bs] = await Promise.all([scanSide(front), scanSide(back)]);
  timings.scan_wait = lap();
  timings.prep_front = fs.prepareMs;
  timings.yolo_front = fs.yoloMs;
  timings.prep_back = bs.prepareMs;
  timings.yolo_back = bs.yoloMs;
  const f = fs.prepared;
  const b = bs.prepared;
  const frontDets = fs.detections;
  const backDets = bs.detections;
  const detections = { front: sideDetections(frontDets, f), back: sideDetections(backDets, b) };

  // ---- Gate: note box, shape and presence
  const frontNote = bestNote(frontDets);
  const backNote = bestNote(backDets);
  const partial = [
    frontNote
      ? PartialNoteDetector.rejection({
          side: 'FRONT',
          aspectRatio: f.aspectRatio,
          denomination: yoloClassDenomination(frontNote.cls),
          noteScore: frontNote.score,
        })
      : null,
    backNote
      ? PartialNoteDetector.rejection({
          side: 'BACK',
          aspectRatio: b.aspectRatio,
          denomination: yoloClassDenomination(backNote.cls),
          noteScore: backNote.score,
        })
      : null,
  ].filter((r): r is string => !!r);
  if (partial.length) {
    timings.total = Math.round(performance.now() - total);
    return new NoteAnalysisModel({
      isBanknote: false,
      banknoteConfidence: 0,
      rejectionKind: 'partial',
      rejectionReasons: [...partial, ...PartialNoteDetector.guidance],
      timingsMs: timings,
      detections,
    });
  }
  const reasons = [
    NotePresence.rejection(frontDets, { isFront: true }),
    NotePresence.rejection(backDets, { isFront: false }),
  ].filter((r): r is string => !!r);
  if (reasons.length) {
    timings.total = Math.round(performance.now() - total);
    return new NoteAnalysisModel({
      isBanknote: false,
      banknoteConfidence: Math.max(frontNote?.score ?? 0, backNote?.score ?? 0),
      rejectionKind: 'no_note',
      rejectionReasons: reasons,
      timingsMs: timings,
      detections,
    });
  }

  // ---- Step 2: OCR of serial numbers and printed year
  const serialBoxes = confirmed(frontDets, 'serialNumber');
  const serialUncertain = uncertain(frontDets, 'serialNumber');
  const yearBox = confirmed(frontDets, 'printedYear')[0] ?? null;
  const toRead = serialBoxes.slice(0, CurrencyRules.frontSerialRegions);
  const ocrBoxes = [...toRead.map((d) => d.box), ...(yearBox ? [yearBox.box] : [])];
  const crops = ocrCrops(f.pixels, ocrBoxes);
  const read = async (img: RgbaImage, mode: 'serial' | 'year') => toOcr(await readLines(img, mode));

  const passes: SerialRead[][] = [];
  for (const c of crops.slice(0, toRead.length)) {
    passes.push([NoteTextParser.serialFromCrop(await read(c.plain, 'serial')),
      NoteTextParser.serialFromCrop(await read(c.enhanced, 'serial')),
    ]);
  }
  const model = (r: SerialRead, pass: SerialRead[]) =>
    new SerialReadModel({ text: r.text, confidence: r.confidence, ocrReads: pass.map((x) => x.raw) });
  let serials: SerialReadModel[];
  if (passes.length === 2) {
    const [x, y] = resolveLookalikes(...NoteTextParser.reconcile(passes[0], passes[1]));
    serials = [model(x, passes[0]), model(y, passes[1])];
  } else {
    serials = passes.map((p) => model(p.find((r) => !r.isEmpty) ?? p[0], p));
  }
  for (const d of serialBoxes.slice(toRead.length)) {
    serials.push(new SerialReadModel({ text: '(extra region)', confidence: d.score }));
  }
  let yearValue: string | null = null;
  if (yearBox) {
    const c = crops[crops.length - 1];
    const maxYear = clock().getFullYear();
    yearValue =
      NoteTextParser.yearFromCrop(await read(c.plain, 'year'), { maxYear }) ??
      NoteTextParser.yearFromCrop(await read(c.enhanced, 'year'), { maxYear });
  }
  timings.ocr = lap();

  const serialReads = [...serials];
  if (
    serialReads.length < CurrencyRules.frontSerialRegions &&
    serialReads.length + serialUncertain.length >= CurrencyRules.frontSerialRegions
  ) {
    while (serialReads.length < CurrencyRules.frontSerialRegions) {
      serialReads.push(new SerialReadModel({ text: '', confidence: 0 }));
    }
  }
  const yearUncertain = uncertain(frontDets, 'printedYear')[0] ?? null;
  const printedYear = yearBox
    ? new PrintedYearModel({ detected: true, value: yearValue, confidence: yearBox.score })
    : yearUncertain
      ? new PrintedYearModel({ detected: true, confidence: yearUncertain.score })
      : new PrintedYearModel({ detected: false, confidence: 1 });

  // ---- Step 2a: count the dots / lines inside their boxes (original pixels)
  const marksIn = (c: YoloClass) => {
    const best = confirmed(frontDets, c)[0];
    return best ? countMarksIn(f.pixels, best.box) : null;
  };
  const lineMarks = marksIn('securityLines');
  const dotMarks = marksIn('securityDots');
  timings.marks = lap();

  const frontSide = new SideDetectionModel({
    quality: quality(f),
    denomination: yoloClassDenomination(frontNote!.cls),
    denominationConfidence: frontNote!.score,
    sbpSeals: count(frontDets, 'sbpSeal', fs.classMax),
    securityThreads: count(frontDets, 'securityThread', fs.classMax),
    securityLines: count(frontDets, 'securityLines', fs.classMax, lineMarks),
    securityDots: count(frontDets, 'securityDots', fs.classMax, dotMarks),
    printedYear,
    serialNumbers: serialReads,
  });
  const backSide = new SideDetectionModel({
    quality: quality(b),
    denomination: yoloClassDenomination(backNote!.cls),
    denominationConfidence: backNote!.score,
    sbpSeals: count(backDets, 'sbpSeal', bs.classMax),
  });

  // ---- Step 2b + 3: Rs 5,000 extras and CNNs
  const isRs5000 = frontNote!.cls === 'rs5000' && backNote!.cls === 'rs5000';
  let microprint: MicroprintModel | null = null;
  let anomaly: AnomalyModel | null = null;
  let counterfeit: CounterfeitCnnModel | null = null;
  let rs5000Only: string | null = null;
  let smallCnn: CounterfeitCnnModel | null = null;
  let smallCnnSkipReason: string | null = null;
  if (isRs5000) {
    const [f5k, b5k] = await Promise.all([prepareRs5000(front.blob), prepareRs5000(back.blob)]);
    timings.rs5000_prep = lap();
    microprint = await readMicroprint(5000, [...f5k.strips, ...b5k.strips], 'scan');
    timings.microprint = lap();

    const cnn = await Models.rs5000Anomaly();
    const pf = (await cnn.run(f.cnnInput))[0];
    const pb = (await cnn.run(b.cnnInput))[0];
    anomaly = new AnomalyModel({
      anomalyScore: Math.max(pf, pb),
      model: 'MobileNetV3-Large · synthetic alteration · Rs 5,000 only',
      frontScore: pf,
      backScore: pb,
    });
    timings.cnn = lap();

    const gc = await Models.pkr5000Counterfeit();
    const cf = (await gc.run(f5k.pkrInput))[0]; // index 0 = counterfeit
    const cb = (await gc.run(b5k.pkrInput))[0];
    counterfeit = new CounterfeitCnnModel({
      frontCounterfeit: cf,
      backCounterfeit: cb,
      model: 'MobileNetV3-Large · genuine/counterfeit · Rs 5,000 only',
    });
    timings.cnn_counterfeit = lap();
  } else {
    const d = yoloClassDenomination(frontNote!.cls);
    rs5000Only = `Only for Rs 5,000 notes · this is ${d === null ? 'another note' : `Rs ${d}`}`;
    // MobileNetV3-Small (Rs 10-1,000): switched off, exactly as in the app.
    if (kSmallCnnEnabled && d !== null && d === yoloClassDenomination(backNote!.cls) && d !== 5000) {
      try {
        const small = await Models.small();
        const pf = (await small.run(f.cnnInput))[0];
        const pb = (await small.run(b.cnnInput))[0];
        smallCnn = new CounterfeitCnnModel({ frontCounterfeit: pf, backCounterfeit: pb, model: 'MobileNetV3-Small · genuine/fake · Rs 10-1,000' });
      } catch {
        smallCnnSkipReason = 'The genuine/fake classifier could not run on this device';
      }
      timings.cnn_small = lap();
    }
  }

  // ---- Step 3b: Quaid-e-Azam portrait (design model + face model) on the front
  let portraitResult = PortraitResultModel.notInstalled();
  try {
    const r = await classify('portrait', Models.portrait, fs.prepared.pixels);
    if (r) {
      const p = argmaxPrediction(r.probs, r.meta.labels);
      portraitResult = new PortraitResultModel({
        modelAvailable: true,
        label: p.label,
        confidence: p.confidence,
        verified: r.meta.verified,
        knownDenominations: r.meta.labels
          .map((l) => Portraits.denominationOf(l))
          .filter((v): v is number => v !== null),
      });
    }
  } catch (e) {
    console.warn('Portrait classification failed', e);
  }
  try {
    const r = await classify('portrait_face', Models.portraitFace, fs.prepared.pixels);
    if (r) {
      const p = faceLabelFromProbs(r.probs, r.meta.labels, r.meta.tamperedThreshold);
      portraitResult = new PortraitResultModel({
        modelAvailable: portraitResult.modelAvailable,
        label: portraitResult.label,
        confidence: portraitResult.confidence,
        verified: portraitResult.verified,
        knownDenominations: portraitResult.knownDenominations,
        faceAvailable: true,
        faceLabel: p.label,
        faceConfidence: p.confidence,
        faceVerified: r.meta.verified,
      });
    }
  } catch (e) {
    console.warn('Portrait face classification failed', e);
  }
  timings.portrait = lap();

  // ---- Step 4: the evidence bundle
  timings.total = Math.round(performance.now() - total);
  return new NoteAnalysisModel({
    isBanknote: true,
    banknoteConfidence: Math.min(frontNote!.score, backNote!.score),
    front: frontSide,
    back: backSide,
    anomaly,
    counterfeitCnn: counterfeit,
    smallCnn,
    smallCnnSkipReason,
    microprint,
    monument: bs.monumentModelAvailable
      ? new MonumentResultModel({
          modelAvailable: true,
          label: bs.monument?.label ?? null,
          confidence: bs.monument?.confidence ?? 0,
          verified: bs.monumentVerified,
          knownDenominations: bs.monumentKnown,
        })
      : MonumentResultModel.notInstalled(),
    portrait: portraitResult,
    rs5000OnlyReason: rs5000Only,
    timingsMs: timings,
    detections,
  });
}
