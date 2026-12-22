/**
 * Manual photo enhancement (port of photo_enhancer.dart).
 *
 * Never applied automatically: only when the user turns Enhance ON. Makes an
 * enhanced COPY (auto levels: darkest value -> 0, brightest -> 255, colours kept);
 * the original photo is never changed.
 */
import { decodeBlob, toCanvas } from './image';

export async function enhancePhoto(blob: Blob): Promise<Blob> {
  const img = await decodeBlob(blob);
  let lo = 255;
  let hi = 0;
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const v = d[i + c];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  const span = Math.max(1, hi - lo);
  const out = new Uint8ClampedArray(d.length);
  for (let i = 0; i < d.length; i += 4) {
    out[i] = ((d[i] - lo) * 255) / span;
    out[i + 1] = ((d[i + 1] - lo) * 255) / span;
    out[i + 2] = ((d[i + 2] - lo) * 255) / span;
    out[i + 3] = 255;
  }
  const canvas = toCanvas({ width: img.width, height: img.height, data: out });
  if ('convertToBlob' in canvas) return (canvas as OffscreenCanvas).convertToBlob({ type: 'image/jpeg', quality: 0.95 });
  return new Promise((res) => (canvas as HTMLCanvasElement).toBlob((b) => res(b!), 'image/jpeg', 0.95));
}
