/**
 * Text reading (OCR) in the browser with Tesseract.js.
 *
 * Replaces Google ML Kit text recognition, which has no web version. Returns the same
 * shape the Flutter app used: text lines with a 0-1 confidence.
 *
 * Tesseract is tuned per job (ML Kit needed no tuning):
 *  - serial: one text line, capital letters and digits only
 *  - year:   one text line, digits only
 *  - digits: a block of text, digits only (Rs 5,000 microprint)
 * Small crops are enlarged first, because Tesseract reads best with ~40 px tall characters.
 */
import type { Worker } from 'tesseract.js';
import { RgbaImage, resize, toCanvas } from './image';

export interface OcrTextLine {
  text: string;
  confidence: number; // 0..1
}

export type OcrMode = 'serial' | 'year' | 'digits';

let workerPromise: Promise<Worker> | null = null;
let queue: Promise<unknown> = Promise.resolve();

async function getWorker(): Promise<Worker> {
  workerPromise ??= (async () => {
    const { createWorker } = await import('tesseract.js');
    return createWorker('eng');
  })();
  workerPromise.catch(() => (workerPromise = null));
  return workerPromise;
}

const PARAMS: Record<OcrMode, Record<string, string>> = {
  serial: {
    tessedit_pageseg_mode: '7', // single text line
    tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
  },
  year: { tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789' },
  digits: { tessedit_pageseg_mode: '6', tessedit_char_whitelist: '0123456789' },
};

const MIN_HEIGHT: Record<OcrMode, number> = { serial: 96, year: 96, digits: 0 };

async function toBlob(img: RgbaImage): Promise<Blob> {
  const canvas = toCanvas(img);
  return 'convertToBlob' in canvas
    ? (canvas as OffscreenCanvas).convertToBlob({ type: 'image/png' })
    : new Promise<Blob>((res) => (canvas as HTMLCanvasElement).toBlob((b) => res(b!), 'image/png'));
}

/** Reads every text line in [img]. Never throws: an unreadable image gives []. */
export function readLines(img: RgbaImage, mode: OcrMode): Promise<OcrTextLine[]> {
  // One recognition at a time: the parameters are per worker.
  const job = queue.then(async () => {
    try {
      const worker = await getWorker();
      await worker.setParameters(PARAMS[mode]);
      const minH = MIN_HEIGHT[mode];
      const src = img.height < minH ? resize(img, Math.round((img.width * minH) / img.height), minH) : img;
      const { data } = await worker.recognize(await toBlob(src), {}, { blocks: true, text: true });
      const lines: OcrTextLine[] = [];
      for (const block of data.blocks ?? []) {
        for (const para of block.paragraphs) {
          for (const line of para.lines) {
            const text = line.text.trim();
            if (text) lines.push({ text, confidence: Math.max(0, Math.min(1, line.confidence / 100)) });
          }
        }
      }
      if (lines.length === 0 && data.text?.trim()) {
        lines.push({ text: data.text.trim(), confidence: Math.max(0, Math.min(1, (data.confidence ?? 0) / 100)) });
      }
      return lines;
    } catch (e) {
      console.warn('OCR failed', e);
      return [] as OcrTextLine[];
    }
  });
  queue = job.catch(() => undefined);
  return job;
}

/** Whole text of [img], digits only (used for the Rs 5,000 microprint). */
export async function readText(img: RgbaImage): Promise<string> {
  return (await readLines(img, 'digits')).map((l) => l.text).join('\n');
}
