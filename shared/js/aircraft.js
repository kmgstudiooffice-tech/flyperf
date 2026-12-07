// Aircraft database. Values are approximations of public data, tuned to give
// plausible numbers in a flight simulator. NOT certified data.
//
// Weights kg, thrust kN per engine, wing area m2, speeds kt (CAS),
// arms m from an arbitrary per-type datum, CG in % MAC.
//
// to[conf]  : takeoff configuration  { cl: CLmax(1g), cd0, clg: ground CL, vrd: V2-VR }
// ldg[conf] : landing configuration  { cl, cd0, ga: go-around takeoff conf }
// toConfs / ldgConfs list configurations in display order (ldgConfs[0] = normal,
// ldgConfs[1] = reduced config used with failures).
// crz : clean cruise model { cd0, k, mdd (drag-divergence Mach at CL 0.5), mmo, vmo,
//       mcrz (typical cruise Mach), ceil (certified ceiling ft), clb/clbM (1 g buffet-onset
//       CL and its Mach slope), tsfc (kg/N/h at M0.8, θ=1), lmc (last-minute-change limit kg) }

function mkEnvelopes(wt, lim) {
  const minW = Math.round(wt.dow * 0.88 / 1000) * 1000;
  const knee = Math.round(wt.mtow * 0.78 / 1000) * 1000;
  const lerp = (a, b, t) => a + (b - a) * t;
  const fwdAt = w => w <= knee ? lim.fwdLow : lerp(lim.fwdLow, lim.fwdHigh, (w - knee) / (wt.mtow - knee));
  const aftAt = w => w <= knee ? lim.aftLow : lerp(lim.aftLow, lim.aftHigh, (w - knee) / (wt.mtow - knee));
  const poly = top => [
    [lim.fwdLow, minW], [fwdAt(Math.min(knee, top)), Math.min(knee, top)], [fwdAt(top), top],
    [aftAt(top), top], [aftAt(Math.min(knee, top)), Math.min(knee, top)], [lim.aftLow - 1.5, minW],
  ];
  return {
    takeoff: poly(wt.mtow),
    landing: poly(wt.mlw),
    zfw: [[lim.fwdLow + 1, minW], [fwdAt(wt.mzfw) + 1, wt.mzfw], [aftAt(wt.mzfw) - 1, wt.mzfw], [lim.aftLow - 2.5, minW]],
  };
}

const BOEING_AUTOBRAKE = [
  { id: '1', decel: 1.22 }, { id: '2', decel: 1.52 }, { id: '3', decel: 1.83 },
  { id: '4', decel: 2.29 }, { id: 'MAXAUTO', label: 'MAX AUTO', decel: 3.35 },
];
const BOEING_DERATES = [{ id: 'TO', f: 1.0 }, { id: 'TO1', f: 0.9 }, { id: 'TO2', f: 0.8 }];

const AIRCRAFT = [
  {
    id: 'A20N', name: 'A320neo', engine: 'LEAP-1A26', maker: 'AIRBUS', nEng: 2,
    wt: { mtow: 79000, mtw: 79400, mlw: 67400, mzfw: 64300, dow: 44000, fuelCap: 18728, wingFuel: 12253 },
    thrust: 120.6,
    S: 122.6, k: 0.030, cdGear: 0.018, cdOei: 0.004,
    toConfs: ['1+F', '2', '3'],
    to: {
      '1+F': { cl: 2.05, cd0: 0.058, clg: 0.75, vrd: 4 },
      '2': { cl: 2.22, cd0: 0.063, clg: 0.85, vrd: 4 },
      '3': { cl: 2.38, cd0: 0.069, clg: 0.95, vrd: 3 },
    },
    ldgConfs: ['FULL', '3'],
    ldg: { 'FULL': { cl: 2.75, cd0: 0.103, ga: '3' }, '3': { cl: 2.50, cd0: 0.083, ga: '2' } },
    vmcg: 111, vmca: 115,
    autobrake: [{ id: 'LO', decel: 1.7 }, { id: 'MED', decel: 3.0 }], abDefault: 'MED',
    tireSpeed: 195, tirePsi: 200, revFrac: 0.30,
    xwindTo: 35, xwindLdg: 38, tmaxFlexIsa: 55, flatIsa: 15, wingSpan: 35.8,
    crz: { cd0: 0.0215, k: 0.040, mdd: 0.815, mmo: 0.82, vmo: 350, mcrz: 0.78, ceil: 39800, clb: 0.92, clbM: 1.2, tsfc: 0.0545, lmc: 500 },
    wb: {
      mac: 4.1935, lemac: 17.80, dowCg: 26.5,
      zones: [{ id: '0A', seats: 60, arm: 11.7 }, { id: '0B', seats: 60, arm: 18.9 }, { id: '0C', seats: 60, arm: 26.2 }],
      holds: [{ id: 'CPT1', max: 3402, arm: 11.0 }, { id: 'CPT3', max: 2426, arm: 23.6 }, { id: 'CPT4', max: 2110, arm: 26.2 }, { id: 'CPT5', max: 1497, arm: 28.6 }],
      ths: { type: 'airbus', ref: 30, k: 0.18, maxUp: 4, maxDn: 3 },
      env: { fwdLow: 17, fwdHigh: 24, aftLow: 40, aftHigh: 36.5 },
    },
  },
  {
    id: 'A333', name: 'A330-300', engine: 'Trent 772B', maker: 'AIRBUS', nEng: 2,
    wt: { mtow: 242000, mtw: 242900, mlw: 187000, mzfw: 175000, dow: 126000, fuelCap: 109185, wingFuel: 76000 },
    thrust: 316.3,
    S: 361.6, k: 0.028, cdGear: 0.015, cdOei: 0.003,
    toConfs: ['1+F', '2', '3'],
    to: {
      '1+F': { cl: 1.90, cd0: 0.040, clg: 0.70, vrd: 5 },
      '2': { cl: 2.05, cd0: 0.0445, clg: 0.78, vrd: 5 },
      '3': { cl: 2.15, cd0: 0.048, clg: 0.85, vrd: 4 },
    },
    ldgConfs: ['FULL', '3'],
    ldg: { 'FULL': { cl: 2.50, cd0: 0.090, ga: '3' }, '3': { cl: 2.30, cd0: 0.072, ga: '2' } },
    vmcg: 122, vmca: 128,
    autobrake: [{ id: 'LO', decel: 1.7 }, { id: 'MED', decel: 3.0 }], abDefault: 'MED',
    tireSpeed: 204, tirePsi: 205, revFrac: 0.25,
    xwindTo: 32, xwindLdg: 34, tmaxFlexIsa: 55, flatIsa: 15, wingSpan: 60.3,
    crz: { cd0: 0.0195, k: 0.040, mdd: 0.84, mmo: 0.86, vmo: 330, mcrz: 0.82, ceil: 41100, clb: 0.90, clbM: 1.2, tsfc: 0.0575, lmc: 1500 },
    wb: {
      mac: 7.2638, lemac: 25.00, dowCg: 25.5,
      zones: [{ id: '0A', seats: 36, arm: 13.0 }, { id: '0B', seats: 80, arm: 22.5 }, { id: '0C', seats: 90, arm: 33.0 }, { id: '0D', seats: 80, arm: 43.0 }],
      holds: [{ id: 'FWD', max: 22861, arm: 16.5 }, { id: 'AFT', max: 18507, arm: 40.5 }, { id: 'BULK', max: 3468, arm: 46.5 }],
      ths: { type: 'airbus', ref: 29, k: 0.20, maxUp: 4, maxDn: 3 },
      env: { fwdLow: 18, fwdHigh: 26, aftLow: 40, aftHigh: 37 },
    },
  },
  {
    id: 'A35K', name: 'A350-1041', engine: 'Trent XWB-97', maker: 'AIRBUS', nEng: 2,
    wt: { mtow: 319000, mtw: 320000, mlw: 236000, mzfw: 223000, dow: 155000, fuelCap: 124800, wingFuel: 75000 },
    thrust: 431.5,
    S: 464.3, k: 0.028, cdGear: 0.014, cdOei: 0.003,
    toConfs: ['1+F', '2', '3'],
    to: {
      '1+F': { cl: 1.84, cd0: 0.040, clg: 0.65, vrd: 5 },
      '2': { cl: 1.97, cd0: 0.045, clg: 0.72, vrd: 5 },
      '3': { cl: 2.07, cd0: 0.050, clg: 0.80, vrd: 4 },
    },
    ldgConfs: ['FULL', '3'],
    ldg: { 'FULL': { cl: 2.21, cd0: 0.082, ga: '3' }, '3': { cl: 2.08, cd0: 0.066, ga: '2' } },
    vmcg: 125, vmca: 130,
    autobrake: [{ id: 'LO', decel: 1.7 }, { id: '2', decel: 2.0 }, { id: '3', decel: 3.0 }, { id: '4', decel: 3.5 }, { id: 'HI', decel: 5.0 }], abDefault: '3',
    tireSpeed: 204, tirePsi: 225, revFrac: 0.22,
    xwindTo: 35, xwindLdg: 40, tmaxFlexIsa: 55, flatIsa: 15, wingSpan: 64.75,
    crz: { cd0: 0.0185, k: 0.043, mdd: 0.87, mmo: 0.89, vmo: 340, mcrz: 0.85, ceil: 41450, clb: 0.92, clbM: 1.3, tsfc: 0.0515, lmc: 2000 },
    wb: {
      mac: 8.60, lemac: 30.00, dowCg: 26.0,
      zones: [{ id: '0A', seats: 46, arm: 14.0 }, { id: '0B', seats: 24, arm: 22.5 }, { id: '0C', seats: 150, arm: 34.5 }, { id: '0D', seats: 130, arm: 50.0 }],
      holds: [{ id: 'FWD', max: 28000, arm: 21.0 }, { id: 'AFT', max: 22000, arm: 48.0 }, { id: 'BULK', max: 3000, arm: 56.0 }],
      ths: { type: 'airbus', ref: 29, k: 0.20, maxUp: 4, maxDn: 3 },
      env: { fwdLow: 19, fwdHigh: 25.5, aftLow: 39, aftHigh: 36 },
    },
  },
  {
    id: 'B77W', name: 'B777-300ER', engine: 'GE90-115B', maker: 'BOEING', nEng: 2,
    wt: { mtow: 351534, mtw: 352441, mlw: 251290, mzfw: 237682, dow: 170000, fuelCap: 145500, wingFuel: 57000 },
    thrust: 513.0, derates: BOEING_DERATES,
    S: 436.8, k: 0.028, cdGear: 0.015, cdOei: 0.003,
    toConfs: ['5', '15', '20'],
    to: {
      '5': { cl: 1.85, cd0: 0.040, clg: 0.65, vrd: 7 },
      '15': { cl: 1.98, cd0: 0.047, clg: 0.75, vrd: 6 },
      '20': { cl: 2.05, cd0: 0.052, clg: 0.80, vrd: 6 },
    },
    ldgConfs: ['30', '25'],
    ldg: { '30': { cl: 2.33, cd0: 0.080, ga: '20' }, '25': { cl: 2.22, cd0: 0.068, ga: '20' } },
    vmcg: 122, vmca: 130,
    autobrake: BOEING_AUTOBRAKE, abDefault: '3',
    tireSpeed: 204, tirePsi: 220, revFrac: 0.25,
    xwindTo: 38, xwindLdg: 38, tmaxFlexIsa: 55, flatIsa: 15, wingSpan: 64.8,
    crz: { cd0: 0.0190, k: 0.041, mdd: 0.86, mmo: 0.89, vmo: 330, mcrz: 0.84, ceil: 43100, clb: 0.90, clbM: 1.3, tsfc: 0.0540, lmc: 2000 },
    wb: {
      mac: 7.07, lemac: 32.00, dowCg: 25.0,
      zones: [{ id: 'A', seats: 8, arm: 9.0 }, { id: 'B', seats: 42, arm: 17.0 }, { id: 'C', seats: 120, arm: 31.5 }, { id: 'D', seats: 120, arm: 46.0 }, { id: 'E', seats: 60, arm: 57.0 }],
      holds: [{ id: 'FWD', max: 30600, arm: 21.0 }, { id: 'AFT', max: 24500, arm: 50.0 }, { id: 'BULK', max: 4000, arm: 57.0 }],
      ths: { type: 'units', a: 9.0, b: 0.17, min: 1, max: 9 },
      env: { fwdLow: 14, fwdHigh: 22, aftLow: 42, aftHigh: 36 },
    },
  },
  {
    id: 'B789', name: 'B787-9', engine: 'GEnx-1B74/75', maker: 'BOEING', nEng: 2,
    wt: { mtow: 254011, mtw: 254919, mlw: 192777, mzfw: 181437, dow: 130000, fuelCap: 101000, wingFuel: 46000 },
    thrust: 329.6, derates: BOEING_DERATES,
    S: 377.0, k: 0.028, cdGear: 0.014, cdOei: 0.003,
    toConfs: ['5', '10', '15', '20'],
    to: {
      '5': { cl: 1.78, cd0: 0.038, clg: 0.62, vrd: 7 },
      '10': { cl: 1.85, cd0: 0.042, clg: 0.68, vrd: 6 },
      '15': { cl: 1.91, cd0: 0.046, clg: 0.74, vrd: 6 },
      '20': { cl: 1.98, cd0: 0.050, clg: 0.80, vrd: 5 },
    },
    ldgConfs: ['30', '25'],
    ldg: { '30': { cl: 2.08, cd0: 0.078, ga: '20' }, '25': { cl: 1.98, cd0: 0.066, ga: '20' } },
    vmcg: 115, vmca: 122,
    autobrake: BOEING_AUTOBRAKE, abDefault: '3',
    tireSpeed: 204, tirePsi: 220, revFrac: 0.20,
    xwindTo: 40, xwindLdg: 40, tmaxFlexIsa: 55, flatIsa: 15, wingSpan: 60.1,
    crz: { cd0: 0.0175, k: 0.038, mdd: 0.87, mmo: 0.90, vmo: 350, mcrz: 0.85, ceil: 43100, clb: 0.92, clbM: 1.3, tsfc: 0.0510, lmc: 1500 },
    wb: {
      mac: 6.30, lemac: 26.50, dowCg: 26.0,
      zones: [{ id: 'A', seats: 28, arm: 9.5 }, { id: 'B', seats: 21, arm: 17.0 }, { id: 'C', seats: 120, arm: 27.5 }, { id: 'D', seats: 121, arm: 41.5 }],
      holds: [{ id: 'FWD', max: 21000, arm: 17.5 }, { id: 'AFT', max: 17500, arm: 40.5 }, { id: 'BULK', max: 2500, arm: 46.5 }],
      ths: { type: 'units', a: 8.6, b: 0.16, min: 1, max: 9 },
      env: { fwdLow: 15, fwdHigh: 22, aftLow: 40, aftHigh: 35 },
    },
  },
];

for (const ac of AIRCRAFT) ac.wb.envelopes = mkEnvelopes(ac.wt, ac.wb.env);

// Map ICAO type codes (e.g. from SimBrief) to the closest profile.
const ALIASES = {
  A19N: 'A20N', A20N: 'A20N', A320: 'A20N', A321: 'A20N', A21N: 'A20N',
  A332: 'A333', A333: 'A333', A338: 'A333', A339: 'A333',
  A359: 'A35K', A35K: 'A35K',
  B77W: 'B77W', B77L: 'B77W', B772: 'B77W', B773: 'B77W', B778: 'B77W', B779: 'B77W',
  B788: 'B789', B789: 'B789', B78X: 'B789',
};

export function listAircraft() { return AIRCRAFT; }

export function getAircraft(id) {
  return AIRCRAFT.find(a => a.id === id) || AIRCRAFT.find(a => a.id === ALIASES[id]) || AIRCRAFT[0];
}

export function aliasFor(icaoType) {
  return ALIASES[(icaoType || '').toUpperCase()] || null;
}

export const isBoeing = ac => ac.maker === 'BOEING';

// Takeoff stabiliser trim from CG. Airbus: + = UP / − = DN degrees.
// Boeing: trim units.
export function thsFromCg(ac, cg) {
  const t = ac.wb.ths;
  if (t.type === 'units') return Math.max(t.min, Math.min(t.max, t.a - t.b * cg));
  const v = (t.ref - cg) * t.k;
  return Math.max(-t.maxDn, Math.min(t.maxUp, v));
}

export function formatThs(ac, v) {
  if (v == null) return '—';
  if (ac.wb.ths.type === 'units') return v.toFixed(1);
  if (Math.abs(v) < 0.05) return '0.0';
  return (v > 0 ? 'UP' : 'DN') + Math.abs(v).toFixed(1);
}

export const thsLabel = ac => (ac.wb.ths.type === 'units' ? 'STAB TRIM' : 'THS');
export const confLabel = ac => (isBoeing(ac) ? 'FLAPS' : 'CONF');
