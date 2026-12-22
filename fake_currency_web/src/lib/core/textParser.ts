/**
 * Cleans up OCR text into serial numbers and printed years.
 *
 * In: lines of OCR text read from crops YOLO located. Out: a SerialRead
 * (letters + 7 digits), a pair of reconciled serial reads, or a 4-digit year.
 * Pure text logic. Port of data/on_device/note_text_parser.dart.
 */

/** One OCR line with its confidence (null on platforms that omit it). */
export class OcrLine {
  /** The text OCR read on this line. */
  readonly text: string;
  /** OCR confidence 0-1, or null if the platform gives none. */
  readonly confidence: number | null;

  constructor(text: string, confidence: number | null = null) {
    this.text = text;
    this.confidence = confidence;
  }
}

/** A serial read from one crop. */
export class SerialRead {
  /** Normalised serial (letters prefix + 7 digits), or '' if not found. */
  readonly text: string;
  /** Lowest line confidence, 0-1 (0.4 is used for an unreliable read). */
  readonly confidence: number;
  /** What OCR returned (alphanumerics only), for diagnostics. */
  readonly raw: string;
  /** Characters changed by look-alike correction (e.g. O->0 in digits). */
  readonly fixes: number;

  constructor(text: string, confidence: number, o: { raw?: string; fixes?: number } = {}) {
    this.text = text;
    this.confidence = confidence;
    this.raw = o.raw ?? '';
    this.fixes = o.fixes ?? 0;
  }

  /** A "nothing found" result. */
  static readonly empty = new SerialRead('', 0);

  /** True when no serial was found. */
  get isEmpty(): boolean {
    return this.text.length === 0;
  }
}

/** Letter -> digit look-alikes, applied only inside the digit part. */
const _toDigit: Readonly<Record<string, string>> = {
  O: '0', Q: '0', D: '0', U: '0',
  I: '1', L: '1', J: '1',
  Z: '2', S: '5', G: '6', T: '7', B: '8',
};

/** Digit -> letter look-alikes, applied only inside the letter prefix. */
const _toLetter: Readonly<Record<string, string>> = {
  '0': 'O', '1': 'I', '2': 'Z', '4': 'A', '5': 'S',
  '6': 'G', '7': 'T', '8': 'B',
};

const has = (m: Readonly<Record<string, string>>, k: string) => Object.prototype.hasOwnProperty.call(m, k);

/** True for '0'-'9'. */
function _isDigit(c: string): boolean {
  const u = c.charCodeAt(0);
  return u >= 48 && u <= 57;
}

/** True for 'A'-'Z'. */
function _isLetter(c: string): boolean {
  const u = c.charCodeAt(0);
  return u >= 65 && u <= 90;
}

/** Matches a standalone 4-digit year from 1940 to 2099. */
const _year = /(?<![0-9])(19[4-9][0-9]|20[0-9]{2})(?![0-9])/g;

/** Cleans OCR text read from YOLO-located crops. */
export abstract class NoteTextParser {
  /** Confidence assumed for an OCR line that has none. */
  static readonly defaultLineConfidence = 0.8;
  /** Pakistani serials: 2-3 letters followed by 7 digits. */
  static readonly serialDigits = 7;
  /** Fewest letters allowed in the serial prefix. */
  static readonly minPrefix = 2;
  /** Most letters allowed in the serial prefix. */
  static readonly maxPrefix = 3;

  /** Maps common OCR letter/digit confusions inside numeric runs. */
  static fixDigits(s: string): string {
    return s
      .split('')
      .map((c) => (has(_toDigit, c) ? _toDigit[c] : c))
      .join('');
  }

  /**
   * Finds the serial anywhere in the crop's OCR text: all lines joined, the
   * best "letters + 7 digits" window taken, look-alikes corrected by position.
   */
  static serialFromCrop(lines: readonly OcrLine[]): SerialRead {
    if (lines.length === 0) return SerialRead.empty;
    const raw = lines.map((l) => l.text.toUpperCase().replace(/[^A-Z0-9]/g, '')).join('');
    const conf = lines
      .map((l) => l.confidence ?? NoteTextParser.defaultLineConfidence)
      .reduce((a, b) => (a < b ? a : b));
    const chars = raw.split('');
    const n = NoteTextParser.serialDigits;

    let best: SerialRead | null = null;
    let bestTrueDigits = -1;
    let bestFixes = 1 << 30;
    for (let start = 0; start + n <= chars.length; start++) {
      const run = chars.slice(start, start + n);
      if (!run.every((c) => _isDigit(c) || has(_toDigit, c))) continue;
      // Do not take 7 digits out of a longer number.
      if (start + n < chars.length && _isDigit(chars[start + n])) continue;

      const prefix: string[] = [];
      let fixes = 0;
      let i = start - 1;
      while (i >= 0 && prefix.length < NoteTextParser.maxPrefix) {
        const c = chars[i];
        if (_isLetter(c)) {
          prefix.unshift(c);
        } else if (
          has(_toLetter, c) &&
          (prefix.length < NoteTextParser.minPrefix || (i > 0 && _isLetter(chars[i - 1])))
        ) {
          prefix.unshift(_toLetter[c]);
          fixes++;
        } else {
          break;
        }
        i--;
      }
      if (prefix.length < NoteTextParser.minPrefix) continue;

      const trueDigits = run.filter(_isDigit).length;
      fixes += n - trueDigits;
      const text = `${prefix.join('')}${NoteTextParser.fixDigits(run.join(''))}`;
      if (trueDigits > bestTrueDigits || (trueDigits === bestTrueDigits && fixes < bestFixes)) {
        best = new SerialRead(text, conf, { raw, fixes });
        bestTrueDigits = trueDigits;
        bestFixes = fixes;
      }
    }
    return best ?? new SerialRead('', 0, { raw });
  }

  /**
   * Combines two OCR passes for each of the two serial regions into final
   * reads (match / stable mismatch / unsure at 0.4 confidence).
   */
  static reconcile(regionA: readonly SerialRead[], regionB: readonly SerialRead[]): [SerialRead, SerialRead] {
    const a = regionA.filter((r) => !r.isEmpty);
    const b = regionB.filter((r) => !r.isEmpty);
    if (a.length === 0 || b.length === 0) {
      return [a[0] ?? regionA[0] ?? SerialRead.empty, b[0] ?? regionB[0] ?? SerialRead.empty];
    }
    for (const x of a) {
      for (const y of b) {
        if (x.text === y.text) return [x, y];
      }
    }
    const stable = (r: readonly SerialRead[]) => r.length >= 2 && r.every((e) => e.text === r[0].text);
    if (stable(a) && stable(b)) return [a[0], b[0]];

    const unsure = (r: readonly SerialRead[]) => new SerialRead(r[0].text, 0.4, { raw: r[0].raw, fixes: r[0].fixes });
    return [stable(a) ? a[0] : unsure(a), stable(b) ? b[0] : unsure(b)];
  }

  /** Four-digit year (1947..maxYear) from a printed-year crop, or null. */
  static yearFromCrop(lines: readonly OcrLine[], o: { maxYear: number }): string | null {
    for (const l of lines) {
      for (const m of NoteTextParser.fixDigits(l.text.toUpperCase()).matchAll(_year)) {
        const y = parseInt(m[1], 10);
        if (y >= 1947 && y <= o.maxYear) return m[1];
      }
    }
    return null;
  }
}
