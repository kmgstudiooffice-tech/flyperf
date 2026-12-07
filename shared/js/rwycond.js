// Runway surface conditions, runway condition codes (RWYCC, ICAO GRF) and
// simplified braking / contaminant drag models.

export const CONTAMINANTS = [
  { id: 'DRY', label: 'DRY', depth: false },
  { id: 'WET', label: 'WET', depth: false },
  { id: 'SLIPPERY', label: 'SLIPPERY WET', depth: false },
  { id: 'WATER', label: 'STANDING WATER', depth: true, maxTo: 15, dens: 1.0 },
  { id: 'SLUSH', label: 'SLUSH', depth: true, maxTo: 15, dens: 0.85 },
  { id: 'WETSNOW', label: 'WET SNOW', depth: true, maxTo: 25, dens: 0.5 },
  { id: 'DRYSNOW', label: 'DRY SNOW', depth: true, maxTo: 100, dens: 0.2 },
  { id: 'COMPACT', label: 'COMPACTED SNOW', depth: false },
  { id: 'ICE', label: 'ICE', depth: false },
];

export function contaminant(id) {
  return CONTAMINANTS.find(c => c.id === id) || CONTAMINANTS[0];
}

export function rwycc(id, depthMm = 0, oat = 15) {
  switch (id) {
    case 'DRY': return 6;
    case 'WET': return 5;
    case 'SLIPPERY': return 3;
    case 'WATER':
    case 'SLUSH': return depthMm > 3 ? 2 : 5;
    case 'WETSNOW':
    case 'DRYSNOW': return depthMm > 3 ? 3 : 5;
    case 'COMPACT': return oat <= -15 ? 4 : 3;
    case 'ICE': return 1;
    default: return 6;
  }
}

export const RWYCC_TEXT = {
  6: 'DRY', 5: 'GOOD', 4: 'GOOD TO MEDIUM', 3: 'MEDIUM', 2: 'MEDIUM TO POOR', 1: 'POOR', 0: 'NIL',
};

// Max crosswind (kt) by RWYCC, capped by the aircraft's demonstrated value.
export function maxCrosswind(code, demonstrated) {
  const t = { 6: demonstrated, 5: demonstrated, 4: 29, 3: 25, 2: 20, 1: 15, 0: 0 };
  return Math.min(demonstrated, t[code] ?? 0);
}

// Effective wheel-braking friction coefficient at ground speed vKt.
export function brakingMu(cond, vKt, tirePsi = 200) {
  const vp = 9 * Math.sqrt(tirePsi); // dynamic hydroplaning speed
  const x = vKt / 100;
  const wet = Math.max(0.08, (-0.035 * x ** 3 + 0.306 * x ** 2 - 0.851 * x + 0.883) * 0.8);
  switch (cond.code) {
    case 6: return 0.46 - 0.0006 * vKt;
    case 5: return wet;
    case 4: return 0.20;
    case 3: return cond.id === 'SLIPPERY' ? Math.min(wet, 0.16) : 0.15;
    case 2: return vKt > vp ? 0.04 : 0.08;
    case 1: return 0.05;
    default: return 0.03;
  }
}

// Additional retarding acceleration (m/s2) from fluid contaminant
// displacement / impingement drag, at ground speed vKt.
export function contaminantDecel(cond, vKt, tirePsi = 200) {
  const c = contaminant(cond.id);
  if (!c.depth || !cond.depthMm) return 0;
  const vp = 9 * Math.sqrt(tirePsi);
  const v = Math.min(vKt, vp);
  let a = 0.045 * cond.depthMm * c.dens * (v / 100) ** 2;
  if (vKt > vp) a *= (vp / vKt) ** 2;
  return a;
}

export function makeCond(id, depthMm, oat) {
  const c = contaminant(id);
  const d = c.depth ? Math.max(0, depthMm || 0) : 0;
  return { id: c.id, label: c.label, depthMm: d, maxTo: c.maxTo, code: rwycc(c.id, d, oat), contaminated: !['DRY', 'WET'].includes(c.id) && !(c.depth && d <= 3) };
}
