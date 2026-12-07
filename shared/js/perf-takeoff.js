// Takeoff performance engine (simplified physics model).
// Computes V-speeds, FLEX temperature, required distances and
// performance-limited takeoff weight. For flight simulation only.

import { G, RHO0, KT, FT, clamp, isaTemp, pressureAltitude, delta, sigma, windComponents, factoredWind } from './atmos.js';
import { brakingMu, contaminantDecel, maxCrosswind } from './rwycond.js';
import { thsFromCg } from './aircraft.js';

const DT = 0.1;
const MU_ROLL = 0.015;
const SCREEN_DRY = 35;
const SCREEN_WET = 15;

function bleedFactor(inp) {
  let f = 1;
  if (inp.packs) f -= 0.012;
  if (inp.antiIce === 'ENG') f -= 0.008;
  if (inp.antiIce === 'ENG+WING') f -= 0.022;
  return f;
}

// Static thrust (N, per engine) at pressure altitude / temperature.
function staticThrust(ac, paFt, temp) {
  const tFlat = isaTemp(paFt) + ac.flatIsa;
  let t = ac.thrust * 1000 * Math.pow(delta(paFt), 0.9);
  if (temp > tFlat) t *= 1 - 0.0065 * (temp - tFlat);
  return t;
}

function thrustAt(tStatic, vTasKt) {
  return tStatic * (1 - 0.0016 * vTasKt + 0.0000025 * vTasKt * vTasKt);
}

export function speedsFor(ac, W, conf, tStaticSl) {
  const clmax = ac.to[conf].cl;
  const vs = Math.sqrt(2 * W * G / (RHO0 * ac.S * clmax)) / KT;
  const thrRatio = Math.sqrt(Math.max(0.5, tStaticSl / (ac.thrust * 1000)));
  const vmcg = ac.vmcg * thrRatio;
  const vmca = ac.vmca * thrRatio;
  const v2 = Math.max(1.13 * vs, 1.10 * vmca);
  const vr = Math.max(v2 - ac.to[conf].vrd, 1.05 * vmca, 1.02 * vmcg);
  return { vs, vmcg, vmca, v2, vr };
}

// Build an environment object holding everything that depends on
// conditions but not on weight or V1.
function env(ac, inp, temp, conf) {
  const pa = pressureAltitude(inp.elevFt, inp.qnh);
  const sig = sigma(pa, temp);
  const rho = RHO0 * sig;
  const hwEff = factoredWind(inp.headwind);
  const tStatic = staticThrust(ac, pa, temp) * bleedFactor(inp) * (inp.thrustFactor || 1);
  return { ac, inp, pa, sig, rho, hwEff, tStatic, conf, temp, slope: (inp.slopePct || 0) / 100, cond: inp.cond };
}

// Accelerate on the ground from vg0 (ground speed m/s) until airspeed (TAS m/s) reaches vaTarget.
function accelerate(e, W, vg0, vaTarget, nEng) {
  const { ac, rho, conf } = e;
  const m = W;
  const hw = e.hwEff * KT;
  let vg = vg0, x = 0, t = 0;
  const clg = ac.to[conf].clg;
  // ground effect: reduced induced drag in ground roll
  const cd = 0.8 * ac.to[conf].cd0 + ac.cdGear + 0.5 * ac.k * clg * clg + (nEng < ac.nEng ? ac.cdOei : 0);
  let guard = 0;
  while (vg + hw < vaTarget && guard++ < 4000) {
    const va = Math.max(0, vg + hw);
    const q = 0.5 * rho * va * va;
    const L = q * ac.S * clg;
    const D = q * ac.S * cd;
    const T = nEng * thrustAt(e.tStatic, va / KT) + (ac.nEng - nEng) * 0;
    const cdisp = contaminantDecel(e.cond, Math.max(0, vg) / KT, ac.tirePsi);
    const a = (T - D - MU_ROLL * Math.max(0, W * G - L)) / m - cdisp - G * e.slope;
    if (a <= 0.02) return { x: Infinity, t: Infinity, vg };
    vg += a * DT; x += vg * DT; t += DT;
  }
  return { x, t, vg };
}

// Braking from ground speed vg0 to stop.
function decelerate(e, W, vg0, useRev) {
  const { ac, rho } = e;
  const hw = e.hwEff * KT;
  let vg = vg0, x = 0;
  const cd = ac.to[ac.toConfs[0]].cd0 + ac.cdGear + 0.07; // ground spoilers
  const idle = 0.05 * ac.thrust * 1000;
  let guard = 0;
  while (vg > 0.5 && guard++ < 6000) {
    const va = Math.max(0, vg + hw);
    const q = 0.5 * rho * va * va;
    const L = q * ac.S * 0.15;
    const D = q * ac.S * cd;
    const vkt = vg / KT;
    const mu = brakingMu(e.cond, vkt, ac.tirePsi);
    const rev = useRev && va / KT > 70 ? ac.revFrac * ac.thrust * 1000 * (ac.nEng - 1) : 0;
    const a = (mu * Math.max(0, W * G - L) + D + rev - idle) / W + contaminantDecel(e.cond, vkt, ac.tirePsi) + G * e.slope;
    vg -= Math.max(0.3, a) * DT; x += Math.max(0, vg) * DT;
  }
  return x;
}

function climbGradient(e, W, vEas, nEng, gearDown) {
  const { ac, conf } = e;
  const q = 0.5 * RHO0 * (vEas * KT) ** 2;
  const cl = W * G / (q * ac.S);
  const cd = ac.to[conf].cd0 + ac.k * cl * cl + (gearDown ? ac.cdGear : 0) + (nEng < ac.nEng ? ac.cdOei : 0);
  const vTas = vEas / Math.sqrt(e.sig);
  const T = nEng * thrustAt(e.tStatic, vTas);
  return (T - q * ac.S * cd) / (W * G);
}

function airTime(base, grad, ref) {
  return base * clamp(ref / Math.max(grad, 0.005), 0.8, 1.6);
}

// Full analysis at a given weight. Returns distances for the optimum V1.
export function analyze(ac, inp, W, conf, temp) {
  const e = env(ac, inp, temp, conf);
  const tSl = e.tStatic;
  const sp = speedsFor(ac, W, conf, tSl);
  const tas = v => v / Math.sqrt(e.sig) * KT; // CAS(≈EAS) kt -> TAS m/s
  const hw = e.hwEff * KT;
  const wet = e.cond.code < 6;
  const screen = wet ? SCREEN_WET : SCREEN_DRY;
  const n = ac.nEng;
  const vlofAeo = sp.vr + 6;
  const vlofOei = sp.vr + 0.6 * (sp.v2 - sp.vr);

  // All engines operating
  const aeoR = accelerate(e, W, 0, tas(sp.vr), n);
  const rotA = accelerate(e, W, aeoR.vg, tas(vlofAeo), n);
  const gradAeo = climbGradient(e, W, sp.v2 + 10, n, true);
  const airA = airTime(2.4, gradAeo, 0.12) * (rotA.vg + 2);
  const lofAeo = aeoR.x + rotA.x;
  const todAeo = 1.15 * (lofAeo + airA);
  const torAeo = 1.15 * (lofAeo + airA / 2);

  const grad2 = climbGradient(e, W, sp.v2, n - 1, false);
  const grad1 = climbGradient(e, W, sp.v2, n - 1, true);

  const vgLof = rotA.vg;
  const tireLimited = (vgLof / KT) > ac.tireSpeed;

  // V1 search
  const v1Min = Math.ceil(sp.vmcg + 1);
  const v1Max = Math.floor(sp.vr);
  const useRev = wet; // reverser credit only on wet/contaminated runways
  let best = null;
  const tora = inp.tora - (inp.lineupTod || 0);
  const toda = inp.toda - (inp.lineupTod || 0);
  const asda = inp.asda - (inp.lineupAsd || 0);
  for (let v1 = v1Min; v1 <= Math.max(v1Min, v1Max); v1++) {
    const vef = v1 - 4;
    const toEf = accelerate(e, W, 0, tas(vef), n);
    // continued takeoff
    const c1 = accelerate(e, W, toEf.vg, tas(sp.vr), n - 1);
    const c2 = accelerate(e, W, c1.vg, tas(vlofOei), n - 1);
    const airO = airTime(wet ? 2.6 : 4.2, grad1 + 0.01, 0.035) * (c2.vg + 1.5);
    const lofOei = toEf.x + c1.x + c2.x;
    const todOei = lofOei + airO;
    const torOei = wet ? todOei : lofOei + airO / 2;
    // rejected takeoff
    const toV1 = accelerate(e, W, toEf.vg, tas(v1), n - 1);
    const xV1 = toEf.x + toV1.x + 2 * toV1.vg;
    const asdOei = xV1 + decelerate(e, W, toV1.vg, useRev);
    const toV1A = accelerate(e, W, 0, tas(v1), n);
    const asdAeo = toV1A.x + 2 * toV1A.vg + decelerate(e, W, toV1A.vg, useRev);
    const asd = Math.max(asdOei, asdAeo);
    const tod = Math.max(todOei, todAeo);
    const tor = Math.max(torOei, torAeo);
    const margin = Math.min(toda - tod, asda - asd, tora - tor);
    if (!best || margin > best.margin) {
      best = { v1, tod, tor, asd, margin, todOei, asdOei, asdAeo, todAeo, torAeo, xV1, xV1Aeo: toV1A.x, lofOei, lofAeo, xStopV1: asd };
    }
  }
  if (!best) return { ok: false, reason: 'SPEEDS' };

  // Wet runway V1 should not exceed max V1 for stop; keep V1 <= VR
  const v1 = Math.min(best.v1, sp.vr);
  const limits = [];
  if (best.tod > toda) limits.push('TODA');
  if (best.tor > tora) limits.push('TORA');
  if (best.asd > asda) limits.push('ASDA');
  if (grad2 < 0.024) limits.push('2ND SEG');
  if (grad1 < 0) limits.push('1ST SEG');
  if (tireLimited) limits.push('TIRE SPEED');
  if (!isFinite(best.tod) || !isFinite(best.asd)) limits.push('ACCEL');
  const vs = { v1: Math.round(v1), vr: Math.round(sp.vr), v2: Math.round(sp.v2) };
  if (vs.v1 > vs.vr) vs.v1 = vs.vr;
  return {
    ok: limits.length === 0, limits, conf, temp, W,
    ...vs, vmcg: sp.vmcg, vmca: sp.vmca, vs1g: sp.vs,
    tod: best.tod, tor: best.tor, asd: best.asd, todAeo, lofAeo, lofOei: best.lofOei, xV1: best.xV1, xV1Aeo: best.xV1Aeo,
    toda, tora, asda,
    margin: best.margin, grad2, grad1, pa: e.pa, gsLof: vgLof / KT,
  };
}

function cleanInput(ac, raw) {
  const wc = windComponents(raw.windDir || 0, raw.windSpd || 0, raw.rwyHdg || 0);
  const der = ac.derates ? ac.derates.find(d => d.id === raw.derate) || ac.derates[0] : null;
  return {
    ...raw,
    derate: der ? der.id : null,
    thrustFactor: der ? der.f : 1,
    headwind: raw.headwind ?? wc.head,
    crosswind: raw.crosswind ?? wc.cross,
  };
}

// Maximum weight satisfying all limits at given conf/temp (binary search).
export function maxWeight(ac, inp, conf, temp) {
  let lo = ac.wt.dow, hi = ac.wt.mtow * 1.15;
  if (!analyze(ac, inp, lo, conf, temp).ok) return { w: 0, limit: 'N/A' };
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    if (analyze(ac, inp, mid, conf, temp).ok) lo = mid; else hi = mid;
  }
  const r = analyze(ac, inp, hi, conf, temp);
  const perfW = Math.floor(lo / 100) * 100;
  if (perfW >= ac.wt.mtow) return { w: ac.wt.mtow, limit: 'STRUCT', perfW };
  return { w: perfW, limit: (r.limits && r.limits[0]) || 'RWY', perfW };
}

export function computeTakeoff(ac, raw) {
  const inp = cleanInput(ac, raw);
  const W = inp.tow;
  const warnings = [];
  const pa = pressureAltitude(inp.elevFt, inp.qnh);
  const isa = isaTemp(pa);
  const tref = isa + ac.flatIsa;
  const tmaxFlex = isa + ac.tmaxFlexIsa;
  const cond = inp.cond;

  if (cond.code === 0) return { error: 'RWYCC 0 (NIL) — TAKEOFF NOT PERMITTED' };
  if (cond.depthMm && cond.maxTo && cond.depthMm > cond.maxTo) return { error: `CONTAMINANT DEPTH > ${cond.maxTo} mm — TAKEOFF NOT PERMITTED` };
  if (inp.headwind < -15) warnings.push('TAILWIND > 15 KT');
  else if (inp.headwind < -10) warnings.push('TAILWIND > 10 KT — CHECK AFM LIMIT');
  const xwMax = maxCrosswind(cond.code, ac.xwindTo);
  if (Math.abs(inp.crosswind) > xwMax) warnings.push(`CROSSWIND ${Math.abs(inp.crosswind).toFixed(0)} KT > MAX ${xwMax} KT`);
  if (W > ac.wt.mtow) warnings.push('TOW > STRUCTURAL MTOW');
  if (inp.oat > tmaxFlex) warnings.push('OAT ABOVE TMAX FLEX — OUT OF ENVELOPE');

  const flexAllowed = inp.thrust === 'FLEX' && !cond.contaminated;
  if (inp.thrust === 'FLEX' && cond.contaminated) warnings.push(ac.derates ? 'ASSUMED TEMP NOT ALLOWED ON CONTAMINATED RWY' : 'FLEX NOT ALLOWED ON CONTAMINATED RWY — TOGA');

  const confs = inp.conf === 'OPT' || !ac.to[inp.conf] ? ac.toConfs : [inp.conf];
  const results = [];
  for (const conf of confs) {
    const toga = analyze(ac, inp, W, conf, inp.oat);
    let flex = null;
    if (toga.ok && flexAllowed) {
      const tStaticOat = staticThrust(ac, pa, inp.oat);
      let lo = Math.max(inp.oat, tref), hi = tmaxFlex;
      // thrust reduction must stay within 25 % of TOGA
      while (hi > lo && staticThrust(ac, pa, hi) < 0.75 * tStaticOat) hi -= 1;
      if (analyze(ac, inp, W, conf, lo + 1).ok) {
        let a = lo + 1, b = Math.floor(hi);
        if (analyze(ac, inp, W, conf, b).ok) a = b;
        else {
          while (b - a > 1) {
            const m = Math.floor((a + b) / 2);
            if (analyze(ac, inp, W, conf, m).ok) a = m; else b = m;
          }
        }
        flex = { temp: a, r: analyze(ac, inp, W, conf, a) };
      }
    }
    results.push({ conf, toga, flex });
  }

  // choose best conf: highest flex, else largest TOGA margin
  let pick = null;
  for (const r of results) {
    if (!r.toga.ok) continue;
    const score = r.flex ? 1000 + r.flex.temp : r.toga.margin / 10000;
    if (!pick || score > pick.score + 0.0001) pick = { ...r, score };
  }

  const mtowPerConf = {};
  for (const conf of confs) mtowPerConf[conf] = maxWeight(ac, inp, conf, inp.oat);

  if (!pick) {
    const best = results.reduce((a, b) => (b.toga.margin > a.toga.margin ? b : a));
    return {
      error: `TOW EXCEEDS PERFORMANCE LIMIT (${best.toga.limits.join(', ')})`,
      warnings, mtowPerConf, pa, tref, tmaxFlex,
      detail: best.toga,
    };
  }

  const r = pick.flex ? pick.flex.r : pick.toga;
  const ths = inp.cg != null ? thsFromCg(ac, inp.cg) : null;
  if (r.v1 < r.vr - 15) warnings.push('LOW V1 — CHECK');

  return {
    ok: true,
    conf: pick.conf,
    thrust: pick.flex ? 'FLEX' : 'TOGA',
    derate: inp.derate,
    flex: pick.flex ? pick.flex.temp : null,
    v1: r.v1, vr: r.vr, v2: r.v2,
    vmcg: r.vmcg, vmca: r.vmca, vs1g: r.vs1g,
    tod: r.tod, tor: r.tor, asd: r.asd,
    toda: r.toda, tora: r.tora, asda: r.asda,
    lofAeo: r.lofAeo, lofOei: r.lofOei, xV1: r.xV1, xV1Aeo: r.xV1Aeo,
    grad2: r.grad2, gsLof: r.gsLof,
    toga: pick.toga,
    ths, pa, tref, tmaxFlex,
    headwind: inp.headwind, crosswind: inp.crosswind, xwMax,
    mtowPerConf, mtow: mtowPerConf[pick.conf],
    warnings,
    perConf: results.map(x => ({ conf: x.conf, ok: x.toga.ok, flex: x.flex ? x.flex.temp : null, v1: (x.flex ? x.flex.r : x.toga).v1, vr: (x.flex ? x.flex.r : x.toga).vr, v2: (x.flex ? x.flex.r : x.toga).v2, limits: x.toga.limits })),
  };
}

export { staticThrust, cleanInput };
export const _internals = { FT };
