// Offline airport/runway database (OurAirports, public domain) + user runways.

let db = null;
let loading = null;
const USER_KEY = 'flyperf.userRunways';

export function loadAirports(base = '../shared/data/airports.json') {
  if (db) return Promise.resolve(db);
  if (!loading) {
    loading = fetch(base).then(r => r.json()).then(j => { db = j.db; return db; }).catch(() => { db = {}; return db; });
  }
  return loading;
}

function userRunways() {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || '{}'); } catch { return {}; }
}

export function saveUserRunway(icao, rwy) {
  const u = userRunways();
  u[icao] = (u[icao] || []).filter(r => r.ident !== rwy.ident);
  u[icao].push(rwy);
  localStorage.setItem(USER_KEY, JSON.stringify(u));
}

export function deleteUserRunway(icao, ident) {
  const u = userRunways();
  if (!u[icao]) return;
  u[icao] = u[icao].filter(r => r.ident !== ident);
  if (!u[icao].length) delete u[icao];
  localStorage.setItem(USER_KEY, JSON.stringify(u));
}

export function findAirport(icao) {
  icao = (icao || '').toUpperCase().trim();
  if (!icao) return null;
  let a = db && db[icao];
  if (!a && db && icao.length === 3) {
    const k = Object.keys(db).find(k => db[k][2] === icao);
    if (k) { a = db[k]; icao = k; }
  }
  const user = userRunways()[icao] || [];
  if (!a && !user.length) return null;
  const rwys = a ? a[4].map(([ident, hdg, tora, lda, elev, slope, width]) => ({ ident, hdg, tora, toda: tora, asda: tora, lda, elev, slope, width, src: 'db' })) : [];
  for (const u of user) {
    const i = rwys.findIndex(r => r.ident === u.ident);
    const rec = { ...u, src: 'user' };
    if (i >= 0) rwys[i] = rec; else rwys.push(rec);
  }
  return { icao, name: a ? a[0] : 'USER AIRPORT', city: a ? a[1] : '', iata: a ? a[2] : '', elev: a ? a[3] : (user[0]?.elev ?? 0), rwys };
}

export function searchAirports(q, limit = 12) {
  if (!db) return [];
  q = q.toUpperCase().trim();
  if (q.length < 2) return [];
  const out = [];
  for (const [k, a] of Object.entries(db)) {
    if (k.startsWith(q) || a[2] === q || a[0].toUpperCase().includes(q) || a[1].toUpperCase().includes(q)) {
      out.push({ icao: k, name: a[0], city: a[1], iata: a[2] });
      if (out.length >= limit) break;
    }
  }
  return out;
}

// Choose the runway best aligned with the wind (max headwind) — used when
// the user hasn't picked one.
export function bestRunway(ap, windDir, windSpd) {
  if (!ap || !ap.rwys.length) return null;
  let best = ap.rwys[0], bestHw = -1e9;
  for (const r of ap.rwys) {
    const hw = windSpd * Math.cos((windDir - r.hdg) * Math.PI / 180);
    const score = hw + r.tora / 1000; // prefer longer on ties
    if (score > bestHw) { bestHw = score; best = r; }
  }
  return best;
}
