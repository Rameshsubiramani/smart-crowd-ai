"""Offline YOLOv8 + ByteTrack on a video file: prints per-sample counts and writes an annotated MP4.
  python scripts/run_video.py --video ../public/samples/pedestrians-opencv-vtest.webm --out annotated.mp4
"""
import argparse
import os
import sys
import time

import cv2

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app.detector import PersonTracker  # noqa: E402


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--video", required=True); ap.add_argument("--out"); ap.add_argument("--max-frames", type=int, default=0)
    a = ap.parse_args()
    cap = cv2.VideoCapture(a.video); tr = PersonTracker(); writer = None; n = 0; t0 = time.time(); counts = []
    while True:
        ok, frame = cap.read()
        if not ok or (a.max_frames and n >= a.max_frames):
            break
        r, ann = tr.process(frame, 3, 4); counts.append(r["count"]); n += 1
        if a.out:
            if writer is None:
                writer = cv2.VideoWriter(a.out, cv2.VideoWriter_fourcc(*"mp4v"), 10, (ann.shape[1], ann.shape[0]))
            writer.write(ann)
        if n % 25 == 0:
            print(f"frame {n}: people={r['count']} fps={r['fps']:.1f} unique_ids={r['unique_ids']}")
    if writer:
        writer.release()
    dt = time.time() - t0
    print(f"frames={n} mean_count={sum(counts) / max(1, n):.2f} peak={max(counts or [0])} unique_track_ids={len(tr.unique_ids)} avg_fps={n / max(dt, 1e-6):.2f}")


if __name__ == "__main__":
    main()
