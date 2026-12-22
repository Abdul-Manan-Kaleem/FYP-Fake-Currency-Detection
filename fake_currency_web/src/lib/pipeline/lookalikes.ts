import { SerialRead } from '../core/textParser';

/**
 * Web-only OCR fix. Tesseract (unlike ML Kit) often reads the serial's first letter
 * "Z" as "7" (then mapped to "T"). When both serials have the same 7 digits and their
 * letter prefixes differ only by such look-alike characters, the read that needed fewer
 * look-alike corrections is trusted for both. Real differences (other digits, other
 * letters) are left alone, so a genuine mismatch still fails.
 */
const LOOKALIKE_GROUPS = ['ZT27', 'B8E', 'OD0Q', 'S5', 'IL1', 'G6C'];
function sameGroup(a: string, b: string): boolean {
  return a === b || LOOKALIKE_GROUPS.some((g) => g.includes(a) && g.includes(b));
}
export function resolveLookalikes(x: SerialRead, y: SerialRead): [SerialRead, SerialRead] {
  if (x.isEmpty || y.isEmpty || x.text === y.text || x.text.length !== y.text.length) return [x, y];
  const digits = (s: string) => s.slice(-7);
  if (digits(x.text) !== digits(y.text)) return [x, y];
  const px = x.text.slice(0, -7);
  const py = y.text.slice(0, -7);
  for (let i = 0; i < px.length; i++) if (!sameGroup(px[i], py[i])) return [x, y];
  const trusted = x.fixes < y.fixes || (x.fixes === y.fixes && x.confidence >= y.confidence) ? x : y;
  const fixed = (r: SerialRead) =>
    r === trusted ? r : new SerialRead(trusted.text, trusted.confidence, { raw: r.raw, fixes: r.fixes });
  return [fixed(x), fixed(y)];
}
