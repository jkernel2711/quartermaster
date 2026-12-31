"""Quartermaster smart layer (optional).

FastAPI sidecar on :7721 that the Node server proxies to under /api/*.
  - SQLite persistence (orders, settings, model-run history)
  - XGBoost global demand forecaster with rolling-origin backtests
  - Robust anomaly / data-quality scan
  - Local LLM (Ollama) for plain-language answers and what-if parsing
If this service is not running, the app falls back to its built-in JS models.
"""
from __future__ import annotations

import json
import math
import os
import sqlite3
import time
from pathlib import Path
from typing import Any

import httpx
import numpy as np
import uvicorn
import xgboost as xgb
from fastapi import FastAPI, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "data" / "quartermaster.db"
DB_PATH.parent.mkdir(exist_ok=True)
PORT = int(os.environ.get("QM_ML_PORT", "7721"))
OLLAMA = os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434")
H = 56  # forecast horizon (days)

app = FastAPI(title="Quartermaster smart layer")


# ───────────────────────── SQLite ─────────────────────────
def db() -> sqlite3.Connection:
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    return con


def init_db() -> None:
    with db() as c:
        c.execute("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated REAL)")
        c.execute(
            "CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL, skus INTEGER,"
            " ml_wape REAL, js_wape REAL, ml_wins INTEGER, seconds REAL, detail TEXT)"
        )


init_db()


class KV(BaseModel):
    value: Any


@app.get("/api/kv")
def kv_all():
    with db() as c:
        return {r["k"]: json.loads(r["v"]) for r in c.execute("SELECT k, v FROM kv")}


@app.put("/api/kv/{key}")
def kv_put(key: str, body: KV):
    with db() as c:
        c.execute(
            "INSERT INTO kv(k, v, updated) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, updated=excluded.updated",
            (key, json.dumps(body.value), time.time()),
        )
    return {"ok": True}


@app.delete("/api/kv")
def kv_clear():
    with db() as c:
        c.execute("DELETE FROM kv")
    return {"ok": True}


# ───────────────────────── health ─────────────────────────
def pick_model() -> str | None:
    try:
        tags = httpx.get(f"{OLLAMA}/api/tags", timeout=1.5).json().get("models", [])
    except Exception:
        return None
    names = [m["name"] for m in tags if "embed" not in m["name"]]
    if os.environ.get("QM_MODEL") in names:
        return os.environ["QM_MODEL"]
    for pref in ("qwen", "llama", "gemma", "mistral", "phi"):
        for n in names:
            if pref in n.lower():
                return n
    return names[0] if names else None


@app.get("/api/health")
def health():
    m = pick_model()
    return {"ok": True, "ml": True, "llm": bool(m), "model": m}


# ───────────────────────── forecasting ─────────────────────────
class Series(BaseModel):
    code: str
    y: list[float]
    flags: list[int]  # length n + H : 0 none / 1 promo / 2 mega-event


class ForecastReq(BaseModel):
    series: list[Series]
    folds: int = 4
    hz: int = 14


def uplift_est(y: np.ndarray, fl: np.ndarray, kind: int) -> float:
    n = len(y)
    r = []
    i = 0
    while i < n:
        if fl[i] == kind:
            j = i
            while j < n and fl[j] == kind:
                j += 1
            ref = [y[k] for k in range(max(0, i - 21), i) if fl[k] == 0] + [y[k] for k in range(j, min(n, j + 21)) if fl[k] == 0]
            if len(ref) >= 7 and np.mean(ref) > 0:
                r.append(np.mean(y[i:j]) / np.mean(ref))
            i = j
        else:
            i += 1
    return float(np.clip(np.mean(r), 1, 4)) if r else (1.25 if kind == 1 else 1.5)


LAGS = (7, 14, 21, 28)
FEATS = ["dow", "doy_sin", "doy_cos", "flag", "flag_up", "lag7", "lag14", "lag21", "lag28", "mean7", "mean28", "ratio7_28", "trend"]


def feat_row(buf: np.ndarray, t: int, dow: int, doy: int, flag: int, up: float) -> list[float]:
    """Feature vector for day t using only buf[:t] (all scaled demand)."""
    l7, l14, l21, l28 = (buf[t - k] for k in LAGS)
    m7 = buf[t - 7 : t].mean()
    m28 = buf[t - 28 : t].mean()
    m90 = buf[max(0, t - 90) : t].mean()
    ang = 2 * math.pi * doy / 365.25
    return [dow, math.sin(ang), math.cos(ang), flag, up if flag else 1.0, l7, l14, l21, l28, m7, m28, m7 / (m28 + 1e-6), m28 / (m90 + 1e-6)]


def calendar(start_ord: int, n_total: int):
    """dow (0=Sun) and day-of-year for a run of days beginning at ordinal start_ord."""
    import datetime as dt

    out = []
    for i in range(n_total):
        d = dt.date.fromordinal(start_ord + i)
        out.append(((d.weekday() + 1) % 7, d.timetuple().tm_yday))
    return out


def build_train(items, upto: int, cal):
    X, Y = [], []
    for it in items:
        y, fl, sc, ups = it["ys"], it["fl"], it["scale"], it["ups"]
        for t in range(90, upto):
            f = fl[t]
            X.append(feat_row(y, t, cal[t][0], cal[t][1], f, ups[f]))
            Y.append(y[t])
    return np.asarray(X, dtype=np.float32), np.asarray(Y, dtype=np.float32)


def fit_model(items, upto: int, cal):
    X, Y = build_train(items, upto, cal)
    m = xgb.XGBRegressor(
        n_estimators=260, max_depth=5, learning_rate=0.05, subsample=0.85, colsample_bytree=0.9,
        min_child_weight=3, reg_lambda=2.0, tree_method="hist", n_jobs=4, random_state=7,
    )
    m.fit(X, Y)
    return m


def roll(model, it, start: int, hz: int, cal, zero_future_flags=False):
    """Recursive multi-step prediction (scaled units) from index `start`."""
    buf = it["ys"][:start].tolist() + [0.0] * hz
    buf = np.asarray(buf, dtype=np.float64)
    out = []
    for k in range(hz):
        t = start + k
        f = 0 if zero_future_flags else it["fl"][t]
        row = np.asarray([feat_row(buf, t, cal[t][0], cal[t][1], f, it["ups"][f])], dtype=np.float32)
        p = float(max(0.0, model.predict(row)[0]))
        buf[t] = p
        out.append(p)
    return np.asarray(out)


@app.post("/api/ml/forecast")
def ml_forecast(req: ForecastReq):
    t0 = time.time()
    import datetime as dt

    if not req.series:
        raise HTTPException(400, "no series")
    n = len(req.series[0].y)
    total = n + H
    today = dt.date.today()
    cal = calendar(today.toordinal() - n, total)

    items = []
    for s in req.series:
        y = np.asarray(s.y, dtype=np.float64)
        fl = np.asarray((s.flags + [0] * total)[:total], dtype=np.int64)
        scale = max(float(y[-90:].mean()), 0.5)
        ups = {0: 1.0, 1: uplift_est(y, fl[:n], 1), 2: uplift_est(y, fl[:n], 2)}
        ys = np.zeros(total)
        ys[:n] = y / scale
        items.append({"code": s.code, "y": y, "ys": ys, "fl": fl, "scale": scale, "ups": ups})

    # rolling-origin backtests — identical fold layout to the JS engine (4 × 14 days)
    folds, hz = req.folds, req.hz
    abs_e = np.zeros(len(items))
    act = np.zeros(len(items))
    bias = np.zeros(len(items))
    errs: list[list[float]] = [[] for _ in items]
    bt_last: list[np.ndarray] = [np.zeros(hz) for _ in items]
    for f in range(folds, 0, -1):
        o = n - hz * f
        m = fit_model(items, o, cal)
        for i, it in enumerate(items):
            p = roll(m, it, o, hz, cal) * it["scale"]
            a = it["y"][o : o + hz]
            e = a - p
            abs_e[i] += np.abs(e).sum()
            act[i] += a.sum()
            bias[i] += e.sum()
            errs[i].extend(e.tolist())
            if f == 1:
                bt_last[i] = p

    final = fit_model(items, n, cal)
    gain = final.get_booster().get_score(importance_type="gain")
    tot_gain = sum(gain.values()) or 1.0
    importance = sorted(
        ({"feature": FEATS[int(k[1:])], "share": v / tot_gain} for k, v in gain.items()), key=lambda d: -d["share"]
    )

    res = []
    for i, it in enumerate(items):
        mean = roll(final, it, n, H, cal) * it["scale"]
        base = roll(final, it, n, H, cal, zero_future_flags=True) * it["scale"]
        res.append(
            {
                "code": it["code"],
                "mean": mean.round(3).tolist(),
                "base": base.round(3).tolist(),
                "wape": float(abs_e[i] / act[i]) if act[i] > 0 else 0.0,
                "bias": float(bias[i] / act[i]) if act[i] > 0 else 0.0,
                "sd": float(np.std(errs[i])),
                "bt14": bt_last[i].round(3).tolist(),
            }
        )
    secs = round(time.time() - t0, 2)
    return {"results": res, "importance": importance[:8], "seconds": secs, "folds": folds, "rows": int(len(items) * (n - 90))}


class RunLog(BaseModel):
    skus: int
    ml_wape: float
    js_wape: float
    ml_wins: int
    seconds: float
    detail: dict | None = None


@app.post("/api/ml/log")
def ml_log(r: RunLog):
    with db() as c:
        c.execute(
            "INSERT INTO runs(ts, skus, ml_wape, js_wape, ml_wins, seconds, detail) VALUES(?,?,?,?,?,?,?)",
            (time.time(), r.skus, r.ml_wape, r.js_wape, r.ml_wins, r.seconds, json.dumps(r.detail or {})),
        )
        c.execute("DELETE FROM runs WHERE id NOT IN (SELECT id FROM runs ORDER BY id DESC LIMIT 60)")
    return {"ok": True}


@app.get("/api/ml/history")
def ml_history():
    with db() as c:
        rows = c.execute("SELECT ts, skus, ml_wape, js_wape, ml_wins, seconds FROM runs ORDER BY id DESC LIMIT 30").fetchall()
    return [dict(r) for r in rows][::-1]


# ───────────────────────── anomaly / data-quality scan ─────────────────────────
class AnomReq(BaseModel):
    series: list[Series]
    days: int = 120


@app.post("/api/ml/anomalies")
def ml_anomalies(req: AnomReq):
    import datetime as dt

    out = []
    for s in req.series:
        y = np.asarray(s.y, dtype=np.float64)
        n = len(y)
        fl = np.asarray((s.flags + [0] * n)[:n])
        if n < 70 or y[-90:].mean() < 1:
            continue
        today = dt.date.today()
        start = today.toordinal() - n
        exp = np.full(n, np.nan)
        for t in range(56, n):
            dow = t % 7
            same = [y[t - 7 * k] for k in range(1, 7) if t - 7 * k >= 0 and fl[t - 7 * k] == 0]
            if len(same) >= 3:
                exp[t] = np.median(same)
        resid = (y - exp)
        ok = ~np.isnan(exp) & (fl == 0)
        mad = np.median(np.abs(resid[ok] - np.median(resid[ok]))) * 1.4826 if ok.sum() > 20 else 1.0
        for t in range(max(56, n - req.days), n):
            if np.isnan(exp[t]) or fl[t] != 0:
                continue
            scale = max(mad, math.sqrt(max(exp[t], 1.0)))
            z = resid[t] / scale
            d = dt.date.fromordinal(start + t).isoformat()
            if abs(z) >= 4.5:
                kind = "spike" if z > 0 else "dip"
                if kind == "dip" and y[t] == 0:
                    continue
                out.append({"code": s.code, "date": d, "units": float(y[t]), "expected": float(exp[t]), "z": float(z), "kind": kind})
        # zero-run detection (likely stock-out / missing data)
        run = 0
        for t in range(max(0, n - req.days), n + 1):
            if t < n and y[t] == 0 and y[-90:].mean() > 4:
                run += 1
            else:
                if run >= 4:
                    d0 = dt.date.fromordinal(start + t - run).isoformat()
                    out.append({"code": s.code, "date": d0, "units": 0.0, "expected": float(y[-90:].mean()), "z": -9.9, "kind": f"gap:{run}"})
                run = 0
    out.sort(key=lambda r: -abs(r["z"]))
    return {"items": out[:80], "scanned": len(req.series)}


# ───────────────────────── local LLM ─────────────────────────
SYSTEM = (
    "You are Quartermaster, a friendly inventory assistant for a small e-commerce warehouse (currency ₹). "
    "Speak plainly, like a helpful colleague — short sentences, no jargon, no markdown headings. "
    "Use ONLY the numbers in the FACTS block; never invent figures. If the facts do not contain the answer, say so. "
    "Keep answers under 120 words. Name specific products when useful."
)

SCHEMA = {
    "type": "object",
    "properties": {
        "answer": {"type": "string"},
        "scenario": {
            "type": ["object", "null"],
            "properties": {
                "shock": {"type": "number", "description": "demand change, e.g. 0.4 = +40%"},
                "ltDelay": {"type": "number", "description": "extra supplier delay in days"},
                "svc": {"type": ["number", "null"], "description": "service level 0.80-0.999 or null"},
                "review": {"type": "number", "description": "review period days, default 7"},
            },
        },
    },
    "required": ["answer"],
}


class AskReq(BaseModel):
    question: str
    facts: str
    history: list[dict] | None = None


async def ollama_chat(messages, *, fmt=None, stream=False):
    model = pick_model()
    if not model:
        raise HTTPException(503, "No local model found. Start Ollama and pull a model (e.g. qwen).")
    body: dict[str, Any] = {
        "model": model, "messages": messages, "stream": stream, "think": False, "keep_alive": "30m",
        "options": {"temperature": 0.25, "num_ctx": 8192, "num_predict": 500},
    }
    if fmt:
        body["format"] = fmt
    return body


@app.post("/api/ai/ask")
async def ai_ask(req: AskReq):
    sys = SYSTEM + (
        " If the user asks a what-if (supplier delay, demand surge/slump, different service level), ALSO fill `scenario` "
        "with ONLY what the user mentioned (shock as a fraction, ltDelay in days) and use 0 for anything they did not mention; "
        "otherwise set scenario to null. "
        "Reply as JSON with keys answer and scenario."
    )
    msgs = [{"role": "system", "content": sys}, {"role": "user", "content": f"FACTS:\n{req.facts}\n\nQUESTION: {req.question}"}]
    body = await ollama_chat(msgs, fmt=SCHEMA)
    try:
        async with httpx.AsyncClient(timeout=120) as cli:
            r = await cli.post(f"{OLLAMA}/api/chat", json=body)
            r.raise_for_status()
    except httpx.HTTPError as e:
        raise HTTPException(502, f"Local model error: {e}")
    txt = r.json().get("message", {}).get("content", "")
    try:
        j = json.loads(txt)
    except Exception:
        j = {"answer": txt, "scenario": None}
    return {"answer": j.get("answer", ""), "scenario": j.get("scenario"), "model": body["model"]}


class ExplainReq(BaseModel):
    facts: str


@app.post("/api/ai/explain")
async def ai_explain(req: ExplainReq):
    msgs = [
        {"role": "system", "content": SYSTEM},
        {
            "role": "user",
            "content": f"FACTS about one product:\n{req.facts}\n\nExplain in 3-4 short sentences why the order recommendation is what it is, "
            "and what the owner should watch out for. Plain words only.",
        },
    ]
    body = await ollama_chat(msgs, stream=True)

    async def gen():
        try:
            async with httpx.AsyncClient(timeout=120) as cli:
                async with cli.stream("POST", f"{OLLAMA}/api/chat", json=body) as r:
                    async for line in r.aiter_lines():
                        if not line:
                            continue
                        try:
                            j = json.loads(line)
                        except Exception:
                            continue
                        piece = j.get("message", {}).get("content", "")
                        if piece:
                            yield piece
                        if j.get("done"):
                            break
        except Exception as e:  # noqa: BLE001
            yield f"\n(model unavailable: {e})"

    return StreamingResponse(gen(), media_type="text/plain; charset=utf-8")


@app.on_event("startup")
async def warm_llm():
    """Load the local model into memory in the background so the first question is fast."""
    import asyncio

    async def go():
        m = pick_model()
        if not m:
            return
        try:
            async with httpx.AsyncClient(timeout=120) as cli:
                await cli.post(f"{OLLAMA}/api/chat", json={"model": m, "messages": [{"role": "user", "content": "hi"}], "stream": False, "think": False, "keep_alive": "30m", "options": {"num_predict": 1}})
        except Exception:
            pass

    asyncio.create_task(go())


if __name__ == "__main__":
    print(f"Quartermaster smart layer on http://127.0.0.1:{PORT}")
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
