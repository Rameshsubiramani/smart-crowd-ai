"""Run a counting model over an image folder and write predictions CSV (filename,predicted) for the Research page,
and – if a ground-truth CSV (filename,count) is given – print MAE / MSE / RMSE.

  python scripts/eval_counting.py --images data/shanghaitech/part_B/test_data/images --model yolo --gt gt.csv
  python scripts/eval_counting.py --images ... --model csrnet --weights models/csrnet.pth
"""
import argparse
import csv
import glob
import math
import os
import sys

import cv2

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--images", required=True); ap.add_argument("--model", choices=["yolo", "csrnet", "mcnn"], default="yolo")
    ap.add_argument("--weights"); ap.add_argument("--gt"); ap.add_argument("--out", default="predictions.csv"); ap.add_argument("--conf", type=float, default=0.25)
    a = ap.parse_args()
    files = sorted(sum([glob.glob(os.path.join(a.images, e)) for e in ("*.jpg", "*.jpeg", "*.png")], []))
    if a.model == "yolo":
        from ultralytics import YOLO
        from app.config import settings
        net = YOLO(a.weights or settings.YOLO_MODEL)
        pred = lambda im: len(net.predict(im, classes=[0], conf=a.conf, verbose=False)[0].boxes)  # noqa: E731
    else:
        from ml.density_models import count_image, load
        net = load(a.model, a.weights)
        pred = lambda im: count_image(net, im)  # noqa: E731
    rows = [(os.path.basename(f), pred(cv2.imread(f))) for f in files]
    with open(a.out, "w", newline="") as f:
        w = csv.writer(f); w.writerow(["filename", "predicted"]); w.writerows(rows)
    print(f"wrote {len(rows)} predictions to {a.out}")
    if a.gt:
        gt = {r["filename"]: float(r["count"]) for r in csv.DictReader(open(a.gt))}
        pairs = [(gt[n], p) for n, p in rows if n in gt]
        if pairs:
            mae = sum(abs(g - p) for g, p in pairs) / len(pairs); mse = sum((g - p) ** 2 for g, p in pairs) / len(pairs)
            print(f"n={len(pairs)}  MAE={mae:.3f}  MSE={mse:.3f}  RMSE={math.sqrt(mse):.3f}")


if __name__ == "__main__":
    main()
