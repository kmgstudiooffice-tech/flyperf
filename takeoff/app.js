// TO PERF — takeoff performance module.
import { h, $, settings, Store, Form, toast, registerSW, installHint, copyText, fmt, fmtU, unitLabel } from '../shared/js/ui.js';
import { mountShell, currentAircraft, airportPanel, weatherPanel, wxDefaults, importSimbrief, importTransfer, selectAirport, applyMetar } from '../shared/js/shell.js';
import { computeTakeoff } from '../shared/js/perf-takeoff.js';
import { makeCond } from '../shared/js/rwycond.js';
import { loadAirports } from '../shared/js/airports.js';
import { formatThs } from '../shared/js/aircraft.js';
import { runwayDiagram } from '../shared/js/svg.js';

const store = new Store('flyperf.to', {
  ...wxDefaults(), tora: null, toda: null, asda: null, shift: 0, lineup: '90',
  tow: null, cg: null, conf: 'OPT', thrust: 'FLEX', packs: 'ON', antiIce: 'OFF',
});

const lineupAllowance = (ac, lu) => {
  const wide = ac.wingSpan > 45;
  const t = wide ? { 0: [0, 0], 90: [21, 44], 180: [38, 61] } : { 0: [0, 0], 90: [11, 24], 180: [25, 38] };
  return t[lu] || [0, 0];
};

const aircraftPanel = {
  title: 'AIRCRAFT / CONFIGURATION', id: 'ac',
  fields: [
    { type: 'num', key: 'tow', label: 'TOW', kind: 'wt', min: () => Math.round(currentAircraft().wt.dow * 0.9), max: () => Math.round(currentAircraft().wt.mtow * 1.1), wide: false },
    { type: 'num', key: 'cg', label: 'TOCG', unit: '%MAC', dec: 1, min: 10, max: 45, optional: true },
    { type: 'info', key: 'acInfo', label: 'MTOW (STRUCT)', render: () => `${fmtU('wt', currentAircraft().wt.mtow)} <span class="muted">${unitLabel('wt')}</span>` },
    { type: 'seg', key: 'conf', label: 'CONF', options: [['OPT', 'OPT'], ['1+F', '1+F'], ['2', '2'], ['3', '3']], wide: true },
    { type: 'seg', key: 'thrust', label: 'THRUST', options: [['FLEX', 'FLEX'], ['TOGA', 'TOGA']] },
    { type: 'seg', key: 'packs', label: 'AIR COND', options: [['ON', 'ON'], ['OFF', 'OFF']] },
    { type: 'seg', key: 'antiIce', label: 'ANTI ICE', options: [['OFF', 'OFF'], ['ENG', 'ENG'], ['ENG+WING', 'E+W']], wide: true },
  ],
};

const resultsEl = $('#results');
let last = null;

const form = new Form($('#form'), store, [airportPanel('to'), weatherPanel(), aircraftPanel], {
  onChange: () => { if (last) resultsEl.querySelector('.res')?.classList.add('stale'); },
});

mountShell({
  badge: 'TO PERF', title: 'TAKEOFF PERFORMANCE',
  actions: [
    { label: 'SIMBRIEF', onClick: () => importSimbrief(applyOfp) },
    { label: 'W&B ⇣', title: 'Import TOW/CG from W&B', onClick: () => importTransfer(applyTransfer) },
  ],
  onAircraft: () => { form.refresh(); form.changed(['aircraft']); },
});

function applyOfp(o) {
  const p = {};
  if (o.tow) p.tow = o.tow;
  form.patch(p);
  if (o.origin) {
    form.set('icao', o.origin);
    selectAirport(form, 'to', o.origin, o.originRwy).then(() => { if (o.origMetar) { form.set('metar', o.origMetar); applyMetar(form, o.origMetar); } });
  }
}

function applyTransfer(d) {
  if (d.ac && d.ac !== settings.get('aircraft')) settings.set('aircraft', d.ac);
  const p = {};
  if (d.tow) p.tow = d.tow;
  if (d.towCg != null) p.cg = Math.round(d.towCg * 10) / 10;
  form.patch(p);
  if (d.from && d.from !== store.get('icao')) { form.set('icao', d.from); selectAirport(form, 'to', d.from); }
}

$('#btn-clear').addEventListener('click', () => {
  if (!confirm('CLEAR ALL TAKEOFF INPUTS?')) return;
  store.reset(); last = null;
  resultsEl.innerHTML = '<div class="results-empty"><div><div class="big">✈︎</div>ENTER DATA AND PRESS COMPUTE</div></div>';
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
    packs: s.packs === 'ON', antiIce: s.antiIce, thrust: s.thrust, conf: s.conf, cg: s.cg,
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
  const rwyName = `${s.icao || '----'} ${s.rwy && s.rwy !== 'CUSTOM' ? 'RWY ' + s.rwy : 'CUSTOM RWY'}${s.shift ? ` (−${D(s.shift)} ${du})` : ''}`;
  const root = h('div', { class: 'res' }, h('div', { class: 'stale-banner' }, 'INPUT CHANGED — PRESS COMPUTE'));
  const head = h('div', { class: 'res-head' }, h('h2', {}, rwyName),
    h('span', { class: 'tag' }, ac.name),
    h('span', { class: 'tag' }, `RWYCC ${raw.cond.code} · ${raw.cond.label}${raw.cond.depthMm ? ' ' + raw.cond.depthMm + 'mm' : ''}`));
  root.append(head);

  if (r.error) {
    head.append(h('span', { class: 'tag err' }, 'NOT POSSIBLE'));
    root.append(h('ul', { class: 'msgs' }, h('li', { class: 'err' }, r.error), ...(r.warnings || []).map(w => h('li', { class: 'warn' }, w))));
    if (r.mtowPerConf) root.append(mtowCard(r.mtowPerConf, wu));
    resultsEl.replaceChildren(root);
    return;
  }
  head.append(h('span', { class: 'tag ok' }, 'TAKEOFF OK'));

  const tile = (k, v, sub, cls = '') => h('div', { class: `tile ${cls}` }, h('div', { class: 'k' }, k), h('div', { class: 'v', html: v }), sub ? h('div', { class: 's' }, sub) : null);
  root.append(h('div', { class: 'tiles' },
    tile(r.thrust === 'FLEX' ? 'FLEX TEMP' : 'THRUST', r.thrust === 'FLEX' ? `${r.flex}<small>°C</small>` : 'TOGA', r.thrust === 'FLEX' ? `TOGA IF > ${Math.round(r.tmaxFlex)}°C` : 'FULL RATED', 'hl'),
    tile('CONF', r.conf, s.conf === 'OPT' ? 'OPTIMUM' : 'SELECTED', 'hl'),
    tile('THS', r.ths != null ? formatThs(r.ths).replace(' ', '&nbsp;') : '—', r.ths != null ? `TOCG ${fmt(raw.cg, 1)}%` : 'ENTER TOCG'),
    tile('V1', r.v1, 'KT', 'hl'),
    tile('VR', r.vr, 'KT', 'hl'),
    tile('V2', r.v2, 'KT', 'hl'),
  ));

  const msgs = [...r.warnings];
  if (msgs.length) root.append(h('ul', { class: 'msgs' }, msgs.map(m => h('li', { class: 'warn' }, m))));

  root.append(h('div', { class: 'res-actions' },
    h('button', { class: 'btn', onclick: () => copyText(toText(r, raw, s, ac)) }, 'COPY TO DATA'),
    h('button', { class: 'btn', onclick: () => window.print() }, 'PRINT'),
  ));

  // distances
  const row = (name, req, avail) => {
    const m = avail - req;
    const pct = Math.min(100, req / avail * 100);
    const cls = m < 0 ? 'err' : m < 100 ? 'warn' : '';
    return h('tr', {}, h('td', {}, name), h('td', { class: 'num' }, D(req)), h('td', { class: 'num' }, D(avail)),
      h('td', { class: `num ${m < 0 ? 'err' : 'ok'}` }, (m >= 0 ? '+' : '') + D(m)),
      h('td', { style: { width: '30%' } }, h('div', { class: `bar ${cls}` }, h('i', { style: { width: pct + '%' } }))));
  };
  root.append(h('div', { class: 'card' }, h('h4', {}, `DISTANCES (${du})`, h('span', { class: 'muted' }, `LINE-UP −${D(raw.lineupTod)}/${D(raw.lineupAsd)}`)),
    h('div', { class: 'body' }, h('table', { class: 't' },
      h('tr', {}, h('th', {}, ''), h('th', { class: 'num' }, 'REQUIRED'), h('th', { class: 'num' }, 'AVAILABLE'), h('th', { class: 'num' }, 'MARGIN'), h('th', {}, '')),
      row('TOR', r.tor, r.tora), row('TOD', r.tod, r.toda), row('ASD', r.asd, r.asda)))));

  // runway diagram (positions from the start of the runway)
  const lu = raw.lineupTod;
  const total = Math.max(raw.toda, raw.asda) + lu + (s.shift || 0);
  const off = (s.shift || 0) + lu;
  const strips = [];
  if (s.shift) strips.push({ from: 0, to: s.shift, fill: '#141c25', label: 'INTX' });
  strips.push({ from: s.shift || 0, to: raw.tora + (s.shift || 0) + lu, fill: '#2a3644' });
  if (raw.asda > raw.tora) strips.push({ from: raw.tora + off, to: raw.asda + off, fill: 'url(#hatch)', label: 'SWY' });
  if (raw.toda > raw.tora) strips.push({ from: raw.tora + off, to: raw.toda + off, fill: 'none', stroke: '#5d6f84', dash: '4 3', label: raw.asda > raw.tora ? null : 'CWY' });
  const diag = runwayDiagram({
    total, strips, centreTo: raw.tora + off, ident: s.rwy && s.rwy !== 'CUSTOM' ? s.rwy : '',
    markers: [
      { x: off + r.xV1Aeo, label: `V1\u00a0${r.v1}`, color: '#3aa0ff' },
      { x: off + r.lofAeo, label: 'LOF', color: '#34d17f' },
      { x: off + r.tod, label: '35FT/OEI', color: '#ffb020' },
      { x: off + r.asd, label: 'STOP', color: '#ff5468', above: false },
    ],
  });
  root.append(h('div', { class: 'card diagram' }, h('h4', {}, 'RUNWAY'), h('div', { class: 'body' }, diag)));

  // details
  const hw = Math.round(r.headwind), xw = Math.round(r.crosswind);
  root.append(h('div', { class: 'card' }, h('h4', {}, 'DETAILS'), h('div', { class: 'body kv' },
    kv('TOW', `${W(raw.tow)} ${wu}`),
    kv('PERF MTOW', `${W(r.mtow.w)} ${wu} (${r.mtow.limit})`),
    kv('WIND', `${hw >= 0 ? 'HW' : 'TW'} ${Math.abs(hw)} / XW ${Math.abs(xw)} KT`),
    kv('MAX XWIND', `${r.xwMax} KT`),
    kv('PRESS ALT', `${Math.round(r.pa)} FT`),
    kv('TREF / TMAX FLEX', `${Math.round(r.tref)} / ${Math.round(r.tmaxFlex)} °C`),
    kv('2ND SEG GRAD', `${(r.grad2 * 100).toFixed(1)} %`),
    kv('VMCG / VMCA', `${Math.round(r.vmcg)} / ${Math.round(r.vmca)} KT`),
    kv('VS1G', `${Math.round(r.vs1g)} KT`),
    kv('LIFT-OFF GS', `${Math.round(r.gsLof)} KT`),
    kv('BLEEDS', `PACKS ${raw.packs ? 'ON' : 'OFF'} · A/I ${raw.antiIce}`),
    kv('OAT / QNH', `${raw.oat}°C / ${fmtU('press', raw.qnh)} ${unitLabel('press')}`),
  )));

  if (r.perConf && r.perConf.length > 1) {
    root.append(h('div', { class: 'card' }, h('h4', {}, 'CONFIGURATION COMPARISON'), h('div', { class: 'body' }, h('table', { class: 't' },
      h('tr', {}, h('th', {}, 'CONF'), h('th', {}, 'THRUST'), h('th', { class: 'num' }, 'V1'), h('th', { class: 'num' }, 'VR'), h('th', { class: 'num' }, 'V2'), h('th', { class: 'num' }, `MTOW ${wu}`), h('th', {}, 'LIMIT')),
      r.perConf.map(c => h('tr', { class: c.conf === r.conf ? 'sel' : '' },
        h('td', {}, c.conf), h('td', {}, c.ok ? (c.flex ? `FLEX ${c.flex}` : 'TOGA') : h('span', { class: 'err' }, 'N/A')),
        h('td', { class: 'num' }, c.ok ? c.v1 : '—'), h('td', { class: 'num' }, c.ok ? c.vr : '—'), h('td', { class: 'num' }, c.ok ? c.v2 : '—'),
        h('td', { class: 'num' }, W(r.mtowPerConf[c.conf].w)), h('td', {}, r.mtowPerConf[c.conf].limit)))))));
  }
  resultsEl.replaceChildren(root);
  resultsEl.scrollTop = 0;
  if (matchMedia('(max-width: 900px) and (orientation: portrait)').matches) resultsEl.scrollIntoView({ behavior: 'smooth' });
}

function kv(k, v) { return h('div', {}, h('span', {}, k), h('b', {}, v)); }

function mtowCard(m, wu) {
  return h('div', { class: 'card' }, h('h4', {}, 'PERFORMANCE-LIMITED TOW'), h('div', { class: 'body' }, h('table', { class: 't' },
    h('tr', {}, h('th', {}, 'CONF'), h('th', { class: 'num' }, `MAX TOW ${wu}`), h('th', {}, 'LIMIT')),
    Object.entries(m).map(([c, v]) => h('tr', {}, h('td', {}, c), h('td', { class: 'num' }, v.w ? W(v.w) : '—'), h('td', {}, v.limit))))));
}

function toText(r, raw, s, ac) {
  const L = [];
  L.push(`FLYPERF TAKEOFF  ${ac.name}  ${new Date().toISOString().slice(0, 16).replace('T', ' ')}Z`);
  L.push(`${s.icao || '----'} RWY ${s.rwy || '--'}  TORA ${D(raw.tora)}${unitLabel('dist')}  RWYCC ${raw.cond.code} ${raw.cond.label}`);
  L.push(`WIND ${String(s.windDir).padStart(3, '0')}/${s.windSpd}  OAT ${s.oat}  QNH ${fmtU('press', s.qnh)}`);
  L.push(`TOW ${W(raw.tow)}${unitLabel('wt')}  CONF ${r.conf}  ${r.thrust === 'FLEX' ? 'FLEX ' + r.flex : 'TOGA'}`);
  L.push(`V1 ${r.v1}  VR ${r.vr}  V2 ${r.v2}  THS ${r.ths != null ? formatThs(r.ths) : '--'}`);
  L.push(`TOD ${D(r.tod)}/${D(r.toda)}  ASD ${D(r.asd)}/${D(r.asda)}`);
  L.push('FOR FLIGHT SIMULATION USE ONLY');
  return L.join('\n');
}

// boot
loadAirports().then(() => form.refresh());
registerSW();
installHint('TO PERF');
