// Quartermaster demo world: a mid-size e-commerce warehouse, 36 SKUs, 18 months of daily sales.
import { mulberry32, gauss, H } from './engine.js';

export const CATS = {
  AUD: { name: 'Audio', color: '#5ec8ff', amp: 0.10, peak: 320, mega: 2.4, imp: true },
  KIT: { name: 'Kitchen', color: '#ff9d5c', amp: 0.22, peak: 335, mega: 1.9, imp: false },
  FIT: { name: 'Fitness', color: '#c6f24e', amp: 0.30, peak: 15, mega: 1.5, imp: false },
  HOM: { name: 'Home', color: '#c28bff', amp: 0.12, peak: 330, mega: 1.8, imp: true },
  DSK: { name: 'Desk & Office', color: '#2fd39a', amp: 0.14, peak: 200, mega: 1.6, imp: false },
  PET: { name: 'Pets', color: '#ff7aa8', amp: 0.05, peak: 90, mega: 1.35, imp: false },
};
export const SUPPLIERS = {
  AUD: ['Sonar Works Shenzhen', 'Lumio Acoustics Co.'],
  KIT: ['Tandoor Tech Mfg', 'Hearth & Co Imports'],
  FIT: ['Ironclad Fitness', 'FlexForm Industries'],
  HOM: ['Gridline Home Ltd', 'Nest Lite Traders'],
  DSK: ['Deskcraft Pvt Ltd', 'PaperPeak Supplies'],
  PET: ['Wagtail Supplies', 'Purrfect Imports'],
};
// code, name, cat, base/day, cost, price, leadtime, lt sd, moq, pack, growth/yr
const DEFS = [
  ['AUD-01', 'TWS Earbuds Pro', 'AUD', 46, 780, 1799, 21, 4, 200, 20, 0.12],
  ['AUD-02', 'Neckband BT Lite', 'AUD', 30, 310, 799, 18, 3, 300, 30, -0.05],
  ['AUD-03', 'Soundbar 2.1 Channel', 'AUD', 9, 3100, 6499, 24, 5, 40, 4, 0.08],
  ['AUD-04', 'Party Speaker 40W', 'AUD', 7, 2400, 4999, 24, 5, 40, 4, 0.18],
  ['AUD-05', 'Studio Headphones', 'AUD', 11, 1500, 3299, 21, 4, 60, 6, 0.04],
  ['AUD-06', 'Lavalier Mic Duo', 'AUD', 14, 420, 1199, 18, 3, 100, 10, 0.25],
  ['KIT-01', 'Air Fryer 4L', 'KIT', 12, 2100, 4499, 9, 2, 24, 4, 0.30],
  ['KIT-02', 'Mixer Grinder 750W', 'KIT', 8, 1700, 3499, 8, 2, 24, 4, 0.02],
  ['KIT-03', 'Induction Cooktop', 'KIT', 10, 1250, 2599, 8, 2, 24, 4, 0.06],
  ['KIT-04', 'Electric Kettle 1.5L', 'KIT', 26, 520, 1099, 7, 1.5, 60, 12, 0.00],
  ['KIT-05', 'Cast Iron Tawa', 'KIT', 18, 480, 1099, 10, 2, 48, 6, 0.15],
  ['KIT-06', 'Glass Lunch Box Set', 'KIT', 34, 260, 699, 7, 1.5, 96, 12, -0.08],
  ['FIT-01', 'Yoga Mat 6mm', 'FIT', 40, 190, 599, 6, 1.5, 120, 20, 0.05],
  ['FIT-02', 'Adjustable Dumbbell 20kg', 'FIT', 6, 2700, 5499, 14, 3, 20, 2, 0.22],
  ['FIT-03', 'Resistance Band Set', 'FIT', 38, 110, 399, 6, 1.5, 200, 25, 0.00],
  ['FIT-04', 'Smart Skipping Rope', 'FIT', 22, 260, 749, 12, 3, 100, 10, 0.35],
  ['FIT-05', 'Protein Shaker 700ml', 'FIT', 52, 70, 249, 5, 1, 300, 50, -0.03],
  ['FIT-06', 'Foam Roller', 'FIT', 16, 330, 899, 8, 2, 60, 6, 0.10],
  ['HOM-01', 'LED Strip 10m', 'HOM', 44, 160, 549, 20, 4, 300, 25, 0.07],
  ['HOM-02', 'Smart Plug WiFi', 'HOM', 36, 240, 699, 19, 4, 200, 20, 0.28],
  ['HOM-03', 'Aroma Diffuser', 'HOM', 15, 410, 1099, 17, 3, 80, 8, 0.12],
  ['HOM-04', 'Blackout Curtain Pair', 'HOM', 13, 520, 1399, 12, 3, 60, 6, -0.02],
  ['HOM-05', 'Robot Vacuum', 'HOM', 4, 6800, 13999, 28, 6, 12, 2, 0.40],
  ['HOM-06', 'Table Fan 400mm', 'HOM', 9, 980, 1999, 10, 2, 40, 4, 0.03],
  ['DSK-01', 'Laptop Stand Aluminium', 'DSK', 28, 320, 999, 9, 2, 100, 10, 0.06],
  ['DSK-02', 'Mechanical Keyboard', 'DSK', 14, 1450, 3199, 14, 3, 40, 4, 0.20],
  ['DSK-03', 'Wireless Mouse', 'DSK', 48, 220, 649, 12, 2.5, 200, 20, 0.00],
  ['DSK-04', 'Desk Organiser Set', 'DSK', 24, 140, 499, 7, 1.5, 100, 10, 0.04],
  ['DSK-05', 'A5 Notebook ×5', 'DSK', 60, 90, 349, 5, 1, 400, 50, -0.04],
  ['DSK-06', 'Monitor Light Bar', 'DSK', 11, 880, 2199, 15, 3, 40, 4, 0.30],
  ['PET-01', 'Dog Treats Chicken 500g', 'PET', 32, 190, 449, 6, 1.5, 120, 24, 0.09],
  ['PET-02', 'Cat Litter 10kg', 'PET', 21, 380, 849, 6, 1.5, 60, 6, 0.04],
  ['PET-03', 'Reflective Dog Leash', 'PET', 17, 140, 449, 8, 2, 100, 20, 0.00],
  ['PET-04', 'Cat Scratcher Post', 'PET', 8, 520, 1299, 10, 2, 40, 4, 0.14],
  ['PET-05', 'Pet Water Fountain', 'PET', 7, 950, 2199, 16, 3, 30, 3, 0.32],
  ['PET-06', 'Orthopedic Pet Bed', 'PET', 5, 1250, 2799, 14, 3, 20, 2, 0.06],
];
// seasonality overrides: [amp, peak day-of-year]
const SEAS = { 'HOM-06': [0.55, 130], 'KIT-01': [0.30, 340], 'HOM-05': [0.2, 300], 'FIT-02': [0.45, 12], 'DSK-05': [0.4, 170], 'AUD-04': [0.30, 350] };

// Sale events that repeat every year. Dates are [month, day] (1-based), inclusive.
export const MEGA = [
  { name: 'Republic Day Sale', from: [1, 22], to: [1, 26] },
  { name: 'Summer Sale', from: [5, 10], to: [5, 16] },
  { name: 'Independence Day Sale', from: [8, 8], to: [8, 15] },
  { name: 'Festive Season Sale', from: [10, 14], to: [11, 6] },
  { name: 'Black Friday', from: [11, 25], to: [11, 29] },
  { name: 'Year-End Sale', from: [12, 26], to: [12, 31] },
];
export function megaOn(d) {
  const m = d.getUTCMonth() + 1, day = d.getUTCDate(), v = m * 100 + day;
  for (const e of MEGA) if (v >= e.from[0] * 100 + e.from[1] && v <= e.to[0] * 100 + e.to[1]) return e;
  return null;
}
export const DAY = 86400000;
export function todayUTC() { const n = new Date(); return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())); }
export const addDays = (d, i) => new Date(d.getTime() + i * DAY);
export const isoDate = d => d.toISOString().slice(0, 10);

const WEEK = [1.10, 0.96, 0.94, 0.95, 1.00, 1.04, 1.12]; // Sun..Sat

export function buildDataset(seed = 2026, n = 540, today = todayUTC()) {
  const start = addDays(today, -n);
  const total = n + H;
  const dates = []; for (let i = 0; i < total; i++) dates.push(addDays(start, i));
  const skus = DEFS.map((d, idx) => {
    const [code, name, cat, base, cost, price, lt, ltSd, moq, pack, growth] = d;
    const rnd = mulberry32(seed * 1009 + idx * 7919 + 13);
    const c = CATS[cat];
    const [amp, peak] = SEAS[code] || [c.amp * (0.7 + rnd() * 0.6), c.peak];
    const megaUp = c.mega * (0.85 + rnd() * 0.3), promoUp = 1.3 + rnd() * 0.7, cv = 0.10 + rnd() * 0.14;
    const flags = new Uint8Array(total);
    const promos = [];
    // SKU-specific promos: history + a possible planned one in the near future
    let guard = 0;
    while (promos.length < 3 && guard++ < 50) {
      const a = 25 + Math.floor(rnd() * (n - 60)), len = 4 + Math.floor(rnd() * 5);
      if (promos.some(p => Math.abs(p.a - a) < 40)) continue;
      promos.push({ a, b: a + len - 1 });
    }
    if (rnd() < 0.45) { const a = n + 3 + Math.floor(rnd() * 25); promos.push({ a, b: a + 4 + Math.floor(rnd() * 3) }); }
    for (const p of promos) for (let i = p.a; i <= p.b && i < total; i++) flags[i] = 1;
    for (let i = 0; i < total; i++) if (megaOn(dates[i])) flags[i] = 2;
    const y = new Array(n);
    for (let i = 0; i < n; i++) {
      const dt = dates[i], dow = dt.getUTCDay();
      const doy = Math.floor((dt - Date.UTC(dt.getUTCFullYear(), 0, 0)) / DAY);
      const seas = 1 + amp * Math.cos(2 * Math.PI * (doy - peak) / 365);
      const trend = 1 + growth * (i - n) / 365;
      const mult = flags[i] === 2 ? megaUp : flags[i] === 1 ? promoUp : 1;
      const mu = base * seas * trend * WEEK[dow] * mult;
      let v = mu + (Math.sqrt(mu) * 0.9 + mu * cv) * gauss(rnd);
      if (rnd() < 0.004) v *= 2.2; // random viral blip
      y[i] = Math.max(0, Math.round(v));
    }
    const sups = SUPPLIERS[cat];
    return {
      code, name, cat, cost, price, lt, ltSd, moq, pack, y, flags, promos,
      supplier: sups[idx % 2], onHand: 0, onOrder: 0, eta: 0,
    };
  });
  const up = upcomingMega(dates, n);
  return { seed, start, today, n, dates, skus, upcoming: up };
}
function upcomingMega(dates, n) {
  for (let i = n; i < dates.length; i++) {
    const e = megaOn(dates[i]);
    if (e) { let j = i; while (j + 1 < dates.length && megaOn(dates[j + 1]) === e) j++; return { name: e.name, a: i - n, b: j - n }; }
  }
  return null;
}

/** Deterministic stock position for a SKU, given its forecast. */
export function stockFor(s, f, seed, idx) {
  const rnd = mulberry32(seed * 31 + idx * 104729 + 7);
  const dbar = Math.max(0.2, f.mean.slice(0, 14).reduce((a, b) => a + b, 0) / 14);
  const L = s.lt, R = 7, u = rnd();
  let oh, hasPO = rnd() < 0.35;
  if (u < 0.20) { oh = dbar * L * (0.12 + rnd() * 0.5); }
  else if (u < 0.46) { oh = dbar * (L * (0.95 + rnd() * 0.4) + R * (0.2 + rnd() * 0.6)); }
  else if (u < 0.84) { oh = dbar * (L + R) * (1.2 + rnd() * 0.6); }
  else { oh = dbar * (95 + rnd() * 95); hasPO = false; }
  s.onHand = Math.max(0, Math.round(oh));
  if (hasPO) {
    const q = dbar * L * (0.5 + rnd() * 0.6);
    s.onOrder = Math.max(s.pack, Math.ceil(q / s.pack) * s.pack);
    s.eta = Math.ceil(L * (0.2 + rnd() * 0.6));
  } else { s.onOrder = 0; s.eta = 0; }
}

/** Parse "date,sku,units" CSV. Returns {rows, bad}. */
export function parseCSV(text) {
  const rows = []; let bad = 0;
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim(); if (!t) continue;
    const p = t.split(/[,;\t]/).map(x => x.trim().replace(/^"|"$/g, ''));
    if (p.length < 3) { bad++; continue; }
    const d = new Date(p[0] + 'T00:00:00Z'), u = Number(p[2]);
    if (isNaN(d) || !isFinite(u)) { if (!/date/i.test(p[0])) bad++; continue; }
    rows.push({ date: d, code: p[1], units: Math.max(0, Math.round(u)) });
  }
  return { rows, bad };
}
