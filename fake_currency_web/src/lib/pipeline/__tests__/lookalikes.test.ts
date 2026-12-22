import { describe, expect, it } from 'vitest';
import { SerialRead } from '../../core/textParser';
import { resolveLookalikes } from '../lookalikes';

const r = (text: string, confidence: number, fixes: number) => new SerialRead(text, confidence, { raw: text, fixes });

describe('resolveLookalikes (web OCR fix)', () => {
  it('trusts the read with fewer corrections when only look-alike letters differ', () => {
    const [a, b] = resolveLookalikes(r('ZB3987721', 0.85, 0), r('TB3987721', 0, 2));
    expect(a.text).toBe('ZB3987721');
    expect(b.text).toBe('ZB3987721');
    expect(b.confidence).toBe(0.85);
  });
  it('keeps a real letter difference', () => {
    const [a, b] = resolveLookalikes(r('ZB3987721', 0.85, 0), r('KB3987721', 0.8, 0));
    expect([a.text, b.text]).toEqual(['ZB3987721', 'KB3987721']);
  });
  it('keeps a digit difference', () => {
    const [a, b] = resolveLookalikes(r('ZB3987721', 0.85, 0), r('TB3987722', 0.8, 2));
    expect([a.text, b.text]).toEqual(['ZB3987721', 'TB3987722']);
  });
});
