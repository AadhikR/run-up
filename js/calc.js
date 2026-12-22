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
export const signed = (n, dp = 1) => { const r = round(n, dp); return (r > 0 ? '+' : r < 0 ? '−' : '±') + Math.abs(r).toFixed(dp); };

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
// Running Level standards (runninglevel.com, model of 26 Oct 2026): finish times that are faster
// than 5 / 20 / 50 / 80 / 95 % of runners of the same sex, by age (10 to 90).
const LEVEL_PCTS = [5, 20, 50, 80, 95];
const T = (s) => s.split(':').reduce((a, x) => a * 60 + +x, 0);
const table = (txt) => Object.fromEntries(txt.trim().split('\n').map((l) => { const [a, ...t] = l.trim().split(/\s+/); return [+a, t.map(T)]; }));
const STANDARDS = {
  male: {
    5000: table(`
      10 39:29 33:53 29:13 25:29 22:33
      15 32:21 27:46 23:57 20:53 18:29
      20 30:38 26:18 22:41 19:46 17:30
      25 30:38 26:18 22:41 19:46 17:30
      30 30:50 26:28 22:50 19:54 17:37
      35 31:24 26:56 23:14 20:16 17:56
      40 32:21 27:46 23:57 20:52 18:28
      45 33:35 28:49 24:51 21:40 19:11
      50 34:55 29:58 25:51 22:32 19:56
      55 36:22 31:12 26:55 23:28 20:46
      60 37:56 32:33 28:04 24:28 21:40
      65 39:38 34:01 29:20 25:35 22:38
      70 41:37 35:43 30:48 26:51 23:46
      75 44:26 38:08 32:54 28:41 25:23
      80 49:10 42:12 36:24 31:44 28:05
      85 56:57 48:52 42:09 36:45 32:31
      90 1:09:29 59:38 51:26 44:50 39:41`),
    10000: table(`
      10 1:27:45 1:15:36 1:05:11 56:36 49:46
      15 1:09:27 59:50 51:35 44:47 39:23
      20 1:05:16 56:14 48:28 42:05 37:00
      25 1:05:16 56:14 48:28 42:05 37:00
      30 1:05:24 56:21 48:34 42:10 37:05
      35 1:06:13 57:03 49:11 42:42 37:33
      40 1:07:49 58:26 50:22 43:44 38:27
      45 1:10:17 1:00:34 52:12 45:20 39:51
      50 1:13:06 1:02:59 54:18 47:09 41:27
      55 1:16:09 1:05:36 56:33 49:06 43:11
      60 1:19:28 1:08:28 59:01 51:15 45:04
      65 1:23:05 1:11:34 1:01:42 53:35 47:06
      70 1:27:03 1:15:00 1:04:39 56:08 49:21
      75 1:32:10 1:19:25 1:08:27 59:26 52:16
      80 1:42:01 1:27:53 1:15:46 1:05:47 57:50
      85 2:00:28 1:43:47 1:29:28 1:17:41 1:08:18
      90 2:34:24 2:13:01 1:54:41 1:39:34 1:27:33`),
    21097.5: table(`
      10 3:28:36 2:58:18 2:33:46 2:14:26 1:59:31
      15 2:38:21 2:15:21 1:56:43 1:42:03 1:30:43
      20 2:23:33 2:02:41 1:45:48 1:32:30 1:22:14
      25 2:23:33 2:02:41 1:45:48 1:32:30 1:22:14
      30 2:23:35 2:02:44 1:45:50 1:32:32 1:22:16
      35 2:25:07 2:04:02 1:46:58 1:33:31 1:23:08
      40 2:28:59 2:07:20 1:49:49 1:36:00 1:25:21
      45 2:35:12 2:12:39 1:54:24 1:40:01 1:28:55
      50 2:42:14 2:18:40 1:59:35 1:44:33 1:32:57
      55 2:49:57 2:25:16 2:05:16 1:49:31 1:37:22
      60 2:58:27 2:32:32 2:11:32 1:55:00 1:42:14
      65 3:07:49 2:40:32 2:18:26 2:01:02 1:47:36
      70 3:18:14 2:49:26 2:26:07 2:07:45 1:53:34
      75 3:29:59 2:59:29 2:34:47 2:15:19 2:00:18
      80 3:50:13 3:16:47 2:49:42 2:28:21 2:11:54
      85 4:29:37 3:50:27 3:18:44 2:53:45 2:34:28
      90 6:36:25 5:38:50 4:52:12 4:15:27 3:47:07`),
  },
  female: {
    5000: table(`
      10 45:11 38:47 33:19 28:49 25:16
      15 39:47 34:09 29:20 25:23 22:14
      20 37:03 31:48 27:19 23:38 20:42
      25 37:04 31:49 27:20 23:39 20:43
      30 37:55 32:33 27:57 24:11 21:12
      35 39:07 33:34 28:50 24:57 21:52
      40 40:23 34:40 29:47 25:46 22:35
      45 41:45 35:50 30:47 26:38 23:20
      50 43:12 37:05 31:51 27:33 24:09
      55 44:45 38:25 33:00 28:33 25:01
      60 46:28 39:53 34:15 29:38 25:58
      65 48:50 41:55 36:00 31:09 27:18
      70 52:16 44:52 38:32 33:21 29:13
      75 57:10 49:05 42:09 36:28 31:58
      80 1:04:19 55:12 47:25 41:01 35:57
      85 1:15:07 1:04:29 55:23 47:55 42:00
      90 1:32:47 1:19:39 1:08:25 59:12 51:52`),
    10000: table(`
      10 1:34:50 1:21:35 1:10:28 1:01:29 54:25
      15 1:24:07 1:12:22 1:02:31 54:33 48:17
      20 1:16:28 1:05:47 56:49 49:35 43:53
      25 1:15:48 1:05:12 56:20 49:09 43:30
      30 1:16:35 1:05:54 56:55 49:40 43:57
      35 1:18:18 1:07:22 58:12 50:46 44:56
      40 1:20:51 1:09:34 1:00:05 52:26 46:24
      45 1:23:46 1:12:04 1:02:15 54:19 48:04
      50 1:27:07 1:14:57 1:04:45 56:29 50:00
      55 1:30:51 1:18:10 1:07:31 58:55 52:09
      60 1:35:38 1:22:17 1:11:05 1:02:01 54:54
      65 1:40:30 1:26:27 1:14:41 1:05:10 57:41
      70 1:47:00 1:32:03 1:19:31 1:09:23 1:01:25
      75 1:56:53 1:40:34 1:26:52 1:15:48 1:07:05
      80 2:11:55 1:53:30 1:38:03 1:25:33 1:15:43
      85 2:35:48 2:14:02 1:55:47 1:41:02 1:29:25
      90 3:17:13 2:49:40 2:26:34 2:07:53 1:53:11`),
    21097.5: table(`
      10 3:41:46 3:10:49 2:45:20 2:25:00 2:09:09
      15 3:04:57 2:39:08 2:17:53 2:00:55 1:47:42
      20 2:47:29 2:24:06 2:04:51 1:49:30 1:37:32
      25 2:45:01 2:21:59 2:03:01 1:47:53 1:36:05
      30 2:46:02 2:22:51 2:03:47 1:48:33 1:36:41
      35 2:48:13 2:24:44 2:05:24 1:49:59 1:37:57
      40 2:51:42 2:27:44 2:08:00 1:52:15 1:39:59
      45 2:57:14 2:32:30 2:12:08 1:55:52 1:43:12
      50 3:04:21 2:38:37 2:17:26 2:00:31 1:47:21
      55 3:12:41 2:45:47 2:23:39 2:05:58 1:52:12
      60 3:22:51 2:54:32 2:31:13 2:12:37 1:58:07
      65 3:37:11 3:06:53 2:41:55 2:22:00 2:06:28
      70 3:56:03 3:23:07 2:55:59 2:34:20 2:17:28
      75 4:21:20 3:44:52 3:14:50 2:50:52 2:32:11
      80 4:56:13 4:14:52 3:40:50 3:13:40 2:52:29
      85 6:39:04 5:43:22 4:57:30 4:20:54 3:52:23
      90 9:05:25 7:49:17 6:46:37 5:56:35 5:17:36`),
  },
};
function standardsFor(dist, age, sex) {
  const rows = STANDARDS[sex === 'female' ? 'female' : 'male'][dist];
  const ages = Object.keys(rows).map(Number);
  const a = Math.max(ages[0], Math.min(ages[ages.length - 1], age));
  const lo = ages.filter((x) => x <= a).pop(), hi = ages.find((x) => x >= a);
  const f = hi === lo ? 0 : (a - lo) / (hi - lo);
  return rows[lo].map((t, i) => t + (rows[hi][i] - t) * f);
}
// Share of runners (same age and sex) this time is faster than, 1–99.
export function runPercentile(dist, seconds, age, sex = 'male') {
  if (!STANDARDS.male[dist]) return null;
  const t = standardsFor(dist, age, sex); // slowest (5 %) to fastest (95 %)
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

// ---------- pace analysis ----------
// Running speed (m/min) at a given oxygen cost, the inverse of Daniels & Gilbert's VO2 equation.
export function velAtVo2(vo2) {
  const a = 0.000104, b = 0.182258, c = -4.6 - vo2;
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}
// Training paces in s/km from a VDOT, at the intensities in Daniels' Running Formula:
// easy 59–74 %, marathon ~80 %, threshold ~88 %, interval ~98 %, repetition ~105 % of VO2max.
export function trainingPaces(v) {
  const p = (f) => 60000 / velAtVo2(v * f);
  return { easy: [p(0.74), p(0.62)], marathon: p(0.8), threshold: p(0.88), interval: p(0.975), rep: p(1.05) };
}
// Average pace of a set of runs, weighted by distance (s/km).
export const paceOfRuns = (runs) => { const d = runs.reduce((s, r) => s + r.distance, 0); return d ? runs.reduce((s, r) => s + r.movingTime, 0) / (d / 1000) : 0; };
// Whole-km splits only (the last partial km is dropped).
export const fullSplits = (r) => (r.splits || []).filter((s) => s.distance >= 950 && s.movingTime > 0);
// Negative split = second half faster than the first by more than 2 %.
export function splitType(r) {
  const sp = fullSplits(r);
  if (sp.length < 3) return null;
  const h = Math.floor(sp.length / 2), pace = (a) => a.reduce((s, x) => s + x.movingTime, 0) / (a.reduce((s, x) => s + x.distance, 0) / 1000);
  const first = pace(sp.slice(0, h)), second = pace(sp.slice(-h)), diff = (second - first) / first;
  return { type: diff < -0.02 ? 'negative' : diff > 0.02 ? 'positive' : 'even', diff, first, second };
}
export const stdev = (xs) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length); };
