/**
 * VERIFICATION ENGINE (the "judge" of the app).
 *
 * Takes the evidence collected by the scanning pipeline (a NoteAnalysisModel)
 * and decides what it means: a list of feature checks, one weighted 0-100
 * score and one final result state. Pure and synchronous; the clock can be
 * injected for tests.
 *
 * Port of lib/features/verification/domain/verification_engine.dart. Every
 * rule, number and message string is identical to the Dart version.
 *
 * Status words: pass (earns score), fail (penalty), inconclusive (unclear,
 * leads to UNABLE TO VERIFY), skipped (did not run, not scored),
 * notApplicable (rule does not apply, not scored), warning (preliminary
 * model, reported but not scored).
 */
import { clamp, dartRound, intTryParse, toStringAsFixed } from './dartCompat';
import {
  type CheckStatus,
  CheckDetailModel,
  ConfidenceScoreModel,
  type AnomalyModel,
  type CounterfeitCnnModel,
  FeatureCheckModel,
  type FeatureCheckId,
  type MicroprintModel,
  type MonumentResultModel,
  type NoteAnalysisModel,
  type PenaltyType,
  type PortraitResultModel,
  SerialComparisonModel,
  type FeatureDetectionModel,
  type SideDetectionModel,
  type VerificationVerdict,
  VerificationResultModel,
} from './models';
import { CurrencyRules, ScoreWeights, formatRupees, kSmallCnnEnabled } from './rules';

/** Lowest detection confidence (0.5) that may count as "confirmed". */
const _minConf = CurrencyRules.minDetectionConfidence;

/** Summary text used when a check was skipped because YOLO11s gave no result. */
const _noDetector = 'Not checked · needs the YOLO11s detector';

/** Options of the private `_check` builder. */
interface CheckOptions {
  id: FeatureCheckId;
  title: string;
  weight: number;
  status: CheckStatus;
  summary: string;
  confidence?: number;
  critical?: boolean;
  details?: readonly CheckDetailModel[];
  serial?: SerialComparisonModel | null;
}

export class VerificationEngine {
  /** Optional fake clock for tests. */
  private readonly _clock: (() => Date) | null;

  /** [clock] lets tests fix "now". When omitted the real current time is used. */
  constructor(o: { clock?: () => Date } = {}) {
    this._clock = o.clock ?? null;
  }

  /** Current time, used for the result timestamp and the printed-year rule. */
  private get _now(): Date {
    return this._clock ? this._clock() : new Date();
  }

  /**
   * Score earned by a passing feature: 85% of its weight at the minimum
   * accepted confidence, rising to 100% at full confidence.
   */
  static passFactor(confidence: number): number {
    const normalised = clamp((confidence - _minConf) / (1 - _minConf), 0.0, 1.0);
    return 0.85 + 0.15 * normalised;
  }

  /** Result state INCOMPLETE: only one side of the note was captured. */
  incomplete(o: { hasFront: boolean }): VerificationResultModel {
    return new VerificationResultModel({
      verdict: 'incomplete',
      confidence: ConfidenceScoreModel.inconclusive(),
      checks: [],
      messages: [
        o.hasFront
          ? 'Only the FRONT side was captured. Both sides are mandatory.'
          : 'Only the BACK side was captured. Both sides are mandatory.',
        'A single-side scan can never be declared real. Capture both sides ' + 'and analyze again.',
      ],
      analyzedAt: this._now,
      source: 'client',
    });
  }

  /** Result state NOT A BANKNOTE for images rejected by the on-device gate. */
  rejected(reasons: readonly string[]): VerificationResultModel {
    return new VerificationResultModel({
      verdict: 'notBanknote',
      confidence: ConfidenceScoreModel.inconclusive(),
      checks: [],
      messages: ['The uploaded image is not of Pakistani currency.', ...reasons],
      analyzedAt: this._now,
      source: 'device',
    });
  }

  /** MAIN ENTRY POINT. Turns the pipeline evidence into the final result. */
  evaluate(analysis: NoteAnalysisModel, o: { source?: string } = {}): VerificationResultModel {
    const source = o.source ?? 'api';

    // ---- Early exit: photocopy ----
    if (analysis.rejectionKind === 'photocopy') {
      return new VerificationResultModel({
        verdict: 'fake',
        confidence: new ConfidenceScoreModel({
          percentage: 0,
          rawScore: 0,
          band: 'counterfeit',
          penalty: 'criticalFailure',
          penaltyReason: 'Photocopy / printed paper detected',
        }),
        checks: [],
        messages: [
          'Fake note: this looks like a photocopy or printout on paper, not a ' + 'real note.',
          ...analysis.rejectionReasons,
        ],
        analyzedAt: this._now,
        analysis,
        source,
      });
    }

    // ---- Early exit: not a banknote ----
    if (!analysis.isBanknote) {
      return new VerificationResultModel({
        verdict: 'notBanknote',
        confidence: ConfidenceScoreModel.inconclusive(),
        checks: [],
        messages: ['The uploaded image is not of Pakistani currency.', ...analysis.rejectionReasons],
        analyzedAt: this._now,
        analysis,
        source,
      });
    }

    // ---- Early exit: a side is missing ----
    const front = analysis.front;
    const back = analysis.back;
    if (front === null || back === null) {
      return this._unable(analysis, source, ['The detector did not return results for both sides.']);
    }

    // ---- Early exit: image quality ----
    const qualityIssues = [
      ...front.quality.issues.map((i) => `FRONT: ${i}`),
      ...back.quality.issues.map((i) => `BACK: ${i}`),
    ];
    if (qualityIssues.length > 0) {
      return this._unable(analysis, source, [
        ...qualityIssues,
        'Image quality prevents reliable inspection of the security features.',
      ]);
    }

    // ---- Step 2: run every check ----
    const agreed = this._agreedDenomination(front, back);
    const denominationCheck = this._denomination(front, back);
    const checks: FeatureCheckModel[] = [
      denominationCheck,
      this._serialNumbers(front),
      this._sbpSeals(front, back),
      this._linesDots(front, denominationCheck),
      this._thread(front, back),
      this._printedYear(front),
      this._surface(analysis.anomaly, analysis.anomalySkipReason, analysis.rs5000OnlyReason),
      this._counterfeitCnn(analysis.counterfeitCnn, analysis.rs5000OnlyReason),
    ];
    // Rs 10-1,000 only; switched off for now (kSmallCnnEnabled).
    if (kSmallCnnEnabled && (agreed ?? front.denomination) !== 5000) {
      checks.push(this._smallCnn(analysis.smallCnn, analysis.smallCnnSkipReason, agreed ?? front.denomination));
    }
    // Microprint is only checked on Rs 5,000 for now.
    if (CurrencyRules.hasMicroprint(front.denomination)) {
      checks.push(this._microprint(analysis.microprint, front.denomination));
    }
    checks.push(this._monument(analysis.monument, agreed ?? front.denomination));
    checks.push(this._portrait(analysis.portrait, agreed ?? front.denomination));

    // ---- Step 3: weighted score ----
    const scored = checks.filter((c) => c.status !== 'skipped' && c.status !== 'notApplicable' && c.status !== 'warning');
    const totalWeight = scored.reduce((s, c) => s + c.weight, 0);
    const earned = scored.reduce((s, c) => s + c.earned, 0);
    const raw = totalWeight === 0 ? 0.0 : (earned / totalWeight) * 100;

    const failures = checks.filter((c) => c.failed);
    const critical = failures.filter((c) => c.isCritical);
    const inconclusive = checks.filter((c) => c.status === 'inconclusive');

    // ---- Step 4: unclear evidence -> UNABLE TO VERIFY ----
    if (failures.length === 0 && inconclusive.length > 0) {
      return this._unable(
        analysis,
        source,
        [
          ...inconclusive.map((c) => `${c.title}: ${c.summary}`),
          'Some features could not be inspected reliably. ' + 'This does not mean the note is fake.',
        ],
        { checks, denomination: agreed },
      );
    }

    // ---- Step 5: penalties and caps ----
    let pct: number;
    let penalty: PenaltyType = 'none';
    let penaltyReason: string | null = null;

    if (critical.length > 0) {
      pct = Math.min(dartRound(raw * ScoreWeights.criticalPenalty), ScoreWeights.criticalCap);
      penalty = 'criticalFailure';
      penaltyReason = `Critical failure: ${critical.map((c) => c.title).join(', ')}`;
    } else if (failures.length > 0) {
      pct = Math.min(
        dartRound(raw * Math.pow(ScoreWeights.featurePenalty, failures.length)),
        ScoreWeights.featureCap,
      );
      penalty = 'featureFailure';
      penaltyReason = `Failed requirement: ${failures.map((c) => c.title).join(', ')}`;
    } else {
      pct = dartRound(raw);
    }

    // ---- Step 6: choose the result state ----
    const band = ConfidenceScoreModel.bandFor(pct);
    const monumentFailed = checks.some((c) => c.id === 'monument' && c.status === 'fail');
    const portraitFailed = checks.some((c) => c.id === 'portrait' && c.status === 'fail');
    const verdict: VerificationVerdict =
      monumentFailed || portraitFailed || failures.length > 0 || band !== 'authentic' ? 'fake' : 'real';
    const denom = agreed ?? front.denomination;

    // ---- Step 7: messages shown to the user ----
    const skipped = checks.filter((c) => c.status === 'skipped');
    const messages: string[] = [];
    if (monumentFailed && denom !== null) {
      messages.push(
        `Fake note: the monument on the back does not match. A Rs ${denom} ` +
          `note should show ${CurrencyRules.monumentFor(denom) ?? 'null'}.`,
      );
    }
    if (portraitFailed && denom !== null) {
      messages.push(
        'Fake note: the Quaid-e-Azam portrait on the front does not match a ' + `Rs ${denom} note.`,
      );
    }
    if (failures.length === 0 && skipped.length === 0) {
      messages.push(
        analysis.rs5000OnlyReason === null
          ? 'All YOLO11s security features and OCR serial checks passed, ' +
              'and both Rs 5,000 CNNs found nothing wrong.'
          : analysis.smallCnn !== null
            ? 'All YOLO11s security features and OCR serial checks passed, ' +
              'and the genuine/fake CNN found nothing wrong.'
            : 'All YOLO11s security features and OCR serial checks passed.',
      );
    } else if (failures.length === 0) {
      messages.push('Every check that could run passed.');
    } else {
      for (const c of failures) messages.push(`${c.title}: ${c.summary}`);
    }
    for (const c of inconclusive) messages.push(`${c.title} could not be fully inspected.`);
    if (skipped.length > 0) {
      messages.push(
        `Not checked: ${skipped.map((c) => c.title).join(', ')}. The score ` + 'covers only the checks that ran.',
      );
    }
    if (verdict === 'real' && checks.some((c) => c.id === 'microprint' && c.status === 'skipped')) {
      messages.push('Microprint could not be read, so the note was verified by its other ' + 'features.');
    }
    if (verdict === 'real') {
      messages.push(
        "PASSED APP CHECKS means the note passed this application's " +
          'programmed checks; it is not a certified authentication.',
      );
    }

    return new VerificationResultModel({
      verdict,
      confidence: new ConfidenceScoreModel({
        percentage: clamp(pct, 0, 100),
        rawScore: parseFloat(toStringAsFixed(raw, 2)),
        band,
        penalty,
        penaltyReason,
      }),
      checks,
      messages,
      analyzedAt: this._now,
      denomination: agreed ?? front.denomination,
      analysis,
      source,
    });
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /** Result state UNABLE TO VERIFY (NOT a fake verdict). */
  private _unable(
    analysis: NoteAnalysisModel,
    source: string,
    messages: string[],
    o: { checks?: readonly FeatureCheckModel[]; denomination?: number | null } = {},
  ): VerificationResultModel {
    return new VerificationResultModel({
      verdict: 'unableToVerify',
      confidence: ConfidenceScoreModel.inconclusive(),
      checks: o.checks ?? [],
      messages,
      analyzedAt: this._now,
      denomination: o.denomination ?? null,
      analysis,
      source,
    });
  }

  /** The denomination only if front and back both read the SAME value. */
  private _agreedDenomination(f: SideDetectionModel, b: SideDetectionModel): number | null {
    return f.denomination !== null && f.denomination === b.denomination ? f.denomination : null;
  }

  /** Formats a denomination for display ("Rs 5,000"), or a dash when unknown. */
  private _rs(v: number | null): string {
    return v === null ? '—' : formatRupees(v);
  }

  /** Builds one FeatureCheckModel. Only a PASS earns points. */
  private _check(o: CheckOptions): FeatureCheckModel {
    return new FeatureCheckModel({
      id: o.id,
      title: o.title,
      status: o.status,
      weight: o.weight,
      earned: o.status === 'pass' ? o.weight * VerificationEngine.passFactor(o.confidence ?? 1) : 0,
      summary: o.summary,
      isCritical: o.critical ?? false,
      details: o.details ?? [],
      serialComparison: o.serial ?? null,
    });
  }

  // ---- Check: denomination match ----

  private _denomination(f: SideDetectionModel, b: SideDetectionModel): FeatureCheckModel {
    const summary = `Front: ${this._rs(f.denomination)} | Back: ${this._rs(b.denomination)}`;
    const details = [
      new CheckDetailModel({
        label: 'Front (YOLO11s)',
        value: `${this._rs(f.denomination)} · ${_pct(f.denominationConfidence)}`,
        ok: CurrencyRules.isSupported(f.denomination),
      }),
      new CheckDetailModel({
        label: 'Back (YOLO11s)',
        value: `${this._rs(b.denomination)} · ${_pct(b.denominationConfidence)}`,
        ok: CurrencyRules.isSupported(b.denomination),
      }),
    ];

    const unreadable =
      f.denomination === null ||
      b.denomination === null ||
      f.denominationConfidence < _minConf ||
      b.denominationConfidence < _minConf;
    if (unreadable) {
      return this._check({
        id: 'denomination',
        title: 'Denomination Match',
        weight: ScoreWeights.denomination,
        status: 'inconclusive',
        summary: 'Denomination could not be read reliably',
        critical: true,
        details,
      });
    }

    const ok = CurrencyRules.isSupported(f.denomination) && f.denomination === b.denomination;
    return this._check({
      id: 'denomination',
      title: 'Denomination Match',
      weight: ScoreWeights.denomination,
      status: ok ? 'pass' : 'fail',
      summary: ok
        ? summary
        : !CurrencyRules.isSupported(f.denomination)
          ? `Unsupported denomination detected · ${summary}`
          : `Front and back denominations differ · ${summary}`,
      confidence: Math.min(f.denominationConfidence, b.denominationConfidence),
      critical: true,
      details,
    });
  }

  // ---- Check: serial numbers ----

  private _serialNumbers(f: SideDetectionModel): FeatureCheckModel {
    const title = 'Serial Number OCR';
    const reads = f.serialNumbers;
    const details: CheckDetailModel[] = [
      new CheckDetailModel({
        label: 'Regions detected',
        value: `${reads.length}/${CurrencyRules.frontSerialRegions}`,
        ok: reads.length === CurrencyRules.frontSerialRegions,
      }),
    ];
    for (let i = 0; i < reads.length; i++) {
      details.push(
        new CheckDetailModel({
          label: `Serial #${i + 1}`,
          value: `${reads[i].text.length === 0 ? '(unreadable)' : reads[i].text}` + ` · ${_pct(reads[i].confidence)}`,
        }),
      );
    }
    for (let i = 0; i < reads.length; i++) {
      if (reads[i].ocrReads.length > 0) {
        details.push(
          new CheckDetailModel({
            label: `OCR passes #${i + 1}`,
            value: reads[i].ocrReads.map((r) => (r.length === 0 ? '∅' : r)).join(' / '),
          }),
        );
      }
    }

    // Step 1: wrong number of serial regions is a failure.
    if (reads.length !== CurrencyRules.frontSerialRegions) {
      return this._check({
        id: 'serialNumber',
        title,
        weight: ScoreWeights.serialNumber,
        status: 'fail',
        summary: `Expected ${CurrencyRules.frontSerialRegions} serial-number ` + `regions, found ${reads.length}`,
        critical: true,
        details,
      });
    }

    // Step 2: unreadable OCR is unclear, never a fail.
    const unreadable = reads.some((r) => r.text.trim().length === 0 || r.confidence < _minConf);
    if (unreadable) {
      return this._check({
        id: 'serialNumber',
        title,
        weight: ScoreWeights.serialNumber,
        status: 'inconclusive',
        summary: 'OCR could not read the serial numbers clearly · retake closer, ' + 'without glare on the serials',
        critical: true,
        details,
      });
    }

    // Step 3: a patterned (non-random) serial is fake.
    for (let i = 0; i < reads.length; i++) {
      const r = reads[i];
      const pattern = VerificationEngine.serialPatternName(r.text);
      if (pattern !== null) {
        return this._check({
          id: 'serialNumber',
          title,
          weight: ScoreWeights.serialNumber,
          status: 'fail',
          summary: `Serial number ${i + 1} ("${r.text.trim()}") is not random: ` + `${pattern}`,
          confidence: r.confidence,
          critical: true,
          details,
        });
      }
    }

    // Step 4: compare the two serials (ignoring case and spaces).
    const norm = (s: string) => s.toUpperCase().replace(/\s+/g, '');
    const comparison = new SerialComparisonModel({ first: norm(reads[0].text), second: norm(reads[1].text) });
    const ok = comparison.matches;
    return this._check({
      id: 'serialNumber',
      title,
      weight: ScoreWeights.serialNumber,
      status: ok ? 'pass' : 'fail',
      summary: ok
        ? 'Both serials match character-for-character'
        : !comparison.lengthMatches
          ? `Serial lengths differ (${comparison.first.length} vs ` + `${comparison.second.length})`
          : `${comparison.mismatchCount} character(s) differ`,
      confidence: Math.min(reads[0].confidence, reads[1].confidence),
      critical: true,
      details,
      serial: comparison,
    });
  }

  /**
   * Tells whether a serial number is "not random" (only digits are looked at,
   * at least 6 needed). Returns a short reason, or null when it looks random.
   */
  static serialPatternName(serial: string): string | null {
    const digits = serial.replace(/[^0-9]/g, '');
    if (digits.length < 6) return null;
    const d = digits.split('').map((c) => parseInt(c, 10));

    if (d.every((x) => x === d[0])) return 'the same digit repeated';
    const step = (by: number): boolean => {
      for (let i = 1; i < d.length; i++) {
        if ((d[i] - d[i - 1] + 10) % 10 !== by) return false;
      }
      return true;
    };
    if (step(1)) return 'digits counting up in order';
    if (step(9)) return 'digits counting down in order';
    let alternating = d[0] !== d[1];
    for (let i = 2; i < d.length && alternating; i++) {
      if (d[i] !== d[i - 2]) alternating = false;
    }
    if (alternating) return 'two digits repeating';
    return null;
  }

  /** Confirmed count right -> pass; could be completed by low-confidence boxes -> unclear; else fail. */
  private static _countStatus(d: FeatureDetectionModel, expected: number): CheckStatus {
    if (d.count === expected) return 'pass';
    if (d.count < expected && d.count + d.uncertainCount >= expected) return 'inconclusive';
    return 'fail';
  }

  /** Any fail wins, then any inconclusive, otherwise pass. */
  private static _worst(all: readonly CheckStatus[]): CheckStatus {
    if (all.includes('fail')) return 'fail';
    if (all.includes('inconclusive')) return 'inconclusive';
    return 'pass';
  }

  /** Suffix such as " (+1 low-confidence)" for the detail rows. */
  private static _uncertain(d: FeatureDetectionModel): string {
    return d.uncertainCount > 0 ? ` (+${d.uncertainCount} low-confidence)` : '';
  }

  // ---- Check: SBP seals ----

  private _sbpSeals(f: SideDetectionModel, b: SideDetectionModel): FeatureCheckModel {
    const fs = f.sbpSeals;
    const bs = b.sbpSeals;
    if (fs === null || bs === null) {
      return this._check({
        id: 'sbpSeals',
        title: 'SBP Seal Count',
        weight: ScoreWeights.sbpSeals,
        status: 'skipped',
        summary: _noDetector,
      });
    }
    const fc = fs.count;
    const bc = bs.count;
    const summary = `Front: ${fc}/${CurrencyRules.frontSbpSeals} | ` + `Back: ${bc}/${CurrencyRules.backSbpSeals}`;
    const details = [
      new CheckDetailModel({
        label: 'Front seals',
        value:
          `${fc} of ${CurrencyRules.frontSbpSeals}${VerificationEngine._uncertain(fs)} · ` + `${_pct(fs.confidence)}`,
        ok: fc === CurrencyRules.frontSbpSeals,
      }),
      new CheckDetailModel({
        label: 'Back seals',
        value: `${bc} of ${CurrencyRules.backSbpSeals}${VerificationEngine._uncertain(bs)} · ` + `${_pct(bs.confidence)}`,
        ok: bc === CurrencyRules.backSbpSeals,
      }),
    ];

    if (fs.confidence < _minConf || bs.confidence < _minConf) {
      return this._check({
        id: 'sbpSeals',
        title: 'SBP Seal Count',
        weight: ScoreWeights.sbpSeals,
        status: 'inconclusive',
        summary: 'Seal detections below confidence threshold',
        details,
      });
    }

    const status = VerificationEngine._worst([
      VerificationEngine._countStatus(fs, CurrencyRules.frontSbpSeals),
      VerificationEngine._countStatus(bs, CurrencyRules.backSbpSeals),
    ]);
    return this._check({
      id: 'sbpSeals',
      title: 'SBP Seal Count',
      weight: ScoreWeights.sbpSeals,
      status,
      summary: status === 'inconclusive' ? `${summary} · low-confidence seals, retake closer` : summary,
      confidence: Math.min(fs.confidence, bs.confidence),
      details,
    });
  }

  // ---- Check: lines / dots (denomination mark) ----

  private _linesDots(f: SideDetectionModel, denominationCheck: FeatureCheckModel): FeatureCheckModel {
    const title = 'Denomination Mark';
    const spec = CurrencyRules.specFor(f.denomination);
    if (spec === undefined || denominationCheck.status === 'inconclusive') {
      return this._check({
        id: 'linesDots',
        title,
        weight: ScoreWeights.linesDots,
        status: 'inconclusive',
        summary: 'Expected lines/dots unknown without a valid denomination',
      });
    }

    const lines = f.securityLines;
    const dots = f.securityDots;
    if (lines === null && dots === null) {
      return this._check({
        id: 'linesDots',
        title,
        weight: ScoreWeights.linesDots,
        status: 'skipped',
        summary: _noDetector,
      });
    }
    if (lines === null || dots === null) {
      return this._check({
        id: 'linesDots',
        title,
        weight: ScoreWeights.linesDots,
        status: 'inconclusive',
        summary: 'Lines/dots could not be inspected reliably',
      });
    }

    const rs = formatRupees(spec.value);
    const plural = (n: number, one: string) => (n === 1 ? one : `${one}s`);

    if (spec.mark === 'none') {
      const clean = lines.count === 0 && dots.count === 0;
      return this._check({
        id: 'linesDots',
        title,
        weight: ScoreWeights.linesDots,
        status: clean ? 'pass' : 'fail',
        summary: clean
          ? `No lines or dots expected for ${rs} · none found`
          : `Unexpected marks on ${rs}: ${lines.count} line, ` + `${dots.count} dot regions`,
        confidence: Math.min(lines.confidence, dots.confidence),
      });
    }

    const usesDots = spec.mark === 'dots';
    const mine = usesDots ? dots : lines;
    const other = usesDots ? lines : dots;
    const kind = usesDots ? 'dot' : 'line';
    const otherKind = usesDots ? 'lines' : 'dots';
    const n = spec.markCount;

    let status: CheckStatus;
    let summary: string;
    const seen = mine.observedMarks;
    if (other.observedMarks > 0) {
      status = 'fail';
      summary = `Security ${otherKind} found, but ${rs} uses ${plural(n, kind)}`;
    } else if (seen === 0) {
      status = mine.uncertainCount > 0 ? 'inconclusive' : 'fail';
      summary =
        status === 'inconclusive'
          ? `Security ${kind}s only faintly detected · retake in better light`
          : `No security ${kind}s found (${rs} needs ${n})`;
    } else if (seen !== n) {
      status = 'fail';
      summary = `${seen} ${plural(seen, kind)} found, ${rs} needs exactly ${n}`;
    } else {
      status = 'pass';
      summary = `Security ${plural(n, kind)}: ${n} of ${n} counted`;
    }

    return this._check({
      id: 'linesDots',
      title,
      weight: ScoreWeights.linesDots,
      status,
      summary,
      confidence: mine.count > 0 ? mine.confidence : 1,
      details: [
        new CheckDetailModel({ label: `Expected for ${rs}`, value: `${n} ${plural(n, kind)}` }),
        new CheckDetailModel({
          label: `Security ${kind} regions (YOLO)`,
          value:
            `${mine.count}${VerificationEngine._uncertain(mine)}` +
            `${mine.count > 0 ? ` · ${_pct(mine.confidence)}` : ''}`,
        }),
        new CheckDetailModel({
          label: `${kind[0].toUpperCase()}${kind.substring(1)}s counted`,
          value: `${seen} of ${n} required`,
          ok: seen === n,
        }),
        new CheckDetailModel({
          label: `Security ${otherKind} (must be absent)`,
          value: `${other.count}${VerificationEngine._uncertain(other)}`,
          ok: other.observedMarks === 0,
        }),
      ],
    });
  }

  // ---- Check: security thread ----

  private _thread(f: SideDetectionModel, b: SideDetectionModel): FeatureCheckModel {
    const title = 'Security Thread';
    const spec = CurrencyRules.specFor(f.denomination);
    if (spec !== undefined && !spec.hasThread) {
      return this._check({
        id: 'securityThread',
        title,
        weight: ScoreWeights.securityThread,
        status: 'notApplicable',
        summary: `${formatRupees(spec.value)} has no security thread`,
      });
    }

    const ft = f.securityThreads;
    const bt = b.securityThreads;
    if (ft === null && bt === null) {
      return this._check({
        id: 'securityThread',
        title,
        weight: ScoreWeights.securityThread,
        status: 'skipped',
        summary: _noDetector,
      });
    }
    if (ft === null || ft.confidence < _minConf || (bt !== null && bt.confidence < _minConf)) {
      return this._check({
        id: 'securityThread',
        title,
        weight: ScoreWeights.securityThread,
        status: 'inconclusive',
        summary: 'Thread could not be inspected reliably',
      });
    }

    const expected = CurrencyRules.securityThreads;
    const statuses: CheckStatus[] = [VerificationEngine._countStatus(ft, expected)];
    if (bt !== null) statuses.push(VerificationEngine._countStatus(bt, expected));
    const status = VerificationEngine._worst(statuses);
    let summary: string;
    switch (status) {
      case 'pass':
        summary = `Detected: ${ft.count} (exactly ${expected} required)`;
        break;
      case 'inconclusive':
        summary = 'Thread only faintly detected · tilt the note so the thread shows';
        break;
      default:
        summary =
          `Detected: ${ft.count}${bt !== null ? ` front / ${bt.count} back` : ''}` + ` — exactly ${expected} required`;
    }
    const details = [
      new CheckDetailModel({
        label: 'Front',
        value: `${ft.count}${VerificationEngine._uncertain(ft)} · ${_pct(ft.confidence)}`,
        ok: ft.count === expected,
      }),
    ];
    if (bt !== null) {
      details.push(
        new CheckDetailModel({ label: 'Back', value: `${bt.count} · ${_pct(bt.confidence)}`, ok: bt.count === expected }),
      );
    }
    return this._check({
      id: 'securityThread',
      title,
      weight: ScoreWeights.securityThread,
      status,
      summary,
      confidence: Math.min(ft.confidence, bt?.confidence ?? 1),
      details,
    });
  }

  // ---- Check: printed year and layout ----

  private _printedYear(f: SideDetectionModel): FeatureCheckModel {
    const title = 'Printed Year & Layout';
    const y = f.printedYear;
    if (y !== null && y.detected && y.confidence < _minConf) {
      return this._check({
        id: 'printedYear',
        title,
        weight: ScoreWeights.printedYear,
        status: 'inconclusive',
        summary: 'Printed year region unclear',
      });
    }
    if (y === null || !y.detected) {
      return this._check({
        id: 'printedYear',
        title,
        weight: ScoreWeights.printedYear,
        status: 'fail',
        summary: 'Printed year missing on the front',
        details: [new CheckDetailModel({ label: 'Printed year', value: 'Not found', ok: false })],
      });
    }

    const year = intTryParse(y.value ?? '');
    const sane =
      y.value === null ||
      (year !== null && year >= CurrencyRules.earliestPrintedYear && year <= this._now.getFullYear());
    return this._check({
      id: 'printedYear',
      title,
      weight: ScoreWeights.printedYear,
      status: sane ? 'pass' : 'fail',
      summary: sane ? `Year ${y.value ?? 'present'} · layout consistent` : `Implausible printed year "${y.value}"`,
      confidence: y.confidence,
      details: [
        new CheckDetailModel({
          label: 'Printed year',
          value: `${y.value ?? 'present'} · ${_pct(y.confidence)}`,
          ok: sane,
        }),
      ],
    });
  }

  // ---- Check: Rs 5,000 alteration CNN ----

  private _surface(a: AnomalyModel | null, skipReason: string | null, notApplicable: string | null): FeatureCheckModel {
    const title = 'Rs 5,000 Alteration Score (CNN)';
    if (notApplicable !== null) {
      return this._check({
        id: 'surfaceAnomaly',
        title,
        weight: ScoreWeights.surfaceAnomaly,
        status: 'notApplicable',
        summary: notApplicable,
      });
    }
    if (a === null) {
      return this._check({
        id: 'surfaceAnomaly',
        title,
        weight: ScoreWeights.surfaceAnomaly,
        status: 'skipped',
        summary: skipReason ?? 'Anomaly model did not run',
      });
    }

    const ok = !a.isStrongAnomaly;
    const consistency = 1 - clamp(a.anomalyScore / a.threshold, 0.0, 1.0) * (1 - _minConf);
    const details = [new CheckDetailModel({ label: 'Model', value: a.model })];
    if (a.frontScore !== null) {
      details.push(
        new CheckDetailModel({
          label: 'Front altered probability',
          value: toStringAsFixed(a.frontScore, 3),
          ok: a.frontScore < a.threshold,
        }),
      );
    }
    if (a.backScore !== null) {
      details.push(
        new CheckDetailModel({
          label: 'Back altered probability',
          value: toStringAsFixed(a.backScore, 3),
          ok: a.backScore < a.threshold,
        }),
      );
    }
    details.push(new CheckDetailModel({ label: 'Anomaly score', value: toStringAsFixed(a.anomalyScore, 3), ok }));
    details.push(new CheckDetailModel({ label: 'Threshold', value: toStringAsFixed(a.threshold, 2) }));
    return this._check({
      id: 'surfaceAnomaly',
      title,
      weight: ScoreWeights.surfaceAnomaly,
      status: ok ? 'pass' : 'fail',
      summary: ok
        ? `Altered probability ${toStringAsFixed(a.anomalyScore, 2)} · no synthetic alteration`
        : `Synthetic alteration suspected (${toStringAsFixed(a.anomalyScore, 2)})`,
      confidence: consistency,
      details,
    });
  }

  // ---- Check: Rs 5,000 genuine / counterfeit CNN ----

  private _counterfeitCnn(c: CounterfeitCnnModel | null, notApplicable: string | null): FeatureCheckModel {
    const title = 'Rs 5,000 Genuine/Counterfeit (CNN)';
    if (notApplicable !== null) {
      return this._check({
        id: 'counterfeitCnn',
        title,
        weight: ScoreWeights.counterfeitCnn,
        status: 'notApplicable',
        summary: notApplicable,
      });
    }
    if (c === null) {
      return this._check({
        id: 'counterfeitCnn',
        title,
        weight: ScoreWeights.counterfeitCnn,
        status: 'skipped',
        summary: 'Classifier did not run',
      });
    }

    const ok = !c.flagsCounterfeit;
    const p = c.counterfeitProbability;
    return this._check({
      id: 'counterfeitCnn',
      title,
      weight: ScoreWeights.counterfeitCnn,
      status: ok ? 'pass' : 'fail',
      summary: ok
        ? `Classified genuine · P(counterfeit) ${toStringAsFixed(p, 2)}`
        : `Classified counterfeit · P(counterfeit) ${toStringAsFixed(p, 2)}`,
      confidence: 1 - clamp(p / c.threshold, 0.0, 1.0) * (1 - _minConf),
      details: [
        new CheckDetailModel({ label: 'Model', value: c.model }),
        new CheckDetailModel({
          label: 'Front P(counterfeit)',
          value: toStringAsFixed(c.frontCounterfeit, 3),
          ok: c.frontCounterfeit < c.threshold,
        }),
        new CheckDetailModel({
          label: 'Back P(counterfeit)',
          value: toStringAsFixed(c.backCounterfeit, 3),
          ok: c.backCounterfeit < c.threshold,
        }),
        new CheckDetailModel({ label: 'Threshold', value: toStringAsFixed(c.threshold, 2) }),
      ],
    });
  }

  // ---- Check: small CNN (Rs 10-1,000) - CURRENTLY SWITCHED OFF ----

  private _smallCnn(c: CounterfeitCnnModel | null, skipReason: string | null, denomination: number | null): FeatureCheckModel {
    const title = 'Genuine/Fake (CNN)';
    if (denomination === null || denomination === 5000) {
      return this._check({
        id: 'smallCnn',
        title,
        weight: ScoreWeights.smallCnn,
        status: 'notApplicable',
        summary: denomination === 5000 ? 'Rs 5,000 uses its own two classifiers' : 'Denomination unknown',
      });
    }
    if (skipReason !== null) {
      return this._check({
        id: 'smallCnn',
        title,
        weight: ScoreWeights.smallCnn,
        status: 'inconclusive',
        summary: skipReason,
      });
    }
    if (c === null) {
      return this._check({
        id: 'smallCnn',
        title,
        weight: ScoreWeights.smallCnn,
        status: 'skipped',
        summary: 'Classifier did not run',
      });
    }

    const ok = !c.flagsCounterfeit;
    const p = c.counterfeitProbability;
    return this._check({
      id: 'smallCnn',
      title,
      weight: ScoreWeights.smallCnn,
      status: ok ? 'pass' : 'fail',
      summary: ok
        ? `Classified genuine · P(fake) ${toStringAsFixed(p, 2)}`
        : `Classified fake · P(fake) ${toStringAsFixed(p, 2)}`,
      confidence: 1 - clamp(p / c.threshold, 0.0, 1.0) * (1 - _minConf),
      details: [
        new CheckDetailModel({ label: 'Model', value: c.model }),
        new CheckDetailModel({
          label: 'Front P(fake)',
          value: toStringAsFixed(c.frontCounterfeit, 3),
          ok: c.frontCounterfeit < c.threshold,
        }),
        new CheckDetailModel({
          label: 'Back P(fake)',
          value: toStringAsFixed(c.backCounterfeit, 3),
          ok: c.backCounterfeit < c.threshold,
        }),
        new CheckDetailModel({ label: 'Threshold', value: toStringAsFixed(c.threshold, 2) }),
      ],
    });
  }

  // ---- Check: edge microprint ----

  private _microprint(m: MicroprintModel | null, denomination: number | null): FeatureCheckModel {
    const title = 'Edge Microprint';
    if (!CurrencyRules.hasMicroprint(denomination) || denomination === null) {
      return this._check({
        id: 'microprint',
        title,
        weight: ScoreWeights.microprint,
        status: 'notApplicable',
        summary: denomination === null ? 'Denomination unknown' : 'Microprint is only checked on Rs 5,000 for now',
      });
    }
    const rs = formatRupees(denomination);
    if (m === null) {
      return this._check({
        id: 'microprint',
        title,
        weight: ScoreWeights.microprint,
        status: 'skipped',
        summary: 'Not read',
      });
    }

    const source = m.source === 'close-up' ? 'close-up' : 'scan';
    const min = CurrencyRules.microprintMinOccurrences;
    const details = [
      new CheckDetailModel({ label: 'Expected text', value: `"${m.expected}" repeated` }),
      new CheckDetailModel({
        label: `Found (${source})`,
        value: `${m.occurrences}× (need ${min})`,
        ok: m.occurrences >= min ? true : null,
      }),
    ];
    if (m.conflicting !== null) {
      details.push(
        new CheckDetailModel({
          label: 'Different value repeated',
          value: `"${m.conflicting}" ${m.conflictingOccurrences}×`,
          ok: false,
        }),
      );
    }
    if (m.sample.length > 0) details.push(new CheckDetailModel({ label: 'OCR read', value: m.sample }));

    if (m.conflicting !== null) {
      return this._check({
        id: 'microprint',
        title,
        weight: ScoreWeights.microprint,
        status: 'fail',
        summary: `Border repeats "${m.conflicting}", but this is ${rs}`,
        details,
      });
    }
    if (m.occurrences >= min) {
      return this._check({
        id: 'microprint',
        title,
        weight: ScoreWeights.microprint,
        status: 'pass',
        summary: `"${m.expected}" read ${m.occurrences}× along the border (${source})`,
        confidence: clamp(0.6 + 0.08 * m.occurrences, 0.6, 1.0),
        details,
      });
    }
    return this._check({
      id: 'microprint',
      title,
      weight: ScoreWeights.microprint,
      status: 'skipped',
      summary:
        m.source === 'close-up'
          ? 'Close-up still not sharp enough to read · try again closer'
          : 'Too small to read in the full scan · tap "Check microprint close-up"',
      details,
    });
  }

  // ---- Check: back-side monument ----

  private _monument(m: MonumentResultModel | null, denomination: number | null): FeatureCheckModel {
    const title = 'Backside Monument';
    const skipped = (summary: string) =>
      this._check({ id: 'monument', title, weight: ScoreWeights.monument, status: 'skipped', summary });

    if (m === null) return skipped('Not run');
    if (!m.modelAvailable) {
      return skipped('Monument model not installed ' + '(assets/models/monument_classifier.tflite)');
    }
    const expectedName = CurrencyRules.monumentFor(denomination);
    if (denomination === null || expectedName === undefined) {
      return skipped('Denomination unknown, so the expected monument is unknown');
    }
    if (m.knownDenominations.length > 0 && !m.knownDenominations.includes(denomination)) {
      return skipped(`Monument model not trained on Rs ${denomination} yet`);
    }

    const seenDenom = m.denomination;
    const seenName =
      seenDenom === null
        ? 'no valid monument'
        : `${CurrencyRules.monumentFor(seenDenom) ?? 'null'} (Rs ${seenDenom})`;
    const details = [
      new CheckDetailModel({ label: 'Expected', value: `${expectedName} (Rs ${denomination})` }),
      new CheckDetailModel({
        label: 'Model says',
        value: `${m.label ?? '—'} · ${_pct(m.confidence)}`,
        ok: m.confidence < CurrencyRules.monumentMinConfidence ? null : seenDenom === denomination,
      }),
    ];

    if (m.confidence < CurrencyRules.monumentMinConfidence) {
      return this._check({
        id: 'monument',
        title,
        weight: ScoreWeights.monument,
        status: 'skipped',
        summary: `Monument not clear (${_pct(m.confidence)}) · ` + 'take a clearer photo',
        details,
      });
    }
    if (seenDenom === denomination) {
      return this._check({
        id: 'monument',
        title,
        weight: ScoreWeights.monument,
        status: 'pass',
        summary: `Back side verified – ${expectedName} matched`,
        confidence: m.confidence,
        details,
      });
    }
    if (!m.verified) {
      return this._check({
        id: 'monument',
        title,
        weight: ScoreWeights.monument,
        status: 'warning',
        summary:
          `Monument looks like ${seenName}, expected ${expectedName} · ` +
          'preliminary model, please check the back yourself',
        details,
      });
    }
    return this._check({
      id: 'monument',
      title,
      weight: ScoreWeights.monument,
      status: 'fail',
      summary:
        `Wrong back side: this is not a genuine Rs ${denomination} note ` + `(${seenName} instead of ${expectedName})`,
      critical: true,
      details,
    });
  }

  // ---- Check: front-side Quaid-e-Azam portrait ----

  /** Design model part of the portrait check. */
  private _portraitDesign(p: PortraitResultModel | null, denomination: number | null): FeatureCheckModel {
    const title = 'Quaid-e-Azam Portrait';
    const skipped = (summary: string) =>
      this._check({ id: 'portrait', title, weight: ScoreWeights.portrait, status: 'skipped', summary });

    if (p === null) return skipped('Not run');
    if (!p.modelAvailable) {
      return skipped('Portrait model not installed ' + '(assets/models/portrait_classifier.tflite)');
    }
    if (denomination === null || !CurrencyRules.isSupported(denomination)) {
      return skipped('Denomination unknown, so the expected portrait is unknown');
    }
    if (p.knownDenominations.length > 0 && !p.knownDenominations.includes(denomination)) {
      return skipped(`Portrait model not trained on Rs ${denomination} yet`);
    }

    const seenDenom = p.denomination;
    const seenName = seenDenom === null ? 'no valid portrait' : `the Rs ${seenDenom} portrait`;
    const details = [
      new CheckDetailModel({ label: 'Expected', value: `Quaid-e-Azam portrait of Rs ${denomination}` }),
      new CheckDetailModel({
        label: 'Model says',
        value: `${p.label ?? '—'} · ${_pct(p.confidence)}`,
        ok: p.confidence < CurrencyRules.portraitMinConfidence ? null : seenDenom === denomination,
      }),
    ];

    if (p.confidence < CurrencyRules.portraitMinConfidence) {
      return this._check({
        id: 'portrait',
        title,
        weight: ScoreWeights.portrait,
        status: 'skipped',
        summary: `Portrait not clear (${_pct(p.confidence)}) · ` + 'take a clearer photo of the front',
        details,
      });
    }
    if (seenDenom === denomination) {
      return this._check({
        id: 'portrait',
        title,
        weight: ScoreWeights.portrait,
        status: 'pass',
        summary: 'Front side verified – Quaid-e-Azam portrait matched',
        confidence: p.confidence,
        details,
      });
    }
    if (!p.verified) {
      return this._check({
        id: 'portrait',
        title,
        weight: ScoreWeights.portrait,
        status: 'warning',
        summary:
          `Front looks like ${seenName}, expected the Rs ${denomination} ` +
          'design · preliminary model, please check the front yourself',
        details,
      });
    }
    return this._check({
      id: 'portrait',
      title,
      weight: ScoreWeights.portrait,
      status: 'fail',
      summary:
        'Wrong front side: the portrait side does not match a genuine ' + `Rs ${denomination} note (${seenName} instead)`,
      critical: true,
      details,
    });
  }

  /** The portrait check shown to the user: design model + face model. */
  private _portrait(p: PortraitResultModel | null, denomination: number | null): FeatureCheckModel {
    const title = 'Quaid-e-Azam Portrait';
    const design = this._portraitDesign(p, denomination);
    if (p === null || !p.faceAvailable) return design;

    const minConf = CurrencyRules.portraitMinConfidence;
    const genuine = p.faceLabel === 'genuine';
    const clear = p.faceLabel !== null && p.faceConfidence >= minConf;
    const details = [
      ...design.details,
      new CheckDetailModel({
        label: 'Face check',
        value: `${p.faceLabel ?? '—'} · ${_pct(p.faceConfidence)}`,
        ok: clear ? genuine : null,
      }),
    ];
    const make = (status: CheckStatus, summary: string, o: { confidence?: number; critical?: boolean } = {}) =>
      this._check({
        id: 'portrait',
        title,
        weight: ScoreWeights.portrait,
        status,
        summary,
        confidence: o.confidence ?? 1,
        critical: o.critical ?? false,
        details,
      });

    if (design.status === 'fail') return make('fail', design.summary, { critical: true });
    if (!clear) {
      return make(
        'skipped',
        `Portrait face not clear (${_pct(p.faceConfidence)}) · take a clearer photo of the front`,
      );
    }
    if (!genuine) {
      if (!p.faceVerified) {
        return make(
          'warning',
          'The portrait may be changed · preliminary model, please check the portrait yourself',
        );
      }
      return make(
        'fail',
        'The portrait is not the genuine Quaid-e-Azam portrait (another face, ' +
          'an accessory such as glasses, earrings or a nose pin, or a changed expression)',
        { critical: true },
      );
    }
    if (design.status === 'warning') return design;
    const conf =
      design.status === 'pass' ? (p.faceConfidence < p.confidence ? p.faceConfidence : p.confidence) : p.faceConfidence;
    return make('pass', 'Front side verified – Quaid-e-Azam portrait matched', { confidence: conf });
  }
}

/** Formats 0..1 as a whole-number percent, for example 0.87 -> "87%". */
function _pct(v: number): string {
  return `${dartRound(v * 100)}%`;
}
