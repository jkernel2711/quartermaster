<div align="center">

# Quartermaster

**Forecasts demand for a warehouse and writes the purchase orders.**

![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white) ![XGBoost](https://img.shields.io/badge/XGBoost-555555?style=flat-square)

<img src="docs/screenshot.jpg" width="860" alt="Quartermaster">

</div>

What will run out, what should you order today, and what does waiting cost? A friendly stock and forecasting app for a mid-size online warehouse, with a 36-product demo in ₹.

## Quick start
```bash
git clone https://github.com/jkernel2711/quartermaster.git
cd quartermaster
node server.js
```
Open http://127.0.0.1:7720.

On a Mac you can double-click **`OPEN.command`** instead. That also sets up the Python forecasting layer.

## Two modes
| | Classic (Node only) | Smart (Node + Python + Ollama) |
|---|---|---|
| Needs | Node.js | + Python 3.10+ (`pip install -r requirements.txt`) and optionally Ollama |
| Forecasts | Holt-Winters, weekday profile, seasonal-naive, blend | + **XGBoost** global model, picked per product by rolling backtests |
| Saved data | browser localStorage | **SQLite** (`data/quartermaster.db`): cart, placed orders, settings, training history |
| Extras | — | **Data check** (anomalies / stock-out gaps), **Ask AI** chat, "Explain in plain words", forecast-quality page |

If Python isn't running the app falls back to Classic, and nothing breaks.

## Pages
Today · Products · Orders · Ask AI · (More) What-if lab · Portfolio · Data & settings.
Shortcuts: `Ctrl+K` search, `1`–`7` pages, `S` what-if, `T` theme.

## Architecture
- `server.js` — zero-dep Node static server + `/api/*` proxy to the smart layer (:7721)
- `ml/service.py` — FastAPI: `/api/ml/forecast` (XGBoost, 4×14-day backtests, same folds as the JS engine), `/api/ml/anomalies`, `/api/kv` + `/api/ml/history` (SQLite), `/api/ai/ask` + `/api/ai/explain` (Ollama; auto-picks a local model, thinking off)
- `public/js/engine.js` classic maths · `data.js` demo world · `charts.js` SVG charts · `app.js` UI

## Notes
- The LLM only sees numbers the app hands it; what-if fields it proposes are accepted only if the question mentions them, and the impact is computed by the engine, not the model.
- Set `QM_MODEL` to force an Ollama model; `QM_ML_PORT` / `PORT` to change ports.
