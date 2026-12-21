// Strava connection without a server: your own API app's Client ID and Secret are kept
// on this phone only, and the browser talks to Strava directly.
const AUTH = 'https://www.strava.com/oauth/authorize';
const TOKEN = 'https://www.strava.com/oauth/token';
const API = 'https://www.strava.com/api/v3';
const RUN_TYPES = new Set(['Run', 'TrailRun', 'VirtualRun']);

export class StravaError extends Error {
  constructor(msg, code) { super(msg); this.code = code; }
}

export const redirectUri = () => location.origin + location.pathname;

export function authUrl(clientId) {
  const state = Math.random().toString(36).slice(2);
  localStorage.setItem('strava_oauth_state', state);
  const q = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri(),
    approval_prompt: 'auto',
    scope: 'read,activity:read_all',
    state,
  });
  return `${AUTH}?${q}`;
}

// Reads ?code= from a URL (the app's own address after Strava sends you back, or one you paste).
export function parseReturn(urlStr) {
  let u;
  try { u = new URL(urlStr); } catch { return null; }
  const code = u.searchParams.get('code'), error = u.searchParams.get('error');
  if (!code && !error) return null;
  return { code, error, scope: u.searchParams.get('scope') || '', state: u.searchParams.get('state') };
}

async function tokenRequest(s, params) {
  const body = new URLSearchParams({ client_id: s.clientId, client_secret: s.clientSecret, ...params });
  const res = await fetch(TOKEN, { method: 'POST', body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 400 || res.status === 401) throw new StravaError('Strava rejected the Client ID or Secret, or the code expired. Check them in Settings and connect again.', 'auth');
    throw new StravaError(`Strava sign-in failed (${res.status}).`, 'http');
  }
  s.access = data.access_token;
  s.refresh = data.refresh_token;
  s.expiresAt = data.expires_at;
  if (data.athlete) s.athlete = [data.athlete.firstname, data.athlete.lastname].filter(Boolean).join(' ');
  return s;
}

export async function exchangeCode(s, ret) {
  if (ret.error) throw new StravaError('Strava access was not granted.', 'denied');
  if (!/activity:read/.test(ret.scope)) throw new StravaError('Tick "View data about your activities" on the Strava screen, then connect again.', 'scope');
  return tokenRequest(s, { code: ret.code, grant_type: 'authorization_code' });
}

async function ensureToken(s) {
  if (!s.refresh) throw new StravaError('Strava is not connected.', 'auth');
  if (!s.access || s.expiresAt - 120 < Date.now() / 1000) await tokenRequest(s, { refresh_token: s.refresh, grant_type: 'refresh_token' });
}

async function api(s, path, retried = false) {
  await ensureToken(s);
  const res = await fetch(API + path, { headers: { Authorization: `Bearer ${s.access}` } });
  if (res.status === 401 && !retried) { s.expiresAt = 0; return api(s, path, true); }
  if (res.status === 429) throw new StravaError('Strava’s request limit is reached. Try again in 15 minutes.', 'rate');
  if (!res.ok) throw new StravaError(`Strava returned an error (${res.status}).`, 'http');
  return res.json();
}

function fromSummary(a) {
  return {
    id: 's' + a.id,
    stravaId: a.id,
    source: 'strava',
    name: a.name,
    date: a.start_date_local.slice(0, 10),
    time: a.start_date_local.slice(11, 16),
    distance: a.distance,
    movingTime: a.moving_time,
    elapsedTime: a.elapsed_time,
    elev: a.total_elevation_gain || 0,
    avgHr: a.average_heartrate || null,
    maxHr: a.max_heartrate || null,
    polyline: (a.map && a.map.summary_polyline) || '',
    type: a.sport_type || a.type,
  };
}

export async function loadDetail(s, run) {
  const d = await api(s, `/activities/${run.stravaId}`);
  run.calories = d.calories || null;
  run.splits = (d.splits_metric || []).map((x) => ({ distance: x.distance, movingTime: x.moving_time, elev: x.elevation_difference, hr: x.average_heartrate || null }));
  if (d.map && d.map.polyline) run.polyline = d.map.polyline;
  run.device = d.device_name || null;
  run.detailed = true;
  return run;
}

// Pulls runs since the last sync. On the first sync it pulls your whole history.
export async function sync(state, onProgress = () => {}) {
  const s = state.strava;
  s.hidden = s.hidden || [];
  const after = s.lastSync ? s.lastSync - 3 * 86400 : 0; // small overlap catches edited runs
  const all = [];
  for (let page = 1; page <= 40; page++) {
    onProgress(`Fetching activities, page ${page}`);
    const list = await api(s, `/athlete/activities?per_page=100&page=${page}${after ? `&after=${after}` : ''}`);
    all.push(...list);
    if (list.length < 100) break;
  }
  const byId = new Map(state.runs.filter((r) => r.stravaId).map((r) => [r.stravaId, r]));
  let added = 0;
  for (const a of all) {
    if (!RUN_TYPES.has(a.sport_type || a.type) || s.hidden.includes(a.id)) continue;
    const r = fromSummary(a);
    const existing = byId.get(a.id);
    if (existing) {
      if (existing.detailed) delete r.polyline;
      Object.assign(existing, r);
    } else { state.runs.push(r); byId.set(a.id, r); added++; }
    s.lastSync = Math.max(s.lastSync || 0, Math.floor(Date.parse(a.start_date) / 1000));
  }
  // Calories and splits need one extra request per run: fetch them for recent runs now,
  // older ones load when you open them.
  const need = state.runs.filter((r) => r.stravaId && !r.detailed).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 15);
  let i = 0;
  for (const r of need) {
    onProgress(`Loading run details ${++i}/${need.length}`);
    try { await loadDetail(s, r); } catch (e) { if (e.code === 'rate') break; }
  }
  return { added };
}

// Google encoded polyline → [[lat, lng], ...]
export function decodePolyline(str) {
  const pts = [];
  let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const which of [0, 1]) {
      let shift = 0, result = 0, b;
      do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += d; else lng += d;
    }
    pts.push([lat / 1e5, lng / 1e5]);
  }
  return pts;
}
