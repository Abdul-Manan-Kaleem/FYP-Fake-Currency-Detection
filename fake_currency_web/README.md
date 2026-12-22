# Fake Currency Detector – Web

Responsive Next.js (App Router + Tailwind) version of the Flutter app in
`../fake_currency_detector`, plus a **Daily Currency Rates (PKR)** module.

Everything the phone app does runs **in the browser**: the same trained models, the same
rule engine (ported line by line from Dart), and the scan history on the device.

## Run it

```powershell
npm install          # also copies models + web runtimes into public/ (scripts/setup-assets.mjs)
npm run dev          # http://localhost:3000
```

The Rs 5,000 alteration model runs as ONNX in the browser. Its ONNX copy is kept in `models/`
(made with `python scripts/convert_rs5000_onnx.py`).

## Deploy on Vercel

1. On vercel.com: **Add New → Project**, import the GitHub repository.
2. Set **Root Directory** to `fake_currency_web` (framework: Next.js; other settings default).
3. Deploy. `npm run build` copies the models from `../fake_currency_detector/assets/models` and the
   web runtimes from `node_modules`, and stops if any of them is missing.

Every push to the production branch redeploys. No environment variables or API keys are needed.

Other commands: `npm run build`, `npm test` (vitest), `npm run lint`.

## Screens

| Route | What it is | File |
|---|---|---|
| `/` | Capture: front → flip → back → review (Enhance switch, retake, ANALYZE BANKNOTE) | `src/app/page.tsx` |
| `/analyze` | Analysing animation, not-a-note / half-note dialogs, retry | `src/app/analyze/page.tsx` |
| `/result` | Diagnostic report: score gauge, REAL/FAKE badge, security features, checklist, detections | `src/app/result/page.tsx` |
| `/history` | Saved scans, details, delete, CSV export | `src/app/history/page.tsx` |
| `/rates` | PKR rates, 24h change, converter, 7/30-day chart | `src/app/rates/page.tsx` |

## How it maps to the Flutter app

| Flutter | Web |
|---|---|
| `verification_engine.dart`, `currency_rules.dart`, models, parsers | `src/lib/core/` (pure TypeScript, same names) |
| `on_device_currency_verification_repository.dart` | `src/lib/pipeline/pipeline.ts` |
| `tflite_flutter` | TFLite web runtime (`src/lib/pipeline/runtime.ts`), ONNX Runtime Web for the Rs 5,000 model |
| `image_preprocessor.dart` | `src/lib/pipeline/image.ts` |
| Google ML Kit text recognition | Tesseract.js (`src/lib/pipeline/ocr.ts`) |
| ML Kit document scanner | Camera / file upload + manual crop (`src/components/CropModal.tsx`) |
| SQLite (`sqflite`) history | IndexedDB (`src/lib/history/historyDb.ts`) |
| `csv_export.dart` | `src/lib/history/csvExport.ts` |
| Riverpod controllers | `src/lib/store.ts` |

## Differences from the phone app

- **OCR:** Tesseract.js is weaker than ML Kit on serial numbers. It often reads the serial's first
  letter "Z" as "7". `src/lib/pipeline/lookalikes.ts` corrects only that kind of look-alike
  letter when the 7 digits of both serials match; any other difference is still a mismatch.
- **No automatic edge detection:** the user drags the crop box instead.
- **First visit** downloads about 90 MB of models; the browser caches them after that.

## Daily Currency Rates (PKR)

- Source: free [fawazahmed0 currency-api](https://github.com/fawazahmed0/exchange-api) (jsDelivr, then its
  Cloudflare mirror), falling back to [open.er-api.com](https://www.exchangerate-api.com/docs/free).
  No API key.
- Server routes `/api/rates` and `/api/rates/history?days=7|30` cache results (1 hour for the
  latest rates) and serve the last good copy, marked stale, if every source fails.
- Rates are daily reference rates, not live market ticks.
- Code: `src/lib/rates/rates.ts`, `src/app/api/rates/`.
