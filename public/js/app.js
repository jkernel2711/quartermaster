import * as E from './engine.js';
import { buildDataset, CATS, MEGA, megaOn, addDays, isoDate, todayUTC, stockFor, parseCSV, DAY } from './data.js';
import { lineChart, donutSVG, sparkSVG, scatter, compact } from './charts.js';

/* ---------- tiny utils ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = {
  get(k, d) { try { const v = localStorage.getItem('qm:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('qm:' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const inr = v => {
  const a = Math.abs(v), s = v < 0 ? '-' : '';
  if (a >= 1e7) return s + '₹' + (a / 1e7).toFixed(2) + 'Cr';
  if (a >= 1e5) return s + '₹' + (a / 1e5).toFixed(1) + 'L';
  if (a >= 1e4) return s + '₹' + (a / 1e3).toFixed(0) + 'k';
  return s + '₹' + Math.round(a).toLocaleString('en-IN');
};
const inrFull = v => '₹' + Math.round(v).toLocaleString('en-IN');
const n0 = v => Math.round(v).toLocaleString('en-IN');
const pct = (v, d = 1) => (v * 100).toFixed(d) + '%';
const fd = (d, long) => d.toLocaleDateString('en-GB', { weekday: long ? 'short' : undefined, day: 'numeric', month: 'short', timeZone: 'UTC' });
const ST = { crit: 'Running out', order: 'Reorder now', ok: 'Healthy', over: 'Too much' };
const chip = s => `<span class="chip ${s}">${ST[s]}</span>`;
const SVC = { A: 0.98, B: 0.95, C: 0.92 };
const DEF_SCEN = { shock: 0, ltDelay: 0, svc: null, review: 7 };
const ICO = {
  cockpit: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  lab: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  sim: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3"/><path d="M8 15h8"/>',
  orders: '<path d="M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10"/>',
  portfolio: '<path d="M12 3a9 9 0 1 0 9 9h-9V3z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',
  data: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  down: '<path d="M12 3v12m0 0l-4-4m4 4l4-4M4 21h16"/>',
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.7 12.4a1 1 0 0 0 1 .8h9.2a1 1 0 0 0 1-.8L21 7H6"/>',
};
const ico = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICO[n]}</svg>`;
function download(name, text, type = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
let toastT;
function toast(msg) {
  const box = $('#toasts'), t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg; box.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

/* ---------- state ---------- */
const S = {
  view: LS.get('view', 'cockpit'), theme: LS.get('theme2', 'light'), seed: LS.get('seed', 2026),
  scen: { ...DEF_SCEN }, settings: LS.get('settings', { holdPct: 0.22, orderCost: 600 }),
  overrides: LS.get('ov', {}), cart: LS.get('cart', {}), placed: LS.get('placed', []),
  sel: LS.get('sel', null), flt: { st: 'all', cat: 'all', q: '' }, hist: 90,
  sim: { code: null, svc: 0.95, review: 7, ltDelta: 0, shock: 0, runs: 40 },
  data: null, fc: [], rows: [], base: [], by: new Map(), anim: true,
  health: { ml: false, llm: false },
  ai: { tab: 'ask', msgs: [], busy: false, asking: false, ml: null, anom: null, hist: null, explain: {} },
};
let REMOTE = false; // true when the Python smart layer (SQLite) is reachable
const remote = (k, v) => { if (REMOTE) fetch('/api/kv/' + k, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: v }) }).catch(() => {}); };
const save = () => { LS.set('ov', S.overrides); LS.set('cart', S.cart); LS.set('placed', S.placed); LS.set('settings', S.settings); LS.set('sel', S.sel); LS.set('view', S.view);
  remote('ov', S.overrides); remote('cart', S.cart); remote('placed', S.placed); remote('settings', S.settings); };

/* ---------- build / derive ---------- */
function build() {
  S.data = buildDataset(S.seed);
  S.fc = S.data.skus.map(s => E.runForecast(s.y, s.flags));
  classify();
  S.data.skus.forEach((s, i) => stockFor(s, S.fc[i], S.seed, i));
  applyPlaced();
  derive();
  if (!S.sel || !S.by.has(S.sel)) S.sel = (S.rows.find(r => r.d.status === 'crit') || S.rows[0]).s.code;
  if (!S.sim.code || !S.by.has(S.sim.code)) S.sim.code = S.sel;
}
function classify() {
  const sk = S.data.skus;
  sk.forEach(s => { s.rev = s.y.slice(-365).reduce((a, b) => a + b, 0) * s.price; });
  const tot = sk.reduce((a, s) => a + s.rev, 0);
  let cum = 0;
  [...sk].sort((a, b) => b.rev - a.rev).forEach(s => { s.share = s.rev / tot; cum += s.share; s.abc = cum - s.share < 0.55 ? 'A' : cum - s.share < 0.85 ? 'B' : 'C'; });
  sk.forEach((s, idx) => {
    const f = S.fc[idx], up = i => (s.flags[i] === 2 ? f.upM : s.flags[i] === 1 ? f.upP : 1); // judge predictability on promo-free demand
    const wk = []; for (let i = s.y.length - 52 * 7; i < s.y.length; i += 7) { let t = 0; for (let j = i; j < i + 7; j++) t += s.y[j] / up(j); wk.push(t); }
    const cv = E.std(wk) / (E.mean(wk) || 1);
    s.cv = cv; s.xyz = cv < 0.25 ? 'X' : cv < 0.4 ? 'Y' : 'Z';
  });
}
function applyPlaced() {
  const today = isoDate(S.data.today), keep = [];
  for (const p of S.placed) {
    const s = S.data.skus.find(x => x.code === p.code); if (!s) continue;
    const el = Math.round((new Date(today) - new Date(p.date)) / DAY);
    if (el < p.lt) { s.onOrder += p.qty; s.eta = Math.max(s.eta, p.lt - el); keep.push(p); }
  }
  S.placed = keep;
}
function computeRows(scen) {
  return S.data.skus.map((s, i) => {
    const f = S.fc[i];
    const svc = S.overrides[s.code] ?? scen.svc ?? SVC[s.abc];
    const p = E.params(s, f, { svc, L: s.lt + scen.ltDelay, Lsd: s.ltSd, R: scen.review, shock: scen.shock, hc: S.settings.holdPct, K: S.settings.orderCost });
    return { s, f, p, d: E.decide(s, f, p), i };
  });
}
function derive() {
  S.base = computeRows(DEF_SCEN);
  S.rows = computeRows(S.scen);
  S.by = new Map(S.rows.map(r => [r.s.code, r]));
}
function totals(rows) {
  let inv = 0, po = 0, lines = 0, exp = 0, over = 0, wU = 0, wS = 0, crit = 0, ord = 0, overN = 0;
  for (const r of rows) {
    inv += r.s.onHand * r.s.cost; if (r.d.qty > 0) { po += r.d.poValue; lines++; }
    exp += r.d.exposure; wU += r.p.muLR * r.s.price; wS += r.d.expUnits * r.s.price;
    if (r.d.status === 'over') { over += r.d.excessValue; overN++; } if (r.d.status === 'crit') crit++; if (r.d.status === 'order') ord++;
  }
  return { inv, po, lines, exp, over, overN, carry: over * S.settings.holdPct, fill: 1 - wS / (wU || 1), crit, ord };
}
const dateAt = i => addDays(S.data.start, i);
const todayD = () => S.data.today;

/* ---------- shell ---------- */
const VIEWS = {
  cockpit: { label: 'Today', title: 'Today', ico: 'cockpit' },
  lab: { label: 'Products', title: 'Products', ico: 'lab' },
  orders: { label: 'Orders', title: 'Orders', ico: 'orders' },
  ai: { label: 'Ask AI', title: 'Ask AI', ico: 'spark' },
  sim: { label: 'What-if lab', title: 'What-if lab', ico: 'sim', sub: 1 },
  portfolio: { label: 'Portfolio', title: 'Portfolio', ico: 'portfolio', sub: 1 },
  data: { label: 'Data & settings', title: 'Data & settings', ico: 'data', sub: 1 },
};
function paintRail() {
  const T = totals(S.rows), cartN = Object.keys(S.cart).length;
  const btn = ([k, v]) => {
    let b = '';
    if (k === 'cockpit' && T.crit) b = `<span class="badge">${T.crit}</span>`;
    if (k === 'orders' && cartN) b = `<span class="badge soft">${cartN}</span>`;
    return `<button class="nav ${v.sub ? 'sub' : ''} ${S.view === k ? 'on' : ''}" data-act="nav" data-v="${k}">${ico(v.ico)}<span>${v.label}</span>${b}</button>`;
  };
  const ents = Object.entries(VIEWS);
  $('#nav').innerHTML = ents.filter(e => !e[1].sub).map(btn).join('') + '<div class="nav-sep">More</div>' + ents.filter(e => e[1].sub).map(btn).join('');
  const sc = S.scen, active = sc.shock || sc.ltDelay || sc.svc || sc.review !== 7;
  $('#scen-btn').className = 'btn ' + (active ? 'scen-on' : '');
  $('#scen-btn').innerHTML = `${ico('sliders')}<span>${active ? 'What-if is on' : 'What-if'}</span>`;
  $('#cart-pill').innerHTML = cartN ? `${ico('cart')}<span class="pill-n">${cartN}</span>` : `${ico('cart')}`;
  $('#theme-btn').innerHTML = ico('sun');
  $('#today').textContent = fd(todayD(), true) + ' · ' + S.data.skus.length + ' products';
  const sm = $('#smart'), on = S.health.ml;
  sm.className = 'smart ' + (S.ai.busy ? 'busy' : on ? 'on' : '');
  sm.innerHTML = `<i></i><div><b>${S.ai.busy ? 'Training smart model…' : on ? 'Smart mode on' : 'Classic mode'}</b>${on ? (S.health.llm ? 'ML forecasts + local AI' : 'ML on · AI chat asleep') : 'Add Python for ML + AI'}</div>`;
}
function go(v) {
  S.view = v; save(); S.anim = true; render();
  window.scrollTo({ top: 0 });
}
function render() {
  paintRail();
  const v = VIEWS[S.view];
  $('#title').textContent = v.title;
  const fn = { cockpit: vCockpit, lab: vLab, sim: vSim, orders: vOrders, portfolio: vPortfolio, data: vData, ai: vAI }[S.view];
  const out = fn();
  $('#view').innerHTML = `<div class="fade">${out.html}</div>`;
  out.after && out.after();
  if (S.anim) { animateCounts(); S.anim = false; }
}
function animateCounts() {
  const F = { inr, n0, pct: v => pct(v, 1), int: n0 };
  $$('[data-count]').forEach(el => {
    const to = parseFloat(el.dataset.count), f = F[el.dataset.fmt] || n0, t0 = performance.now();
    const step = t => { const k = Math.max(0, Math.min(1, (t - t0) / 650)), e = 1 - Math.pow(1 - k, 3); el.textContent = f(to * e); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}
const kpi = (label, val, fmt, sub, cls = '') => `<div class="card kpi ${cls}"><div class="k-l">${label}</div><div class="k-v" data-count="${val}" data-fmt="${fmt}">${fmt === 'inr' ? inr(val) : fmt === 'pct' ? pct(val) : n0(val)}</div><div class="k-s">${sub}</div></div>`;

/* ---------- Cockpit ---------- */
function eventImpact() {
  const up = S.data.upcoming; if (!up) return null;
  let short = 0, rescue = 0, need = 0, buy = 0;
  for (const r of S.rows) {
    const dem = E.cumMean(r.p.mean, up.b + 1), have = r.d.IP;
    if (dem > have * 1.02) { short++; need += dem - have; buy += (dem - have) * r.s.cost; if (r.p.L > up.a) rescue++; }
  }
  return { ...up, short, rescue, need, buy, in: up.a };
}
function insights() {
  const T = totals(S.rows), out = [];
  const crit = S.rows.filter(r => r.d.status === 'crit').sort((a, b) => b.d.exposure - a.d.exposure);
  if (crit.length) out.push(['🔥', `<b>${crit.length} product${crit.length > 1 ? 's' : ''} will run out before a new order can arrive.</b> Biggest risk: <b>${esc(crit[0].s.name)}</b> (${inr(crit[0].d.exposure)} of profit at risk, ${Math.round(crit[0].d.dayOut ?? 0)} days of stock left).`]);
  const ev = eventImpact();
  if (ev && ev.short) out.push(['📅', `<b>${esc(ev.name)} starts in ${ev.in} day${ev.in === 1 ? '' : 's'}.</b> Expected sales are higher than your stock plus incoming orders on <b>${ev.short} products</b> (${n0(ev.need)} units short, ${inr(ev.buy)} to buy). ${ev.rescue ? `For <b>${ev.rescue}</b> of them the supplier is too slow to deliver in time — consider air freight or limiting promos.` : ''}`]);
  if (T.overN) out.push(['🧊', `<b>${inr(T.over)} is tied up in ${T.overN} products with too much stock</b> — about ${inr(T.carry)} a year to keep. Pause reordering and consider a discount.`]);
  const wins = {}; S.fc.forEach(f => wins[f.bestName] = (wins[f.bestName] || 0) + 1);
  const top = Object.entries(wins).sort((a, b) => b[1] - a[1])[0];
  const wape = E.mean(S.fc.map(f => f.wape));
  out.push(['🧠', `<b>${top[0]}</b> is the most accurate forecaster for ${top[1]} of ${S.fc.length} products. On past tests, forecasts were off by about <b>${pct(wape, 0)}</b> — <b>${pct(E.mean(S.fc.map(f => f.skill)), 0)}</b> better than just repeating last week.`]);
  const bySup = {}; S.rows.forEach(r => { if (r.d.qty) bySup[r.s.supplier] = (bySup[r.s.supplier] || 0) + r.d.poValue; });
  const sup = Object.entries(bySup).sort((a, b) => b[1] - a[1])[0];
  if (sup) out.push(['🏭', `<b>${esc(sup[0])}</b> supplies ${pct(sup[1] / (T.po || 1), 0)} of today's suggested buy (${inr(sup[1])}). Put those items on one order to save on ordering costs.`]);
  return out;
}
function vCockpit() {
  const R = S.rows, T = totals(R), B = totals(S.base);
  const queue = R.filter(r => r.d.status === 'crit' || r.d.status === 'order').sort((a, b) => b.d.exposure - a.d.exposure).slice(0, 8);
  const hr = new Date().getHours(), greet = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const ev = eventImpact(), scenOn = S.scen.shock || S.scen.ltDelay || S.scen.svc || S.scen.review !== 7;
  const counts = { crit: 0, order: 0, ok: 0, over: 0 }; R.forEach(r => counts[r.d.status]++);
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const head = T.lines
    ? `${greet}. <em class="w">${plural(T.lines, 'product')}</em> ${T.lines === 1 ? 'needs' : 'need'} ordering today.`
    : T.crit ? `${greet}. Nothing to order, but <em>${plural(T.crit, 'product')}</em> may run low before deliveries arrive.`
      : `${greet}. <em class="g">Your stock looks healthy.</em>`;
  const sub = T.exp > 0 ? `Waiting could put about <b>${inr(T.exp)}</b> of profit at risk.` : 'No profit is at risk right now.';
  const html = `
  <div class="hero"><div class="t"><h2>${head}</h2><p>${sub}${scenOn ? ' <b style="color:var(--warn)">A what-if scenario is switched on.</b>' : ''}</p></div>
    <button class="btn pri big" data-act="addall" ${T.lines ? '' : 'disabled'}>${ico('cart')} ${T.lines ? `Add them all · ${inr(T.po)}` : 'All caught up'}</button></div>
  ${ev ? `<div class="callout warn" style="margin-bottom:18px">📅 <b>${esc(ev.name)}</b> starts in <b>${ev.in} day${ev.in === 1 ? '' : 's'}</b> (${fd(dateAt(S.data.n + ev.a))} – ${fd(dateAt(S.data.n + ev.b))}). ${ev.short ? `Stock for <b>${ev.short} products</b> won't cover it.` : 'You are covered.'}</div>` : ''}
  <div class="grid g4" style="margin-bottom:18px">
    ${kpi('Stock on the shelf', T.inv, 'inr', `${n0(R.reduce((a, r) => a + r.s.onHand, 0))} items at cost`)}
    ${kpi('Profit at risk', T.exp, 'inr', `${T.crit} may run out · ${T.ord} to reorder`, T.exp > 0 ? 'crit' : 'ok')}
    ${kpi('To order today', T.po, 'inr', `${plural(T.lines, 'product')}${scenOn && B.po !== T.po ? ` · was ${inr(B.po)}` : ''}`, 'warn')}
    ${kpi('Extra stock', T.over, 'inr', `${plural(T.overN, 'product')} with too much`, 'over')}
  </div>
  <div class="card" style="margin-bottom:18px"><h3>How is my stock? <span class="r">${R.length} products · ${pct(T.fill, 0)} of demand expected to be served</span></h3>
    <div class="strip">${[['crit', 'var(--crit)'], ['order', 'var(--warn)'], ['ok', 'var(--ok)'], ['over', 'var(--over)']].map(([k, c]) => `<i style="width:${counts[k] / R.length * 100}%;background:${c}"></i>`).join('')}</div>
    <div class="strip-l">${['crit', 'order', 'ok', 'over'].map(k => `<div><b>${counts[k]}</b><span><span class="dot ${k}"></span>${ST[k]}</span></div>`).join('')}</div></div>
  <div class="grid g-main">
    <div class="card"><h3>To do today <span class="r">biggest risk first · tap one to see why</span></h3>
      <div class="aq">${queue.length ? queue.map(aqRow).join('') : '<div class="empty"><div class="big">✓</div>Nothing urgent. Enjoy the quiet.</div>'}</div></div>
    <div class="grid" style="align-content:start">
      <div class="card"><h3>Sales: past & next 8 weeks <span class="r">units per day</span></h3><div id="net-chart"></div>
        <div class="mut" style="font-size:13px;margin-top:8px">${S.ai.ml ? '✨ Forecast powered by the smart model where it is more accurate. ' : ''}Shaded band = likely range.</div></div>
      <div class="card"><h3>Worth knowing</h3><div class="ins">${insights().map(i => `<div><span class="ic">${i[0]}</span><span>${i[1]}</span></div>`).join('')}</div></div>
    </div>
  </div>`;
  return { html, after: drawNet };
}
function aqRow(r) {
  const { s, d } = r, c = Math.round(d.cover), left = d.cover < 1 ? 'Under a day' : `${n0(Math.min(d.cover, 999))} day${c === 1 ? '' : 's'}`;
  return `<div class="aq-row" data-act="open" data-code="${s.code}">
    <span class="dot ${d.status}"></span>
    <div class="nm">${esc(s.name)}<small>${esc(s.supplier)}</small></div>
    <div class="hide-s"><b>${left}</b><div class="dim" style="font-size:12.5px">of stock left</div></div>
    <div class="num right"><b>${d.qty ? n0(d.qty) + ' units' : '—'}</b><div class="dim" style="font-size:12.5px">${d.qty ? inr(d.poValue) : ''}</div></div>
    <div class="right"><button class="btn sm ${S.cart[s.code] ? '' : 'pri'}" data-act="add" data-code="${s.code}" ${d.qty ? '' : 'disabled'}>${S.cart[s.code] ? 'In cart ✓' : d.qty ? 'Order' : s.onOrder ? 'On order ✓' : 'Order'}</button></div></div>`;
}
function drawNet() {
  const n = S.data.n, back = 42, X = [], act = [], fc = [], lo = [], hi = [];
  for (let k = 0; k < back + E.H; k++) {
    const gi = n - back + k; X.push(gi);
    if (k < back) { act.push(S.rows.reduce((a, r) => a + r.s.y[gi], 0)); fc.push(k === back - 1 ? act[k] : null); lo.push(null); hi.push(null); }
    else {
      act.push(null); const j = k - back;
      const m = S.rows.reduce((a, r) => a + r.f.mean[j] * (1 + S.scen.shock), 0), sd = Math.sqrt(S.rows.reduce((a, r) => a + Math.pow(r.f.sd[j], 2), 0));
      fc.push(m); lo.push(m - 1.28 * sd); hi.push(m + 1.28 * sd);
    }
  }
  const regions = []; // sale events
  let a = null;
  for (let k = 0; k < X.length; k++) {
    const e = megaOn(dateAt(X[k]));
    if (e && a == null) a = k; if ((!e || k === X.length - 1) && a != null) { regions.push({ a, b: k - (e ? 0 : 1), label: megaOn(dateAt(X[a])).name, color: 'var(--c3)' }); a = null; }
  }
  lineChart($('#net-chart'), { height: 230, x: X, xfmt: i => fd(dateAt(i)), splitAt: back - 1, yfmt: compact, regions,
    series: [{ name: 'Actual', color: 'var(--c2)', values: act, area: true }, { name: 'Forecast', color: 'var(--acc)', values: fc, fmt: v => n0(v) }], band: { lo, hi, color: 'color-mix(in srgb, var(--acc) 16%, transparent)' } });
}

/* ---------- SKU Lab ---------- */
const sortRisk = (a, b) => ({ crit: 0, order: 1, ok: 2, over: 3 }[a.d.status] - { crit: 0, order: 1, ok: 2, over: 3 }[b.d.status]) || b.d.exposure - a.d.exposure || a.d.cover - b.d.cover;
function listRows() {
  const q = S.flt.q.trim().toLowerCase();
  return S.rows.filter(r => (S.flt.st === 'all' || r.d.status === S.flt.st) && (S.flt.cat === 'all' || r.s.cat === S.flt.cat) && (!q || (r.s.name + ' ' + r.s.code + ' ' + r.s.supplier).toLowerCase().includes(q))).sort(sortRisk);
}
function paintList() {
  const rows = listRows();
  $('#sl').innerHTML = rows.map(r => `<div class="sli ${r.s.code === S.sel ? 'on' : ''}" data-act="sel" data-code="${r.s.code}"><span class="dot ${r.d.status}"></span>
    <div class="nm">${esc(r.s.name)}<small>${r.s.code} · ${r.s.abc}${r.s.xyz}</small></div><div class="cv">${r.d.cover < 1 ? '<1' : n0(Math.min(r.d.cover, 999))}d<small>cover</small></div></div>`).join('') || '<div class="empty">No SKUs match.</div>';
  $('#sl-n').textContent = rows.length + ' of ' + S.rows.length;
}
function vLab() {
  const cats = Object.entries(CATS);
  const html = `<div class="lab"><div class="card listcard"><input class="inp" id="q" placeholder="Search SKU, code, supplier…" value="${esc(S.flt.q)}">
    <div class="chips">${['all', 'crit', 'order', 'ok', 'over'].map(k => `<button class="fchip ${S.flt.st === k ? 'on' : ''}" data-act="fst" data-v="${k}">${k === 'all' ? 'All' : ST[k]}</button>`).join('')}</div>
    <select class="inp" id="catsel"><option value="all">All categories</option>${cats.map(([k, c]) => `<option value="${k}" ${S.flt.cat === k ? 'selected' : ''}>${c.name}</option>`).join('')}</select>
    <div class="mut" id="sl-n" style="font-size:12px;margin:10px 2px 6px"></div><div class="sl" id="sl"></div></div>
    <div id="detail"></div></div>`;
  return { html, after() { paintList(); paintDetail(); } };
}
function paintDetail() {
  const r = S.by.get(S.sel); if (!r) { $('#detail').innerHTML = '<div class="card empty">Pick a SKU.</div>'; return; }
  const { s } = r, ov = S.overrides[s.code];
  $('#detail').innerHTML = `
  <div class="dh"><div style="flex:1;min-width:240px"><h2>${esc(s.name)}</h2>
    <div class="meta"><span class="tag">${s.code}</span><span style="color:${CATS[s.cat].color}">● ${CATS[s.cat].name}</span><span>${esc(s.supplier)}</span><span class="tag">Class ${s.abc}${s.xyz}</span><span id="d-chip"></span></div></div>
    <div class="card" style="padding:10px 14px;min-width:300px"><div class="rng" style="margin:0"><label><span>Service target ${ov ? '<span class="chip over" style="margin-left:6px">override</span>' : '<span class="dim">(auto · class ' + s.abc + ')</span>'}</span><b id="svc-v"></b></label>
      <input type="range" id="svc" min="800" max="999" step="1"><div style="display:flex;justify-content:space-between"><span class="dim" style="font-size:11px">80%</span>${ov ? '<button class="btn sm ghost" data-act="svcreset">reset to auto</button>' : ''}<span class="dim" style="font-size:11px">99.9%</span></div></div></div></div>
  <div id="sku-dyn"></div>`;
  const sl = $('#svc'); sl.value = Math.round(r.p.svc * 1000); $('#svc-v').textContent = pct(r.p.svc);
  paintDyn();
}
function paintDyn() {
  const r = S.by.get(S.sel); if (!r || !$('#sku-dyn')) return;
  const { s, p, d, f } = r, T = todayD();
  $('#d-chip').innerHTML = chip(d.status); $('#svc-v').textContent = pct(p.svc);
  const eta = d.qty ? fd(addDays(T, Math.ceil(p.L)), true) : '';
  const decision = d.qty
    ? `<b>Order ${n0(d.qty)} units</b> (${inrFull(d.poValue)}) — ${d.reason === 'Fill to S' ? 'lifts position to the order-up-to level' : d.reason === 'EOQ batch' ? 'rounded up to the economic batch' : 'meets the supplier minimum'}. Lands about <b>${eta}</b>. ${d.status === 'crit' ? `Even so, stock runs out around day ${Math.round(d.dayOut ?? 0)} — <b>expedite</b> if possible.` : ''}`
    : `<b>No order needed.</b> Inventory position ${n0(d.IP)} is above the trigger of ${n0(p.trig)}; the next review decides.`;
  const mdl = [...f.models].sort((a, b) => a.wape - b.wape), mx = Math.max(...mdl.map(m => m.wape), 0.01);
  $('#sku-dyn').innerHTML = `
  <div class="mini">
    <div><small>On hand</small><b>${n0(s.onHand)}</b></div><div><small>On order</small><b>${n0(s.onOrder)}</b></div>
    <div><small>Cover</small><b>${d.cover < 1 ? '<1' : n0(d.cover)}d</b></div><div><small>Reorder at</small><b>${n0(p.rop)}</b></div>
    <div><small>Stock up to</small><b>${n0(p.S)}</b></div><div><small>Suggested</small><b style="color:var(--acc)">${d.qty ? n0(d.qty) : '—'}</b></div></div>
  <div class="callout" style="margin-bottom:14px">${decision} ${d.qty ? `<button class="btn sm pri" style="margin-left:10px" data-act="add" data-code="${s.code}">${S.cart[s.code] ? 'In cart ✓' : 'Add to PO'}</button>` : ''}</div>
  ${S.health.llm ? `<div style="margin:-4px 0 16px"><button class="btn sm" data-act="explain">✨ Explain in plain words</button><div id="explain" class="explain ${S.ai.explain[s.code] ? 'box' : ''}" style="margin-top:10px">${esc(S.ai.explain[s.code] || '')}</div></div>` : ''}
  <div class="card" style="margin-bottom:16px"><h3>Demand forecast <span class="r"><span class="seg">${[30, 60, 90, 180].map(v => `<button class="${S.hist === v ? 'on' : ''}" data-act="hist" data-v="${v}">${v}d</button>`).join('')}</span></span></h3>
    <div class="lg"><span><i style="background:var(--c2)"></i>Actual</span><span><i style="background:var(--acc)"></i>Forecast (${esc(f.bestName)})</span><span><i style="background:var(--c3)"></i>Backtest</span><span><i style="background:var(--band);height:8px"></i>80% range</span></div><div id="fc-chart"></div></div>
  <div class="grid g2" style="margin-bottom:16px">
    <div class="card"><h3>Stock projection <span class="r">on-hand units, next ${E.H} days</span></h3><div id="pj-chart"></div></div>
    <div class="card"><h3>Why this model <span class="r">14-day rolling backtest</span></h3>
      ${mdl.map(m => `<div class="mrow"><span>${m.name}${m.id === f.best ? ' <span class="tag" style="color:var(--acc)">picked</span>' : ''}</span><div class="bar"><i class="${m.id === f.best ? 'best' : ''}" style="width:${m.wape / mx * 100}%"></i></div><span class="num right">${pct(m.wape, 0)}</span></div>`).join('')}
      <div class="mut" style="font-size:12.5px;margin-top:8px">${esc(f.bestName)} gives <b>${pct(f.skill, 0)}</b> lower error than seasonal-naive. Learned uplifts: promo <b>×${f.upP.toFixed(2)}</b>, sale event <b>×${f.upM.toFixed(2)}</b>. Bias ${f.bias >= 0 ? '+' : ''}${pct(f.bias, 1)}.</div></div></div>
  <div class="card"><h3>The numbers behind it <span class="r">how the order size is worked out</span></h3><div class="grid g3" style="gap:24px">
    <div class="kv"><span>Lead time</span><span>${p.L.toFixed(0)}d ± ${p.Lsd}</span><span>Review period</span><span>${p.R}d</span><span>Demand in lead time</span><span>${n0(p.muL)}</span><span>σ in lead time</span><span>${p.sigL.toFixed(1)}</span></div>
    <div class="kv"><span>Service target</span><span>${pct(p.svc)} (z = ${p.z.toFixed(2)})</span><span>Safety stock</span><span>${n0(p.ss)}</span><span class="hl">Reorder point</span><span class="hl">${n0(p.rop)}</span><span class="hl">Order-up-to S</span><span class="hl">${n0(p.S)}</span></div>
    <div class="kv"><span>Inventory position</span><span>${n0(d.IP)}</span><span>Order trigger</span><span>${n0(p.trig)}</span><span>EOQ</span><span>${n0(p.eoq)}</span><span>MOQ / pack</span><span>${s.moq} / ${s.pack}</span><span>P(stock-out in LT)</span><span>${pct(d.risk, 1)}</span></div></div></div>`;
  drawFc(r); drawProj(r);
}
function drawFc(r) {
  const { f, s } = r, n = S.data.n, hist = S.hist, X = [], act = [], fc = [], lo = [], hi = [], bt = [];
  for (let k = 0; k < hist + E.H; k++) {
    const gi = n - hist + k; X.push(gi);
    if (k < hist) { act.push(s.y[gi]); fc.push(k === hist - 1 ? s.y[gi] : null); lo.push(null); hi.push(null); bt.push(gi >= n - 14 ? f.bt14[gi - (n - 14)] : null); }
    else { const j = k - hist, sh = 1 + S.scen.shock; act.push(null); fc.push(f.mean[j] * sh); lo.push(f.lo[j] * sh); hi.push(f.hi[j] * sh); bt.push(null); }
  }
  const regions = []; let a = null, kind = 0;
  for (let k = 0; k <= X.length; k++) {
    const fl = k < X.length ? s.flags[X[k]] : 0;
    if (fl !== kind) { if (kind && a != null) regions.push({ a, b: k - 1, color: kind === 2 ? 'var(--c3)' : 'var(--c4)', label: kind === 2 ? (megaOn(dateAt(X[a]))?.name || 'Sale') : 'Promo' }); kind = fl; a = fl ? k : null; }
  }
  lineChart($('#fc-chart'), { height: 290, x: X, xfmt: (i, _, l) => fd(dateAt(i), l), splitAt: hist - 1, regions,
    series: [{ name: 'Actual', color: 'var(--c2)', values: act, width: 1.6 }, { name: 'Backtest', color: 'var(--c3)', values: bt, dash: '4 3', width: 1.6 }, { name: 'Forecast', color: 'var(--acc)', values: fc, width: 2.4, fmt: v => v.toFixed(1) }],
    band: { lo, hi, color: 'color-mix(in srgb, var(--acc) 16%, transparent)' } });
}
function drawProj(r) {
  const { d, p, s } = r, X = Array.from({ length: E.H + 1 }, (_, k) => k), marks = [];
  if (s.onOrder > 0 && s.eta < E.H) marks.push({ i: Math.ceil(s.eta), v: d.projAct[Math.ceil(s.eta)], color: 'var(--c2)', label: '+' + n0(s.onOrder) });
  if (d.qty && Math.ceil(p.L) < E.H) marks.push({ i: Math.ceil(p.L), v: d.projAct[Math.ceil(p.L)], color: 'var(--acc)', label: '+' + n0(d.qty) });
  lineChart($('#pj-chart'), { height: 250, x: X, xfmt: (k, _, l) => fd(addDays(todayD(), k), l),
    hlines: [{ y: p.rop, label: 'reorder point', color: 'var(--warn)' }, { y: p.S, label: 'order-up-to', color: 'var(--ok)', dash: '2 4' }], marks,
    series: [{ name: d.qty ? 'If you do nothing' : 'Projected', color: d.qty ? 'var(--crit)' : 'var(--c2)', values: d.projNo, dash: d.qty ? '5 4' : '', width: 2 }, ...(d.qty ? [{ name: 'With suggested order', color: 'var(--acc)', values: d.projAct, width: 2.4 }] : [])] });
}

/* ---------- Simulator ---------- */
function simRun() {
  const r = S.by.get(S.sim.code), s = r.s, f = r.f, o = S.sim;
  const mk = svc => E.params(s, f.baseF, { svc, L: Math.max(1, s.lt + o.ltDelta), Lsd: s.ltSd, R: o.review, shock: o.shock, hc: S.settings.holdPct, K: S.settings.orderCost });
  const levels = [0.80, 0.85, 0.90, 0.925, 0.95, 0.96, 0.97, 0.98, 0.985, 0.99, 0.995, 0.999];
  const sweep = levels.map(l => E.simulate(E.simConfig(s, f, mk(l)), o.runs, 11));
  const cur = E.simulate(E.simConfig(s, f, mk(o.svc)), o.runs, 11);
  let bi = 0; sweep.forEach((x, i) => { if (x.total < sweep[bi].total) bi = i; });
  return { levels, sweep, cur, best: sweep[bi], bi, p: mk(o.svc), r };
}
function vSim() {
  const o = S.sim, opts = [...S.rows].sort((a, b) => b.s.rev - a.s.rev).map(r => `<option value="${r.s.code}" ${r.s.code === o.code ? 'selected' : ''}>${esc(r.s.name)} · ${r.s.code}</option>`).join('');
  const sl = (id, label, min, max, step, val) => `<div class="rng"><label>${label}<b id="${id}-v"></b></label><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"></div>`;
  const html = `<div class="grid" style="grid-template-columns:320px minmax(0,1fr);align-items:start" id="simgrid">
    <div class="card" style="position:sticky;top:70px"><h3>Test a policy</h3><select class="inp" id="sim-sku">${opts}</select>
      ${sl('sim-svc', 'Service target', 800, 999, 1, Math.round(o.svc * 1000))}${sl('sim-rev', 'Review period (days)', 1, 21, 1, o.review)}${sl('sim-lt', 'Lead-time change (days)', -5, 14, 1, o.ltDelta)}${sl('sim-shock', 'Demand level', -30, 60, 5, Math.round(o.shock * 100))}${sl('sim-runs', 'Monte-Carlo runs', 10, 200, 10, o.runs)}
      <div class="mut" style="font-size:12px;margin-top:8px">Each run replays 365 days of random demand and random supplier delays under the (R, s, S) rule, using this SKU's promo-free demand. Everything updates live.</div></div>
    <div id="sim-out"></div></div>`;
  return { html, after() { paintSim(); } };
}
function paintSim() {
  const o = S.sim, v = id => $('#' + id + '-v');
  if (!v('sim-svc')) return;
  v('sim-svc').textContent = pct(o.svc); v('sim-rev').textContent = o.review + 'd'; v('sim-lt').textContent = (o.ltDelta > 0 ? '+' : '') + o.ltDelta + 'd'; v('sim-shock').textContent = (o.shock > 0 ? '+' : '') + Math.round(o.shock * 100) + '%'; v('sim-runs').textContent = o.runs;
  const t0 = performance.now(), R = simRun(), ms = Math.round(performance.now() - t0), { cur, best, p, r } = R, s = r.s;
  const save_ = cur.total - best.total;
  $('#sim-out').innerHTML = `
  <div class="grid g5" style="grid-template-columns:repeat(4,1fr);margin-bottom:16px">
    ${[['Fill rate', pct(cur.fill, 2), `${pct(cur.fill < 0.98 ? 1 - cur.fill : 0, 1)} lost sales`], ['Avg inventory', inr(cur.invValue), `${n0(cur.avgInv)} units`], ['Stock-out days / yr', cur.soDays.toFixed(1), `${cur.orders.toFixed(0)} orders / yr`], ['Annual cost', inr(cur.total), `hold ${inr(cur.holding)} · lost ${inr(cur.lostM)}`]].map(x => `<div class="card kpi"><div class="k-l">${x[0]}</div><div class="k-v" style="font-size:24px">${x[1]}</div><div class="k-s">${x[2]}</div></div>`).join('')}</div>
  <div class="callout" style="margin-bottom:16px">Cheapest total cost is around <b>${pct(R.levels[R.bi])}</b> service (${inr(best.total)}/yr). ${Math.abs(save_) < best.total * 0.01 ? 'Your setting is already close to optimal.' : save_ > 0 ? `Your setting costs <b>${inr(save_)}/yr more</b> — ${o.svc > R.levels[R.bi] ? 'you are over-insuring' : 'stock-outs are eating margin'}.` : 'Your setting beats the grid.'} <span class="dim">(${o.runs} runs × 13 settings in ${ms} ms)</span></div>
  <div class="card" style="margin-bottom:16px"><h3>Cost vs. service level <span class="r">${esc(s.name)}</span></h3>
    <div class="lg"><span><i style="background:var(--acc)"></i>Total</span><span><i style="background:var(--c2)"></i>Holding</span><span><i style="background:var(--crit)"></i>Lost margin</span><span><i style="background:var(--c4)"></i>Ordering</span></div><div id="sw-chart"></div></div>
  <div class="card"><h3>One simulated year <span class="r">on-hand units · orders marked</span></h3><div id="tj-chart"></div></div>`;
  const X = R.levels, tr = cur.traj;
  lineChart($('#sw-chart'), { height: 270, x: X, xfmt: v => (v * 100).toFixed(v >= 0.99 ? 1 : 0) + '%', yfmt: v => inr(v).replace('₹', ''),
    series: [{ name: 'Total', color: 'var(--acc)', values: R.sweep.map(x => x.total), width: 3, fmt: inr }, { name: 'Holding', color: 'var(--c2)', values: R.sweep.map(x => x.holding), fmt: inr }, { name: 'Lost margin', color: 'var(--crit)', values: R.sweep.map(x => x.lostM), fmt: inr }, { name: 'Ordering', color: 'var(--c4)', values: R.sweep.map(x => x.ordering), fmt: inr, dash: '4 3' }],
    marks: [{ i: R.bi, v: best.total, label: 'optimum', color: 'var(--acc)' }] });
  const ordDay = new Set(tr.ord);
  lineChart($('#tj-chart'), { height: 240, x: tr.oh.map((_, i) => i), xfmt: (i, _, l) => (l ? 'Day ' : '') + i, hlines: [{ y: p.S, label: 'S', color: 'var(--ok)', dash: '2 4' }, { y: p.trig, label: 'trigger', color: 'var(--warn)' }],
    series: [{ name: 'On hand', color: 'var(--c2)', values: tr.oh, area: true, width: 1.6 }], tip: i => (ordDay.has(i) ? '<div style="color:var(--acc)">▲ order placed</div>' : '') });
}

/* ---------- Smart layer: ML forecasts, data checks, AI assistant ---------- */
const MODEL_NAMES = { HW: 'Holt-Winters', WD: 'Weekday profile', SN: 'Seasonal naive', ENS: 'Classic blend', ML: 'Smart model (XGBoost)' };
const FEAT_NAMES = { flag_up: 'Promo / sale boost', flag: 'Promo or sale day', mean28: 'Last 4 weeks of sales', mean7: 'Last week of sales', doy_sin: 'Time of year', doy_cos: 'Time of year', dow: 'Day of the week', lag7: 'Sales a week ago', lag14: 'Sales 2 weeks ago', lag21: 'Sales 3 weeks ago', lag28: 'Sales 4 weeks ago', ratio7_28: 'Recent momentum', trend: 'Longer trend' };
async function fetchJ(url, opt = {}, ms = 4000) {
  const r = await fetch(url, { ...opt, headers: { 'content-type': 'application/json', ...(opt.headers || {}) }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) { let m = 'HTTP ' + r.status; try { m = (await r.json()).detail || m; } catch { /* */ } throw new Error(m); }
  return r.json();
}
const postJ = (url, body, ms) => fetchJ(url, { method: 'POST', body: JSON.stringify(body) }, ms);
const seriesPayload = () => S.data.skus.map(s => ({ code: s.code, y: s.y, flags: Array.from(s.flags) }));

function adoptML(f, ml, s) {
  f.models = f.models.filter(m => m.id !== 'ML');
  f.models.push({ id: 'ML', name: MODEL_NAMES.ML, wape: ml.wape, bias: ml.bias, sd: ml.sd });
  f.classic = f.classic || { id: f.best, name: f.bestName, wape: f.wape };
  if (!(ml.wape < f.wape)) return false;
  const sn = f.models.find(m => m.id === 'SN'), n = s.y.length;
  const floor = 0.25 * Math.sqrt(Math.max(E.mean(s.y.slice(-28)), 0.01)), sigma = Math.max(ml.sd, floor);
  f.mean = ml.mean.slice(); f.base = ml.base.slice(); f.sigma = sigma;
  f.sd = ml.mean.map((_, k) => sigma * Math.sqrt(f.mult[k]));
  f.lo = f.mean.map((m, k) => Math.max(0, m - 1.2816 * f.sd[k])); f.hi = f.mean.map((m, k) => m + 1.2816 * f.sd[k]);
  f.best = 'ML'; f.bestName = MODEL_NAMES.ML; f.wape = ml.wape; f.bias = ml.bias; f.bt14 = ml.bt14.slice();
  f.skill = sn.wape > 0 ? (sn.wape - ml.wape) / sn.wape : 0;
  const lvl = E.mean(f.base.slice(0, 28)), p7 = E.mean(f.base.slice(0, 7)) || 1;
  f.steady = { level: lvl, pat: f.base.slice(0, 7).map(v => v / p7) };
  f.baseF = { mean: f.base.slice(), sd: f.base.map(() => sigma) };
  return true;
}
async function runML(manual) {
  if (!S.health.ml || S.ai.busy) return;
  S.ai.busy = true; paintRail();
  try {
    if (S.ai.ml) S.fc = S.data.skus.map(s => E.runForecast(s.y, s.flags)); // restore classic models before re-adopting
    const r = await postJ('/api/ml/forecast', { series: seriesPayload() }, 170000);
    const by = new Map(r.results.map(x => [x.code, x]));
    let wins = 0, ml = 0, cl = 0;
    S.data.skus.forEach((s, i) => { const m = by.get(s.code); if (!m) return; const f = S.fc[i]; if (adoptML(f, m, s)) wins++; ml += m.wape; cl += f.classic.wape; });
    const N = S.data.skus.length;
    S.ai.ml = { seconds: r.seconds, importance: r.importance, wins, N, mlWape: ml / N, classicWape: cl / N, rows: r.rows, at: Date.now() };
    derive();
    const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
    if (typing) paintRail(); else render();
    toast(`✨ Smart forecasts ready · better on ${wins} of ${N} products`);
    postJ('/api/ml/log', { skus: N, ml_wape: ml / N, js_wape: cl / N, ml_wins: wins, seconds: r.seconds }).catch(() => {});
    fetchJ('/api/ml/history').then(h => { S.ai.hist = h; if (S.view === 'ai') paintAITab(); }).catch(() => {});
    runAnom();
  } catch (e) { if (manual) toast('Smart model unavailable — using classic models'); }
  finally { S.ai.busy = false; paintRail(); }
}
async function runAnom() {
  if (!S.health.ml) return;
  try { const a = await postJ('/api/ml/anomalies', { series: seriesPayload() }, 60000); S.ai.anom = a.items; paintRail(); if (S.view === 'ai') paintAITab(); } catch { /* optional */ }
}

/* --- facts handed to the local language model (numbers only; it never invents them) --- */
function portfolioFacts() {
  const T = totals(S.rows), L = [], sc = S.scen;
  L.push(`Today is ${fd(todayD(), true)}. ${S.rows.length} products. Stock value ${inr(T.inv)}. Suggested buy today ${inr(T.po)} across ${T.lines} products. Profit at risk ${inr(T.exp)}. Extra stock ${inr(T.over)} in ${T.overN} products. Expected fill-rate ${pct(T.fill, 0)}.`);
  if (sc.shock || sc.ltDelay || sc.svc || sc.review !== 7) L.push(`An active what-if: demand ${sc.shock >= 0 ? '+' : ''}${Math.round(sc.shock * 100)}%, supplier delay +${sc.ltDelay} days.`);
  const ev = eventImpact(); if (ev) L.push(`${ev.name} starts in ${ev.in} days; ${ev.short} products are short for it (${inr(ev.buy)} to buy).`);
  const risk = [...S.rows].sort((a, b) => b.d.exposure - a.d.exposure).slice(0, 8);
  L.push('Most at-risk products:');
  risk.forEach(r => L.push(`- ${r.s.name} (${r.s.code}, ${r.s.supplier}): ${ST[r.d.status]}; on hand ${n0(r.s.onHand)}, on order ${n0(r.s.onOrder)}, ${r.d.cover < 1 ? 'under 1' : n0(r.d.cover)} days of cover, supplier lead time ${r.p.L} days; suggested order ${r.d.qty ? n0(r.d.qty) + ' units (' + inr(r.d.poValue) + ')' : 'none'}; profit at risk ${inr(r.d.exposure)}.`));
  const over = S.rows.filter(r => r.d.status === 'over').sort((a, b) => b.d.excessValue - a.d.excessValue).slice(0, 4);
  if (over.length) { L.push('Overstocked:'); over.forEach(r => L.push(`- ${r.s.name}: ${inr(r.d.excessValue)} extra, ${n0(Math.min(r.d.cover, 999))} days of cover.`)); }
  const bySup = {}; S.rows.forEach(r => { if (r.d.qty) bySup[r.s.supplier] = (bySup[r.s.supplier] || 0) + r.d.poValue; });
  const sups = Object.entries(bySup).sort((a, b) => b[1] - a[1]).slice(0, 4); if (sups.length) L.push('Suggested buy by supplier: ' + sups.map(([k, v]) => `${k} ${inr(v)}`).join(', ') + '.');
  return L.join('\n');
}
function skuFacts(r) {
  const { s, p, d, f } = r, ev = S.data.upcoming;
  return [`Product: ${s.name} (${s.code}), ${CATS[s.cat].name}, supplier ${s.supplier}. Importance class ${s.abc}${s.xyz}.`,
    `On hand ${n0(s.onHand)}, on order ${n0(s.onOrder)}${s.onOrder ? ` arriving in about ${Math.round(s.eta)} days` : ''}. Days of cover ${d.cover < 1 ? 'under 1' : n0(d.cover)}. Status: ${ST[d.status]}.`,
    `Forecast demand next 14 days: ${E.mean(f.mean.slice(0, 14)).toFixed(1)} units/day. Forecast model: ${f.bestName}, typical error ${pct(f.wape, 0)}. Promo boost learned ×${f.upP.toFixed(2)}, sale-event boost ×${f.upM.toFixed(2)}.`,
    `Supplier lead time ${p.L} days (± ${p.Lsd}). Demand expected during lead time ${n0(p.muL)} units. Service target ${pct(p.svc)}. Safety stock ${n0(p.ss)}. Reorder point ${n0(p.rop)}. Order-up-to level ${n0(p.S)}. Current inventory position ${n0(d.IP)}. Chance of stock-out before a new order arrives ${pct(d.risk, 0)}.`,
    d.qty ? `Suggested order: ${n0(d.qty)} units (${inr(d.poValue)}), driven by "${d.reason}". Minimum order ${s.moq}, pack size ${s.pack}.` : 'No order is suggested right now.',
    `Profit at risk if nothing is done: ${inr(d.exposure)}. Unit cost ${inr(s.cost)}, price ${inr(s.price)}.`,
    ev ? `Upcoming sale event: ${ev.name} in ${ev.a} days.` : ''].filter(Boolean).join('\n');
}
function localAnswer() { return insights().map(i => '• ' + i[1].replace(/<[^>]+>/g, '')).join('\n'); }

/* --- Ask AI view --- */
const SUGGEST = ['What should I order first?', 'What if my suppliers are 10 days late?', 'Which products have too much stock?', 'What if demand jumps 40%?', 'Write me a quick summary of today'];
function msgHTML(m, i) {
  if (m.role === 'me') return `<div class="msg me">${esc(m.text)}</div>`;
  if (m.busy) return `<div class="msg ai think"><span class="dotsload"><i></i><i></i><i></i></span> thinking…</div>`;
  const sc = m.scen ? scenText(m.scen) : '';
  return `<div class="msg ai">${esc(m.text)}${sc ? `<div class="act"><span>🧪 Try it: <b>${sc}</b></span><button class="btn sm pri" data-act="applyscen" data-i="${i}">Show me the impact</button></div>` : ''}${m.note ? `<div class="act dim">${esc(m.note)}</div>` : ''}</div>`;
}
function scenText(sc) {
  const bits = [];
  if (sc.shock) bits.push(`demand ${sc.shock > 0 ? '+' : ''}${Math.round(sc.shock * 100)}%`);
  if (sc.ltDelay) bits.push(`suppliers ${Math.round(sc.ltDelay)} days late`);
  if (sc.svc) bits.push(`${pct(sc.svc, 1)} service level`);
  if (sc.review && sc.review !== 7) bits.push(`review every ${Math.round(sc.review)} days`);
  return bits.join(' · ');
}
function paintMsgs() {
  const box = $('#msgs'); if (!box) return;
  box.innerHTML = S.ai.msgs.map(msgHTML).join('');
  const em = $('#ask-empty'); if (em) em.remove();
  const last = box.lastElementChild; last && last.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
async function askAI(q) {
  q = (q || '').trim(); if (!q || S.ai.asking) return;
  S.ai.asking = true; S.ai.msgs.push({ role: 'me', text: q }); S.ai.msgs.push({ role: 'ai', busy: true }); paintMsgs();
  const inp = $('#ask-in'); if (inp) inp.value = '';
  const idx = S.ai.msgs.length - 1;
  try {
    if (!S.health.llm) throw new Error('offline');
    const r = await postJ('/api/ai/ask', { question: q, facts: portfolioFacts() }, 150000);
    const sc = r.scenario || {}; // small local models over-fill this, so only trust a field when the question actually mentions it
    const talks = { shock: /demand|sales|sell|surge|jump|spike|slump|drop|viral|boom|increase|decrease|grow|fall/i, lt: /late|delay|slow|lead.?time|strike|supplier|shipping|arriv/i, svc: /service|stock-?out|99|98|97|96|95|fill/i, rev: /review|check .*every|every .*days/i };
    const clean = { shock: talks.shock.test(q) ? clamp(+sc.shock || 0, -0.4, 1) : 0, ltDelay: talks.lt.test(q) ? clamp(Math.round(+sc.ltDelay || 0), 0, 21) : 0, svc: talks.svc.test(q) && sc.svc && sc.svc >= 0.8 && sc.svc <= 0.999 ? +sc.svc : null, review: talks.rev.test(q) && sc.review >= 1 && sc.review <= 21 ? Math.round(sc.review) : 7 };
    const has = clean.shock || clean.ltDelay || clean.svc || clean.review !== 7;
    S.ai.msgs[idx] = { role: 'ai', text: r.answer || '…', scen: has ? clean : null, note: `Answered on your computer by ${r.model}` };
  } catch (e) {
    S.ai.msgs[idx] = { role: 'ai', text: (S.health.llm ? 'The local AI had trouble answering. ' : 'The AI helper is not running, so here is what the numbers say:\n\n') + localAnswer(), note: S.health.llm ? String(e.message) : 'Start Ollama to turn on the chat assistant.' };
  }
  S.ai.asking = false; paintMsgs();
}
const clamp = E.clamp;
function vAI() {
  const tabs = [['ask', '💬 Ask'], ['quality', '📈 Forecast quality'], ['data', '🔍 Data check']];
  const html = `<div class="tabs">${tabs.map(([k, l]) => `<button class="${S.ai.tab === k ? 'on' : ''}" data-act="aitab" data-v="${k}">${l}${k === 'data' && S.ai.anom && S.ai.anom.length ? ` <span class="tag">${S.ai.anom.length}</span>` : ''}</button>`).join('')}</div><div id="ai-body"></div>`;
  return { html, after: paintAITab };
}
function paintAITab() {
  const b = $('#ai-body'); if (!b) return;
  $$('.tabs button').forEach(x => x.classList.toggle('on', x.dataset.v === S.ai.tab));
  if (S.ai.tab === 'ask') {
    b.innerHTML = `${S.health.llm ? '' : `<div class="callout warn" style="margin-bottom:16px">The chat assistant is asleep — start <b>Ollama</b> and reload. You can still ask: you'll get the engine's own summary.</div>`}
      <div class="askbox"><input id="ask-in" placeholder="Ask anything… “What should I order first?”" autocomplete="off"><button class="btn pri" data-act="send">Ask ${ico('arrow')}</button></div>
      <div class="sugg">${SUGGEST.map(q => `<button data-act="suggest" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <div class="msgs" id="msgs"></div>
      ${S.ai.msgs.length ? '' : `<div class="card empty" id="ask-empty"><div class="big">✨</div>Ask in plain English. I read your live numbers, answer in a few sentences, and can test “what if” questions on your whole warehouse.<div class="dim" style="margin-top:8px;font-size:13px">Runs on your own computer — nothing leaves it.</div></div>`}`;
    paintMsgs();
  } else if (S.ai.tab === 'quality') b.innerHTML = qualityHTML();
  else b.innerHTML = dataCheckHTML();
}
function qualityHTML() {
  if (!S.health.ml) return `<div class="card empty"><div class="big">🔌</div>The smart layer is switched off. Start Quartermaster with <b>OPEN.command</b> (needs Python) to add the smart model, data checks and saved history.</div>`;
  const m = S.ai.ml;
  if (!m) return `<div class="card empty"><div class="big">⏳</div>Training the smart model on your sales history…<div class="dim" style="margin-top:6px">usually 10–20 seconds</div></div>`;
  const ids = ['ML', 'ENS', 'HW', 'WD', 'SN'], avg = id => E.mean(S.fc.map(f => (f.models.find(x => x.id === id) || { wape: 0 }).wape));
  const rows = ids.map(id => ({ id, w: avg(id), wins: S.fc.filter(f => f.best === id).length })).sort((a, b) => a.w - b.w), mx = Math.max(...rows.map(r => r.w), .01);
  const gain = m.classicWape > 0 ? (m.classicWape - E.mean(S.fc.map(f => f.wape))) / m.classicWape : 0;
  const imp = (m.importance || []).reduce((acc, x) => { const k = FEAT_NAMES[x.feature] || x.feature; acc[k] = (acc[k] || 0) + x.share; return acc; }, {});
  const impRows = Object.entries(imp).sort((a, b) => b[1] - a[1]).slice(0, 6), im = impRows[0] ? impRows[0][1] : 1;
  const h = S.ai.hist || [];
  return `<div class="hero" style="margin-bottom:18px"><div class="t"><h2>The smart model is the best choice for <em class="g">${m.wins} of ${m.N}</em> products.</h2>
      <p>Picking the best model per product cut forecast error by <b>${pct(Math.max(gain, 0), 0)}</b> compared with the classic models alone. Each model is tested on four hidden 2-week windows from your own history, and the most accurate one wins.</p></div>
      <button class="btn big" data-act="retrain" ${S.ai.busy ? 'disabled' : ''}>${S.ai.busy ? 'Training…' : '🔄 Re-train now'}</button></div>
    <div class="grid g2" style="margin-bottom:18px">
      <div class="card"><h3>Average error by model <span class="r">lower is better</span></h3>
        ${rows.map(r => `<div class="mrow"><span>${MODEL_NAMES[r.id]}${r.id === rows[0].id ? ' <span class="tag ml">most accurate</span>' : ''}</span><div class="bar"><i class="${r.id === rows[0].id ? 'best' : ''}" style="width:${r.w / mx * 100}%"></i></div><span class="num right">${pct(r.w, 0)}</span></div>`).join('')}
        <div class="mut" style="font-size:13px;margin-top:10px">Error = how far forecasts were from real sales, on average (WAPE). Won ${rows.map(r => `${MODEL_NAMES[r.id].split(' (')[0]} ${r.wins}`).join(' · ')}.</div></div>
      <div class="card"><h3>What the smart model looks at <span class="r">influence on its forecasts</span></h3>
        ${impRows.map(([k, v]) => `<div class="mrow"><span>${k}</span><div class="bar"><i class="best" style="width:${v / im * 100}%"></i></div><span class="num right">${pct(v, 0)}</span></div>`).join('')}
        <div class="mut" style="font-size:13px;margin-top:10px">Trained once across all ${m.N} products (${n0(m.rows)} product-days) in ${m.seconds}s.</div></div></div>
    <div class="card"><h3>Training history <span class="r">average error · saved on this computer</span></h3>
      ${h.length ? `<table class="t"><thead><tr><th>When</th><th class="n">Products</th><th class="n">Classic models</th><th class="n">Smart model</th><th class="n">Smart wins</th></tr></thead><tbody>${[...h].reverse().slice(0, 8).map(x => `<tr><td>${new Date(x.ts * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td><td class="n">${x.skus}</td><td class="n">${pct(x.js_wape, 1)}</td><td class="n">${pct(x.ml_wape, 1)}</td><td class="n">${x.ml_wins}</td></tr>`).join('')}</tbody></table>` : '<div class="mut">History appears after the first training run.</div>'}</div>`;
}
function dataCheckHTML() {
  if (!S.health.ml) return `<div class="card empty"><div class="big">🔌</div>Data checks need the smart layer. Start with <b>OPEN.command</b> (needs Python).</div>`;
  const a = S.ai.anom;
  if (!a) return `<div class="card empty"><div class="big">⏳</div>Scanning your sales history…</div>`;
  if (!a.length) return `<div class="card empty"><div class="big">✓</div>Your sales data looks clean — no strange spikes, dips or gaps in the last 4 months.</div>`;
  const label = x => x.kind.startsWith('gap') ? ['gap', `${x.kind.split(':')[1]} days with no sales`] : x.kind === 'spike' ? ['spike', 'Unusual spike'] : ['dip', 'Unusual dip'];
  return `<div class="callout" style="margin-bottom:16px">Found <b>${a.length}</b> unusual moments. Spikes and gaps can distort forecasts — a gap with zero sales often means the product was out of stock, not that nobody wanted it.</div>
    <div class="card">${a.slice(0, 30).map(x => { const r = S.by.get(x.code), [k, t] = label(x); return `<div class="anom" data-act="open" data-code="${x.code}"><span class="kind ${k}">${t.split(' ')[0] === 'Unusual' ? t.split(' ')[1] : 'gap'}</span><div><b>${esc(r ? r.s.name : x.code)}</b><small>${t} · ${fd(new Date(x.date + 'T00:00:00Z'), true)}</small></div><div class="right num"><b>${n0(x.units)}</b><small>usually ~${n0(x.expected)}</small></div></div>`; }).join('')}</div>`;
}
async function explainSku() {
  const r = S.by.get(S.sel), box = $('#explain'); if (!r || !box) return;
  box.className = 'explain box'; box.textContent = '…';
  let acc = '';
  try {
    const resp = await fetch('/api/ai/explain', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ facts: skuFacts(r) }) });
    if (!resp.ok || !resp.body) throw new Error('offline');
    const rd = resp.body.getReader(), dec = new TextDecoder();
    for (;;) { const { done, value } = await rd.read(); if (done) break; acc += dec.decode(value, { stream: true }); if (S.sel === r.s.code) box.textContent = acc; }
    S.ai.explain[r.s.code] = acc;
  } catch { box.textContent = 'The AI helper is not available right now.'; }
}

/* ---------- Orders ---------- */
function cartItems() { return Object.entries(S.cart).map(([code, qty]) => ({ r: S.by.get(code), qty })).filter(x => x.r); }
function vOrders() {
  const items = cartItems(), T = todayD();
  const groups = {}; items.forEach(x => (groups[x.r.s.supplier] = groups[x.r.s.supplier] || []).push(x));
  const total = items.reduce((a, x) => a + x.qty * x.r.s.cost, 0);
  const sugg = S.rows.filter(r => r.d.qty > 0 && !S.cart[r.s.code]);
  const html = `
  <div class="card" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:16px">
    <div style="flex:1;min-width:200px"><div style="font-size:18px;font-weight:650">${items.length ? `${items.length} lines · ${inr(total)}` : 'Your cart is empty'}</div><div class="mut">${Object.keys(groups).length} supplier${Object.keys(groups).length === 1 ? '' : 's'} · placing orders adds them to on-order and re-runs every number.</div></div>
    <button class="btn" data-act="addall" ${sugg.length ? '' : 'disabled'}>${ico('cart')} Add all suggested (${sugg.length})</button>
    <button class="btn" data-act="addcrit" ${S.rows.some(r => r.d.qty && r.d.status === 'crit' && !S.cart[r.s.code]) ? '' : 'disabled'}>Critical only</button>
    <button class="btn" data-act="exportpo" ${items.length ? '' : 'disabled'}>${ico('down')} CSV</button>
    <button class="btn danger" data-act="clearcart" ${items.length ? '' : 'disabled'}>Clear</button>
    <button class="btn pri" data-act="place" ${items.length ? '' : 'disabled'}>Place ${items.length} orders</button></div>
  ${items.length ? Object.entries(groups).map(([sup, xs]) => {
    const sub = xs.reduce((a, x) => a + x.qty * x.r.s.cost, 0), lt = Math.max(...xs.map(x => x.r.p.L));
    return `<div class="card po"><div class="po-h"><h4>${esc(sup)}</h4><span class="tag">${xs.length} lines</span><span class="sp"></span><span class="mut">arrives ≈ ${fd(addDays(T, Math.ceil(lt)), true)}</span><b class="num">${inrFull(sub)}</b></div>
    <table class="t"><thead><tr><th>SKU</th><th>Status</th><th class="n">Suggested</th><th>Quantity</th><th class="n">Unit</th><th class="n">Line total</th><th></th></tr></thead><tbody>
    ${xs.map(x => { const s = x.r.s, w = []; if (x.qty < s.moq) w.push(`below MOQ ${s.moq}`); if (x.qty % s.pack) w.push(`not a multiple of ${s.pack}`);
      return `<tr><td><b>${esc(s.name)}</b><div class="dim" style="font-size:11.5px">${s.code}${w.length ? ` · <span class="warnline">${w.join(', ')}</span>` : ''}</div></td><td>${chip(x.r.d.status)}</td>
      <td class="n">${x.r.d.qty ? `<a href="#" data-act="usesug" data-code="${s.code}" style="color:var(--acc)">${n0(x.r.d.qty)}</a>` : '—'}</td>
      <td><span class="qty"><button data-act="qstep" data-code="${s.code}" data-d="-1">−</button><input type="number" data-in="qty" data-code="${s.code}" value="${x.qty}" min="0"><button data-act="qstep" data-code="${s.code}" data-d="1">+</button></span></td>
      <td class="n">${inrFull(s.cost)}</td><td class="n">${inrFull(x.qty * s.cost)}</td><td><button class="btn sm ghost" data-act="rm" data-code="${s.code}">✕</button></td></tr>`; }).join('')}
    </tbody></table></div>`;
  }).join('') : `<div class="card empty"><div class="big">📦</div>Add lines from the Cockpit or SKU Lab, or hit <b>Add all suggested</b>.</div>`}
  ${S.placed.length ? `<div class="card"><h3>Open orders you placed <span class="r">arrive automatically in the model</span></h3><table class="t"><tbody>${[...S.placed].reverse().slice(0, 12).map(p => { const r = S.by.get(p.code); return `<tr><td>${esc(r ? r.s.name : p.code)}</td><td class="n">${n0(p.qty)} units</td><td class="n dim">placed ${p.date}</td></tr>`; }).join('')}</tbody></table></div>` : ''}`;
  return { html };
}

/* ---------- Portfolio ---------- */
const MXTXT = { AX: 'Steady stars — automate, hold tight (98%+).', AY: 'Big but variable — watch weekly.', AZ: 'High value, erratic — buy to order, hold less.', BX: 'Reliable middle — auto-replenish.', BY: 'Standard handling.', BZ: 'Erratic mid-value — larger buffers hurt.', CX: 'Cheap & steady — order big, order rarely.', CY: 'Low-touch, review monthly.', CZ: 'Long tail — consider delisting.' };
function vPortfolio() {
  const R = S.rows, cell = {}; R.forEach(r => { const k = r.s.abc + r.s.xyz; (cell[k] = cell[k] || []).push(r); });
  const catRows = Object.entries(CATS).map(([k, c]) => {
    const rs = R.filter(r => r.s.cat === k), inv = rs.reduce((a, r) => a + r.s.onHand * r.s.cost, 0), rev = rs.reduce((a, r) => a + r.s.rev, 0), cogs = rs.reduce((a, r) => a + r.s.y.slice(-365).reduce((x, y) => x + y, 0) * r.s.cost, 0);
    return { k, c, n: rs.length, inv, rev, turns: inv ? cogs / inv : 0, wape: E.mean(rs.map(r => r.f.wape)), crit: rs.filter(r => r.d.status === 'crit').length, over: rs.filter(r => r.d.status === 'over').length };
  });
  const html = `<div class="grid g2" style="grid-template-columns:minmax(0,1fr) minmax(0,1.25fr);margin-bottom:16px">
    <div class="card"><h3>ABC × XYZ <span class="r">value × predictability</span></h3><div class="mx"><span></span>${['X steady', 'Y variable', 'Z erratic'].map(h => `<span class="h">${h}</span>`).join('')}
      ${['A', 'B', 'C'].map(a => `<span class="h">${a}</span>${['X', 'Y', 'Z'].map(x => { const c = cell[a + x] || [], rev = c.reduce((q, r) => q + r.s.share, 0); return `<div class="cell"><b>${c.length}</b><small>${pct(rev, 0)} of revenue</small><p>${MXTXT[a + x]}</p></div>`; }).join('')}`).join('')}</div></div>
    <div class="card"><h3>Cover vs. margin <span class="r">bubble = capital tied up · click to open</span></h3><div id="bub"></div></div></div>
  <div class="card"><h3>Categories</h3><table class="t"><thead><tr><th>Category</th><th class="n">SKUs</th><th class="n">Inventory</th><th class="n">Annual revenue</th><th class="n">Turns / yr</th><th class="n">Fcst error</th><th class="n">At risk</th><th class="n">Overstock</th></tr></thead><tbody>
  ${catRows.map(c => `<tr><td><span style="color:${c.c.color}">●</span> ${c.c.name}</td><td class="n">${c.n}</td><td class="n">${inr(c.inv)}</td><td class="n">${inr(c.rev)}</td><td class="n">${c.turns.toFixed(1)}×</td><td class="n">${pct(c.wape, 0)}</td><td class="n" style="color:${c.crit ? 'var(--crit)' : ''}">${c.crit}</td><td class="n" style="color:${c.over ? 'var(--over)' : ''}">${c.over}</td></tr>`).join('')}</tbody></table></div>`;
  return { html, after() {
    scatter($('#bub'), { height: 340, xLabel: 'days of cover', yLabel: 'annual gross margin', xfmt: v => n0(v) + 'd', yfmt: v => inr(v).replace('₹', ''), onClick: id => { S.sel = id; save(); go('lab'); },
      points: R.map(r => ({ id: r.s.code, x: Math.min(r.d.cover, 200), y: r.s.rev * (1 - r.s.cost / r.s.price), r: Math.sqrt(r.s.onHand * r.s.cost + 1), color: { crit: 'var(--crit)', order: 'var(--warn)', ok: 'var(--ok)', over: 'var(--over)' }[r.d.status], label: r.s.name, sub: `${n0(r.d.cover)}d cover · ${inr(r.s.onHand * r.s.cost)} on hand · ${ST[r.d.status]}` })) });
  } };
}

/* ---------- Data & settings ---------- */
function vData() {
  const st = S.settings;
  const html = `<div class="grid g2" style="align-items:start">
    <div class="card"><h3>Bring your own sales</h3><div class="dropzone" id="drop">Drop a CSV here or click to choose<br><span class="dim">columns: date, sku, units · e.g. 2026-10-31,AUD-01,57</span></div><input type="file" id="file" accept=".csv,.txt" hidden>
      <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap"><button class="btn" data-act="tmpl">${ico('down')} Sample CSV</button><button class="btn" data-act="exportfc">${ico('down')} Export forecasts</button></div>
      <div class="mut" style="font-size:12.5px;margin-top:10px">Matching SKU codes overwrite those days of history. Unknown codes become new SKUs with default cost, price and lead time. Forecasts, policies and every chart rebuild instantly.</div></div>
    <div class="card"><h3>Cost assumptions</h3>
      <div class="rng"><label>Holding cost (per year, % of unit cost)<b id="hc-v">${pct(st.holdPct, 0)}</b></label><input type="range" id="hc" min="5" max="50" step="1" value="${Math.round(st.holdPct * 100)}"></div>
      <div class="rng"><label>Cost to place one order<b id="oc-v">${inrFull(st.orderCost)}</b></label><input type="range" id="oc" min="100" max="3000" step="50" value="${st.orderCost}"></div>
      <h3 style="margin-top:22px">Demo world</h3><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="reseed">🎲 New random world</button><button class="btn danger" data-act="resetall">Reset everything</button></div>
      <div class="mut" style="font-size:12.5px;margin-top:10px">World #${S.seed}. Demand is synthetic: weekly rhythm, yearly seasonality, trend, SKU promos, sale events and random viral blips.</div></div></div>
  <div class="card" style="margin-top:16px"><h3>How the engine thinks</h3><div class="grid g3" style="gap:22px;font-size:13px;color:var(--mute)">
    <div><b style="color:var(--ink)">1 · Clean & learn.</b> Promo and sale-event days are de-uplifted using each SKU's own history, then the future calendar re-applies the learned uplift.</div>
    <div><b style="color:var(--ink)">2 · Compete.</b> Five models — four classic ones plus the smart XGBoost model — are scored on four rolling 14-day backtests. The lowest WAPE wins; its error sets the uncertainty band.</div>
    <div><b style="color:var(--ink)">3 · Optimise.</b> Lead-time demand variance (demand <i>and</i> supplier variability) → safety stock, reorder point, order-up-to level, EOQ — then a Monte-Carlo year checks the cost.</div></div></div>`;
  return { html, after() {
    const dz = $('#drop'), fi = $('#file');
    dz.onclick = () => fi.click(); fi.onchange = () => fi.files[0] && importFile(fi.files[0]);
    dz.ondragover = e => { e.preventDefault(); dz.classList.add('hv'); }; dz.ondragleave = () => dz.classList.remove('hv');
    dz.ondrop = e => { e.preventDefault(); dz.classList.remove('hv'); e.dataTransfer.files[0] && importFile(e.dataTransfer.files[0]); };
  } };
}
function importFile(file) {
  const rd = new FileReader();
  rd.onload = () => {
    const { rows, bad } = parseCSV(String(rd.result));
    if (!rows.length) { toast('No valid rows found — expected date,sku,units'); return; }
    let hit = 0, created = 0;
    for (const row of rows) {
      let s = S.data.skus.find(x => x.code === row.code);
      if (!s) {
        const y = new Array(S.data.n).fill(0), flags = new Uint8Array(S.data.n + E.H);
        s = { code: row.code, name: row.code, cat: 'DSK', cost: 100, price: 180, lt: 7, ltSd: 2, moq: 10, pack: 1, y, flags, promos: [], supplier: 'Unassigned', onHand: 0, onOrder: 0, eta: 0 };
        S.data.skus.push(s); created++;
      }
      const idx = Math.round((row.date - S.data.start) / DAY);
      if (idx >= 0 && idx < S.data.n) { s.y[idx] = row.units; hit++; }
    }
    S.data.skus.forEach(s => { for (let i = 0; i < S.data.n; i++) if (megaOn(dateAt(i))) s.flags[i] = Math.max(s.flags[i], 2); });
    S.fc = S.data.skus.map(s => E.runForecast(s.y, s.flags));
    classify();
    S.data.skus.forEach((s, i) => { if (s.onHand === 0 && s.onOrder === 0 && !s.stocked) { stockFor(s, S.fc[i], S.seed, i); s.stocked = true; } });
    derive(); render();
    if (S.health.ml) { S.ai.ml = null; runML(); }
    toast(`Imported ${hit} data points${created ? ` · ${created} new SKU${created > 1 ? 's' : ''}` : ''}${bad ? ` · ${bad} bad rows skipped` : ''}`);
  };
  rd.readAsText(file);
}

/* ---------- scenario drawer ---------- */
function paintDrawer() {
  const sc = S.scen, row = (id, label, min, max, step, val) => `<div class="rng"><label>${label}<b id="${id}-v"></b></label><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"></div>`;
  $('#drawer').innerHTML = `<div style="display:flex;align-items:center"><div><h2>What-if scenario</h2><div class="mut">Applies to every SKU and every chart, live.</div></div><span style="flex:1"></span><button class="btn sm ghost" data-act="closedrawer">✕</button></div>
    <div class="presets">
      <button class="btn sm" data-act="preset" data-p="strike">🚢 Port strike +10d</button><button class="btn sm" data-act="preset" data-p="viral">📈 Viral +40%</button>
      <button class="btn sm" data-act="preset" data-p="slump">📉 Slump −20%</button><button class="btn sm" data-act="preset" data-p="tight">🎯 99% service</button><button class="btn sm ghost" data-act="preset" data-p="reset">Reset</button></div>
    ${row('sc-shock', 'Demand shock', -40, 100, 5, Math.round(sc.shock * 100))}${row('sc-lt', 'Supplier delay', 0, 21, 1, sc.ltDelay)}${row('sc-rev', 'Review period (days)', 1, 21, 1, sc.review)}
    <div class="rng"><label>Service level<b id="sc-svc-v"></b></label><input type="range" id="sc-svc" min="0" max="${1000 - 800}" step="1" value="${sc.svc ? Math.round(sc.svc * 1000) - 800 : 0}"><div class="dim" style="font-size:11.5px">far left = auto by ABC class (A 98 · B 95 · C 92)</div></div>
    <h3 style="margin:22px 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:.1em;color:var(--mute)">Impact vs. baseline</h3><div class="delta" id="deltas"></div>`;
  updateDrawer();
}
function updateDrawer() {
  const sc = S.scen, v = id => $('#' + id);
  if (!v('sc-shock-v')) return;
  v('sc-shock-v').textContent = (sc.shock > 0 ? '+' : '') + Math.round(sc.shock * 100) + '%'; v('sc-lt-v').textContent = '+' + sc.ltDelay + 'd'; v('sc-rev-v').textContent = sc.review + 'd'; v('sc-svc-v').textContent = sc.svc ? pct(sc.svc) : 'auto';
  const a = totals(S.base), b = totals(S.rows);
  const line = (l, x, y, f, goodDown = true) => { const dlt = y - x, cls = Math.abs(dlt) < 1e-9 ? '' : (dlt > 0) === goodDown ? 'up' : 'dn'; return `<span>${l}</span><span class="num">${f(y)}</span><span class="num ${cls}">${Math.abs(dlt) < 1e-9 ? '—' : (dlt > 0 ? '+' : '−') + f(Math.abs(dlt))}</span>`; };
  v('deltas').innerHTML = line('Suggested buy', a.po, b.po, inr, false) + line('Margin at risk', a.exp, b.exp, inr) + line('Stock-out SKUs', a.crit, b.crit, n0) + line('Order-now SKUs', a.ord, b.ord, n0, false) + line('Inventory on hand', a.inv, b.inv, inr, false) + line('Excess capital', a.over, b.over, inr) + line('Fill-rate outlook', a.fill, b.fill, x => pct(x), false);
}
function setScen(patch) { Object.assign(S.scen, patch); derive(); render(); updateDrawer(); }
function openDrawer(on) { $('#drawer').classList.toggle('on', on); $('#scrim').classList.toggle('on', on); if (on) paintDrawer(); }

/* ---------- command palette ---------- */
let palSel = 0, palItems = [];
function palList(q) {
  const items = [
    ...Object.entries(VIEWS).map(([k, v]) => ({ t: 'Go to ' + v.label, k: 'view', run: () => go(k), tag: 'view' })),
    { t: 'Open what-if scenario', run: () => openDrawer(true), tag: 'action' },
    { t: 'Toggle light / dark theme', run: toggleTheme, tag: 'action' },
    { t: 'Add all suggested orders to PO', run: addAll, tag: 'action' },
    { t: 'Export forecasts CSV', run: exportFc, tag: 'action' },
    ...S.rows.map(r => ({ t: r.s.name, sub: r.s.code, run: () => { S.sel = r.s.code; save(); go('lab'); }, tag: ST[r.d.status] })),
  ];
  const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter(i => toks.every(t => (i.t + ' ' + (i.sub || '')).toLowerCase().includes(t))).slice(0, 40);
}
function paintPal() {
  palItems = palList($('#pal-in').value); palSel = Math.min(palSel, Math.max(0, palItems.length - 1));
  $('#pal-ul').innerHTML = palItems.map((it, i) => `<li class="${i === palSel ? 'sel' : ''}" data-act="palrun" data-i="${i}"><span>${esc(it.t)}</span>${it.sub ? `<span class="tag">${esc(it.sub)}</span>` : ''}<small>${esc(it.tag)}</small></li>`).join('') || '<li class="mut">No matches</li>';
  const el = $('#pal-ul .sel'); el && el.scrollIntoView({ block: 'nearest' });
}
function openPal(on) {
  $('#pal').classList.toggle('on', on); $('#scrim').classList.toggle('on', on || $('#drawer').classList.contains('on'));
  if (on) { $('#pal-in').value = ''; palSel = 0; paintPal(); setTimeout(() => $('#pal-in').focus(), 30); }
  else $('#pal-in').blur();
}

/* ---------- actions ---------- */
function addAll() {
  let n = 0; S.rows.forEach(r => { if (r.d.qty > 0 && !S.cart[r.s.code]) { S.cart[r.s.code] = r.d.qty; n++; } });
  save(); render(); toast(n ? `Added ${n} lines to the order desk` : 'Nothing new to add');
}
function exportFc() {
  const out = ['sku,name,date,forecast,low80,high80,model'];
  S.rows.forEach(r => r.f.mean.forEach((m, k) => out.push([r.s.code, '"' + r.s.name + '"', isoDate(addDays(todayD(), k)), m.toFixed(2), r.f.lo[k].toFixed(2), r.f.hi[k].toFixed(2), r.f.bestName].join(','))));
  download('quartermaster-forecast.csv', out.join('\n')); toast('Forecast exported');
}
function toggleTheme() { S.theme = S.theme === 'dark' ? 'light' : 'dark'; LS.set('theme2', S.theme); document.documentElement.dataset.theme = S.theme; render(); }
const PRESETS = { strike: { ltDelay: 10 }, viral: { shock: 0.4 }, slump: { shock: -0.2 }, tight: { svc: 0.99 }, reset: { ...DEF_SCEN } };
const ACT = {
  nav: t => go(t.dataset.v),
  open: t => { S.sel = t.dataset.code; save(); go('lab'); },
  sel: t => { S.sel = t.dataset.code; save(); paintList(); paintDetail(); },
  fst: t => { S.flt.st = t.dataset.v; $$('.fchip').forEach(b => b.classList.toggle('on', b.dataset.v === S.flt.st)); paintList(); },
  hist: t => { S.hist = +t.dataset.v; paintDyn(); },
  svcreset: () => { delete S.overrides[S.sel]; save(); derive(); paintList(); paintDetail(); paintRail(); },
  add: (t, e) => { e.stopPropagation(); const r = S.by.get(t.dataset.code); if (!r || !r.d.qty) return; if (S.cart[r.s.code]) { go('orders'); return; } S.cart[r.s.code] = r.d.qty; save(); render(); toast(`${r.s.name} added · ${n0(r.d.qty)} units`); },
  addall: addAll,
  addcrit: () => { S.rows.forEach(r => { if (r.d.qty > 0 && r.d.status === 'crit') S.cart[r.s.code] = S.cart[r.s.code] || r.d.qty; }); save(); render(); },
  rm: t => { delete S.cart[t.dataset.code]; save(); render(); },
  clearcart: () => { S.cart = {}; save(); render(); },
  usesug: (t, e) => { e.preventDefault(); S.cart[t.dataset.code] = S.by.get(t.dataset.code).d.qty; save(); render(); },
  qstep: t => { const r = S.by.get(t.dataset.code), step = Math.max(1, r.s.pack); S.cart[t.dataset.code] = Math.max(0, (S.cart[t.dataset.code] || 0) + step * +t.dataset.d); if (!S.cart[t.dataset.code]) delete S.cart[t.dataset.code]; save(); render(); },
  exportpo: () => {
    const rows = ['supplier,sku,name,qty,unit_cost,line_total,eta'];
    cartItems().sort((a, b) => a.r.s.supplier.localeCompare(b.r.s.supplier)).forEach(x => rows.push([x.r.s.supplier, x.r.s.code, '"' + x.r.s.name + '"', x.qty, x.r.s.cost, x.qty * x.r.s.cost, isoDate(addDays(todayD(), Math.ceil(x.r.p.L)))].join(',')));
    download('purchase-orders-' + isoDate(todayD()) + '.csv', rows.join('\n')); toast('PO exported');
  },
  place: () => {
    const items = cartItems(); let val = 0;
    items.forEach(({ r, qty }) => {
      const s = r.s, L = Math.ceil(r.p.L);
      s.eta = s.onOrder + qty ? Math.round((s.onOrder * s.eta + qty * L) / (s.onOrder + qty)) : L; s.onOrder += qty; val += qty * s.cost;
      S.placed.push({ code: s.code, qty, date: isoDate(todayD()), lt: L });
    });
    S.cart = {}; save(); derive(); render(); toast(`${items.length} orders placed · ${inr(val)} · risk recalculated`);
  },
  tmpl: () => { download('sales-template.csv', 'date,sku,units\n' + isoDate(addDays(todayD(), -1)) + ',AUD-01,57\n' + isoDate(addDays(todayD(), -2)) + ',AUD-01,49\n'); },
  exportfc: exportFc,
  reseed: () => { S.seed = Math.floor(Math.random() * 9000) + 1000; LS.set('seed', S.seed); S.placed = []; S.cart = {}; S.overrides = {}; save(); build(); render(); toast('Generated world #' + S.seed); if (S.health.ml) { S.ai.ml = null; runML(); } },
  resetall: async () => { try { Object.keys(localStorage).filter(k => k.startsWith('qm:')).forEach(k => localStorage.removeItem(k)); } catch { /* */ } if (REMOTE) { try { await fetch('/api/kv', { method: 'DELETE' }); } catch { /* */ } } location.reload(); },
  aitab: t => { S.ai.tab = t.dataset.v; paintAITab(); },
  send: () => askAI($('#ask-in') && $('#ask-in').value),
  suggest: t => askAI(t.dataset.q),
  retrain: () => runML(true),
  explain: () => explainSku(),
  applyscen: t => {
    const m = S.ai.msgs[+t.dataset.i]; if (!m || !m.scen) return;
    const a = totals(S.base); S.scen = { ...DEF_SCEN, ...m.scen }; derive(); const b = totals(S.rows);
    const d = (l, x, y, f) => `• ${l}: ${f(x)} → ${f(y)}`;
    S.ai.msgs.push({ role: 'ai', text: `Here is what “${scenText(m.scen)}” does to your warehouse (before → after):\n${d('Products that may run out', a.crit, b.crit, n0)}\n${d('Profit at risk', a.exp, b.exp, inr)}\n${d('Suggested buy', a.po, b.po, inr)}\n${d('Extra stock', a.over, b.over, inr)}\nThis what-if is now switched on everywhere — turn it off from the What-if button at the top.` });
    paintRail(); paintMsgs();
  },
  theme: toggleTheme, scen: () => openDrawer(true), closedrawer: () => openDrawer(false), pal: () => openPal(true),
  preset: t => { S.scen = { ...DEF_SCEN, ...PRESETS[t.dataset.p] }; derive(); render(); paintDrawer(); },
  palrun: t => { const it = palItems[+t.dataset.i]; openPal(false); it && it.run(); },
  cart: () => go('orders'),
};
document.addEventListener('click', e => { const t = e.target.closest('[data-act]'); if (t && ACT[t.dataset.act]) ACT[t.dataset.act](t, e); });
$('#scrim').addEventListener('click', () => { openDrawer(false); openPal(false); });

let raf = 0;
const later = fn => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fn); };
document.addEventListener('input', e => {
  const t = e.target, id = t.id;
  if (id === 'q') { S.flt.q = t.value; paintList(); }
  else if (id === 'svc') { S.overrides[S.sel] = +t.value / 1000; save(); derive(); later(() => { paintList(); paintDyn(); paintRail(); }); }
  else if (id === 'sc-shock') setScen({ shock: +t.value / 100 });
  else if (id === 'sc-lt') setScen({ ltDelay: +t.value });
  else if (id === 'sc-rev') setScen({ review: +t.value });
  else if (id === 'sc-svc') setScen({ svc: +t.value ? (800 + +t.value) / 1000 : null });
  else if (id.startsWith('sim-') && id !== 'sim-sku') {
    const v = +t.value, o = S.sim;
    if (id === 'sim-svc') o.svc = v / 1000; if (id === 'sim-rev') o.review = v; if (id === 'sim-lt') o.ltDelta = v; if (id === 'sim-shock') o.shock = v / 100; if (id === 'sim-runs') o.runs = v;
    later(paintSim);
  } else if (id === 'hc') { S.settings.holdPct = +t.value / 100; $('#hc-v').textContent = t.value + '%'; save(); derive(); paintRail(); }
  else if (id === 'oc') { S.settings.orderCost = +t.value; $('#oc-v').textContent = inrFull(+t.value); save(); derive(); paintRail(); }
  else if (id === 'pal-in') { palSel = 0; paintPal(); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'catsel') { S.flt.cat = t.value; paintList(); }
  else if (t.id === 'sim-sku') { S.sim.code = t.value; paintSim(); }
  else if (t.dataset.in === 'qty') { const q = Math.max(0, Math.round(+t.value || 0)); if (q) S.cart[t.dataset.code] = q; else delete S.cart[t.dataset.code]; save(); render(); }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && document.activeElement && document.activeElement.id === 'ask-in') { askAI(document.activeElement.value); return; }
  const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPal(!$('#pal').classList.contains('on')); return; }
  if ($('#pal').classList.contains('on')) {
    if (e.key === 'Escape') openPal(false);
    else if (e.key === 'ArrowDown') { e.preventDefault(); palSel = Math.min(palItems.length - 1, palSel + 1); paintPal(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); palSel = Math.max(0, palSel - 1); paintPal(); }
    else if (e.key === 'Enter') { const it = palItems[palSel]; openPal(false); it && it.run(); }
    return;
  }
  if (e.key === 'Escape') openDrawer(false);
  if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const keys = Object.keys(VIEWS), i = '1234567'.indexOf(e.key);
    if (i >= 0) go(keys[i]); else if (e.key === 's') openDrawer(true); else if (e.key === 't') toggleTheme(); else if (e.key === '/') { e.preventDefault(); openPal(true); }
  }
});

/* ---------- boot ---------- */
document.documentElement.dataset.theme = S.theme;
{ const h = location.hash.slice(1); if (VIEWS[h]) S.view = h; }
(async function boot() {
  try {
    S.health = await fetchJ('/api/health', {}, 2500);
    if (S.health.ml) {
      REMOTE = true;
      const kv = await fetchJ('/api/kv', {}, 3000);
      if (Object.keys(kv).length) { if (kv.ov) S.overrides = kv.ov; if (kv.cart) S.cart = kv.cart; if (kv.placed) S.placed = kv.placed; if (kv.settings) S.settings = kv.settings; }
      else save(); // first run: copy this browser's saved work into the database
    }
  } catch { S.health = { ml: false, llm: false }; REMOTE = false; }
  build(); render();
  if (S.health.ml) runML();
})();
window.__qm = { S, E }; // handy for poking around in the console
