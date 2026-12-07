// Weight & balance engine. Moment-arm model with %MAC output.
// For flight simulation only.

import { thsFromCg, formatThs } from './aircraft.js';

export function cgPct(ac, weight, moment) {
  const arm = moment / weight;
  return (arm - ac.wb.lemac) / ac.wb.mac * 100;
}

export function armFromPct(ac, pct) {
  return ac.wb.lemac + ac.wb.mac * pct / 100;
}

// Fuel loaded wings-first, centre tank after; burnt centre-first.
export function fuelMoment(ac, qty) {
  const wingArm = armFromPct(ac, 27);
  const ctrArm = armFromPct(ac, 15);
  const wing = Math.min(qty, ac.wt.wingFuel);
  const ctr = Math.max(0, qty - wing);
  return wing * wingArm + ctr * ctrArm;
}

export function pointInPoly(pt, poly) {
  const [x, y] = pt;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function computeWB(ac, inp) {
  const wb = ac.wb;
  const dow = inp.dow ?? ac.wt.dow;
  const dowCg = inp.dowCg ?? wb.dowCg;
  const paxWt = inp.paxWt ?? 84;
  const errors = [], warnings = [];

  let w = dow, m = dow * armFromPct(ac, dowCg);
  let paxTotal = 0;
  const zones = wb.zones.map(z => {
    const n = Math.max(0, Math.round(inp.pax?.[z.id] || 0));
    if (n > z.seats) errors.push(`ZONE ${z.id}: ${n} PAX > ${z.seats} SEATS`);
    paxTotal += n;
    const zw = n * paxWt;
    w += zw; m += zw * z.arm;
    return { ...z, pax: n, weight: zw };
  });
  let cargoTotal = 0;
  const holds = wb.holds.map(h => {
    const c = Math.max(0, inp.cargo?.[h.id] || 0);
    if (c > h.max) errors.push(`${h.id}: ${Math.round(c)} KG > MAX ${h.max} KG`);
    cargoTotal += c;
    w += c; m += c * h.arm;
    return { ...h, weight: c };
  });
  const zfw = w, zfwM = m;
  const block = Math.max(0, inp.blockFuel || 0);
  const taxi = Math.max(0, inp.taxiFuel || 0);
  const trip = Math.max(0, inp.tripFuel || 0);
  if (block > ac.wt.fuelCap) errors.push(`BLOCK FUEL > CAPACITY ${ac.wt.fuelCap} KG`);
  const tof = Math.max(0, block - taxi);
  const lf = Math.max(0, tof - trip);
  const ramp = zfw + block;
  const tow = zfw + tof;
  const lw = zfw + lf;
  const towM = zfwM + fuelMoment(ac, tof);
  const lwM = zfwM + fuelMoment(ac, lf);
  const rampM = zfwM + fuelMoment(ac, block);

  const res = {
    dow, dowCg, paxTotal, paxWt, cargoTotal, payload: paxTotal * paxWt + cargoTotal,
    zones, holds,
    zfw, tow, lw, ramp, tof, lf, block, taxi, trip,
    zfwCg: cgPct(ac, zfw, zfwM), towCg: cgPct(ac, tow, towM), lwCg: cgPct(ac, lw, lwM), rampCg: cgPct(ac, ramp, rampM),
    dowCgPct: dowCg,
  };
  res.ths = thsFromCg(ac, res.towCg);
  res.thsText = formatThs(ac, res.ths);

  const lim = [
    ['ZFW', zfw, ac.wt.mzfw], ['TOW', tow, ac.wt.mtow], ['LAW', lw, ac.wt.mlw], ['TAXI', ramp, ac.wt.mtw],
  ];
  for (const [n, v, max] of lim) if (v > max + 0.5) errors.push(`${n} ${Math.round(v)} > MAX ${max}`);
  const env = wb.envelopes;
  if (!pointInPoly([res.zfwCg, zfw], env.zfw)) errors.push(`ZFW CG ${res.zfwCg.toFixed(1)}% OUTSIDE ENVELOPE`);
  if (!pointInPoly([res.towCg, tow], env.takeoff)) errors.push(`TOW CG ${res.towCg.toFixed(1)}% OUTSIDE ENVELOPE`);
  if (!pointInPoly([res.lwCg, lw], env.landing)) errors.push(`LAW CG ${res.lwCg.toFixed(1)}% OUTSIDE ENVELOPE`);
  if (trip > tof) errors.push('TRIP FUEL > TAKEOFF FUEL');

  // Allowed traffic load / underload
  const allowedTow = Math.min(ac.wt.mtow, ac.wt.mzfw + tof, ac.wt.mlw + trip, inp.rtow || Infinity);
  res.allowedTow = allowedTow;
  res.underload = allowedTow - tow;
  res.limitBy = allowedTow === ac.wt.mtow ? 'MTOW' : allowedTow === ac.wt.mzfw + tof ? 'MZFW' : allowedTow === ac.wt.mlw + trip ? 'MLW' : 'RTOW';
  if (res.underload < 0) warnings.push(`OVERLOAD ${Math.round(-res.underload)} KG (${res.limitBy})`);
  res.errors = errors; res.warnings = warnings; res.ok = errors.length === 0 && res.underload >= 0;
  return res;
}

// Distribute a cargo/baggage load across holds proportional to capacity.
export function distributeCargo(ac, total, bias = 0) {
  const holds = ac.wb.holds;
  const cap = holds.reduce((s, h) => s + h.max, 0);
  const out = {};
  let left = Math.min(total, cap);
  // bias: -1 forward heavy … +1 aft heavy
  const mid = holds.reduce((s, h) => s + h.arm * h.max, 0) / cap;
  const weights = holds.map(h => h.max * Math.max(0.05, 1 + bias * (h.arm - mid) / 10));
  const wsum = weights.reduce((a, b) => a + b, 0);
  holds.forEach((h, i) => { out[h.id] = Math.min(h.max, Math.round(total * weights[i] / wsum)); });
  // fix rounding / overflow
  let assigned = Object.values(out).reduce((a, b) => a + b, 0);
  for (const h of holds) {
    if (assigned >= left) break;
    const add = Math.min(h.max - out[h.id], left - assigned);
    out[h.id] += add; assigned += add;
  }
  return out;
}

// Distribute passengers across zones proportional to seat count.
export function distributePax(ac, total) {
  const zones = ac.wb.zones;
  const seats = zones.reduce((s, z) => s + z.seats, 0);
  const n = Math.min(total, seats);
  const out = {};
  let given = 0;
  zones.forEach(z => { out[z.id] = Math.floor(n * z.seats / seats); given += out[z.id]; });
  for (const z of zones) { if (given >= n) break; if (out[z.id] < z.seats) { out[z.id]++; given++; } }
  return out;
}

export function loadsheetText(ac, r, meta = {}) {
  const pad = (s, n) => String(s).padEnd(n);
  const num = v => String(Math.round(v)).padStart(7);
  const L = [];
  L.push('LOADSHEET           FINAL');
  L.push(`${pad(meta.flight || '----', 10)}${pad(meta.from || '----', 5)}${pad(meta.to || '----', 5)}${pad(ac.id, 6)}${meta.date || ''}`);
  L.push('                    WEIGHT    DIST');
  L.push(`LOAD IN COMPARTMENTS ${num(r.cargoTotal)}  ${r.holds.map(h => `${h.id.replace('CPT', '')}/${Math.round(h.weight)}`).join(' ')}`);
  L.push(`PASSENGER/CABIN BAG  ${num(r.paxTotal * r.paxWt)}  ${r.zones.map(z => `${z.id}/${z.pax}`).join(' ')}`);
  L.push(`TOTAL TRAFFIC LOAD   ${num(r.payload)}`);
  L.push(`DRY OPERATING WEIGHT ${num(r.dow)}`);
  L.push(`ZERO FUEL WEIGHT ACT ${num(r.zfw)}  MAX ${ac.wt.mzfw}`);
  L.push(`TAKE OFF FUEL        ${num(r.tof)}`);
  L.push(`TAKE OFF WEIGHT ACT  ${num(r.tow)}  MAX ${ac.wt.mtow}`);
  L.push(`TRIP FUEL            ${num(r.trip)}`);
  L.push(`LANDING WEIGHT ACT   ${num(r.lw)}  MAX ${ac.wt.mlw}`);
  L.push(`UNDERLOAD BEFORE LMC ${num(r.underload)}  LIMIT ${r.limitBy}`);
  L.push('');
  L.push(`DOI CG ${r.dowCgPct.toFixed(1)}   MACZFW ${r.zfwCg.toFixed(1)}   MACTOW ${r.towCg.toFixed(1)}   MACLAW ${r.lwCg.toFixed(1)}`);
  L.push(`${ac.wb.ths.type === 'units' ? 'STAB TRIM TO' : 'THS TO'} ${r.thsText}`);
  L.push(`PAX ${r.paxTotal}  TTL ${r.paxTotal}`);
  L.push('');
  L.push(r.ok ? 'LOADSHEET WITHIN LIMITS' : 'CHECK LIMITS: ' + [...r.errors, ...r.warnings].join(' / '));
  L.push('*** FOR FLIGHT SIMULATION USE ONLY ***');
  return L.join('\n');
}
