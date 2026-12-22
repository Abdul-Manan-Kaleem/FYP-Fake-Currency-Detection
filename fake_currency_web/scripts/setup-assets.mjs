// Copies the files the browser needs into public/ (they are not stored in git):
//  - public/tflite, public/ort: TFLite and ONNX web runtimes, from node_modules
//  - public/models: the trained models, from the Flutter app's assets/models
// Runs automatically after `npm install`; safe to run again (`npm run setup-assets`).
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const nm = 'node_modules';
const copy = (from, to) => {
  if (!existsSync(from)) return console.warn(`setup-assets: missing ${from}`);
  cpSync(from, to);
};

mkdirSync('public/tflite', { recursive: true });
const tfl = join(nm, '@tensorflow/tfjs-tflite/dist');
for (const f of readdirSync(tfl)) {
  if (/^tflite_web_api_.*\.(js|wasm)$/.test(f) || f === 'tf-tflite.min.js') copy(join(tfl, f), join('public/tflite', f));
}
copy(join(nm, '@tensorflow/tfjs/dist/tf.min.js'), 'public/tflite/tf.min.js');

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
if (!existsSync('public/models/rs5000_mobilenetv3large.onnx')) {
  console.warn('setup-assets: public/models/rs5000_mobilenetv3large.onnx missing - run scripts/convert_rs5000_onnx.py');
}
console.log('setup-assets: done');
