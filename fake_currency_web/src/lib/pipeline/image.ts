/**
 * Image preparation for the models, in the browser.
 *
 * Port of `image_preprocessor.dart` + `native_decoder.dart` from the Flutter app.
 * Decoding and resizing use the browser's canvas (EXIF orientation applied); the
 * pixel maths (letterbox, quality, mark counting, Pillow-compatible resize) is the same.
 */

/** Decoded RGBA pixels. */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray; // RGBA, row-major
}

/** Any box with these sides (YOLO boxes in working-image pixels). */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const YOLO_SIZE = 640;
export const CNN_SIZE = 224;
export const WORKING_LONG_SIDE = 2048;
export const PAD_VALUE = 114;
export const SHARP_VARIANCE = 120;
export const FULL_GLARE_FRACTION = 0.25;
export const CLOSE_UP_SHARP_VARIANCE = 60;

// ---------------------------------------------------------------- canvas helpers

function makeCanvas(w: number, h: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function ctx2d(c: OffscreenCanvas | HTMLCanvasElement) {
  const ctx = c.getContext('2d', { willReadFrequently: true }) as
    | OffscreenCanvasRenderingContext2D
    | CanvasRenderingContext2D
    | null;
  if (!ctx) throw new Error('Canvas 2D is not available in this browser.');
  return ctx;
}

/** Puts pixels on a canvas (for drawing, resizing or OCR). */
export function toCanvas(img: RgbaImage): OffscreenCanvas | HTMLCanvasElement {
  const c = makeCanvas(img.width, img.height);
  ctx2d(c).putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  return c;
}

function fromCanvas(c: OffscreenCanvas | HTMLCanvasElement): RgbaImage {
  const d = ctx2d(c).getImageData(0, 0, c.width, c.height);
  return { width: c.width, height: c.height, data: d.data };
}

/** Decodes a photo (EXIF orientation applied), long side at most [maxLongSide]. */
export async function decodeBlob(blob: Blob, maxLongSide?: number): Promise<RgbaImage> {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  let w = bmp.width;
  let h = bmp.height;
  if (maxLongSide && Math.max(w, h) > maxLongSide) {
    const s = maxLongSide / Math.max(w, h);
    w = Math.max(1, Math.round(w * s));
    h = Math.max(1, Math.round(h * s));
  }
  const c = makeCanvas(w, h);
  const ctx = ctx2d(c);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return fromCanvas(c);
}

/** Resizes with the browser's smoothing (bilinear/area). */
export function resize(img: RgbaImage, w: number, h: number): RgbaImage {
  const src = toCanvas(img);
  const c = makeCanvas(w, h);
  const ctx = ctx2d(c);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src as CanvasImageSource, 0, 0, w, h);
  return fromCanvas(c);
}

export function crop(img: RgbaImage, x: number, y: number, w: number, h: number): RgbaImage {
  x = Math.max(0, Math.min(img.width - 1, Math.round(x)));
  y = Math.max(0, Math.min(img.height - 1, Math.round(y)));
  w = Math.max(1, Math.min(img.width - x, Math.round(w)));
  h = Math.max(1, Math.min(img.height - y, Math.round(h)));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < h; j++) {
    const s = ((y + j) * img.width + x) * 4;
    out.set(img.data.subarray(s, s + w * 4), j * w * 4);
  }
  return { width: w, height: h, data: out };
}

/** Rotates by +90 (clockwise) or -90 (counter-clockwise). */
export function rotate90(img: RgbaImage, clockwise: boolean): RgbaImage {
  const { width: w, height: h } = img;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = clockwise ? h - 1 - y : y;
      const ny = clockwise ? x : w - 1 - x;
      const si = (y * w + x) * 4;
      const di = (ny * h + nx) * 4;
      out[di] = img.data[si];
      out[di + 1] = img.data[si + 1];
      out[di + 2] = img.data[si + 2];
      out[di + 3] = 255;
    }
  }
  return { width: h, height: w, data: out };
}

/** Grey value per pixel (ITU-R BT.601, like the `image` package). */
export function luminance(img: RgbaImage): Uint8Array {
  const n = img.width * img.height;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    out[i] = Math.round(0.299 * img.data[p] + 0.587 * img.data[p + 1] + 0.114 * img.data[p + 2]);
  }
  return out;
}

/** Grey copy with the contrast stretched to 0-255 (used for the "enhanced" OCR crop). */
export function grayNormalized(img: RgbaImage): RgbaImage {
  const lum = luminance(img);
  let lo = 255;
  let hi = 0;
  for (const v of lum) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = Math.max(1, hi - lo);
  const out = new Uint8ClampedArray(lum.length * 4);
  for (let i = 0; i < lum.length; i++) {
    const v = ((lum[i] - lo) * 255) / span;
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v;
    out[i * 4 + 3] = 255;
  }
  return { width: img.width, height: img.height, data: out };
}

// ---------------------------------------------------------------- prepared image

export interface Letterbox {
  scale: number;
  padX: number;
  padY: number;
}

/** Letterboxed-input box -> working-image box. */
export function letterboxToImage<T extends Box>(lb: Letterbox, b: T): Box {
  return {
    left: (b.left - lb.padX) / lb.scale,
    top: (b.top - lb.padY) / lb.scale,
    right: (b.right - lb.padX) / lb.scale,
    bottom: (b.bottom - lb.padY) / lb.scale,
  };
}

export interface Quality {
  blurScore: number;
  glareScore: number;
  brightness: number;
}

export interface PreparedImage {
  pixels: RgbaImage;
  width: number;
  height: number;
  /** float32 [1, 3, 640, 640], channels-first RGB in 0-1. */
  yoloInput: Float32Array;
  letterbox: Letterbox;
  /** float32 [1, 224, 224, 3] RGB 0-255 (Rs 5,000 alteration CNN). */
  cnnInput: Float32Array;
  quality: Quality;
  aspectRatio: number;
  paperWhiteFraction: number;
}

export function prepareFromPixels(pixels: RgbaImage): PreparedImage {
  const { yolo, letterbox } = letterboxYolo(pixels);
  return {
    pixels,
    width: pixels.width,
    height: pixels.height,
    yoloInput: yolo,
    letterbox,
    cnnInput: cnnTensor(pixels),
    quality: quality(pixels),
    aspectRatio: Math.max(pixels.width, pixels.height) / Math.max(1, Math.min(pixels.width, pixels.height)),
    paperWhiteFraction: paperWhiteFraction(pixels),
  };
}

export async function prepare(blob: Blob): Promise<PreparedImage> {
  return prepareFromPixels(await decodeBlob(blob, WORKING_LONG_SIDE));
}

function letterboxYolo(img: RgbaImage): { yolo: Float32Array; letterbox: Letterbox } {
  const scale = Math.min(YOLO_SIZE / img.width, YOLO_SIZE / img.height);
  const nw = Math.round(img.width * scale);
  const nh = Math.round(img.height * scale);
  const r = resize(img, nw, nh);
  const padX = Math.floor((YOLO_SIZE - nw) / 2);
  const padY = Math.floor((YOLO_SIZE - nh) / 2);
  const plane = YOLO_SIZE * YOLO_SIZE;
  const out = new Float32Array(3 * plane).fill(PAD_VALUE / 255);
  for (let y = 0; y < nh; y++) {
    const row = (y + padY) * YOLO_SIZE + padX;
    for (let x = 0; x < nw; x++) {
      const p = (y * nw + x) * 4;
      const i = row + x;
      out[i] = r.data[p] / 255;
      out[plane + i] = r.data[p + 1] / 255;
      out[2 * plane + i] = r.data[p + 2] / 255;
    }
  }
  return { yolo: out, letterbox: { scale, padX, padY } };
}

function cnnTensor(img: RgbaImage): Float32Array {
  const r = resize(img, CNN_SIZE, CNN_SIZE);
  const out = new Float32Array(CNN_SIZE * CNN_SIZE * 3);
  for (let i = 0, j = 0; i < CNN_SIZE * CNN_SIZE; i++) {
    out[j++] = r.data[i * 4];
    out[j++] = r.data[i * 4 + 1];
    out[j++] = r.data[i * 4 + 2];
  }
  return out;
}

function laplacianOf(lum: Uint8Array | Float64Array, w: number, h: number): number {
  let sum = 0;
  let sq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const c = y * w + x;
      const l = lum[c - 1] + lum[c + 1] + lum[c - w] + lum[c + w] - 4 * lum[c];
      sum += l;
      sq += l * l;
      n++;
    }
  }
  if (n === 0) return 0;
  const mean = sum / n;
  return sq / n - mean * mean;
}

/** Variance of the 4-neighbour Laplacian on grayscale: low = blurry. */
export function laplacianVariance(img: RgbaImage): number {
  return laplacianOf(luminance(img), img.width, img.height);
}

function quality(img: RgbaImage): Quality {
  const small = resize(img, 480, Math.max(1, Math.round((img.height * 480) / img.width)));
  const lum = luminance(small);
  let sum = 0;
  let blown = 0;
  for (const v of lum) {
    sum += v;
    if (v >= 250) blown++;
  }
  const variance = laplacianOf(lum, small.width, small.height);
  const total = small.width * small.height;
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  return {
    blurScore: clamp01(1 - variance / SHARP_VARIANCE),
    glareScore: clamp01(blown / total / FULL_GLARE_FRACTION),
    brightness: sum / total / 255,
  };
}

/** Share of pixels that look like blank paper (bright and colourless). */
export function paperWhiteFraction(img: RgbaImage): number {
  const small = resize(img, 256, Math.max(1, Math.round((img.height * 256) / img.width)));
  let white = 0;
  const n = small.width * small.height;
  for (let i = 0; i < n; i++) {
    const r = small.data[i * 4];
    const g = small.data[i * 4 + 1];
    const b = small.data[i * 4 + 2];
    const lo = Math.min(r, g, b);
    const hi = Math.max(r, g, b);
    if (lo >= 200 && hi - lo <= 28) white++;
  }
  return white / n;
}

// ---------------------------------------------------------------- Pillow BILINEAR resize

const PRECISION_BITS = 32 - 8 - 2;

function coeffs(inSize: number, outSize: number) {
  const scale = inSize / outSize;
  const filterScale = scale < 1 ? 1 : scale;
  const support = filterScale;
  const ss = 1 / filterScale;
  const bounds0: number[] = [];
  const bounds1: number[] = [];
  const kernels: number[][] = [];
  for (let xx = 0; xx < outSize; xx++) {
    const center = (xx + 0.5) * scale;
    let xmin = Math.floor(center - support + 0.5);
    if (xmin < 0) xmin = 0;
    let xmax = Math.floor(center + support + 0.5);
    if (xmax > inSize) xmax = inSize;
    xmax -= xmin;
    const k: number[] = [];
    let ww = 0;
    for (let x = 0; x < xmax; x++) {
      const t = Math.abs((x + xmin - center + 0.5) * ss);
      const v = t < 1 ? 1 - t : 0;
      k.push(v);
      ww += v;
    }
    kernels.push(
      k.map((v) => {
        const nrm = ww === 0 ? v : v / ww;
        const f = nrm * (1 << PRECISION_BITS);
        return f < 0 ? Math.trunc(f - 0.5) : Math.trunc(f + 0.5);
      }),
    );
    bounds0.push(xmin);
    bounds1.push(xmax);
  }
  return { bounds0, bounds1, kernels };
}

function clip8(v: number): number {
  if (v >= 2 ** (PRECISION_BITS + 8)) return 255;
  if (v <= 0) return 0;
  return Math.floor(v / 2 ** PRECISION_BITS);
}

function resamplePass(
  src: ArrayLike<number>,
  w: number,
  h: number,
  outSize: number,
  horizontal: boolean,
  srcChannels: number,
): Uint8Array {
  const inSize = horizontal ? w : h;
  const { bounds0, bounds1, kernels } = coeffs(inSize, outSize);
  const ow = horizontal ? outSize : w;
  const oh = horizontal ? h : outSize;
  const out = new Uint8Array(ow * oh * 3);
  const half = 2 ** (PRECISION_BITS - 1);
  for (let y = 0; y < oh; y++) {
    for (let x = 0; x < ow; x++) {
      const o = horizontal ? x : y;
      const xmin = bounds0[o];
      const n = bounds1[o];
      const k = kernels[o];
      let r = half;
      let g = half;
      let b = half;
      for (let t = 0; t < n; t++) {
        const si = horizontal ? (y * w + xmin + t) * srcChannels : ((xmin + t) * w + x) * srcChannels;
        r += src[si] * k[t];
        g += src[si + 1] * k[t];
        b += src[si + 2] * k[t];
      }
      const oi = (y * ow + x) * 3;
      out[oi] = clip8(r);
      out[oi + 1] = clip8(g);
      out[oi + 2] = clip8(b);
    }
  }
  return out;
}

/** Port of Pillow `resize(BILINEAR)`: HWC RGB floats 0-255 (as torchvision Resize in training). */
export function pilBilinearRgba(img: RgbaImage, outW: number, outH: number): Float32Array {
  const horiz = resamplePass(img.data, img.width, img.height, outW, true, 4);
  const both = resamplePass(horiz, outW, img.height, outH, false, 3);
  return Float32Array.from(both);
}

// ---------------------------------------------------------------- classifier inputs

/**
 * Monument / portrait models: whole image letterboxed on grey 114 into a
 * size x size square, then x / 127.5 - 1 (or centre square crop if !letterbox).
 */
export function teachableMachineInput(img: RgbaImage, size: number, letterbox: boolean): Float32Array {
  let square: RgbaImage;
  if (letterbox) {
    const r = size / Math.max(img.width, img.height);
    const w = Math.max(1, Math.round(img.width * r));
    const h = Math.max(1, Math.round(img.height * r));
    const scaled = resize(img, w, h);
    const data = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 114;
      data[i * 4 + 3] = 255;
    }
    const ox = Math.floor((size - w) / 2);
    const oy = Math.floor((size - h) / 2);
    for (let y = 0; y < h; y++) {
      data.set(scaled.data.subarray(y * w * 4, (y + 1) * w * 4), ((y + oy) * size + ox) * 4);
    }
    square = { width: size, height: size, data };
  } else {
    const side = Math.min(img.width, img.height);
    square = resize(crop(img, (img.width - side) / 2, (img.height - side) / 2, side, side), size, size);
  }
  const out = new Float32Array(size * size * 3);
  for (let i = 0, j = 0; i < size * size; i++) {
    out[j++] = square.data[i * 4] / 127.5 - 1;
    out[j++] = square.data[i * 4 + 1] / 127.5 - 1;
    out[j++] = square.data[i * 4 + 2] / 127.5 - 1;
  }
  return out;
}

// ---------------------------------------------------------------- mark counting

/** Counts separate dark marks (dots or lines) inside one box, on the original pixels. */
export function countMarksIn(img: RgbaImage, box: Box): number | null {
  const bw = box.right - box.left;
  const bh = box.bottom - box.top;
  const mx = bw * 0.04;
  const my = bh * 0.04;
  const x = Math.trunc(Math.max(0, Math.min(img.width - 1, box.left - mx)));
  const y = Math.trunc(Math.max(0, Math.min(img.height - 1, box.top - my)));
  const r = Math.trunc(Math.max(x + 1, Math.min(img.width, box.right + mx)));
  const b = Math.trunc(Math.max(y + 1, Math.min(img.height, box.bottom + my)));
  const c = crop(img, x, y, r - x, b - y);
  const w = c.width;
  const h = c.height;
  const total = w * h;
  const lum = luminance(c);
  const hist = new Array<number>(256).fill(0);
  for (const v of lum) hist[v]++;

  // Otsu threshold
  let sumAll = 0;
  for (let t = 0; t < 256; t++) sumAll += t * hist[t];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 0;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      threshold = t;
    }
  }

  // 8-neighbour flood fill of dark pixels
  const seen = new Uint8Array(total);
  const stack: number[] = [];
  let marks = 0;
  for (let start = 0; start < total; start++) {
    if (seen[start] === 1 || lum[start] > threshold) continue;
    let area = 0;
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop()!;
      area++;
      const px = p % w;
      const py = Math.floor(p / w);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = px + dx;
          const ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = ny * w + nx;
          if (seen[q] === 0 && lum[q] <= threshold) {
            seen[q] = 1;
            stack.push(q);
          }
        }
      }
    }
    if (area >= total * 0.015 && area <= total * 0.5) marks++;
  }
  return marks === 0 ? null : marks;
}

// ---------------------------------------------------------------- OCR crops and strips

/** Plain and enhanced crop of each box for OCR (tall crops turned upright). */
export function ocrCrops(img: RgbaImage, boxes: Box[]): Array<{ plain: RgbaImage; enhanced: RgbaImage }> {
  return boxes.map((b) => {
    const bw = b.right - b.left;
    const bh = b.bottom - b.top;
    const mx = bw * 0.15;
    const my = bh * 0.3;
    const x = Math.trunc(Math.max(0, Math.min(img.width - 1, b.left - mx)));
    const y = Math.trunc(Math.max(0, Math.min(img.height - 1, b.top - my)));
    const r = Math.trunc(Math.max(x + 1, Math.min(img.width, b.right + mx)));
    const btm = Math.trunc(Math.max(y + 1, Math.min(img.height, b.bottom + my)));
    let c = crop(img, x, y, r - x, btm - y);
    if (c.height > c.width * 1.3) c = rotate90(c, false);
    if (c.height < 64) c = resize(c, Math.max(1, Math.round((c.width * 64) / c.height)), 64);
    let e = grayNormalized(c);
    if (e.height < 128) e = resize(e, Math.max(1, Math.round((e.width * 128) / e.height)), 128);
    return { plain: c, enhanced: e };
  });
}

const EDGE_BAND = 0.1;
const MIN_STRIP_HEIGHT = 180;

/** Four border strips of the note (side strips turned so text runs horizontally). */
export function edgeStrips(img: RgbaImage): RgbaImage[] {
  const band = Math.round(Math.min(img.width, img.height) * EDGE_BAND);
  if (band < 8) return [];
  const w = img.width;
  const h = img.height;
  const strips = [
    crop(img, 0, 0, w, band),
    crop(img, 0, h - band, w, band),
    rotate90(crop(img, 0, 0, band, h), true),
    rotate90(crop(img, w - band, 0, band, h), false),
  ];
  return strips.map((s) =>
    s.height < MIN_STRIP_HEIGHT
      ? resize(s, Math.max(1, Math.round((s.width * MIN_STRIP_HEIGHT) / s.height)), MIN_STRIP_HEIGHT)
      : s,
  );
}

/** Rs 5,000-only inputs from the full-resolution photo. */
export async function prepareRs5000(blob: Blob): Promise<{ pkrInput: Float32Array; strips: RgbaImage[] }> {
  const full = await decodeBlob(blob);
  // Very large photos make the exact Pillow resize slow; 4000 px long side keeps detail.
  const src = Math.max(full.width, full.height) > 4000 ? await decodeBlob(blob, 4000) : full;
  return { pkrInput: pilBilinearRgba(src, CNN_SIZE, CNN_SIZE), strips: edgeStrips(full) };
}

/** Close-up of the microprint: sharpness inside the guide band and the band itself. */
export async function analyzeCloseUp(blob: Blob): Promise<{ sharpness: number; band: RgbaImage }> {
  const px = await decodeBlob(blob, 2400);
  const band = crop(px, px.width * 0.08, px.height * 0.33, px.width * 0.84, px.height * 0.34);
  const forScore = resize(band, 1000, Math.max(1, Math.round((band.height * 1000) / band.width)));
  return { sharpness: laplacianVariance(forScore), band };
}
