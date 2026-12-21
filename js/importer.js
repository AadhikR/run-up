// Imports runs from files Strava gives you, no API needed:
//  - a single run's GPX (strava.com → run → ⋯ → Export GPX)
//  - your full archive zip (Settings → My Account → Request your archive), or its activities.csv
import { isoDate } from './calc.js';

export class ImportError extends Error {}

// ---------- small helpers ----------
const pad = (n) => String(n).padStart(2, '0');
const toNum = (v) => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(n) ? n : null; };
function localParts(ms) {
  const d = new Date(ms);
  return { date: isoDate(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}
function haversine(a, b) {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
function encodeValue(v) {
  v = v < 0 ? ~(v << 1) : v << 1;
  let s = '';
  while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; }
  return s + String.fromCharCode(v + 63);
}
function encodePolyline(pts) {
  let out = '', pa = 0, pb = 0;
  for (const p of pts) {
    const a = Math.round(p.lat * 1e5), b = Math.round(p.lon * 1e5);
    out += encodeValue(a - pa) + encodeValue(b - pb);
    pa = a; pb = b;
  }
  return out;
}
async function inflate(blob, format) {
  if (typeof DecompressionStream === 'undefined') throw new ImportError('This phone can’t open compressed files. Update iOS, or unzip the archive on a computer and import activities.csv.');
  return new Response(blob.stream().pipeThrough(new DecompressionStream(format))).arrayBuffer();
}
const textOf = (buf) => new TextDecoder().decode(buf).replace(/^\uFEFF/, '');

// ---------- GPX ----------
// scale: multiply GPS distances so the total matches Strava's (filtered) distance.
export function parseGpx(text, fallbackName = 'Run', scale = 1) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new ImportError('That GPX file couldn’t be read.');
  const tag = (el, name) => el.getElementsByTagName(name)[0];
  const pts = [...doc.getElementsByTagName('trkpt')].map((p) => ({
    lat: +p.getAttribute('lat'),
    lon: +p.getAttribute('lon'),
    t: Date.parse((tag(p, 'time') || {}).textContent || '') || null,
    ele: toNum((tag(p, 'ele') || {}).textContent),
    hr: toNum((p.getElementsByTagNameNS('*', 'hr')[0] || {}).textContent),
  })).filter((p) => isFinite(p.lat) && isFinite(p.lon));
  if (pts.length < 2) throw new ImportError('That GPX file has no GPS track in it.');
  if (!pts[0].t || !pts[pts.length - 1].t) throw new ImportError('That GPX file has no times, so pace can’t be worked out. Export it again from the run’s page on Strava.');
  const trk = tag(doc, 'trk');
  const name = (trk && tag(trk, 'name') && tag(trk, 'name').textContent.trim()) || fallbackName;
  const type = ((trk && tag(trk, 'type')) || {}).textContent || '';

  let dist = 0, moving = 0, gain = 0, eleRef = pts[0].ele, hrSum = 0, hrN = 0, maxHr = 0;
  const splits = [];
  let sDist = 0, sMove = 0, sEle = pts[0].ele, sHr = 0, sHrN = 0;
  const route = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const d = haversine(a, b) * scale, dt = (b.t - a.t) / 1000;
    dist += d; sDist += d;
    if (dt > 0 && d / dt >= 0.5) { moving += dt; sMove += dt; } // standing still doesn't count
    if (b.ele != null && eleRef != null) { // ignore GPS elevation noise under 2 m
      if (b.ele - eleRef >= 2) { gain += b.ele - eleRef; eleRef = b.ele; } else if (eleRef - b.ele >= 2) eleRef = b.ele;
    }
    if (b.hr) { hrSum += b.hr; hrN++; sHr += b.hr; sHrN++; if (b.hr > maxHr) maxHr = b.hr; }
    if (haversine(route[route.length - 1], b) >= 5) route.push(b);
    if (sDist >= 1000) {
      splits.push({ distance: sDist, movingTime: sMove, elev: b.ele != null && sEle != null ? b.ele - sEle : null, hr: sHrN ? sHr / sHrN : null });
      sDist = 0; sMove = 0; sEle = b.ele; sHr = 0; sHrN = 0;
    }
  }
  if (sDist > 100) splits.push({ distance: sDist, movingTime: sMove, elev: pts[pts.length - 1].ele != null && sEle != null ? pts[pts.length - 1].ele - sEle : null, hr: sHrN ? sHr / sHrN : null });
  const startMs = pts[0].t;
  return {
    name, type, startMs, ...localParts(startMs),
    distance: dist,
    movingTime: Math.round(moving),
    elapsedTime: Math.round((pts[pts.length - 1].t - startMs) / 1000),
    elev: Math.round(gain),
    avgHr: hrN ? hrSum / hrN : null,
    maxHr: maxHr || null,
    polyline: encodePolyline(route.length > 2500 ? route.filter((_, i) => i % Math.ceil(route.length / 2500) === 0) : route),
    splits,
  };
}
const isRunType = (type) => !type || /run/i.test(type) || type === '9';

// ---------- CSV (activities.csv from the archive) ----------
function parseCsv(text) {
  const rows = [];
  let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); rows.push(row); row = []; f = '';
    } else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter((r) => r.length > 1);
}
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
// Archive dates look like "Mar 9, 2026, 6:30:12 AM" and are in UTC.
function parseStravaDate(s) {
  const m = String(s).match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4}),?\s+(\d{1,2}):(\d{2}):(\d{2})\s*([AP]M)?/i);
  if (!m) { const t = Date.parse(s); return isNaN(t) ? null : t; }
  let h = +m[4];
  const ap = (m[7] || '').toUpperCase();
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  return Date.UTC(+m[3], MON[m[1].toLowerCase()], +m[2], h, +m[5], +m[6]);
}
function runsFromCsv(text) {
  const rows = parseCsv(text);
  if (!rows.length) throw new ImportError('activities.csv is empty.');
  const head = rows[0].map((h) => h.trim());
  const col = (name, nth = 0) => { let k = -1; for (let i = 0; i < head.length; i++) if (head[i] === name && ++k === nth) return i; return -1; };
  if (col('Activity ID') < 0 || col('Activity Type') < 0) throw new ImportError('That CSV isn’t Strava’s activities.csv.');
  const get = (r, name, nth) => { const i = col(name, nth); return i < 0 ? '' : r[i]; };
  const runs = [];
  for (const r of rows.slice(1)) {
    if (!isRunType(get(r, 'Activity Type'))) continue;
    const startMs = parseStravaDate(get(r, 'Activity Date'));
    if (!startMs) continue;
    // The archive has two Distance columns: the first in km (or miles), the second in metres.
    const distM = toNum(get(r, 'Distance', 1)) ?? (toNum(get(r, 'Distance')) || 0) * 1000;
    const elapsed = toNum(get(r, 'Elapsed Time')) || 0;
    const id = toNum(get(r, 'Activity ID'));
    if (!distM || !id) continue;
    runs.push({
      id: 's' + id, stravaId: id, source: 'strava', detailed: true,
      name: get(r, 'Activity Name') || 'Run', type: get(r, 'Activity Type'),
      startMs, ...localParts(startMs),
      distance: distM,
      movingTime: toNum(get(r, 'Moving Time')) || elapsed,
      elapsedTime: elapsed,
      elev: toNum(get(r, 'Elevation Gain')) || 0,
      avgHr: toNum(get(r, 'Average Heart Rate')),
      maxHr: toNum(get(r, 'Max Heart Rate')),
      calories: toNum(get(r, 'Calories')) || null,
      file: get(r, 'Filename'),
    });
  }
  return runs;
}

// ---------- ZIP (reads only the parts it needs, so big archives are fine) ----------
async function zipEntries(file) {
  const tailLen = Math.min(file.size, 65557);
  const tail = new DataView(await file.slice(file.size - tailLen).arrayBuffer());
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new ImportError('That zip file looks damaged. Download the archive again.');
  let count = tail.getUint16(eocd + 10, true), cdSize = tail.getUint32(eocd + 12, true), cdOff = tail.getUint32(eocd + 16, true);
  if (cdOff === 0xffffffff || count === 0xffff) { // zip64
    const loc = eocd - 20;
    if (loc < 0 || tail.getUint32(loc, true) !== 0x07064b50) throw new ImportError('That zip file format isn’t supported.');
    const z64 = Number(tail.getBigUint64(loc + 8, true));
    const z = new DataView(await file.slice(z64, z64 + 56).arrayBuffer());
    count = Number(z.getBigUint64(32, true)); cdSize = Number(z.getBigUint64(40, true)); cdOff = Number(z.getBigUint64(48, true));
  }
  const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  const out = [];
  let p = 0;
  for (let i = 0; i < count && p + 46 <= cd.byteLength; i++) {
    if (cd.getUint32(p, true) !== 0x02014b50) break;
    const method = cd.getUint16(p + 10, true);
    let comp = cd.getUint32(p + 20, true), size = cd.getUint32(p + 24, true), off = cd.getUint32(p + 42, true);
    const nl = cd.getUint16(p + 28, true), el = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl));
    if (comp === 0xffffffff || size === 0xffffffff || off === 0xffffffff) {
      let q = p + 46 + nl;
      const end = q + el;
      while (q + 4 <= end) {
        const id = cd.getUint16(q, true), len = cd.getUint16(q + 2, true);
        if (id === 1) {
          let r = q + 4;
          if (size === 0xffffffff) { size = Number(cd.getBigUint64(r, true)); r += 8; }
          if (comp === 0xffffffff) { comp = Number(cd.getBigUint64(r, true)); r += 8; }
          if (off === 0xffffffff) { off = Number(cd.getBigUint64(r, true)); }
        }
        q += 4 + len;
      }
    }
    out.push({ name, method, comp, off });
    p += 46 + nl + el + cl;
  }
  return out;
}
async function zipRead(file, e) {
  const h = new DataView(await file.slice(e.off, e.off + 30).arrayBuffer());
  const start = e.off + 30 + h.getUint16(26, true) + h.getUint16(28, true);
  const blob = file.slice(start, start + e.comp);
  if (e.method === 0) return blob.arrayBuffer();
  if (e.method === 8) return inflate(blob, 'deflate-raw');
  throw new ImportError('That zip uses a compression this app can’t read.');
}
async function maybeGunzip(name, buf) {
  return /\.gz$/i.test(name) ? inflate(new Blob([buf]), 'gzip') : buf;
}

// ---------- merging into the app ----------
const startOf = (r) => r.startMs || new Date(`${r.date}T${r.time || '12:00'}`).getTime();
function upsert(state, run, stats) {
  const hidden = state.strava.hidden || [];
  if (run.stravaId && hidden.includes(run.stravaId)) { stats.skipped++; return; }
  let ex = run.stravaId ? state.runs.find((r) => r.stravaId === run.stravaId) : null;
  // a GPX export has no Strava ID: match it to the same run by start time and distance
  if (!ex) ex = state.runs.find((r) => Math.abs(startOf(r) - run.startMs) < 3 * 60000 && Math.abs(r.distance - run.distance) < Math.max(200, r.distance * 0.05));
  if (ex) {
    for (const [k, v] of Object.entries(run)) {
      if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
      if (k === 'id' || k === 'source' || (k === 'name' && ex.name && ex.name !== 'Run')) continue;
      if (k === 'calories' && ex.calories) continue;
      ex[k] = v;
    }
    stats.updated++;
  } else { state.runs.push(run); stats.added++; }
  if (run.polyline) stats.routes++;
}
function fromGpx(text, fileName) {
  const g = parseGpx(text, fileName.replace(/\.gpx(\.gz)?$/i, ''));
  if (!isRunType(g.type)) return null;
  return { id: 'g' + g.startMs, source: 'strava', detailed: true, ...g };
}

// Main entry: any mix of .gpx, .gpx.gz, .zip (archive) and activities.csv files.
export async function importFiles(fileList, state, onProgress = () => {}) {
  const stats = { added: 0, updated: 0, existing: 0, routes: 0, skipped: 0, notRuns: 0, noRoute: 0, errors: [] };
  for (const file of fileList) {
    const name = file.name || 'file';
    try {
      if (/\.zip$/i.test(name)) await importZip(file, state, stats, onProgress);
      else if (/\.csv$/i.test(name)) runsFromCsv(textOf(await file.arrayBuffer())).forEach((r) => upsert(state, r, stats));
      else if (/\.gpx(\.gz)?$/i.test(name)) {
        const run = fromGpx(textOf(await maybeGunzip(name, await file.arrayBuffer())), name);
        if (run) upsert(state, run, stats); else stats.notRuns++;
      } else throw new ImportError(`${name} isn’t a GPX, zip or CSV file.`);
    } catch (e) {
      stats.errors.push(e instanceof ImportError ? e.message : `${name}: ${e.message}`);
    }
  }
  return stats;
}

async function importZip(file, state, stats, onProgress) {
  onProgress('Reading archive…');
  const entries = await zipEntries(file);
  const byName = new Map(entries.map((e) => [e.name, e]));
  const csvEntry = entries.find((e) => /(^|\/)activities\.csv$/i.test(e.name));
  if (csvEntry) {
    const runs = runsFromCsv(textOf(await zipRead(file, csvEntry)));
    const prefix = csvEntry.name.slice(0, csvEntry.name.length - 'activities.csv'.length);
    let i = 0;
    const have = new Map(state.runs.filter((r) => r.stravaId).map((r) => [r.stravaId, r]));
    for (const run of runs) {
      onProgress(`Importing runs ${++i}/${runs.length}`);
      // already in the app with its route: nothing to do, skip the GPS file entirely
      const ex = have.get(run.stravaId);
      if (ex && ex.polyline) { stats.existing++; continue; }
      const e = run.file && (byName.get(prefix + run.file) || byName.get(run.file));
      delete run.file;
      if (e && /\.gpx(\.gz)?$/i.test(e.name)) {
        try {
          const text = textOf(await maybeGunzip(e.name, await zipRead(file, e)));
          let g = parseGpx(text);
          // GPS jitter makes raw tracks read long; line the splits up with Strava's distance.
          const k = run.distance / g.distance;
          if (Math.abs(1 - k) > 0.01 && k > 0.5 && k < 1.5) g = parseGpx(text, undefined, k);
          Object.assign(run, { polyline: g.polyline, splits: g.splits, maxHr: run.maxHr || g.maxHr, avgHr: run.avgHr || g.avgHr, elev: run.elev || g.elev });
        } catch { stats.noRoute++; }
      } else stats.noRoute++;
      upsert(state, run, stats);
    }
    return;
  }
  const gpx = entries.filter((e) => /\.gpx(\.gz)?$/i.test(e.name));
  if (!gpx.length) throw new ImportError('No activities.csv or GPX files in that zip. Pick the archive Strava emailed you.');
  let i = 0;
  for (const e of gpx) {
    onProgress(`Importing runs ${++i}/${gpx.length}`);
    try {
      const run = fromGpx(textOf(await maybeGunzip(e.name, await zipRead(file, e))), e.name.split('/').pop());
      if (run) upsert(state, run, stats); else stats.notRuns++;
    } catch { stats.noRoute++; }
  }
}
