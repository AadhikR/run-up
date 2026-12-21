import * as C from './calc.js';
import { loadState, saveState, persist } from './db.js';
import * as S from './strava.js';
import { weightChart, barChart, sparkline, routeSvg } from './charts.js';
import { importFiles } from './importer.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n0 = (x) => Math.round(x).toLocaleString('en-GB');
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_NAME = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const todayKey = () => DAYS[(new Date().getDay() + 6) % 7];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

let state;
let tab = localStorage.getItem('tab') || 'home';
const ui = { gymDay: todayKey(), weightRange: 'all' };

function defaultState() {
  return {
    v: 1,
    profile: { name: 'Raj', dob: null, sex: 'male', height: null, activity: 1.375, goalType: 'gain', goalWeight: null, goalStart: null, weeklyRunKm: null },
    weights: [],
    runs: [],
    gym: { days: Object.fromEntries(DAYS.map((d) => [d, []])), history: {}, sessions: [] },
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
  if (!p.height || !kg || !p.dob) return null;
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

// ---------- insights (plain-language, with the evidence behind the targets) ----------
function insights() {
  const out = [];
  const w = weights(), p = state.profile, today = C.isoDate();
  if (w.length) {
    const kg = w[w.length - 1].kg;
    const t = C.weightTrend(w);
    const g = C.rateGuide(p.goalType, kg);
    if (t) {
      const rate = t.perWeek;
      let txt = `You're ${rate >= 0 ? 'gaining' : 'losing'} ${Math.abs(C.round(rate, 2))} kg a week (trend over the ${t.window}). `;
      if (p.goalType === 'gain') {
        txt += rate < g.lo ? `That's below the ${C.round(g.lo, 2)}–${C.round(g.hi, 2)} kg/week suggested for a lean gain; add about ${n0(((g.lo - rate) * C.KCAL_PER_KG) / 7)} kcal a day.`
          : rate > g.hi ? `That's faster than the ${C.round(g.lo, 2)}–${C.round(g.hi, 2)} kg/week suggested for a lean gain, so more of it may be fat. Trim ~${n0(((rate - g.hi) * C.KCAL_PER_KG) / 7)} kcal a day.`
            : `That's inside the ${C.round(g.lo, 2)}–${C.round(g.hi, 2)} kg/week range suggested for a lean gain.`;
      } else if (p.goalType === 'lose') {
        txt += rate > g.hi ? `To lose at 0.5–1 % of body weight a week (${Math.abs(C.round(g.hi, 2))}–${Math.abs(C.round(g.lo, 2))} kg), you'd need roughly ${n0(((rate - g.hi) * C.KCAL_PER_KG) / 7)} kcal a day less.` : `That's within a muscle-sparing pace of loss.`;
      }
      out.push({ area: 'Weight', text: txt });
    }
    // data gaps
    for (let i = w.length - 1; i > 0 && i > w.length - 4; i--) {
      const gap = C.daysBetween(w[i - 1].date, w[i].date);
      if (gap > 21) { out.push({ area: 'Weight', text: `There's a ${gap}-day gap before your ${C.fmtDate(w[i].date)} weigh-in, so trends lean on older data. Weighing in 3–4 mornings a week gives a much steadier trend.` }); break; }
    }
    const since = C.daysBetween(w[w.length - 1].date, today);
    if (since >= 7) out.push({ area: 'Weight', text: `No weigh-in for ${since} days. Weigh yourself after waking, before eating, for comparable numbers.` });
    const gp = goalProgress();
    if (gp && t && Math.abs(gp.left) > 0.1) {
      if (Math.sign(gp.left) === Math.sign(t.perWeek) && Math.abs(t.perWeek) > 0.02) {
        const weeks = gp.left / t.perWeek;
        out.push({ area: 'Goal', text: `At your current trend you'd reach ${gp.goal} kg around ${C.fmtDate(C.addDays(today, Math.round(weeks * 7)), true)} (about ${Math.round(weeks)} weeks).` });
      } else out.push({ area: 'Goal', text: `Your trend is moving away from your ${gp.goal} kg goal right now.` });
    }
    out.push({ area: 'Nutrition', text: `Aim for ${n0(1.6 * kg)}–${n0(2.2 * kg)} g of protein a day (1.6–2.2 g per kg), the range where muscle gain from training levels off in studies (Morton et al., 2018).` });
  }
  // running
  const runs = state.runs;
  if (!runs.length) out.push({ area: 'Running', text: 'Import your runs from Strava, or add one, in the Running tab to get running insights.' });
  else {
    const lr = C.loadRatio(runs);
    if (lr) {
      if (lr.ratio > 1.4) out.push({ area: 'Running', text: `This week's ${C.round(lr.acute)} km is ${C.round(lr.ratio, 1)}× your 4-week average. Big jumps in load are linked to more injuries, so consider an easier few days.` });
      else if (lr.ratio < 0.7) out.push({ area: 'Running', text: `A lighter week: ${C.round(lr.acute)} km vs your ${C.round(lr.chronic)} km average. Fine for recovery; consistency is what builds fitness.` });
    }
    const wk = C.weeklyKm(runs, 2);
    if (wk[0].km > 0) out.push({ area: 'Running', text: `Keep next week under about ${C.round(wk[0].km * 1.1)} km: a 10 % rise on last week's ${C.round(wk[0].km)} km is a common safe ceiling.` });
    const pred = racePredictions();
    if (pred) out.push({ area: 'Running', text: `From your ${C.round(pred.from.distance / 1000, 2)} km on ${C.fmtDate(pred.from.date)}, estimated 5K ${C.fmtDuration(pred.p5)} and 10K ${C.fmtDuration(pred.p10)} (fitness score ${C.round(pred.vdot, 1)} VDOT).` });
  }
  // gym
  const lifts = liftSummaries();
  if (!lifts.length) out.push({ area: 'Gym', text: 'Write your routine in the Gym tab. The first weight you set for each exercise becomes its baseline.' });
  else {
    const stale = lifts.filter((l) => C.daysBetween(l.lastUp || l.base.date, today) >= 14 && l.cur.weight > 0);
    if (stale.length) {
      const names = stale.slice(0, 2).map((l) => l.name).join(' and ');
      out.push({ area: 'Gym', text: `${names} ${stale.length > 1 ? "haven't" : "hasn't"} gone up in 2+ weeks. If you're completing every set and rep with good form, add 2.5 kg (or 1–2 reps).` });
    }
    const up = lifts.filter((l) => l.diff > 0);
    if (up.length) out.push({ area: 'Gym', text: `${up.length} of ${lifts.length} lifts are above baseline, up ${C.round((up.reduce((s, l) => s + l.pct, 0) / up.length) * 100, 0)} % on average.` });
  }
  return out;
}

function racePredictions() {
  const today = C.isoDate();
  const recent = state.runs.filter((r) => r.distance >= 3000 && C.daysBetween(r.date, today) <= 90);
  let best = null, bestV = 0;
  for (const r of recent) { const v = C.vdot(r.distance, r.movingTime); if (v && v > bestV) { bestV = v; best = r; } }
  if (!best) return null;
  return { from: best, vdot: bestV, p5: C.riegel(best.movingTime, best.distance, 5000), p10: C.riegel(best.movingTime, best.distance, 10000), phm: C.riegel(best.movingTime, best.distance, 21097.5) };
}

// ---------- views ----------
const header = (title, right = '') => `<header class="top"><h1>${title}</h1><div class="top-actions">${right}</div></header>`;

function viewHome() {
  const p = state.profile, w = weights(), today = C.isoDate();
  const d = new Date();
  const kg = latestKg();
  const t = C.weightTrend(w);
  const avg7 = w.filter((x) => C.daysBetween(x.date, w[w.length - 1].date) < 7);
  const gp = goalProgress();
  const e = energy();
  const wk = C.weeklyKm(state.runs, 1)[0];
  const weekStart = C.weekStart(today);
  const gymThisWeek = state.gym.sessions.filter((s) => s.date >= weekStart).length;
  const plannedDays = DAYS.filter((x) => state.gym.days[x].length).length;

  const lane = gp
    ? `<div class="lane" role="img" aria-label="Goal progress ${Math.round(gp.pct * 100)} percent">
         <div class="lane-track"><div class="lane-fill" style="width:${gp.pct * 100}%"></div><div class="lane-runner" style="left:${gp.pct * 100}%"></div></div>
         <div class="lane-ends"><span>${gp.start} kg start</span><span>${Math.abs(C.round(gp.left, 1))} kg to go</span><span>${gp.goal} kg goal</span></div>
       </div>`
    : `<button class="lane-empty" data-action="open-settings">Set a goal weight to track progress here</button>`;

  return `
  <header class="top home-top">
    <div><p class="hello">Hi ${esc(p.name)}</p><p class="today">${['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][d.getDay()]} ${d.getDate()} ${C.MONTHS[d.getMonth()]}</p></div>
    <button class="icon-btn" data-action="open-settings" aria-label="Settings"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button>
  </header>

  <section class="hero">
    <div class="hero-row">
      <div>
        <p class="hero-label">Body weight</p>
        <p class="hero-num">${kg ?? '–'}<small>kg</small></p>
      </div>
      <div class="hero-side">
        ${avg7.length ? `<p><b>${C.round(avg7.reduce((s, x) => s + x.kg, 0) / avg7.length, 1)}</b> 7-day avg</p>` : ''}
        ${t ? `<p><b>${C.signed(t.perWeek, 2)}</b> kg/week</p>` : ''}
        ${age() != null ? `<p><b>${age()}</b> years old</p>` : ''}
      </div>
    </div>
    ${lane}
  </section>

  <section class="block">
    <h2>Today</h2>
    ${e ? `
      <p class="big-line"><b>${n0(e.target)}</b> kcal to eat</p>
      <dl class="breakdown">
        <div><dt>Daily burn without runs</dt><dd>${n0(e.base)}</dd></div>
        <div><dt>${p.goalType === 'gain' ? 'Lean-gain surplus' : p.goalType === 'lose' ? 'Fat-loss deficit' : 'Maintenance'}</dt><dd>${e.adjust >= 0 ? '+' : '−'}${n0(Math.abs(e.adjust))}</dd></div>
        <div><dt>Today's runs</dt><dd>+${n0(e.runNet)}</dd></div>
        <div><dt>Protein</dt><dd>${n0(e.protein[0])}–${n0(e.protein[1])} g</dd></div>
      </dl>
      <p class="fine">Estimates, usually within ±10 %. Your weight trend is the real test: adjust by 100–200 kcal if it drifts from target.</p>`
    : `<button class="prompt" data-action="open-settings">Add your height and birthday in Settings to get a daily calorie target</button>`}
  </section>

  <section class="block">
    <h2>This week</h2>
    <div class="week-grid">
      <button class="stat" data-tab="run"><span class="stat-num">${C.round(wk.km, 1)}<small>${p.weeklyRunKm ? ` / ${p.weeklyRunKm}` : ''} km</small></span><span class="stat-lab">${wk.count} run${wk.count === 1 ? '' : 's'}</span></button>
      <button class="stat" data-tab="gym"><span class="stat-num">${gymThisWeek}<small>${plannedDays ? ` / ${plannedDays}` : ''}</small></span><span class="stat-lab">gym sessions</span></button>
      <button class="stat" data-tab="weight"><span class="stat-num">${weekDelta()}</span><span class="stat-lab">weekly avg change</span></button>
    </div>
  </section>

  <section class="block">
    <h2>Insights</h2>
    <ul class="insights">${insights().map((i) => `<li><span class="tag">${i.area}</span><p>${esc(i.text)}</p></li>`).join('')}</ul>
  </section>`;
}
function weekDelta() {
  const wa = C.weeklyAverages(weights());
  if (wa.length < 2) return '–';
  const last = wa[wa.length - 1];
  if (last.gapWeeks !== 1) return '–';
  return `${C.signed(last.delta, 1)}<small>kg</small>`;
}

// ----- running -----
function viewRun() {
  const s = state.strava, p = state.profile;
  const runs = runsDesc();
  const weeks = C.weeklyKm(state.runs, 12);
  const cur = weeks[weeks.length - 1], prev = weeks[weeks.length - 2];
  const pred = racePredictions();
  const lr = C.loadRatio(state.runs);
  const connected = !!s.refresh;
  const actions = `<button class="btn ghost" data-action="import-open">Import</button><button class="btn" data-action="add-run">Add run</button>`;

  let list = '', month = '';
  for (const r of runs) {
    const m = r.date.slice(0, 7);
    if (m !== month) { month = m; const d = C.parseISO(r.date); list += `<li class="month">${C.MONTHS[d.getMonth()]} ${d.getFullYear()}</li>`; }
    const cal = runCal(r), d = C.parseISO(r.date);
    list += `<li><button class="run-row" data-action="open-run" data-id="${esc(r.id)}">
      <span class="run-date"><b>${d.getDate()}</b>${C.WEEKDAYS[d.getDay()]}</span>
      <span class="run-main"><span class="run-name">${esc(r.name || 'Run')}${r.source === 'strava' ? '<i class="src">Strava</i>' : ''}</span>
        <span class="run-meta">${C.round(r.distance / 1000, 2)} km, ${C.fmtDuration(r.movingTime)}, ${C.fmtPace(C.paceOf(r))} /km</span></span>
      <span class="run-kcal">+${n0(cal.net)}<small>kcal</small></span>
    </button></li>`;
  }

  return `${header('Running', actions)}
  ${connected ? `<p class="status">Strava: ${esc(s.athlete || 'connected')}${s.lastSync ? `, synced to ${C.fmtDate(C.isoDate(new Date(s.lastSync * 1000)))}` : ''}. <button class="link" data-action="sync">Sync now</button></p>`
    : runs.length ? '' : `<button class="prompt" data-action="import-open">Bring in your Strava runs: import a run’s GPX file, or your whole history from Strava’s archive</button>`}
  <section class="block">
    <div class="split">
      <div><p class="big-line"><b>${C.round(cur.km, 1)}</b> km this week</p><p class="muted">${cur.count} runs, last week ${C.round(prev.km, 1)} km</p></div>
      ${p.weeklyRunKm ? `<p class="muted right">Goal ${p.weeklyRunKm} km</p>` : ''}
    </div>
    <div id="km-chart" class="chart"></div>
  </section>
  ${pred || lr ? `<section class="block">
    <h2>Fitness</h2>
    ${pred ? `<dl class="breakdown">
      <div><dt>5K estimate</dt><dd>${C.fmtDuration(pred.p5)}</dd></div>
      <div><dt>10K estimate</dt><dd>${C.fmtDuration(pred.p10)}</dd></div>
      <div><dt>Half marathon estimate</dt><dd>${C.fmtDuration(pred.phm)}</dd></div>
      <div><dt>Fitness score (VDOT)</dt><dd>${C.round(pred.vdot, 1)}</dd></div>
    </dl><p class="fine">From your best run of 3 km+ in the last 90 days (${C.round(pred.from.distance / 1000, 2)} km on ${C.fmtDate(pred.from.date)}), using Riegel's formula. Longer predictions assume you've trained for the distance.</p>` : ''}
    ${lr ? `<p class="load"><b>Load ${C.round(lr.ratio, 2)}</b> this week vs your 4-week average. Aim to stay roughly between 0.8 and 1.3.</p>` : ''}
  </section>` : ''}
  <section class="block flush">
    <h2 class="pad">All runs</h2>
    ${runs.length ? `<ul class="runs">${list}</ul>` : `<p class="empty pad">No runs yet. Add one, or connect Strava in Settings.</p>`}
  </section>`;
}
function afterRun() {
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
      <label>Time (h:mm:ss or mm:ss)<input name="dur" required placeholder="28:30" value="${r.movingTime ? C.fmtDuration(r.movingTime) : ''}"></label>
    </div>
    <p class="preview" id="run-preview">Enter distance and time to see pace and calories.</p>
    <button class="btn wide" type="submit">${r.id ? 'Save run' : 'Add run'}</button>
  </form>`;
}
function bindRunPreview() {
  const f = $('form[data-form="run"]');
  const upd = () => {
    const km = parseFloat(f.km.value.replace(',', '.')), sec = C.parseDuration(f.dur.value);
    if (!(km > 0 && sec > 0)) return;
    const run = { distance: km * 1000, movingTime: sec, date: f.date.value || C.isoDate() };
    const cal = runCal(run);
    $('#run-preview').innerHTML = `Pace <b>${C.fmtPace(sec / km)} /km</b>. Burns about <b>${n0(cal.gross)} kcal</b>; eat about <b>${n0(cal.net)} kcal</b> extra to cover it.`;
  };
  f.addEventListener('input', upd); upd();
}

function runDetail(r) {
  const cal = runCal(r);
  const kg = C.weightOn(weights(), r.date);
  const splits = (r.splits || []).filter((s) => s.distance > 100);
  return `<h2 id="sheet-title">${esc(r.name || 'Run')}</h2>
  <p class="muted">${C.fmtDay(r.date)} ${C.parseISO(r.date).getFullYear()}${r.time ? `, ${r.time}` : ''}${r.source === 'strava' ? ', from Strava' : ', added by you'}</p>
  <div class="stats4">
    <div><b>${C.round(r.distance / 1000, 2)}</b><span>km</span></div>
    <div><b>${C.fmtDuration(r.movingTime)}</b><span>time</span></div>
    <div><b>${C.fmtPace(C.paceOf(r))}</b><span>per km</span></div>
    ${r.avgHr ? `<div><b>${Math.round(r.avgHr)}</b><span>avg bpm</span></div>` : r.elev ? `<div><b>${Math.round(r.elev)}</b><span>m climb</span></div>` : ''}
  </div>
  <div class="compensate">
    <p class="big-line"><b>${n0(cal.net)}</b> kcal to eat back</p>
    <p class="fine">This run burned about ${n0(cal.gross)} kcal${cal.source === 'Strava' ? ' (Strava)' : ` (estimated at ${kg} kg)`}; ${n0(cal.gross - cal.net)} of that you'd have burned resting anyway. Add ${n0(cal.net)} kcal to today's food on top of your usual target to keep the run from cutting into your ${state.profile.goalType === 'gain' ? 'lean gain' : 'goal'}, roughly ${Math.max(1, Math.round(cal.net / 105))} banana${Math.round(cal.net / 105) > 1 ? 's' : ''} or ${C.round(cal.net / 360, 1)} cups of cooked rice.</p>
  </div>
  ${r.polyline ? `<div id="map" class="map"></div>` : ''}
  ${splits.length ? `<h3>Splits</h3><table class="splits"><thead><tr><th>km</th><th>Pace</th><th>Climb</th>${splits.some((s) => s.hr) ? '<th>bpm</th>' : ''}</tr></thead><tbody>
    ${splits.map((s, i) => `<tr><td>${i + 1}${s.distance < 950 ? ` <small>(${Math.round(s.distance)} m)</small>` : ''}</td><td>${C.fmtPace(s.movingTime / (s.distance / 1000))}</td><td>${s.elev != null ? `${s.elev > 0 ? '+' : ''}${Math.round(s.elev)} m` : ''}</td>${splits.some((x) => x.hr) ? `<td>${s.hr ? Math.round(s.hr) : ''}</td>` : ''}</tr>`).join('')}
  </tbody></table>` : r.source === 'strava' && !r.detailed && state.strava.refresh ? `<p class="fine" id="detail-loading">Loading splits and calories from Strava…</p>` : ''}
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
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
    const line = L.polyline(pts, { color: '#2450A6', weight: 4 }).addTo(map);
    L.circleMarker(pts[0], { radius: 5, color: '#fff', fillColor: '#1F7A55', fillOpacity: 1, weight: 2 }).addTo(map);
    L.circleMarker(pts[pts.length - 1], { radius: 5, color: '#fff', fillColor: '#14212E', fillOpacity: 1, weight: 2 }).addTo(map);
    map.fitBounds(line.getBounds(), { padding: [16, 16] });
  } catch {
    el.classList.add('offline');
    el.innerHTML = routeSvg(pts);
  }
}

// ----- weight -----
function viewWeight() {
  const w = weights(), p = state.profile;
  const kg = latestKg();
  const t = C.weightTrend(w);
  const bmi = p.height && kg ? kg / (p.height / 100) ** 2 : null;
  const wa = C.weeklyAverages(w).reverse();
  const ranges = [['1m', '1M'], ['3m', '3M'], ['6m', '6M'], ['all', 'All']];

  return `${header('Weight')}
  <form data-form="weight" class="weigh-in">
    <label class="kg"><span>Weight (kg)</span><input name="kg" inputmode="decimal" required placeholder="${kg ?? '65.0'}" autocomplete="off"></label>
    <label class="date"><span>Date</span><input type="date" name="date" required max="${C.isoDate()}" value="${C.isoDate()}"></label>
    <button class="btn" type="submit">Save</button>
  </form>
  ${w.length ? `
  <section class="block">
    <dl class="breakdown cols">
      <div><dt>Now</dt><dd>${kg} kg</dd></div>
      <div><dt>Since ${C.fmtDate(w[0].date)}</dt><dd>${C.signed(kg - w[0].kg)} kg</dd></div>
      <div><dt>Trend</dt><dd>${t ? `${C.signed(t.perWeek, 2)} kg/wk` : '–'}</dd></div>
      <div><dt>BMI</dt><dd>${bmi ? C.round(bmi, 1) : '<button class="link" data-action="open-settings">add height</button>'}</dd></div>
    </dl>
    <div class="seg" role="group" aria-label="Chart range">${ranges.map(([k, l]) => `<button data-action="weight-range" data-range="${k}" aria-pressed="${ui.weightRange === k}">${l}</button>`).join('')}</div>
    <div id="weight-chart" class="chart"></div>
    <p class="legend"><span class="key dot"></span>each weigh-in <span class="key line"></span>7-day average${p.goalWeight ? ' <span class="key goal"></span>goal' : ''}</p>
  </section>
  <section class="block flush">
    <h2 class="pad">Weekly averages</h2>
    <ul class="weeks">${wa.map((x, i) => {
      const end = C.addDays(x.week, 6);
      const gap = x.gapWeeks > 1 ? `<li class="gap">No entries for ${x.gapWeeks - 1} week${x.gapWeeks > 2 ? 's' : ''}</li>` : '';
      return `<li class="week-row"><span class="wk">${C.fmtDate(x.week)} – ${C.fmtDate(end)}<small>${x.n} weigh-in${x.n > 1 ? 's' : ''}, ${x.min}–${x.max}</small></span><span class="wk-avg">${C.round(x.avg, 2).toFixed(2)}</span><span class="wk-delta ${x.delta > 0 ? 'up' : x.delta < 0 ? 'down' : ''}">${x.delta == null ? '' : C.signed(x.delta, 2)}</span></li>${gap}`;
    }).join('')}</ul>
  </section>
  <section class="block flush">
    <details class="entries"><summary class="pad">All weigh-ins (${w.length})</summary>
      <ul>${[...w].reverse().map((x) => `<li><button class="entry" data-action="edit-weight" data-date="${x.date}"><span>${C.fmtDay(x.date)} ${C.parseISO(x.date).getFullYear()}</span><b>${x.kg} kg</b></button></li>`).join('')}</ul>
    </details>
  </section>` : `<p class="empty pad">Log your first weigh-in above, or bring in past data with Settings → Restore from file.</p>`}`;
}
function afterWeight() {
  const el = $('#weight-chart');
  if (!el) return;
  const w = weights();
  const avg = C.movingAvg(w, 7);
  const days = { '1m': 31, '3m': 92, '6m': 183 }[ui.weightRange];
  const from = days ? C.addDays(C.isoDate(), -days) : '0000';
  const idx = w.findIndex((x) => x.date >= from);
  const dots = idx < 0 ? [] : w.slice(idx), line = idx < 0 ? [] : avg.slice(idx);
  const g = state.profile.goalWeight;
  const visibleGoal = g && dots.length && Math.abs(g - dots[dots.length - 1].kg) < Math.max(4, (Math.max(...dots.map((d) => d.kg)) - Math.min(...dots.map((d) => d.kg))) * 1.5);
  if (dots.length < 2) { el.innerHTML = `<p class="empty">Fewer than two weigh-ins in this range. Try a longer range.</p>`; return; }
  weightChart(el, { dots, line, goal: g, goalVisible: visibleGoal });
}
function weightEdit(date) {
  const x = state.weights.find((w) => w.date === date);
  return `<h2 id="sheet-title">Weigh-in, ${C.fmtDay(date)}</h2>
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

// ----- gym -----
function viewGym() {
  const day = ui.gymDay, items = state.gym.days[day];
  const isToday = day === todayKey();
  const doneToday = state.gym.sessions.some((s) => s.date === C.isoDate());
  const lifts = liftSummaries();
  const chips = DAYS.map((d) => `<button data-action="gym-day" data-day="${d}" aria-pressed="${d === day}" class="${state.gym.days[d].length ? 'has' : ''}${d === todayKey() ? ' is-today' : ''}">${DAY_NAME[d].slice(0, 3)}</button>`).join('');
  return `${header('Gym', `<button class="btn" data-action="add-ex">Add exercise</button>`)}
  <div class="days" role="group" aria-label="Day">${chips}</div>
  <section class="block flush">
    <h2 class="pad">${DAY_NAME[day]}${isToday ? ' (today)' : ''}</h2>
    ${items.length ? `<ul class="exercises">${items.map((x) => `<li class="ex">
      <button class="ex-main" data-action="edit-ex" data-id="${x.id}"><span class="ex-name">${esc(x.name)}</span><span class="ex-meta">${x.sets} × ${x.reps}${x.weight ? '' : ', bodyweight'}</span></button>
      <div class="stepper">
        <button data-action="step" data-id="${x.id}" data-delta="-2.5" aria-label="Lower ${esc(x.name)} by 2.5 kg">−</button>
        <span class="ex-w">${x.weight}<small>kg</small></span>
        <button data-action="step" data-id="${x.id}" data-delta="2.5" aria-label="Raise ${esc(x.name)} by 2.5 kg">+</button>
      </div></li>`).join('')}</ul>
      ${isToday ? `<div class="pad">${doneToday ? `<p class="done">Workout logged for today</p>` : `<button class="btn wide" data-action="workout-done">Log today's workout as done</button>`}</div>` : ''}`
    : `<p class="empty pad">Rest day. Use “Add exercise” to plan ${DAY_NAME[day]}.</p>`}
  </section>
  <section class="block flush">
    <h2 class="pad">Progress since baseline</h2>
    ${lifts.length ? `<ul class="lifts">${lifts.map((l) => `<li><button class="lift" data-action="ex-history" data-key="${esc(l.key)}">
      <span class="lift-name">${esc(l.name)}<small>${l.base.weight} kg on ${C.fmtDate(l.base.date)} → ${l.cur.weight} kg</small></span>
      ${sparkline(l.entries.map((e) => e.weight))}
      <span class="lift-diff ${l.diff > 0 ? 'up' : l.diff < 0 ? 'down' : ''}">${C.signed(l.diff, 1)}<small>${l.base.weight ? `${l.diff >= 0 ? '+' : '−'}${Math.abs(Math.round(l.pct * 100))} %` : 'kg'}</small></span>
    </button></li>`).join('')}</ul>` : `<p class="empty pad">Your first weight for each exercise is saved as its baseline. Every increase after that shows here.</p>`}
  </section>`;
}
function exForm(x = {}) {
  return `<h2 id="sheet-title">${x.id ? 'Edit exercise' : 'Add exercise'}</h2>
  <form data-form="ex" class="form">
    <input type="hidden" name="id" value="${esc(x.id || '')}">
    <label>Exercise<input name="name" required list="ex-names" placeholder="Bench press" value="${esc(x.name || '')}" autocomplete="off"></label>
    <datalist id="ex-names">${Object.values(state.gym.history).map((h) => `<option value="${esc(h.name)}">`).join('')}</datalist>
    <div class="three">
      <label>Weight (kg)<input name="weight" inputmode="decimal" required value="${x.weight ?? ''}" placeholder="40"></label>
      <label>Sets<input name="sets" inputmode="numeric" required value="${x.sets ?? 3}"></label>
      <label>Reps<input name="reps" inputmode="numeric" required value="${x.reps ?? 10}"></label>
    </div>
    <label>Day<select name="day">${DAYS.map((d) => `<option value="${d}" ${d === (x.day || ui.gymDay) ? 'selected' : ''}>${DAY_NAME[d]}</option>`).join('')}</select></label>
    <p class="fine">Use 0 kg for bodyweight moves. The first weight you save for an exercise is its baseline; later changes are recorded with the date.</p>
    <button class="btn wide" type="submit">${x.id ? 'Save exercise' : 'Add exercise'}</button>
  </form>
  ${x.id ? `<div class="sheet-actions"><button class="btn danger" data-action="delete-ex" data-id="${esc(x.id)}">Remove from ${DAY_NAME[x.day]}</button></div>` : ''}`;
}
function exHistory(key) {
  const h = state.gym.history[key];
  const l = liftSummaries().find((s) => s.key === key);
  return `<h2 id="sheet-title">${esc(h.name)}</h2>
  <div class="stats4">
    <div><b>${l.base.weight}</b><span>baseline kg</span></div>
    <div><b>${l.cur.weight}</b><span>now kg</span></div>
    <div><b>${C.signed(l.diff, 1)}</b><span>kg gained</span></div>
    <div><b>${C.round(l.best1rm, 1)}</b><span>est. 1-rep max</span></div>
  </div>
  <p class="fine">Estimated 1-rep max uses the Epley formula from your best weight × reps.</p>
  <ul class="history">${[...h.entries].reverse().map((e, i, arr) => {
    const prev = arr[i + 1];
    const tag = !prev ? '<i class="base">baseline</i>' : e.weight > prev.weight ? `<i class="up">${C.signed(e.weight - prev.weight, 1)} kg</i>` : e.weight < prev.weight ? `<i class="down">${C.signed(e.weight - prev.weight, 1)} kg</i>` : '<i>sets/reps</i>';
    return `<li><span>${C.fmtDay(e.date)} ${C.parseISO(e.date).getFullYear()}</span><b>${e.weight} kg, ${e.sets} × ${e.reps}</b>${tag}</li>`;
  }).join('')}</ul>`;
}
function findEx(id) {
  for (const d of DAYS) { const x = state.gym.days[d].find((e) => e.id === id); if (x) return { ...x, day: d }; }
  return null;
}
// Records a change in an exercise's history. The very first entry is the baseline.
function recordLift(name, weight, sets, reps, { correction = false } = {}) {
  const k = C.exKey(name), today = C.isoDate();
  const h = state.gym.history[k] || (state.gym.history[k] = { name: name.trim(), entries: [] });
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
function syncExerciseWeights(name, weight, sets, reps, exceptId) {
  // keep the same exercise on other days in step with the latest weight
  const k = C.exKey(name);
  for (const d of DAYS) for (const x of state.gym.days[d]) if (x.id !== exceptId && C.exKey(x.name) === k) x.weight = weight;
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
    <li>Tap <b>Choose files</b> and pick the zip. Runs you already have are updated, not duplicated.</li>
  </ol>
  <label class="btn wide file">Choose files<input type="file" multiple data-action="import-runs" hidden></label>
  <p class="fine">Imported from a GPX file: distance, time, pace, route, per-km splits and heart rate. Strava’s calorie figure isn’t in GPX files, so the app estimates it. The archive includes Strava’s calories.</p>`;
}
async function importRuns(files) {
  closeSheet();
  toast('Importing…', 0);
  try {
    const r = await importFiles(files, state, (m) => toast(m, 0));
    await save();
    rerender();
    const parts = [];
    if (r.added) parts.push(`added ${r.added} run${r.added > 1 ? 's' : ''}`);
    if (r.updated) parts.push(`updated ${r.updated}`);
    let msg = parts.length ? `Strava import: ${parts.join(', ')}.` : 'No new runs found in that file.';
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
      <label>Sex (for calorie formula)<select name="sex"><option value="male" ${p.sex === 'male' ? 'selected' : ''}>Male</option><option value="female" ${p.sex === 'female' ? 'selected' : ''}>Female</option></select></label>
    </div>
    <label>Daily activity, not counting runs<select name="activity">
      ${[[1.2, 'Mostly sitting'], [1.375, 'Light: on your feet some of the day, gym 3×/week'], [1.55, 'Moderate: lots of walking or an active job, plus gym'], [1.725, 'Very active: physical job plus hard training']].map(([v, l]) => `<option value="${v}" ${p.activity === v ? 'selected' : ''}>${l}</option>`).join('')}
    </select></label>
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
    <h3>Backup</h3>
    <p class="fine">Your data is stored only on this phone. Save a backup file now and then, and keep it in Files, Drive or iCloud.</p>
    <div class="sheet-actions">
      <button class="btn ghost" data-action="export">Save backup file</button>
      <label class="btn ghost file">Restore from file<input type="file" accept="application/json,.json" data-action="import" hidden></label>
    </div>
  </section>
  <p class="fine about">Calorie targets use Mifflin-St Jeor for resting burn and ACSM equations for runs. Rate targets follow published guidance for lean gain (0.25–0.5 % of body weight a week) and fat loss (0.5–1 % a week).</p>`;
}

// ---------- render + sheet + toast ----------
const views = { home: viewHome, run: viewRun, weight: viewWeight, gym: viewGym };
const after = { run: afterRun, weight: afterWeight };
function render() {
  document.querySelectorAll('.tabbar button').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  const v = $('#view');
  const y = window.scrollY;
  v.innerHTML = views[tab]();
  v.dataset.view = tab;
  after[tab] && after[tab]();
  return y;
}
function go(t) { tab = t; localStorage.setItem('tab', t); render(); window.scrollTo(0, 0); }
function rerender() { const y = window.scrollY; render(); window.scrollTo(0, y); }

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
  'gym-day': (el) => { ui.gymDay = el.dataset.day; rerender(); },
  'add-ex': () => openSheet(exForm()),
  'edit-ex': (el) => openSheet(exForm(findEx(el.dataset.id))),
  'delete-ex': async (el) => {
    const x = findEx(el.dataset.id);
    if (!confirm(`Remove ${x.name} from ${DAY_NAME[x.day]}? Its progress history is kept.`)) return;
    state.gym.days[x.day] = state.gym.days[x.day].filter((e) => e.id !== x.id);
    await save(); closeSheet(); rerender();
  },
  step: async (el) => {
    const x = findEx(el.dataset.id);
    const ref = state.gym.days[x.day].find((e) => e.id === x.id);
    const w = Math.max(0, C.round(ref.weight + Number(el.dataset.delta), 2));
    if (w === ref.weight) return;
    ref.weight = w;
    syncExerciseWeights(ref.name, w, ref.sets, ref.reps, ref.id);
    const res = recordLift(ref.name, w, ref.sets, ref.reps);
    await save(); rerender();
    if (res === 'up') toast(`${ref.name}: ${w} kg recorded as progress`);
  },
  'workout-done': async () => {
    state.gym.sessions.push({ date: C.isoDate(), day: todayKey() });
    await save(); rerender(); toast('Workout logged');
  },
  'ex-history': (el) => openSheet(exHistory(el.dataset.key)),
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
    await save(); rerender();
    toast(existing ? `Updated ${C.fmtDate(f.date.value)} to ${kg} kg` : `Saved ${kg} kg`);
  },
  'weight-edit': async (f) => {
    const kg = num(f.kg.value);
    if (!(kg > 25 && kg < 250)) return toast('Enter your weight in kg, like 68.4');
    state.weights = state.weights.filter((w) => w.date !== f.orig.value && w.date !== f.date.value);
    state.weights.push({ date: f.date.value, kg });
    await save(); closeSheet(); rerender(); toast('Weigh-in saved');
  },
  ex: async (f) => {
    const name = f.name.value.trim(), weight = num(f.weight.value), sets = parseInt(f.sets.value, 10), reps = parseInt(f.reps.value, 10), day = f.day.value;
    if (!name) return toast('Give the exercise a name');
    if (!(weight >= 0)) return toast('Enter the weight in kg (0 for bodyweight)');
    if (!(sets > 0 && reps > 0)) return toast('Enter sets and reps as whole numbers');
    let res;
    if (f.id.value) {
      const old = findEx(f.id.value);
      state.gym.days[old.day] = state.gym.days[old.day].filter((e) => e.id !== old.id);
      // renaming moves the history if the new name has none yet
      const ok = C.exKey(old.name), nk = C.exKey(name);
      if (ok !== nk && state.gym.history[ok] && !state.gym.history[nk] && !DAYS.some((d) => state.gym.days[d].some((e) => C.exKey(e.name) === ok))) {
        state.gym.history[nk] = { ...state.gym.history[ok], name }; delete state.gym.history[ok];
      }
      state.gym.days[day].push({ id: old.id, name, weight, sets, reps });
    } else state.gym.days[day].push({ id: uid(), name, weight, sets, reps });
    res = recordLift(name, weight, sets, reps, { correction: !!f.id.value });
    syncExerciseWeights(name, weight, sets, reps, f.id.value);
    ui.gymDay = day;
    await save(); closeSheet(); rerender();
    toast(res === 'baseline' ? `${name}: baseline set at ${weight} kg` : res === 'up' ? `${name}: ${weight} kg recorded as progress` : 'Exercise saved');
  },
  settings: async (f) => {
    const p = state.profile;
    const h = num(f.height.value), gw = num(f.goalWeight.value), rk = num(f.weeklyRunKm.value);
    p.name = f.name.value.trim() || 'Raj';
    p.dob = f.dob.value || p.dob;
    p.height = h > 100 && h < 250 ? h : null;
    p.sex = f.sex.value;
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
    if (!data || !Array.isArray(data.weights) || !data.profile) throw new Error();
    if (!confirm(`Restore this backup? It replaces what's on this phone (${data.weights.length} weigh-ins, ${data.runs.length} runs).`)) return;
    const keep = state.strava;
    state = { ...defaultState(), ...data, strava: { ...data.strava, clientSecret: keep.clientSecret, access: keep.access, refresh: keep.refresh, expiresAt: keep.expiresAt } };
    await save(); closeSheet(); render(); toast('Backup restored');
  } catch { toast('That file isn’t a Run Up backup.'); }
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

// ---------- start ----------
async function init() {
  try { state = await loadState(); } catch { state = null; }
  if (!state) state = defaultState();
  // fill any fields added in later versions
  const d = defaultState();
  state.profile = { ...d.profile, ...state.profile };
  state.strava = { ...d.strava, ...state.strava };
  state.gym = { ...d.gym, ...state.gym, days: { ...d.gym.days, ...state.gym.days } };
  persist();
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
