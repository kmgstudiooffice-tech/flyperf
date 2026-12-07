// LOADSHEET — editions, last-minute changes (LMC) and acknowledgement.
import { h, $, settings, Store, Form, toast, modal, registerSW, installHint, copyText, fmtU, unitLabel, openKeypad, toDisplay, fromDisplay } from '../shared/js/ui.js';
import { mountShell, currentAircraft, openSync } from '../shared/js/shell.js';
import { bindApp, r0, r1, SRC_NAMES } from '../shared/js/flight.js';
import { distributePax, distributeCargo } from '../shared/js/wb.js';
import { computeLoadsheet, loadsheetDoc, applyLmcs, lmcWeight } from '../shared/js/loadsheet.js';
import { thsLabel } from '../shared/js/aircraft.js';

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const today = () => { const d = new Date(); return `${String(d.getUTCDate()).padStart(2, '0')}${MON[d.getUTCMonth()]}${String(d.getUTCFullYear()).slice(2)}`; };
const utcNow = () => { const d = new Date(); return `${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}Z`; };

const store = new Store('flyperf.ls', {
  flight: '', from: '', to: '', reg: '', date: '', time: '', crew: '2/4',
  dow: null, dowCg: null, paxWt: null, paxTotal: null, cargoTotal: null, paxZones: {}, cargoHolds: {},
  blockFuel: null, taxiFuel: 200, tripFuel: null,
  lmcs: [], edition: 1, status: 'PRELIM', ack: null,
});

const resultsEl = $('#results');
const btnMain = $('#btn-compute');
let form = null;
let lastLs = null;

const Wt = v => fmtU('wt', v);
const wu = () => unitLabel('wt');
const kv = (k, v) => h('div', {}, h('span', {}, k), h('b', {}, v));
const isFinal = () => store.get('status') === 'FINAL';

// keep zone / hold distributions consistent with the current aircraft and totals
function normalizeLoad() {
  const ac = currentAircraft();
  const st = store.state;
  const zonesOk = ac.wb.zones.every(z => z.id in (st.paxZones || {})) && Object.keys(st.paxZones || {}).length === ac.wb.zones.length;
  const holdsOk = ac.wb.holds.every(x => x.id in (st.cargoHolds || {})) && Object.keys(st.cargoHolds || {}).length === ac.wb.holds.length;
  const p = {};
  if (!zonesOk) p.paxZones = distributePax(ac, st.paxTotal || 0);
  if (!holdsOk) p.cargoHolds = distributeCargo(ac, st.cargoTotal || 0);
  if (Object.keys(p).length) store.patch(p, true);
}

function baseInput() {
  const st = store.state;
  return {
    dow: st.dow ?? undefined, dowCg: st.dowCg ?? undefined, paxWt: st.paxWt ?? settings.get('paxWt') ?? 84,
    pax: { ...st.paxZones }, cargo: { ...st.cargoHolds },
    blockFuel: st.blockFuel || 0, taxiFuel: st.taxiFuel || 0, tripFuel: st.tripFuel || 0,
  };
}

// ---------------------------------------------------------------- form
function schema(ac) {
  const seats = ac.wb.zones.reduce((s, z) => s + z.seats, 0);
  const holdMax = ac.wb.holds.reduce((s, x) => s + x.max, 0);
  const final = isFinal();
  const panels = [
    {
      title: 'FLIGHT', id: 'flight',
      fields: [
        { type: 'text', key: 'flight', label: 'FLIGHT', upper: true, maxlength: 8, placeholder: 'FLT NO' },
        { type: 'text', key: 'reg', label: 'A/C REG', upper: true, maxlength: 8, placeholder: 'REG' },
        { type: 'text', key: 'from', label: 'FROM', upper: true, maxlength: 4, placeholder: 'ICAO' },
        { type: 'text', key: 'to', label: 'TO', upper: true, maxlength: 4, placeholder: 'ICAO' },
        { type: 'text', key: 'date', label: 'DATE', upper: true, maxlength: 7, placeholder: today() },
        { type: 'text', key: 'time', label: 'STD (UTC)', upper: true, maxlength: 5, placeholder: 'HHMM' },
        { type: 'text', key: 'crew', label: 'CREW', upper: true, maxlength: 7, placeholder: '2/4' },
      ],
    },
  ];
  if (!final) {
    panels.push({
      title: 'LOAD', id: 'load',
      fields: [
        { type: 'num', key: 'dow', label: 'DOW', kind: 'wt', min: Math.round(ac.wt.dow * 0.8), max: Math.round(ac.wt.dow * 1.2), optional: true },
        { type: 'num', key: 'dowCg', label: 'DOI / DOW CG', unit: '%MAC', dec: 1, min: 10, max: 45, optional: true },
        { type: 'num', key: 'paxTotal', label: `PAX (MAX ${seats})`, unit: 'PAX', min: 0, max: seats, onChange: (v, f) => f.patch({ paxZones: distributePax(ac, v || 0) }) },
        { type: 'num', key: 'paxWt', label: 'PAX WEIGHT', kind: 'wt', min: 50, max: 130, optional: true },
        { type: 'num', key: 'cargoTotal', label: 'CARGO / BAG', kind: 'wt', min: 0, max: holdMax, onChange: (v, f) => f.patch({ cargoHolds: distributeCargo(ac, v || 0) }) },
        { type: 'info', key: 'dist', label: 'DISTRIBUTION', wide: true, render: st => `${ac.wb.zones.map(z => `${z.id}/${st.paxZones?.[z.id] ?? 0}`).join(' ')}<br><span class="muted">${ac.wb.holds.map(x => `${x.id}/${Wt(st.cargoHolds?.[x.id] ?? 0)}`).join(' ')}</span>` },
        { type: 'num', key: 'blockFuel', label: 'BLOCK FUEL', kind: 'wt', min: 0, max: ac.wt.fuelCap },
        { type: 'num', key: 'taxiFuel', label: 'TAXI FUEL', kind: 'wt', min: 0, max: 3000 },
        { type: 'num', key: 'tripFuel', label: 'TRIP FUEL', kind: 'wt', min: 0, max: ac.wt.fuelCap },
      ],
    });
  } else {
    panels.push({
      title: `LOAD · EDITION ${store.get('edition')} FINAL`, id: 'load',
      head: () => h('button', { class: 'btn small', onclick: revise }, 'REVISE'),
      fields: [
        { type: 'info', key: 'locked', label: '', full: true, render: () => '<span class="muted">FINAL ISSUED — LOAD IS LOCKED. ENTER CHANGES AS LMC BELOW, OR REVISE FOR A NEW EDITION.</span>' },
      ],
    });
    panels.push({
      title: `LAST MINUTE CHANGES (LIMIT ${Wt(ac.crz?.lmc ?? 500)} ${wu()})`, id: 'lmc',
      head: () => h('div', { style: { display: 'flex', gap: '6px' } },
        h('button', { class: 'btn small', onclick: () => addLmc('PAX') }, '+ PAX'),
        h('button', { class: 'btn small', onclick: () => addLmc('CARGO') }, '+ CARGO'),
        h('button', { class: 'btn small', onclick: () => addLmc('FUEL') }, '+ FUEL')),
      fields: [{ type: 'custom', key: 'lmcs', full: true, render: el => { el._list = h('div', { class: 'lmc-list' }); el.append(el._list); }, update: el => drawLmcs(el._list) }],
    });
  }
  return panels;
}

function drawLmcs(list) {
  const ac = currentAircraft();
  const lmcs = store.get('lmcs') || [];
  const paxWt = baseInput().paxWt;
  list.innerHTML = '';
  if (!lmcs.length) { list.append(h('div', { class: 'muted lmc-empty' }, 'NO LMC — USE + PAX / + CARGO / + FUEL')); return; }
  lmcs.forEach((l, i) => {
    const opts = l.type === 'PAX' ? ac.wb.zones.map(z => z.id) : l.type === 'CARGO' ? ac.wb.holds.map(x => x.id) : [];
    const sel = opts.length ? h('select', { onchange: e => updLmc(i, { where: e.target.value }) }, opts.map(o => h('option', { value: o }, o))) : h('span', { class: 'muted' }, 'BLOCK');
    if (opts.length) sel.value = l.where;
    const kind = l.type === 'PAX' ? null : 'wt';
    const dv = l.delta == null ? '---' : (l.delta > 0 ? '+' : '') + (kind ? Wt(l.delta) : l.delta);
    const btn = h('button', { class: 'num-input', type: 'button' }, h('span', { class: 'val' }, dv), h('span', { class: 'unit' }, kind ? wu() : 'PAX'));
    btn.addEventListener('click', () => openKeypad(btn, {
      label: `LMC ${l.type} (+/−)`, value: l.delta == null ? null : (kind ? toDisplay(kind, l.delta) : l.delta), dec: 0, neg: true,
      min: kind ? -Math.round(toDisplay('wt', 50000)) : -400, max: kind ? Math.round(toDisplay('wt', 50000)) : 400, unit: kind ? wu() : 'PAX',
      onDone: v => updLmc(i, { delta: kind ? Math.round(fromDisplay(kind, v)) : Math.round(v) }),
    }));
    const w = lmcWeight(l, paxWt);
    list.append(h('div', { class: 'lmc-row' },
      h('b', {}, l.type), sel, btn,
      h('span', { class: 'lmc-w' }, `${w >= 0 ? '+' : '−'}${Wt(Math.abs(w))} ${wu()}`),
      h('button', { class: 'icon-btn', 'aria-label': 'Delete', onclick: () => delLmc(i) }, '✕')));
  });
}

function addLmc(type) {
  const ac = currentAircraft();
  const where = type === 'PAX' ? ac.wb.zones[0].id : type === 'CARGO' ? ac.wb.holds[0].id : '';
  setLmcs([...(store.get('lmcs') || []), { type, where, delta: null }]);
  // open keypad on the new row
  setTimeout(() => { const rows = document.querySelectorAll('.lmc-row .num-input'); rows[rows.length - 1]?.click(); }, 30);
}
function updLmc(i, p) { const a = [...store.get('lmcs')]; a[i] = { ...a[i], ...p }; setLmcs(a); }
function delLmc(i) { const a = [...store.get('lmcs')]; a.splice(i, 1); setLmcs(a); }
function setLmcs(a) {
  const p = { lmcs: a };
  if (store.get('ack')) { p.ack = null; toast('LMC CHANGED — RE-ACKNOWLEDGEMENT REQUIRED', 'warn'); }
  store.patch(p);
  recompute();
}

function buildForm() {
  normalizeLoad();
  if (form) form.destroy();
  form = new Form($('#form'), store, schema(currentAircraft()), { onChange: () => recompute() });
  updateMainButton();
}

// ---------------------------------------------------------------- workflow
function updateMainButton() {
  const st = store.state;
  btnMain.textContent = st.status !== 'FINAL' ? 'ISSUE FINAL' : st.ack ? '⇅ SYNC' : 'ACKNOWLEDGE';
}

function issueFinal() {
  const ls = lastLs;
  if (!ls) return;
  if (!store.get('paxTotal') && !store.get('cargoTotal') && !store.get('blockFuel')) { toast('ENTER LOAD OR IMPORT FROM W&B FIRST', 'err'); return; }
  if (!ls.before.ok) { toast('LOADSHEET OUTSIDE LIMITS — CORRECT LOAD FIRST', 'err', 3500); return; }
  store.patch({ status: 'FINAL', lmcs: [], ack: null, date: store.get('date') || today() });
  buildForm(); recompute();
  toast(`LOADSHEET EDITION ${store.get('edition')} FINAL ISSUED`, 'ok');
}

function revise() {
  if (!confirm('REVISE LOAD? A NEW EDITION WILL BE PREPARED (LMC ARE INCORPORATED).')) return;
  incorporate(false);
}

// Fold the LMC into the base load and open a new edition.
function incorporate(final = true) {
  const ac = currentAircraft();
  const nb = applyLmcs(ac, baseInput(), store.get('lmcs'));
  store.patch({
    paxZones: nb.pax, cargoHolds: nb.cargo, blockFuel: nb.blockFuel,
    paxTotal: Object.values(nb.pax).reduce((a, b) => a + b, 0), cargoTotal: Object.values(nb.cargo).reduce((a, b) => a + b, 0),
    lmcs: [], ack: null, edition: (store.get('edition') || 1) + 1, status: final ? 'FINAL' : 'PRELIM',
  });
  buildForm(); recompute();
  toast(`EDITION ${store.get('edition')} ${final ? 'FINAL ISSUED' : 'PRELIMINARY'}`, 'ok');
}

function acknowledge() {
  const ls = lastLs;
  if (ls.exceeded) { toast('LMC LIMIT EXCEEDED — ISSUE NEW EDITION', 'err', 3500); return; }
  if (!ls.after.ok) { toast('LOADSHEET OUTSIDE LIMITS', 'err'); return; }
  if ((store.get('lmcs') || []).some(l => l.delta == null)) { toast('COMPLETE OR DELETE EMPTY LMC', 'err'); return; }
  const inp = h('input', { type: 'text', value: localStorage.getItem('flyperf.capt') || '', placeholder: 'NAME / ID', autocapitalize: 'characters', maxlength: 16 });
  modal({
    title: 'ACKNOWLEDGE LOADSHEET',
    body: el => el.append(h('p', { class: 'note' }, `EDITION ${store.get('edition')} · TOW ${Wt(ls.after.tow)} ${wu()} · MACTOW ${ls.after.towCg.toFixed(1)} · ${thsLabel(currentAircraft())} ${ls.after.thsText}`),
      h('div', { class: 'set-row' }, h('label', {}, 'CAPTAIN'), inp)),
    actions: [{ label: 'CANCEL' }, {
      label: 'ACKNOWLEDGE', primary: true, onClick: () => {
        const name = inp.value.trim().toUpperCase();
        if (!name) { toast('NAME REQUIRED', 'err'); return false; }
        localStorage.setItem('flyperf.capt', name);
        store.patch({ ack: { name, time: utcNow() } });
        updateMainButton(); recompute();
        toast('LOADSHEET ACKNOWLEDGED', 'ok');
      },
    }],
  });
  setTimeout(() => inp.focus(), 50);
}

function send() {
  sync.pushNow();
  openSync();
}

btnMain.addEventListener('click', () => {
  const st = store.state;
  if (st.status !== 'FINAL') issueFinal();
  else if (!st.ack) acknowledge();
  else send();
});

$('#btn-clear').addEventListener('click', () => {
  if (!confirm('RESET LOADSHEET (ALL EDITIONS AND LMC)?')) return;
  store.reset(); buildForm(); recompute();
});

// ---------------------------------------------------------------- results
function recompute() {
  const ac = currentAircraft();
  const ls = computeLoadsheet(ac, baseInput(), (store.get('lmcs') || []).filter(l => l.delta != null));
  lastLs = ls;
  render(ac, ls);
  updateMainButton();
}

function render(ac, ls) {
  const st = store.state;
  const r = ls.after;
  const root = h('div', { class: 'res' });
  const final = st.status === 'FINAL';
  const head = h('div', { class: 'res-head' },
    h('h2', {}, `${st.flight || 'LOADSHEET'} ${st.from || '----'}–${st.to || '----'}`),
    h('span', { class: 'tag' }, `ED ${st.edition}`),
    h('span', { class: `tag ${final ? '' : 'warn'}` }, final ? 'FINAL' : 'PRELIMINARY'),
    st.ack ? h('span', { class: 'tag ok' }, `ACK ${st.ack.name} ${st.ack.time}`) : null,
    !ls.ok ? h('span', { class: 'tag err' }, 'CHECK') : null,
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn small', onclick: () => copyText(doc()) }, 'COPY'),
    h('button', { class: 'btn small', onclick: () => window.print() }, 'PRINT'));
  root.append(head);

  const tile = (k, w, cg, max, cls) => h('div', { class: `tile ${cls}` }, h('div', { class: 'k' }, k),
    h('div', { class: 'v', html: `${Wt(w)}<small>${wu()}</small>` }), h('div', { class: 's' }, `MAC ${cg.toFixed(1)} · MAX ${Wt(max)}`));
  root.append(h('div', { class: 'tiles compact' },
    tile('ZFW', r.zfw, r.zfwCg, ac.wt.mzfw, r.zfw > ac.wt.mzfw ? 'bad' : 'hl'),
    tile('TOW', r.tow, r.towCg, ac.wt.mtow, r.tow > ac.wt.mtow ? 'bad' : 'hl'),
    tile('LAW', r.lw, r.lwCg, ac.wt.mlw, r.lw > ac.wt.mlw ? 'bad' : 'hl'),
    h('div', { class: 'tile' }, h('div', { class: 'k' }, `${thsLabel(ac)} TO`), h('div', { class: 'v', html: r.thsText }), h('div', { class: 's' }, `UNDERLOAD ${Wt(r.underload)}`)),
  ));

  const msgs = [...ls.errors.map(e => ['err', e]), ...ls.warnings.map(w => ['warn', w])];
  if (!final) msgs.push(['info', 'PRELIMINARY — CHECK THE LOAD AND PRESS ISSUE FINAL']);
  else if (!st.ack && !ls.exceeded) msgs.push(['info', 'FINAL ISSUED — REVIEW AND ACKNOWLEDGE']);
  if (msgs.length) root.append(h('ul', { class: 'msgs' }, msgs.map(([c, m]) => h('li', { class: c }, m))));

  if (final && ls.lmcs.length) {
    const pct = Math.min(100, ls.gross / ls.limit * 100);
    root.append(h('div', { class: 'card' },
      h('h4', {}, 'LAST MINUTE CHANGES', h('span', { class: ls.exceeded ? 'err' : 'ok' }, `${Wt(ls.gross)} / ${Wt(ls.limit)} ${wu()}`)),
      h('div', { class: 'body' },
        h('div', { class: `bar ${ls.exceeded ? 'err' : pct > 80 ? 'warn' : ''}`, style: { marginBottom: '8px' } }, h('i', { style: { width: pct + '%' } })),
        h('table', { class: 't' },
          h('tr', {}, h('th', {}, 'TYPE'), h('th', {}, 'ZONE / CPT'), h('th', { class: 'num' }, 'CHANGE'), h('th', { class: 'num' }, `WEIGHT ${wu()}`)),
          ls.lmcs.map(l => h('tr', {}, h('td', {}, l.type), h('td', {}, l.where || 'BLOCK'),
            h('td', { class: 'num' }, `${l.delta > 0 ? '+' : ''}${l.type === 'PAX' ? l.delta + ' PAX' : Wt(l.delta)}`),
            h('td', { class: 'num' }, `${l.weight >= 0 ? '+' : '−'}${Wt(Math.abs(l.weight))}`))),
          h('tr', { class: 'sel' }, h('td', {}, 'TOTAL'), h('td', {}, ''), h('td', {}, ''), h('td', { class: 'num' }, `${ls.net >= 0 ? '+' : '−'}${Wt(Math.abs(ls.net))}`))),
        h('div', { class: 'kv', style: { marginTop: '6px' } },
          kv('TOW BEFORE → AFTER', `${Wt(ls.before.tow)} → ${Wt(r.tow)}`),
          kv('MACTOW', `${ls.before.towCg.toFixed(1)} → ${r.towCg.toFixed(1)}`),
          kv(`${thsLabel(ac)} TO`, `${ls.before.thsText} → ${r.thsText}`)),
        ls.exceeded ? h('div', { style: { marginTop: '10px' } }, h('button', { class: 'btn primary', onclick: () => incorporate(true) }, 'ISSUE NEW EDITION WITH LMC')) : null)));
  }

  root.append(h('div', { class: 'card' }, h('h4', {}, `LOADSHEET · EDITION ${st.edition}`), h('div', { class: 'body' }, h('pre', { class: `sheet ${final ? '' : 'prelim'}` }, doc(ls)))));

  root.append(h('div', { class: 'card' }, h('h4', {}, 'SUMMARY'), h('div', { class: 'body kv' },
    kv('PAX', `${r.paxTotal} × ${Wt(r.paxWt)} ${wu()}`), kv('CARGO / BAG', `${Wt(r.cargoTotal)} ${wu()}`), kv('PAYLOAD', `${Wt(r.payload)} ${wu()}`),
    kv('DOW / DOI', `${Wt(r.dow)} / ${r.dowCg.toFixed(1)}`), kv('BLOCK / TAXI', `${Wt(r.block)} / ${Wt(r.taxi)}`), kv('TOF / TRIP', `${Wt(r.tof)} / ${Wt(r.trip)}`),
    kv('ALLOWED TOW', `${Wt(r.allowedTow)} ${wu()} (${r.limitBy})`), kv('RAMP', `${Wt(r.ramp)} ${wu()}`))));

  const top = resultsEl.scrollTop;
  resultsEl.replaceChildren(root);
  resultsEl.scrollTop = top;
}

function doc(ls = lastLs) {
  const st = store.state;
  return loadsheetDoc(currentAircraft(), ls, { flight: st.flight, from: st.from, to: st.to, reg: st.reg, date: st.date || today(), time: st.time, crew: st.crew, edition: st.edition, status: st.status, ack: st.ack });
}

// ---------------------------------------------------------------- sync
const LOAD_KEYS = ['dow', 'dowCg', 'paxWt', 'pax', 'paxTotal', 'cargo', 'cargoTotal', 'block', 'taxi', 'trip'];
const validObj = (o, ids) => o && typeof o === 'object' && ids.every(id => id in o) && Object.keys(o).length === ids.length;

function loadPatchFrom(f) {
  const ac = currentAircraft();
  const pax = validObj(f.pax, ac.wb.zones.map(z => z.id)) ? f.pax : distributePax(ac, f.paxTotal || 0);
  const cargo = validObj(f.cargo, ac.wb.holds.map(x => x.id)) ? f.cargo : distributeCargo(ac, f.cargoTotal || 0);
  return {
    dow: f.dow ?? null, dowCg: f.dowCg ?? null, paxWt: f.paxWt ?? null,
    paxZones: pax, paxTotal: Object.values(pax).reduce((a, b) => a + b, 0),
    cargoHolds: cargo, cargoTotal: Object.values(cargo).reduce((a, b) => a + b, 0),
    blockFuel: f.block ?? null, taxiFuel: f.taxi ?? store.get('taxiFuel'), tripFuel: f.trip ?? null,
  };
}

const sync = bindApp({
  src: 'loadsheet', store,
  onAircraft: () => { store.patch({ paxZones: {}, cargoHolds: {}, status: 'PRELIM', lmcs: [], ack: null }, true); },
  pull: (ch, f) => {
    const p = {};
    for (const k of ['flight', 'from', 'to', 'reg', 'date', 'crew']) if (ch.has(k)) p[k] = f[k] || '';
    const newOfp = ch.has('ofpId') && f.ofpId;
    const loadCh = LOAD_KEYS.some(k => ch.has(k)) || ch.has('ac');
    let rebuild = false;
    if (newOfp || ch.has('ac')) { Object.assign(p, { lmcs: [], ack: null, edition: 1, status: 'PRELIM' }); rebuild = true; }
    if (loadCh) {
      if (isFinal() && !newOfp && !ch.has('ac')) {
        if (f._src !== 'loadsheet') toast(`LOAD CHANGED IN ${SRC_NAMES[f._src] || 'ANOTHER APP'} — FINAL LOADSHEET NOT UPDATED (USE LMC / REVISE)`, 'warn', 4500);
      } else Object.assign(p, loadPatchFrom(f));
    }
    return { patch: p, after: () => { if (rebuild) buildForm(); recompute(); } };
  },
  push: st => {
    const ac = currentAircraft();
    const base = baseInput();
    const lmcs = (st.lmcs || []).filter(l => l.delta != null);
    const ls = computeLoadsheet(ac, base, lmcs);
    const after = applyLmcs(ac, base, lmcs);
    const r = ls.after;
    const empty = !st.paxTotal && !st.cargoTotal && !st.blockFuel;
    return {
      flight: st.flight || undefined, from: st.from || undefined, to: st.to || undefined, reg: st.reg || undefined, date: st.date || undefined, crew: st.crew || undefined,
      ...(empty ? {} : {
        dow: st.dow ?? undefined, dowCg: st.dowCg ?? undefined, paxWt: st.paxWt ?? undefined,
        pax: after.pax, paxTotal: Object.values(after.pax).reduce((a, b) => a + b, 0),
        cargo: after.cargo, cargoTotal: Object.values(after.cargo).reduce((a, b) => a + b, 0),
        block: after.blockFuel, taxi: after.taxiFuel, trip: after.tripFuel,
        zfw: r0(r.zfw), zfwCg: r1(r.zfwCg), tow: r0(r.tow), towCg: r1(r.towCg), lw: r0(r.lw), lwCg: r1(r.lwCg),
      }),
    };
  },
});

mountShell({
  app: 'loadsheet', badge: 'LOADSHEET', title: 'LOADSHEET',
  onAircraft: () => {
    if (isFinal()) toast('AIRCRAFT CHANGED — LOADSHEET RETURNED TO PRELIMINARY', 'warn', 3500);
    store.patch({ paxZones: {}, cargoHolds: {}, status: 'PRELIM', lmcs: [], ack: null });
    buildForm(); recompute();
  },
});
settings.on(() => recompute());

buildForm();
recompute();
registerSW();
installHint('LOADSHEET');
