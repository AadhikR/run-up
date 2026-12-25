import * as C from './calc.js';
import { loadState, saveState, persist } from './db.js';
import * as S from './strava.js';
import { weightChart, barChart, sparkline, routeSvg, paceChart } from './charts.js';
import { importFiles } from './importer.js';
import { CATALOG, matches } from './exercises.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n0 = (x) => Math.round(x).toLocaleString('en-GB');
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_NAME = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const todayKey = () => DAYS[(new Date().getDay() + 6) % 7];
// Which parts of the app the person tracks (Home is always on).
const MODULES = [['run', 'Running'], ['gym', 'Gym'], ['weight', 'Weight']];
const on = (m) => !state.profile.modules || state.profile.modules[m] !== false;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

let state;
let tab = localStorage.getItem('tab') || 'home';
const ui = { gymDate: C.isoDate(), weightRange: 'all', pick: '' };

function defaultState() {
  return {
    v: 1,
    profile: { name: '', dob: null, sex: null, onboarded: false, modules: { run: true, gym: true, weight: true }, height: null, activity: 1.375, goalType: 'gain', goalWeight: null, goalStart: null, weeklyRunKm: null },
    weights: [],
    runs: [],
    gym: { days: Object.fromEntries(DAYS.map((d) => [d, []])), history: {}, sessions: [], library: {}, dayNames: {}, plates: [25, 20, 15, 10, 5, 2.5, 1.25], bar: 20 },
    strava: { clientId: '', clientSecret: '', access: null, refresh: null, expiresAt: 0, athlete: null, lastSync: 0, hidden: [] },
  };
}
const save = () => saveState(state).catch(() => toast('Could not save. Is the phone out of storage?'));

// ---------- derived data ----------
const weights = () => C.sortWeights(state.weights);
const latestKg = () => { const w = weights(); return w.length ? w[w.length - 1].kg : null; };
const runsDesc = () => [...state.runs].sort((a, b) => (a.date + (a.time || '') < b.date + (b.time || '') ? 1 : -1));
const age = () => (state.profile.dob ? C.ageOn(state.profile.dob) : null);
function runCal(run) { return C.runCalories(run, C.weightOn(weights(), run.date)); }

function energy(date = C.isoDate()) {
  const p = state.profile, kg = latestKg();
  if (!p.height || !kg || !p.dob || !p.sex) return null;
  const b = C.bmr({ kg, heightCm: p.height, age: age(), sex: p.sex });
  const base = b * p.activity;
  const g = C.rateGuide(p.goalType, kg);
  const rate = p.goalType === 'maintain' ? 0 : (g.lo + g.hi) / 2;
  const adjust = (rate * C.KCAL_PER_KG) / 7;
  const runNet = state.runs.filter((r) => r.date === date).reduce((s, r) => s + runCal(r).net, 0);
  return { bmr: b, base, adjust, runNet, target: base + adjust + runNet, protein: [1.6 * kg, 2.2 * kg], rate };
}

function goalProgress() {
  const p = state.profile, w = weights();
  if (!p.goalWeight || !w.length) return null;
  const cur = w[w.length - 1].kg;
  // Count from the first weigh-in when it's on the far side of the goal; otherwise from when the goal was set.
  const first = w[0].kg;
  const start = Math.sign(p.goalWeight - first) === Math.sign(cur - first) && Math.abs(p.goalWeight - first) >= Math.abs(cur - first) ? first : p.goalStart ? p.goalStart.kg : first;
  const span = p.goalWeight - start;
  const pct = span ? Math.max(0, Math.min(1, (cur - start) / span)) : 1;
  return { start, cur, goal: p.goalWeight, pct, left: p.goalWeight - cur };
}

function liftSummaries() {
  return Object.entries(state.gym.history).filter(([, h]) => h.entries.length).map(([key, h]) => {
    const e = h.entries, base = e[0], cur = e[e.length - 1];
    let lastUp = null;
    for (let i = 1; i < e.length; i++) if (e[i].weight > e[i - 1].weight) lastUp = e[i].date;
    const best1rm = Math.max(...e.map((x) => C.epley(x.weight, x.reps)));
    return { key, name: h.name, base, cur, diff: cur.weight - base.weight, pct: base.weight ? (cur.weight - base.weight) / base.weight : 0, lastUp, entries: e, best1rm };
  }).sort((a, b) => b.diff - a.diff || a.name.localeCompare(b.name));
}

// ---------- icons ----------
const ICONS = {
  run: '<circle cx="14.5" cy="4" r="2"/><path d="M8 21l3-6 3 2v4M6 12l3-4 4 1 2 3 3 1M11 15l-1-5"/>',
  gym: '<path d="M2 12h20M5 8v8M8 6v12M16 6v12M19 8v8"/>',
  scale: '<rect x="3" y="4" width="18" height="16" rx="4"/><path d="M8.5 10a3.5 3.5 0 0 1 7 0M12 10l1.5-2"/>',
  flame: '<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 .3 1.6 1 2.5 2 3 0-3 0-5.5.5-8z"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  clock: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  food: '<path d="M12 7c-1-2-3-2.5-4.5-2C5 6 4 9 4.5 12c.6 4 3.5 8 5.5 8 1 0 1.3-.5 2-.5s1 .5 2 .5c2 0 4.9-4 5.5-8 .5-3-.5-6-3-7-1.5-.5-3.5 0-4.5 2z"/><path d="M12 7c0-2 1-3.5 3-4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  down: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
  mountain: '<path d="M3 20 9.5 9l4 6 2.5-4L21 20z"/>',
  back: '<path d="m15 5-7 7 7 7"/>',
  fwd: '<path d="m9 5 7 7-7 7"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="3"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m14 6 4 4"/>',
};
const icon = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
const AREA_ICON = { Weight: 'scale', Goal: 'target', Nutrition: 'food', Running: 'run', Gym: 'gym' };

function ring(pct, inner, size = 112) {
  const r = (size - 12) / 2, c = 2 * Math.PI * r, h = size / 2;
  return `<div class="ring-wrap"><svg class="ring" viewBox="0 0 ${size} ${size}" width="100%" height="100%" aria-hidden="true">
    <circle cx="${h}" cy="${h}" r="${r}" class="ring-bg"/>
    <circle cx="${h}" cy="${h}" r="${r}" class="ring-fg" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - Math.max(0, Math.min(1, pct)))).toFixed(1)}" transform="rotate(-90 ${h} ${h})"/>
  </svg><div class="ring-in">${inner}</div></div>`;
}

// ---------- insights: short and to the point ----------
function insights() {
  const out = [];
  const w = on('weight') ? weights() : [], p = state.profile, today = C.isoDate();
  if (w.length) {
    const kg = w[w.length - 1].kg;
    const t = C.weightTrend(w);
    const g = C.rateGuide(p.goalType, kg);
    if (t) {
      const rate = t.perWeek;
      let txt = `${rate >= 0 ? 'Gaining' : 'Losing'} ${Math.abs(C.round(rate, 2))} kg a week. `;
      if (p.goalType === 'gain') {
        txt += rate < g.lo ? `For a lean gain aim for ${C.round(g.lo, 2)}–${C.round(g.hi, 2)} kg: eat about ${n0(((g.lo - rate) * C.KCAL_PER_KG) / 7)} kcal more a day.`
          : rate > g.hi ? `A bit fast for a lean gain; trim about ${n0(((rate - g.hi) * C.KCAL_PER_KG) / 7)} kcal a day.`
            : `Right on pace for a lean gain.`;
      } else if (p.goalType === 'lose') {
        txt += rate > g.hi ? `Eat about ${n0(((rate - g.hi) * C.KCAL_PER_KG) / 7)} kcal less a day to reach a steady loss.` : `A good, steady pace.`;
      }
      out.push({ area: 'Weight', text: txt });
    }
    const since = C.daysBetween(w[w.length - 1].date, today);
    if (since >= 7) out.push({ area: 'Weight', text: `No weigh-in for ${since} days. Weigh in 3–4 mornings a week.` });
    const gp = goalProgress();
    if (gp && t && Math.abs(gp.left) > 0.1) {
      if (Math.sign(gp.left) === Math.sign(t.perWeek) && Math.abs(t.perWeek) > 0.02) {
        const weeks = gp.left / t.perWeek;
        out.push({ area: 'Goal', text: `On track to hit ${gp.goal} kg around ${C.fmtDate(C.addDays(today, Math.round(weeks * 7)), true)}.` });
      } else out.push({ area: 'Goal', text: `Your trend is moving away from ${gp.goal} kg.` });
    }
    out.push({ area: 'Nutrition', text: `Aim for ${n0(1.6 * kg)}–${n0(2.2 * kg)} g of protein a day.` });
  }
  const runs = state.runs;
  if (!runs.length) out.push({ area: 'Running', text: 'Import your Strava runs on the Running tab.' });
  else {
    const lr = C.loadRatio(runs);
    if (lr && lr.ratio > 1.4) out.push({ area: 'Running', text: `Big jump in the last 7 days (${C.round(lr.acute)} km). Take a few easier days.` });
    const wk = C.weeklyKm(runs, 2);
    if (wk[0].km > 0) out.push({ area: 'Running', text: `Keep next week under ${C.round(wk[0].km * 1.1)} km.` });
    const pa = paceAnalysis();
    if (pa) { const pn = paceNotes(pa).filter((x) => x.icon === 'trend' || x.icon === 'heart'); pn.slice(0, 2).forEach((x) => out.push({ area: 'Running', text: x.text })); }
    const five = raceTimes()[0];
    if (five) out.push({ area: 'Running', text: `5K: ${C.fmtDuration(five.time)}${five.estimated ? ' (estimated)' : ''}${five.pct != null ? `, faster than ${five.pct}% of runners your age` : ''}.` });
  }
  const lifts = liftSummaries();
  if (!lifts.length) out.push({ area: 'Gym', text: 'Write your routine on the Gym tab.' });
  else {
    const missed = {};
    for (const [date, lg] of Object.entries(state.gym.log || {})) if (C.daysBetween(date, today) < 28) lg.exercises.filter((e) => !e.done).forEach((e) => { missed[e.name] = (missed[e.name] || 0) + 1; });
    const top = Object.entries(missed).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([n, c]) => `${n} ${c}×`);
    if (top.length) out.push({ area: 'Gym', text: `Skipped in the last 4 weeks: ${top.join(', ')}.` });
    const stale = lifts.filter((l) => C.daysBetween(l.lastUp || l.base.date, today) >= 14 && l.cur.weight > 0);
    if (stale.length) out.push({ area: 'Gym', text: `${stale.slice(0, 2).map((l) => l.name).join(' and ')}: try +2.5 kg.` });
    const up = lifts.filter((l) => l.diff > 0);
    if (up.length) out.push({ area: 'Gym', text: `${up.length} of ${lifts.length} lifts above baseline, up ${C.round((up.reduce((s, l) => s + l.pct, 0) / up.length) * 100, 0)} % on average.` });
  }
  return out.filter((i) => on({ Weight: 'weight', Goal: 'weight', Nutrition: 'weight', Running: 'run', Gym: 'gym' }[i.area] || 'weight'));
}

function racePredictions() {
  const today = C.isoDate();
  const recent = state.runs.filter((r) => r.distance >= 3000 && C.daysBetween(r.date, today) <= 90);
  let best = null, bestV = 0;
  for (const r of recent) { const v = C.vdot(r.distance, r.movingTime); if (v && v > bestV) { bestV = v; best = r; } }
  if (!best) return null;
  return { from: best, vdot: bestV, p5: C.riegel(best.movingTime, best.distance, 5000), p10: C.riegel(best.movingTime, best.distance, 10000), phm: C.riegel(best.movingTime, best.distance, 21097.5) };
}

// Your best actual effort at a distance (a run of that length, up to 15 % longer, in the last
// 90 days, timed at its average pace); falls back to an estimate from your best recent run.
function bestEffort(dist) {
  const today = C.isoDate();
  let best = null;
  for (const r of state.runs) {
    if (r.distance < dist * 0.99 || r.distance > dist * 1.15 || C.daysBetween(r.date, today) > 90) continue;
    const t = (r.movingTime * dist) / r.distance;
    if (!best || t < best.time) best = { time: t, run: r };
  }
  return best;
}
function raceTimes() {
  const pred = racePredictions(), a = age(), sex = state.profile.sex;
  return [[5000, '5K', 'p5'], [10000, '10K', 'p10'], [21097.5, 'Half marathon', 'phm']].map(([d, label, k]) => {
    const real = bestEffort(d);
    const time = real ? real.time : pred ? pred[k] : null;
    if (time == null) return null;
    return { d, label, time, estimated: !real, pct: a != null && sex ? C.runPercentile(d, time, a, sex) : null };
  }).filter(Boolean);
}
function runProgress() {
  const runs = [...state.runs].sort((a, b) => (a.date + (a.time || '') < b.date + (b.time || '') ? -1 : 1));
  if (runs.length < 2) return [];
  const out = [], today = C.isoDate();
  const paceOfSet = (set) => set.reduce((x, r) => x + r.movingTime, 0) / (set.reduce((x, r) => x + r.distance, 0) / 1000);
  if (runs.length >= 6) {
    const n = Math.min(5, Math.floor(runs.length / 2));
    const first = paceOfSet(runs.slice(0, n)), last = paceOfSet(runs.slice(-n));
    out.push({ icon: 'trend', text: last < first
      ? `Your pace has improved ${C.round(((first - last) / first) * 100, 0)}%: ${C.fmtPace(first)}/km over your first ${n} runs, ${C.fmtPace(last)}/km over your last ${n}.`
      : `Your last ${n} runs averaged ${C.fmtPace(last)}/km, vs ${C.fmtPace(first)}/km over your first ${n}.` });
  }
  const fastest = runs.filter((r) => r.distance >= 2000).reduce((a, b) => (!a || C.paceOf(b) < C.paceOf(a) ? b : a), null);
  if (fastest) out.push({ icon: 'bolt', text: `Fastest pace: ${C.fmtPace(C.paceOf(fastest))}/km over ${C.round(fastest.distance / 1000, 2)} km on ${C.fmtDate(fastest.date)}.` });
  const longest = runs.reduce((a, b) => (b.distance > a.distance ? b : a));
  out.push({ icon: 'mountain', text: `Longest run: ${C.round(longest.distance / 1000, 2)} km on ${C.fmtDate(longest.date)}.` });
  const km = (from, to) => runs.filter((r) => r.date > C.addDays(today, -from) && r.date <= C.addDays(today, -to)).reduce((x, r) => x + r.distance / 1000, 0);
  const k1 = km(30, 0), k0 = km(60, 30);
  if (k1 || k0) out.push({ icon: 'run', text: `${C.round(k1, 1)} km in the last 30 days${k0 ? `, ${k1 >= k0 ? 'up' : 'down'} from ${C.round(k0, 1)} km the month before` : ''}.` });
  const n4 = runs.filter((r) => r.date > C.addDays(today, -28)).length;
  out.push({ icon: 'clock', text: `${n4} run${n4 === 1 ? '' : 's'} in the last 4 weeks.` });
  const total = runs.reduce((x, r) => x + r.distance / 1000, 0);
  out.push({ icon: 'target', text: `${C.round(total, 1)} km over ${runs.length} runs since ${C.fmtDate(runs[0].date, true)}.` });
  return out;
}

// ---------- pace analysis ----------
const ZONES = [
  ['easy', 'Easy', 'Most of your running. Comfortable, you can talk.'],
  ['marathon', 'Marathon', 'Steady long efforts.'],
  ['threshold', 'Threshold', 'Comfortably hard, about 20 minutes or tempo blocks.'],
  ['interval', 'Interval', '3–5 minute repeats with jog recoveries.'],
  ['rep', 'Repetition', 'Short fast repeats of 200–400 m.'],
];
// Which training zone a pace falls in (s/km), from the boundaries between zone paces.
function zoneOf(pace, z) {
  if (pace >= z.easy[0]) return 'Easy';
  if (pace >= (z.marathon + z.threshold) / 2) return 'Marathon';
  if (pace >= (z.threshold + z.interval) / 2) return 'Threshold';
  if (pace >= (z.interval + z.rep) / 2) return 'Interval';
  return 'Repetition';
}
const sortedRuns = () => [...state.runs].filter((r) => r.distance >= 1000 && r.movingTime > 0).sort((a, b) => (a.date + (a.time || '') < b.date + (b.time || '') ? -1 : 1));

function paceAnalysis() {
  const runs = sortedRuns(), today = C.isoDate();
  if (!runs.length) return null;
  const pred = racePredictions();
  const zones = pred ? C.trainingPaces(pred.vdot) : null;
  const out = { runs, zones, pred, notes: [] };
  const inLast = (from, to = 0) => runs.filter((r) => C.daysBetween(r.date, today) < from && C.daysBetween(r.date, today) >= to);

  // trend over the last 90 days: seconds per km gained or lost each month
  const recent = inLast(90);
  if (recent.length >= 4 && C.daysBetween(recent[0].date, recent[recent.length - 1].date) >= 14) {
    const t0 = C.parseISO(recent[0].date).getTime();
    const lr = C.linreg(recent.map((r) => ({ x: (C.parseISO(r.date).getTime() - t0) / C.DAY_MS, y: C.paceOf(r) })));
    out.trend = { perMonth: lr.slope * 30, n: recent.length };
  }
  const last4 = inLast(28), prev4 = inLast(56, 28);
  out.last4 = last4.length ? C.paceOfRuns(last4) : null;
  out.prev4 = prev4.length ? C.paceOfRuns(prev4) : null;

  // pace by distance
  out.bands = [[1, 5, 'Under 5 km'], [5, 8, '5–8 km'], [8, 12, '8–12 km'], [12, 99, '12 km+']].map(([lo, hi, label]) => {
    const set = runs.filter((r) => r.distance / 1000 >= lo && r.distance / 1000 < hi);
    return set.length ? { label, n: set.length, avg: C.paceOfRuns(set), best: Math.min(...set.map(C.paceOf)) } : null;
  }).filter(Boolean);

  // easy share (last 4 weeks), against the ~80 % easy most plans use (Seiler 2010)
  if (zones && last4.length >= 3) {
    const easy = last4.filter((r) => C.paceOf(r) >= zones.easy[0]).length;
    out.easyShare = { easy, n: last4.length, pct: easy / last4.length };
  }

  // consistency of your last 10 runs
  const ten = runs.slice(-10);
  if (ten.length >= 5) { const ps = ten.map(C.paceOf); out.spread = C.stdev(ps); }

  // pacing inside runs, from km splits
  const typed = runs.map((r) => ({ r, s: C.splitType(r) })).filter((x) => x.s);
  if (typed.length >= 2) {
    const c = { negative: 0, even: 0, positive: 0 };
    typed.forEach((x) => c[x.s.type]++);
    out.pacing = { ...c, n: typed.length, avgDiff: typed.reduce((s, x) => s + x.s.diff, 0) / typed.length };
  }
  let fastKm = null;
  for (const r of runs) for (const s of C.fullSplits(r)) { const p = s.movingTime / (s.distance / 1000); if (!fastKm || p < fastKm.pace) fastKm = { pace: p, run: r }; }
  out.fastKm = fastKm;

  // hills: how much a climb slows each km, against that run's average
  const pts = [];
  for (const r of runs) { const avg = C.paceOf(r); for (const s of C.fullSplits(r)) if (s.elev != null) pts.push({ x: s.elev, y: s.movingTime / (s.distance / 1000) - avg }); }
  if (pts.length >= 12 && pts.some((p) => p.x >= 8)) out.hill = C.linreg(pts).slope * 10; // s/km per 10 m climbed

  // time of day
  const byTime = (f) => runs.filter((r) => r.time && f(parseInt(r.time, 10)));
  const am = byTime((h) => h < 12), pm = byTime((h) => h >= 15);
  if (am.length >= 3 && pm.length >= 3) out.timeOfDay = { am: C.paceOfRuns(am), pm: C.paceOfRuns(pm), nAm: am.length, nPm: pm.length };

  // fitness change: best VDOT in the last 45 days vs the 45 before
  const best = (set) => Math.max(0, ...set.filter((r) => r.distance >= 3000).map((r) => C.vdot(r.distance, r.movingTime) || 0));
  const vNow = best(inLast(45)), vThen = best(inLast(90, 45));
  if (vNow && vThen) out.fitness = { now: vNow, then: vThen, t5now: raceFromVdot(vNow), t5then: raceFromVdot(vThen) };
  return out;
}
// 5K time for a VDOT (searches the time that gives that VDOT).
function raceFromVdot(v, dist = 5000) {
  let lo = 600, hi = 7200;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (C.vdot(dist, mid) > v) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

// Plain-language points drawn from the analysis, most useful first.
function paceNotes(a) {
  const n = [], f = C.fmtPace;
  if (a.trend) {
    const s = Math.round(Math.abs(a.trend.perMonth));
    n.push({ icon: 'trend', text: s < 3 ? `Your pace has held steady over the last 90 days (${a.trend.n} runs).`
      : a.trend.perMonth < 0 ? `Getting faster: about ${s} s/km quicker each month over the last 90 days.`
        : `About ${s} s/km slower each month over the last 90 days. Tiredness, heat or more easy running can all do this.` });
  }
  if (a.last4 && a.prev4) {
    const d = Math.round(a.prev4 - a.last4);
    n.push({ icon: 'clock', text: `Last 4 weeks: ${f(a.last4)}/km on average, ${Math.abs(d) < 2 ? 'the same as' : d > 0 ? `${d} s/km faster than` : `${-d} s/km slower than`} the 4 weeks before.` });
  }
  if (a.fitness && Math.abs(a.fitness.now - a.fitness.then) >= 0.5) {
    const up = a.fitness.now > a.fitness.then;
    n.push({ icon: 'bolt', text: `Fitness ${up ? 'up' : 'down'}: your best recent runs point to a ${C.fmtDuration(a.fitness.t5now)} 5K, ${up ? 'down' : 'up'} from ${C.fmtDuration(a.fitness.t5then)} six weeks earlier.` });
  }
  if (a.easyShare) {
    const p = Math.round(a.easyShare.pct * 100);
    n.push({ icon: 'heart', text: p >= 70 ? `${p}% of your runs in the last 4 weeks were at easy pace. That's the balance most plans aim for (about 80%).`
      : `Only ${a.easyShare.easy} of your ${a.easyShare.n} runs in the last 4 weeks were at easy pace (slower than ${f(a.zones.easy[0])}/km). Most plans keep about 80% easy, so you have the energy to run your hard days properly.` });
  }
  if (a.pacing) {
    const { negative, even, positive, n: tot } = a.pacing;
    n.push({ icon: 'run', text: positive > tot / 2 ? `You tend to slow down: ${positive} of ${tot} runs had a slower second half (by ${Math.round(a.pacing.avgDiff * 100)}% on average). Starting a little slower usually gives a faster finish.`
      : negative >= tot / 2 ? `Good pacing: ${negative} of ${tot} runs had a faster second half (negative splits).`
        : `Even pacing: ${even + negative} of ${tot} runs held their pace or finished faster.` });
  }
  if (a.spread != null) {
    const s = Math.round(a.spread);
    n.push({ icon: 'target', text: s <= 12 ? `Your last 10 runs were all within about ${s} s/km of each other. Mixing in some easier and some faster days builds fitness better than one pace.` : `Your pace varies by about ${s} s/km across your last 10 runs, so you're mixing easy and hard days.` });
  }
  if (a.hill != null && a.hill > 0) n.push({ icon: 'mountain', text: `Hills cost you about ${Math.round(a.hill)} s/km for every 10 m climbed in a km.` });
  if (a.timeOfDay) {
    const d = Math.round(a.timeOfDay.am - a.timeOfDay.pm);
    if (Math.abs(d) >= 5) n.push({ icon: 'clock', text: `You run ${Math.abs(d)} s/km faster in the ${d > 0 ? 'afternoon and evening' : 'morning'} (${f(Math.min(a.timeOfDay.am, a.timeOfDay.pm))}/km vs ${f(Math.max(a.timeOfDay.am, a.timeOfDay.pm))}/km).` });
  }
  if (a.fastKm) n.push({ icon: 'bolt', text: `Fastest single km: ${f(a.fastKm.pace)} on ${C.fmtDate(a.fastKm.run.date)}.` });
  return n;
}

function paceSection(a) {
  if (!a) return '';
  const notes = paceNotes(a), f = C.fmtPace;
  return `<section class="card">
    <div class="card-head"><h2>Pace</h2><span class="aside">${a.last4 ? `${f(a.last4)}/km last 4 weeks` : ''}</span></div>
    <div id="pace-chart" class="chart"></div>
    <p class="fine chart-key">Each dot is a run; higher is faster. The line is your trend.</p>
    ${notes.length ? `<ul class="insights">${notes.map((i) => `<li><span class="ins-ic">${icon(i.icon)}</span><div><p>${esc(i.text)}</p></div></li>`).join('')}</ul>` : ''}
  </section>
  ${a.zones ? `<section class="card">
    <div class="card-head"><h2>Your training paces</h2></div>
    <table class="zones"><tbody>${ZONES.map(([k, l, d]) => `<tr><th>${l}<small>${d}</small></th><td>${k === 'easy' ? `${f(a.zones.easy[0])}–${f(a.zones.easy[1])}` : f(a.zones[k])}<small>/km</small></td></tr>`).join('')}</tbody></table>
    <p class="fine">From your ${C.round(a.pred.from.distance / 1000, 2)} km on ${C.fmtDate(a.pred.from.date)} (VDOT ${C.round(a.pred.vdot, 1)}, Daniels' Running Formula). They update as you get faster.</p>
  </section>` : ''}
  ${a.bands.length > 1 ? `<section class="card">
    <div class="card-head"><h2>Pace by distance</h2></div>
    <table class="zones bands"><thead><tr><th></th><th>Average</th><th>Best</th></tr></thead><tbody>${a.bands.map((b) => `<tr><th>${b.label}<small>${b.n} run${b.n === 1 ? '' : 's'}</small></th><td>${f(b.avg)}</td><td>${f(b.best)}</td></tr>`).join('')}</tbody></table>
  </section>` : ''}`;
}

// How one run compares with the rest.
function runCompare(r) {
  const a = paceAnalysis(), pace = C.paceOf(r), out = [];
  if (!a) return '';
  const similar = a.runs.filter((x) => x.id !== r.id && Math.abs(x.distance - r.distance) <= Math.max(1500, r.distance * 0.25));
  if (similar.length >= 2) {
    const avg = C.paceOfRuns(similar), d = Math.round(avg - pace);
    const rank = [...similar, r].sort((x, y) => C.paceOf(x) - C.paceOf(y)).findIndex((x) => x.id === r.id) + 1;
    out.push(`${Math.abs(d) < 3 ? 'About your usual pace' : d > 0 ? `${d} s/km faster than usual` : `${-d} s/km slower than usual`} for runs this long (${f2(avg)}/km over ${similar.length}). ${rank === 1 ? 'Your fastest at this distance.' : `Number ${rank} of ${similar.length + 1}.`}`);
  }
  if (a.zones) out.push(`${zoneOf(pace, a.zones)} pace for you.`);
  const st = C.splitType(r);
  if (st) out.push(st.type === 'negative' ? `Negative split: second half ${Math.round(-st.diff * 100)}% faster.` : st.type === 'positive' ? `Second half ${Math.round(st.diff * 100)}% slower than the first.` : 'Even pacing from start to finish.');
  const sp = C.fullSplits(r);
  if (sp.length >= 2) {
    const ps = sp.map((s) => s.movingTime / (s.distance / 1000)), i = ps.indexOf(Math.min(...ps));
    out.push(`Fastest km: km ${i + 1} at ${f2(ps[i])}/km. Slowest: ${f2(Math.max(...ps))}/km.`);
  }
  return out.length ? `<ul class="compare">${out.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '';
}
const f2 = (p) => C.fmtPace(p);

// ---------- views ----------
const header = (title, right = '') => `<header class="top"><h1>${title}</h1><div class="top-actions">${right}</div></header>`;

function viewHome() {
  const p = state.profile, w = weights(), today = C.isoDate();
  const d = new Date();
  const kg = latestKg();
  const t = C.weightTrend(w);
  const gp = goalProgress();
  const e = energy();
  const wk = C.weeklyKm(state.runs, 2)[0]; // last week: Strava archives run about a week behind
  const ws = C.weekStart(today);
  const logs = state.gym.log || {};
  const doneDates = Object.keys(logs).filter((dt) => logs[dt].finished);
  const skipped = new Set(Object.keys(logs).filter((dt) => !logs[dt].finished && logs[dt].exercises.some((e) => !e.done)));
  const gymThisWeek = doneDates.filter((dt) => dt >= ws && dt <= C.addDays(ws, 6)).length;
  // which days this week had a run or a gym session
  const active = new Set([...(on('run') ? state.runs.map((r) => r.date) : []), ...(on('gym') ? doneDates : [])]);
  const days = DAYS.map((k, i) => { const date = C.addDays(ws, i); return { k, date, on: active.has(date), skip: !active.has(date) && skipped.has(date), today: date === today }; });
  const activeCount = days.filter((x) => x.on).length;
  const ins = insights();

  const ringHtml = `<button class="ring-set" data-action="goal" aria-label="${gp ? 'Change goal weight' : 'Set a goal weight'}">${gp
    ? ring(gp.pct, `<b>${Math.round(gp.pct * 100)}%</b><span>to ${gp.goal} kg</span>`)
    : ring(0, `${icon('target')}<span>Set goal</span>`)}</button>`;

  return `
  <header class="top">
    <div><p class="hello">${p.name ? `Hello, ${esc(p.name)}` : 'Hello'}</p><p class="today">${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()]}, ${d.getDate()} ${C.MONTHS[d.getMonth()]}</p></div>
    <button class="icon-btn" data-action="open-settings" aria-label="Settings">${icon('gear')}</button>
  </header>

  ${on('weight') ? `<section class="hero">
    <div class="hero-grid">
      <div>
        <p class="hero-label">Body weight</p>
        <p class="hero-num">${kg ?? '–'}<small>kg</small></p>
        <div class="hero-chips">${t ? `<span class="chip">${icon('trend')}${C.signed(t.perWeek, 2)} kg/wk</span>` : ''}<button class="chip lime-chip" data-action="quick-weight">${icon('plus')}Log weight</button></div>
      </div>
      ${ringHtml}
    </div>
    ${gp ? `<div class="hero-foot"><span>Start <b>${gp.start} kg</b></span><span><b>${Math.abs(C.round(gp.left, 1))} kg</b> to go</span></div>` : ''}
  </section>` : ''}

  ${on('run') || on('gym') ? `<section class="card">
    <div class="card-head"><h2>This week</h2><span class="aside">${activeCount} of 7 days active</span></div>
    <div class="week-dots">${days.map((x) => `<span class="wd${x.on ? ' on' : ''}${x.skip ? ' skip' : ''}${x.today ? ' today' : ''}" title="${C.fmtDay(x.date)}${x.skip ? ', workout skipped' : ''}">${x.on ? icon('check') : x.skip ? icon('x') : DAY_NAME[x.k][0]}</span>`).join('')}</div>
    <div class="week-bar"><span style="width:${(activeCount / 7) * 100}%"></span></div>
  </section>` : ''}

  <div class="tiles" style="grid-template-columns:repeat(${MODULES.filter(([m]) => on(m)).length}, 1fr)">
    ${on('run') ? `<button class="tile" data-tab="run">${icon('run')}<span class="tile-lab">Running</span><span class="tile-num">${C.round(wk.km, 1)}<small>km</small></span><span class="tile-sub">${p.weeklyRunKm ? `of ${p.weeklyRunKm} km last week` : `last week, ${wk.count} run${wk.count === 1 ? '' : 's'}`}</span></button>` : ''}
    ${on('gym') ? `<button class="tile" data-tab="gym">${icon('gym')}<span class="tile-lab">Gym</span><span class="tile-num">${gymThisWeek}</span><span class="tile-sub">session${gymThisWeek === 1 ? '' : 's'} this week</span></button>` : ''}
    ${on('weight') ? `<button class="tile" data-tab="weight">${icon('scale')}<span class="tile-lab">Weekly avg</span><span class="tile-num">${weekDelta()}</span><span class="tile-sub">vs last week</span></button>` : ''}
  </div>

  ${ins.length ? `<section class="card">
    <div class="card-head"><h2>Insights</h2></div>
    <ul class="insights">${ins.map((i) => `<li><span class="ins-ic">${icon(AREA_ICON[i.area] || 'bolt')}</span><div><b>${i.area}</b><p>${esc(i.text)}</p></div></li>`).join('')}</ul>
  </section>` : ''}`;
}
function weekDelta() {
  const wa = C.weeklyAverages(weights());
  if (wa.length < 2) return '–';
  const last = wa[wa.length - 1];
  return `${C.signed(last.delta, 1)}<small>kg</small>`;
}

// ----- running -----
function viewRun() {
  const s = state.strava, p = state.profile;
  const runs = runsDesc();
  const weeks = C.weeklyKm(state.runs, 12);
  const cur = weeks[weeks.length - 1], prev = weeks[weeks.length - 2];
  const times = raceTimes();
  const progress = runProgress();
  const pa = paceAnalysis();
  const connected = !!s.refresh;
  const actions = `<button class="btn ghost" data-action="import-open">${icon('down')}Import</button><button class="btn" data-action="add-run">${icon('plus')}Add</button>`;

  let list = '', month = '';
  for (const r of runs) {
    const m = r.date.slice(0, 7);
    if (m !== month) { month = m; const d = C.parseISO(r.date); list += `<li class="month">${C.MONTHS[d.getMonth()]} ${d.getFullYear()}</li>`; }
    const cal = runCal(r), d = C.parseISO(r.date);
    list += `<li><button class="run-row" data-action="open-run" data-id="${esc(r.id)}">
      <span class="run-date"><b>${d.getDate()}</b>${C.WEEKDAYS[d.getDay()]}</span>
      <span class="run-main"><span class="run-name">${esc(r.name || 'Run')}${r.source === 'strava' ? '<i class="src">Strava</i>' : ''}</span>
        <span class="run-meta"><span>${C.round(r.distance / 1000, 2)} km</span><span>${C.fmtDuration(r.movingTime)}</span><span>${C.fmtPace(C.paceOf(r))}/km</span></span></span>
      <span class="run-kcal">+${n0(cal.net)}<small>kcal</small></span>
    </button></li>`;
  }

  return `${header('Running', actions)}
  ${state.runs.some((r) => r.source !== 'manual') ? '<p class="caption run-note">Strava archives can only be downloaded about once a week, so imported runs may be up to a week behind.</p>' : ''}
  ${connected ? `<p class="status">Strava connected. <button class="link" data-action="sync">Sync now</button></p>`
    : runs.length ? '' : `<button class="prompt" data-action="import-open">${icon('down')}Import your runs from Strava</button>`}
  <section class="card">
    <div class="card-head"><p class="big">${C.round(cur.km, 1)}<small>km this week</small></p><span class="aside">${p.weeklyRunKm ? `Goal ${p.weeklyRunKm} km` : `Last week ${C.round(prev.km, 1)} km`}</span></div>
    <div id="km-chart" class="chart"></div>
  </section>
  ${times.length ? `<div class="tiles two">
    ${times.map((x) => `<div class="tile">${icon('clock')}<span class="tile-lab">${x.label}${x.estimated ? ' <i class="est">estimated</i>' : ''}</span><span class="tile-num">${C.fmtDuration(x.time)}</span><span class="tile-sub">${x.pct != null ? `faster than <b>${x.pct}%</b>` : 'add birthday and sex in Settings to rank'}</span></div>`).join('')}
    ${times[0].pct != null ? `<div class="tile">${icon('bolt')}<span class="tile-lab">Your level</span><span class="tile-num lvl">${C.levelName(times[0].pct)}</span><span class="tile-sub">from your 5K</span></div>` : ''}
  </div>
  ${age() != null && state.profile.sex ? `<p class="caption">Compared with ${state.profile.sex === 'female' ? 'women' : 'men'} aged ${age()} (Running Level).</p>` : ''}` : ''}
  ${paceSection(pa)}
  ${progress.length ? `<section class="card">
    <div class="card-head"><h2>Your progress</h2></div>
    <ul class="insights">${progress.map((i) => `<li><span class="ins-ic">${icon(i.icon)}</span><div><p>${esc(i.text)}</p></div></li>`).join('')}</ul>
  </section>` : ''}
  <section class="card flush">
    <div class="card-head pad"><h2>All runs</h2><span class="aside">${runs.length}</span></div>
    ${runs.length ? `<ul class="runs">${list}</ul>` : `<p class="empty pad">No runs yet.</p>`}
  </section>`;
}
function afterRun() {
  const pc = $('#pace-chart');
  if (pc) paceChart(pc, sortedRuns().filter((r) => C.daysBetween(r.date, C.isoDate()) < 180).map((r) => ({ date: r.date, pace: C.paceOf(r) })));
  const weeks = C.weeklyKm(state.runs, 12);
  barChart($('#km-chart'), weeks.map((w, i) => { const d = C.parseISO(w.week); return { label: `${d.getDate()}/${d.getMonth() + 1}`, value: w.km, current: i === weeks.length - 1 }; }), { unit: 'km', goal: state.profile.weeklyRunKm });
}

function runForm(r = {}) {
  return `<h2 id="sheet-title">${r.id ? 'Edit run' : 'Add run'}</h2>
  <form data-form="run" class="form">
    <input type="hidden" name="id" value="${esc(r.id || '')}">
    <label>Name<input name="name" placeholder="Evening run" value="${esc(r.name || '')}"></label>
    <div class="two">
      <label>Date<input type="date" name="date" required max="${C.isoDate()}" value="${r.date || C.isoDate()}"></label>
      <label>Start time<input type="time" name="time" value="${r.time || ''}"></label>
    </div>
    <div class="two">
      <label>Distance (km)<input name="km" inputmode="decimal" required placeholder="5.0" value="${r.distance ? C.round(r.distance / 1000, 2) : ''}"></label>
      <label>Time<input name="dur" required placeholder="28:30" value="${r.movingTime ? C.fmtDuration(r.movingTime) : ''}"></label>
    </div>
    <p class="preview" id="run-preview">Pace and calories show here.</p>
    <button class="btn wide" type="submit">${r.id ? 'Save run' : 'Add run'}</button>
  </form>`;
}
function bindRunPreview() {
  const f = $('form[data-form="run"]');
  const upd = () => {
    const km = parseFloat(f.km.value.replace(',', '.')), sec = C.parseDuration(f.dur.value);
    if (!(km > 0 && sec > 0)) return;
    const run = { distance: km * 1000, movingTime: sec, date: f.date.value || C.isoDate() };
    $('#run-preview').innerHTML = `<b>${C.fmtPace(sec / km)}/km</b> pace, eat back <b>${n0(runCal(run).net)} kcal</b>`;
  };
  f.addEventListener('input', upd); upd();
}

function runDetail(r) {
  const cal = runCal(r);
  const splits = (r.splits || []).filter((s) => s.distance > 100);
  return `<h2 id="sheet-title">${esc(r.name || 'Run')}</h2>
  <p class="muted">${C.fmtDay(r.date)} ${C.parseISO(r.date).getFullYear()}${r.time ? `, ${r.time}` : ''}</p>
  <div class="stats4">
    <div><b>${C.round(r.distance / 1000, 2)}</b><span>km</span></div>
    <div><b>${C.fmtDuration(r.movingTime)}</b><span>time</span></div>
    <div><b>${C.fmtPace(C.paceOf(r))}</b><span>per km</span></div>
    ${r.avgHr ? `<div><b>${Math.round(r.avgHr)}</b><span>avg bpm</span></div>` : `<div><b>${Math.round(r.elev || 0)}</b><span>m climb</span></div>`}
  </div>
  ${runCompare(r)}
  <div class="compensate">${icon('food')}<div><b>${n0(cal.net)} kcal</b><span>to eat back, ${n0(cal.gross)} burned</span></div></div>
  ${r.polyline ? `<div id="map" class="map"></div>` : ''}
  ${splits.length ? `<h3>Splits</h3><table class="splits"><thead><tr><th>km</th><th>Pace</th><th>Climb</th>${splits.some((s) => s.hr) ? '<th>bpm</th>' : ''}</tr></thead><tbody>
    ${splits.map((s, i) => `<tr><td>${i + 1}${s.distance < 950 ? ` <small class="muted">(${Math.round(s.distance)} m)</small>` : ''}</td><td>${C.fmtPace(s.movingTime / (s.distance / 1000))}</td><td>${s.elev != null ? `${s.elev > 0 ? '+' : ''}${Math.round(s.elev)} m` : ''}</td>${splits.some((x) => x.hr) ? `<td>${s.hr ? Math.round(s.hr) : ''}</td>` : ''}</tr>`).join('')}
  </tbody></table>` : r.source === 'strava' && !r.detailed && state.strava.refresh ? `<p class="fine" id="detail-loading">Loading splits from Strava…</p>` : ''}
  <div class="sheet-actions">
    ${r.source === 'manual' ? `<button class="btn ghost" data-action="edit-run" data-id="${esc(r.id)}">Edit</button>` : ''}
    <button class="btn danger" data-action="delete-run" data-id="${esc(r.id)}">${r.source === 'strava' ? 'Remove from app' : 'Delete run'}</button>
  </div>`;
}

let leafletPromise;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  leafletPromise = leafletPromise || new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(css);
    const js = document.createElement('script');
    js.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    js.onload = () => resolve(window.L); js.onerror = reject;
    document.head.appendChild(js);
    setTimeout(() => reject(new Error('timeout')), 8000);
  });
  return leafletPromise;
}
async function drawMap(r) {
  const el = $('#map');
  if (!el) return;
  const pts = S.decodePolyline(r.polyline);
  if (pts.length < 2) { el.remove(); return; }
  try {
    if (!navigator.onLine) throw new Error('offline');
    const L = await loadLeaflet();
    if (!el.isConnected) return;
    const map = L.map(el, { zoomControl: false, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    const line = L.polyline(pts, { color: '#C5F23A', weight: 4, opacity: .95 }).addTo(map);
    L.circleMarker(pts[0], { radius: 6, color: '#0A0B0A', fillColor: '#C5F23A', fillOpacity: 1, weight: 3 }).addTo(map);
    L.circleMarker(pts[pts.length - 1], { radius: 6, color: '#C5F23A', fillColor: '#0A0B0A', fillOpacity: 1, weight: 3 }).addTo(map);
    map.fitBounds(line.getBounds(), { padding: [20, 20] });
  } catch {
    el.classList.add('offline');
    el.innerHTML = routeSvg(pts);
  }
}

function quickWeightSheet() {
  return `<h2 id="sheet-title">Log weight</h2>
  <form data-form="weight" class="form">
    <div class="two">
      <label>Weight (kg)<input name="kg" inputmode="decimal" required placeholder="${latestKg() ?? '65.0'}" autocomplete="off"></label>
      <label>Date<input type="date" name="date" required max="${C.isoDate()}" value="${C.isoDate()}"></label>
    </div>
    <button class="btn wide" type="submit">Save weight</button>
  </form>`;
}
function goalSheet() {
  const p = state.profile;
  return `<h2 id="sheet-title">Goal weight</h2>
  <form data-form="goal" class="form">
    <div class="two">
      <label>Goal (kg)<input name="goalWeight" inputmode="decimal" placeholder="72" value="${p.goalWeight ?? ''}"></label>
      <label>Aim<select name="goalType">${[['gain', 'Gain (lean)'], ['maintain', 'Maintain'], ['lose', 'Lose fat']].map(([v, l]) => `<option value="${v}" ${p.goalType === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    <button class="btn wide" type="submit">Save goal</button>
  </form>`;
}

// ----- weight -----
function viewWeight() {
  const w = weights(), p = state.profile;
  const kg = latestKg();
  const t = C.weightTrend(w);
  const wa = C.weeklyAverages(w).reverse();
  const ranges = [['1m', '1M'], ['3m', '3M'], ['6m', '6M'], ['all', 'All']];

  return `${header('Weight', `<button class="btn ghost" data-action="paste-weights">${icon('down')}Paste</button>`)}
  <form data-form="weight" class="weigh-in">
    <label class="kg"><span>Weight (kg)</span><input name="kg" inputmode="decimal" required placeholder="${kg ?? '65.0'}" autocomplete="off"></label>
    <label class="date"><span>Date</span><input type="date" name="date" required max="${C.isoDate()}" value="${C.isoDate()}"></label>
    <button class="btn" type="submit" aria-label="Save weigh-in">${icon('check')}</button>
  </form>
  ${w.length ? `
  <div class="tiles">
    <div class="tile">${icon('scale')}<span class="tile-lab">Now</span><span class="tile-num">${kg}<small>kg</small></span></div>
    <div class="tile">${icon('trend')}<span class="tile-lab">Last 4 weeks</span><span class="tile-num">${t ? C.signed(t.change) : '–'}<small>kg</small></span></div>
    <div class="tile">${icon('bolt')}<span class="tile-lab">Avg per week</span><span class="tile-num">${t ? C.signed(t.perWeek, 2) : '–'}<small>kg</small></span><span class="tile-sub">last 4 weeks</span></div>
  </div>
  <section class="card">
    <div class="seg" role="group" aria-label="Chart range">${ranges.map(([k, l]) => `<button data-action="weight-range" data-range="${k}" aria-pressed="${ui.weightRange === k}">${l}</button>`).join('')}</div>
    <div id="weight-chart" class="chart"></div>
    <p class="legend"><span class="key dot"></span>weigh-in <span class="key dot est"></span>filled in <span class="key line"></span>7-day average${p.goalWeight ? ' <span class="key goal"></span>goal' : ''}</p>
  </section>
  <section class="card flush">
    <div class="card-head pad"><h2>Weekly averages</h2></div>
    <ul class="weeks">${wa.map((x) => {
      const end = C.addDays(x.week, 6);
      const note = x.n ? `${x.n} weigh-in${x.n > 1 ? 's' : ''}${x.est ? `, ${x.est} day${x.est > 1 ? 's' : ''} filled in` : ''}` : 'filled in from nearby weigh-ins';
      return `<li class="week-row${x.n ? '' : ' est'}"><span class="wk">${C.fmtDate(x.week)} – ${C.fmtDate(end)}<small>${note}</small></span><span class="wk-avg">${C.round(x.avg, 2).toFixed(2)}</span><span class="wk-delta ${x.delta > 0 ? 'up' : x.delta < 0 ? 'down' : ''}">${x.delta == null ? '' : C.signed(x.delta, 2)}</span></li>`;
    }).join('')}</ul>
  </section>
  <section class="card flush">
    <details class="entries"><summary class="pad">All weigh-ins (${w.length})</summary>
      <ul>${[...w].reverse().map((x) => `<li><button class="entry" data-action="edit-weight" data-date="${x.date}"><span>${C.fmtDay(x.date)} ${C.parseISO(x.date).getFullYear()}</span><b>${x.kg} kg</b></button></li>`).join('')}</ul>
    </details>
  </section>` : `<button class="prompt" data-action="paste-weights">${icon('down')}Paste in your past weigh-ins</button>`}`;
}
function afterWeight() {
  const el = $('#weight-chart');
  if (!el) return;
  const daily = C.dailySeries(weights());
  const avg = C.movingAvg(daily, 7);
  const days = { '1m': 31, '3m': 92, '6m': 183 }[ui.weightRange];
  const from = days ? C.addDays(C.isoDate(), -days) : '0000';
  const inRange = daily.filter((d) => d.date >= from);
  const dots = inRange.filter((d) => d.real), est = inRange.filter((d) => !d.real), line = avg.filter((d) => d.date >= from);
  const g = state.profile.goalWeight;
  const visibleGoal = g && dots.length && Math.abs(g - dots[dots.length - 1].kg) < Math.max(4, (Math.max(...dots.map((d) => d.kg)) - Math.min(...dots.map((d) => d.kg))) * 1.5);
  if (dots.length < 2) { el.innerHTML = `<p class="empty">Not enough weigh-ins in this range.</p>`; return; }
  weightChart(el, { dots, est, line, goal: g, goalVisible: visibleGoal });
}
function weightEdit(date) {
  const x = state.weights.find((w) => w.date === date);
  return `<h2 id="sheet-title">${C.fmtDay(date)}</h2>
  <form data-form="weight-edit" class="form">
    <input type="hidden" name="orig" value="${date}">
    <div class="two">
      <label>Weight (kg)<input name="kg" inputmode="decimal" required value="${x.kg}"></label>
      <label>Date<input type="date" name="date" required max="${C.isoDate()}" value="${date}"></label>
    </div>
    <button class="btn wide" type="submit">Save weigh-in</button>
  </form>
  <div class="sheet-actions"><button class="btn danger" data-action="delete-weight" data-date="${date}">Delete weigh-in</button></div>`;
}

// Reads pasted weigh-ins in almost any layout: "1  9 March Monday  60" on one line, or a
// table copied from Notes/Numbers where each cell lands on its own line, or "2026-03-09,60.2".
// Each date takes the first weight (25–250) that follows it, before the next date.
const MONTH_KEYS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function parseWeighins(text) {
  const today = C.isoDate(), yNow = +today.slice(0, 4), out = new Map();
  const mon = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
  const re = new RegExp([
    `\\b(\\d{4})-(\\d{1,2})-(\\d{1,2})\\b`,
    `\\b(\\d{1,2})(?:st|nd|rd|th)?[ \\t]+(${mon})[a-z]*\\.?(?:,?[ \\t]+(\\d{4})\\b)?`,
    `\\b(${mon})[a-z]*\\.?[ \\t]+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?[ \\t]+(\\d{4})\\b)?`,
    `\\b(\\d{1,2})\\/(\\d{1,2})(?:\\/(\\d{2,4}))?\\b`,
  ].map((x) => `(?:${x})`).join('|'), 'gi');
  const dates = [];
  for (const m of text.matchAll(re)) {
    let y = null, mo, d;
    if (m[1]) { y = +m[1]; mo = +m[2] - 1; d = +m[3]; }
    else if (m[4]) { d = +m[4]; mo = MONTH_KEYS.indexOf(m[5].slice(0, 3).toLowerCase()); y = m[6] ? +m[6] : null; }
    else if (m[7]) { mo = MONTH_KEYS.indexOf(m[7].slice(0, 3).toLowerCase()); d = +m[8]; y = m[9] ? +m[9] : null; }
    else { d = +m[10]; mo = +m[11] - 1; y = m[12] ? (+m[12] < 100 ? 2000 + +m[12] : +m[12]) : null; }
    dates.push({ start: m.index, end: m.index + m[0].length, y, mo, d });
  }
  const weightsIn = (chunk) => (chunk.match(/\d+(?:[.,]\d+)?/g) || []).map((n) => parseFloat(n.replace(',', '.'))).filter((n) => n >= 25 && n <= 250);
  dates.forEach((x, i) => {
    const after = weightsIn(text.slice(x.end, i + 1 < dates.length ? dates[i + 1].start : text.length));
    // fall back to a weight written before the date on the same line ("60.2 on 9 March")
    const lineStart = text.lastIndexOf('\n', x.start) + 1;
    const before = weightsIn(text.slice(Math.max(lineStart, i ? dates[i - 1].end : 0), x.start));
    const kg = after.length ? after[0] : before[before.length - 1];
    if (kg == null || x.mo < 0) return;
    const iso = (yy) => `${yy}-${String(x.mo + 1).padStart(2, '0')}-${String(x.d).padStart(2, '0')}`;
    let y = x.y;
    if (y == null) { y = yNow; if (iso(y) > today) y--; } // no year given: the most recent such date
    if (new Date(y, x.mo, x.d).getDate() !== x.d || x.mo > 11) return;
    out.set(iso(y), { date: iso(y), kg });
  });
  return [...out.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}
function pasteSheet() {
  return `<h2 id="sheet-title">Paste weigh-ins</h2>
  <p class="fine">One weigh-in per line with a date and weight, like “9 March 60.2” or “2026-03-09 60.2”.</p>
  <form data-form="paste-weights" class="form">
    <textarea name="text" rows="8" class="paste" placeholder="9 March Monday 60&#10;10 March Tuesday 60.1" autocomplete="off"></textarea>
    <p class="preview" id="paste-preview">Paste your list above.</p>
    <button class="btn wide" type="submit">Add weigh-ins</button>
  </form>`;
}
function bindPastePreview() {
  const f = $('form[data-form="paste-weights"]');
  f.text.addEventListener('input', () => {
    const list = parseWeighins(f.text.value);
    $('#paste-preview').innerHTML = list.length ? `Found <b>${list.length}</b> weigh-ins, ${C.fmtDate(list[0].date, true)} to ${C.fmtDate(list[list.length - 1].date, true)}` : 'No dates with weights found yet.';
  });
}

// ----- gym -----
// gym.library[key] = { name, weight, sets, reps, bar, plates }: your exercises and their current weights.
// gym.days[day] = [{ id, key, plan? }]: a weekly plan, so whatever is on Monday repeats every Monday.
// plan = { sets, lo, hi, rest, note }: that weekday's own sets, rep range, rest time and note.
// gym.dayNames[day] = 'Push'. gym.plates = plate weights you own. gym.bar = default bar weight.
const DEFAULT_PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];
const lib = () => state.gym.library;
const libList = () => Object.entries(lib()).map(([key, x]) => ({ key, ...x })).sort((a, b) => a.name.localeCompare(b.name));
const kgs = (n) => `${C.round(n, 2)}`;
const plateText = (x) => (x.equip === 'stack' && x.pins ? `pin ${x.pins} of ${stackOf(x).count}`
  : x.equip !== 'stack' && x.plates && x.plates.length ? `${x.bar ? `${kgs(x.bar)} bar + ` : ''}${x.plates.map(kgs).join(' + ')} a side` : '');
const daysUsing = (key) => DAYS.filter((d) => state.gym.days[d].some((i) => i.key === key));

// Brings older data (exercises stored directly on each day) into the exercise list.
function migrateGym(g) {
  g.library = g.library || {};
  g.dayNames = g.dayNames || {};
  g.skips = g.skips || {}; // { 'YYYY-MM-DD': [exercise keys not done that day] }
  g.plates = g.plates && g.plates.length ? g.plates : [...DEFAULT_PLATES];
  if (g.bar == null) g.bar = 20;
  if (!g.rest) { // gym.rest[day] = true: a rest day in the usual week
    g.rest = {};
    for (const d of DAYS) if (/^rest/i.test(g.dayNames[d] || '') && !(g.days[d] || []).length) g.rest[d] = true;
  }
  for (const [k, h] of Object.entries(g.history || {})) {
    const last = h.entries[h.entries.length - 1];
    if (last && !g.library[k]) g.library[k] = { name: h.name, weight: last.weight, sets: last.sets, reps: last.reps };
  }
  for (const d of DAYS) {
    g.days[d] = (g.days[d] || []).map((x) => {
      if (x.key) return x;
      const k = C.exKey(x.name);
      if (!g.library[k]) g.library[k] = { name: x.name, weight: x.weight, sets: x.sets, reps: x.reps };
      return { id: x.id || uid(), key: k };
    });
  }
  // Day-by-day records: gym.log[date] = { exercises: [{ key, name, weight, sets, reps, done }], finished }.
  // Earlier versions kept finished days and skipped exercises separately; fold them in once.
  g.log = g.log || {};
  if (!g.logV) {
    const dates = new Set([...(g.sessions || []).map((x) => x.date), ...Object.keys(g.skips || {})]);
    for (const date of dates) {
      if (g.log[date]) continue;
      const sess = (g.sessions || []).find((x) => x.date === date), skips = (g.skips || {})[date] || [];
      const whole = sess && sess.status === 'skipped';
      g.log[date] = {
        exercises: (g.days[DAYS[(C.parseISO(date).getDay() + 6) % 7]] || []).filter((i) => g.library[i.key]).map((i) => {
          const x = g.library[i.key];
          return { key: i.key, name: x.name, weight: x.weight, sets: x.sets, reps: x.reps, done: !whole && !skips.includes(i.key) };
        }),
        finished: !!sess && !whole,
      };
    }
    g.logV = 1;
  }
}

const weekdayOf = (date) => DAYS[(C.parseISO(date).getDay() + 6) % 7];
const gymDay = () => weekdayOf(ui.gymDate);
const snap = (key) => { const x = lib()[key]; return { key, name: x.name, weight: x.weight, sets: x.sets, reps: x.reps, done: true }; };
// A date's plan is its weekday's schedule, which repeats every week.
const schedRest = (d) => !!state.gym.rest[d];
const schedItems = (d) => state.gym.days[d].filter((i) => lib()[i.key]);
const schedKeys = (d) => schedItems(d).map((i) => i.key);
const snapItem = (i) => (i.plan ? { ...snap(i.key), sets: i.plan.sets, reps: i.plan.lo, plan: { ...i.plan } } : snap(i.key));
const planFor = (date) => (schedRest(weekdayOf(date)) ? [] : schedItems(weekdayOf(date)).map(snapItem));
const setText = (e) => (e.plan ? `${e.plan.sets} × ${e.plan.lo}${e.plan.hi > e.plan.lo ? `–${e.plan.hi}` : ''}` : `${e.sets} × ${e.reps}`);
// An exercise added without a weight has no history until you record one.
const noWeight = (key, w) => !w && !state.gym.history[key];
const isRest = (date) => { const lg = state.gym.log[date]; return lg ? !!lg.rest : schedRest(weekdayOf(date)); };
// Unfinished days from today on show your current weights; logged days keep theirs.
const live = (e) => { const x = lib()[e.key]; return !x ? e : e.plan ? { ...e, weight: x.weight } : { ...e, weight: x.weight, sets: x.sets, reps: x.reps }; };
function rowsFor(date) {
  const lg = state.gym.log[date];
  if (!lg) return planFor(date);
  return lg.finished || date < C.isoDate() ? lg.exercises : lg.exercises.map(live);
}
// A date gets its own record (a copy of the plan, at that day's weights) the first time you log anything for it.
function ensureLog(date) {
  if (!state.gym.log[date]) state.gym.log[date] = { exercises: planFor(date), finished: false };
  return state.gym.log[date];
}
// A record that's not finished, not changed by hand and has nothing skipped is the same as the plan, so drop it.
function tidyDay(date) {
  const lg = state.gym.log[date];
  if (lg && !lg.finished && !lg.custom && !lg.rest && lg.exercises.every((e) => e.done)) delete state.gym.log[date];
}

function viewGym() {
  const today = C.isoDate(), date = ui.gymDate, day = weekdayOf(date);
  const ws = C.weekStart(date), thisWeek = ws === C.weekStart(today);
  const log = state.gym.log[date];
  const rest = isRest(date);
  const rows = rest ? [] : rowsFor(date);
  const isToday = date === today, past = date < today, canLog = date <= today;
  const doneCount = rows.filter((r) => r.done).length;
  const lifts = liftSummaries();
  const dayName = schedRest(day) ? 'Rest' : state.gym.dayNames[day];
  const chips = DAYS.map((d, i) => {
    const dt = C.addDays(ws, i), lg = state.gym.log[dt], r = isRest(dt);
    const mark = r ? 'rest' : lg ? (lg.finished ? 'fin' : lg.exercises.some((e) => !e.done) ? 'miss' : lg.exercises.length ? 'has' : '') : schedKeys(d).length ? 'has' : '';
    const label = r ? 'Rest' : state.gym.dayNames[d] || '';
    return `<button data-action="gym-date" data-date="${dt}" aria-pressed="${dt === date}" aria-label="${C.fmtDay(dt)}${label ? `, ${esc(label)}` : ''}${lg && lg.finished ? ', logged' : ''}" class="${mark}${dt === today ? ' is-today' : ''}">${DAY_NAME[d][0]}<small>${C.parseISO(dt).getDate()}</small><em>${esc(label)}</em></button>`;
  }).join('');
  const finished = !!(log && log.finished);
  const changed = !!(log && log.custom && !finished);
  const status = rest ? 'Rest day' : finished ? 'Logged' : log && canLog && (log.custom || log.exercises.some((e) => !e.done)) ? 'In progress' : past ? 'Not logged' : 'Planned';
  const tools = finished && !rows.length ? '' : `<div class="day-tools pad">
      ${rows.length ? `<button class="chip-btn" data-action="copy-open" data-date="${date}">${icon('copy')}Copy to…</button>` : ''}
      ${!finished ? `<button class="chip-btn" data-action="copy-from-open" data-date="${date}">${icon('down')}Copy a past day</button>` : ''}
      ${!finished ? (rest ? `<button class="chip-btn" data-action="train-day" data-date="${date}">${icon('gym')}Train this day</button>` : `<button class="chip-btn" data-action="rest-day" data-date="${date}">${icon('moon')}Rest day</button>`) : ''}
    </div>`;
  return `${header('Gym', `<button class="btn ghost" data-action="schedule">${icon('cal')}Schedule</button><button class="btn ghost" data-action="library">${icon('gym')}Exercises</button>`)}
  <div class="week-nav">
    <button class="icon-btn sm" data-action="gym-week" data-dir="-1" aria-label="Previous week">${icon('back')}</button>
    <span>${thisWeek ? 'This week' : `${C.fmtDate(ws)} – ${C.fmtDate(C.addDays(ws, 6))}`}</span>
    ${thisWeek ? '' : '<button class="link" data-action="gym-today">Today</button>'}
    <button class="icon-btn sm" data-action="gym-week" data-dir="1" aria-label="Next week">${icon('fwd')}</button>
  </div>
  <div class="days" role="group" aria-label="Day">${chips}</div>
  <section class="card flush">
    <div class="card-head pad">
      <div><h2>${DAY_NAME[day]} <span class="date-sub">${C.fmtDate(date)}</span>${isToday ? ' <span class="today-tag">Today</span>' : ''}</h2>
        <button class="day-name${dayName ? '' : ' empty-name'}" data-action="name-day">${dayName ? `${esc(dayName)} on your schedule` : `Plan ${DAY_NAME[day]}s`}${icon('pencil')}</button></div>
      <span class="aside${finished ? ' lime' : ''}">${status}</span>
    </div>
    ${rest ? `<div class="rest-card pad">${icon('moon')}<div><b>Rest day</b><p>${log && log.rest ? `Set for ${C.fmtDate(date)} only.` : `${DAY_NAME[day]}s are rest days on your schedule.`}</p></div></div>`
    : rows.length ? `<ul class="exercises">${rows.map((r) => { const x = lib()[r.key], off = !r.done; return `<li class="ex${off ? ' off' : ''}">
      <button class="ex-main" data-action="ex-history" data-key="${esc(r.key)}" data-date="${date}"><span class="ex-name">${esc(r.name)}</span><span class="ex-meta">${off ? "Didn't do" : `${setText(r)}${!past && x && plateText(x) ? `, ${esc(plateText(x))}` : ''}`}</span></button>
      <span class="ex-w">${noWeight(r.key, r.weight) ? '–' : `${kgs(r.weight)}<small>kg</small>`}</span>
      ${canLog && !finished ? `<button class="skip-btn${off ? ' on' : ''}" data-action="skip-ex" data-key="${esc(r.key)}" data-date="${date}" aria-pressed="${off}" aria-label="${off ? `Undo: mark ${esc(r.name)} as done` : `Mark ${esc(r.name)} as not done`}">${off ? 'Undo' : "Didn't do"}</button>` : ''}
      ${!past && x ? `<button class="inc-btn" data-action="increase" data-key="${esc(r.key)}" aria-label="Record an increase for ${esc(r.name)}">${icon('plus')}</button>` : ''}
      ${!off && r.plan && (r.plan.rest || r.plan.note) ? `<p class="ex-note">${[r.plan.rest && `Rest ${r.plan.rest}.`, r.plan.note].filter(Boolean).map(esc).join(' ')}</p>` : ''}
    </li>`; }).join('')}</ul>` : `<p class="empty pad">${log ? 'Nothing on this day.' : `Nothing on your schedule for ${DAY_NAME[day]}s.`}</p>`}
    ${!rest && !finished ? `<div class="add-day pad"><button class="btn ghost wide-add" data-action="pick-open" data-date="${date}">${icon('plus')}Add exercise to this day</button></div>` : ''}
    ${changed ? `<p class="fine pad plan-note">Changed for ${C.fmtDate(date)} only. <button class="link" data-action="reset-day" data-date="${date}">Go back to the schedule</button></p>` : ''}
    ${rows.length && canLog ? `<div class="ex-actions">${finished
      ? `<div class="session-state">${icon('check')}${isToday ? 'Workout done' : 'Logged'}${doneCount < rows.length ? `, ${doneCount} of ${rows.length}` : ''}<button class="link" data-action="undo-session" data-date="${date}">Undo</button></div>`
      : `<button class="btn wide" data-action="workout-done" data-date="${date}">${icon('check')}${isToday ? 'Finish workout' : `Log ${DAY_NAME[day]} ${C.fmtDate(date)}`}${doneCount < rows.length ? ` (${doneCount} of ${rows.length})` : ''}</button>`}</div>`
      : !canLog && rows.length && !changed ? `<p class="fine pad plan-note">From your schedule. Changes here only affect ${C.fmtDate(date)}.</p>` : ''}
    ${tools}
  </section>
  <section class="card flush">
    <div class="card-head pad"><h2>Progress</h2><span class="aside">since baseline</span></div>
    ${lifts.length ? `<ul class="lifts">${lifts.map((l) => `<li><button class="lift" data-action="ex-history" data-key="${esc(l.key)}">
      <span class="lift-name">${esc(l.name)}<small>${kgs(l.base.weight)} → ${kgs(l.cur.weight)} kg</small></span>
      ${sparkline(l.entries.map((e) => e.weight))}
      <span class="lift-diff ${l.diff > 0 ? 'up' : l.diff < 0 ? 'down' : ''}">${C.signed(l.diff, 1)}<small>${l.base.weight ? `${l.diff >= 0 ? '+' : '−'}${Math.abs(Math.round(l.pct * 100))} %` : 'kg'}</small></span>
    </button></li>`).join('')}</ul>` : `<p class="empty pad">Add exercises to start tracking.</p>`}
  </section>`;
}

// ----- weekly schedule: each date starts from its weekday here -----
function scheduleSheet() {
  return `<h2 id="sheet-title">Schedule</h2>
  <p class="muted">Your usual week. Each date on the calendar starts from its weekday here, and it repeats every week. Changes you make on a single date don't change the schedule.</p>
  <ul class="lib-list">${DAYS.map((d) => { const r = schedRest(d), keys = schedKeys(d); return `<li><button class="lib-row" data-action="sched-day" data-day="${d}">
    <span>${DAY_NAME[d]}<small>${r ? 'Rest day' : keys.length ? esc(keys.map((k) => lib()[k].name).join(', ')) : 'Nothing yet'}</small></span><b>${r ? 'Rest' : esc(state.gym.dayNames[d] || '')}</b></button></li>`; }).join('')}</ul>
  <label class="btn ghost wide file">Load a workout plan file<input type="file" data-action="import" hidden></label>`;
}
function schedDaySheet(d) {
  const r = schedRest(d), keys = schedKeys(d);
  return `<button class="link back-link" data-action="schedule">${icon('back')}Schedule</button>
  <h2 id="sheet-title">${DAY_NAME[d]}s</h2>
  <div class="seg seg2" role="group" aria-label="Type of day">
    <button type="button" data-action="sched-rest" data-day="${d}" data-rest="0" aria-pressed="${!r}">Training</button>
    <button type="button" data-action="sched-rest" data-day="${d}" data-rest="1" aria-pressed="${r}">Rest day</button>
  </div>
  ${r ? `<p class="muted">Nothing is planned on ${DAY_NAME[d]}s. You can still add exercises to a single date from the calendar.</p>` : `
  <form data-form="day-name" class="form">
    <input type="hidden" name="day" value="${d}">
    <label>What you train<input name="name" maxlength="30" placeholder="Push, Legs, Back & biceps…" value="${esc(state.gym.dayNames[d] || '')}" autocomplete="off"></label>
    <div class="quick">${['Push', 'Pull', 'Legs', 'Upper', 'Lower', 'Full body', 'Cardio'].map((n) => `<button type="button" class="plate" data-name="${n}">${n}</button>`).join('')}</div>
    <button class="btn ghost" type="submit">Save name</button>
  </form>
  <h3>Exercises</h3>
  ${keys.length ? `<ul class="lib-list">${schedItems(d).map((i) => { const k = i.key; return `<li class="sched-ex"><button class="sched-edit" data-action="sched-plan" data-day="${d}" data-key="${esc(k)}">${esc(lib()[k].name)}<small>${noWeight(k, lib()[k].weight) ? 'No weight yet' : `${kgs(lib()[k].weight)} kg`}, ${setText(i.plan ? i : lib()[k])}${i.plan && i.plan.rest ? `, rest ${esc(i.plan.rest)}` : ''}</small></button><button class="icon-btn sm" data-action="sched-rm" data-day="${d}" data-key="${esc(k)}" aria-label="Remove ${esc(lib()[k].name)} from ${DAY_NAME[d]}s">${icon('x')}</button></li>`; }).join('')}</ul>` : `<p class="empty">No exercises on ${DAY_NAME[d]}s yet.</p>`}
  <button class="btn wide" data-action="pick-open" data-sched="${d}">${icon('plus')}Add exercise</button>`}`;
}

// Sets, rep range, rest and note for one exercise on one weekday.
function schedPlanSheet(d, key) {
  const x = lib()[key], p = (state.gym.days[d].find((i) => i.key === key) || {}).plan || { sets: x.sets, lo: x.reps, hi: x.reps, rest: '', note: '' };
  return `<button class="link back-link" data-action="sched-day" data-day="${d}">${icon('back')}${DAY_NAME[d]}s</button>
  <h2 id="sheet-title">${esc(x.name)}</h2>
  <p class="muted">For ${DAY_NAME[d]}s only. The weight is the same on every day.</p>
  <form data-form="sched-plan" class="form">
    <input type="hidden" name="day" value="${d}"><input type="hidden" name="key" value="${esc(key)}">
    <div class="three">
      <label>Sets<input name="sets" inputmode="numeric" required value="${p.sets}"></label>
      <label>Reps from<input name="lo" inputmode="numeric" required value="${p.lo}"></label>
      <label>Reps to<input name="hi" inputmode="numeric" required value="${p.hi}"></label>
    </div>
    <label>Rest between sets<input name="rest" maxlength="20" placeholder="2 min" value="${esc(p.rest || '')}" autocomplete="off"></label>
    <label>Note<input name="note" maxlength="80" placeholder="Optional" value="${esc(p.note || '')}" autocomplete="off"></label>
    <button class="btn wide" type="submit">Save</button>
  </form>`;
}

// ----- workout plan files -----
// { type: 'run-up-plan', name, exercises: [{ name, sets, reps, weight?, equip?, pins?, plate?, count? }],
//   days: { mon: { name, exercises: [{ name, sets, lo, hi, rest, note }] } } }
function readPlan(data) {
  const int = (v, max) => (Number.isInteger(v) && v > 0 && v <= max ? v : null), str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const exercises = {}, days = {};
  for (const e of data.exercises || []) {
    const name = str(e.name, 60);
    if (!name) continue;
    const stack = e.equip === 'stack' && e.plate > 0 ? { plate: Number(e.plate), count: int(e.count, 60) || DEFAULT_STACK.count, first: null } : null;
    const pins = stack ? int(e.pins, stack.count) : null;
    const weight = pins ? C.round(stackWeight(stack, pins), 2) : Number(e.weight) > 0 ? Number(e.weight) : 0;
    exercises[C.exKey(name)] = { name, weight, sets: int(e.sets, 20) || 3, reps: int(e.reps, 100) || 10, equip: ['stack', 'plates'].includes(e.equip) ? e.equip : 'none', ...(stack ? { stack } : {}), pins, plates: [], bar: null };
  }
  for (const d of DAYS) {
    const day = (data.days || {})[d];
    if (!day) continue;
    const items = (day.exercises || []).map((e) => {
      const key = C.exKey(str(e.name, 60)), x = exercises[key];
      if (!x) return null;
      const lo = int(e.lo, 100) || x.reps;
      return { key, plan: { sets: int(e.sets, 20) || x.sets, lo, hi: Math.max(lo, int(e.hi, 100) || lo), rest: str(e.rest, 20), note: str(e.note, 80) } };
    }).filter((i, n, a) => i && a.findIndex((o) => o && o.key === i.key) === n);
    if (items.length) days[d] = { name: str(day.name, 30), items };
  }
  if (!Object.keys(days).length) throw new Error('empty plan');
  return { name: str(data.name, 60) || 'Workout plan', exercises, days };
}
function planSheet(pl) {
  const ds = DAYS.filter((d) => pl.days[d]), busy = ds.filter((d) => schedKeys(d).length);
  const known = Object.keys(pl.exercises).filter((k) => lib()[k]);
  return `<h2 id="sheet-title">${esc(pl.name)}</h2>
  <ul class="lib-list">${ds.map((d) => `<li class="sched-ex"><span>${DAY_NAME[d]}${pl.days[d].name ? `, ${esc(pl.days[d].name)}` : ''}<small>${esc(pl.days[d].items.map((i) => pl.exercises[i.key].name).join(', '))}</small></span></li>`).join('')}</ul>
  ${known.length ? `<p class="fine">You already track ${esc(known.map((k) => lib()[k].name).join(', '))}. Your own weights and progress are kept.</p>` : ''}
  ${busy.length ? `<p class="fine">You already have exercises on ${busy.map((d) => `${DAY_NAME[d]}s`).join(', ')}. Replacing changes the schedule only; logged workouts and progress stay.</p>` : ''}
  <div class="sheet-actions">${busy.length ? `<button class="btn" data-action="plan-load" data-mode="replace">Replace those days</button><button class="btn ghost" data-action="plan-load" data-mode="add">Add to those days</button>` : `<button class="btn wide" data-action="plan-load" data-mode="replace">Add to my schedule</button>`}</div>`;
}
async function loadPlan(pl, mode) {
  const g = state.gym;
  for (const [k, x] of Object.entries(pl.exercises)) {
    if (lib()[k]) continue;
    lib()[k] = { ...x };
    if (x.weight) recordLift(x.name, x.weight, x.sets, x.reps);
  }
  for (const d of DAYS) {
    const day = pl.days[d];
    if (!day) continue;
    const keep = mode === 'add' ? g.days[d] : [], items = day.items.map((i) => ({ id: uid(), key: i.key, plan: { ...i.plan } }));
    g.days[d] = [...keep.filter((i) => !items.some((n) => n.key === i.key)), ...items];
    if (day.name && (mode !== 'add' || !g.dayNames[d])) g.dayNames[d] = day.name;
    delete g.rest[d];
  }
  await save(); closeSheet(); go('gym'); rerender();
  toast(`${pl.name} is on your schedule`, 4000);
}

// ----- copy a workout from one date to another -----
function copySheet(date) {
  const rows = rowsFor(date), today = C.isoDate();
  const to = date === today ? C.addDays(today, 1) : today;
  const quick = [[today, 'Today'], [C.addDays(today, 1), 'Tomorrow'], [C.addDays(date, 7), `Next ${DAY_NAME[weekdayOf(date)]}`]]
    .filter(([d], i, a) => d !== date && a.findIndex((x) => x[0] === d) === i);
  return `<h2 id="sheet-title">Copy ${C.fmtDay(date)}</h2>
  <p class="muted">${esc(rows.map((r) => r.name).join(', '))}</p>
  <form data-form="copy" class="form">
    <input type="hidden" name="from" value="${date}">
    <label>Copy to<input type="date" name="to" value="${to}" required></label>
    <div class="quick">${quick.map(([d, l]) => `<button type="button" class="plate" data-to="${d}">${l}</button>`).join('')}</div>
    <label class="check"><input type="checkbox" name="sched"><span>Also make it the usual workout for that weekday</span></label>
    <button class="btn wide" type="submit">Copy workout</button>
  </form>`;
}
function bindCopy() {
  const f = $('form[data-form="copy"]');
  f.querySelectorAll('[data-to]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); f.to.value = b.dataset.to; }));
}
function copyFromSheet(date) {
  const logs = state.gym.log;
  const past = Object.keys(logs).filter((d) => d !== date && d <= C.isoDate() && !logs[d].rest && logs[d].exercises.length).sort().reverse().slice(0, 30);
  return `<h2 id="sheet-title">Copy a past day</h2>
  <p class="muted">Pick a workout to copy into ${C.fmtDay(date)}. It uses your current weights.</p>
  ${past.length ? `<ul class="lib-list">${past.map((d) => { const ex = logs[d].exercises.filter((e) => e.done); const list = ex.length ? ex : logs[d].exercises; return `<li><button class="lib-row" data-action="copy-from" data-from="${d}" data-to="${date}">
    <span>${C.fmtDay(d)}${state.gym.dayNames[weekdayOf(d)] ? `, ${esc(state.gym.dayNames[weekdayOf(d)])}` : ''}<small>${esc(list.map((e) => e.name).join(', '))}</small></span><b>${logs[d].finished ? 'Logged' : ''}</b></button></li>`; }).join('')}</ul>`
    : '<p class="empty">No past workouts yet. They show up here once you log a day.</p>'}`;
}
async function copyWorkout(from, to, alsoSchedule) {
  if (from === to) return toast('Pick a different date to copy to.');
  const src = state.gym.log[from];
  const list = src && (src.finished || from < C.isoDate()) ? (src.exercises.some((e) => e.done) ? src.exercises.filter((e) => e.done) : src.exercises) : rowsFor(from);
  const items = list.filter((e, i) => lib()[e.key] && list.findIndex((o) => o.key === e.key) === i).map((e) => ({ key: e.key, ...(e.plan ? { plan: { ...e.plan } } : {}) }));
  if (!items.length) return toast('There are no exercises to copy.');
  const t = state.gym.log[to];
  if (t && t.finished && !confirm(`${C.fmtDay(to)} is already logged. Replace it with this workout?`)) return;
  const wd = weekdayOf(to);
  if (alsoSchedule) {
    state.gym.days[wd] = items.map((i) => ({ id: uid(), ...i }));
    delete state.gym.rest[wd];
    delete state.gym.log[to];
  } else state.gym.log[to] = { exercises: items.map(snapItem), finished: false, custom: true, rest: false };
  ui.gymDate = to;
  await save(); closeSheet(); rerender();
  toast(`Copied to ${C.fmtDay(to)}${alsoSchedule ? `, and it's now your ${DAY_NAME[wd]} schedule` : ''}`);
}

// Weight picker for an exercise: a machine's weight stack (tap where the pin goes),
// a bar with plates, or just typing the number.
const DEFAULT_STACK = { plate: 5, count: 20, first: null };
const stackOf = (x = {}) => ({ ...DEFAULT_STACK, ...(state.gym.stack || {}), ...(x.stack || {}) });
// first = a top plate that weighs differently from the rest (some machines), else every plate is equal
const stackWeight = (st, pins) => (pins <= 0 ? 0 : st.first != null ? st.first + st.plate * (pins - 1) : st.plate * pins);
function equipPicker(x = {}) {
  const eq = x.equip || (x.plates && x.plates.length ? 'plates' : 'stack');
  const st = stackOf(x);
  return `<div class="equip" data-equip>
    <p class="equip-q">What do you lift with?</p>
    <div class="equip-opts" role="group" aria-label="What you lift with">${[['stack', 'Machine', 'Pin in a weight stack'], ['plates', 'Barbell', 'Bar with plates'], ['none', 'Dumbbells', 'Or bodyweight, kettlebell']].map(([k, l, d]) => `<button type="button" data-eq="${k}" aria-pressed="${eq === k}"><b>${l}</b><span>${d}</span></button>`).join('')}</div>
    <input type="hidden" name="equip" value="${eq}">
    <div data-panel="stack"${eq === 'stack' ? '' : ' hidden'}>
      <p class="fine">Tap the plate the pin goes in and the weight fills in.</p>
      <div class="stack" data-stack></div>
      <input type="hidden" name="pins" value="${x.equip === 'stack' && x.pins ? x.pins : ''}">
      <details class="equip-more"><summary>This machine's plates: ${kgs(st.plate)} kg × ${st.count}</summary>
        <div class="three">
          <label>Each plate (kg)<input name="sPlate" inputmode="decimal" value="${kgs(st.plate)}"></label>
          <label>Number of plates<input name="sCount" inputmode="numeric" value="${st.count}"></label>
          <label>Top plate (kg)<input name="sFirst" inputmode="decimal" placeholder="Same" value="${st.first != null ? kgs(st.first) : ''}"></label>
        </div>
        <p class="fine">Only fill in the top plate if it's lighter or heavier than the rest.</p>
      </details>
    </div>
    <div data-panel="none"${eq === 'none' ? '' : ' hidden'}>
      <p class="fine">Type the weight in the box above. For dumbbells, enter the weight of one dumbbell. Use 0 for bodyweight.</p>
    </div>
    <div data-panel="plates"${eq === 'plates' ? '' : ' hidden'}>
      <div class="plate-top"><label>Bar <input name="bar" inputmode="decimal" value="${kgs(x.bar ?? state.gym.bar)}"> kg</label><button type="button" class="link" data-plate-clear>Clear plates</button></div>
      <p class="fine">Tap the plates you put on one side. Both sides are counted for you.</p>
      <div class="plate-chips">${state.gym.plates.map((p) => `<button type="button" class="plate" data-plate="${p}">${kgs(p)}</button>`).join('')}</div>
      <div class="plate-sel" data-plate-sel></div>
      <input type="hidden" name="plates" value="${(x.plates || []).join(',')}">
    </div>
  </div>`;
}
function bindEquip(form, onChange = () => {}) {
  const box = form.querySelector('[data-equip]');
  const st = () => ({
    plate: num(form.sPlate.value) || 0,
    count: Math.min(60, Math.max(1, parseInt(form.sCount.value, 10) || 1)),
    first: form.sFirst.value.trim() === '' ? null : num(form.sFirst.value),
  });
  const pins = () => parseInt(form.pins.value, 10) || 0;
  const drawStack = () => {
    const s = st(), p = pins();
    box.querySelector('[data-stack]').innerHTML = Array.from({ length: s.count }, (_, i) => {
      const n = i + 1;
      return `<button type="button" class="slab${n <= p ? ' on' : ''}${n === p ? ' pin' : ''}" data-pin="${n}" aria-label="Pin in plate ${n}: ${kgs(stackWeight(s, n))} kg"><span>${n}</span><b>${kgs(stackWeight(s, n))}</b></button>`;
    }).join('');
  };
  const plates = () => (form.plates.value ? form.plates.value.split(',').map(Number) : []);
  const plateTotal = () => (num(form.bar.value) || 0) + 2 * plates().reduce((t, x) => t + x, 0);
  const drawPlates = () => {
    const list = plates();
    box.querySelector('[data-plate-sel]').innerHTML = list.length
      ? `${list.map((p, i) => `<button type="button" class="plate on" data-plate-rm="${i}" aria-label="Remove ${kgs(p)} kg plate">${kgs(p)} ×</button>`).join('')}<span class="plate-total">= ${kgs(plateTotal())} kg</span>` : '';
  };
  const set = (w) => { form.weight.value = kgs(w); onChange(); };
  const showTab = (eq) => {
    form.equip.value = eq;
    box.querySelectorAll('[data-eq]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.eq === eq));
    box.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== eq; });
  };
  const setPins = (n) => { showTab('stack'); form.pins.value = Math.min(Math.max(1, n), st().count); drawStack(); set(stackWeight(st(), pins())); };
  box.addEventListener('click', (e) => {
    const t = e.target.closest('[data-eq],[data-pin],[data-plate],[data-plate-rm],[data-plate-clear]');
    if (!t) return;
    e.preventDefault();
    if (t.dataset.eq) return showTab(t.dataset.eq);
    if (t.dataset.pin) return setPins(Number(t.dataset.pin));
    const list = plates();
    if (t.dataset.plate) list.push(Number(t.dataset.plate));
    if (t.dataset.plateRm != null) list.splice(Number(t.dataset.plateRm), 1);
    form.plates.value = t.hasAttribute('data-plate-clear') ? '' : list.join(',');
    drawPlates();
    if (plates().length) set(plateTotal());
  });
  ['sPlate', 'sCount', 'sFirst'].forEach((n) => form[n].addEventListener('input', () => {
    if (pins() > st().count) form.pins.value = st().count;
    drawStack();
    if (pins()) set(stackWeight(st(), pins()));
  }));
  form.bar.addEventListener('input', () => { drawPlates(); if (plates().length) set(plateTotal()); });
  // typing a weight by hand drops a pin or plate breakdown that no longer matches
  form.weight.addEventListener('input', () => {
    const w = num(form.weight.value);
    if (pins() && Math.abs(stackWeight(st(), pins()) - w) > 0.01) { form.pins.value = ''; drawStack(); }
    if (plates().length && Math.abs(plateTotal() - w) > 0.01) { form.plates.value = ''; drawPlates(); }
  });
  drawStack(); drawPlates();
  return { setPins, pins, clear: () => { form.pins.value = ''; form.plates.value = ''; drawStack(); drawPlates(); } };
}
// What the picker says about how the weight is loaded, for saving with the exercise.
function readEquip(f) {
  const stack = { plate: num(f.sPlate.value) || DEFAULT_STACK.plate, count: parseInt(f.sCount.value, 10) || DEFAULT_STACK.count, first: f.sFirst.value.trim() === '' ? null : num(f.sFirst.value) };
  const pins = parseInt(f.pins.value, 10) || null, plates = f.plates.value ? f.plates.value.split(',').map(Number) : [];
  if (f.equip.value === 'stack' && pins) return { equip: 'stack', stack, pins, plates: [], bar: null };
  if (f.equip.value === 'plates' && plates.length) return { equip: 'plates', stack, pins: null, plates, bar: num(f.bar.value) || 0 };
  return { equip: ['stack', 'plates'].includes(f.equip.value) ? f.equip.value : 'none', stack, pins: null, plates: [], bar: f.equip.value === 'plates' ? num(f.bar.value) || 0 : null };
}

// addToDay: 'date:YYYY-MM-DD' or 'sched:mon', where a new exercise goes once created.
function exerciseForm(x = {}, addToDay = '') {
  const [tk, tv] = addToDay ? addToDay.split(':') : [];
  const where = tk === 'date' ? C.fmtDay(tv) : tk === 'sched' ? `${DAY_NAME[tv]}s` : '';
  return `<h2 id="sheet-title">${x.key ? 'Edit exercise' : 'New exercise'}</h2>
  <form data-form="exercise" class="form">
    <input type="hidden" name="key" value="${esc(x.key || '')}">
    <input type="hidden" name="addDay" value="${addToDay}">
    <label>Exercise<input name="name" required placeholder="Bench press" value="${esc(x.name || '')}" autocomplete="off"></label>
    <div class="three">
      <label>Weight (kg)<input name="weight" inputmode="decimal" required value="${x.weight != null ? kgs(x.weight) : ''}" placeholder="40"></label>
      <label>Sets<input name="sets" inputmode="numeric" required value="${x.sets ?? 3}"></label>
      <label>Reps<input name="reps" inputmode="numeric" required value="${x.reps ?? 10}"></label>
    </div>
    ${equipPicker(x)}
    <button class="btn wide" type="submit">${x.key ? 'Save exercise' : where ? `Create and add to ${where}` : 'Create exercise'}</button>
  </form>
  ${x.key ? `<div class="sheet-actions"><button class="btn danger" data-action="delete-exercise" data-key="${esc(x.key)}">Delete exercise</button></div>` : ''}`;
}

// ----- exercise picker: your exercises first, then common ones, with search -----
function pickerSheet() {
  const [tk, tv] = ui.pick.split(':');
  const onDay = new Set(tk === 'sched' ? schedKeys(tv) : rowsFor(tv).map((e) => e.key));
  const mine = libList().filter((x) => !onDay.has(x.key));
  const groups = {};
  for (const x of CATALOG) if (!lib()[C.exKey(x.name)]) (groups[x.group] = groups[x.group] || []).push(x);
  const row = (attrs, name, sub) => `<li data-find="${esc(name)} ${esc(sub)}"><button class="lib-row" ${attrs}><span>${esc(name)}<small>${esc(sub)}</small></span>${icon('plus')}</button></li>`;
  const EQ = { plates: 'Bar or plates', stack: 'Machine or cable', none: 'Dumbbells or bodyweight' };
  return `${tk === 'sched' ? `<button class="link back-link" data-action="sched-day" data-day="${tv}">${icon('back')}${DAY_NAME[tv]}s</button>` : ''}
  <h2 id="sheet-title">Add to ${tk === 'sched' ? `${DAY_NAME[tv]}s` : C.fmtDay(tv)}</h2>
  <input type="search" class="search" data-search placeholder="Search, e.g. curl, chest, squat" aria-label="Search exercises" autocomplete="off" enterkeyhint="search">
  ${mine.length ? `<section data-grp><h3>Your exercises</h3><ul class="lib-list">${mine.map((x) => row(`data-action="pick-ex" data-key="${esc(x.key)}"`, x.name, `${kgs(x.weight)} kg, ${x.sets} × ${x.reps}`)).join('')}</ul></section>` : ''}
  ${Object.entries(groups).map(([g, list]) => `<section data-grp><h3>${g}</h3><ul class="lib-list">${list.map((x) => row(`data-action="pick-new" data-name="${esc(x.name)}" data-equip="${x.equip}"`, x.name, `${g}, ${EQ[x.equip]}`)).join('')}</ul></section>`).join('')}
  <p class="empty" data-none hidden>No exercise matches that.</p>
  <button class="btn ghost wide" data-action="pick-custom" data-custom>${icon('plus')}<span>Create your own exercise</span></button>`;
}
// Filters [data-find] rows by the search box; hides empty groups and names the custom button.
function bindSearch() {
  const box = $('#sheet-body'), input = $('[data-search]', box);
  if (!input) return;
  input.addEventListener('input', () => {
    const q = input.value.trim();
    let shown = 0;
    box.querySelectorAll('[data-find]').forEach((li) => { const ok = !q || matches(li.dataset.find, q); li.hidden = !ok; if (ok) shown++; });
    box.querySelectorAll('[data-grp]').forEach((g) => { g.hidden = !g.querySelector('[data-find]:not([hidden])'); });
    const none = $('[data-none]', box); if (none) none.hidden = shown > 0;
    const c = $('[data-custom] span', box); if (c) c.textContent = q ? `Create “${q}”` : 'Create your own exercise';
  });
}
// Adds an exercise to one date (that date only) or to a weekday on the schedule.
async function addTo(target, key, msg = '') {
  const [tk, tv] = target.split(':');
  if (tk === 'sched') {
    if (!state.gym.days[tv].some((i) => i.key === key)) state.gym.days[tv].push({ id: uid(), key });
    delete state.gym.rest[tv];
    await save(); rerender(); openSheet(schedDaySheet(tv), bindDayName);
    return toast(msg || `${lib()[key].name} added to ${DAY_NAME[tv]}s`);
  }
  const lg = ensureLog(tv);
  lg.rest = false; lg.custom = true;
  if (!lg.exercises.some((e) => e.key === key)) lg.exercises.push(snap(key));
  await save(); closeSheet(); rerender(); toast(msg || `${lib()[key].name} added to ${C.fmtDay(tv)}`);
}
const newExercise = (x) => openSheet(exerciseForm(x, ui.pick), () => { const f = $('form[data-form="exercise"]'); bindEquip(f); (x.name ? f.weight : f.name).focus(); });

// ----- how-to guide: one page per tab in use, then a note on backups -----
function guidePages() {
  const pages = [{ ic: 'bolt', t: 'Home', pts: [
    on('run') || on('gym') ? `The week strip shows which days you ${on('run') && on('gym') ? 'ran or trained' : on('run') ? 'ran' : 'trained'}.` : null,
    on('weight') ? 'Tap Log weight to add a weigh-in, and tap the ring to set a goal weight.' : null,
    'Insights update as you log, with targets worked out from your own trend.',
    'The gear opens Settings, where you can change your details and which tabs you use.',
  ] }];
  if (on('run')) pages.push({ ic: 'run', t: 'Running', pts: [
    'Tap Add to log a run with its distance and time. You’ll see about how many calories it used, so you can eat them back.',
    'Tap Import to bring in your Strava history: download your data at strava.com (Settings, My Account, Download or delete your account), then choose the zip file. Runs already here are skipped.',
    'Your 5K, 10K and half marathon times are ranked against runners of your age and sex. Times marked estimated are predicted from your other runs.',
  ] });
  if (on('gym')) pages.push({ ic: 'gym', t: 'Gym', pts: [
    'Tap Schedule to plan your usual week: what you train each weekday, or a rest day. It shows on the calendar and repeats every week.',
    'Each date starts from the schedule. Add or remove exercises on a date and only that date changes.',
    'Copy a workout to another day, copy a past day into today, or mark any date as a rest day.',
    'The first weight you enter is your baseline. Tap + when you lift heavier and your progress is recorded.',
    'Tap Didn’t do for anything you skipped, then Finish workout to log the day.',
  ] });
  if (on('weight')) pages.push({ ic: 'scale', t: 'Weight', pts: [
    'Weigh in whenever you like. Days you miss are filled in from the weigh-ins either side.',
    'See your weekly averages and your trend over the last 4 weeks.',
    'Have older weigh-ins? Paste them in as a list, one date and weight per line.',
  ] });
  pages.push({ ic: 'down', t: 'Keep your data safe', pts: [
    'Everything is stored on this phone only. There is no account and nothing is uploaded.',
    'Removing Run Up from your home screen deletes its data, so save a backup in Settings now and then.',
  ] });
  return pages;
}
function guideSheet(i = 0) {
  const pages = guidePages(), pg = pages[i], last = i === pages.length - 1;
  return `<div class="guide">
    <div class="guide-dots" aria-hidden="true">${pages.map((_, j) => `<span class="${j === i ? 'on' : ''}"></span>`).join('')}</div>
    <span class="guide-ic">${icon(pg.ic)}</span>
    <h2 id="sheet-title">${pg.t}</h2>
    <ul class="guide-list">${pg.pts.filter(Boolean).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    <div class="guide-nav">
      ${i ? `<button class="btn ghost" data-action="guide-step" data-i="${i - 1}">Back</button>` : `<button class="btn ghost" data-action="close-sheet">Skip</button>`}
      ${last ? `<button class="btn" data-action="close-sheet">Done</button>` : `<button class="btn" data-action="guide-step" data-i="${i + 1}">Next</button>`}
    </div>
  </div>`;
}

function increaseSheet(key) {
  const x = lib()[key];
  return `<h2 id="sheet-title">${esc(x.name)}</h2>
  <p class="muted">Now ${kgs(x.weight)} kg, ${x.sets} × ${x.reps}</p>
  <form data-form="increase" class="form">
    <input type="hidden" name="key" value="${esc(key)}">
    <label>New weight (kg)<input name="weight" inputmode="decimal" required value="${kgs(x.weight)}"></label>
    <div class="quick">${x.equip === 'stack' && x.pins ? [1, 2].map((n) => `<button type="button" class="plate" data-addpins="${n}">+${n} plate${n > 1 ? 's' : ''}</button>`).join('') : ''}${[1.25, 2.5, 5].map((d) => `<button type="button" class="plate" data-inc="${d}">+${kgs(d)} kg</button>`).join('')}</div>
    <div class="two">
      <label>Sets<input name="sets" inputmode="numeric" required value="${x.sets}"></label>
      <label>Reps<input name="reps" inputmode="numeric" required value="${x.reps}"></label>
    </div>
    ${equipPicker(x)}
    <p class="preview" id="inc-preview"></p>
    <button class="btn wide" type="submit">Record new weight</button>
  </form>`;
}
function bindIncrease() {
  const f = $('form[data-form="increase"]'), x = lib()[f.key.value];
  let api;
  const preview = () => {
    const w = num(f.weight.value), d = w - x.weight;
    $('#inc-preview').innerHTML = !(w >= 0) ? 'Enter the new weight.' : d === 0 ? `Same as now (${kgs(x.weight)} kg).`
      : `<b>${d > 0 ? '+' : '−'}${kgs(Math.abs(d))} kg</b> from ${kgs(x.weight)} kg${x.weight ? ` (${d > 0 ? '+' : '−'}${Math.abs(Math.round((d / x.weight) * 100))} %)` : ''}`;
  };
  f.querySelectorAll('[data-inc]').forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault(); api.clear(); f.weight.value = kgs(x.weight + Number(b.dataset.inc)); preview();
  }));
  f.querySelectorAll('[data-addpins]').forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault(); api.setPins((x.pins || 0) + Number(b.dataset.addpins));
  }));
  f.weight.addEventListener('input', preview);
  api = bindEquip(f, preview);
  preview();
}

function librarySheet() {
  const all = libList();
  return `<h2 id="sheet-title">My exercises</h2>
  <button class="btn wide" data-action="new-exercise">${icon('plus')}New exercise</button>
  ${all.length > 5 ? `<input type="search" class="search" data-search placeholder="Search your exercises" aria-label="Search your exercises" autocomplete="off">` : ''}
  ${all.length ? `<ul class="lib-list">${all.map((x) => { const used = daysUsing(x.key); return `<li data-find="${esc(x.name)}"><button class="lib-row" data-action="edit-exercise" data-key="${esc(x.key)}">
    <span>${esc(x.name)}<small>${x.sets} × ${x.reps}${used.length ? `, ${used.map((d) => DAY_NAME[d].slice(0, 3)).join(' ')}` : ', not on any day'}</small></span><b>${kgs(x.weight)} kg</b></button></li>`; }).join('')}</ul>`
    : `<p class="empty">No exercises yet.</p>`}
  <details class="equip-more gym-gear"><summary>Equipment at your gym</summary>
  <h3>Machines</h3>
  <p class="fine">The usual weight stack. New machine exercises start with this, and you can change it for each machine.</p>
  <form data-form="stack-default" class="add-day stack-default">
    <label class="inline">Each plate<input name="plate" inputmode="decimal" value="${kgs(stackOf().plate)}"> kg</label>
    <label class="inline">Plates<input name="count" inputmode="numeric" value="${stackOf().count}"></label>
    <button class="btn ghost" type="submit">Save</button>
  </form>
  <h3>Barbell plates</h3>
  <p class="fine">The plate sizes your gym has. Tap one to remove it.</p>
  <div class="plate-chips">${state.gym.plates.map((p) => `<button type="button" class="plate" data-action="remove-plate" data-p="${p}" aria-label="Remove ${kgs(p)} kg plate">${kgs(p)} ×</button>`).join('')}</div>
  <form data-form="add-plate" class="add-day"><input name="p" inputmode="decimal" placeholder="Add a plate, e.g. 7.5" aria-label="Plate weight in kg"><button class="btn" type="submit">Add</button></form>
  <form data-form="bar" class="add-day"><label class="inline">Default bar<input name="bar" inputmode="decimal" value="${kgs(state.gym.bar)}"> kg</label><button class="btn ghost" type="submit">Save</button></form>
  </details>`;
}

function bindDayName() {
  const f = $('form[data-form="day-name"]');
  if (!f) return;
  f.querySelectorAll('[data-name]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); f.name.value = b.dataset.name; }));
}

function exHistory(key, date) {
  const x = lib()[key], h = state.gym.history[key];
  const l = liftSummaries().find((s) => s.key === key);
  const dlg = date && state.gym.log[date];
  const day = date && !(dlg && dlg.finished) && rowsFor(date).some((e) => e.key === key) ? date : null;
  const name = (x || h || (state.gym.log[date] && state.gym.log[date].exercises.find((e) => e.key === key)) || { name: key }).name;
  return `<h2 id="sheet-title">${esc(name)}</h2>
  ${l ? `<div class="stats4">
    <div><b>${kgs(l.base.weight)}</b><span>baseline</span></div>
    <div><b>${kgs(l.cur.weight)}</b><span>now</span></div>
    <div><b>${C.signed(l.diff, 1)}</b><span>kg gained</span></div>
    <div><b>${C.round(l.best1rm, 1)}</b><span>est. max</span></div>
  </div>` : ''}
  <div class="sheet-actions">
    ${x ? `<button class="btn" data-action="increase" data-key="${esc(key)}">${icon('plus')}New weight</button><button class="btn ghost" data-action="edit-exercise" data-key="${esc(key)}">Edit</button>` : ''}
    ${day ? `<button class="btn danger" data-action="remove-from-day" data-key="${esc(key)}" data-date="${date}">Remove from ${C.fmtDate(date)}</button>` : ''}
  </div>
  <div class="card-head" style="margin:20px 0 4px"><h3 style="margin:0">History</h3><button class="link" data-action="log-entry" data-key="${esc(key)}">+ Add past entry</button></div>
  ${h && h.entries.length ? `<p class="fine" style="margin:0 0 6px">Tap an entry to edit or delete it.</p><ul class="history">${h.entries.map((e, i) => ({ e, i })).reverse().map(({ e, i }) => {
    const prev = h.entries[i - 1];
    const tag = !prev ? '<i class="base">baseline</i>' : e.weight > prev.weight ? `<i class="up">${C.signed(e.weight - prev.weight, 1)} kg</i>` : e.weight < prev.weight ? `<i class="down">${C.signed(e.weight - prev.weight, 1)} kg</i>` : '<i>sets/reps</i>';
    return `<li><button class="hist-row" data-action="log-entry" data-key="${esc(key)}" data-idx="${i}"><span>${C.fmtDay(e.date)} ${C.parseISO(e.date).getFullYear()}</span><b>${kgs(e.weight)} kg, ${e.sets} × ${e.reps}</b>${tag}</button></li>`;
  }).join('')}</ul>` : '<p class="empty">No entries yet.</p>'}`;
}
// Edit, add or delete one entry in an exercise's progress log.
function logEntrySheet(key, idx) {
  const h = state.gym.history[key], x = lib()[key];
  const e = idx != null ? h.entries[idx] : { date: C.isoDate(), weight: x ? x.weight : '', sets: x ? x.sets : 3, reps: x ? x.reps : 10 };
  return `<h2 id="sheet-title">${idx != null ? 'Edit entry' : 'Add past entry'}</h2>
  <p class="muted">${esc((h || x).name)}${idx === 0 ? ', baseline' : ''}</p>
  <form data-form="log-entry" class="form">
    <input type="hidden" name="key" value="${esc(key)}"><input type="hidden" name="idx" value="${idx ?? ''}">
    <label>Date<input type="date" name="date" required max="${C.isoDate()}" value="${e.date}"></label>
    <div class="three">
      <label>Weight (kg)<input name="weight" inputmode="decimal" required value="${e.weight !== '' ? kgs(e.weight) : ''}"></label>
      <label>Sets<input name="sets" inputmode="numeric" required value="${e.sets}"></label>
      <label>Reps<input name="reps" inputmode="numeric" required value="${e.reps}"></label>
    </div>
    <button class="btn wide" type="submit">${idx != null ? 'Save entry' : 'Add entry'}</button>
  </form>
  <div class="sheet-actions">
    ${idx != null ? `<button class="btn danger" data-action="delete-entry" data-key="${esc(key)}" data-idx="${idx}">Delete entry</button>` : ''}
    <button class="btn ghost" data-action="ex-history" data-key="${esc(key)}">Back</button>
  </div>`;
}
// After editing the log: keep it in date order and keep the exercise's current weight in step
// with its latest entry. The earliest entry is always the baseline.
function tidyLog(key) {
  const h = state.gym.history[key];
  if (!h) return;
  h.entries.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (!h.entries.length) { delete state.gym.history[key]; return; }
  const last = h.entries[h.entries.length - 1], x = lib()[key];
  if (x) Object.assign(x, { weight: last.weight, sets: last.sets, reps: last.reps });
}

// Records a change in an exercise's history. The very first entry is the baseline.
function recordLift(name, weight, sets, reps, { correction = false } = {}) {
  const k = C.exKey(name), today = C.isoDate();
  const h = state.gym.history[k] || (state.gym.history[k] = { name: name.trim(), entries: [] });
  h.name = name.trim();
  const e = h.entries, last = e[e.length - 1];
  if (!last) { e.push({ date: today, weight, sets, reps }); return 'baseline'; }
  if (last.weight === weight && last.sets === sets && last.reps === reps) return null;
  // Editing the exercise on the day the baseline was set corrects the baseline.
  if (correction && e.length === 1 && last.date === today) { Object.assign(last, { weight, sets, reps }); return 'baseline'; }
  const prevW = e.length > 1 && last.date === today ? e[e.length - 2].weight : last.weight;
  if (last.date === today && e.length > 1) Object.assign(last, { weight, sets, reps }); // same-day changes replace, never the baseline
  else e.push({ date: today, weight, sets, reps });
  return weight > prevW ? 'up' : weight < prevW ? 'down' : 'same';
}

// ----- import from Strava files -----
function importSheet() {
  return `<h2 id="sheet-title">Import from Strava</h2>
  <h3>A new run</h3>
  <ol class="steps">
    <li>In Safari, open your run on <b>strava.com</b>. If you don’t see the ⋯ menu, tap <b>aA → Request Desktop Website</b>.</li>
    <li>Tap <b>⋯ → Export GPX</b>, then <b>Download</b>. It saves to Files → Downloads.</li>
    <li>Tap <b>Choose files</b> below and pick it. You can pick several at once.</li>
  </ol>
  <p class="fine">Shortcut: add <b>/export_gpx</b> to the end of a run’s address, e.g. strava.com/activities/123/export_gpx.</p>
  <h3>All your past runs</h3>
  <ol class="steps">
    <li>On strava.com go to <b>Settings → My Account → Download or Delete Your Account → Get Started → Request Your Archive</b>.</li>
    <li>Strava emails you a link, usually within a few hours. Download the zip to Files.</li>
    <li>Strava only lets you request this archive about once a week, so it can be up to a week behind. Add newer runs one at a time (above) or with Add.</li>
    <li>Tap <b>Choose files</b> and pick the zip. Runs you already have are updated, not duplicated.</li>
  </ol>
  <label class="btn wide file">Choose files<input type="file" multiple data-action="import-runs" hidden></label>
`;
}
async function importRuns(files) {
  closeSheet();
  toast('Importing…', 0);
  try {
    const r = await importFiles(files, state, (m) => toast(m, 0));
    await save();
    rerender();
    const already = r.existing + r.updated;
    let msg = r.added ? `Added ${r.added} new run${r.added > 1 ? 's' : ''}.` : 'No new runs.';
    if (already) msg += ` ${already} already in the app, not duplicated.`;
    if (r.noRoute) msg += ` ${r.noRoute} ${r.noRoute > 1 ? 'have' : 'has'} no route map (watch FIT files aren’t supported; distance, time and heart rate still came through).`;
    if (r.notRuns) msg += ` Skipped ${r.notRuns} non-run activit${r.notRuns > 1 ? 'ies' : 'y'}.`;
    if (r.errors.length) msg += ` ${r.errors[0]}`;
    toast(msg, 6000);
  } catch (e) {
    toast(e.message || 'Import failed.', 6000);
  }
}

// ----- settings -----
function settingsSheet() {
  const p = state.profile, s = state.strava;
  return `<h2 id="sheet-title">Settings</h2>
  <form data-form="settings" class="form">
    <h3>You</h3>
    <div class="two">
      <label>Name<input name="name" value="${esc(p.name)}"></label>
      <label>Birthday<input type="date" name="dob" value="${p.dob || ''}"></label>
    </div>
    <div class="two">
      <label>Height (cm)<input name="height" inputmode="decimal" placeholder="175" value="${p.height ?? ''}"></label>
      <label>Sex (for calories and running levels)<select name="sex"><option value="" ${p.sex ? '' : 'selected'} disabled>Choose</option><option value="male" ${p.sex === 'male' ? 'selected' : ''}>Male</option><option value="female" ${p.sex === 'female' ? 'selected' : ''}>Female</option></select></label>
    </div>
    <label>Daily activity (excluding runs)<select name="activity">
      ${[[1.2, 'Mostly sitting'], [1.375, 'Light: on your feet some of the day, gym 3×/week'], [1.55, 'Moderate: lots of walking or an active job, plus gym'], [1.725, 'Very active: physical job plus hard training']].map(([v, l]) => `<option value="${v}" ${p.activity === v ? 'selected' : ''}>${l}</option>`).join('')}
    </select></label>
      <fieldset class="mod-pick"><legend>Tabs to show</legend>
        ${MODULES.map(([m, l]) => `<label><input type="checkbox" name="mod" value="${m}"${on(m) ? ' checked' : ''}>${icon(m === 'weight' ? 'scale' : m)}<span>${l}</span></label>`).join('')}
      </fieldset>
    <h3>Goals</h3>
    <div class="two">
      <label>Goal<select name="goalType">${[['gain', 'Gain weight (lean)'], ['maintain', 'Maintain'], ['lose', 'Lose fat']].map(([v, l]) => `<option value="${v}" ${p.goalType === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Goal weight (kg)<input name="goalWeight" inputmode="decimal" placeholder="72" value="${p.goalWeight ?? ''}"></label>
    </div>
    <label>Weekly running goal (km)<input name="weeklyRunKm" inputmode="decimal" placeholder="20" value="${p.weeklyRunKm ?? ''}"></label>
    <button class="btn wide" type="submit">Save settings</button>
  </form>

  <section class="settings-sec">
    <h3>Strava</h3>
    ${s.refresh ? '' : `<p class="fine">Import runs from Strava files on the Running tab. Automatic sync is below, but Strava only allows it for paying subscribers.</p>`}
    <details class="fallback" ${s.refresh ? 'open' : ''}><summary>Automatic sync (needs a Strava subscription)</summary>
    ${s.refresh ? `<p>Connected as <b>${esc(s.athlete || 'you')}</b>.</p>
      <div class="sheet-actions"><button class="btn" data-action="sync">Sync now</button><button class="btn ghost" data-action="disconnect-strava">Disconnect</button></div>`
    : `<p class="fine">Create your own Strava API app at strava.com/settings/api, set its Authorization Callback Domain to <b>${esc(location.hostname)}</b>, then paste its Client ID and Client Secret here. They stay on this phone.</p>
      <form data-form="strava" class="form">
        <div class="two">
          <label>Client ID<input name="clientId" inputmode="numeric" value="${esc(s.clientId)}" autocomplete="off"></label>
          <label>Client Secret<input name="clientSecret" type="password" value="${esc(s.clientSecret)}" autocomplete="off"></label>
        </div>
        <button class="btn wide" type="submit">Connect Strava</button>
      </form>
      <details class="fallback"><summary>Strava sent me back to a browser instead of the app</summary>
        <p class="fine">Copy the full address from that browser page (it contains “code=”), paste it here, and tap Finish.</p>
        <form data-form="paste-code" class="form"><input name="url" placeholder="https://…?state=…&code=…" autocomplete="off"><button class="btn ghost wide" type="submit">Finish connecting</button></form>
      </details>`}
    </details>
  </section>

  <section class="settings-sec">
    <h3>Help</h3>
    <button class="btn ghost wide" data-action="guide">How to use Run Up</button>
  </section>

  <section class="settings-sec">
    <h3>Backup</h3>
    <p class="fine">Your data lives only on this phone. Save a backup now and then. Restoring adds the backup's data to what's here; nothing is removed.</p>
    <div class="sheet-actions">
      <button class="btn ghost" data-action="export">Save backup file</button>
      <label class="btn ghost file">Restore from file<input type="file" data-action="import" hidden></label>
    </div>
  </section>
`;
}

// ---------- render + sheet + toast ----------
// ----- first run -----
function viewWelcome() {
  const opt = (v, l, sel) => `<option value="${v}"${sel ? ' selected' : ''}>${l}</option>`;
  return `<section class="welcome">
    <img class="welcome-mark" src="icons/bolt-192.png" alt="" width="64" height="64">
    <h1>Run Up</h1>
    <p class="welcome-lede">Track runs, gym sessions and weight in one place. Everything stays on this phone, with no account to make.</p>
    <form data-form="welcome" class="form">
      <label>Your name<input name="name" autocomplete="given-name" placeholder="Alex" required></label>
      <fieldset class="mod-pick"><legend>What do you want to track?</legend>
        ${MODULES.map(([m, l]) => `<label><input type="checkbox" name="mod" value="${m}"${true ? ' checked' : ''}>${icon(m === 'weight' ? 'scale' : m)}<span>${l}</span></label>`).join('')}
      </fieldset>
      <div class="two">
        <label>Birthday<input type="date" name="dob" max="${C.isoDate()}"></label>
        <label>Sex<select name="sex"><option value="" selected disabled>Choose</option>${opt('male', 'Male')}${opt('female', 'Female')}</select></label>
      </div>
      <div class="two">
        <label>Height (cm)<input name="height" inputmode="decimal" placeholder="175"></label>
        <label>Weight today (kg)<input name="kg" inputmode="decimal" placeholder="70"></label>
      </div>
      <div class="two">
        <label>Goal<select name="goalType">${opt('lose', 'Lose fat')}${opt('maintain', 'Maintain', true)}${opt('gain', 'Gain weight (lean)')}</select></label>
        <label>Goal weight (kg)<input name="goalWeight" inputmode="decimal" placeholder="Optional"></label>
      </div>
      <p class="welcome-note">Birthday, sex and height set your calorie targets and running levels. You can skip them now and add them in Settings.</p>
      <button class="btn wide" type="submit">Start</button>
    </form>
    <div class="welcome-alt">
      <span>Used Run Up before?</span>
      <label class="btn ghost file">Restore a backup<input type="file" accept=".json,application/json" data-action="import" hidden></label>
    </div>
  </section>`;
}

const views = { home: viewHome, run: viewRun, weight: viewWeight, gym: viewGym };
const after = { run: afterRun, weight: afterWeight };
// #view is the scrolling area (the page itself never scrolls; see app.css).
const TAB_ORDER = ['home', 'run', 'gym', 'weight'];
function setNav() {
  const shown = TAB_ORDER.filter((t) => t === 'home' || on(t));
  document.querySelectorAll('.tabbar button').forEach((b) => {
    b.hidden = !shown.includes(b.dataset.tab);
    b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false');
  });
  const bar = $('.tabbar');
  bar.style.setProperty('--n', shown.length);
  bar.style.setProperty('--i', Math.max(0, shown.indexOf(tab)));
}
function render(animate = false) {
  const v = $('#view');
  const setup = !state.profile.onboarded;
  document.body.classList.toggle('setup', setup);
  if (setup) { v.innerHTML = viewWelcome(); v.dataset.view = 'welcome'; return; }
  if (tab !== 'home' && !on(tab)) tab = 'home';
  setNav();
  v.classList.remove('enter');
  v.innerHTML = views[tab]();
  v.dataset.view = tab;
  if (animate) { void v.offsetWidth; v.classList.add('enter'); }
  after[tab] && after[tab]();
}
function go(t) {
  if (t === tab) { $('#view').scrollTo({ top: 0, behavior: 'smooth' }); return; }
  tab = t; localStorage.setItem('tab', t);
  setNav(); // move the highlight right away, then build the screen on the next frame
  requestAnimationFrame(() => { render(true); $('#view').scrollTop = 0; });
}
function rerender() { const v = $('#view'), y = v.scrollTop; render(); v.scrollTop = y; }

let lastFocus;
function openSheet(html, mount) {
  lastFocus = document.activeElement;
  $('#sheet-body').innerHTML = html;
  const sh = $('#sheet');
  sh.hidden = false;
  requestAnimationFrame(() => sh.classList.add('open'));
  document.body.classList.add('locked');
  mount && mount();
  const first = $('#sheet-body input:not([type=hidden]), #sheet-body button');
  if (first && !('ontouchstart' in window)) first.focus();
}
function closeSheet() {
  const sh = $('#sheet');
  if (sh.hidden) return;
  sh.classList.remove('open');
  document.body.classList.remove('locked');
  setTimeout(() => { sh.hidden = true; $('#sheet-body').innerHTML = ''; }, 200);
  lastFocus && lastFocus.focus && lastFocus.focus();
}
let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => (t.hidden = true), ms);
}

// ---------- actions ----------
const num = (v) => parseFloat(String(v).replace(',', '.'));

async function doSync() {
  if (!state.strava.refresh) { openSheet(settingsSheet()); return; }
  toast('Syncing with Strava…', 0);
  try {
    const { added } = await S.sync(state, (m) => toast(m, 0));
    await save();
    toast(added ? `Added ${added} run${added > 1 ? 's' : ''} from Strava` : 'Up to date with Strava');
    rerender();
  } catch (e) {
    await save();
    toast(e.message || 'Sync failed. Check your connection and try again.', 5000);
  }
}

async function finishConnect(ret) {
  const s = state.strava;
  if (!s.clientId || !s.clientSecret) {
    // Opened in a browser that doesn't share the app's storage (common on iPhone).
    openSheet(`<h2 id="sheet-title">Finish in the app</h2>
      <p>Strava approved access, but this browser doesn't have your app's data. Copy this address, open Run Up from your home screen, go to Settings → Strava, and paste it under “Strava sent me back to a browser”.</p>
      <textarea class="copy" readonly rows="4">${esc(ret.full)}</textarea>
      <button class="btn wide" data-action="copy-url">Copy address</button>`);
    return;
  }
  const expected = localStorage.getItem('strava_oauth_state');
  if (expected && ret.state !== expected) { toast('That Strava link doesn’t match your last Connect. Tap Connect Strava again.', 5000); return; }
  try {
    toast('Connecting to Strava…', 0);
    await S.exchangeCode(s, ret);
    await save();
    toast('Strava connected');
    closeSheet();
    await doSync();
  } catch (e) { toast(e.message, 6000); }
}

const actions = {
  'open-settings': () => openSheet(settingsSheet()),
  'import-open': () => openSheet(importSheet()),
  'paste-weights': () => openSheet(pasteSheet(), bindPastePreview),
  'close-sheet': closeSheet,
  'add-run': () => openSheet(runForm(), bindRunPreview),
  'edit-run': (el) => { const r = state.runs.find((x) => x.id === el.dataset.id); openSheet(runForm(r), bindRunPreview); },
  'open-run': async (el) => {
    const r = state.runs.find((x) => x.id === el.dataset.id);
    openSheet(runDetail(r), () => drawMap(r));
    if (r.source === 'strava' && !r.detailed && state.strava.refresh) {
      try { await S.loadDetail(state.strava, r); await save(); if (!$('#sheet').hidden) { $('#sheet-body').innerHTML = runDetail(r); drawMap(r); } rerender(); }
      catch (e) { const l = $('#detail-loading'); if (l) l.textContent = e.message; }
    }
  },
  'delete-run': async (el) => {
    const r = state.runs.find((x) => x.id === el.dataset.id);
    if (!confirm(r.source === 'strava' ? 'Remove this run from the app? It stays on Strava and won’t sync back.' : 'Delete this run?')) return;
    if (r.stravaId) state.strava.hidden.push(r.stravaId);
    state.runs = state.runs.filter((x) => x !== r);
    await save(); closeSheet(); rerender(); toast('Run removed');
  },
  sync: () => { closeSheet(); doSync(); },
  'disconnect-strava': async () => {
    if (!confirm('Disconnect Strava? Runs already synced stay in the app.')) return;
    Object.assign(state.strava, { access: null, refresh: null, expiresAt: 0, athlete: null });
    await save(); openSheet(settingsSheet()); rerender(); toast('Strava disconnected');
  },
  'copy-url': async () => { const t = $('textarea.copy'); t.select(); try { await navigator.clipboard.writeText(t.value); toast('Address copied'); } catch { document.execCommand('copy'); toast('Address copied'); } },
  'weight-range': (el) => { ui.weightRange = el.dataset.range; rerender(); },
  'edit-weight': (el) => openSheet(weightEdit(el.dataset.date)),
  'delete-weight': async (el) => {
    if (!confirm('Delete this weigh-in?')) return;
    state.weights = state.weights.filter((w) => w.date !== el.dataset.date);
    await save(); closeSheet(); rerender(); toast('Weigh-in deleted');
  },
  library: () => openSheet(librarySheet(), bindSearch),
  'pick-open': (el) => { ui.pick = el.dataset.sched ? `sched:${el.dataset.sched}` : `date:${el.dataset.date || ui.gymDate}`; openSheet(pickerSheet(), bindSearch); },
  'pick-ex': (el) => addTo(ui.pick, el.dataset.key),
  schedule: () => openSheet(scheduleSheet()),
  'sched-day': (el) => openSheet(schedDaySheet(el.dataset.day), bindDayName),
  'sched-rest': async (el) => {
    const d = el.dataset.day;
    if (el.dataset.rest === '1') state.gym.rest[d] = true; else delete state.gym.rest[d];
    await save(); rerender(); openSheet(schedDaySheet(d), bindDayName);
  },
  'sched-rm': async (el) => {
    const d = el.dataset.day;
    state.gym.days[d] = state.gym.days[d].filter((i) => i.key !== el.dataset.key);
    await save(); rerender(); openSheet(schedDaySheet(d), bindDayName);
  },
  'sched-plan': (el) => openSheet(schedPlanSheet(el.dataset.day, el.dataset.key)),
  'plan-load': (el) => ui.plan && loadPlan(ui.plan, el.dataset.mode),
  'copy-open': (el) => openSheet(copySheet(el.dataset.date), bindCopy),
  'copy-from-open': (el) => openSheet(copyFromSheet(el.dataset.date)),
  'copy-from': (el) => copyWorkout(el.dataset.from, el.dataset.to, false),
  'rest-day': async (el) => {
    const date = el.dataset.date, lg = ensureLog(date);
    Object.assign(lg, { rest: true, exercises: [], finished: false, custom: true });
    await save(); rerender(); toast(`${C.fmtDay(date)} set as a rest day`);
  },
  'train-day': async (el) => {
    const date = el.dataset.date, d = weekdayOf(date);
    if (schedRest(d)) state.gym.log[date] = { exercises: schedItems(d).map(snapItem), finished: false, custom: true, rest: false };
    else delete state.gym.log[date];
    await save(); rerender();
  },
  'reset-day': async (el) => {
    const lg = state.gym.log[el.dataset.date];
    if (lg && lg.exercises.length && !confirm('Go back to the schedule for this date? Changes you made here are removed.')) return;
    delete state.gym.log[el.dataset.date];
    await save(); rerender(); toast('Back to the schedule');
  },
  'pick-new': (el) => newExercise({ name: el.dataset.name, equip: el.dataset.equip }),
  'pick-custom': () => { const q = ($('#sheet-body [data-search]') || {}).value || ''; newExercise({ name: q.trim() }); },
  guide: () => openSheet(guideSheet(0)),
  'guide-step': (el) => { $('#sheet-body').innerHTML = guideSheet(Number(el.dataset.i)); },
  'new-exercise': () => openSheet(exerciseForm(), () => bindEquip($('form[data-form="exercise"]'))),
  'edit-exercise': (el) => openSheet(exerciseForm({ key: el.dataset.key, ...lib()[el.dataset.key] }), () => bindEquip($('form[data-form="exercise"]'))),
  'delete-exercise': async (el) => {
    const k = el.dataset.key, x = lib()[k];
    if (!confirm(`Delete ${x.name}? It's removed from every day; its progress history is kept.`)) return;
    delete lib()[k];
    for (const d of DAYS) state.gym.days[d] = state.gym.days[d].filter((i) => i.key !== k);
    await save(); closeSheet(); rerender(); toast(`${x.name} deleted`);
  },
  increase: (el) => openSheet(increaseSheet(el.dataset.key), bindIncrease),
  'log-entry': (el) => openSheet(logEntrySheet(el.dataset.key, el.dataset.idx != null ? Number(el.dataset.idx) : null)),
  'delete-entry': async (el) => {
    const key = el.dataset.key, h = state.gym.history[key], i = Number(el.dataset.idx);
    if (!confirm(i === 0 && h.entries.length > 1 ? 'Delete this entry? The next entry becomes your baseline.' : 'Delete this entry?')) return;
    h.entries.splice(i, 1);
    tidyLog(key);
    await save(); rerender();
    if (state.gym.history[key] || lib()[key]) openSheet(exHistory(key)); else closeSheet();
    toast('Entry deleted');
  },
  'remove-from-day': async (el) => {
    const { key, date } = el.dataset, lg = ensureLog(date);
    const name = (lib()[key] || lg.exercises.find((e) => e.key === key) || { name: 'Exercise' }).name;
    lg.exercises = lg.exercises.filter((e) => e.key !== key); lg.custom = true;
    await save(); closeSheet(); rerender(); toast(`${name} removed from ${C.fmtDay(date)}`);
  },
  'name-day': () => openSheet(schedDaySheet(gymDay()), bindDayName),
  'remove-plate': async (el) => {
    state.gym.plates = state.gym.plates.filter((p) => p !== Number(el.dataset.p));
    await save(); openSheet(librarySheet());
  },
  'quick-weight': () => openSheet(quickWeightSheet()),
  goal: () => openSheet(goalSheet()),
  'gym-date': (el) => { ui.gymDate = el.dataset.date; rerender(); },
  'gym-week': (el) => { ui.gymDate = C.addDays(ui.gymDate, 7 * Number(el.dataset.dir)); rerender(); },
  'gym-today': () => { ui.gymDate = C.isoDate(); rerender(); },
  'workout-done': async (el) => {
    const date = el.dataset.date, lg = ensureLog(date);
    if (date >= C.isoDate()) lg.exercises = lg.exercises.map(live);
    lg.finished = true;
    await save(); rerender(); toast(`${C.fmtDay(date)} logged`);
  },
  'skip-ex': async (el) => {
    const { key, date } = el.dataset, lg = ensureLog(date), e = lg.exercises.find((x) => x.key === key);
    if (e) e.done = !e.done;
    tidyDay(date);
    await save(); rerender();
  },
  'undo-session': async (el) => {
    const lg = state.gym.log[el.dataset.date];
    if (lg) { lg.finished = false; tidyDay(el.dataset.date); }
    await save(); rerender();
  },
  'ex-history': (el) => openSheet(exHistory(el.dataset.key, el.dataset.date)),
  export: async () => {
    const copy = JSON.parse(JSON.stringify(state));
    Object.assign(copy.strava, { access: null, refresh: null, clientSecret: '' });
    const blob = new Blob([JSON.stringify(copy, null, 1)], { type: 'application/json' });
    // On iPhone the share sheet is the reliable way to put a file in Files or iCloud Drive.
    const file = new File([blob], `run-up-backup-${C.isoDate()}.json`, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Run Up backup' }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `run-up-backup-${C.isoDate()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
};

const forms = {
  run: async (f) => {
    const km = num(f.km.value), sec = C.parseDuration(f.dur.value);
    if (!(km > 0)) return toast('Enter the distance in km, like 5.2');
    if (!(sec > 0)) return toast('Enter the time as mm:ss or h:mm:ss, like 28:30');
    const data = { name: f.name.value.trim() || 'Run', date: f.date.value, time: f.time.value, distance: km * 1000, movingTime: sec, elapsedTime: sec };
    if (f.id.value) Object.assign(state.runs.find((r) => r.id === f.id.value), data);
    else state.runs.push({ id: 'm' + uid(), source: 'manual', ...data });
    await save(); closeSheet(); rerender();
    toast(f.id.value ? 'Run saved' : `Run added. Eat about ${n0(runCal(data).net)} kcal extra to cover it`, 4000);
  },
  weight: async (f) => {
    const kg = num(f.kg.value);
    if (!(kg > 25 && kg < 250)) return toast('Enter your weight in kg, like 68.4');
    const existing = state.weights.find((w) => w.date === f.date.value);
    if (existing) existing.kg = kg; else state.weights.push({ date: f.date.value, kg });
    await save(); closeSheet(); rerender();
    toast(existing ? `Updated ${C.fmtDate(f.date.value)} to ${kg} kg` : `Saved ${kg} kg`);
  },
  'paste-weights': async (f) => {
    const list = parseWeighins(f.text.value);
    if (!list.length) return toast('No dates with weights found. Use one per line, like “9 March 60.2”.', 5000);
    let added = 0, updated = 0;
    for (const w of list) {
      const ex = state.weights.find((x) => x.date === w.date);
      if (!ex) { state.weights.push(w); added++; } else if (ex.kg !== w.kg) { ex.kg = w.kg; updated++; }
    }
    await save(); closeSheet(); rerender();
    toast(`Added ${added} weigh-in${added === 1 ? '' : 's'}${updated ? `, updated ${updated}` : ''}`, 4000);
  },
  'weight-edit': async (f) => {
    const kg = num(f.kg.value);
    if (!(kg > 25 && kg < 250)) return toast('Enter your weight in kg, like 68.4');
    state.weights = state.weights.filter((w) => w.date !== f.orig.value && w.date !== f.date.value);
    state.weights.push({ date: f.date.value, kg });
    await save(); closeSheet(); rerender(); toast('Weigh-in saved');
  },
  exercise: async (f) => {
    const name = f.name.value.trim(), weight = num(f.weight.value), sets = parseInt(f.sets.value, 10), reps = parseInt(f.reps.value, 10);
    if (!name) return toast('Give the exercise a name');
    if (!(weight >= 0)) return toast('Enter the weight in kg (0 for bodyweight)');
    if (!(sets > 0 && reps > 0)) return toast('Enter sets and reps as whole numbers');
    const oldKey = f.key.value, key = C.exKey(name);
    if (key !== oldKey && lib()[key]) return toast(`You already have “${lib()[key].name}”.`);
    const entry = { name, weight, sets, reps, ...readEquip(f) };
    if (oldKey && oldKey !== key) { // renamed: move days and history over
      delete lib()[oldKey];
      for (const d of DAYS) state.gym.days[d].forEach((i) => { if (i.key === oldKey) i.key = key; });
      for (const lg of Object.values(state.gym.log)) lg.exercises.forEach((e) => { if (e.key === oldKey) { e.key = key; e.name = name; } });
      if (state.gym.history[oldKey] && !state.gym.history[key]) { state.gym.history[key] = { ...state.gym.history[oldKey], name }; delete state.gym.history[oldKey]; }
    }
    lib()[key] = entry;
    const res = recordLift(name, weight, sets, reps, { correction: !!oldKey });
    if (f.addDay.value) return addTo(f.addDay.value, key, res === 'baseline' ? `${name}: baseline set at ${kgs(weight)} kg` : '');
    await save(); closeSheet(); rerender();
    toast(res === 'baseline' && !oldKey ? `${name}: baseline set at ${kgs(weight)} kg` : res === 'up' ? `${name}: ${kgs(weight)} kg recorded` : 'Exercise saved');
  },
  increase: async (f) => {
    const x = lib()[f.key.value], weight = num(f.weight.value), sets = parseInt(f.sets.value, 10), reps = parseInt(f.reps.value, 10);
    if (!(weight >= 0)) return toast('Enter the new weight in kg');
    if (!(sets > 0 && reps > 0)) return toast('Enter sets and reps as whole numbers');
    const before = x.weight;
    const res = recordLift(x.name, weight, sets, reps);
    if (!res) return toast('That’s the same as now.');
    Object.assign(x, { weight, sets, reps, ...readEquip(f) });
    const todayEntry = state.gym.log[C.isoDate()] && state.gym.log[C.isoDate()].exercises.find((e) => e.key === f.key.value);
    if (todayEntry) Object.assign(todayEntry, { weight, sets, reps }); // today's record uses today's weight
    await save(); closeSheet(); rerender();
    const d = weight - before;
    toast(d ? `${x.name}: ${kgs(weight)} kg (${d > 0 ? '+' : '−'}${kgs(Math.abs(d))}) recorded` : `${x.name}: ${sets} × ${reps} recorded`);
  },
  'log-entry': async (f) => {
    const key = f.key.value, weight = num(f.weight.value), sets = parseInt(f.sets.value, 10), reps = parseInt(f.reps.value, 10);
    if (!f.date.value) return toast('Pick a date');
    if (!(weight >= 0)) return toast('Enter the weight in kg (0 for bodyweight)');
    if (!(sets > 0 && reps > 0)) return toast('Enter sets and reps as whole numbers');
    const h = state.gym.history[key] || (state.gym.history[key] = { name: lib()[key].name, entries: [] });
    const entry = { date: f.date.value, weight, sets, reps };
    if (f.idx.value !== '') h.entries[Number(f.idx.value)] = entry;
    else {
      const same = h.entries.findIndex((e) => e.date === entry.date);
      if (same >= 0) h.entries[same] = entry; else h.entries.push(entry);
    }
    tidyLog(key);
    await save(); rerender(); openSheet(exHistory(key));
    toast(f.idx.value !== '' ? 'Entry saved' : 'Entry added');
  },
  copy: async (f) => {
    if (!f.to.value) return toast('Pick a date to copy to');
    await copyWorkout(f.from.value, f.to.value, f.sched.checked);
  },
  'day-name': async (f) => {
    const n = f.name.value.trim();
    if (n) state.gym.dayNames[f.day.value] = n; else delete state.gym.dayNames[f.day.value];
    await save(); rerender(); openSheet(schedDaySheet(f.day.value), bindDayName); toast('Name saved');
  },
  'sched-plan': async (f) => {
    const [sets, lo, hi] = [f.sets, f.lo, f.hi].map((i) => parseInt(i.value, 10)), d = f.day.value;
    if (!(sets > 0 && lo > 0 && hi >= lo)) return toast('Enter sets and reps as whole numbers, lowest reps first');
    const it = state.gym.days[d].find((i) => i.key === f.key.value);
    if (it) it.plan = { sets, lo, hi, rest: f.rest.value.trim(), note: f.note.value.trim() };
    await save(); rerender(); openSheet(schedDaySheet(d), bindDayName); toast('Saved');
  },
  'add-plate': async (f) => {
    const p = num(f.p.value);
    if (!(p > 0 && p <= 100)) return toast('Enter a plate weight in kg, like 7.5');
    if (!state.gym.plates.includes(p)) state.gym.plates = [...state.gym.plates, p].sort((a, b) => b - a);
    await save(); openSheet(librarySheet());
  },
  'stack-default': async (f) => {
    const plate = num(f.plate.value), count = parseInt(f.count.value, 10);
    if (!(plate > 0 && plate <= 50)) return toast('Enter the plate weight in kg, like 5');
    if (!(count > 0 && count <= 60)) return toast('Enter how many plates are in the stack');
    state.gym.stack = { plate, count, first: null };
    await save(); toast(`Default stack: ${count} plates of ${kgs(plate)} kg`);
  },
  bar: async (f) => {
    const b = num(f.bar.value);
    if (!(b >= 0 && b <= 50)) return toast('Enter the bar weight in kg, like 20');
    state.gym.bar = b; await save(); toast(`Default bar set to ${kgs(b)} kg`);
  },
  goal: async (f) => {
    const p = state.profile, gw = num(f.goalWeight.value);
    const newGoal = gw > 25 && gw < 250 ? gw : null;
    if (newGoal !== p.goalWeight) p.goalStart = newGoal && latestKg() ? { date: C.isoDate(), kg: latestKg() } : null;
    p.goalWeight = newGoal; p.goalType = f.goalType.value;
    await save(); closeSheet(); rerender(); toast(newGoal ? `Goal set to ${newGoal} kg` : 'Goal cleared');
  },
  welcome: async (f) => {
    const p = state.profile;
    const name = f.name.value.trim();
    if (!name) return toast('Add your name to start');
    const h = num(f.height.value), kg = num(f.kg.value), gw = num(f.goalWeight.value);
    if (f.kg.value.trim() && !(kg > 25 && kg < 300)) return toast('Enter your weight in kg, like 70.5');
    const mods = [...f.querySelectorAll('[name="mod"]:checked')].map((x) => x.value);
    if (!mods.length) return toast('Pick at least one thing to track');
    p.modules = Object.fromEntries(MODULES.map(([m]) => [m, mods.includes(m)]));
    p.name = name;
    p.dob = f.dob.value || null;
    p.sex = f.sex.value || null;
    p.height = h > 100 && h < 250 ? h : null;
    p.goalType = f.goalType.value;
    if (kg > 25 && kg < 300 && !state.weights.some((w) => w.date === C.isoDate())) state.weights.push({ date: C.isoDate(), kg });
    p.goalWeight = gw > 25 && gw < 300 ? gw : null;
    p.goalStart = p.goalWeight && latestKg() ? { date: C.isoDate(), kg: latestKg() } : null;
    p.onboarded = true;
    tab = 'home'; localStorage.setItem('tab', tab);
    await save(); render(true);
    openSheet(guideSheet(0));
  },
  settings: async (f) => {
    const p = state.profile;
    const mods = [...f.querySelectorAll('[name="mod"]:checked')].map((x) => x.value);
    if (!mods.length) return toast('Keep at least one tab on');
    p.modules = Object.fromEntries(MODULES.map(([m]) => [m, mods.includes(m)]));
    if (tab !== 'home' && !on(tab)) { tab = 'home'; localStorage.setItem('tab', tab); }
    const h = num(f.height.value), gw = num(f.goalWeight.value), rk = num(f.weeklyRunKm.value);
    p.name = f.name.value.trim();
    p.dob = f.dob.value || p.dob;
    p.height = h > 100 && h < 250 ? h : null;
    p.sex = f.sex.value || p.sex;
    p.activity = Number(f.activity.value);
    p.goalType = f.goalType.value;
    const newGoal = gw > 25 && gw < 250 ? gw : null;
    if (newGoal !== p.goalWeight) p.goalStart = newGoal && latestKg() ? { date: C.isoDate(), kg: latestKg() } : null;
    p.goalWeight = newGoal;
    p.weeklyRunKm = rk > 0 ? rk : null;
    await save(); closeSheet(); rerender(); toast('Settings saved');
  },
  strava: async (f) => {
    const id = f.clientId.value.trim(), secret = f.clientSecret.value.trim();
    if (!/^\d+$/.test(id) || secret.length < 20) return toast('Paste the numeric Client ID and the 40-character Client Secret from strava.com/settings/api', 5000);
    state.strava.clientId = id; state.strava.clientSecret = secret;
    await save();
    location.href = S.authUrl(id);
  },
  'paste-code': async (f) => {
    const ret = S.parseReturn(f.url.value.trim());
    if (!ret) return toast('That address has no “code=” in it. Copy the whole address from the page Strava opened.', 5000);
    await finishConnect(ret);
  },
};

async function importBackup(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data && data.type === 'run-up-plan') {
      if (!state.profile.onboarded) return toast('Finish setting up first, then load the plan from Gym, Schedule.', 5000);
      ui.plan = readPlan(data);
      return openSheet(planSheet(ui.plan));
    }
    if (!data || !Array.isArray(data.weights) || !data.profile) throw new Error();
    // Merge, never replace: nothing already in the app is lost.
    const have = new Set(state.weights.map((w) => w.date));
    const newW = data.weights.filter((w) => w && w.date && w.kg && !have.has(w.date));
    state.weights.push(...newW);
    const runIds = new Set(state.runs.map((r) => r.id));
    const newR = (data.runs || []).filter((r) => r && r.id && !runIds.has(r.id));
    state.runs.push(...newR);
    for (const [k, v] of Object.entries(data.profile || {})) if (state.profile[k] == null || state.profile[k] === '') state.profile[k] = v;
    if (data.gym) {
      for (const d of DAYS) if (!state.gym.days[d].length && data.gym.days && data.gym.days[d]) {
        state.gym.days[d] = data.gym.days[d];
        if (data.gym.rest && data.gym.rest[d]) state.gym.rest[d] = true;
      }
      for (const [k, x] of Object.entries(data.gym.library || {})) if (!lib()[k]) lib()[k] = x;
      for (const [d, n] of Object.entries(data.gym.dayNames || {})) if (!state.gym.dayNames[d]) state.gym.dayNames[d] = n;
      if (data.gym.stack && !state.gym.stack) state.gym.stack = data.gym.stack;
      for (const [k, h] of Object.entries(data.gym.history || {})) if (!state.gym.history[k]) state.gym.history[k] = h;
      for (const [d, lg] of Object.entries(data.gym.log || {})) if (!state.gym.log[d]) state.gym.log[d] = lg;
      const sd = new Set(state.gym.sessions.map((x) => x.date));
      state.gym.sessions.push(...(data.gym.sessions || []).filter((x) => !sd.has(x.date)));
    }
    migrateGym(state.gym);
    if (data.strava && data.strava.hidden) state.strava.hidden = [...new Set([...(state.strava.hidden || []), ...data.strava.hidden])];
    state.profile.onboarded = true;
    await save(); closeSheet(); render();
    toast(`Restored ${newW.length} weigh-in${newW.length === 1 ? '' : 's'} and ${newR.length} run${newR.length === 1 ? '' : 's'}`, 4000);
  } catch { toast('That file isn’t a Run Up backup or workout plan.'); }
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn && !e.target.closest('#sheet')) { e.preventDefault(); go(tabBtn.dataset.tab); return; }
  const el = e.target.closest('[data-action]');
  if (!el || el.tagName === 'INPUT') return;
  const fn = actions[el.dataset.action];
  if (fn) { e.preventDefault(); fn(el); }
});
document.addEventListener('change', (e) => {
  if (e.target.matches('input[data-action="import"]') && e.target.files[0]) importBackup(e.target.files[0]);
  if (e.target.matches('input[data-action="import-runs"]') && e.target.files.length) importRuns([...e.target.files]);
});
document.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  forms[f.dataset.form] && forms[f.dataset.form](f);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
let resizeT;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => after[tab] && after[tab](), 150); });

// iPhone home-screen apps can draw under the status bar while reporting a zero top
// safe-area inset, which hides the header. Measure it, and add the bar's height if needed.
function fixTopInset() {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:env(safe-area-inset-top);visibility:hidden;pointer-events:none';
  document.body.appendChild(probe);
  const env = probe.getBoundingClientRect().height;
  probe.remove();
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const root = document.documentElement.style;
  const fullHeight = Math.max(innerHeight, document.documentElement.clientHeight) >= screen.height - 4;
  if (standalone && /iPhone/.test(navigator.userAgent) && env < 20 && fullHeight) {
    const h = screen.height;
    root.setProperty('--safe-t', `${h >= 874 ? 62 : h >= 852 ? 59 : h >= 812 ? 50 : 20}px`);
  } else root.removeProperty('--safe-t');
}

// ---------- start ----------
async function init() {
  try { state = await loadState(); } catch { state = null; }
  if (!state) state = defaultState();
  // fill any fields added in later versions
  const d = defaultState();
  state.profile = { ...d.profile, ...state.profile };
  state.strava = { ...d.strava, ...state.strava };
  state.gym = { ...state.gym, days: { ...d.gym.days, ...state.gym.days }, history: state.gym.history || {}, sessions: state.gym.sessions || [] };
  migrateGym(state.gym);
  // Anyone who already has data in the app has set it up before.
  if (!state.profile.onboarded && (state.weights.length || state.runs.length || state.profile.dob || Object.keys(state.gym.library || {}).length)) state.profile.onboarded = true;
  save();
  persist();
  fixTopInset();
  window.addEventListener('resize', fixTopInset);
  if (!views[tab]) tab = 'home';
  render();

  const ret = S.parseReturn(location.href);
  if (ret) {
    history.replaceState(null, '', S.redirectUri());
    ret.full = location.origin + location.pathname + '?' + new URLSearchParams({ state: ret.state || '', code: ret.code || '', scope: ret.scope });
    if (ret.error) toast('Strava access was not granted.');
    else await finishConnect(ret);
  }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
init();
