// Pure calculations: dates, energy, weight trends, running and gym metrics.
// Formulas and their sources are noted inline so the numbers can be checked.

export const DAY_MS = 86400000;

// ---------- dates (local, stored as YYYY-MM-DD) ----------
export function isoDate(d = new Date()) {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
}
export function parseISO(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function daysBetween(a, b) {
  return Math.round((parseISO(b) - parseISO(a)) / DAY_MS);
}
export function addDays(s, n) {
  const d = parseISO(s);
  d.setDate(d.getDate() + n);
  return isoDate(d);
}
// Weeks run Monday to Sunday.
export function weekStart(s) {
  const d = parseISO(s);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return isoDate(d);
}
export function ageOn(dob, on = isoDate()) {
  const [y, m, d] = dob.split('-').map(Number);
  const [Y, M, D] = on.split('-').map(Number);
  let a = Y - y;
  if (M < m || (M === m && D < d)) a--;
  return a;
}

// ---------- formatting ----------
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function fmtDate(s, withYear = false) {
  const d = parseISO(s);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${withYear ? ' ' + d.getFullYear() : ''}`;
}
export function fmtDay(s) {
  const d = parseISO(s);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
export function fmtDuration(sec) {
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
export function fmtPace(secPerKm) {
  if (!isFinite(secPerKm) || secPerKm <= 0) return '–';
  const m = Math.floor(secPerKm / 60), s = Math.round(secPerKm % 60);
  return s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}`;
}
export function parseDuration(str) {
  // accepts h:mm:ss, mm:ss or plain minutes
  const parts = String(str).trim().split(':').map(Number);
  if (parts.some(isNaN)) return NaN;
  if (parts.length === 1) return parts[0] * 60;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}
export const round = (n, dp = 1) => Math.round(n * 10 ** dp) / 10 ** dp;
export const signed = (n, dp = 1) => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(round(n, dp)).toFixed(dp);

// ---------- energy ----------
// Mifflin-St Jeor (1990) resting metabolic rate.
export function bmr({ kg, heightCm, age, sex }) {
  return 10 * kg + 6.25 * heightCm - 5 * age + (sex === 'female' ? -161 : 5);
}

// ACSM metabolic equations. Running: VO2 = 0.2·v + 3.5 (v in m/min);
// walking below ~8 km/h: VO2 = 0.1·v + 3.5. 1 L O2 ≈ 5 kcal.
// "Net" removes the resting 3.5 ml/kg/min you'd burn anyway, which is what a run adds
// to your day and what you need to eat back. For running it works out to ≈1 kcal per kg per km.
export function runCalories(run, kg) {
  const min = (run.movingTime || 0) / 60;
  if (!min || !run.distance) return { gross: 0, net: 0, source: 'none' };
  const v = run.distance / min;
  const resting = (3.5 * kg * min * 5) / 1000;
  let gross;
  if (run.calories) gross = run.calories;
  else gross = (((v < 134 ? 0.1 : 0.2) * v + 3.5) * kg * min * 5) / 1000;
  return {
    gross: Math.round(gross),
    net: Math.round(Math.max(0, gross - resting)),
    source: run.calories ? 'Strava' : 'estimate',
  };
}

// ---------- weight ----------
export function sortWeights(ws) {
  return [...ws].sort((a, b) => (a.date < b.date ? -1 : 1));
}
export function weightOn(ws, date) {
  // weigh-in closest to the date (either side)
  let best = null, bestGap = Infinity;
  for (const w of ws) { const g = Math.abs(daysBetween(w.date, date)); if (g < bestGap) { best = w; bestGap = g; } }
  return (best || { kg: 65 }).kg;
}
export function linreg(pts) {
  const n = pts.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const p of pts) { sx += p.x; sy += p.y; sxx += p.x * p.x; sxy += p.x * p.y; }
  const den = n * sxx - sx * sx;
  const slope = den ? (n * sxy - sx * sy) / den : 0;
  return { slope, intercept: (sy - slope * sx) / n };
}
// One value per day from the first weigh-in to the last. Days without a weigh-in are filled
// on a straight line between the weigh-ins either side (real: false marks those).
export function dailySeries(ws) {
  const out = [];
  for (let i = 0; i < ws.length; i++) {
    const a = ws[i], b = ws[i + 1];
    out.push({ date: a.date, kg: a.kg, real: true });
    if (!b) break;
    const gap = daysBetween(a.date, b.date);
    for (let k = 1; k < gap; k++) out.push({ date: addDays(a.date, k), kg: a.kg + ((b.kg - a.kg) * k) / gap, real: false });
  }
  return out;
}
// Weight trend over the last `days` days (filled daily series), ending at the latest weigh-in.
export function weightTrend(ws, days = 28) {
  const all = dailySeries(ws);
  if (all.length < 8) return null;
  const win = all.slice(-(days + 1));
  const { slope } = linreg(win.map((d, i) => ({ x: i, y: d.kg })));
  return { perWeek: slope * 7, change: win[win.length - 1].kg - win[0].kg, from: win[0].date, days: win.length - 1 };
}
export function movingAvg(days, len = 7) {
  // expects one entry per day (see dailySeries)
  let sum = 0;
  return days.map((d, i) => {
    sum += d.kg;
    if (i >= len) sum -= days[i - len].kg;
    return { date: d.date, kg: sum / Math.min(i + 1, len) };
  });
}
// Weekly (Mon–Sun) averages over the filled daily series, so every week has a value.
export function weeklyAverages(ws) {
  const map = new Map();
  for (const d of dailySeries(ws)) {
    const k = weekStart(d.date);
    if (!map.has(k)) map.set(k, { sum: 0, days: 0, real: 0 });
    const w = map.get(k);
    w.sum += d.kg; w.days++; if (d.real) w.real++;
  }
  const weeks = [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([week, w]) => ({ week, avg: w.sum / w.days, n: w.real, est: w.days - w.real }));
  weeks.forEach((w, i) => { w.delta = i ? w.avg - weeks[i - 1].avg : null; });
  return weeks;
}
// Rate guidance. Gaining: ~0.25–0.5 % of body weight per week (≈1–2 %/month), the
// range suggested for newer lifters to keep fat gain low (Helms, Aragon et al.).
// Losing: 0.5–1 %/week preserves lean mass (Garthe 2011; Helms 2014).
export function rateGuide(goalType, kg) {
  if (goalType === 'gain') return { lo: 0.0025 * kg, hi: 0.005 * kg };
  if (goalType === 'lose') return { lo: -0.01 * kg, hi: -0.005 * kg };
  return { lo: -0.1, hi: 0.1 };
}
// ~7700 kcal per kg of body-mass change (a rough rule; real gains include lean tissue).
export const KCAL_PER_KG = 7700;

// ---------- running ----------
export const paceOf = (r) => (r.distance ? r.movingTime / (r.distance / 1000) : 0);
// Daniels & Gilbert VDOT from a single performance.
export function vdot(distanceM, timeSec) {
  const t = timeSec / 60;
  if (t < 8 || distanceM < 1500) return null;
  const v = distanceM / t;
  const vo2 = -4.6 + 0.182258 * v + 0.000104 * v * v;
  const pct = 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t);
  return vo2 / pct;
}
// Riegel (1981): T2 = T1 · (D2/D1)^1.06
export const riegel = (t1, d1, d2) => t1 * (d2 / d1) ** 1.06;

export function weeklyKm(runs, weeks = 12, today = isoDate()) {
  const cur = weekStart(today);
  const out = [];
  for (let i = weeks - 1; i >= 0; i--) out.push({ week: addDays(cur, -7 * i), km: 0, count: 0 });
  const idx = new Map(out.map((w, i) => [w.week, i]));
  for (const r of runs) {
    const i = idx.get(weekStart(r.date));
    if (i !== undefined) { out[i].km += r.distance / 1000; out[i].count++; }
  }
  return out;
}
// Acute:chronic workload ratio by distance: last 7 days vs the weekly average of the
// last 28. Ratios above ~1.3–1.5 have been linked to higher injury risk (Gabbett 2016);
// treat it as a nudge, not a rule.
export function loadRatio(runs, today = isoDate()) {
  const km = (from) => runs.filter((r) => r.date > addDays(today, -from) && r.date <= today).reduce((s, r) => s + r.distance / 1000, 0);
  const first = runs.reduce((m, r) => (r.date < m ? r.date : m), today);
  if (daysBetween(first, today) < 21) return null;
  const acute = km(7), chronic = km(28) / 4;
  if (!chronic) return null;
  return { acute, chronic, ratio: acute / chronic };
}

// ---------- gym ----------
// Epley estimated one-rep max.
export const epley = (w, reps) => (reps <= 1 ? w : w * (1 + reps / 30));
export const exKey = (name) => name.trim().toLowerCase().replace(/\s+/g, ' ');

// ---------- running percentiles ----------
// Running Level male standards (runninglevel.com, model of 26 Oct 2026): finish times in seconds
// that are faster than 5 / 20 / 50 / 80 / 95 % of runners, by age.
const LEVEL_PCTS = [5, 20, 50, 80, 95];
const T = (s) => s.split(':').reduce((a, x) => a * 60 + +x, 0);
const STANDARDS = {
  5000: { 15: ['32:21', '27:46', '23:57', '20:53', '18:29'], 20: ['30:38', '26:18', '22:41', '19:46', '17:30'], 25: ['30:38', '26:18', '22:41', '19:46', '17:30'], 30: ['30:50', '26:28', '22:50', '19:54', '17:37'] },
  10000: { 15: ['1:09:27', '59:50', '51:35', '44:47', '39:23'], 20: ['1:05:16', '56:14', '48:28', '42:05', '37:00'], 25: ['1:05:16', '56:14', '48:28', '42:05', '37:00'], 30: ['1:05:24', '56:21', '48:34', '42:10', '37:05'] },
  21097.5: { 15: ['2:38:21', '2:15:21', '1:56:43', '1:42:03', '1:30:43'], 20: ['2:23:33', '2:02:41', '1:45:48', '1:32:30', '1:22:14'], 25: ['2:23:33', '2:02:41', '1:45:48', '1:32:30', '1:22:14'], 30: ['2:23:35', '2:02:44', '1:45:50', '1:32:32', '1:22:16'] },
};
function standardsFor(dist, age) {
  const rows = STANDARDS[dist];
  const ages = Object.keys(rows).map(Number);
  const a = Math.max(ages[0], Math.min(ages[ages.length - 1], age));
  const lo = ages.filter((x) => x <= a).pop(), hi = ages.find((x) => x >= a);
  const f = hi === lo ? 0 : (a - lo) / (hi - lo);
  return rows[lo].map((t, i) => T(t) + (T(rows[hi][i]) - T(t)) * f);
}
// Share of runners (same age, male) this time is faster than, 1–99.
export function runPercentile(dist, seconds, age) {
  if (!STANDARDS[dist]) return null;
  const t = standardsFor(dist, age); // slowest (5 %) to fastest (95 %)
  if (seconds >= t[0]) return Math.max(1, Math.round(5 * (t[0] / seconds) ** 6));
  if (seconds <= t[4]) return Math.min(99, Math.round(95 + 4 * Math.min(1, (t[4] - seconds) / (t[4] * 0.12))));
  for (let i = 0; i < 4; i++) {
    if (seconds <= t[i] && seconds >= t[i + 1]) return Math.round(LEVEL_PCTS[i] + ((LEVEL_PCTS[i + 1] - LEVEL_PCTS[i]) * (t[i] - seconds)) / (t[i] - t[i + 1]));
  }
  return null;
}
export function levelName(pct) {
  return pct >= 95 ? 'Elite' : pct >= 80 ? 'Advanced' : pct >= 50 ? 'Intermediate' : pct >= 20 ? 'Novice' : pct >= 5 ? 'Beginner' : 'Starting out';
}
