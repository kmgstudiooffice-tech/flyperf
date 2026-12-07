// LDG PERF — landing performance module (dispatch + in-flight with failures).
import { h, $, settings, Store, Form, toast, registerSW, installHint, copyText, fmtU, unitLabel } from '../shared/js/ui.js';
import { mountShell, currentAircraft, airportPanel, weatherPanel, wxDefaults, importSimbrief, importTransfer, selectAirport, applyMetar } from '../shared/js/shell.js';
import { computeLanding, FAILURES } from '../shared/js/perf-landing.js';
import { makeCond } from '../shared/js/rwycond.js';
import { loadAirports } from '../shared/js/airports.js';
import { runwayDiagram } from '../shared/js/svg.js';

const store = new Store('flyperf.ldg', {
  ...wxDefaults(), lda: null, lw: null, conf: 'FULL', mode: 'INFLIGHT', failure: 'NONE',
  braking: 'MED', rev: 'ON', vappInc: null, ice: 'NO', autoland: 'NO',
});

const brakeOpts = () => [['MAX', 'MAX'], ...currentAircraft().autobrake.map(a => [a.id, a.id])];

const aircraftPanel = {
  title: 'AIRCRAFT / APPROACH', id: 'ac',
  fields: [
    { type: 'seg', key: 'mode', label: 'MODE', options: [['DISPATCH', 'DISPATCH'], ['INFLIGHT', 'IN-FLIGHT']], wide: true },
    { type: 'num', key: 'lw', label: 'LANDING WT', kind: 'wt', min: () => Math.round(currentAircraft().wt.dow * 0.9), max: () => Math.round(currentAircraft().wt.mtow) },
    { type: 'select', key: 'failure', label: 'FAILURE', options: FAILURES.map(f => [f.id, f.label]), full: true, show: st => st.mode === 'INFLIGHT' },
    { type: 'seg', key: 'conf', label: 'CONF', options: [['FULL', 'FULL'], ['3', '3']] },
    { type: 'seg', key: 'braking', label: 'BRAKING (SELECTED)', options: brakeOpts, wide: true, show: st => st.mode === 'INFLIGHT' },
    { type: 'seg', key: 'rev', label: 'REVERSERS', options: [['ON', 'MAX REV'], ['OFF', 'NO REV']], wide: true, show: st => st.mode === 'INFLIGHT' },
    { type: 'num', key: 'vappInc', label: 'VAPP CORR', unit: 'kt', min: 0, max: 20, optional: true },
    { type: 'seg', key: 'ice', label: 'ICE ACCRETION', options: [['NO', 'NO'], ['YES', 'YES']] },
    { type: 'seg', key: 'autoland', label: 'AUTOLAND', options: [['NO', 'NO'], ['YES', 'YES']] },
    { type: 'info', key: 'mlwInfo', label: 'MLW (STRUCT)', render: () => `${fmtU('wt', currentAircraft().wt.mlw)} <span class="muted">${unitLabel('wt')}</span>` },
  ],
};

const resultsEl = $('#results');
let last = null;
const EMPTY = '<div class="results-empty"><div><div class="big">🛬</div>ENTER DATA AND PRESS COMPUTE</div></div>';

const form = new Form($('#form'), store, [airportPanel('ldg'), weatherPanel(), aircraftPanel], {
  onChange: () => { if (last) resultsEl.querySelector('.res')?.classList.add('stale'); },
});

function fixBraking() {
  const ids = brakeOpts().map(o => o[0]);
  if (!ids.includes(store.get('braking'))) store.set('braking', ids.includes('MED') ? 'MED' : ids.includes('3') ? '3' : 'MAX');
}
fixBraking();

mountShell({
  badge: 'LDG PERF', title: 'LANDING PERFORMANCE',
  actions: [
    { label: 'SIMBRIEF', onClick: () => importSimbrief(applyOfp) },
    { label: 'W&B ⇣', title: 'Import LW from W&B', onClick: () => importTransfer(applyTransfer) },
  ],
  onAircraft: () => { fixBraking(); form.refresh(); form.changed(['aircraft']); },
});

function applyOfp(o) {
  fixBraking();
  if (o.ldw) form.set('lw', o.ldw);
  if (o.dest) {
    form.set('icao', o.dest);
    selectAirport(form, 'ldg', o.dest, o.destRwy).then(() => { if (o.destMetar) { form.set('metar', o.destMetar); applyMetar(form, o.destMetar); } });
  }
}

function applyTransfer(d) {
  if (d.ac && d.ac !== settings.get('aircraft')) { settings.set('aircraft', d.ac); fixBraking(); }
  if (d.lw) form.set('lw', d.lw);
  if (d.to && d.to !== store.get('icao')) { form.set('icao', d.to); selectAirport(form, 'ldg', d.to); }
}

$('#btn-clear').addEventListener('click', () => {
  if (!confirm('CLEAR ALL LANDING INPUTS?')) return;
  store.reset(); fixBraking(); last = null; resultsEl.innerHTML = EMPTY;
});
$('#btn-compute').addEventListener('click', compute);

function compute() {
  const s = store.state;
  const ac = currentAircraft();
  const missing = [];
  if (!s.lw) missing.push('LANDING WT');
  if (!s.lda) missing.push('LDA');
  if (s.oat == null) missing.push('OAT');
  if (!s.qnh) missing.push('QNH');
  if (missing.length) { toast(`MISSING: ${missing.join(', ')}`, 'err'); return; }
  const raw = {
    lw: s.lw, elevFt: s.elev || 0, qnh: s.qnh, oat: s.oat, slopePct: s.slope || 0,
    windDir: s.windDir || 0, windSpd: s.windSpd || 0, rwyHdg: s.hdg || 0, lda: s.lda,
    cond: makeCond(s.rwyCond, s.depth, s.oat), conf: s.conf, mode: s.mode,
    failure: s.failure, braking: s.braking, rev: s.rev === 'ON', vappInc: s.vappInc,
    ice: s.ice === 'YES', autoland: s.autoland === 'YES',
  };
  try {
    const r = computeLanding(ac, raw);
    last = { r, raw, s: { ...s }, ac };
    render(last);
  } catch (e) { console.error(e); toast('COMPUTATION ERROR', 'err'); }
}

const D = v => fmtU('dist', v);
const Wt = v => fmtU('wt', v);
const kv = (k, v) => h('div', {}, h('span', {}, k), h('b', {}, v));

function render({ r, raw, s, ac }) {
  const du = unitLabel('dist'), wu = unitLabel('wt');
  const root = h('div', { class: 'res' }, h('div', { class: 'stale-banner' }, 'INPUT CHANGED — PRESS COMPUTE'));
  const head = h('div', { class: 'res-head' },
    h('h2', {}, `${s.icao || '----'} ${s.rwy && s.rwy !== 'CUSTOM' ? 'RWY ' + s.rwy : 'CUSTOM RWY'}`),
    h('span', { class: 'tag' }, ac.name),
    h('span', { class: 'tag' }, raw.mode === 'DISPATCH' ? 'DISPATCH' : 'IN-FLIGHT'),
    h('span', { class: 'tag' }, `RWYCC ${raw.cond.code} · ${raw.cond.label}${raw.cond.depthMm ? ' ' + raw.cond.depthMm + 'mm' : ''}`));
  root.append(head);
  if (r.error) {
    head.append(h('span', { class: 'tag err' }, 'NOT POSSIBLE'));
    root.append(h('ul', { class: 'msgs' }, h('li', { class: 'err' }, r.error)));
    resultsEl.replaceChildren(root); return;
  }
  head.append(h('span', { class: `tag ${r.ok ? 'ok' : 'err'}` }, r.ok ? 'LANDING OK' : 'LDA INSUFFICIENT'));

  const isDisp = raw.mode === 'DISPATCH';
  const sel = r.selected;
  const selDist = isDisp ? r.rld : (raw.rev && sel.revF != null ? sel.revF : sel.noRevF);
  const margin = r.lda - selDist;
  const tile = (k, v, sub, cls = '') => h('div', { class: `tile ${cls}` }, h('div', { class: 'k' }, k), h('div', { class: 'v', html: String(v) }), sub ? h('div', { class: 's' }, sub) : null);
  root.append(h('div', { class: 'tiles four' },
    tile('VLS', Math.round(r.vls), `CONF ${r.conf}`),
    tile('VAPP', Math.round(r.vapp), `${r.dvref ? `ΔVREF +${r.dvref} · ` : ''}CORR +${Math.round(r.corr)}`, 'hl'),
    tile(isDisp ? 'RLD' : 'FACTORED LD', `${D(selDist)}<small>${du}</small>`, isDisp ? `${r.basis} BASIS` : `${sel.label}${raw.rev && sel.revF != null ? ' · REV' : ''}`, r.ok ? 'hl' : 'bad'),
    tile('MARGIN', `${margin >= 0 ? '+' : ''}${D(margin)}<small>${du}</small>`, `LDA ${D(r.lda)} ${du}`, margin < 0 ? 'bad' : ''),
  ));
  const msgs = [...r.warnings];
  if (r.failure && r.failure.id !== 'NONE') msgs.unshift(`FAILURE: ${r.failure.label}`);
  if (msgs.length) root.append(h('ul', { class: 'msgs' }, msgs.map(m => h('li', { class: m.startsWith('FAILURE') ? 'info' : 'warn' }, m))));
  root.append(h('div', { class: 'res-actions' }, h('button', { class: 'btn', onclick: () => copyText(toText(r, raw, s, ac, selDist)) }, 'COPY'), h('button', { class: 'btn', onclick: () => window.print() }, 'PRINT')));

  // braking table
  const cell = (v, ok) => h('td', { class: `num ${v == null ? 'muted' : ok ? 'ok' : 'err'}` }, v == null ? 'N/A' : D(v));
  root.append(h('div', { class: 'card' },
    h('h4', {}, isDisp ? `OPERATIONAL LANDING DISTANCE — INFO (${du})` : `IN-FLIGHT LANDING DISTANCE (${du})`, h('span', { class: 'muted' }, `FACTORED ×${(1.15 * (r.failure?.factor || 1)).toFixed(2)}`)),
    h('div', { class: 'body' }, h('table', { class: 't' },
      h('tr', {}, h('th', {}, 'BRAKING'), h('th', { class: 'num' }, 'NO REV'), h('th', { class: 'num' }, 'MAX REV'), h('th', { class: 'num' }, 'AIR DIST')),
      r.table.map(t => h('tr', { class: !isDisp && t.mode === sel.mode ? 'sel' : '' },
        h('td', {}, t.label), cell(t.noRevF, t.okNoRev), cell(t.revF, t.okRev), h('td', { class: 'num muted' }, D(t.air))))))));

  // runway diagram
  const total = Math.max(r.lda, selDist) * 1.04;
  const unf = isDisp ? r.actualDry : (raw.rev && sel.rev != null ? sel.rev : sel.noRev);
  const markers = [
    { x: 0, label: 'THR', color: '#e7eef6' },
    { x: sel.air, label: 'TD', color: '#34d17f' },
    { x: unf, label: isDisp ? 'DRY ACT' : 'STOP', color: '#3aa0ff', above: false },
    { x: selDist, label: isDisp ? 'RLD' : 'FACTORED', color: margin < 0 ? '#ff5468' : '#ffb020' },
  ];
  root.append(h('div', { class: 'card diagram' }, h('h4', {}, 'RUNWAY'), h('div', { class: 'body' }, runwayDiagram({
    total, ident: s.rwy && s.rwy !== 'CUSTOM' ? s.rwy : '', centreTo: r.lda,
    strips: [{ from: 0, to: r.lda, fill: '#2a3644', label: `LDA ${D(r.lda)}` }, ...(selDist > r.lda ? [{ from: r.lda, to: selDist, fill: 'rgba(255,84,104,.25)' }] : [])],
    markers,
  }))));

  const hw = Math.round(r.headwind), xw = Math.round(r.crosswind);
  root.append(h('div', { class: 'card' }, h('h4', {}, 'DETAILS'), h('div', { class: 'body kv' },
    kv('LANDING WT', `${Wt(raw.lw)} ${wu}`),
    kv(isDisp ? 'PERF MLW (RWY)' : 'MAX LW (SELECTED)', r.mlwPerf ? `${Wt(r.mlwPerf)} ${wu}` : '—'),
    kv('VREF (FULL)', `${Math.round(r.vref)} KT`),
    kv('VAPP CORR', `+${Math.round(r.corr)} KT${raw.vappInc != null ? ' (MANUAL)' : ''}`),
    kv('WIND', `${hw >= 0 ? 'HW' : 'TW'} ${Math.abs(hw)} / XW ${Math.abs(xw)} KT`),
    kv('MAX XWIND', `${r.xwMax} KT`),
    kv('PRESS ALT', `${Math.round(r.pa)} FT`),
    kv('APPR CLIMB (OEI)', `${(r.gradApp * 100).toFixed(1)} %`),
    kv('LDG CLIMB (AEO)', `${(r.gradLdg * 100).toFixed(1)} %`),
    kv('ICE / AUTOLAND', `${raw.ice ? 'YES' : 'NO'} / ${raw.autoland ? 'YES' : 'NO'}`),
    isDisp ? kv('DRY ACTUAL LD', `${D(r.actualDry)} ${du}`) : null,
  )));

  resultsEl.replaceChildren(root);
  resultsEl.scrollTop = 0;
  if (matchMedia('(max-width: 900px) and (orientation: portrait)').matches) resultsEl.scrollIntoView({ behavior: 'smooth' });
}

function toText(r, raw, s, ac, dist) {
  const L = [];
  L.push(`FLYPERF LANDING  ${ac.name}  ${raw.mode}  ${new Date().toISOString().slice(0, 16).replace('T', ' ')}Z`);
  L.push(`${s.icao || '----'} RWY ${s.rwy || '--'}  LDA ${D(r.lda)}${unitLabel('dist')}  RWYCC ${raw.cond.code} ${raw.cond.label}`);
  L.push(`WIND ${String(s.windDir).padStart(3, '0')}/${s.windSpd}  OAT ${s.oat}  QNH ${fmtU('press', s.qnh)}`);
  L.push(`LW ${Wt(raw.lw)}${unitLabel('wt')}  CONF ${r.conf}${r.failure.id !== 'NONE' ? '  FAIL ' + r.failure.label : ''}`);
  L.push(`VLS ${Math.round(r.vls)}  VAPP ${Math.round(r.vapp)}`);
  L.push(`${raw.mode === 'DISPATCH' ? 'RLD' : 'FLD ' + r.selected.label} ${D(dist)}  MARGIN ${D(r.lda - dist)}`);
  L.push('FOR FLIGHT SIMULATION USE ONLY');
  return L.join('\n');
}

loadAirports().then(() => form.refresh());
registerSW();
installHint('LDG PERF');
