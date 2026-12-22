"""Converts the Rs 5,000 alteration model (TFLite) to ONNX for the web app.

The TFLite web runtime cannot load this one model, so the browser runs an ONNX copy.
Needs: pip install tf2onnx onnxruntime tensorflow
Run from fake_currency_web:  python scripts/convert_rs5000_onnx.py
"""
import subprocess
import sys

SRC = "../fake_currency_detector/assets/models/rs5000_mobilenetv3large.tflite"
DST = "public/models/rs5000_mobilenetv3large.onnx"
subprocess.run(
    [sys.executable, "-m", "tf2onnx.convert", "--tflite", SRC, "--output", DST, "--opset", "15"],
    check=True,
)
print("wrote", DST)
