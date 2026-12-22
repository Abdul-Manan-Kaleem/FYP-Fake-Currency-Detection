/**
 * Runs the app's models in the browser.
 *
 * Six models are the same .tflite files as the Flutter app, run with the TensorFlow Lite
 * web runtime (WASM). The Rs 5,000 alteration model does not load in that runtime, so it
 * runs as an ONNX conversion of the same file (max output difference 0.0005) with ONNX
 * Runtime Web. Models are loaded once and kept.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    tf: any;
    tflite: any;
    ort: any;
  }
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[data-src="${src}"]`)) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.dataset.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.appendChild(s);
  });
}

let tfliteReady: Promise<void> | null = null;
function ensureTflite(): Promise<void> {
  tfliteReady ??= (async () => {
    await loadScript('/tflite-rt/tf.min.js');
    await loadScript('/tflite-rt/tf-tflite.min.js');
    window.tflite.setWasmPath('/tflite-rt/');
  })();
  return tfliteReady;
}

let ortReady: Promise<void> | null = null;
function ensureOrt(): Promise<void> {
  ortReady ??= (async () => {
    await loadScript('/ort/ort.min.js');
    window.ort.env.wasm.wasmPaths = '/ort/';
    window.ort.env.wasm.numThreads = 1;
  })();
  return ortReady;
}

/** One loaded model: run a flat Float32 input, get the flat Float32 output. */
export interface ModelRunner {
  inputShape: number[];
  run(input: Float32Array): Promise<Float32Array>;
}

const cache = new Map<string, Promise<ModelRunner>>();

function tfliteRunner(file: string): Promise<ModelRunner> {
  return (async () => {
    await ensureTflite();
    const model = await window.tflite.loadTFLiteModel(`/models/${file}`, { numThreads: 4 });
    const shape: number[] = model.inputs[0].shape.map((d: number) => (d < 0 ? 1 : d));
    return {
      inputShape: shape,
      async run(input: Float32Array) {
        const tf = window.tf;
        const x = tf.tensor(input, shape, 'float32');
        const y = model.predict(x);
        const t = y instanceof tf.Tensor ? y : (Object.values(y)[0] as any);
        const data = (await t.data()) as Float32Array;
        x.dispose();
        t.dispose();
        return Float32Array.from(data);
      },
    };
  })();
}

function onnxRunner(file: string, shape: number[]): Promise<ModelRunner> {
  return (async () => {
    await ensureOrt();
    const session = await window.ort.InferenceSession.create(`/models/${file}`, {
      executionProviders: ['wasm'],
    });
    const name = session.inputNames[0];
    return {
      inputShape: shape,
      async run(input: Float32Array) {
        const out = await session.run({ [name]: new window.ort.Tensor('float32', input, shape) });
        return Float32Array.from(out[session.outputNames[0]].data as Float32Array);
      },
    };
  })();
}

function cached(key: string, make: () => Promise<ModelRunner>): Promise<ModelRunner> {
  let p = cache.get(key);
  if (!p) {
    p = make();
    p.catch(() => cache.delete(key)); // a failed load can be retried
    cache.set(key, p);
  }
  return p;
}

export const Models = {
  yolo: () => cached('yolo', () => tfliteRunner('yolo11s_currency.tflite')),
  monument: () => cached('monument', () => tfliteRunner('monument_classifier.tflite')),
  portrait: () => cached('portrait', () => tfliteRunner('portrait_classifier.tflite')),
  portraitFace: () => cached('portraitFace', () => tfliteRunner('portrait_face_classifier.tflite')),
  rs5000Anomaly: () =>
    cached('rs5000Anomaly', () => onnxRunner('rs5000_mobilenetv3large.onnx', [1, 224, 224, 3])),
  pkr5000Counterfeit: () =>
    cached('pkr5000', () => tfliteRunner('mobilenetv3_pkr5000_counterfeit.tflite')),
  small: () => cached('small', () => tfliteRunner('mobilenetv3small_final.tflite')),
};

/** Labels file ("0 monument_10" per line) and optional info JSON of a classifier. */
export interface ClassifierMeta {
  labels: string[];
  verified: boolean;
  letterbox: boolean;
  tamperedThreshold?: number;
}

const metaCache = new Map<string, Promise<ClassifierMeta | null>>();

/** Reads `<prefix>_labels.txt` and `<prefix>_model_info.json`; null when missing. */
export function classifierMeta(prefix: string): Promise<ClassifierMeta | null> {
  let p = metaCache.get(prefix);
  if (!p) {
    p = (async () => {
      const res = await fetch(`/models/${prefix}_labels.txt`);
      if (!res.ok) return null;
      const labels = (await res.text())
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => l.replace(/^\d+\s+/, ''));
      let verified = false;
      let letterbox = false;
      let tamperedThreshold: number | undefined;
      try {
        const info = await (await fetch(`/models/${prefix}_model_info.json`)).json();
        verified = info?.verified === true;
        letterbox = info?.preprocess === 'letterbox';
        if (typeof info?.tampered_threshold === 'number') tamperedThreshold = info.tampered_threshold;
      } catch {
        // no info file: unverified
      }
      return { labels, verified, letterbox, tamperedThreshold };
    })();
    metaCache.set(prefix, p);
  }
  return p;
}

/** Starts downloading every model in the background (first visit is ~95 MB). */
export function warmUpModels(): void {
  void Models.yolo().catch(() => {});
  void Models.monument().catch(() => {});
  void Models.portrait().catch(() => {});
  void Models.portraitFace().catch(() => {});
}
