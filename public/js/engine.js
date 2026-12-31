// Quartermaster engine — forecasting, inventory policy, Monte Carlo simulation.
// Pure functions, no DOM. Runs in the browser and in Node (for tests).

export const H = 56; // forecast horizon in days

/* ---------- math helpers ---------- */
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gauss(r) {
  let u = 0; while (!u) u = r();
  const v = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
export const mean = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
export const std = a => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1));
};
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const phi = x => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
export function Phi(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const p = phi(x) * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x > 0 ? 1 - p : p;
}
const A = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
const B = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
const C = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
const D = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
export function invNorm(p) {
  if (p <= 0) return -8; if (p >= 1) return 8;
  let q, r;
  if (p < 0.02425) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((C[0] * q + C[1]) * q + C[2]) * q + C[3]) * q + C[4]) * q + C[5]) / ((((D[0] * q + D[1]) * q + D[2]) * q + D[3]) * q + 1);
  }
  if (p > 1 - 0.02425) {
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((C[0] * q + C[1]) * q + C[2]) * q + C[3]) * q + C[4]) * q + C[5]) / ((((D[0] * q + D[1]) * q + D[2]) * q + D[3]) * q + 1);
  }
  q = p - 0.5; r = q * q;
  return (((((A[0] * r + A[1]) * r + A[2]) * r + A[3]) * r + A[4]) * r + A[5]) * q / (((((B[0] * r + B[1]) * r + B[2]) * r + B[3]) * r + B[4]) * r + 1);
}
const ceilPack = (q, pack) => Math.ceil(q / Math.max(1, pack) - 1e-9) * Math.max(1, pack);

/* ---------- forecasting models ---------- */
function hwRun(y, a, b, g, ph, m) {
  const n = y.length;
  const l0 = mean(y.slice(0, m));
  const b0 = (mean(y.slice(m, 2 * m)) - l0) / m;
  let l = l0 + b0 * (m - 1) / 2, tr = b0;
  const s = new Array(m);
  for (let i = 0; i < m; i++) s[i] = y[i] - (l0 + b0 * (i - (m - 1) / 2));
  const errs = [];
  for (let t = m; t < n; t++) {
    const si = t % m;
    const pred = l + ph * tr + s[si];
    errs.push(y[t] - pred);
    const ln = a * (y[t] - s[si]) + (1 - a) * (l + ph * tr);
    tr = b * (ln - l) + (1 - b) * ph * tr;
    s[si] = g * (y[t] - ln) + (1 - g) * s[si];
    l = ln;
  }
  return { l, tr, s, errs, n };
}
function fitHW(y) {
  const m = 7, ph = 0.97;
  let best = null, bestSse = Infinity;
  for (const a of [0.05, 0.15, 0.3, 0.5])
    for (const b of [0, 0.02, 0.06])
      for (const g of [0.05, 0.15, 0.3]) {
        const r = hwRun(y, a, b, g, ph, m);
        const tail = r.errs.slice(-150);
        let sse = 0; for (const e of tail) sse += e * e;
        if (sse < bestSse) { bestSse = sse; best = r; }
      }
  const r = best;
  return {
    sigma: std(r.errs.slice(-56)),
    predict(h) {
      const out = []; let ds = 0, p = 1;
      for (let k = 1; k <= h; k++) {
        p *= ph; ds += p;
        out.push(Math.max(0, r.l + ds * r.tr + r.s[(r.n + k - 1) % m]));
      }
      return out;
    }
  };
}
function fitSN(y) {
  const n = y.length;
  const resid = [];
  for (let t = n - 56; t < n; t++) resid.push(y[t] - (y[t - 7] + y[t - 14]) / 2);
  return {
    sigma: std(resid),
    predict(h) {
      const out = [];
      for (let k = 1; k <= h; k++) {
        const t = n + k - 1;
        const j0 = Math.ceil((t - n + 1) / 7);
        out.push((y[t - 7 * j0] + y[t - 7 * (j0 + 1)] + y[t - 7 * (j0 + 2)]) / 3);
      }
      return out;
    }
  };
}
function fitWD(y) {
  const n = y.length, w = y.slice(-56), gm = mean(w) || 1;
  const lvl = mean(y.slice(-28));
  const idx = Array(7).fill(0), cnt = Array(7).fill(0);
  for (let i = 0; i < w.length; i++) { const t = n - w.length + i; idx[t % 7] += w[i]; cnt[t % 7]++; }
  for (let d = 0; d < 7; d++) idx[d] = cnt[d] ? idx[d] / cnt[d] / gm : 1;
  const resid = w.map((v, i) => v - gm * idx[(n - w.length + i) % 7]);
  return {
    sigma: std(resid),
    predict(h) { const out = []; for (let k = 1; k <= h; k++) out.push(Math.max(0, lvl * idx[(n + k - 1) % 7])); return out; }
  };
}
function fitEns(y) {
  const ms = [fitHW(y), fitWD(y), fitSN(y)];
  return {
    sigma: mean(ms.map(m => m.sigma)),
    predict(h) { const ps = ms.map(m => m.predict(h)); return ps[0].map((_, k) => (ps[0][k] * 0.4 + ps[1][k] * 0.4 + ps[2][k] * 0.2)); }
  };
}
export const MODELS = {
  HW: { name: 'Holt-Winters', note: 'Level + damped trend + weekly seasonality, tuned by grid search', fit: fitHW },
  WD: { name: 'Weekday profile', note: 'Recent 28-day level × learned weekday shape', fit: fitWD },
  SN: { name: 'Seasonal naive', note: 'Repeats the last three same-weekdays', fit: fitSN },
  ENS: { name: 'Ensemble', note: '40% Holt-Winters + 40% weekday + 20% seasonal-naive', fit: fitEns },
};

function backtest(y, fit, folds = 4, hz = 14) {
  const n = y.length; let abs = 0, act = 0, bias = 0; const errs = [];
  for (let f = folds; f >= 1; f--) {
    const o = n - hz * f;
    const p = fit(y.slice(0, o)).predict(hz);
    for (let k = 0; k < hz; k++) { const e = y[o + k] - p[k]; abs += Math.abs(e); act += y[o + k]; bias += e; errs.push(e); }
  }
  return { wape: act > 0 ? abs / act : 0, bias: act > 0 ? bias / act : 0, sd: std(errs) };
}
function estUplift(y, flags, kind) {
  const n = y.length, ratios = [];
  let i = 0;
  while (i < n) {
    if (flags[i] === kind) {
      let j = i; while (j < n && flags[j] === kind) j++;
      const inW = mean(y.slice(i, j));
      const ref = [];
      for (let k = Math.max(0, i - 21); k < i; k++) if (!flags[k]) ref.push(y[k]);
      for (let k = j; k < Math.min(n, j + 21); k++) if (!flags[k]) ref.push(y[k]);
      if (ref.length >= 7 && mean(ref) > 0) ratios.push(inW / mean(ref));
      i = j;
    } else i++;
  }
  return ratios.length ? clamp(mean(ratios), 1, 4) : null;
}

/** y: daily history, flags: Uint8Array(n+H) 0 none / 1 promo / 2 mega-event */
export function runForecast(y, flags) {
  const n = y.length;
  const upP = estUplift(y, flags, 1) ?? 1.25;
  const upM = estUplift(y, flags, 2) ?? 1.5;
  const up = k => (k === 2 ? upM : k === 1 ? upP : 1);
  const yc = y.map((v, i) => v / up(flags[i]));
  const res = Object.keys(MODELS).map(id => ({ id, name: MODELS[id].name, ...backtest(yc, MODELS[id].fit) }));
  const best = res.reduce((a, b) => (b.wape < a.wape ? b : a));
  const sn = res.find(r => r.id === 'SN');
  const model = MODELS[best.id].fit(yc);
  const base = model.predict(H);
  const floor = 0.25 * Math.sqrt(Math.max(mean(yc.slice(-28)), 0.01));
  const sigma = Math.max(best.sd, floor);
  const mult = [], fm = [], sd = [], lo = [], hi = [];
  for (let k = 0; k < H; k++) {
    const u = up(flags[n + k]); mult.push(u);
    const m = base[k] * u; fm.push(m);
    const s = sigma * Math.sqrt(u); sd.push(s);
    lo.push(Math.max(0, m - 1.2816 * s)); hi.push(m + 1.2816 * s);
  }
  // 14-day backtest overlay for the chart
  const btP = MODELS[best.id].fit(yc.slice(0, n - 14)).predict(14).map((v, k) => v * up(flags[n - 14 + k]));
  const lvl = mean(base.slice(0, 28)), p7 = mean(base.slice(0, 7)) || 1;
  const pat = base.slice(0, 7).map(v => v / p7);
  return {
    mean: fm, sd, lo, hi, base, mult, sigma, best: best.id, bestName: best.name,
    models: res, skill: sn.wape > 0 ? (sn.wape - best.wape) / sn.wape : 0,
    upP, upM, bt14: btP, wape: best.wape, bias: best.bias,
    steady: { level: lvl, pat },
    baseF: { mean: base.slice(), sd: base.map(() => sigma) }, // promo-free demand, used by the simulator
  };
}

/* ---------- inventory policy ---------- */
export function cumMean(arr, x) {
  x = Math.min(x, arr.length);
  const full = Math.floor(x); let s = 0;
  for (let i = 0; i < full; i++) s += arr[i];
  const fr = x - full;
  if (fr > 0 && full < arr.length) s += arr[full] * fr;
  return s;
}
function cumVar(sd, x) {
  x = Math.min(x, sd.length);
  const full = Math.floor(x); let s = 0;
  for (let i = 0; i < full; i++) s += sd[i] * sd[i];
  const fr = x - full;
  if (fr > 0 && full < sd.length) s += sd[full] * sd[full] * fr;
  return s;
}
/** Policy parameters for one SKU. o: {svc,L,Lsd,R,shock,hc,K} */
export function params(s, f, o) {
  const sh = 1 + (o.shock || 0);
  const mean_ = f.mean.map(v => v * sh), sd_ = f.sd.map(v => v * sh);
  const L = Math.max(1, o.L), R = Math.max(1, Math.round(o.R)), Lsd = o.Lsd;
  const muL = cumMean(mean_, L), muLR = cumMean(mean_, L + R);
  const dbar = muL / L, dbarLR = muLR / (L + R);
  const sigL = Math.sqrt(cumVar(sd_, L) + dbar * dbar * Lsd * Lsd);
  const sigLR = Math.sqrt(cumVar(sd_, L + R) + dbarLR * dbarLR * Lsd * Lsd);
  const z = invNorm(o.svc);
  const ss = z * sigL;
  const rop = muL + ss;
  const S = muLR + z * sigLR;
  const annual = mean(f.base || f.mean) * 365 * sh;
  const hCost = Math.max(0.01, o.hc * s.cost);
  const eoq = Math.sqrt((2 * annual * o.K) / hCost);
  return { svc: o.svc, L, Lsd, R, z, muL, sigL, muLR, sigLR, ss, rop, S, dbar, eoq, annual,
    trig: rop + dbar * R, mean: mean_, sd: sd_, shock: o.shock || 0, hc: o.hc, K: o.K };
}
export function projection(oh0, arrivals, mean_) {
  const out = [oh0]; let oh = oh0;
  for (let k = 0; k < mean_.length; k++) {
    for (const a of arrivals) if (a.day === k) oh += a.qty;
    oh = Math.max(0, oh - mean_[k]);
    out.push(oh);
  }
  return out;
}
export function orderQty(ip, p, s) {
  const gap = p.S - ip;
  const cands = [['Fill to S', gap], ['EOQ batch', p.eoq], ['MOQ', s.moq]];
  let top = cands[0];
  for (const c of cands) if (c[1] > top[1]) top = c;
  return { qty: ceilPack(Math.max(gap, p.eoq, s.moq), s.pack), reason: top[0] };
}
export function decide(s, f, p) {
  const IP = s.onHand + s.onOrder;
  const arr0 = s.onOrder > 0 ? [{ day: Math.max(0, Math.ceil(s.eta || 0)), qty: s.onOrder }] : [];
  const projNo = projection(s.onHand, arr0, p.mean);
  let dayOut = null;
  for (let k = 1; k < projNo.length; k++) if (projNo[k] <= 0.01) { dayOut = k; break; }
  const d14 = mean(p.mean.slice(0, 14)) || 0.01;
  let cover;
  { let c = 0; cover = null;
    for (let k = 0; k < p.mean.length; k++) { if (c + p.mean[k] >= s.onHand) { cover = k + (s.onHand - c) / Math.max(p.mean[k], 0.01); break; } c += p.mean[k]; }
    if (cover == null) cover = p.mean.length + (s.onHand - c) / d14; }
  const orderNow = IP <= p.trig;
  let qty = 0, reason = '';
  if (orderNow) { const q = orderQty(IP, p, s); qty = q.qty; reason = q.reason; }
  const arr1 = arr0.concat(qty > 0 ? [{ day: Math.ceil(p.L), qty }] : []);
  const projAct = projection(s.onHand, arr1, p.mean);
  const kk = (IP - p.muLR) / Math.max(p.sigLR, 1e-6);
  const expUnits = p.sigLR * (phi(kk) - kk * (1 - Phi(kk)));
  const margin = s.price - s.cost;
  const risk = 1 - Phi((IP - p.muL) / Math.max(p.sigL, 1e-6));
  let status = 'ok';
  const overBand = p.S + Math.max(p.eoq, d14 * 21);
  if (s.onHand <= 0 || (dayOut != null && dayOut < p.L)) status = 'crit';
  else if (orderNow) status = 'order';
  else if (IP > overBand) status = 'over';
  const excessUnits = Math.max(0, IP - p.S);
  return {
    IP, orderNow, qty, reason, cover, dayOut, risk, status,
    expUnits, exposure: expUnits * margin, margin,
    excessUnits, excessValue: excessUnits * s.cost,
    poValue: qty * s.cost, projNo, projAct, d14,
    shortGap: Math.max(0, p.muL - IP),
  };
}

/* ---------- Monte-Carlo simulation of an (R, s, S) policy ---------- */
export function simConfig(s, f, p) {
  return {
    level: f.steady.level, pat: f.steady.pat, sd: f.sigma, shock: p.shock,
    L: p.L, Lsd: p.Lsd, R: Math.max(1, Math.round(p.R)), trig: p.trig, S: p.S, eoq: p.eoq,
    moq: s.moq, pack: s.pack, cost: s.cost, price: s.price, hc: p.hc, K: p.K, oh0: Math.ceil(p.S),
  };
}
export function simulate(c, runs = 40, seed = 1) {
  const rnd = mulberry32(seed), T = 365, W = 60;
  const agg = { fill: 0, lostU: 0, orders: 0, inv: 0, soDays: 0, dem: 0 };
  let traj = null;
  for (let r = 0; r < runs; r++) {
    let oh = c.oh0, dem = 0, lost = 0, invS = 0, soDays = 0, orders = 0;
    const pipe = [], rec = r === 0 ? { oh: [], ord: [] } : null;
    for (let t = 0; t < T + W; t++) {
      for (let j = pipe.length - 1; j >= 0; j--) if (pipe[j].t <= t) { oh += pipe[j].q; pipe.splice(j, 1); }
      const mu = c.level * c.pat[t % 7] * (1 + c.shock);
      const d = Math.max(0, Math.round(mu + c.sd * (1 + c.shock) * gauss(rnd)));
      const fl = Math.min(oh, d);
      if (t >= W) { dem += d; lost += d - fl; if (d > oh) soDays++; }
      oh -= fl;
      if (t % c.R === 0) {
        let ip = oh; for (const q of pipe) ip += q.q;
        if (ip <= c.trig) {
          const q = ceilPack(Math.max(c.S - ip, c.eoq, c.moq), c.pack);
          const lt = Math.max(1, Math.round(c.L + c.Lsd * gauss(rnd)));
          pipe.push({ t: t + lt, q });
          if (t >= W) { orders++; if (rec) rec.ord.push(t - W); }
        }
      }
      if (t >= W) { invS += oh; if (rec) rec.oh.push(oh); }
    }
    agg.dem += dem; agg.lostU += lost; agg.orders += orders; agg.inv += invS / T; agg.soDays += soDays;
    if (rec) traj = rec;
  }
  const inv = agg.inv / runs, orders = agg.orders / runs, lostU = agg.lostU / runs;
  const holding = inv * c.cost * c.hc, ordering = orders * c.K, lostM = lostU * (c.price - c.cost);
  return {
    fill: agg.dem > 0 ? 1 - agg.lostU / agg.dem : 1, avgInv: inv, invValue: inv * c.cost, orders, lostU,
    soDays: agg.soDays / runs, holding, ordering, lostM, total: holding + ordering + lostM, traj,
  };
}
