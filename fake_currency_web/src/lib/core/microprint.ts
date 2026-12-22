/**
 * Scores the tiny repeated denomination text along a note border
 * ("5000 5000 5000..."). Text-only part of
 * data/on_device/microprint_reader.dart (the OCR itself lives elsewhere).
 */
import { MicroprintModel } from './models';
import { CurrencyRules } from './rules';
import { NoteTextParser } from './textParser';

/** Non-overlapping occurrences of [needle] in [haystack]. */
function _count(haystack: string, needle: string): number {
  let n = 0;
  let i = 0;
  while ((i = haystack.indexOf(needle, i)) !== -1) {
    n++;
    i += needle.length;
  }
  return n;
}

export abstract class MicroprintRules {
  /** Repeats of the expected value needed to pass (set in CurrencyRules). */
  static readonly minOccurrences = CurrencyRules.microprintMinOccurrences;

  /** Values whose repetition on the border would contradict the detected denomination. */
  static readonly conflictCandidates: ReadonlySet<number> = new Set([500, 1000, 5000]);

  /**
   * Counts the expected value and any clearly conflicting denomination in
   * OCR [texts]. Text is digit-normalised and non-digits removed, because
   * repeated microprint is often read as one long run ("500050005000").
   */
  static evaluate(expected: number, texts: readonly string[], o: { source: string }): MicroprintModel {
    // Step 1: digits only, texts joined with '|' so counts cannot span images.
    const digits = texts.map((t) => NoteTextParser.fixDigits(t.toUpperCase()).replace(/[^0-9]/g, '')).join('|');

    // Step 2: count the expected value.
    const found = _count(digits, `${expected}`);
    // Step 3: conflicting denomination (only when the expected value is absent).
    let conflict: number | null = null;
    let conflictCount = 0;
    if (found === 0) {
      for (const other of MicroprintRules.conflictCandidates) {
        if (other === expected || `${expected}`.includes(`${other}`)) continue;
        const n = _count(digits, `${other}`);
        if (n >= MicroprintRules.minOccurrences && n > conflictCount) {
          conflict = other;
          conflictCount = n;
        }
      }
    }

    // Step 4: the sample (first 48 chars) is for display.
    const sample = digits.replace(/\|/g, ' ').trim();
    return new MicroprintModel({
      expected,
      occurrences: found,
      source: o.source,
      conflicting: conflict,
      conflictingOccurrences: conflictCount,
      sample: sample.length > 48 ? `${sample.substring(0, 48)}…` : sample,
    });
  }

  /**
   * True once [texts] already contain enough repeats: further strips cannot
   * change a PASS, so OCR can stop early (the loop rule of MicroprintReader.read).
   */
  static hasEnough(expected: number, texts: readonly string[], o: { source: string }): boolean {
    return MicroprintRules.evaluate(expected, texts, o).occurrences >= MicroprintRules.minOccurrences;
  }
}
