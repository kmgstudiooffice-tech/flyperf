// SimBrief OFP import (public JSON API; requires the user's SimBrief
// username or numeric pilot ID in Settings).

import { LB } from './atmos.js';
import { aliasFor } from './aircraft.js';

export async function fetchOfp(user) {
  user = (user || '').trim();
  if (!user) throw new Error('SET YOUR SIMBRIEF USERNAME IN SETTINGS');
  const q = /^\d+$/.test(user) ? `userid=${encodeURIComponent(user)}` : `username=${encodeURIComponent(user)}`;
  const r = await fetch(`https://www.simbrief.com/api/xml.fetcher.php?${q}&json=1`, { cache: 'no-store' });
  const j = await r.json().catch(() => null);
  if (!j) throw new Error('SIMBRIEF: NO RESPONSE');
  if (j.fetch && j.fetch.status && j.fetch.status !== 'Success') throw new Error('SIMBRIEF: ' + j.fetch.status);
  return normalize(j);
}

const n = v => (v == null || v === '' ? null : Number(v));
const str = v => (Array.isArray(v) ? v.join(' ') : (typeof v === 'string' ? v : ''));

export function normalize(j) {
  const lbs = (j.params?.units || '').toLowerCase().startsWith('lb');
  const kg = v => (v == null ? null : Math.round(lbs ? v * LB : v));
  const w = j.weights || {};
  const f = j.fuel || {};
  return {
    flight: `${j.general?.icao_airline || ''}${j.general?.flight_number || ''}`,
    acType: j.aircraft?.icaocode || '',
    aircraft: aliasFor(j.aircraft?.icaocode),
    reg: j.aircraft?.reg || '',
    origin: j.origin?.icao_code || '',
    originRwy: j.origin?.plan_rwy || '',
    dest: j.destination?.icao_code || '',
    destRwy: j.destination?.plan_rwy || '',
    origMetar: str(j.weather?.orig_metar),
    destMetar: str(j.weather?.dest_metar),
    oew: kg(n(w.oew)),
    pax: n(w.pax_count_actual ?? w.pax_count),
    paxWt: kg(n(w.pax_weight)),
    bagWt: kg(n(w.bag_weight)),
    bagCount: n(w.bag_count_actual ?? w.bag_count),
    cargo: kg(n(w.cargo)),
    freight: kg(n(w.freight_added)),
    payload: kg(n(w.payload)),
    zfw: kg(n(w.est_zfw)),
    tow: kg(n(w.est_tow)),
    ldw: kg(n(w.est_ldw)),
    block: kg(n(f.plan_ramp)),
    taxi: kg(n(f.taxi)),
    trip: kg(n(f.enroute_burn)),
    date: j.api_params?.date || '',
    ofpId: String(j.params?.request_id || j.params?.time_generated || ''),
    crzFl: n(j.general?.initial_altitude),
    costIndex: n(j.general?.costindex),
    airDist: n(j.general?.air_distance),
    gcDist: n(j.general?.gc_distance),
    avgWind: n(j.general?.avg_wind_comp),
    isaDev: n(j.general?.avg_temp_dev),
    crew: j.crew ? `${(j.crew.pilots || []).length || 2}/${(j.crew.fa || []).length || ''}`.replace(/\/$/, '') : '',
  };
}
