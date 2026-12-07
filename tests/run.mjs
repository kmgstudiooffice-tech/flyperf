// Engine sanity tests: node tests/run.mjs
import assert from 'node:assert/strict';
import { listAircraft, getAircraft, thsFromCg } from '../shared/js/aircraft.js';
import { computeTakeoff } from '../shared/js/perf-takeoff.js';
import { computeLanding } from '../shared/js/perf-landing.js';
import { computeWB, distributePax, distributeCargo } from '../shared/js/wb.js';
import { makeCond } from '../shared/js/rwycond.js';
import { parseMetar } from '../shared/js/metar.js';
import { pressureAltitude, windComponents } from '../shared/js/atmos.js';
import { normalize } from '../shared/js/simbrief.js';
import { computeCruise, computeHolding, computeEngineOut, atm, machToCas, casToMach } from '../shared/js/perf-inflight.js';
import { computeLoadsheet, loadsheetDoc, applyLmcs } from '../shared/js/loadsheet.js';
import { ofpToRecord } from '../shared/js/flight.js';

let pass = 0, fail = 0;
const test = (name, fn) => {
  try { fn(); pass++; console.log('  ok  ', name); } catch (e) { fail++; console.log('  FAIL', name, '\n       ', e.message); }
};

const toBase = (ac, o = {}) => ({
  tow: ac.wt.mtow * 0.9, elevFt: 0, qnh: 1013, slopePct: 0, tora: 3600, toda: 3600, asda: 3600,
  headwind: 0, crosswind: 0, oat: 15, cond: makeCond('DRY'), packs: true, antiIce: 'OFF', thrust: 'FLEX', conf: 'OPT', cg: 27, ...o,
});
const ldBase = (ac, o = {}) => ({
  lw: ac.wt.mlw * 0.95, elevFt: 0, qnh: 1013, oat: 15, headwind: 0, crosswind: 0, lda: 3000, slopePct: 0,
  cond: makeCond('DRY'), conf: ac.ldgConfs[0], mode: 'INFLIGHT', braking: 'MAX', rev: true, failure: 'NONE', ...o,
});

console.log('atmosphere / parsing');
test('pressure altitude at QNH 1013 ≈ elevation', () => assert.ok(Math.abs(pressureAltitude(1000, 1013.25) - 1000) < 5));
test('pressure altitude increases when QNH is low', () => assert.ok(pressureAltitude(0, 993) > 500));
test('wind components', () => {
  const w = windComponents(340, 20, 340); assert.ok(Math.abs(w.head - 20) < 1e-9 && Math.abs(w.cross) < 1e-9);
  const t = windComponents(160, 10, 340); assert.ok(t.head < -9.99);
});
test('METAR decode', () => {
  const m = parseMetar('RJTT 070630Z 33012G22KT 9999 -RA FEW030 M02/M08 Q1018');
  assert.equal(m.windDir, 330); assert.equal(m.windSpd, 12); assert.equal(m.gust, 22);
  assert.equal(m.oat, -2); assert.equal(m.qnh, 1018); assert.equal(m.rwyHint, 'WET');
});
test('METAR inHg + MPS', () => {
  const m = parseMetar('KJFK 071251Z 31010MPS 10SM 05/M03 A2992');
  assert.equal(m.windSpd, 19); assert.ok(Math.abs(m.qnh - 1013.2) < 0.2);
});
test('SimBrief lbs conversion', () => {
  const o = normalize({ params: { units: 'lbs' }, aircraft: { icaocode: 'A20N' }, weights: { est_tow: '150000' }, origin: { icao_code: 'KJFK' } });
  assert.equal(o.aircraft, 'A20N'); assert.ok(Math.abs(o.tow - 68039) < 2);
});

console.log('takeoff');
for (const ac of listAircraft()) {
  test(`${ac.id}: 90% MTOW on 3600 m dry is possible with FLEX`, () => {
    const r = computeTakeoff(ac, toBase(ac));
    assert.ok(r.ok, r.error); assert.equal(r.thrust, 'FLEX');
    assert.ok(r.v1 <= r.vr && r.vr <= r.v2, `${r.v1}/${r.vr}/${r.v2}`);
    assert.ok(r.v2 > 120 && r.v2 < 185, `V2 ${r.v2}`);
    assert.ok(r.tod <= r.toda && r.asd <= r.asda);
  });
}
const a320 = getAircraft('A20N');
test('heavier → higher V2 and lower FLEX', () => {
  const lo = computeTakeoff(a320, toBase(a320, { tow: 62000, conf: '1+F', tora: 3000, toda: 3000, asda: 3000 }));
  const hi = computeTakeoff(a320, toBase(a320, { tow: 75000, conf: '1+F', tora: 3000, toda: 3000, asda: 3000 }));
  assert.ok(hi.v2 > lo.v2); assert.ok(hi.flex < lo.flex);
});
test('tailwind reduces FLEX', () => {
  const a = computeTakeoff(a320, toBase(a320, { tora: 2500, toda: 2500, asda: 2500 }));
  const b = computeTakeoff(a320, toBase(a320, { tora: 2500, toda: 2500, asda: 2500, headwind: -10 }));
  assert.ok(b.flex < a.flex);
});
test('wet runway is more limiting than dry', () => {
  const d = computeTakeoff(a320, toBase(a320, { tora: 2400, toda: 2400, asda: 2400 }));
  const w = computeTakeoff(a320, toBase(a320, { tora: 2400, toda: 2400, asda: 2400, cond: makeCond('WET') }));
  assert.ok(!w.ok || w.flex < d.flex || w.v1 < d.v1);
});
test('contaminated runway forces TOGA', () => {
  const r = computeTakeoff(a320, toBase(a320, { tow: 60000, cond: makeCond('SLUSH', 6) }));
  assert.ok(r.ok, r.error); assert.equal(r.thrust, 'TOGA');
});
test('excess depth is rejected', () => {
  const r = computeTakeoff(a320, toBase(a320, { cond: makeCond('WATER', 20) }));
  assert.ok(r.error);
});
test('short runway at MTOW is rejected with limit', () => {
  const r = computeTakeoff(a320, toBase(a320, { tow: 79000, tora: 1500, toda: 1500, asda: 1500 }));
  assert.ok(r.error); assert.ok(r.mtowPerConf['1+F'].w < 79000);
});
test('hot & high reduces performance MTOW', () => {
  const sl = computeTakeoff(a320, toBase(a320, { thrust: 'TOGA' }));
  const hh = computeTakeoff(a320, toBase(a320, { thrust: 'TOGA', elevFt: 6000, oat: 35, tow: 60000, tora: 4000, toda: 4000, asda: 4000 }));
  assert.ok(hh.mtowPerConf['1+F'].w < sl.mtowPerConf['1+F'].w);
});
test('THS: forward CG → more nose-up trim', () => assert.ok(thsFromCg(a320, 20) > thsFromCg(a320, 32)));
const b77w = getAircraft('B77W');
test('Boeing: flaps 5/15/20 and derate TO2 lowers performance MTOW', () => {
  const full = computeTakeoff(b77w, toBase(b77w, { thrust: 'TOGA', derate: 'TO', tora: 3000, toda: 3000, asda: 3000 }));
  const d2 = computeTakeoff(b77w, toBase(b77w, { thrust: 'TOGA', derate: 'TO2', tora: 3000, toda: 3000, asda: 3000 }));
  assert.ok(['5', '15', '20'].includes(full.conf));
  assert.ok(d2.mtowPerConf['15'].w < full.mtowPerConf['15'].w);
  assert.equal(d2.derate, 'TO2');
});
test('Boeing: derate lowers VMCG', () => {
  const a = computeTakeoff(b77w, toBase(b77w, { derate: 'TO' })), b = computeTakeoff(b77w, toBase(b77w, { derate: 'TO2' }));
  assert.ok(b.vmcg < a.vmcg);
});
test('Boeing: stab trim in units', () => { const v = thsFromCg(b77w, 25); assert.ok(v > 2 && v < 8); });
test('Boeing: VREF30 plausible and flaps 25 faster', () => {
  const a = computeLanding(b77w, ldBase(b77w, { conf: '30' })), b = computeLanding(b77w, ldBase(b77w, { conf: '25' }));
  assert.ok(a.vref > 135 && a.vref < 160, String(a.vref)); assert.ok(b.vls > a.vls);
  assert.ok(a.table.some(t => t.mode === 'MAXAUTO'));
});
test('Boeing failure: TE flaps up → flaps 25 + 40 kt', () => {
  const r = computeLanding(b77w, ldBase(b77w, { failure: 'TE_UP' }));
  assert.equal(r.conf, '25'); assert.ok(r.vapp >= r.vref + 40);
});

console.log('landing');
for (const ac of listAircraft()) {
  test(`${ac.id}: dispatch dry RLD plausible`, () => {
    const r = computeLanding(ac, ldBase(ac, { mode: 'DISPATCH' }));
    assert.ok(r.rld > 1100 && r.rld < 2200, `RLD ${r.rld}`);
    assert.ok(r.vapp > r.vls);
  });
}
test('wet > dry, contaminated > wet (in-flight MAX no rev)', () => {
  const ld = c => computeLanding(a320, ldBase(a320, { cond: c })).table[0].noRevF;
  const d = ld(makeCond('DRY')), w = ld(makeCond('WET')), c = ld(makeCond('COMPACT', 0, -5)), i = ld(makeCond('ICE'));
  assert.ok(d < w && w < c && c < i, `${d} ${w} ${c} ${i}`);
});
test('autobrake LO longer than MED longer than MAX (dry)', () => {
  const t = computeLanding(a320, ldBase(a320)).table;
  const get = id => t.find(x => x.mode === id).noRevF;
  assert.ok(get('LO') > get('MED') && get('MED') > get('MAX'));
});
test('reversers shorten distance on contaminated runway', () => {
  const t = computeLanding(a320, ldBase(a320, { cond: makeCond('COMPACT', 0, -5) })).table[0];
  assert.ok(t.revF < t.noRevF * 0.95);
});
test('failure: HYD G → CONF 3, no autobrake, longer', () => {
  const n = computeLanding(a320, ldBase(a320));
  const f = computeLanding(a320, ldBase(a320, { failure: 'HYD_G' }));
  assert.equal(f.conf, '3'); assert.equal(f.table.length, 1);
  assert.ok(f.table[0].noRevF > n.table[0].noRevF);
});
test('failure: flaps locked adds ΔVREF', () => {
  const f = computeLanding(a320, ldBase(a320, { failure: 'FLAPS_LOCKED' }));
  assert.ok(f.vapp >= f.vref + 25);
});
test('tailwind increases landing distance', () => {
  const a = computeLanding(a320, ldBase(a320)).table[0].noRevF;
  const b = computeLanding(a320, ldBase(a320, { headwind: -10 })).table[0].noRevF;
  assert.ok(b > a * 1.1);
});

console.log('weight & balance');
test('weights add up', () => {
  const ac = getAircraft('A20N');
  const r = computeWB(ac, { pax: distributePax(ac, 150), cargo: distributeCargo(ac, 2500), blockFuel: 9000, taxiFuel: 200, tripFuel: 6000, paxWt: 84 });
  assert.equal(r.paxTotal, 150); assert.equal(Math.round(r.cargoTotal), 2500);
  assert.equal(Math.round(r.zfw), ac.wt.dow + 150 * 84 + 2500);
  assert.equal(Math.round(r.tow), Math.round(r.zfw + 8800));
  assert.equal(Math.round(r.lw), Math.round(r.zfw + 2800));
  assert.ok(r.ok, r.errors.join(','));
});
test('aft loading moves CG aft', () => {
  const ac = getAircraft('A20N');
  const f = computeWB(ac, { pax: { '0A': 60 }, cargo: {}, blockFuel: 5000, taxiFuel: 0, tripFuel: 0 });
  const a = computeWB(ac, { pax: { '0C': 60 }, cargo: {}, blockFuel: 5000, taxiFuel: 0, tripFuel: 0 });
  assert.ok(a.zfwCg > f.zfwCg + 5);
});
test('overload detected', () => {
  const ac = getAircraft('A20N');
  const r = computeWB(ac, { pax: distributePax(ac, 180), cargo: distributeCargo(ac, 9000), blockFuel: 18000, taxiFuel: 200, tripFuel: 3000 });
  assert.ok(!r.ok);
});
test('every aircraft: typical load inside envelopes', () => {
  for (const ac of listAircraft()) {
    const seats = ac.wb.zones.reduce((s, z) => s + z.seats, 0);
    const big = ac.wt.mtow > 150000;
    const r = computeWB(ac, { pax: distributePax(ac, Math.round(seats * 0.8)), cargo: distributeCargo(ac, big ? 12000 : 2000), blockFuel: big ? 70000 : 8000, taxiFuel: big ? 600 : 200, tripFuel: big ? 55000 : 5500 });
    assert.ok(r.errors.length === 0, `${ac.id}: ${r.errors.join(', ')}`);
  }
});

console.log('in-flight');
test('ISA atmosphere: tropopause and CAS/Mach round trip', () => {
  assert.ok(Math.abs(atm(36089).T - 216.65) < 0.1);
  const p = atm(35000).p;
  assert.ok(Math.abs(casToMach(machToCas(0.78, p), p) - 0.78) < 1e-6);
  assert.ok(Math.abs(machToCas(0.78, p) - 260) < 6); // ≈ 260 KIAS at FL350
});
test('every aircraft: OPT below MAX, MAX ≤ ceiling, plausible fuel flow', () => {
  for (const ac of listAircraft()) {
    const W = ac.wt.mtow * 0.85;
    const r = computeCruise(ac, { W, ft: 33000, mode: 'LRC' });
    assert.ok(r.opt.ft <= r.lim.max && r.lim.max <= ac.crz.ceil, ac.id);
    assert.ok(r.opt.ft > 28000 && r.opt.ft < 41000, `${ac.id} opt ${r.opt.ft}`);
    const perT = r.sel.ff / (W / 1000);
    assert.ok(perT > 18 && perT < 40, `${ac.id} ff/t ${perT}`);
    assert.ok(r.sel.M > 0.72 && r.sel.M < ac.crz.mmo, `${ac.id} M ${r.sel.M}`);
  }
});
test('heavier aircraft: lower optimum and max altitude, more fuel', () => {
  const ac = getAircraft('B77W');
  const a = computeCruise(ac, { W: 260000, ft: 33000 }), b = computeCruise(ac, { W: 340000, ft: 33000 });
  assert.ok(b.opt.ft < a.opt.ft && b.lim.max < a.lim.max && b.sel.ff > a.sel.ff);
});
test('ISA+15 lowers the thrust-limited max altitude', () => {
  const ac = getAircraft('A333');
  assert.ok(computeCruise(ac, { W: 220000, ft: 35000, isaDev: 15 }).lim.thrust < computeCruise(ac, { W: 220000, ft: 35000 }).lim.thrust);
});
test('above max altitude is an error', () => {
  const ac = getAircraft('A20N');
  assert.ok(!computeCruise(ac, { W: 78000, ft: 39000 }).ok);
});
test('cruise fuel/time: tailwind saves fuel', () => {
  const ac = getAircraft('B789');
  const n = computeCruise(ac, { W: 220000, ft: 36000, dist: 2000 }), t = computeCruise(ac, { W: 220000, ft: 36000, dist: 2000, wind: 80 });
  assert.ok(t.trip.fuel < n.trip.fuel && t.trip.time < n.trip.time);
  assert.ok(n.trip.time > 3.6 && n.trip.time < 4.6, `time ${n.trip.time}`);
});
test('holding: green dot ≈ 2·W(t)+85 for A320neo, fuel scales with time', () => {
  const ac = getAircraft('A20N');
  const r = computeHolding(ac, { W: 60000, ft: 10000, time: 30 });
  assert.ok(Math.abs(r.p.cas - (2 * 60 + 85)) < 15, `gd ${r.p.cas}`);
  const r2 = computeHolding(ac, { W: 60000, ft: 10000, time: 60 });
  assert.ok(Math.abs(r2.fuel / r.fuel - 2) < 0.1);
});
test('engine out: net below gross below cruise, drift-down reaches net level', () => {
  for (const ac of listAircraft()) {
    const r = computeEngineOut(ac, { W: ac.wt.mtow * 0.85, ft: 35000 });
    assert.ok(r.ceil.net < r.ceil.gross && r.ceil.gross < 35000, ac.id);
    assert.ok(r.ceil.gross > 15000 && r.ceil.gross < 32000, `${ac.id} gross ${r.ceil.gross}`);
    assert.ok(r.netProf.dist > 50 && Math.abs(r.netProf.level - r.ceil.net) < 400, `${ac.id} dd ${r.netProf.dist}`);
  }
});

console.log('sync');
test('SimBrief OFP maps to the shared flight record', () => {
  const o = normalize({ params: { request_id: '42', units: 'lbs' }, general: { icao_airline: 'ANA', flight_number: '1', initial_altitude: '39000', gc_distance: '500', avg_wind_comp: '-20', avg_temp_dev: '5' },
    aircraft: { icaocode: 'A21N' }, origin: { icao_code: 'RJTT', plan_rwy: '34R' }, destination: { icao_code: 'RJCC', plan_rwy: '01L' },
    weights: { oew: '100000', pax_count: '180', est_tow: '160000' }, fuel: { plan_ramp: '20000' } });
  const r = ofpToRecord(o);
  assert.equal(r.ac, 'A20N'); assert.equal(r.flight, 'ANA1'); assert.equal(r.depRwy, '34R'); assert.equal(r.arrRwy, '01L');
  assert.equal(r.crzFl, 39000); assert.equal(r.dist, 500); assert.equal(r.wind, -20); assert.equal(r.ofpId, '42');
  assert.equal(r.paxTotal, 180); assert.equal(r.pax, null); assert.ok(Math.abs(r.tow - 72575) < 2); // lbs → kg
});

console.log('loadsheet');
const lsBase = ac => ({ pax: distributePax(ac, 150), cargo: distributeCargo(ac, 2000), blockFuel: 9000, taxiFuel: 200, tripFuel: 5000, paxWt: 84 });
test('no LMC: before = after', () => {
  const ac = getAircraft('A20N');
  const ls = computeLoadsheet(ac, lsBase(ac), []);
  assert.equal(ls.before.tow, ls.after.tow); assert.ok(ls.ok);
});
test('LMC pax/cargo/fuel applied and totalled', () => {
  const ac = getAircraft('A20N');
  const ls = computeLoadsheet(ac, lsBase(ac), [{ type: 'PAX', where: '0B', delta: 2 }, { type: 'CARGO', where: 'CPT1', delta: -100 }, { type: 'FUEL', where: '', delta: 100 }]);
  assert.equal(Math.round(ls.after.zfw - ls.before.zfw), 168 - 100);
  assert.equal(Math.round(ls.after.tow - ls.before.tow), 168);
  assert.equal(Math.round(ls.gross), 368); assert.ok(!ls.exceeded);
});
test('LMC limit exceeded → new edition required', () => {
  const ac = getAircraft('A20N');
  const ls = computeLoadsheet(ac, lsBase(ac), [{ type: 'PAX', where: '0A', delta: 7 }]);
  assert.ok(ls.exceeded && !ls.ok);
  const nb = applyLmcs(ac, lsBase(ac), [{ type: 'PAX', where: '0A', delta: 7 }]);
  assert.equal(Object.values(nb.pax).reduce((a, b) => a + b, 0), 157);
});
test('loadsheet document contains key lines', () => {
  const ac = getAircraft('B77W');
  const ls = computeLoadsheet(ac, { pax: distributePax(ac, 300), cargo: distributeCargo(ac, 15000), blockFuel: 90000, taxiFuel: 600, tripFuel: 70000, paxWt: 84 }, [{ type: 'PAX', where: 'C', delta: -3 }]);
  const doc = loadsheetDoc(ac, ls, { flight: 'FP1', from: 'RJTT', to: 'KJFK', edition: 2, status: 'FINAL', ack: { name: 'TEST', time: '1200Z' } });
  for (const k of ['LOADSHEET FINAL', 'ZERO FUEL WEIGHT ACTUAL', 'STAB TRIM TO', 'LMC TOTAL', 'ACKNOWLEDGED BY CAPT TEST']) assert.ok(doc.includes(k), k);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
