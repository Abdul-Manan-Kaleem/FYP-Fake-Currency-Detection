/**
 * Small helpers that reproduce Dart number/string semantics exactly, so the
 * TypeScript port behaves the same as the Flutter app.
 */

/** Dart `num.round()`: halves round away from zero (JS Math.round rounds toward +inf). */
export function dartRound(x: number): number {
  return x < 0 ? -Math.round(-x) : Math.round(x);
}

/** Dart `num.clamp(lo, hi)`. */
export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/** Dart `double.toStringAsFixed(digits)`. */
export function toStringAsFixed(x: number, digits: number): string {
  return x.toFixed(digits);
}

const INT_RE = /^\s*([+-]?)(?:0[xX]([0-9a-fA-F]+)|([0-9]+))\s*$/;

/** Dart `int.tryParse(source)` (decimal or 0x-hex, optional sign, surrounding whitespace allowed). */
export function intTryParse(source: string): number | null {
  const m = INT_RE.exec(source);
  if (!m) return null;
  const v = m[2] !== undefined ? parseInt(m[2], 16) : parseInt(m[3] as string, 10);
  return m[1] === '-' ? -v : v;
}

/** Dart `int.parse(source)`: like [intTryParse] but throws on bad input. */
export function intParse(source: string): number {
  const v = intTryParse(source);
  if (v === null) throw new Error(`FormatException: Invalid radix-10 number (at character 1)\n${source}`);
  return v;
}

/** Plain JSON object type used by every fromJson/toJson. */
export type JsonMap = Record<string, unknown>;

/** True for a non-null, non-array object (Dart `is Map`). */
export function isMap(v: unknown): v is JsonMap {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Dart `v as String`: throws when [v] is not a string. */
export function asString(v: unknown, key = ''): string {
  if (typeof v !== 'string') throw new TypeError(`Expected a String for '${key}', got ${v === null ? 'null' : typeof v}`);
  return v;
}

/** Dart `v as String?`. */
export function asStringOrNull(v: unknown, key = ''): string | null {
  if (v === null || v === undefined) return null;
  return asString(v, key);
}

/** Dart `v as num`: throws when [v] is not a number. */
export function asNum(v: unknown, key = ''): number {
  if (typeof v !== 'number') throw new TypeError(`Expected a num for '${key}', got ${v === null ? 'null' : typeof v}`);
  return v;
}

/** Dart `v as List?` (null when absent). */
export function asListOrNull(v: unknown, key = ''): unknown[] | null {
  if (v === null || v === undefined) return null;
  if (!Array.isArray(v)) throw new TypeError(`Expected a List for '${key}'`);
  return v;
}

/** Dart `'$v'` string interpolation for JSON scalars. */
export function dartToString(v: unknown): string {
  if (v === null || v === undefined) return 'null';
  return String(v);
}

/** Dart `Enum.values.byName(name)`: throws for an unknown name. */
export function byName<T extends string>(values: readonly T[], name: unknown): T {
  const found = values.find((v) => v === name);
  if (found === undefined) throw new Error(`Invalid argument (name): No enum value with that name: "${String(name)}"`);
  return found;
}
