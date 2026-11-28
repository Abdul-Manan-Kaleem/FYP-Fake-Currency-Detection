# Viva Easy Guide (learn this, not the whole code)

The full details are in `CODE_GUIDE.md`. This page is the short version: what to say, which file to open,
and the questions you will probably get.

All files are inside `fake_currency_detector/lib/`. In Android Studio: **Ctrl+Shift+N** opens a file by name,
**Ctrl+G** jumps to a line, **Ctrl+Shift+F** finds any text you see in the app.

---

## 1. Your 30-second explanation (memorise this)

> "Our app checks Pakistani banknotes on the phone, with no internet. The user photographs the front and back.
> A YOLO11s model finds the note value and the security features: seals, thread, dots or lines, serial numbers
> and the printed year. Google ML Kit reads the serial numbers. Small image models check the monument on the back
> and the Quaid-e-Azam portrait on the front, and two extra models check Rs 5,000 notes. None of the models decides
> alone: a rule engine checks every feature against the rules for that note, gives a score, and says REAL or FAKE.
> Every scan is saved in a local SQLite database and can be exported as CSV."

---

## 2. The whole app in 3 parts (remember just these 3 folders)

| Part | Folder | In one line |
|---|---|---|
| **1. Take the photos** | `features/scanner/` | Buttons, camera, front/back check, Enhance switch |
| **2. Check the note** | `features/verification/` | Run the models, apply the rules, show the result |
| **3. Save the scan** | `features/history/` | SQLite database, history screen, CSV export |

---

## 3. The 8 files you must know

If you know these eight, you can answer almost every question.

| # | File | Call it | What it does |
|---|---|---|---|
| 1 | `main.dart` | The start | Opens the first screen |
| 2 | `features/scanner/presentation/screens/capture_screen.dart` | The buttons screen | SCAN, Upload, Enhance, ANALYZE, History |
| 3 | `features/scanner/presentation/controllers/capture_controller.dart` | The capture brain | What happens when a button is pressed |
| 4 | `features/verification/data/repositories/on_device_currency_verification_repository.dart` | **The integration file** | Runs every model on the photos |
| 5 | `features/verification/domain/verification_engine.dart` | **The judge** | Rules, score, REAL or FAKE |
| 6 | `features/verification/domain/currency_rules.dart` | The rule book | What each note must have, and the weights |
| 7 | `features/verification/presentation/screens/results_screen.dart` | The result screen | Percentage, badge, features list |
| 8 | `features/history/data/scan_history_database.dart` | The database | Saves every scan |

---

## 4. The journey of one scan (tell it like a story)

1. **Photo.** User presses **SCAN FRONT** → `capture_screen.dart:291`.
2. **Quick check.** The app checks it is a note and the right side → `capture_controller.dart:59`.
3. **Back side.** Same for the back. Then the review screen with the **Enhance** switch → `capture_screen.dart:528`.
4. **Analyze.** User presses **ANALYZE BANKNOTE** → `capture_screen.dart:586`.
5. **Models run.** The integration file runs everything → `on_device_currency_verification_repository.dart:271`.
6. **Judge.** The rule engine decides → `verification_engine.dart:142`.
7. **Saved.** The scan goes into the database → `verification_controller.dart:125`.
8. **Result.** The result screen appears → `results_screen.dart:48`.

**Say:** "Photo, check side, analyze, models collect evidence, engine judges, save, show."

---

## 5. "Show me where this is" (point-and-open table)

| They ask about | Open this | Line |
|---|---|---|
| SCAN button | `capture_screen.dart` | 291 |
| Upload from gallery | `capture_screen.dart` | 297 |
| Enhance switch | `capture_screen.dart` | 528 (logic: `capture_controller.dart:194`) |
| ANALYZE button | `capture_screen.dart` | 586 |
| History button | `capture_screen.dart` | 124 |
| Retake button | `scanner/presentation/widgets/holo_preview_card.dart` | 167 |
| The percentage | `verification/presentation/widgets/confidence_gauge.dart` | 71 (shown) |
| How the percentage is calculated | `verification_engine.dart` | 252 |
| REAL / FAKE decided | `verification_engine.dart` | 334 |
| REAL / FAKE badge | `verification/presentation/widgets/verdict_badge.dart` | 93 |
| Security features list | `verification/presentation/widgets/security_features_card.dart` | 80-88 |
| Monument check | `verification_engine.dart` | 1377 |
| Quaid-e-Azam portrait check | `verification_engine.dart` | 1568 |
| Dots / lines rule | `verification_engine.dart` | 786 |
| Serial number rule | `verification_engine.dart` | 541 (pattern check 647) |
| YOLO model loaded | `verification/data/on_device/yolo_detector.dart` | 25, 40 |
| Database table | `history/data/scan_history_database.dart` | 39 |
| Scan saved | `verification_controller.dart` | 125 |
| CSV file written | `history/presentation/history_screen.dart` | 61-69 |

**Tip:** if you forget a line, press Ctrl+Shift+F and type the button's text (for example `ANALYZE BANKNOTE`).

---

## 6. The models in one table

| Model | Job | Where it runs in the app | Trained where |
|---|---|---|---|
| YOLO11s | Finds note value + 6 features | `yolo_detector.dart` | Google Colab notebook |
| ML Kit OCR (Google) | Reads serial numbers and year | integration file, line 375 | Ready-made by Google |
| Monument model | Checks the building on the back | `monument_classifier.dart` | `tools/train_monument.py` |
| Portrait design model | Checks the front design matches the value | `portrait_classifier.dart` | `tools/train_monument.py --kind portrait` |
| Portrait face model | Checks the face is the real Quaid-e-Azam | `portrait_classifier.dart` | `tools/portrait_face/` |
| Rs 5,000 alteration model | Finds altered parts (Rs 5,000) | `rs5000_anomaly_classifier.dart` | Colab |
| Rs 5,000 counterfeit model | Genuine vs counterfeit (Rs 5,000) | `pkr5000_counterfeit_classifier.dart` | PyTorch, converted |
| MobileNetV3-Small | Genuine vs fake (Rs 10-1,000) | `mobilenetv3_small_classifier.dart` | Colab (**switched off**) |

**Say:** "Every model is a `.tflite` file in `assets/models/`, loaded with `Interpreter.fromAsset`.
Training happens outside the app, in Colab and in Python scripts; the app only uses the finished models."

---

## 7. How the score works (simple version)

1. Every feature has **points** (serial 25, denomination 20, monument 20, seals 15, dots/lines 15, thread 10,
   portrait 10, year 5).
2. A feature that passes gets **85% to 100%** of its points, depending on how confident the model is.
3. **Score = points earned ÷ total points × 100.**
4. Any feature that **fails** → the note is **FAKE** (and the score is cut down).
5. **REAL** only if nothing failed **and** the score is 85% or more.

**Why 94-96% and not 100%?** "Because the models are very confident but never 100% sure. A real note
scores 94-96%; forcing 100% would be dishonest."

---

## 8. Database and CSV (simple version)

- **SQLite**, not CSV, because it saves safely, can search and delete single scans, and works well on phones.
- **Saved automatically** after every scan: time, note value, REAL/FAKE, score, and each feature's result
  (including portrait and monument).
- **CSV** is only for exporting: the share button in History writes `scan_history.csv` and opens the share menu.

---

## 9. Practice questions (say the answers out loud)

| Question | Short answer |
|---|---|
| Which file connects the models? | The integration file, `on_device_currency_verification_repository.dart`. |
| Who decides REAL or FAKE? | The rule engine, `verification_engine.dart`, not the models. |
| Does it need internet? | No, everything runs on the phone. |
| How many models? | Five trained models in the app (four active), plus Google's OCR and scanner. |
| Where was YOLO trained? | Google Colab with a GPU, 100 epochs, on our labelled Roboflow dataset. |
| What does YOLO detect? | 13 classes: 7 note values, and printed year, SBP seal, dots, lines, thread, serial number. |
| How do you check the serial number? | Read both serials, they must match, and must look random (no 000000000 or 1234567890). |
| What if the photo is blurry? | "Unable to verify", never "fake", so we don't blame the note for a bad photo. |
| What does Enhance do? | Off by default. When switched on, it makes an enhanced copy; the original is never changed. |
| How does the portrait check catch a fake face? | A face model trained on real portraits vs. other faces, glasses, earrings, nose pins and changed expressions. |
| Why SQLite? | Safe saving, searching, deleting single rows; CSV only for sharing. |
| Is the app 100% accurate? | No. It checks the features a camera can see. Very good prints can pass, and we say so honestly. |
| What would you improve? | Real counterfeit data, watermark check against light, duplicate serial check, more microprint. |

---

## 10. Study plan (about 2 hours)

| Time | Do this |
|---|---|
| 15 min | Learn section 1 by heart. Say it out loud 3 times. |
| 20 min | Open the 8 files in section 3 in Android Studio, just to know where they are. |
| 20 min | Follow the journey in section 4: open each file and line. |
| 20 min | Practise section 5: ask a friend to name a button, you open the line. |
| 20 min | Read sections 6-8 (models, score, database). |
| 25 min | Answer section 9 out loud without looking. |
