// Loadsheet engine: editions, last-minute changes (LMC) and the
// AHM-style loadsheet document. Uses the W&B engine for weights / CG.
// For flight simulation only.

import { computeWB } from './wb.js';
import { thsLabel } from './aircraft.js';

// base: { dow, dowCg, paxWt, pax:{zone:n}, cargo:{hold:kg}, blockFuel, taxiFuel, tripFuel }
// lmc : { type: 'PAX'|'CARGO'|'FUEL', where: zone|hold|'', delta: pax count or kg }

export function lmcWeight(lmc, paxWt) {
  return lmc.type === 'PAX' ? (lmc.delta || 0) * paxWt : (lmc.delta || 0);
}

export function applyLmcs(ac, base, lmcs) {
  const out = structuredClone(base);
  out.pax = { ...(base.pax || {}) }; out.cargo = { ...(base.cargo || {}) };
  for (const l of lmcs || []) {
    if (!l.delta) continue;
    if (l.type === 'PAX') out.pax[l.where] = Math.max(0, (out.pax[l.where] || 0) + l.delta);
    else if (l.type === 'CARGO') out.cargo[l.where] = Math.max(0, (out.cargo[l.where] || 0) + l.delta);
    else if (l.type === 'FUEL') out.blockFuel = Math.max(0, (out.blockFuel || 0) + l.delta);
  }
  return out;
}

export function computeLoadsheet(ac, base, lmcs = []) {
  const before = computeWB(ac, base);
  const after = computeWB(ac, applyLmcs(ac, base, lmcs));
  const paxWt = before.paxWt;
  const list = (lmcs || []).filter(l => l.delta).map(l => ({ ...l, weight: lmcWeight(l, paxWt) }));
  const net = list.reduce((s, l) => s + l.weight, 0);
  const gross = list.reduce((s, l) => s + Math.abs(l.weight), 0);
  const limit = ac.crz?.lmc ?? 500;
  const errors = [...after.errors];
  const warnings = [...after.warnings];
  const exceeded = gross > limit;
  if (exceeded) errors.push(`LMC TOTAL ${Math.round(gross)} KG > LIMIT ${limit} KG — NEW EDITION REQUIRED`);
  const dMac = after.towCg - before.towCg;
  if (list.length && Math.abs(dMac) > 1.0) warnings.push(`LMC MOVES TOW CG BY ${dMac.toFixed(1)} %MAC — CONSIDER NEW EDITION`);
  return { before, after, lmcs: list, net, gross, limit, exceeded, dMac, errors, warnings, ok: errors.length === 0 && after.ok };
}

const pad = (s, n) => String(s ?? '').padEnd(n).slice(0, n);
const rpad = (s, n) => String(s ?? '').padStart(n);
const num = v => rpad(Math.round(v), 7);

// meta: { flight, from, to, reg, date, time, crew, edition, status, ack: {name, time} }
export function loadsheetDoc(ac, ls, meta = {}) {
  const r = ls.after;
  const b = ls.before;
  const L = [];
  const status = meta.status === 'FINAL' ? 'FINAL' : 'PRELIMINARY';
  const seats = ac.wb.zones.reduce((s, z) => s + z.seats, 0);
  L.push(`LOADSHEET ${pad(status, 12)}  CHECKED      APPROVED     EDNO`);
  L.push(`ALL WEIGHTS IN KILOS    FLYPERF      ${pad(meta.ack ? meta.ack.name : '-', 12)} ${rpad(meta.edition || 1, 3)}`);
  L.push('');
  L.push('FROM/TO  FLIGHT    A/C REG   VERSION     CREW   DATE      TIME');
  L.push(`${pad(meta.from || '----', 4)} ${pad(meta.to || '----', 4)} ${pad(meta.flight || '------', 9)} ${pad(meta.reg || ac.id, 9)} ${pad('Y' + seats, 11)} ${pad(meta.crew || '2/4', 6)} ${pad(meta.date || '', 9)} ${meta.time || ''}`);
  L.push('');
  L.push('                         WEIGHT   DISTRIBUTION');
  L.push(`LOAD IN COMPARTMENTS     ${num(b.cargoTotal)}   ${b.holds.map(h => `${h.id.replace('CPT', '')}/${Math.round(h.weight)}`).join(' ')}`);
  L.push(`PASSENGER/CABIN BAG      ${num(b.paxTotal * b.paxWt)}   ${b.zones.map(z => `${z.id}/${z.pax}`).join(' ')}`);
  L.push(`                                  TTL ${b.paxTotal}  CAB 0`);
  L.push(`TOTAL TRAFFIC LOAD       ${num(b.payload)}`);
  L.push(`DRY OPERATING WEIGHT     ${num(b.dow)}`);
  L.push(`ZERO FUEL WEIGHT ACTUAL  ${num(b.zfw)}   MAX ${rpad(ac.wt.mzfw, 7)}${b.limitBy === 'MZFW' ? '  L' : ''}`);
  L.push(`TAKE OFF FUEL            ${num(b.tof)}`);
  L.push(`TAKE OFF WEIGHT ACTUAL   ${num(b.tow)}   MAX ${rpad(ac.wt.mtow, 7)}${b.limitBy === 'MTOW' || b.limitBy === 'RTOW' ? '  L' : ''}`);
  L.push(`TRIP FUEL                ${num(b.trip)}`);
  L.push(`LANDING WEIGHT ACTUAL    ${num(b.lw)}   MAX ${rpad(ac.wt.mlw, 7)}${b.limitBy === 'MLW' ? '  L' : ''}`);
  L.push('');
  L.push(`BALANCE AND SEATING CONDITIONS          LAST MINUTE CHANGES`);
  const lmcLines = ls.lmcs.map(l => `${pad(meta.to || '----', 5)}${pad(l.type, 6)}${pad(l.where || '', 6)}${l.weight >= 0 ? '+' : '-'} ${rpad(Math.abs(Math.round(l.type === 'PAX' ? l.delta : l.weight)), 5)}${l.type === 'PAX' ? 'P' : ' '} ${rpad(Math.abs(Math.round(l.weight)), 6)}`);
  const bal = [
    `DOI ${b.dowCgPct.toFixed(1)}`,
    `MACZFW ${r.zfwCg.toFixed(1)}`,
    `MACTOW ${r.towCg.toFixed(1)}`,
    `MACLAW ${r.lwCg.toFixed(1)}`,
    `${thsLabel(ac)} TO ${r.thsText}`,
    `UNDERLOAD ${Math.round(r.underload)} (${r.limitBy})`,
  ];
  const n = Math.max(bal.length, lmcLines.length + 1);
  for (let i = 0; i < n; i++) {
    const left = pad(bal[i] || '', 40);
    const right = i < lmcLines.length ? lmcLines[i] : i === lmcLines.length ? (ls.lmcs.length ? `LMC TOTAL ${ls.net >= 0 ? '+' : '-'} ${Math.abs(Math.round(ls.net))}` : 'NIL') : '';
    L.push((left + right).trimEnd());
  }
  if (ls.lmcs.length) {
    L.push('');
    L.push('FINAL WEIGHTS AFTER LMC');
    L.push(`ZFW ${num(r.zfw)}   TOW ${num(r.tow)}   LAW ${num(r.lw)}   TOF ${num(r.tof)}`);
  }
  L.push('');
  L.push(ls.ok ? 'LOADSHEET WITHIN LIMITS' : 'CHECK LIMITS: ' + [...ls.errors, ...ls.warnings].join(' / '));
  if (meta.ack) L.push(`ACKNOWLEDGED BY CAPT ${meta.ack.name}  ${meta.ack.time}`);
  L.push('END OF LOADSHEET');
  L.push('*** FOR FLIGHT SIMULATION USE ONLY ***');
  return L.join('\n');
}
