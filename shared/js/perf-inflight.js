// In-flight performance engine (simplified clean-configuration model):
// cruise (optimum / maximum altitude, LRC / MRC speeds, fuel flow),
// holding, and engine-out drift-down / ceiling.
// Approximate model for flight simulation only — NOT certified data.

import { G, KT, FT, clamp } from './atmos.js';

const R = 287.053, GAMMA = 1.4, P0 = 101325, A0 = 340.294;
const NM = 1852;

// ---------------------------------------------------------------- atmosphere / speeds
export function atm(ft, isaDev = 0) {
  const h = ft * FT;
  let tIsa, p;
  if (h <= 11000) { tIsa = 288.15 - 0.0065 * h; p = P0 * Math.pow(tIsa / 288.15, 5.25588); }
  else { tIsa = 216.65; p = 22632.06 * Math.exp(-(h - 11000) / 6341.62); }
  const T = tIsa + isaDev;
  return { p, T, tIsa, rho: p / (R * T), a: Math.sqrt(GAMMA * R * T), delta: p / P0, theta: T / 288.15 };
}

export function machToCas(M, p) {
  const qc = p * (Math.pow(1 + 0.2 * M * M, 3.5) - 1);
  return A0 * Math.sqrt(5 * (Math.pow(qc / P0 + 1, 2 / 7) - 1)) / KT;
}

export function casToMach(casKt, p) {
  const v = casKt * KT / A0;
  const qc = P0 * (Math.pow(1 + 0.2 * v * v, 3.5) - 1);
  return Math.sqrt(5 * (Math.pow(qc / p + 1, 2 / 7) - 1));
}

// Crossover altitude (ft) of a CAS/Mach pair.
export function crossover(casKt, M) {
  let lo = 0, hi = 45000;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (casToMach(casKt, atm(mid).p) < M) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// ---------------------------------------------------------------- aero / engine model
function cl(ac, W, M, a) { return W * G / (0.7 * a.p * M * M * ac.S); }

function cdOf(ac, CL, M, extraCd0 = 0) {
  const c = ac.crz;
  const mdd = c.mdd - 0.28 * (CL - 0.45);
  const mcr = mdd - 0.108;
  const wave = M > mcr ? 20 * Math.pow(M - mcr, 4) : 0;
  return c.cd0 + extraCd0 + c.k * CL * CL + wave;
}

// Total drag (N)
function drag(ac, W, M, a, extraCd0 = 0) {
  const CL = cl(ac, W, M, a);
  return { D: 0.7 * a.p * M * M * ac.S * cdOf(ac, CL, M, extraCd0), CL };
}

function antiIceThrust(ai) { return ai === 'ENG+WING' ? 0.95 : ai === 'ENG' ? 0.98 : 1; }
function antiIceFuel(ai) { return ai === 'ENG+WING' ? 1.035 : ai === 'ENG' ? 1.015 : 1; }

// Max climb thrust per engine (N). mct: max continuous (engine-out).
function thrustMax(ac, a, M, isaDev, { mct = false, ai = 'OFF' } = {}) {
  let t = ac.thrust * 1000 * Math.pow(a.delta, 0.85) * (1 - 0.22 * M);
  t *= 1 - 0.008 * Math.max(0, isaDev);
  if (mct) t *= 1.0;
  return t * antiIceThrust(ai);
}

function tsfc(ac, a, M) {
  return ac.crz.tsfc * Math.sqrt(a.theta) * (1 + 0.15 * (M - 0.8)); // kg / N / h
}

// 1 g buffet-onset CL at Mach M
function clBuffet(ac, M) {
  return ac.crz.clb - ac.crz.clbM * Math.max(0, M - 0.70);
}

// Point performance at altitude / Mach.
export function point(ac, { W, ft, M, isaDev = 0, ai = 'OFF' }) {
  const a = atm(ft, isaDev);
  const { D, CL } = drag(ac, W, M, a);
  const tas = M * a.a / KT;
  const ff = tsfc(ac, a, M) * D * antiIceFuel(ai); // kg/h total
  const tMax = thrustMax(ac, a, M, isaDev, { ai }) * ac.nEng;
  const roc = (tMax - D) * (M * a.a) / (W * G) / FT * 60; // ft/min residual at max climb
  return {
    ft, M, tas, cas: machToCas(M, a.p), ff, ffEng: ff / ac.nEng, sr: tas / ff * 1000, // NM per 1000 kg
    CL, buffetG: clBuffet(ac, M) / CL, roc, drag: D, a,
  };
}

// Mach limit from MMO / VMO at an altitude (with small margins)
function machLimit(ac, a) {
  return Math.min(ac.crz.mmo - 0.01, casToMach(ac.crz.vmo - 10, a.p));
}

// Maximum specific range Mach and long range cruise (99 % MRC) Mach.
export function cruiseMachs(ac, { W, ft, isaDev = 0, ai = 'OFF' }) {
  const a = atm(ft, isaDev);
  const mMax = machLimit(ac, a);
  const mMin = Math.max(0.50, casToMach(minCleanCas(ac, W), a.p));
  let best = null;
  const pts = [];
  for (let M = mMin; M <= mMax + 1e-9; M += 0.002) {
    const p = point(ac, { W, ft, M, isaDev, ai });
    pts.push(p);
    if (!best || p.sr > best.sr) best = p;
  }
  if (!best) { const p = point(ac, { W, ft, M: mMax, isaDev, ai }); return { mrc: p.M, lrc: p.M, mMax }; }
  let lrc = best;
  for (const p of pts) if (p.M > lrc.M && p.sr >= best.sr * 0.99) lrc = p;
  return { mrc: best.M, lrc: lrc.M, mMax };
}

export function machFor(ac, mode, { W, ft, isaDev, ai, mach }) {
  const a = atm(ft, isaDev);
  if (mode === 'MACH') return Math.min(mach || ac.crz.mcrz, machLimit(ac, a));
  const m = cruiseMachs(ac, { W, ft, isaDev, ai });
  return mode === 'MRC' ? m.mrc : m.lrc;
}

// Minimum-drag ("green dot") speed, KCAS (≈ EAS at low altitude).
export function minDragCas(ac, W, extraCd0 = 0) {
  const clMd = Math.sqrt((ac.crz.cd0 + extraCd0) / ac.crz.k);
  return Math.sqrt(2 * W * G / (1.225 * ac.S * clMd)) / KT * 1.04;
}
function minCleanCas(ac, W) { return minDragCas(ac, W) * 0.95; }

// Altitude limits at weight: buffet (1.3 g), thrust (300 fpm at MCL), certified.
export function maxAltitude(ac, { W, isaDev = 0, ai = 'OFF', mode = 'LRC', mach }) {
  let buf = 0, thr = 0;
  for (let ft = 20000; ft <= ac.crz.ceil + 1; ft += 100) {
    const M = mode === 'MACH' ? Math.min(mach || ac.crz.mcrz, machLimit(ac, atm(ft, isaDev))) : Math.max(ac.crz.mcrz - 0.02, Math.min(ac.crz.mcrz, machLimit(ac, atm(ft, isaDev))));
    const p = point(ac, { W, ft, M, isaDev, ai });
    if (p.buffetG >= 1.3) buf = ft;
    if (p.roc >= 300) thr = ft;
  }
  const max = Math.min(buf, thr, ac.crz.ceil);
  const limit = max === ac.crz.ceil ? 'CERT' : max === buf ? 'BUFFET 1.3G' : 'THRUST';
  return { max, buffet: buf, thrust: thr, ceiling: ac.crz.ceil, limit };
}

// Optimum altitude (max specific range) at weight, at or below the max altitude.
export function optimumAltitude(ac, { W, isaDev = 0, ai = 'OFF', mode = 'LRC', mach }, maxFt) {
  let best = null;
  for (let ft = 20000; ft <= maxFt; ft += 500) {
    const M = machFor(ac, mode, { W, ft, isaDev, ai, mach });
    const p = point(ac, { W, ft, M, isaDev, ai });
    if (!best || p.sr > best.sr) best = p;
  }
  // refine ±500 ft
  if (best) {
    const c = best.ft;
    for (let ft = Math.max(20000, c - 500); ft <= Math.min(maxFt, c + 500); ft += 100) {
      const M = machFor(ac, mode, { W, ft, isaDev, ai, mach });
      const p = point(ac, { W, ft, M, isaDev, ai });
      if (p.sr > best.sr) best = p;
    }
  }
  return best;
}

// ---------------------------------------------------------------- cruise
export function computeCruise(ac, inp) {
  const { W, ft, isaDev = 0, ai = 'OFF', mode = 'LRC', mach, wind = 0, dist } = inp;
  const errors = [], warnings = [];
  const lim = maxAltitude(ac, { W, isaDev, ai, mode, mach });
  const opt = optimumAltitude(ac, { W, isaDev, ai, mode, mach }, lim.max);
  const M = machFor(ac, mode, { W, ft, isaDev, ai, mach });
  const sel = point(ac, { W, ft, M, isaDev, ai });
  sel.gs = sel.tas + wind;
  sel.gsr = sel.gs / sel.ff * 1000;

  if (ft > lim.max + 50) errors.push(`FL${Math.round(ft / 100)} ABOVE MAX ALTITUDE FL${Math.floor(lim.max / 100)} (${lim.limit})`);
  else if (sel.buffetG < 1.4) warnings.push(`BUFFET MARGIN ${sel.buffetG.toFixed(2)} G`);
  if (opt && ft < opt.ft - 4000) warnings.push(`${Math.round((opt.ft - ft) / 100) * 100} FT BELOW OPTIMUM — FUEL PENALTY ${Math.round((1 - sel.sr / opt.sr) * 100)} %`);
  if (mode === 'MACH' && mach && M < mach - 0.001) warnings.push(`MACH LIMITED TO ${M.toFixed(3)} (MMO/VMO)`);
  if (sel.gs <= 50) errors.push('GROUND SPEED TOO LOW — CHECK WIND');

  // table of flight levels
  const top = Math.floor(Math.min(lim.ceiling, lim.max + 2000) / 1000) * 1000;
  const rows = [];
  for (let f = top; f >= Math.max(20000, top - 20000); f -= 2000) {
    const m = machFor(ac, mode, { W, ft: f, isaDev, ai, mach });
    const p = point(ac, { W, ft: f, M: m, isaDev, ai });
    p.gsr = (p.tas + wind) / p.ff * 1000;
    p.above = f > lim.max + 50;
    rows.push(p);
  }

  // fuel / time for a distance at this level
  let trip = null;
  if (dist > 0 && sel.gs > 50) {
    let w = W, d = 0, t = 0, fuel = 0;
    const dtH = 1 / 60;
    let guard = 0;
    while (d < dist && guard++ < 6000) {
      const p = point(ac, { W: w, ft, M: machFor(ac, mode, { W: w, ft, isaDev, ai, mach }), isaDev, ai });
      const gs = p.tas + wind;
      const step = Math.min(dtH, (dist - d) / gs);
      d += gs * step; t += step; fuel += p.ff * step; w -= p.ff * step;
    }
    trip = { dist, fuel, time: t, endW: w };
    if (w < ac.wt.dow) errors.push('END WEIGHT BELOW DOW — CHECK INPUT');
  }

  return { W, ft, mode, isaDev, ai, wind, sel, lim, opt, rows, trip, errors, warnings, ok: errors.length === 0 };
}

// ---------------------------------------------------------------- holding
export const ICAO_HOLD_LIMIT = ft => (ft <= 14000 ? 230 : ft <= 20000 ? 240 : ft <= 34000 ? 265 : null);

export function holdPoint(ac, { W, ft, isaDev = 0, ai = 'OFF' }) {
  const a = atm(ft, isaDev);
  let cas = minDragCas(ac, W);
  const lim = ICAO_HOLD_LIMIT(ft);
  let M = casToMach(cas, a.p);
  if (!lim && M > 0.83) M = 0.83;
  cas = machToCas(M, a.p);
  const { D, CL } = drag(ac, W, M, a);
  const ff = tsfc(ac, a, M) * D * 1.05 * 1.08 * antiIceFuel(ai); // turns + part-power penalty
  return { ft, cas, M, tas: M * a.a / KT, ff, ffEng: ff / ac.nEng, CL, buffetG: clBuffet(ac, M) / CL, icaoLimit: lim, overLimit: lim != null && cas > lim + 0.5 };
}

export function computeHolding(ac, inp) {
  const { W, ft, isaDev = 0, ai = 'OFF', time = 30 } = inp;
  const errors = [], warnings = [];
  const p = holdPoint(ac, { W, ft, isaDev, ai });
  // fuel for the holding time, weight decreasing
  let w = W, fuel = 0;
  for (let t = 0; t < time; t += 1) { const q = holdPoint(ac, { W: w, ft, isaDev, ai }); fuel += q.ff / 60 * Math.min(1, time - t); w -= q.ff / 60; }
  if (p.overLimit) warnings.push(`MIN DRAG SPEED ${Math.round(p.cas)} KT ABOVE ICAO HOLDING LIMIT ${p.icaoLimit} KT — REQUEST HIGHER SPEED OR LOWER WEIGHT`);
  if (p.buffetG < 1.3) errors.push(`BUFFET MARGIN ${p.buffetG.toFixed(2)} G — DESCEND`);
  const lim = maxAltitude(ac, { W, isaDev, ai });
  if (ft > lim.max + 50) errors.push(`FL${Math.round(ft / 100)} ABOVE MAX ALTITUDE FL${Math.floor(lim.max / 100)}`);
  const rows = [];
  for (const f of [1500, 5000, 10000, 14000, 20000, 25000, 30000, 35000]) {
    if (f > lim.max) break;
    rows.push(holdPoint(ac, { W, ft: f, isaDev, ai }));
  }
  // racetrack: 1 min legs below FL140, 1.5 min above
  const legMin = ft <= 14000 ? 1 : 1.5;
  const lapMin = legMin * 2 + 2;
  return { W, ft, time, p, fuel, endW: w, legMin, lapMin, rows, errors, warnings, ok: errors.length === 0 };
}

// ---------------------------------------------------------------- engine out
function eoGradient(ac, W, ft, isaDev, ai) {
  const a = atm(ft, isaDev);
  const cas = minDragCas(ac, W, ac.cdOei);
  const M = Math.min(casToMach(cas, a.p), ac.crz.mmo - 0.02);
  const { D } = drag(ac, W, M, a, ac.cdOei);
  const T = thrustMax(ac, a, M, isaDev, { mct: true, ai }) * (ac.nEng - 1);
  return { grad: (T - D) / (W * G), M, cas: machToCas(M, a.p), tas: M * a.a / KT };
}

const NET_MARGIN = { 2: 0.011, 3: 0.014, 4: 0.016 };

export function eoCeiling(ac, { W, isaDev = 0, ai = 'OFF' }) {
  const netM = NET_MARGIN[ac.nEng] || 0.011;
  let gross = 0, net = 0;
  for (let ft = 0; ft <= ac.crz.ceil; ft += 100) {
    const g = eoGradient(ac, W, ft, isaDev, ai).grad;
    if (g >= 0) gross = ft;
    if (g >= netM) net = ft;
  }
  return { gross, net, netMargin: netM };
}

export function computeEngineOut(ac, inp) {
  const { W, ft, isaDev = 0, ai = 'OFF' } = inp;
  const errors = [], warnings = [];
  const ceil = eoCeiling(ac, { W, isaDev, ai });
  const gd = minDragCas(ac, W, ac.cdOei);
  const start = eoGradient(ac, W, ft, isaDev, ai);

  // drift-down profiles (gross and net) from the cruise level, at min-drag speed
  const profile = (margin, target) => {
    const pts = [{ x: 0, ft, t: 0 }];
    let h = ft, x = 0, t = 0, guard = 0;
    while (h > target + 150 && guard++ < 2000) {
      const g = eoGradient(ac, W, h, isaDev, ai);
      const grad = g.grad - margin; // negative = descending
      if (grad >= -0.0004) break;
      const dh = Math.min(200, h - target);
      const dx = dh * FT / -grad; // m
      x += dx / NM; t += dx / (g.tas * KT) / 60; h -= dh;
      pts.push({ x, ft: h, t });
    }
    return { pts, dist: x, time: t, level: Math.max(target, h) };
  };
  const grossProf = ft > ceil.gross ? profile(0, ceil.gross) : { pts: [{ x: 0, ft, t: 0 }], dist: 0, time: 0, level: ft };
  const netProf = ft > ceil.net ? profile(ceil.netMargin, ceil.net) : { pts: [{ x: 0, ft, t: 0 }], dist: 0, time: 0, level: ft };

  if (ft <= ceil.gross) warnings.push(`FL${Math.round(ft / 100)} AT OR BELOW GROSS EO CEILING — LEVEL FLIGHT POSSIBLE`);
  if (ceil.net < 10000) warnings.push('NET CEILING BELOW 10 000 FT — CHECK TERRAIN / OXYGEN');

  // EO LRC-like cruise at the net level-off altitude (min-drag ×1.1 speed)
  const lvl = ceil.gross;
  const a = atm(lvl, isaDev);
  const eoM = Math.min(casToMach(gd * 1.1, a.p), ac.crz.mmo - 0.02);
  const { D } = drag(ac, W, eoM, a, ac.cdOei);
  const eoFf = tsfc(ac, a, eoM) * D * 1.04 * antiIceFuel(ai);

  // table: ceilings vs weight
  const rows = [];
  const w0 = Math.max(ac.wt.dow * 1.1, W - 0.3 * W);
  const step = Math.round((ac.wt.mtow - w0) / 6 / 1000) * 1000 || 1000;
  for (let w = Math.ceil(w0 / 1000) * 1000; w <= ac.wt.mtow + 1; w += step) {
    const c = eoCeiling(ac, { W: w, isaDev, ai });
    rows.push({ W: w, gross: c.gross, net: c.net, gd: minDragCas(ac, w, ac.cdOei) });
  }

  return {
    W, ft, isaDev, ai, ceil, gd, start, grossProf, netProf, rows,
    eoCruise: { ft: lvl, M: eoM, cas: machToCas(eoM, a.p), tas: eoM * a.a / KT, ff: eoFf },
    errors, warnings, ok: errors.length === 0,
  };
}

export const fmtFl = ft => 'FL' + String(Math.round(ft / 100)).padStart(3, '0');
export const fmtTime = h => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
export { clamp };
