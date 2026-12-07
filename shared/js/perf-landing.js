// Landing performance engine (simplified physics model).
// Dispatch (required landing distance) and in-flight (operational landing
// distance per braking mode, with failures). For flight simulation only.

import { G, RHO0, KT, clamp, isaTemp, pressureAltitude, sigma, delta, windComponents, factoredWind } from './atmos.js';
import { brakingMu, contaminantDecel, maxCrosswind, makeCond } from './rwycond.js';

const DT = 0.05;

export const FAILURES = [
  { id: 'NONE', label: 'NO FAILURE' },
  { id: 'ENG_OUT', label: 'ONE ENGINE INOPERATIVE', conf: '3', revFrac: 0.5 },
  { id: 'HYD_G', label: 'HYD G SYS LO', conf: '3', revFrac: 0.5, ab: false, mu: 0.9, factor: 1.05 },
  { id: 'HYD_Y', label: 'HYD Y SYS LO', revFrac: 0.5, factor: 1.08 },
  { id: 'HYD_B', label: 'HYD B SYS LO', conf: '3', factor: 1.0 },
  { id: 'HYD_GY', label: 'HYD G + Y SYS LO', conf: '3', dvref: 25, revFrac: 0, ab: false, mu: 0.55, factor: 1.1 },
  { id: 'HYD_GB', label: 'HYD G + B SYS LO', conf: '3', dvref: 10, revFrac: 0.5, ab: false, mu: 0.85, factor: 1.1 },
  { id: 'HYD_BY', label: 'HYD B + Y SYS LO', conf: '3', dvref: 0, revFrac: 0.5, factor: 1.15 },
  { id: 'FLAPS_LOCKED', label: 'FLAPS LOCKED (SLATS OK)', conf: '3', dvref: 25 },
  { id: 'SLATS_LOCKED', label: 'SLATS LOCKED (FLAPS OK)', conf: '3', dvref: 10 },
  { id: 'CLEAN', label: 'SLATS + FLAPS LOCKED AT 0', conf: '3', dvref: 55, factor: 1.05 },
  { id: 'ANTISKID', label: 'ANTI-SKID INOP / BRAKES ALTN W/O A-SKID', ab: false, mu: 0.55 },
  { id: 'REV_INOP', label: 'BOTH REVERSERS INOP', revFrac: 0 },
  { id: 'SPLR', label: 'GROUND SPOILERS FAULT', factor: 1.15, spoilers: false },
  { id: 'DIRECT', label: 'F/CTL DIRECT LAW', conf: '3', factor: 1.03 },
  { id: 'ELEC_EMER', label: 'ELEC EMER CONFIG', conf: '3', revFrac: 0, ab: false, mu: 0.6, factor: 1.05 },
];

export function failure(id) { return FAILURES.find(f => f.id === id) || FAILURES[0]; }

function clKey(conf) { return conf === 'FULL' ? 'FULL' : 'LDG3'; }

export function vls(ac, W, conf) {
  const vs = Math.sqrt(2 * W * G / (RHO0 * ac.S * ac.clmax[clKey(conf)])) / KT;
  return { vs, vls: 1.23 * vs };
}

function staticThrust(ac, pa, oat) {
  const tFlat = isaTemp(pa) + ac.flatIsa;
  let t = ac.thrust * 1000 * Math.pow(delta(pa), 0.9);
  if (oat > tFlat) t *= 1 - 0.0065 * (oat - tFlat);
  return t;
}

// One landing distance computation.
// o: { conf, vapp, brake: 'MAX' | decel m/s2, revFrac 0..1, operational, mu, spoilers, airTime }
export function landingRun(ac, c, W, o) {
  const sig = sigma(c.pa, c.oat);
  const rho = RHO0 * sig;
  const hw = factoredWind(c.headwind) * KT;
  const tas = v => v / Math.sqrt(sig) * KT;
  const gs0 = Math.max(5, tas(o.vapp) - hw);
  const tAir = o.airTime ?? (o.operational ? 7.0 : 4.6);
  // air phase: from 50 ft to touchdown, decelerating ~5 kt in the flare
  const vTd = tas(o.vapp - 5) - hw;
  const air = tAir * (gs0 + vTd) / 2;
  const tTr = o.operational ? 2.0 : 1.0;
  let vg = Math.max(1, vTd), x = 0, t = 0;
  const cd = ac.cd0[clKey(o.conf)] + ac.cdGear + (o.spoilers === false ? 0.0 : 0.08);
  const clg = o.spoilers === false ? 0.7 : 0.15;
  const slope = (c.slopePct || 0) / 100;
  const revForce = (o.revFrac || 0) * ac.nEng * ac.revFrac * ac.thrust * 1000;
  const idle = (o.revFrac ? 0 : 0.035) * ac.nEng * ac.thrust * 1000;
  let guard = 0;
  while (vg > 0.5 && guard++ < 20000) {
    const va = Math.max(0, vg + hw);
    const q = 0.5 * rho * va * va;
    const L = q * ac.S * clg;
    const D = q * ac.S * cd;
    const vkt = vg / KT;
    const rev = va / KT > 70 ? revForce : 0;
    const extra = contaminantDecel(c.cond, vkt, ac.tirePsi) + G * slope;
    const aNoBrake = (D + rev - idle) / W + extra;
    let a;
    if (t < tTr) a = Math.max(0.3, aNoBrake * 0.6);
    else {
      const mu = brakingMu(c.cond, vkt, ac.tirePsi) * (o.mu ?? 1);
      const aMax = aNoBrake + mu * Math.max(0, W * G - L) / W;
      a = o.brake === 'MAX' ? aMax : Math.max(Math.min(o.brake, aMax), aNoBrake);
    }
    a = Math.max(0.2, a);
    vg -= a * DT; x += Math.max(0, vg) * DT; t += DT;
  }
  return { air, ground: x, total: air + x, gs: gs0 / KT };
}

function climbGrad(ac, W, conf, vEas, tStatic, nEng, gearDown) {
  const q = 0.5 * RHO0 * (vEas * KT) ** 2;
  const cl = W * G / (q * ac.S);
  const key = conf === 'FULL' ? 'FULL' : conf === 'LDG3' ? 'LDG3' : conf;
  const cd = ac.cd0[key] + ac.k * cl * cl + (gearDown ? ac.cdGear : 0) + (nEng < ac.nEng ? ac.cdOei : 0);
  const T = nEng * tStatic * 0.85;
  return (T - q * ac.S * cd) / (W * G);
}

function context(ac, inp) {
  const pa = pressureAltitude(inp.elevFt, inp.qnh);
  const wc = windComponents(inp.windDir || 0, inp.windSpd || 0, inp.rwyHdg || 0);
  const headwind = inp.headwind ?? wc.head;
  const crosswind = inp.crosswind ?? wc.cross;
  return { ...inp, pa, headwind, crosswind };
}

// Approach speed
export function approachSpeeds(ac, W, conf, c, fail, inp) {
  const vf = vls(ac, W, 'FULL').vls;
  const vc = vls(ac, W, conf).vls;
  const vref = vf;
  let base = conf === 'FULL' ? vf : vc;
  let dv = fail?.dvref || 0;
  if (fail?.dvref) base = vref; // failure increments are applied to VREF (CONF FULL)
  if (inp.ice) dv = Math.max(dv, conf === 'FULL' ? 5 : 10);
  const windCorr = clamp(Math.max(0, (c.windTowerHead ?? c.headwind)) / 3, 5, 15);
  const corr = inp.vappInc != null && inp.vappInc !== '' ? Number(inp.vappInc) : (dv >= 20 ? Math.max(0, windCorr - 5) : windCorr);
  const vapp = base + dv + corr + (inp.overspeed || 0);
  return { vls: vc, vref, dvref: dv, corr, vapp };
}

export function computeLanding(ac, raw) {
  const c = context(ac, raw);
  const W = raw.lw;
  const warnings = [];
  const fail = raw.mode === 'INFLIGHT' ? failure(raw.failure) : failure('NONE');
  let conf = raw.conf || 'FULL';
  if (fail.conf && conf === 'FULL') { conf = fail.conf; warnings.push(`LANDING CONF ${conf} (FAILURE)`); }
  const cond = c.cond;
  if (cond.code === 0) return { error: 'RWYCC 0 (NIL) — LANDING NOT PERMITTED' };
  const xwMax = maxCrosswind(cond.code, ac.xwindLdg);
  if (Math.abs(c.crosswind) > xwMax) warnings.push(`CROSSWIND ${Math.abs(c.crosswind).toFixed(0)} KT > MAX ${xwMax} KT`);
  if (c.headwind < -10) warnings.push('TAILWIND > 10 KT — CHECK AFM LIMIT');
  if (W > ac.wt.mlw) warnings.push(raw.mode === 'INFLIGHT' ? 'OVERWEIGHT LANDING — CHECK QRH' : 'LW > STRUCTURAL MLW');
  if (raw.autoland && cond.code < 6 && raw.mode === 'DISPATCH') warnings.push('AUTOLAND: ADDITIONAL MARGIN RECOMMENDED');

  const sp = approachSpeeds(ac, W, conf, c, fail, raw);
  const lda = raw.lda;
  const revFull = fail.revFrac ?? 1;

  // Landing climb / approach climb (WAT) at the actual OAT
  const tSt = staticThrust(ac, c.pa, c.oat);
  const gaConf = conf === 'FULL' ? 'LDG3' : '2';
  const vsGa = Math.sqrt(2 * W * G / (RHO0 * ac.S * ac.clmax[gaConf === 'LDG3' ? 'LDG3' : '2'])) / KT;
  const gradApp = climbGrad(ac, W, gaConf, 1.23 * vsGa * 1.05, tSt, ac.nEng - 1, false);
  const gradLdg = climbGrad(ac, W, conf === 'FULL' ? 'FULL' : 'LDG3', sp.vls, tSt, ac.nEng, true);
  if (gradApp < 0.021) warnings.push(`APPROACH CLIMB GRADIENT ${(gradApp * 100).toFixed(1)}% < 2.1%`);
  if (gradLdg < 0.032) warnings.push(`LANDING CLIMB GRADIENT ${(gradLdg * 100).toFixed(1)}% < 3.2%`);

  const autoAir = raw.autoland ? 1.5 : 0;
  const run = (W2, opts) => landingRun(ac, c, W2, { conf, vapp: approachSpeeds(ac, W2, conf, c, fail, raw).vapp, ...opts });

  const result = {
    ok: true, mode: raw.mode, conf, ...sp, failure: fail,
    headwind: c.headwind, crosswind: c.crosswind, xwMax, pa: c.pa, rwycc: cond.code, lda,
    gradApp, gradLdg, warnings,
  };

  if (raw.mode === 'DISPATCH') {
    const dry = makeCond('DRY');
    const cert = W2 => landingRun(ac, { ...c, cond: dry }, W2, { conf, vapp: approachSpeeds(ac, W2, conf, c, fail, raw).vapp, brake: 'MAX', revFrac: 0, operational: false, airTime: 4.6 + autoAir });
    const rld = W2 => {
      const dryActual = cert(W2).total;
      let r = dryActual / 0.6;
      let basis = 'DRY';
      if (cond.code < 6) { r *= 1.15; basis = 'WET'; }
      if (cond.contaminated) {
        const contam = run(W2, { brake: 'MAX', revFrac: revFull, operational: false, airTime: 4.6 + autoAir });
        const rc = contam.total * 1.15;
        if (rc > r) { r = rc; basis = 'CONTAM'; }
      }
      return { rld: r, actual: dryActual, basis };
    };
    const main = rld(W);
    result.rld = main.rld;
    result.actualDry = main.actual;
    result.basis = main.basis;
    result.margin = lda - main.rld;
    result.okDist = main.rld <= lda;
    // performance-limited landing weight
    let lo = ac.wt.dow, hi = ac.wt.mlw * 1.3;
    if (rld(lo).rld > lda) result.mlwPerf = 0;
    else {
      for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (rld(m).rld <= lda) lo = m; else hi = m; }
      result.mlwPerf = Math.floor(lo / 100) * 100;
    }
    result.mlwLimit = Math.min(result.mlwPerf, ac.wt.mlw);
    result.mlwCode = result.mlwPerf < ac.wt.mlw ? 'RWY' : 'STRUCT';
    if (!result.okDist) result.ok = false;
    // indicative operational distances too
    result.table = brakingTable(ac, c, W, conf, fail, raw, revFull, autoAir, lda);
    result.selected = result.table[0];
    return result;
  }

  // In-flight
  result.table = brakingTable(ac, c, W, conf, fail, raw, revFull, autoAir, lda);
  const sel = result.table.find(r => r.mode === raw.braking) || result.table[0];
  result.selected = sel;
  result.ok = (raw.rev && revFull > 0 ? sel.revF : sel.noRevF) <= lda;
  // max weight for selected mode
  const selBrake = sel.decel;
  const fac = 1.15 * (fail.factor || 1);
  const selRev = raw.rev ? revFull : 0;
  const ld = W2 => run(W2, { brake: selBrake, revFrac: selRev, operational: true, mu: fail.mu, spoilers: fail.spoilers, airTime: 7 + autoAir }).total * fac;
  let lo = ac.wt.dow, hi = ac.wt.mlw * 1.3;
  if (ld(lo) > lda) result.mlwPerf = 0;
  else {
    for (let i = 0; i < 13; i++) { const m = (lo + hi) / 2; if (ld(m) <= lda) lo = m; else hi = m; }
    result.mlwPerf = Math.floor(lo / 100) * 100;
  }
  return result;
}

function brakingTable(ac, c, W, conf, fail, raw, revFull, autoAir, lda) {
  const modes = [{ id: 'MAX', label: 'MAX MANUAL', decel: 'MAX' }];
  if (fail.ab !== false) for (const a of [...ac.autobrake].reverse()) modes.push({ id: a.id, label: `AUTOBRAKE ${a.id}`, decel: a.decel });
  const fac = 1.15 * (fail.factor || 1);
  const sp = approachSpeeds(ac, W, conf, c, fail, raw);
  return modes.map(m => {
    const opt = { conf, vapp: sp.vapp, brake: m.decel, operational: true, mu: fail.mu, spoilers: fail.spoilers, airTime: 7 + autoAir };
    const nr = landingRun(ac, c, W, { ...opt, revFrac: 0 });
    const rv = revFull > 0 ? landingRun(ac, c, W, { ...opt, revFrac: revFull }) : null;
    return {
      mode: m.id, label: m.label, decel: m.decel,
      noRev: nr.total, noRevF: nr.total * fac,
      rev: rv ? rv.total : null, revF: rv ? rv.total * fac : null,
      air: nr.air,
      okNoRev: nr.total * fac <= lda,
      okRev: rv ? rv.total * fac <= lda : null,
    };
  });
}
