"""Train and evaluate congestion forecasters (LSTM, GRU in PyTorch; Random Forest + persistence baselines in scikit-learn).

Input: per-minute location totals built from the crowd_measurements table, or a CSV with columns timestamp,count.
Output: JSON with MAE/RMSE per horizon on a chronological holdout, saved models in ./models, and rows in prediction_history.

  python -m ml.train_forecast --location LOC-001 --epochs 40
  python -m ml.train_forecast --csv data/history.csv --epochs 40
No accuracy is claimed in advance – the reported numbers are whatever the holdout evaluation produces on YOUR data.
"""
import argparse
import json
import math
import os
from datetime import datetime, timezone

import numpy as np

HORIZONS = [5, 10, 15]


def load_series(args):
    import pandas as pd
    if args.csv:
        df = pd.read_csv(args.csv, parse_dates=["timestamp"])
    else:
        from app.database import SessionLocal
        from app.models import CrowdMeasurement, Location
        db = SessionLocal()
        loc = db.query(Location).filter(Location.code == args.location).first()
        if not loc:
            raise SystemExit(f"Location {args.location} not found")
        rows = db.query(CrowdMeasurement).filter(CrowdMeasurement.location_id == loc.id, CrowdMeasurement.source != "simulated").all()
        df = pd.DataFrame([{"timestamp": r.ts, "camera_id": r.camera_id, "count": r.count} for r in rows])
        db.close()
        if df.empty:
            raise SystemExit("No real measurements for this location yet.")
        # last value per camera per minute, summed across cameras
        df["minute"] = pd.to_datetime(df["timestamp"]).dt.floor("min")
        df = df.sort_values("timestamp").groupby(["minute", "camera_id"]).last().reset_index().groupby("minute")["count"].sum().reset_index().rename(columns={"minute": "timestamp"})
    s = df.set_index("timestamp")["count"].resample("1min").mean().interpolate(limit=3).dropna()
    return s.values.astype(np.float32), s.index


def windows(y, look):
    X, Y = [], []
    for i in range(look, len(y) - max(HORIZONS) + 1):
        X.append(y[i - look:i]); Y.append([y[i + h - 1] for h in HORIZONS])
    return np.array(X), np.array(Y)


def metrics(yt, yp):
    return {f"mae_{h}m": float(np.mean(np.abs(yt[:, i] - yp[:, i]))) for i, h in enumerate(HORIZONS)} | {f"rmse_{h}m": float(math.sqrt(np.mean((yt[:, i] - yp[:, i]) ** 2))) for i, h in enumerate(HORIZONS)}


def train_rnn(kind, Xtr, Ytr, Xte, scale, epochs, hidden=32):
    import torch
    import torch.nn as nn

    class Net(nn.Module):
        def __init__(self):
            super().__init__()
            self.rnn = (nn.LSTM if kind == "LSTM" else nn.GRU)(1, hidden, batch_first=True)
            self.head = nn.Linear(hidden, len(HORIZONS))

        def forward(self, x):
            out, _ = self.rnn(x)
            return self.head(out[:, -1])

    torch.manual_seed(0)
    net = Net(); opt = torch.optim.Adam(net.parameters(), lr=0.005); lossf = nn.MSELoss()
    xt = torch.tensor(Xtr[..., None] / scale); yt = torch.tensor(Ytr / scale)
    for ep in range(epochs):
        perm = torch.randperm(len(xt))
        for b in range(0, len(xt), 32):
            idx = perm[b:b + 32]; opt.zero_grad(); loss = lossf(net(xt[idx]), yt[idx]); loss.backward(); opt.step()
    net.eval()
    with torch.no_grad():
        pred = net(torch.tensor(Xte[..., None] / scale)).numpy() * scale
    return net, np.clip(pred, 0, None)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--location", default="LOC-001"); ap.add_argument("--csv"); ap.add_argument("--look", type=int, default=12)
    ap.add_argument("--epochs", type=int, default=40); ap.add_argument("--out", default="models")
    args = ap.parse_args()
    y, idx = load_series(args)
    X, Y = windows(y, args.look)
    if len(X) < 40:
        raise SystemExit(f"Not enough history ({len(y)} minutes). Collect more measurements first.")
    split = int(len(X) * 0.8); Xtr, Ytr, Xte, Yte = X[:split], Y[:split], X[split:], Y[split:]
    scale = float(max(1.0, y.max()))
    results = {"persistence": metrics(Yte, np.repeat(Xte[:, -1:], len(HORIZONS), axis=1))}
    from sklearn.ensemble import RandomForestRegressor
    rf = RandomForestRegressor(n_estimators=200, max_depth=10, random_state=0).fit(Xtr, Ytr)
    results["random_forest"] = metrics(Yte, rf.predict(Xte))
    os.makedirs(args.out, exist_ok=True)
    import torch
    for kind in ("LSTM", "GRU"):
        net, pred = train_rnn(kind, Xtr, Ytr, Xte, scale, args.epochs)
        results[kind.lower()] = metrics(Yte, pred)
        torch.save({"state_dict": net.state_dict(), "scale": scale, "look": args.look, "horizons": HORIZONS}, os.path.join(args.out, f"forecast_{kind.lower()}_{args.location}.pt"))
    report = {"location": args.location, "n_points": int(len(y)), "train": int(len(Xtr)), "test": int(len(Xte)), "generated": datetime.now(timezone.utc).isoformat(), "results": results}
    print(json.dumps(report, indent=2))
    with open(os.path.join(args.out, f"forecast_report_{args.location}.json"), "w") as f:
        json.dump(report, f, indent=2)


if __name__ == "__main__":
    main()
