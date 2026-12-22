// Small hand-drawn SVG charts, so the app works offline with no chart library.
import { parseISO, fmtDate, round } from './calc.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function niceTicks(min, max, count = 4) {
  const span = max - min || 1;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
  const ticks = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) ticks.push(round(v, 3));
  return ticks;
}

// Weight over time: dots for each entry, a line for the 7-day average, optional goal line.
// opts: { dots:[{date,kg}], line:[{date,kg}], goal, unit }
export function weightChart(el, opts) {
  const W = Math.max(280, el.clientWidth || 340), H = 210;
  const m = { t: 14, r: 12, b: 26, l: 34 };
  const all = [...opts.dots, ...(opts.est || []), ...opts.line];
  if (all.length < 2) { el.innerHTML = '<p class="empty">Add two or more weights to see the chart.</p>'; return; }
  const xs = all.map((p) => parseISO(p.date).getTime());
  let x0 = Math.min(...xs), x1 = Math.max(...xs);
  if (x1 === x0) x1 = x0 + 86400000;
  let ys = all.map((p) => p.kg);
  if (opts.goal && opts.goalVisible) ys = ys.concat(opts.goal);
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  const pad = Math.max(0.3, (y1 - y0) * 0.12); y0 -= pad; y1 += pad;
  const X = (d) => m.l + ((parseISO(d).getTime() - x0) / (x1 - x0)) * (W - m.l - m.r);
  const Y = (v) => m.t + (1 - (v - y0) / (y1 - y0)) * (H - m.t - m.b);

  const yTicks = niceTicks(y0, y1, 4);
  const grid = yTicks.map((t) => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}" class="grid"/><text x="${m.l - 6}" y="${Y(t) + 4}" class="axis" text-anchor="end">${t}</text>`).join('');
  // x labels: first, middle, last
  const dates = opts.dots.length ? opts.dots : opts.line;
  const xl = [dates[0], dates[Math.floor(dates.length / 2)], dates[dates.length - 1]];
  const xLabels = xl.map((p, i) => `<text x="${X(p.date)}" y="${H - 6}" class="axis" text-anchor="${['start', 'middle', 'end'][i]}">${fmtDate(p.date)}</text>`).join('');
  const goal = opts.goal && opts.goalVisible ? `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(opts.goal)}" y2="${Y(opts.goal)}" class="goal-line"/><text x="${W - m.r}" y="${Y(opts.goal) - 5}" class="axis goal-text" text-anchor="end">Goal ${opts.goal}</text>` : '';
  const dots = (opts.est || []).map((p) => `<circle cx="${X(p.date)}" cy="${Y(p.kg)}" r="1.5" class="dot est"/>`).join('')
    + opts.dots.map((p) => `<circle cx="${X(p.date)}" cy="${Y(p.kg)}" r="2.6" class="dot"/>`).join('');
  const path = opts.line.map((p, i) => `${i ? 'L' : 'M'}${X(p.date).toFixed(1)},${Y(p.kg).toFixed(1)}`).join('');

  el.innerHTML = `
    <div class="chart-readout" aria-hidden="true"></div>
    <svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Weight chart">
      ${grid}${goal}${dots}
      <path d="${path}" class="avg-line"/>
      ${xLabels}
      <line class="cursor" y1="${m.t}" y2="${H - m.b}" x1="-10" x2="-10"/>
    </svg>`;
  const svg = el.querySelector('svg'), cursor = el.querySelector('.cursor'), readout = el.querySelector('.chart-readout');
  const avgBy = new Map(opts.line.map((p) => [p.date, p.kg]));
  const pts = [...opts.dots, ...(opts.est || [])].map((p) => ({ ...p, x: X(p.date), avg: avgBy.get(p.date) }));
  const show = (evt) => {
    const r = svg.getBoundingClientRect();
    const x = ((evt.clientX - r.left) / r.width) * W;
    let best = pts[0];
    for (const p of pts) if (Math.abs(p.x - x) < Math.abs(best.x - x)) best = p;
    cursor.setAttribute('x1', best.x); cursor.setAttribute('x2', best.x); cursor.classList.add('on');
    readout.innerHTML = `<b>${round(best.kg, 1)} kg</b>${best.real === false ? ' (filled in)' : ''} on ${esc(fmtDate(best.date, true))}${best.avg ? `, 7-day avg ${round(best.avg, 1)}` : ''}`;
    readout.classList.add('on');
  };
  svg.addEventListener('pointermove', show);
  svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointerleave', () => { readout.classList.remove('on'); cursor.classList.remove('on'); });
}

// Weekly bars, e.g. km per week. bars: [{label, value, current}]
export function barChart(el, bars, { unit = '', goal = null } = {}) {
  const W = Math.max(280, el.clientWidth || 340), H = 160;
  const m = { t: 18, r: 6, b: 22, l: 6 };
  const max = Math.max(goal || 0, ...bars.map((b) => b.value), 1) * 1.1;
  const bw = (W - m.l - m.r) / bars.length;
  const Y = (v) => m.t + (1 - v / max) * (H - m.t - m.b);
  const body = bars.map((b, i) => {
    const x = m.l + i * bw + bw * 0.18, w = bw * 0.64, y = Y(b.value);
    const val = b.value ? `<text x="${x + w / 2}" y="${y - 4}" class="bar-val" text-anchor="middle">${round(b.value, b.value < 10 ? 1 : 0)}</text>` : '';
    const lab = (bars.length - 1 - i) % 2 === 0 ? `<text x="${x + w / 2}" y="${H - 6}" class="axis" text-anchor="middle">${esc(b.label)}</text>` : '';
    return `<rect x="${x}" y="${y}" width="${w}" height="${Math.max(0, H - m.b - y)}" rx="3" class="bar${b.current ? ' current' : ''}"/>${val}${lab}`;
  }).join('');
  const goalLine = goal ? `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(goal)}" y2="${Y(goal)}" class="goal-line"/>` : '';
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Weekly ${esc(unit)} chart">${goalLine}${body}</svg>`;
}

// Tiny trend line for lists.
export function sparkline(values, w = 72, h = 22) {
  if (values.length < 2) return '';
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * (w - 4) + 2).toFixed(1)},${(h - 3 - ((v - min) / span) * (h - 6)).toFixed(1)}`).join('');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><path d="${d}"/></svg>`;
}

// Route drawn without map tiles (used offline or if the map library can't load).
export function routeSvg(points) {
  if (points.length < 2) return '';
  const lats = points.map((p) => p[0]), lngs = points.map((p) => p[1]);
  const la0 = Math.min(...lats), la1 = Math.max(...lats), lo0 = Math.min(...lngs), lo1 = Math.max(...lngs);
  const k = Math.cos(((la0 + la1) / 2) * Math.PI / 180);
  const w = (lo1 - lo0) * k || 1e-6, h = la1 - la0 || 1e-6;
  const S = 300, sc = (S - 20) / Math.max(w, h);
  const ox = (S - w * sc) / 2, oy = (S - h * sc) / 2;
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${(ox + (p[1] - lo0) * k * sc).toFixed(1)},${(oy + (la1 - p[0]) * sc).toFixed(1)}`).join('');
  return `<svg class="route-svg" viewBox="0 0 ${S} ${S}" role="img" aria-label="Route shape"><path d="${d}"/></svg>`;
}

// Pace per run over time (faster is higher), with a straight trend line.
// points: [{ date, pace }] oldest first, pace in s/km.
export function paceChart(el, points) {
  if (points.length < 2) { el.innerHTML = ''; return; }
  const W = Math.max(280, el.clientWidth || 340), H = 170;
  const m = { t: 10, r: 8, b: 22, l: 40 };
  const t0 = parseISO(points[0].date).getTime(), t1 = parseISO(points[points.length - 1].date).getTime();
  const xs = points.map((p) => (parseISO(p.date).getTime() - t0) / 86400000), span = Math.max(1, (t1 - t0) / 86400000);
  const ps = points.map((p) => p.pace);
  let lo = Math.min(...ps), hi = Math.max(...ps);
  const pad = Math.max(10, (hi - lo) * 0.12); lo -= pad; hi += pad;
  const X = (d) => m.l + (d / span) * (W - m.l - m.r);
  const Y = (p) => m.t + ((p - lo) / (hi - lo)) * (H - m.t - m.b); // faster (smaller) at the top
  const step = [10, 15, 20, 30, 60, 120].find((s) => (hi - lo) / s <= 4) || 120;
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  const grid = ticks.map((v) => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${m.l - 6}" y="${Y(v) + 4}" class="axis" text-anchor="end">${mmss(v)}</text>`).join('');
  // least-squares trend
  const n = xs.length, sx = xs.reduce((a, b) => a + b, 0), sy = ps.reduce((a, b) => a + b, 0);
  const sxx = xs.reduce((a, b) => a + b * b, 0), sxy = xs.reduce((a, x, i) => a + x * ps[i], 0);
  const den = n * sxx - sx * sx, slope = den ? (n * sxy - sx * sy) / den : 0, icpt = (sy - slope * sx) / n;
  const trend = `<line x1="${X(0)}" y1="${Y(icpt)}" x2="${X(span)}" y2="${Y(icpt + slope * span)}" class="avg-line"/>`;
  const dots = points.map((p, i) => `<circle cx="${X(xs[i])}" cy="${Y(p.pace)}" r="4" class="dot pace-dot"><title>${esc(fmtDate(p.date))}: ${mmss(p.pace)}/km</title></circle>`).join('');
  const labs = [0, span].map((d, i) => `<text x="${X(d)}" y="${H - 6}" class="axis" text-anchor="${i ? 'end' : 'start'}">${esc(fmtDate(points[i ? points.length - 1 : 0].date))}</text>`).join('');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Pace per run over time">${grid}${dots}${trend}${labs}</svg>`;
}
