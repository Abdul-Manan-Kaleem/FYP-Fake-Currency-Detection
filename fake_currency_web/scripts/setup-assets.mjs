// Copies the files the browser needs into public/ (they are not stored in git):
//  - public/tflite-rt, public/ort: TFLite and ONNX web runtimes, from node_modules
//  - public/models: the trained models, from the Flutter app's assets/models
// Runs automatically after `npm install`; safe to run again (`npm run setup-assets`).
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const nm = 'node_modules';
const copy = (from, to) => {
  if (!existsSync(from)) return console.warn(`setup-assets: missing ${from}`);
  cpSync(from, to);
};

mkdirSync('public/tflite-rt', { recursive: true });
// The TFLite web runtime: its WebAssembly files are in the package's wasm/ folder.
const tflWasm = join(nm, '@tensorflow/tfjs-tflite/wasm');
for (const f of readdirSync(tflWasm)) {
  if (/^tflite_web_api_.*\.(js|wasm)$/.test(f)) copy(join(tflWasm, f), join('public/tflite-rt', f));
}
copy(join(nm, '@tensorflow/tfjs-tflite/dist/tf-tflite.min.js'), 'public/tflite-rt/tf-tflite.min.js');
copy(join(nm, '@tensorflow/tfjs/dist/tf.min.js'), 'public/tflite-rt/tf.min.js');

mkdirSync('public/ort', { recursive: true });
for (const f of ['ort.min.js', 'ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs']) {
  copy(join(nm, 'onnxruntime-web/dist', f), join('public/ort', f));
}

mkdirSync('public/models', { recursive: true });
const assets = '../fake_currency_detector/assets/models';
if (existsSync(assets)) {
  for (const f of readdirSync(assets)) {
    if (f === 'rs5000_mobilenetv3large.tflite') continue; // the web app runs the ONNX copy
    if (/\.(tflite|txt|json)$/.test(f)) copy(join(assets, f), join('public/models', f));
  }
} else {
  console.warn(`setup-assets: ${assets} not found - copy the models into public/models by hand`);
}
// The ONNX copy of the Rs 5,000 model is kept in this folder's models/ (made by scripts/convert_rs5000_onnx.py).
if (existsSync('models')) {
  for (const f of readdirSync('models')) if (f.endsWith('.onnx')) copy(join('models', f), join('public/models', f));
}

// `--strict` (used by `npm run build`, e.g. on Vercel): stop if anything the browser needs is missing.
const required = [
  'public/tflite-rt/tf.min.js',
  'public/tflite-rt/tf-tflite.min.js',
  'public/tflite-rt/tflite_web_api_client.js',
  'public/tflite-rt/tflite_web_api_cc.js',
  'public/tflite-rt/tflite_web_api_cc.wasm',
  'public/tflite-rt/tflite_web_api_cc_simd.js',
  'public/tflite-rt/tflite_web_api_cc_simd.wasm',
  'public/ort/ort-wasm-simd-threaded.wasm',
  'public/ort/ort-wasm-simd-threaded.mjs',
  'public/ort/ort.min.js',
  'public/models/yolo11s_currency.tflite',
  'public/models/monument_classifier.tflite',
  'public/models/portrait_classifier.tflite',
  'public/models/portrait_face_classifier.tflite',
  'public/models/mobilenetv3_pkr5000_counterfeit.tflite',
  'public/models/rs5000_mobilenetv3large.onnx',
];
const missing = required.filter((f) => !existsSync(f));
if (missing.length) {
  console.warn(`setup-assets: missing ${missing.join(', ')}`);
  if (process.argv.includes('--strict')) process.exit(1);
}
console.log('setup-assets: done');
