// TO PERF — takeoff performance module.
import { h, $, settings, Store, Form, toast, registerSW, installHint, copyText, fmt, fmtU, unitLabel } from '../shared/js/ui.js';
import { mountShell, currentAircraft, airportPanel, weatherPanel, wxDefaults, selectAirport, applyMetar } from '../shared/js/shell.js';
import { bindApp, r0, r1 } from '../shared/js/flight.js';
import { computeTakeoff } from '../shared/js/perf-takeoff.js';
import { makeCond } from '../shared/js/rwycond.js';
import { loadAirports } from '../shared/js/airports.js';
import { formatThs, thsLabel, confLabel, isBoeing } from '../shared/js/aircraft.js';
import { runwayDiagram } from '../shared/js/svg.js';

const store = new Store('flyperf.to', {
  ...wxDefaults(), tora: null, toda: null, asda: null, shift: 0, lineup: '90',
  tow: null, cg: null, conf: 'OPT', thrust: 'FLEX', derate: 'TO', packs: 'ON', antiIce: 'OFF',
});

const lineupAllowance = (ac, lu) => {
  const wide = ac.wingSpan > 45;
  const t = wide ? { 0: [0, 0], 90: [21, 44], 180: [38, 61] } : { 0: [0, 0], 90: [11, 24], 180: [25, 38] };
  return t[lu] || [0, 0];
};

const ac0 = () => currentAircraft();
const aircraftPanel = {
  title: 'AIRCRAFT', id: 'ac',
  fields: [
    { type: 'num', key: 'tow', label: 'TOW', kind: 'wt', min: () => Math.round(ac0().wt.dow * 0.9), max: () => Math.round(ac0().wt.mtow * 1.1) },
    { type: 'num', key: 'cg', label: 'TOCG %MAC', unit: '%', dec: 1, min: 5, max: 50, optional: true },
    { type: 'seg', key: 'conf', label: 'CONF', labelFn: () => confLabel(ac0()), options: () => [['OPT', 'OPT'], ...ac0().toConfs.map(c => [c, c])], wide: true },
    { type: 'seg', key: 'thrust', label: 'THRUST', labelFn: () => (isBoeing(ac0()) ? 'ASSUMED TEMP' : 'THRUST'), options: () => (isBoeing(ac0()) ? [['FLEX', 'ATM'], ['TOGA', 'OFF']] : [['FLEX', 'FLEX'], ['TOGA', 'TOGA']]) },
    { type: 'seg', key: 'derate', label: 'DERATE', options: () => (ac0().derates || []).map(d => [d.id, d.id]), show: () => !!ac0().derates },
    { type: 'seg', key: 'packs', label: 'PACKS', options: [['ON', 'ON'], ['OFF', 'OFF']] },
    { type: 'seg', key: 'antiIce', label: 'ANTI ICE', options: [['OFF', 'OFF'], ['ENG', 'ENG'], ['ENG+WING', 'ENG+WING']], wide: true },
    { type: 'info', key: 'acInfo', label: 'MTOW', render: () => `${fmtU('wt', ac0().wt.mtow)} <span class="muted">${unitLabel('wt')}</span>` },
  ],
};

const resultsEl = $('#results');
const EMPTY = '<div class="results-empty"><div><div class="big">✈︎</div>ENTER DATA AND PRESS COMPUTE</div></div>';
let last = null;

const form = new Form($('#form'), store, [airportPanel('to'), weatherPanel(), aircraftPanel], {
  onChange: () => { if (last) resultsEl.querySelector('.res')?.classList.add('stale'); },
});

function fixOptions() {
  const ac = ac0();
  if (store.get('conf') !== 'OPT' && !ac.to[store.get('conf')]) store.set('conf', 'OPT');
  if (ac.derates && !ac.derates.some(d => d.id === store.get('derate'))) store.set('derate', 'TO');
}
fixOptions();

mountShell({
  app: 'takeoff', badge: 'TAKEOFF', title: 'TAKEOFF PERFORMANCE',
  onAircraft: () => { fixOptions(); form.refresh(); form.changed(['aircraft']); },
});



bindApp({
  src: 'takeoff', store, watch: ['icao', 'rwy', 'tow', 'cg', 'metar'],
  onAircraft: () => { fixOptions(); form.refresh(); },
  pull: (ch, f) => {
    const patch = {};
    if (ch.has('tow') && f.tow != null) patch.tow = Math.round(f.tow);
    if (ch.has('towCg')) patch.cg = f.towCg ?? null;
    const apNew = ch.has('from') && f.from && f.from !== store.get('icao');
    const rwyNew = ch.has('depRwy') && f.depRwy && f.depRwy !== store.get('rwy');
    const wxNew = ch.has('depMetar') && f.depMetar && f.depMetar !== store.get('metar');
    const after = () => {
      const wx = () => { if (wxNew) { form.set('metar', f.depMetar); applyMetar(form, f.depMetar); } };
      if (apNew || rwyNew) { const icao = f.from || store.get('icao'); form.set('icao', icao, true); selectAirport(form, 'to', icao, f.depRwy || undefined).then(wx); } else wx();
      if (last) resultsEl.querySelector('.res')?.classList.add('stale');
    };
    return { patch, after, applied: apNew || rwyNew || wxNew };
  },
  push: st => ({ from: st.icao || undefined, depRwy: st.rwy && st.rwy !== 'CUSTOM' ? st.rwy : undefined, tow: r0(st.tow), towCg: r1(st.cg), depMetar: st.metar || undefined }),
});

$('#btn-clear').addEventListener('click', () => {
  if (!confirm('CLEAR ALL TAKEOFF INPUTS?')) return;
  store.reset(); fixOptions(); last = null;
  resultsEl.innerHTML = EMPTY;
});

$('#btn-compute').addEventListener('click', compute);

function compute() {
  const s = store.state;
  const ac = currentAircraft();
  const missing = [];
  if (!s.tow) missing.push('TOW');
  if (!s.tora) missing.push('TORA');
  if (s.oat == null) missing.push('OAT');
  if (!s.qnh) missing.push('QNH');
  if (missing.length) { toast(`MISSING: ${missing.join(', ')}`, 'err'); return; }
  const shift = s.shift || 0;
  const [luTod, luAsd] = lineupAllowance(ac, s.lineup);
  const toda = s.toda || s.tora, asda = s.asda || s.tora;
  if (toda < s.tora) { toast('TODA MUST BE ≥ TORA', 'err'); return; }
  if (asda < s.tora) { toast('ASDA MUST BE ≥ TORA', 'err'); return; }
  const raw = {
    tow: s.tow, elevFt: s.elev || 0, qnh: s.qnh, slopePct: s.slope || 0,
    tora: s.tora - shift, toda: toda - shift, asda: asda - shift,
    lineupTod: luTod, lineupAsd: luAsd,
    windDir: s.windDir || 0, windSpd: s.windSpd || 0, rwyHdg: s.hdg || 0, oat: s.oat,
    cond: makeCond(s.rwyCond, s.depth, s.oat),
    packs: s.packs === 'ON', antiIce: s.antiIce, thrust: s.thrust, derate: s.derate, conf: s.conf, cg: s.cg,
  };
  const btn = $('#btn-compute');
  btn.disabled = true; btn.textContent = 'COMPUTING…';
  setTimeout(() => {
    try {
      const r = computeTakeoff(ac, raw);
      last = { r, raw, s: { ...s }, ac };
      render(last);
    } catch (e) {
      console.error(e); toast('COMPUTATION ERROR', 'err');
    } finally { btn.disabled = false; btn.textContent = 'COMPUTE'; }
  }, 30);
}

const D = v => fmtU('dist', v);
const W = v => fmtU('wt', v);

function render({ r, raw, s, ac }) {
  const du = unitLabel('dist'), wu = unitLabel('wt');
  const boeing = isBoeing(ac);
  const rwyName = `${s.icao || '----'} ${s.rwy && s.rwy !== 'CUSTOM' ? s.rwy : 'CUSTOM'}${s.shift ? ` −${D(s.shift)}${du}` : ''}`;
  const root = h('div', { class: 'res' }, h('div', { class: 'stale-banner' }, 'INPUT CHANGED — PRESS COMPUTE'));
  const head = h('div', { class: 'res-head' }, h('h2', {}, rwyName),
    h('span', { class: 'tag' }, ac.name),
    h('span', { class: 'tag' }, `RWYCC ${raw.cond.code} ${raw.cond.label}${raw.cond.depthMm ? ' ' + raw.cond.depthMm + 'MM' : ''}`));
  root.append(head);

  if (r.error) {
    head.append(h('span', { class: 'tag err' }, 'NOT POSSIBLE'));
    root.append(h('ul', { class: 'msgs' }, h('li', { class: 'err' }, r.error), ...(r.warnings || []).map(w => h('li', { class: 'warn' }, w))));
    if (r.mtowPerConf) root.append(mtowCard(r.mtowPerConf, wu, ac));
    resultsEl.replaceChildren(root);
    return;
  }
  head.append(h('span', { class: 'tag ok' }, 'TAKEOFF OK'), h('span', { class: 'spacer' }),
    h('button', { class: 'btn small', onclick: () => copyText(toText(r, raw, s, ac)) }, 'COPY'),
    h('button', { class: 'btn small', onclick: () => window.print() }, 'PRINT'));

  const cell = (k, v, sub, cls = '') => h('div', { class: `tile ${cls}` }, h('div', { class: 'k' }, k), h('div', { class: 'v', html: String(v) }), h('div', { class: 's' }, sub || '\u00a0'));
  const flex = r.thrust === 'FLEX';
  const thrustCell = boeing
    ? cell(flex ? 'SEL TEMP' : 'THRUST', flex ? `${r.flex}<small>°C</small>` : r.derate, flex ? `${r.derate} · MAX ${Math.round(r.tmaxFlex)}°C` : 'NO ATM', 'hl')
    : cell(flex ? 'FLEX' : 'THRUST', flex ? `${r.flex}<small>°C</small>` : 'TOGA', flex ? `MAX ${Math.round(r.tmaxFlex)}°C` : 'FULL RATED', 'hl');
  root.append(h('div', { class: 'tiles' },
    cell(confLabel(ac), r.conf, s.conf === 'OPT' ? 'OPTIMUM' : 'SELECTED', 'hl'),
    thrustCell,
    cell('V1', r.v1, 'KT', 'hl'),
    cell('VR', r.vr, 'KT', 'hl'),
    cell('V2', r.v2, 'KT', 'hl'),
    cell(thsLabel(ac), r.ths != null ? formatThs(ac, r.ths) : '—', r.ths != null ? `CG ${fmt(raw.cg, 1)}%` : 'ENTER TOCG'),
  ));

  if (r.warnings.length) root.append(h('ul', { class: 'msgs' }, r.warnings.map(m => h('li', { class: 'warn' }, m))));

  // distances + runway diagram
  const row = (name, req, avail) => {
    const m = avail - req;
    const pct = Math.min(100, req / avail * 100);
    const cls = m < 0 ? 'err' : m < 100 ? 'warn' : '';
    return h('tr', {}, h('td', {}, name), h('td', { class: 'num' }, D(req)), h('td', { class: 'num' }, D(avail)),
      h('td', { class: `num ${m < 0 ? 'err' : 'ok'}` }, (m >= 0 ? '+' : '') + D(m)),
      h('td', { style: { width: '26%' } }, h('div', { class: `bar ${cls}` }, h('i', { style: { width: pct + '%' } }))));
  };
  const lu = raw.lineupTod;
  const total = Math.max(raw.toda, raw.asda) + lu + (s.shift || 0);
  const off = (s.shift || 0) + lu;
  const strips = [];
  if (s.shift) strips.push({ from: 0, to: s.shift, fill: 'var(--line2)', label: 'INTX' });
  strips.push({ from: s.shift || 0, to: raw.tora + (s.shift || 0) + lu, fill: 'var(--rwy)' });
  if (raw.asda > raw.tora) strips.push({ from: raw.tora + off, to: raw.asda + off, fill: 'url(#hatch)', label: 'SWY' });
  if (raw.toda > raw.tora) strips.push({ from: raw.tora + off, to: raw.toda + off, fill: 'none', stroke: 'var(--muted)', dash: '4 3', label: raw.asda > raw.tora ? null : 'CWY' });
  const diag = runwayDiagram({
    total, strips, centreTo: raw.tora + off, ident: s.rwy && s.rwy !== 'CUSTOM' ? s.rwy : '',
    markers: [
      { x: off + r.xV1Aeo, label: `V1\u00a0${r.v1}`, color: 'var(--c-blue)' },
      { x: off + r.lofAeo, label: 'LOF', color: 'var(--c-green)' },
      { x: off + r.tod, label: '35FT OEI', color: 'var(--c-amber)' },
      { x: off + r.asd, label: 'STOP', color: 'var(--c-red)', above: false },
    ],
  });
  root.append(h('div', { class: 'card' }, h('h4', {}, `RUNWAY / DISTANCES (${du})`, h('span', { class: 'muted' }, `LINE-UP ${D(raw.lineupTod)}/${D(raw.lineupAsd)}`)),
    h('div', { class: 'body' }, h('table', { class: 't' },
      h('tr', {}, h('th', {}, ''), h('th', { class: 'num' }, 'REQUIRED'), h('th', { class: 'num' }, 'AVAILABLE'), h('th', { class: 'num' }, 'MARGIN'), h('th', {}, '')),
      row('TOR', r.tor, r.tora), row('TOD', r.tod, r.toda), row('ASD', r.asd, r.asda))),
    h('div', { class: 'body diagram' }, diag)));

  const hw = Math.round(r.headwind), xw = Math.round(r.crosswind);
  root.append(h('div', { class: 'card' }, h('h4', {}, 'DETAILS'), h('div', { class: 'body kv' },
    kv('TOW', `${W(raw.tow)} ${wu}`),
    kv('PERF LIMIT TOW', `${W(r.mtow.w)} ${wu} ${r.mtow.limit}`),
    kv('WIND', `${hw >= 0 ? 'HW' : 'TW'} ${Math.abs(hw)} / XW ${Math.abs(xw)} KT`),
    kv('MAX XWIND', `${r.xwMax} KT`),
    kv('PRESS ALT', `${Math.round(r.pa)} FT`),
    kv(boeing ? 'TREF / MAX ATM' : 'TREF / TMAX FLEX', `${Math.round(r.tref)} / ${Math.round(r.tmaxFlex)} °C`),
    kv('2ND SEG GRAD', `${(r.grad2 * 100).toFixed(1)} %`),
    kv('VMCG / VMCA', `${Math.round(r.vmcg)} / ${Math.round(r.vmca)} KT`),
    kv('LIFT-OFF GS', `${Math.round(r.gsLof)} KT`),
    kv('PACKS / A-ICE', `${raw.packs ? 'ON' : 'OFF'} / ${raw.antiIce}`),
  )));

  if (r.perConf && r.perConf.length > 1) {
    root.append(h('div', { class: 'card' }, h('h4', {}, `${confLabel(ac)} COMPARISON`), h('div', { class: 'body' }, h('table', { class: 't' },
      h('tr', {}, h('th', {}, confLabel(ac)), h('th', {}, 'THRUST'), h('th', { class: 'num' }, 'V1'), h('th', { class: 'num' }, 'VR'), h('th', { class: 'num' }, 'V2'), h('th', { class: 'num' }, `LIMIT TOW`), h('th', {}, '')),
      r.perConf.map(c => h('tr', { class: c.conf === r.conf ? 'sel' : '' },
        h('td', {}, c.conf), h('td', {}, c.ok ? (c.flex ? `${boeing ? 'ATM' : 'FLEX'} ${c.flex}` : (boeing ? r.derate : 'TOGA')) : h('span', { class: 'err' }, 'N/A')),
        h('td', { class: 'num' }, c.ok ? c.v1 : '—'), h('td', { class: 'num' }, c.ok ? c.vr : '—'), h('td', { class: 'num' }, c.ok ? c.v2 : '—'),
        h('td', { class: 'num' }, W(r.mtowPerConf[c.conf].w)), h('td', { class: 'muted' }, r.mtowPerConf[c.conf].limit)))))));
  }
  resultsEl.replaceChildren(root);
  resultsEl.scrollTop = 0;
  if (matchMedia('(max-width: 900px) and (orientation: portrait)').matches) resultsEl.scrollIntoView({ behavior: 'smooth' });
}

function kv(k, v) { return h('div', {}, h('span', {}, k), h('b', {}, v)); }

function mtowCard(m, wu, ac) {
  return h('div', { class: 'card' }, h('h4', {}, 'PERFORMANCE-LIMITED TOW'), h('div', { class: 'body' }, h('table', { class: 't' },
    h('tr', {}, h('th', {}, confLabel(ac)), h('th', { class: 'num' }, `MAX TOW ${wu}`), h('th', {}, 'LIMIT')),
    Object.entries(m).map(([c, v]) => h('tr', {}, h('td', {}, c), h('td', { class: 'num' }, v.w ? W(v.w) : '—'), h('td', {}, v.limit))))));
}

function toText(r, raw, s, ac) {
  const L = [];
  L.push(`FLYPERF TAKEOFF  ${ac.name}  ${new Date().toISOString().slice(0, 16).replace('T', ' ')}Z`);
  L.push(`${s.icao || '----'} RWY ${s.rwy || '--'}  TORA ${D(raw.tora)}${unitLabel('dist')}  RWYCC ${raw.cond.code} ${raw.cond.label}`);
  L.push(`WIND ${String(s.windDir).padStart(3, '0')}/${s.windSpd}  OAT ${s.oat}  QNH ${fmtU('press', s.qnh)}`);
  const boeing = isBoeing(ac);
  const thr = boeing ? `${r.derate}${r.thrust === 'FLEX' ? ' SEL TEMP ' + r.flex : ''}` : (r.thrust === 'FLEX' ? 'FLEX ' + r.flex : 'TOGA');
  L.push(`TOW ${W(raw.tow)}${unitLabel('wt')}  ${confLabel(ac)} ${r.conf}  ${thr}`);
  L.push(`V1 ${r.v1}  VR ${r.vr}  V2 ${r.v2}  ${thsLabel(ac)} ${r.ths != null ? formatThs(ac, r.ths) : '--'}`);
  L.push(`TOD ${D(r.tod)}/${D(r.toda)}  ASD ${D(r.asd)}/${D(r.asda)}`);
  L.push('FOR FLIGHT SIMULATION USE ONLY');
  return L.join('\n');
}

// boot
loadAirports().then(() => form.refresh());
registerSW();
installHint('TO PERF');
