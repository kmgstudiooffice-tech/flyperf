// Atmosphere, unit conversion and wind helpers. Internal units:
// weight kg, distance m, altitude ft, temperature degC, pressure hPa, speed kt.

export const G = 9.80665;
export const RHO0 = 1.225;
export const KT = 0.514444; // m/s per kt
export const FT = 0.3048;
export const LB = 0.45359237;
export const INHG = 33.8638866667;

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const round = (v, d = 0) => { const f = 10 ** d; return Math.round(v * f) / f; };

export function isaTemp(paFt) {
  return 15 - 1.98 * paFt / 1000;
}

// Pressure altitude of a field from its elevation and QNH.
export function pressureAltitude(elevFt, qnhHpa) {
  const hM = elevFt * FT;
  const p = qnhHpa * Math.pow(1 - 0.0065 * hM / 288.15, 5.25588);
  return 145366.45 * (1 - Math.pow(p / 1013.25, 0.190284));
}

export function delta(paFt) {
  return Math.pow(1 - 6.8756e-6 * paFt, 5.2559);
}

export function sigma(paFt, oat) {
  return delta(paFt) * 288.15 / (oat + 273.15);
}

export function windComponents(windDir, windSpd, rwyHdg) {
  const a = (windDir - rwyHdg) * Math.PI / 180;
  return { head: windSpd * Math.cos(a), cross: windSpd * Math.sin(a) };
}

// Regulatory wind factoring: 50 % of headwind, 150 % of tailwind.
export function factoredWind(head) {
  return head >= 0 ? head * 0.5 : head * 1.5;
}

export const conv = {
  wt: { kg: v => v, lb: v => v / LB },
  wtIn: { kg: v => v, lb: v => v * LB },
  dist: { m: v => v, ft: v => v / FT },
  distIn: { m: v => v, ft: v => v * FT },
  press: { hPa: v => v, inHg: v => v / INHG },
  pressIn: { hPa: v => v, inHg: v => v * INHG },
};
