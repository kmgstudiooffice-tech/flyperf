// Aircraft database. Values are approximations of public data, tuned to give
// plausible numbers in a flight simulator. NOT certified data.
//
// Weights kg, thrust kN per engine, wing area m2, speeds kt (CAS),
// arms m from an arbitrary per-type datum, CG in % MAC.

const A32X_FAMILY_ENV = {
  // fractions of MTOW / limits in %MAC: [cg, weightFraction]
  fwdLow: 17, fwdHigh: 24, aftLow: 40, aftHigh: 36.5,
};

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

const A32X_AERO = {
  S: 122.6,
  k: 0.030,
  cdGear: 0.018,
  cdOei: 0.004,
  clGround: { '1+F': 0.75, '2': 0.85, '3': 0.95 },
  cd0: { '1+F': 0.060, '2': 0.065, '3': 0.071, 'LDG3': 0.085, 'FULL': 0.105 },
  vrDelta: { '1+F': 4, '2': 4, '3': 3 },
  autobrake: [{ id: 'LO', decel: 1.7 }, { id: 'MED', decel: 3.0 }],
  tireSpeed: 195,
  tirePsi: 200,
  revFrac: 0.30,
  xwindTo: 35, xwindLdg: 38,
  tmaxFlexIsa: 55,
  flatIsa: 15,
  wingSpan: 35.8,
};

const AIRCRAFT = [
  {
    id: 'A319', name: 'A319ceo', engine: 'CFM56-5B6', nEng: 2,
    wt: { mtow: 70000, mtw: 70400, mlw: 61000, mzfw: 57000, dow: 40800, fuelCap: 18728, wingFuel: 12253 },
    thrust: 104.5,
    clmax: { '1+F': 2.05, '2': 2.22, '3': 2.38, 'LDG3': 2.50, 'FULL': 2.75 },
    vmcg: 105, vmca: 109,
    ...A32X_AERO,
    wb: {
      mac: 4.1935, lemac: 16.20, dowCg: 26.5,
      zones: [{ id: '0A', seats: 48, arm: 10.2 }, { id: '0B', seats: 48, arm: 16.6 }, { id: '0C', seats: 48, arm: 23.0 }],
      holds: [{ id: 'CPT1', max: 2268, arm: 10.0 }, { id: 'CPT3', max: 1588, arm: 21.0 }, { id: 'CPT4', max: 1497, arm: 23.3 }, { id: 'CPT5', max: 1497, arm: 25.4 }],
      ths: { ref: 30, k: 0.18, maxUp: 4, maxDn: 3 },
      env: A32X_FAMILY_ENV,
    },
  },
  {
    id: 'A320', name: 'A320ceo', engine: 'CFM56-5B4', nEng: 2,
    wt: { mtow: 78000, mtw: 78400, mlw: 66000, mzfw: 62500, dow: 42600, fuelCap: 18728, wingFuel: 12253 },
    thrust: 120.1,
    clmax: { '1+F': 2.05, '2': 2.22, '3': 2.38, 'LDG3': 2.50, 'FULL': 2.75 },
    vmcg: 109, vmca: 113,
    ...A32X_AERO,
    wb: {
      mac: 4.1935, lemac: 17.80, dowCg: 26.0,
      zones: [{ id: '0A', seats: 60, arm: 11.7 }, { id: '0B', seats: 60, arm: 18.9 }, { id: '0C', seats: 60, arm: 26.2 }],
      holds: [{ id: 'CPT1', max: 3402, arm: 11.0 }, { id: 'CPT3', max: 2426, arm: 23.6 }, { id: 'CPT4', max: 2110, arm: 26.2 }, { id: 'CPT5', max: 1497, arm: 28.6 }],
      ths: { ref: 30, k: 0.18, maxUp: 4, maxDn: 3 },
      env: A32X_FAMILY_ENV,
    },
  },
  {
    id: 'A20N', name: 'A320neo', engine: 'LEAP-1A26', nEng: 2,
    wt: { mtow: 79000, mtw: 79400, mlw: 67400, mzfw: 64300, dow: 44000, fuelCap: 18728, wingFuel: 12253 },
    thrust: 120.6,
    clmax: { '1+F': 2.05, '2': 2.22, '3': 2.38, 'LDG3': 2.50, 'FULL': 2.75 },
    vmcg: 111, vmca: 115,
    ...A32X_AERO,
    cd0: { '1+F': 0.058, '2': 0.063, '3': 0.069, 'LDG3': 0.083, 'FULL': 0.103 },
    wb: {
      mac: 4.1935, lemac: 17.80, dowCg: 26.5,
      zones: [{ id: '0A', seats: 60, arm: 11.7 }, { id: '0B', seats: 60, arm: 18.9 }, { id: '0C', seats: 60, arm: 26.2 }],
      holds: [{ id: 'CPT1', max: 3402, arm: 11.0 }, { id: 'CPT3', max: 2426, arm: 23.6 }, { id: 'CPT4', max: 2110, arm: 26.2 }, { id: 'CPT5', max: 1497, arm: 28.6 }],
      ths: { ref: 30, k: 0.18, maxUp: 4, maxDn: 3 },
      env: A32X_FAMILY_ENV,
    },
  },
  {
    id: 'A321', name: 'A321ceo', engine: 'CFM56-5B3', nEng: 2,
    wt: { mtow: 93500, mtw: 93900, mlw: 77800, mzfw: 73800, dow: 48800, fuelCap: 18728, wingFuel: 12253 },
    thrust: 146.8,
    clmax: { '1+F': 2.15, '2': 2.38, '3': 2.55, 'LDG3': 2.70, 'FULL': 3.00 },
    vmcg: 117, vmca: 119,
    ...A32X_AERO,
    vrDelta: { '1+F': 5, '2': 4, '3': 4 },
    wb: {
      mac: 4.1935, lemac: 20.30, dowCg: 25.0,
      zones: [{ id: '0A', seats: 54, arm: 10.8 }, { id: '0B', seats: 60, arm: 17.5 }, { id: '0C', seats: 60, arm: 24.6 }, { id: '0D', seats: 46, arm: 31.2 }],
      holds: [{ id: 'CPT1', max: 5670, arm: 12.5 }, { id: 'CPT3', max: 3021, arm: 27.0 }, { id: 'CPT4', max: 2516, arm: 30.0 }, { id: 'CPT5', max: 1497, arm: 32.4 }],
      ths: { ref: 30, k: 0.18, maxUp: 4, maxDn: 3 },
      env: { fwdLow: 17, fwdHigh: 23, aftLow: 39, aftHigh: 35.5 },
    },
  },
  {
    id: 'A21N', name: 'A321neo', engine: 'LEAP-1A32', nEng: 2,
    wt: { mtow: 97000, mtw: 97400, mlw: 79200, mzfw: 75600, dow: 50800, fuelCap: 18728, wingFuel: 12253 },
    thrust: 143.1,
    clmax: { '1+F': 2.15, '2': 2.38, '3': 2.55, 'LDG3': 2.70, 'FULL': 3.00 },
    vmcg: 118, vmca: 121,
    ...A32X_AERO,
    cd0: { '1+F': 0.058, '2': 0.063, '3': 0.069, 'LDG3': 0.083, 'FULL': 0.103 },
    vrDelta: { '1+F': 5, '2': 4, '3': 4 },
    wb: {
      mac: 4.1935, lemac: 20.30, dowCg: 25.0,
      zones: [{ id: '0A', seats: 54, arm: 10.8 }, { id: '0B', seats: 60, arm: 17.5 }, { id: '0C', seats: 60, arm: 24.6 }, { id: '0D', seats: 46, arm: 31.2 }],
      holds: [{ id: 'CPT1', max: 5670, arm: 12.5 }, { id: 'CPT3', max: 3021, arm: 27.0 }, { id: 'CPT4', max: 2516, arm: 30.0 }, { id: 'CPT5', max: 1497, arm: 32.4 }],
      ths: { ref: 30, k: 0.18, maxUp: 4, maxDn: 3 },
      env: { fwdLow: 17, fwdHigh: 23, aftLow: 39, aftHigh: 35.5 },
    },
  },
  {
    id: 'A333', name: 'A330-300', engine: 'Trent 772B', nEng: 2,
    wt: { mtow: 242000, mtw: 242900, mlw: 187000, mzfw: 175000, dow: 126000, fuelCap: 109185, wingFuel: 76000 },
    thrust: 316.3,
    clmax: { '1+F': 1.90, '2': 2.05, '3': 2.15, 'LDG3': 2.30, 'FULL': 2.50 },
    vmcg: 122, vmca: 128,
    S: 361.6, k: 0.028, cdGear: 0.015, cdOei: 0.003,
    clGround: { '1+F': 0.70, '2': 0.78, '3': 0.85 },
    cd0: { '1+F': 0.040, '2': 0.0445, '3': 0.048, 'LDG3': 0.072, 'FULL': 0.090 },
    vrDelta: { '1+F': 5, '2': 5, '3': 4 },
    autobrake: [{ id: 'LO', decel: 1.7 }, { id: 'MED', decel: 3.0 }],
    tireSpeed: 204, tirePsi: 205, revFrac: 0.25,
    xwindTo: 32, xwindLdg: 34, tmaxFlexIsa: 55, flatIsa: 15, wingSpan: 60.3,
    wb: {
      mac: 7.2638, lemac: 25.00, dowCg: 25.5,
      zones: [{ id: '0A', seats: 36, arm: 13.0 }, { id: '0B', seats: 80, arm: 22.5 }, { id: '0C', seats: 90, arm: 33.0 }, { id: '0D', seats: 80, arm: 43.0 }],
      holds: [{ id: 'FWD', max: 22861, arm: 16.5 }, { id: 'AFT', max: 18507, arm: 40.5 }, { id: 'BULK', max: 3468, arm: 46.5 }],
      ths: { ref: 29, k: 0.20, maxUp: 4, maxDn: 3 },
      env: { fwdLow: 18, fwdHigh: 26, aftLow: 40, aftHigh: 37 },
    },
  },
  {
    id: 'A359', name: 'A350-900', engine: 'Trent XWB-84', nEng: 2,
    wt: { mtow: 283000, mtw: 284000, mlw: 207000, mzfw: 195700, dow: 142000, fuelCap: 110520, wingFuel: 80000 },
    thrust: 374.5,
    clmax: { '1+F': 1.80, '2': 1.95, '3': 2.05, 'LDG3': 2.10, 'FULL': 2.25 },
    vmcg: 120, vmca: 125,
    S: 442.0, k: 0.028, cdGear: 0.014, cdOei: 0.003,
    clGround: { '1+F': 0.65, '2': 0.72, '3': 0.80 },
    cd0: { '1+F': 0.040, '2': 0.045, '3': 0.050, 'LDG3': 0.066, 'FULL': 0.082 },
    vrDelta: { '1+F': 5, '2': 5, '3': 4 },
    autobrake: [{ id: 'LO', decel: 1.7 }, { id: '2', decel: 2.0 }, { id: '3', decel: 3.0 }, { id: '4', decel: 3.5 }, { id: 'HI', decel: 5.0 }],
    tireSpeed: 204, tirePsi: 210, revFrac: 0.22,
    xwindTo: 35, xwindLdg: 40, tmaxFlexIsa: 55, flatIsa: 15, wingSpan: 64.8,
    wb: {
      mac: 8.00, lemac: 28.20, dowCg: 26.0,
      zones: [{ id: '0A', seats: 42, arm: 14.0 }, { id: '0B', seats: 100, arm: 25.5 }, { id: '0C', seats: 100, arm: 38.0 }, { id: '0D', seats: 83, arm: 50.0 }],
      holds: [{ id: 'FWD', max: 25000, arm: 19.5 }, { id: 'AFT', max: 20000, arm: 46.0 }, { id: 'BULK', max: 2500, arm: 52.0 }],
      ths: { ref: 29, k: 0.20, maxUp: 4, maxDn: 3 },
      env: { fwdLow: 19, fwdHigh: 25.5, aftLow: 39, aftHigh: 36 },
    },
  },
];

for (const ac of AIRCRAFT) ac.wb.envelopes = mkEnvelopes(ac.wt, ac.wb.env);

// Map common ICAO type codes (e.g. from SimBrief) to our profiles.
const ALIASES = {
  A319: 'A319', A19N: 'A319', A320: 'A320', A20N: 'A20N', A321: 'A321', A21N: 'A21N',
  A332: 'A333', A333: 'A333', A338: 'A333', A339: 'A333', A359: 'A359', A35K: 'A359',
};

export const TAKEOFF_CONFS = ['1+F', '2', '3'];
export const LANDING_CONFS = ['FULL', '3'];

export function listAircraft() { return AIRCRAFT; }

export function getAircraft(id) {
  return AIRCRAFT.find(a => a.id === id) || AIRCRAFT.find(a => a.id === ALIASES[id]) || AIRCRAFT[2];
}

export function aliasFor(icaoType) {
  return ALIASES[(icaoType || '').toUpperCase()] || null;
}

// Stabiliser trim from takeoff CG. Positive = UP (nose up).
export function thsFromCg(ac, cg) {
  const t = ac.wb.ths;
  const v = (t.ref - cg) * t.k;
  return Math.max(-t.maxDn, Math.min(t.maxUp, v));
}

export function formatThs(v) {
  if (Math.abs(v) < 0.05) return '0.0';
  return (v > 0 ? 'UP ' : 'DN ') + Math.abs(v).toFixed(1);
}
