# Code Guide: Pakistani Currency Note Screening System

A complete map of the Flutter app and its training tools: what every file does, where each button lives,
where every model is trained, loaded and used, how the result is calculated, and how scans are saved.

> **How to use this guide in Android Studio**
> Open the folder `fake_currency_detector/`. Press **Ctrl+Shift+N** to open a file by name, **Ctrl+G** to jump
> to a line, and **Ctrl+Shift+F** to search any text you see on the phone (for example `ANALYZE BANKNOTE`).
> All paths below are relative to `fake_currency_detector/`. References look like `file.dart:120` (line 120).

---

## Contents

1. [The app in one picture](#1-the-app-in-one-picture)
2. [Folder structure](#2-folder-structure)
3. [One scan, step by step](#3-one-scan-step-by-step)
4. [Every button and where it is in the code](#4-every-button-and-where-it-is-in-the-code)
5. [Screens](#5-screens)
6. [The models: trained where, loaded where, used where](#6-the-models-trained-where-loaded-where-used-where)
7. [Training: where it happens](#7-training-where-it-happens)
8. [The rule engine and the percentage score](#8-the-rule-engine-and-the-percentage-score)
9. [Database (SQLite) and CSV export](#9-database-sqlite-and-csv-export)
10. [Every file, one line each](#10-every-file-one-line-each)
11. [Tests](#11-tests)
12. [Build, run and packages](#12-build-run-and-packages)
13. [Quick answers for the viva](#13-quick-answers-for-the-viva)

---

## 1. The app in one picture

```mermaid
flowchart TD
    A[CaptureScreen<br/>take FRONT and BACK] -->|after each photo| B[checkSide<br/>right side? a note?]
    A -->|ANALYZE BANKNOTE| C[AnalyzingScreen]
    C --> D[VerificationController.verify]
    D --> E[VerifyBanknoteUseCase]
    E --> F[OnDeviceCurrencyVerificationRepository<br/>THE INTEGRATION FILE]
    F --> G1[YOLO11s<br/>note + 6 features]
    F --> G2[ML Kit OCR<br/>serials + year]
    F --> G3[Monument model<br/>back]
    F --> G4[Portrait design + face models<br/>front]
    F --> G5[Rs 5,000 CNNs<br/>alteration + counterfeit]
    G1 & G2 & G3 & G4 & G5 --> H[NoteAnalysisModel<br/>the evidence]
    H --> I[VerificationEngine.evaluate<br/>rules + score + REAL/FAKE]
    I --> J[ResultsScreen]
    I --> K[ScanHistoryDatabase<br/>SQLite, auto-saved]
    K --> L[HistoryScreen<br/>CSV export]
```

**Design rule:** the models only collect *evidence*. Only `verification_engine.dart` decides REAL or FAKE.
Everything runs on the phone (TensorFlow Lite + Google ML Kit); nothing is sent to a server.

---

## 2. Folder structure

```
fake_currency_detector/
├── lib/
│   ├── main.dart                          App start, first screen
│   ├── core/                              Shared look and helpers
│   │   ├── theme/                         Colours and theme
│   │   ├── widgets/                       Buttons, glass cards, backgrounds, animations
│   │   ├── utils/                         Vibration, page transitions
│   │   └── network/                       HTTP client (only for the unused server option)
│   └── features/
│       ├── scanner/                       TAKING THE PHOTOS
│       │   ├── data/                      Camera / scanner / gallery, manual Enhance
│       │   ├── domain/                    Capture state (front, back, step, enhance)
│       │   └── presentation/              Capture screen, its controller, widgets
│       ├── verification/                  CHECKING THE NOTE
│       │   ├── data/on_device/            One file per model + image preparation
│       │   ├── data/repositories/         The integration file (runs every model)
│       │   ├── data/models/               Data classes (evidence, checks, result, score)
│       │   ├── domain/                    Rule engine, note rules, weights
│       │   └── presentation/              Analysing + results screens, result widgets
│       └── history/                       SAVING SCANS
│           ├── data/                      SQLite database, saved-scan record
│           ├── domain/                    CSV text builder
│           └── presentation/              History screen with CSV export
├── assets/models/                         The trained .tflite models bundled in the APK
├── test/                                  Automated tests
├── tools/                                 Training and evaluation scripts (Python)
├── docs/                                  This guide and other notes
└── pubspec.yaml                           Packages and the assets list
```

---

## 3. One scan, step by step

| # | What happens | File : line |
|---|---|---|
| 1 | App starts and opens the capture screen | `lib/main.dart:16` (`main`), `lib/main.dart:48` (`home: CaptureScreen`) |
| 2 | User taps **SCAN FRONT**; the controller asks for a photo | `capture_screen.dart:291` → `capture_controller.dart:33` (`capture`) |
| 3 | Photo taken with the ML Kit document scanner (base mode, no filters), the basic camera or the gallery | `note_capture_service.dart:64` (`scan`), `:122` (`basicCamera`), `:111` (`pickFromGallery`), `:143` (`_crop`) |
| 4 | Right after the photo: is it a banknote, the right side, the same note? | `capture_controller.dart:59` (`_checkSide`) → repository `checkSide` `:222`; rules `capture_controller.dart:122` (`_sideProblem`) |
| 5 | Photo accepted and stored; flip prompt; same for the BACK | `capture_controller.dart:152` (`_store`), `:229` (`confirmFlip`) |
| 6 | Review screen; optional **Enhance photos** switch | `capture_screen.dart:528`, `capture_controller.dart:194` (`setEnhance`), `photo_enhancer.dart:20` |
| 7 | **ANALYZE BANKNOTE** opens the analysing screen | `capture_screen.dart:586` → `capture_screen.dart:30` (`_analyze`) |
| 8 | The analysing screen starts the check | `analyzing_screen.dart:91` → `verification_controller.dart:93` (`verify`) → `verify_banknote_use_case.dart:24` |
| 9 | **Integration file** runs every model on both photos | `on_device_currency_verification_repository.dart:271` (`analyzeBanknote`) |
| 10 | Rule engine turns the evidence into checks, a score and REAL / FAKE | `verification_engine.dart:142` (`evaluate`) |
| 11 | Result saved to the database automatically | `verification_controller.dart:125` (`saveScanQuietly`) |
| 12 | Results screen shown | `analyzing_screen.dart:140` → `results_screen.dart:48` |

### Inside the integration file (`lib/features/verification/data/repositories/on_device_currency_verification_repository.dart`)

| Step | Line | What it does |
|---|---|---|
| `_scan` (per photo, cached) | 176 | Prepares the photo, runs YOLO11s (`:182`) and the monument model (`:188`) |
| `checkSide` | 222 | Front or back? Which note? Used right after capture |
| `analyzeBanknote` | 271 | The full analysis |
| Step 0 | 282 | Gets both side scans (from the cache) |
| Step 2 | 369 | Reads serial numbers and printed year with ML Kit OCR (`TextRecognizer` `:375`) |
| Step 2a | 473 | Counts security dots / lines inside their boxes (`countMarks` `:481`) |
| Step 2b | 516 | Rs 5,000 microprint (`MicroprintReader` `:532`) |
| Step 3 | 540 | Rs 5,000 CNNs: alteration `:551`, genuine/counterfeit `:566`; MobileNetV3-Small `:593` (switched off) |
| Step 3b | 612 | Quaid-e-Azam portrait: design model `:617`, face model `:642` |
| Step 4 | 674 | Packs everything into `NoteAnalysisModel` (`:679`) |

---

## 4. Every button and where it is in the code

### Capture screen: `lib/features/scanner/presentation/screens/capture_screen.dart`

| Button / control (as seen in the app) | Defined at | What it calls |
|---|---|---|
| **History** (clock icon, top right) | `:124` | Opens `HistoryScreen` (`:127`) |
| **Start over** (top left, after the first step) | `:134` | `controller.reset` (`capture_controller.dart:238`) |
| **SCAN FRONT** / **SCAN BACK** | `:291` | `controller.capture(side)` (`:84`) |
| Tap on the scanner frame | `:278` (`ScannerHud`) | same as SCAN |
| **Upload from gallery** | `:297` | `controller.capture(side, fromGallery: true)` (`:85`) |
| **Analyze front only** | `:320` | `_analyze` with no back |
| **SCAN BACK** (flip step) | `:438` | `confirmFlip` + `capture(NoteSide.back)` (`:99-100`) |
| **Upload back from gallery** (flip step) | `:445` | `:103-104` |
| **Enhance photos** switch (review step) | `:528`, label `:530` | `controller.setEnhance` (`:112`, `:539`) |
| **Retake** (refresh icon on a photo card) | `widgets/holo_preview_card.dart:167` | `_showRetakeSheet` (`capture_screen.dart:177`) |
| **ANALYZE BANKNOTE** | `:586` | `_analyze` (`:30`) → `AnalyzingScreen` |
| **USE BASIC CAMERA** (in an error message) | `:66` | `capture(side, basicCamera: true)` (`:67`) |
| **OK** in the wrong-side / not-a-note pop-up | `:645` | closes `_SideErrorDialog` (`:599`) |
| **SCAN WITH CAMERA** / **Upload from gallery** in the retake sheet (opens from the Retake button) | `:203`, `:210` | `capture(...)` (`:221`) |

### Analysing screen: `lib/features/verification/presentation/screens/analyzing_screen.dart`

| Button | Line | What it does |
|---|---|---|
| **RETRY** (after an error) | `:363` | `_start` again (`:89-91`) |
| **Back to capture** | `:371` | returns to the capture screen |
| **RETAKE SCAN** in the "not a note" dialog | `widgets/not_a_note_dialog.dart:218` | closes the dialog (`showNotANoteDialog` `:23`) |

### Results screen: `lib/features/verification/presentation/screens/results_screen.dart`

| Button / element | Line | What it does |
|---|---|---|
| **SCAN ANOTHER NOTE** / **RETAKE PHOTOS** (bottom bar) | `:322-329` | `_scanAnother` (`:66`): back to the first screen |
| **Check microprint close-up** (Rs 5,000) | `:999` | opens `MicroprintCameraScreen` (`:918-920`) |
| **RETAKE** / **Use anyway** (blurry close-up dialog) | `_BlurryCloseUpDialog` `:1012` | retake or keep the close-up |
| Tap a checklist row | `widgets/inspection_tile.dart` | expands its details |
| **TECHNICAL DETAILS** (collapsed section) | `:298` | shows timings and raw score |

### Microprint camera: `lib/features/scanner/presentation/screens/microprint_camera_screen.dart`

| Button | Line |
|---|---|
| **Torch** (top right) | `:218` (manual toggle `:224-225`; automatic in low light `:135`) |
| **Capture** | `:376` (`takePicture` `:176`) |

### History screen: `lib/features/history/presentation/history_screen.dart`

| Button | Line | What it does |
|---|---|---|
| **Share / export CSV** (top right) | `:108-110` | `_exportCsv` (`:61`) |
| **Delete all** (top right) | `:113-115` | `_clearAll` (`:79`), asks first (`:83-91`) |
| Tap a scan | `_ScanTile` `:220` | `_showDetails` (`:165`) |
| **DELETE THIS SCAN** | `:210` | deletes one row |

**Shared button styles:** `lib/core/widgets/neon_button.dart` (`NeonButton` = filled glowing button, `GhostButton` =
outlined button).

---

## 5. Screens

| Screen | File | What it shows |
|---|---|---|
| Capture | `features/scanner/presentation/screens/capture_screen.dart` | Steps FRONT → flip → BACK → review (`_CaptureStepView`, `_FlipStepView`, `_ReviewStepView`) |
| Microprint close-up | `features/scanner/presentation/screens/microprint_camera_screen.dart` | Close-up camera with zoom and torch for Rs 5,000 microprint |
| Analysing | `features/verification/presentation/screens/analyzing_screen.dart` | Radar animation while the models run; errors with RETRY |
| Results ("DIAGNOSTIC REPORT") | `features/verification/presentation/screens/results_screen.dart` | See the order below |
| History | `features/history/presentation/history_screen.dart` | Saved scans, details, CSV export |

**Results screen order** (`results_screen.dart`):

| Part | Line | Widget file |
|---|---|---|
| Percentage gauge | `:120` | `widgets/confidence_gauge.dart` (number drawn at `:71`) |
| REAL / FAKE badge | `:129` | `widgets/verdict_badge.dart` (label `:93`); colours in `widgets/verdict_style.dart` |
| Red fake banner (photocopy / monument / portrait) | `:142-154` | `_FakeBanner` `:528` |
| Summary ("This note is FAKE. See the items marked FAIL below.") | `:162` | `_SummaryCard` `:371` |
| Note identity (Pakistani note, value) | `:165` | `widgets/note_identity_banner.dart` |
| **SECURITY FEATURES** list | `:173-175` | `widgets/security_features_card.dart` |
| INSPECTION CHECKLIST | `:217` | `widgets/inspection_tile.dart` |
| ANALYST NOTES | `:241` | messages from the engine |
| SCANNED NOTE (photos with boxes) | `:257`, `:278` | `widgets/detection_overlay.dart` |
| TECHNICAL DETAILS | `:298` | timings, raw score |

**Security features list rows** (`security_features_card.dart`): dots `:80`, lines `:81`, thread `:82`,
SBP seals `:83`, serial numbers `:84`, printed year `:85`, **Quaid-e-Azam portrait (front)** `:87`,
**Monument (back)** `:88`.

---

## 6. The models: trained where, loaded where, used where

All model files are in `assets/models/` and are bundled into the APK by `pubspec.yaml:77` (`- assets/models/`).
Every model is loaded with `Interpreter.fromAsset(...)` from the `tflite_flutter` package.

| Model | App file (size) | Loader file : line | Used in the integration file | Trained in | Decision in the engine |
|---|---|---|---|---|---|
| **YOLO11s** (13 classes: 7 notes + year, seal, dots, lines, thread, serial) | `yolo11s_currency.tflite` (36.2 MB) | `yolo_detector.dart:25` (asset), `:40` (load), `:78` (detect); output decoding + NMS `yolo_decoder.dart:139`, class IDs `:14` | `:182` | Colab notebook `New_Trained_Yolo-v11small.ipynb` (Roboflow *currency-security-features* v8) | denomination, seals, dots/lines, thread, serials, year |
| **Monument classifier** (MobileNetV2, 8 classes) | `monument_classifier.tflite` (8.5 MB) + `monument_labels.txt` + `monument_model_info.json` | `monument_classifier.dart:94`, `:129` (`tryLoad`), `:172` (`classify`) | `:188` | `tools/train_monument.py` | `_monument` (`verification_engine.dart:1377`) |
| **Portrait design classifier** (MobileNetV2, 8 classes) | `portrait_classifier.tflite` (8.5 MB) + labels + info | `portrait_classifier.dart:81`, `:124` (`tryLoad`), `:178` (`classify`) | `:617` | `tools/train_monument.py --kind portrait` | `_portraitDesign` (`:1475`) |
| **Portrait face classifier** (MobileNetV2, genuine / tampered) | `portrait_face_classifier.tflite` (8.5 MB) + labels + info (with `tampered_threshold`) | `portrait_classifier.dart:88`, `:127` (`tryLoadFace`), threshold `:208` | `:642` | `tools/portrait_face/gen_dataset.py` + `train_face.py` | `_portrait` (`:1568`) |
| **Rs 5,000 alteration CNN** (MobileNetV3-Large) | `rs5000_mobilenetv3large.tflite` (3.3 MB) | `rs5000_anomaly_classifier.dart:21`, `:35` | `:551` | Rs 5,000 Colab work (`CNN_Model_5000pkr.ipynb` made the altered data) | `_surface` (`:1061`) |
| **Rs 5,000 genuine/counterfeit CNN** (MobileNetV3-Large, PyTorch → TFLite) | `mobilenetv3_pkr5000_counterfeit.tflite` (16 MB) | `pkr5000_counterfeit_classifier.dart:27`, `:43` | `:566` | PyTorch checkpoint `mobilenetv3_pkr5000.pth` | `_counterfeitCnn` (`:1139`) |
| **MobileNetV3-Small** (genuine/fake, Rs 10-1,000) | `mobilenetv3small_final.tflite` (3.6 MB) | `mobilenetv3_small_classifier.dart:27`, `:45` | `:593` | Colab `MNV3small_model_on_6currency_pkr...ipynb` | `_smallCnn` (`:1207`), **switched off** by `kSmallCnnEnabled = false` (`currency_rules.dart:13`) |
| **ML Kit text recognition** (Google, not trained by us) | inside the package | `TextRecognizer` | `:375` | - | serials `_serialNumbers` (`:541`), year `_printedYear` (`:1002`) |
| **ML Kit document scanner** (Google) | inside the package | `note_capture_service.dart:64` | - | - | capture only |

**Image preparation** (`lib/features/verification/data/on_device/image_preprocessor.dart`): `prepare` `:128` (resize,
quality, YOLO input), `_letterbox` `:171` (640 × 640 for YOLO), `prepareRs5000` `:203`, `pilBilinearRgb` `:338`
(matches PyTorch resizing), `countMarksIn` `:517` (dots/lines count on the original pixels), `crops` `:598` (OCR crops).
Monument and portrait inputs: `monument_classifier.dart:215` (`teachableMachineInput`, letterbox on grey 114, x/127.5 - 1).

---

## 7. Training: where it happens

Training is **not** done inside the app. The app only *uses* finished `.tflite` files.

| Model | Where it was trained | How to run it | Output |
|---|---|---|---|
| YOLO11s | Google Colab (Tesla T4 GPU): `Models Colab Code/New_Trained_Yolo-v11small.ipynb` | Run the notebook; data from Roboflow | `best.pt` → exported to `yolo11s_currency.tflite` |
| MobileNetV3-Small | Google Colab: `Models Colab Code/MNV3small_model_on_6currency_pkr_with_extended_evaluation_v2.ipynb` | Run the notebook | `mobilenetv3small_final.tflite` |
| Rs 5,000 data and patch experiments | Google Colab: `Models Colab Code/CNN_Model_5000pkr.ipynb` | Run the notebook | 1,400 altered images, patch analysis |
| Monument classifier | This PC: `tools/train_monument.py` | `python tools/train_monument.py --labelled DataSet` (sorts with YOLO, trains, installs) | `assets/models/monument_*` |
| Portrait design classifier | This PC: `tools/train_monument.py` | `python tools/train_monument.py --kind portrait --sorted DataSet_portrait --out <dir>` | `portrait_*` |
| Portrait face classifier | This PC: `tools/portrait_face/` | `python gen_dataset.py --photos DataSet_portrait --refs face_work --lfw lfw.npz --out data` then `python train_face.py --data data --out model_out` | `portrait_face_*` |
| 10-fold cross-validation | This PC: `tools/train_monument.py --folds 10`, `tools/cv/` | see `tools/cv/README.md` | JSON results and PDF reports |

Inside the training scripts:

- `tools/train_monument.py`: `sort_labelled` (YOLO decides front/back) → `build_dataset` (80/20 split, photos of the
  same minute kept together) → `train` (MobileNetV2, 12 epochs head + 6 epochs fine-tune) → TFLite export + parity
  check → writes the model, labels and info files. `--folds 10` runs `cross_validate` instead.
- `tools/portrait_face/gen_dataset.py`: finds the portrait in every photo with SIFT matching to a reference
  (`Registrar`), then makes tampered copies: another person's face (LFW data set), accessories (sunglasses, glasses,
  earrings, nose pin), a smile / sad mouth, blurred or covered face.
- `tools/portrait_face/train_face.py`: MobileNetV2 at 320 × 320, picks the `tampered_threshold`, exports TFLite.

**GPU:** the PC's AMD Radeon RX 560 works with TensorFlow through Microsoft DirectML in the separate environment
`gpu_env` (Python 3.10, TensorFlow 2.10 + `tensorflow-directml-plugin`). Run a script on the GPU with
`..\gpu_env\Scripts\python.exe <script>.py`.

---

## 8. The rule engine and the percentage score

File: `lib/features/verification/domain/verification_engine.dart`

| Part | Line |
|---|---|
| `_passFactor`: confidence → share of the weight (0.85 + 0.15 × ...) | `:80` |
| `evaluate`: the main function | `:142` |
| Early exits: photocopy, not a banknote, missing side, poor photo | `:146-210` |
| Step 2: run every check | `:212` |
| Step 3: weighted score (earned ÷ total × 100) | `:252` |
| Step 4: unclear evidence → UNABLE TO VERIFY | `:271` |
| Step 5: penalties (critical × 0.45, cap 39; others × 0.7 each, cap 84) | `:287` |
| Step 6: verdict (any failure → FAKE) | `:321`, `:334` |
| Step 7: messages | `:342` |
| `_check`: how a check earns points | `:443` |

**The checks:**

| Check | Function : line | Rule |
|---|---|---|
| Denomination | `_denomination` `:479` | Same value on both sides |
| Serial numbers | `_serialNumbers` `:541`, `serialPatternName` `:647` | Two serials read, identical, random (no 000000000 / 1234567890) |
| SBP seals | `_sbpSeals` `:710` | 1 front, 3 back |
| Dots / lines | `_linesDots` `:786` | Exactly: Rs 10 none, Rs 20 1 line, Rs 50 2, Rs 100 3, Rs 500 1 dot, Rs 1,000 2, Rs 5,000 3 |
| Security thread | `_thread` `:920` | Exactly 1 on Rs 100-5,000; none on Rs 10-50 |
| Printed year | `_printedYear` `:1002` | A valid year |
| Surface (Rs 5,000) | `_surface` `:1061` | Alteration CNN |
| Genuine/counterfeit (Rs 5,000) | `_counterfeitCnn` `:1139` | Counterfeit CNN |
| MobileNetV3-Small | `_smallCnn` `:1207` | Switched off |
| Microprint (Rs 5,000) | `_microprint` `:1288` | Border text found |
| Monument | `_monument` `:1377` | Back picture matches the value (≥ 60%) |
| Quaid-e-Azam portrait | `_portraitDesign` `:1475`, `_portrait` `:1568` | Right front design **and** genuine face (no other face, accessory or changed expression) |

**Rules and weights:** `lib/features/verification/domain/currency_rules.dart`: what each note must show `:58`,
monuments `:102`, minimum confidences `:85`, `:113`, `:116`, `ScoreWeights` `:124`, penalties `:167`, `:174`.
REAL needs a score of 85 or more: `lib/features/verification/data/models/confidence_score_model.dart:53` (`bandFor`).

The percentage on the gauge = `confidence_gauge.dart:71` (display only); it is calculated in the engine (`:252-313`).

---

## 9. Database (SQLite) and CSV export

| What | File : line |
|---|---|
| Packages | `pubspec.yaml:47` (`sqflite`), `:48` (`path_provider`), `:49` (`share_plus`), `:50` (`path`) |
| Database class | `lib/features/history/data/scan_history_database.dart:20` |
| Database file name `scan_history.db` | `scan_history_database.dart:29` |
| Open / create, version 1 | `:30` |
| **Table `scans` (`CREATE TABLE`)** | `:39` |
| **Save one scan** (`save`) | `:59` |
| Read all, newest first (`all`) | `:65` |
| Count / delete one / delete all | `:72`, `:80`, `:86` |
| Build the CSV from the database (`exportCsv`) | `:93` |
| Shared database object (Riverpod provider) | `:106` |
| Save without ever stopping a scan (`saveScanQuietly`) | `:114` |
| **Where every scan is saved automatically** | `lib/features/verification/presentation/controllers/verification_controller.dart:125` |
| One saved scan (fields) | `lib/features/history/data/scan_record.dart`: features saved `:14`, column names `:31`, from a result `:81`, to a row `:110`, from a row `:124` |

**CSV, where it is written:**

| What | File : line |
|---|---|
| Escape one cell (quotes, commas) | `lib/features/history/domain/csv_export.dart:10` (`csvCell`) |
| Column titles | `csv_export.dart:19` (`csvHeader`) |
| One row | `csv_export.dart:32` (`csvRow`) |
| The whole CSV text | `csv_export.dart:46` (`scansToCsv`) |
| **The CSV file written to the phone** (`scan_history.csv`, UTF-8 with BOM for Excel) | `lib/features/history/presentation/history_screen.dart:61` (`_exportCsv`), file name `:66`, write `:68`, share sheet `:69` |

Table columns: `id, scanned_at, denomination, verdict, confidence_pct, raw_score, penalty, denomination_check,
serialNumber, sbpSeals, linesDots, securityThread, printedYear, portrait, monument, surfaceAnomaly, counterfeitCnn,
microprint, summary, details_json`.

---

## 10. Every file, one line each

### App start and shared code (`lib/`)

| File | Purpose |
|---|---|
| `main.dart` | App entry point: portrait mode, dark theme, opens the capture screen |
| `core/theme/app_colors.dart` | All app colours |
| `core/theme/app_theme.dart` | Fonts and default widget styles |
| `core/utils/haptics.dart` | Vibration patterns for buttons and results |
| `core/utils/page_transitions.dart` | Screen-change animation |
| `core/widgets/cyber_background.dart` | Dark gradient background with grid and glows |
| `core/widgets/glass_container.dart` | "Frosted glass" card |
| `core/widgets/laser_sweep.dart` | Moving scanner line animation |
| `core/widgets/neon_button.dart` | `NeonButton` and `GhostButton` |
| `core/widgets/pulsing_glow.dart` | Pulsing circular badge |
| `core/network/dio_client.dart` | HTTP client (only for the unused server option) |
| `core/network/verification_exception.dart` | Error type for failed checks |

### Scanner (taking photos): `lib/features/scanner/`

| File | Purpose |
|---|---|
| `data/note_capture_service.dart` | ML Kit document scanner (base mode), basic camera, gallery, manual crop |
| `data/photo_enhancer.dart` | Manual Enhance: writes an enhanced copy; the original is never changed |
| `domain/capture_models.dart` | Capture state: front, back, step, busy, Enhance switch, error messages |
| `presentation/controllers/capture_controller.dart` | The capture "brain": take photo, side check, store, flip, Enhance, reset |
| `presentation/screens/capture_screen.dart` | The capture screen and all its buttons |
| `presentation/screens/microprint_camera_screen.dart` | Close-up camera for Rs 5,000 microprint (zoom, torch) |
| `presentation/widgets/flip_prompt.dart` | 3D flip animation "turn the note over" |
| `presentation/widgets/holo_preview_card.dart` | Photo card with the retake button |
| `presentation/widgets/scanner_hud.dart` | Viewfinder frame with corner brackets |
| `presentation/widgets/step_indicator.dart` | FRONT ─ BACK ─ ANALYZE progress bar |

### Verification (checking the note): `lib/features/verification/`

| File | Purpose |
|---|---|
| `data/on_device/yolo_detector.dart` | Loads and runs YOLO11s |
| `data/on_device/yolo_decoder.dart` | Turns YOLO numbers into boxes; NMS; class IDs |
| `data/on_device/image_preprocessor.dart` | Resizing, letterbox, quality, crops, dots/lines counting |
| `data/on_device/native_decoder.dart` | Fast photo decoding with the phone's decoder |
| `data/on_device/note_text_parser.dart` | Cleans OCR text into serial numbers and years |
| `data/on_device/note_presence.dart` | Is there really a note in the photo? |
| `data/on_device/note_side_classifier.dart` | Front or back? |
| `data/on_device/partial_note_detector.dart` | Half / cut-off note check |
| `data/on_device/page_detector.dart` | Page / printout detector (kept, currently unused) |
| `data/on_device/monument_classifier.dart` | Back-side monument model |
| `data/on_device/portrait_classifier.dart` | Front-side portrait models (design + face) |
| `data/on_device/rs5000_anomaly_classifier.dart` | Rs 5,000 alteration CNN |
| `data/on_device/pkr5000_counterfeit_classifier.dart` | Rs 5,000 genuine/counterfeit CNN |
| `data/on_device/mobilenetv3_small_classifier.dart` | Rs 10-1,000 genuine/fake CNN (switched off) |
| `data/on_device/microprint_reader.dart` | Reads the Rs 5,000 border microprint |
| `data/repositories/on_device_currency_verification_repository.dart` | **The integration file**: runs every model, collects evidence |
| `data/repositories/api_currency_verification_repository.dart` | Server-based alternative (not used) |
| `data/models/note_analysis_model.dart` | The evidence (boxes, counts, OCR, model outputs, monument, portrait) |
| `data/models/feature_check_model.dart` | One check: id, status, weight, points, details |
| `data/models/confidence_score_model.dart` | The percentage, band and penalty |
| `data/models/verification_result_model.dart` | The final result: verdict, score, checks, messages |
| `domain/verification_engine.dart` | **The rule engine**: checks, score, REAL/FAKE |
| `domain/currency_rules.dart` | Note rules, weights, thresholds |
| `domain/verify_banknote_use_case.dart` | Single entry point: repository + engine |
| `domain/currency_verification_repository.dart` | Interface any analyser must follow |
| `domain/side_classifier.dart` | Interface for the quick side check |
| `domain/note_image_input.dart` | Holder for one photo path |
| `presentation/controllers/verification_controller.dart` | Runs the check, vibrates, **saves to history** |
| `presentation/screens/analyzing_screen.dart` | Loading screen while models run |
| `presentation/screens/results_screen.dart` | The results ("DIAGNOSTIC REPORT") |
| `presentation/widgets/confidence_gauge.dart` | The percentage gauge |
| `presentation/widgets/verdict_badge.dart` | REAL / FAKE badge |
| `presentation/widgets/verdict_style.dart` | Colours, icons, labels for verdicts and checks |
| `presentation/widgets/security_features_card.dart` | Security features list (incl. portrait and monument) |
| `presentation/widgets/inspection_tile.dart` | One checklist row with details |
| `presentation/widgets/detection_overlay.dart` | Photo with the YOLO boxes drawn |
| `presentation/widgets/note_identity_banner.dart` | "Pakistani banknote, Rs …" banner |
| `presentation/widgets/serial_comparison_view.dart` | The two serials side by side |
| `presentation/widgets/not_a_note_dialog.dart` | "The uploaded image is not of Pakistani currency" dialog |
| `presentation/widgets/radar_scanner.dart` | Radar animation |

### History (saving scans): `lib/features/history/`

| File | Purpose |
|---|---|
| `data/scan_history_database.dart` | SQLite database: create, save, read, delete, export |
| `data/scan_record.dart` | One saved scan and its table columns |
| `domain/csv_export.dart` | Builds the CSV text |
| `presentation/history_screen.dart` | History list, details, CSV share, delete |

### Tools (Python, outside the app): `tools/`

| File | Purpose |
|---|---|
| `train_monument.py` | Trains the monument model (and the portrait design model with `--kind portrait`); `--folds 10` for cross-validation |
| `yolo_parity.py` | Checks the TFLite YOLO gives the same boxes as the original `.pt` |
| `portrait_face/gen_dataset.py` | Builds genuine and tampered portrait training images |
| `portrait_face/train_face.py` | Trains the face-level portrait model |
| `cv/cv_common.py` | Shared 10-fold rules (grouping, de-duplication, seed 7) |
| `cv/cv_rs5000.py` | 10-fold test of the Rs 5,000 classifier |
| `cv/cv_yolo.py` | 10-fold test of YOLO11s |
| `cv/cv_mnv3small.py` | 10-fold test of MobileNetV3-Small |
| `cv/alter_funcs.py` | The notebook's alteration functions |
| `cv/build_*.py` | Build the PDF / Word reports |

---

## 11. Tests

Run all with `flutter test` (224 tests). Files in `test/`:

| File | Tests |
|---|---|
| `verification_engine_test.dart` | Rules, scores, verdicts, strict dots/lines, serial patterns |
| `portrait_and_history_test.dart` | Portrait design + face checks, database record, CSV |
| `monument_test.dart` | Monument labels and check |
| `enhance_test.dart` | Manual Enhance switch, original never changed |
| `note_side_and_fake_test.dart` | Front/back, photocopy, not-a-note |
| `yolo_decoder_test.dart` | YOLO output decoding |
| `mark_counter_test.dart` | Dots/lines counting |
| `note_text_parser_test.dart` | Serial and year text cleaning |
| `image_preprocessor_test.dart`, `pil_resize_test.dart` | Image preparation |
| `microprint_test.dart` | Microprint reading |
| `note_presence_test.dart`, `partial_note_test.dart`, `page_detector_test.dart` | Note presence, partial note, page |
| `detection_overlay_test.dart` | Box drawing |
| `fixtures/sample_analyses.dart` | Sample evidence used by the tests |

---

## 12. Build, run and packages

```bash
flutter pub get
flutter test
flutter run
flutter build apk --release --split-per-abi
```

APKs: `build/app/outputs/flutter-apk/` (`app-arm64-v8a-release.apk` for most phones).

Main packages (`pubspec.yaml`): `flutter_riverpod` (state), `google_mlkit_document_scanner` and `image_picker` /
`image_cropper` (photos), `google_mlkit_text_recognition` (OCR), `tflite_flutter` (models), `image` (pixel work),
`camera` (close-up), `sqflite` / `path_provider` / `path` / `share_plus` (history and CSV).

---

## 13. Quick answers for the viva

| Question | Answer |
|---|---|
| Which file integrates the models? | `on_device_currency_verification_repository.dart` (`analyzeBanknote` `:271`) |
| Where is REAL / FAKE decided? | `verification_engine.dart` (`evaluate` `:142`, verdict `:334`) |
| Where is the percentage calculated? | `verification_engine.dart:252-313`; shown by `confidence_gauge.dart:71` |
| Where is the SCAN button? | `capture_screen.dart:291` |
| Where is the Enhance switch? | `capture_screen.dart:528`; logic `capture_controller.dart:194`; enhancement `photo_enhancer.dart:20` |
| Where is ANALYZE? | `capture_screen.dart:586` |
| Where are models trained? | Colab notebooks (YOLO, MobileNetV3) and `tools/` scripts on this PC (monument, portrait) |
| Where are models loaded? | One file each in `data/on_device/` (`Interpreter.fromAsset`) |
| Where is the database? | `scan_history_database.dart` (table `:39`, save `:59`), saved from `verification_controller.dart:125` |
| Where is the CSV written? | `history_screen.dart:61-69` (text from `csv_export.dart:46`) |
| Does a model decide alone? | No. Models give evidence; the engine applies the rules |
