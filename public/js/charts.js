// Tiny dependency-free SVG chart kit with hover crosshairs. Colours come from CSS variables so themes just work.

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function niceMax(v) {
  if (v <= 0) return 1;
  const e = Math.pow(10, Math.floor(Math.log10(v))), f = v / e;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e;
}
function niceScale(v) {
  if (v <= 0) return { max: 1, n: 4 };
  const e = Math.pow(10, Math.floor(Math.log10(v)));
  for (const f of [1, 2, 2.5, 5, 10, 20]) { const step = f * e / 2; const n = Math.ceil(v / step - 1e-9); if (n <= 6 && n >= 3) return { max: n * step, n }; }
  return { max: niceMax(v), n: 4 };
}
const compact = v => {
  const a = Math.abs(v);
  if (a >= 1e7) return (v / 1e7).toFixed(1).replace(/\.0$/, '') + 'Cr';
  if (a >= 1e5) return (v / 1e5).toFixed(1).replace(/\.0$/, '') + 'L';
  if (a >= 1e3) return (v / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'k';
  return String(Math.round(v * 10) / 10);
};
export { compact };

/**
 * cfg: { height, x:[labels], xfmt(v,i), series:[{name,color,values,dash,width,area,fmt,hidden}],
 *        band:{lo,hi,color,name}, hlines:[{y,label,color,dash}], regions:[{a,b,color,label}],
 *        splitAt, marks:[{i,v,color,label}], yfmt, yMin, tip(i)->html extra }
 */
export function lineChart(host, cfg) {
  host.classList.add('chart');
  host.style.position = 'relative';
  function draw() {
    const W = Math.max(280, host.clientWidth || 640), Ht = cfg.height || 260;
    const m = { l: 46, r: 12, t: 12, b: 24 };
    const iw = W - m.l - m.r, ih = Ht - m.t - m.b, N = cfg.x.length;
    const series = cfg.series.filter(s => !s.hidden);
    let ymax = 0, ymin = cfg.yMin ?? 0;
    for (const s of series) for (const v of s.values) if (v != null && v > ymax) ymax = v;
    if (cfg.band) for (const v of cfg.band.hi) if (v > ymax) ymax = v;
    for (const h of cfg.hlines || []) if (h.y > ymax) ymax = h.y;
    const sc = niceScale(ymax * 1.04); ymax = sc.max;
    const X = i => m.l + (N > 1 ? i / (N - 1) : 0) * iw;
    const Y = v => m.t + ih - ((v - ymin) / (ymax - ymin || 1)) * ih;
    const yf = cfg.yfmt || compact;
    let g = '';
    for (let k = 0; k <= sc.n; k++) {
      const v = ymin + (ymax - ymin) * k / sc.n, y = Y(v);
      g += `<line class="gl" x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}"/><text class="ax" x="${m.l - 8}" y="${y + 4}" text-anchor="end">${yf(v)}</text>`;
    }
    const step = Math.max(1, Math.round(N / Math.max(2, Math.floor(iw / 78))));
    for (let i = 0; i < N; i += step) g += `<text class="ax" x="${X(i)}" y="${Ht - 6}" text-anchor="middle">${esc(cfg.xfmt ? cfg.xfmt(cfg.x[i], i) : cfg.x[i])}</text>`;
    let body = '';
    for (const r of cfg.regions || []) {
      const x1 = X(Math.max(0, r.a)), x2 = X(Math.min(N - 1, r.b));
      body += `<rect x="${x1}" y="${m.t}" width="${Math.max(2, x2 - x1)}" height="${ih}" style="fill:${r.color || 'var(--c3)'};opacity:.13"/>`;
      if (r.label) body += `<text class="rl" x="${x1 + 4}" y="${m.t + 11}">${esc(r.label)}</text>`;
    }
    if (cfg.splitAt != null) {
      const sx = X(cfg.splitAt);
      body += `<rect x="${sx}" y="${m.t}" width="${W - m.r - sx}" height="${ih}" style="fill:var(--ink);opacity:.035"/>` +
        `<line x1="${sx}" x2="${sx}" y1="${m.t}" y2="${m.t + ih}" style="stroke:var(--dim);stroke-dasharray:3 4"/>` +
        `<text class="rl" x="${sx + 5}" y="${m.t + ih - 6}">forecast →</text>`;
    }
    if (cfg.band) {
      const b = cfg.band; let d = '', first = null;
      for (let i = 0; i < N; i++) if (b.hi[i] != null) { d += (first == null ? 'M' : 'L') + X(i) + ' ' + Y(b.hi[i]); if (first == null) first = i; }
      for (let i = N - 1; i >= 0; i--) if (b.lo[i] != null) d += 'L' + X(i) + ' ' + Y(b.lo[i]);
      body += `<path d="${d}Z" style="fill:${b.color || 'var(--band)'}"/>`;
    }
    (cfg.hlines || []).forEach((h, hi) => {
      const y = Y(h.y), left = hi % 2 === 1;
      body += `<line x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}" style="stroke:${h.color || 'var(--warn)'};stroke-dasharray:${h.dash || '5 4'};stroke-width:1.2"/>` +
        `<text class="rl" x="${left ? m.l + 4 : W - m.r - 4}" y="${y - 5}" text-anchor="${left ? 'start' : 'end'}" style="fill:${h.color || 'var(--warn)'}">${esc(h.label || '')}</text>`;
    });
    series.forEach((s, si) => {
      let d = '', pen = false, area = '';
      s.values.forEach((v, i) => {
        if (v == null) { pen = false; return; }
        d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); pen = true;
      });
      if (s.area) {
        const idx = s.values.map((v, i) => (v != null ? i : -1)).filter(i => i >= 0);
        if (idx.length) {
          area = `<path d="${d}L${X(idx[idx.length - 1])} ${Y(ymin)}L${X(idx[0])} ${Y(ymin)}Z" style="fill:${s.color};opacity:.10"/>`;
        }
      }
      body += area + `<path d="${d}" fill="none" style="stroke:${s.color};stroke-width:${s.width || 2};stroke-linejoin:round;stroke-linecap:round;${s.dash ? 'stroke-dasharray:' + s.dash : ''}"/>`;
    });
    for (const mk of cfg.marks || []) {
      body += `<circle cx="${X(mk.i)}" cy="${Y(mk.v)}" r="5" style="fill:${mk.color || 'var(--acc)'};stroke:var(--panel);stroke-width:2"/>`;
      if (mk.label) body += `<text class="rl" x="${X(mk.i)}" y="${Y(mk.v) - 10}" text-anchor="middle" style="fill:${mk.color || 'var(--acc)'}">${esc(mk.label)}</text>`;
    }
    host.innerHTML = `<svg width="${W}" height="${Ht}" viewBox="0 0 ${W} ${Ht}" role="img">${g}${body}
      <line class="xh" y1="${m.t}" y2="${m.t + ih}" style="display:none"/>
      <g class="dots"></g><rect class="hit" x="${m.l}" y="${m.t}" width="${iw}" height="${ih}" fill="transparent"/></svg><div class="tip" style="display:none"></div>`;
    const svg = host.firstChild, hit = svg.querySelector('.hit'), xh = svg.querySelector('.xh'), dots = svg.querySelector('.dots'), tip = host.querySelector('.tip');
    hit.addEventListener('mousemove', e => {
      const r = svg.getBoundingClientRect();
      const i = Math.max(0, Math.min(N - 1, Math.round(((e.clientX - r.left) - m.l) / iw * (N - 1))));
      xh.setAttribute('x1', X(i)); xh.setAttribute('x2', X(i)); xh.style.display = '';
      dots.innerHTML = series.filter(s => s.values[i] != null).map(s => `<circle cx="${X(i)}" cy="${Y(s.values[i])}" r="3.5" style="fill:${s.color};stroke:var(--panel);stroke-width:1.5"/>`).join('');
      let h = `<b>${esc(cfg.xfmt ? cfg.xfmt(cfg.x[i], i, true) : cfg.x[i])}</b>`;
      for (const s of series) if (s.values[i] != null) h += `<div><i style="background:${s.color}"></i>${esc(s.name)}<span>${(s.fmt || (v => Math.round(v * 10) / 10))(s.values[i])}</span></div>`;
      if (cfg.band && cfg.band.hi[i] != null) h += `<div class="mut">${esc(cfg.band.name || '80% range')}<span>${Math.round(cfg.band.lo[i])}–${Math.round(cfg.band.hi[i])}</span></div>`;
      if (cfg.tip) h += cfg.tip(i);
      tip.innerHTML = h; tip.style.display = '';
      const tw = tip.offsetWidth, px = X(i) + 14 + tw > W ? X(i) - tw - 14 : X(i) + 14;
      tip.style.left = px + 'px'; tip.style.top = (m.t + 6) + 'px';
    });
    hit.addEventListener('mouseleave', () => { xh.style.display = 'none'; dots.innerHTML = ''; tip.style.display = 'none'; });
  }
  draw();
  if (host._ro) host._ro.disconnect();
  let last = host.clientWidth;
  host._ro = new ResizeObserver(() => { if (Math.abs(host.clientWidth - last) > 2) { last = host.clientWidth; draw(); } });
  host._ro.observe(host);
}

export function donutSVG(parts, size = 150, top = '', sub = '') {
  const tot = parts.reduce((a, p) => a + p.value, 0) || 1, r = size / 2 - 12, c = size / 2, w = 16, C = 2 * Math.PI * r;
  let off = 0, out = `<circle cx="${c}" cy="${c}" r="${r}" fill="none" style="stroke:var(--line)" stroke-width="${w}"/>`;
  for (const p of parts) {
    if (!p.value) continue;
    const len = p.value / tot * C;
    out += `<circle cx="${c}" cy="${c}" r="${r}" fill="none" style="stroke:${p.color}" stroke-width="${w}" stroke-dasharray="${Math.max(0, len - 2)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 ${c} ${c})"/>`;
    off += len;
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${out}
    <text x="${c}" y="${c + 2}" text-anchor="middle" class="dn-t">${esc(top)}</text><text x="${c}" y="${c + 18}" text-anchor="middle" class="dn-s">${esc(sub)}</text></svg>`;
}

export function sparkSVG(values, w = 84, h = 26, color = 'var(--c2)') {
  const mx = Math.max(...values, 1), mn = Math.min(...values, 0);
  const pts = values.map((v, i) => `${(i / (values.length - 1) * (w - 2) + 1).toFixed(1)},${(h - 2 - (v - mn) / (mx - mn || 1) * (h - 4)).toFixed(1)}`).join(' ');
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline points="${pts}" fill="none" style="stroke:${color}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
}

/** Bubble scatter. cfg:{points:[{x,y,r,color,label,sub,id}], xLabel,yLabel,xfmt,yfmt,onClick(id),height} */
export function scatter(host, cfg) {
  host.style.position = 'relative';
  function draw() {
    const W = Math.max(300, host.clientWidth || 640), Ht = cfg.height || 340;
    const m = { l: 74, r: 16, t: 14, b: 48 }, iw = W - m.l - m.r, ih = Ht - m.t - m.b;
    const xs = cfg.points.map(p => p.x), ys = cfg.points.map(p => p.y);
    const xmax = niceMax(Math.max(...xs) * 1.05), ymax = niceScale(Math.max(...ys) * 1.08).max;
    const X = v => m.l + v / xmax * iw, Y = v => m.t + ih - v / ymax * ih;
    const rmax = Math.max(...cfg.points.map(p => p.r));
    let g = '';
    for (let k = 0; k <= 4; k++) {
      const yv = ymax * k / 4, xv = xmax * k / 4;
      g += `<line class="gl" x1="${m.l}" x2="${W - m.r}" y1="${Y(yv)}" y2="${Y(yv)}"/><text class="ax" x="${m.l - 8}" y="${Y(yv) + 4}" text-anchor="end">${(cfg.yfmt || compact)(yv)}</text>`;
      g += `<text class="ax" x="${X(xv)}" y="${Ht - 28}" text-anchor="middle">${(cfg.xfmt || compact)(xv)}</text>`;
    }
    g += `<text class="ax" x="${m.l + iw / 2}" y="${Ht - 4}" text-anchor="middle">${esc(cfg.xLabel || '')}</text>`;
    g += `<text class="ax" transform="translate(11 ${m.t + ih / 2}) rotate(-90)" text-anchor="middle">${esc(cfg.yLabel || '')}</text>`;
    const pts = [...cfg.points].sort((a, b) => b.r - a.r).map(p => {
      const r = 5 + (p.r / rmax) * 17;
      return `<circle class="bub" data-id="${esc(p.id)}" cx="${X(p.x)}" cy="${Y(p.y)}" r="${r}" style="fill:${p.color};fill-opacity:.55;stroke:${p.color}"/>`;
    }).join('');
    host.innerHTML = `<svg width="${W}" height="${Ht}">${g}${pts}</svg><div class="tip" style="display:none"></div>`;
    const tip = host.querySelector('.tip');
    host.querySelectorAll('.bub').forEach(el => {
      const p = cfg.points.find(q => String(q.id) === el.dataset.id);
      el.addEventListener('mousemove', e => {
        const r = host.getBoundingClientRect();
        tip.innerHTML = `<b>${esc(p.label)}</b><div class="mut">${esc(p.sub)}</div>`;
        tip.style.display = ''; tip.style.left = Math.min(W - 190, e.clientX - r.left + 14) + 'px'; tip.style.top = (e.clientY - r.top + 10) + 'px';
      });
      el.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
      el.addEventListener('click', () => cfg.onClick && cfg.onClick(p.id));
    });
  }
  draw();
  if (host._ro) host._ro.disconnect();
  let last = host.clientWidth;
  host._ro = new ResizeObserver(() => { if (Math.abs(host.clientWidth - last) > 2) { last = host.clientWidth; draw(); } });
  host._ro.observe(host);
}
