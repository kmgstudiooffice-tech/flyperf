// Shared "current flight" record, synchronised between the modules.
//
// Every module mirrors the fields it uses into one record (localStorage key
// 'flyperf.flight'). Each field carries its own timestamp, so a module only
// pulls fields that changed since it last synced and never overwrites
// unrelated local edits.
//
// Where modules share storage (browser tabs, or the all-in-one FlyPerf home
// screen app) sync is automatic and live. Separately installed iPad home
// screen apps have isolated storage on iOS; they sync through SimBrief (the
// same OFP is loaded into every module) or a copy / paste SYNC code.

import { settings, toast } from './ui.js';
import { fetchOfp } from './simbrief.js';

const KEY = 'flyperf.flight';
export const SRC_NAMES = { takeoff: 'TO PERF', landing: 'LDG PERF', wb: 'W&B', loadsheet: 'LOADSHEET', inflight: 'IN-FLIGHT', simbrief: 'SIMBRIEF', code: 'SYNC CODE' };

// Canonical record fields
export const FIELDS = [
  'ac', 'flight', 'from', 'to', 'reg', 'date', 'crew',
  'depRwy', 'arrRwy', 'depMetar', 'arrMetar',
  'zfw', 'zfwCg', 'tow', 'towCg', 'lw', 'lwCg',
  'dow', 'dowCg', 'paxWt', 'pax', 'paxTotal', 'cargo', 'cargoTotal', 'block', 'taxi', 'trip',
  'crzFl', 'dist', 'wind', 'isaDev', 'ofpId',
];

function read() {
  try { const r = JSON.parse(localStorage.getItem(KEY) || '{}'); return r && typeof r === 'object' ? r : {}; } catch { return {}; }
}
let rec = read();
if (!rec._ft) rec._ft = {};
const subs = new Set();

function save() { try { localStorage.setItem(KEY, JSON.stringify(rec)); } catch { /* quota */ } }
function emit() { for (const fn of subs) fn(rec); }

export const getFlight = () => rec;
export const onFlight = fn => { subs.add(fn); return () => subs.delete(fn); };
export const lastUpdate = () => ({ t: rec._t || 0, src: rec._src || '' });

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
let tick = 0;
const now = () => { const t = Math.max(Date.now(), tick + 1); tick = t; return t; };

// Write fields into the record. undefined values are ignored; null clears.
// Returns the list of keys that actually changed.
export function publish(patch, src, { t } = {}) {
  rec = read(); if (!rec._ft) rec._ft = {};
  const ts = t || now();
  const changed = [];
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || !FIELDS.includes(k)) continue;
    if (same(rec[k], v)) continue;
    rec[k] = v; rec._ft[k] = ts; changed.push(k);
  }
  if (changed.length) { rec._t = ts; rec._src = src; save(); emit(); }
  return changed;
}

// Merge a whole record (from a SYNC code): newer fields win.
export function mergeRecord(other, src = 'code', force = false) {
  rec = read(); if (!rec._ft) rec._ft = {};
  const ft = other._ft || {};
  const ts = now();
  let n = 0;
  for (const k of FIELDS) {
    if (!(k in other)) continue;
    const t = ft[k] || other._t || 0;
    if (!force && t <= (rec._ft[k] || 0)) continue;
    if (same(rec[k], other[k])) continue;
    rec[k] = other[k]; rec._ft[k] = force ? ts : Math.max(t, (rec._ft[k] || 0) + 1); n++;
  }
  if (n) { rec._t = Math.max(...Object.values(rec._ft)); rec._src = other._src || src; save(); emit(); }
  return n;
}

export function clearFlight(src) {
  rec = { _ft: {} };
  for (const k of FIELDS) { rec[k] = null; rec._ft[k] = now(); }
  rec._t = now(); rec._src = src; save(); emit();
}

// Other tabs / pages of the same storage
if (typeof window !== 'undefined') {
  window.addEventListener('storage', e => { if (e.key === KEY) { rec = read(); if (!rec._ft) rec._ft = {}; emit(); } });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const r = read();
    if ((r._t || 0) !== (rec._t || 0)) { rec = r; if (!rec._ft) rec._ft = {}; emit(); }
  });
}

// ---------------------------------------------------------------- module binding
// bindApp({ src, store, pull(changed:Set, rec) → { patch, after() }, push(state) → record patch,
//           watch: [local keys] (optional), onAircraft() })
export function bindApp({ src, store, pull, push, watch, onAircraft }) {
  const lsKey = `flyperf.sync.${src}`;
  let last = Number(localStorage.getItem(lsKey) || 0);
  let pulling = false;
  let timer = null;
  const setLast = t => { last = t; try { localStorage.setItem(lsKey, String(t)); } catch { /* */ } };

  function check(announce = true) {
    const ft = rec._ft || {};
    const changed = new Set(Object.keys(ft).filter(k => ft[k] > last));
    if (!changed.size) return false;
    const maxT = Math.max(...[...changed].map(k => ft[k]));
    pulling = true;
    let applied = false;
    try {
      if (changed.has('ac') && rec.ac && rec.ac !== settings.get('aircraft')) {
        settings.set('aircraft', rec.ac); applied = true;
        onAircraft && onAircraft();
      }
      const res = pull(changed, rec) || {};
      const patch = Object.fromEntries(Object.entries(res.patch || {}).filter(([k, v]) => v !== undefined && !same(store.get(k), v)));
      if (Object.keys(patch).length) { store.patch(patch); applied = true; }
      if (res.after) { res.after(); applied = applied || !!res.applied; }
      if (res.applied) applied = true;
    } finally { pulling = false; }
    setLast(maxT);
    if (applied && announce && rec._src !== src) toast(`SYNCED FROM ${SRC_NAMES[rec._src] || rec._src}`, 'info', 2200);
    return applied;
  }

  function doPush() {
    timer = null;
    check(true); // take newer data first
    const p = push(store.state) || {};
    const clean = Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    const changed = publish(clean, src);
    if (changed.length) setLast(rec._t);
  }
  const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(doPush, 350); };

  store.on(keys => {
    if (pulling) { schedule(); return; } // derived values may change after a pull
    if (!watch || keys.some(k => watch.includes(k))) schedule();
  });
  settings.on(keys => {
    if (!keys || !keys.includes('aircraft') || pulling) return;
    check(false);
    if (publish({ ac: settings.get('aircraft') }, src).length) setLast(rec._t);
  });
  onFlight(() => check(true));

  // first run: adopt existing flight data quietly
  setTimeout(() => check(false), 0);
  return { check, pushNow: doPush };
}

// ---------------------------------------------------------------- SimBrief
export function ofpToRecord(o) {
  return {
    ac: o.aircraft || undefined, flight: o.flight || undefined, from: o.origin || undefined, to: o.dest || undefined,
    reg: o.reg || undefined, date: o.date || undefined, crew: o.crew || undefined,
    depRwy: o.originRwy || undefined, arrRwy: o.destRwy || undefined, depMetar: o.origMetar || undefined, arrMetar: o.destMetar || undefined,
    zfw: o.zfw ?? undefined, tow: o.tow ?? undefined, lw: o.ldw ?? undefined, zfwCg: null, towCg: null, lwCg: null,
    dow: o.oew ?? undefined, paxWt: o.paxWt ?? undefined,
    paxTotal: o.pax ?? undefined, pax: o.pax != null ? null : undefined,
    cargoTotal: o.cargo ?? undefined, cargo: o.cargo != null ? null : undefined,
    block: o.block ?? undefined, taxi: o.taxi ?? undefined, trip: o.trip ?? undefined,
    crzFl: o.crzFl ?? undefined, dist: (o.gcDist || o.airDist) ?? undefined, wind: o.avgWind ?? undefined, isaDev: o.isaDev ?? undefined,
    ofpId: o.ofpId || undefined,
  };
}

export async function loadSimbrief({ quiet = false, onlyNew = false } = {}) {
  const user = settings.get('simbriefUser');
  if (!user) { if (!quiet) toast('SETTINGS で SIMBRIEF USER を設定してください', 'warn', 3500); return false; }
  if (!quiet) toast('LOADING SIMBRIEF OFP…');
  try {
    const ofp = await fetchOfp(user);
    if (onlyNew && ofp.ofpId && ofp.ofpId === rec.ofpId) return false;
    const r = ofpToRecord(ofp);
    publish(r, 'simbrief');
    toast(`SIMBRIEF OFP ${ofp.flight || ''} ${ofp.origin}-${ofp.dest} LOADED`, 'ok', 3000);
    return true;
  } catch (e) {
    if (!quiet) toast(String(e.message || e).toUpperCase(), 'err', 4000);
    return false;
  }
}

// Fetch the latest OFP automatically when the app opens / comes to the front.
let lastAuto = 0;
export function autoSimbrief() {
  const run = () => {
    if (!settings.get('simbriefAuto') || !settings.get('simbriefUser') || !navigator.onLine) return;
    if (Date.now() - lastAuto < 120000) return;
    lastAuto = Date.now();
    loadSimbrief({ quiet: true, onlyNew: true });
  };
  setTimeout(run, 800);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') run(); });
}

// ---------------------------------------------------------------- SYNC codes
const PREFIX = 'FLYPERF:';
export function syncCode() {
  const r = read();
  return PREFIX + JSON.stringify({ v: 2, rec: r });
}

// Accepts v2 codes (whole record) and v1 codes (W&B transfer).
export function importCode(text, force = false) {
  if (!text) return -1;
  const i = text.indexOf(PREFIX);
  if (i < 0) return -1;
  let d;
  try { d = JSON.parse(text.slice(i + PREFIX.length).trim()); } catch { return -1; }
  if (d.v === 2 && d.rec) return mergeRecord(d.rec, 'code', force);
  // v1
  const l = d.load || {};
  const p = {
    ac: d.ac, flight: d.flight, from: d.from, to: d.to, tow: d.tow, towCg: d.towCg, zfw: d.zfw, zfwCg: d.zfwCg, lw: d.lw, lwCg: d.lwCg,
    dow: l.dow, dowCg: l.dowCg, paxWt: l.paxWt, pax: l.pax, cargo: l.cargo, block: l.block, taxi: l.taxi, trip: l.trip,
  };
  if (l.pax) p.paxTotal = Object.values(l.pax).reduce((a, b) => a + b, 0);
  if (l.cargo) p.cargoTotal = Object.values(l.cargo).reduce((a, b) => a + b, 0);
  return publish(p, d.src === 'LOADSHEET' ? 'loadsheet' : 'wb').length;
}

// ---------------------------------------------------------------- helpers for adapters
export const has = (changed, ...keys) => keys.some(k => changed.has(k));
export const r1 = v => (v == null ? undefined : Math.round(v * 10) / 10);
export const r0 = v => (v == null ? undefined : Math.round(v));
