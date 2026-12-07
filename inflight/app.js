// IN-FLIGHT — cruise (optimum / max altitude, LRC), holding and engine-out drift-down.
import { h, $, settings, Store, Form, toast, registerSW, installHint, copyText, fmtU, unitLabel } from '../shared/js/ui.js';
import { mountShell, currentAircraft } from '../shared/js/shell.js';
import { bindApp, r0 } from '../shared/js/flight.js';
import { computeCruise, computeHolding, computeEngineOut, fmtFl, fmtTime } from '../shared/js/perf-inflight.js';
import { isBoeing } from '../shared/js/aircraft.js';
import { s as S } from '../shared/js/svg.js';

const store = new Store('flyperf.ifp', {
  mode: 'CRZ', gw: null, isaDev: 0, ai: 'OFF',
  fl: 350, spd: 'LRC', mach: null, wind: 0, dist: null,
  holdFl: 100, holdTime: 30,
});

const resultsEl = $('#results');
const EMPTY = resultsEl.innerHTML;
const Wt = v => fmtU('wt', v);
const wu = () => unitLabel('wt');
const kv = (k, v) => h('div', {}, h('span', {}, k), h('b', {}, v));
const cell = (k, v, sub, cls = '') => h('div', { class: `tile ${cls}` }, h('div', { class: 'k' }, k), h('div', { class: 'v', html: String(v) }), h('div', { class: 's' }, sub || ' '));
const ac0 = () => currentAircraft();

const schema = [
  {
    title: 'MODE', id: 'mode',
    fields: [{ type: 'seg', key: 'mode', label: '', full: true, options: [['CRZ', 'CRUISE'], ['HOLD', 'HOLDING'], ['EO', 'ENG OUT']], onChange: () => { last = null; resultsEl.innerHTML = EMPTY; compute(true); } }],
  },
  {
    title: 'AIRCRAFT', id: 'ac',
    fields: [
      { type: 'num', key: 'gw', label: 'GROSS WEIGHT', kind: 'wt', min: () => Math.round(ac0().wt.dow * 0.95), max: () => ac0().wt.mtow },
      { type: 'num', key: 'isaDev', label: 'ISA DEV', unit: '°C', min: -30, max: 30, neg: true },
      { type: 'seg', key: 'ai', label: 'ANTI ICE', options: [['OFF', 'OFF'], ['ENG', 'ENG'], ['ENG+WING', 'ENG+WING']], wide: true },
      { type: 'info', key: 'lims', label: 'MTOW / MLW', wide: true, render: () => `${Wt(ac0().wt.mtow)} / ${Wt(ac0().wt.mlw)} ${wu()}` },
    ],
  },
  {
    title: 'FLIGHT', id: 'crz',
    fields: [
      { type: 'num', key: 'fl', label: 'FLIGHT LEVEL', labelFn: st => (st.mode === 'EO' ? 'EO START FL' : 'FLIGHT LEVEL'), unit: 'FL', min: 100, max: () => Math.floor(ac0().crz.ceil / 100), show: st => st.mode !== 'HOLD' },
      { type: 'seg', key: 'spd', label: 'SPEED', options: [['LRC', 'LRC'], ['MRC', 'MRC'], ['MACH', 'MACH']], wide: true, show: st => st.mode === 'CRZ' },
      { type: 'num', key: 'mach', label: 'MACH', unit: 'M', dec: 3, min: 0.5, max: () => ac0().crz.mmo, show: st => st.mode === 'CRZ' && st.spd === 'MACH', optional: true },
      { type: 'num', key: 'wind', label: 'WIND (+TL / −HD)', unit: 'kt', min: -250, max: 250, neg: true, show: st => st.mode === 'CRZ' },
      { type: 'num', key: 'dist', label: 'DISTANCE (GND)', unit: 'NM', min: 0, max: 9000, optional: true, show: st => st.mode === 'CRZ' },
      { type: 'num', key: 'holdFl', label: 'HOLDING FL', unit: 'FL', min: 15, max: 410, show: st => st.mode === 'HOLD' },
      { type: 'num', key: 'holdTime', label: 'HOLDING TIME', unit: 'MIN', min: 1, max: 300, show: st => st.mode === 'HOLD' },
    ],
  },
];

const form = new Form($('#form'), store, schema, { onChange: () => { if (last) compute(true); } });
let last = null;

mountShell({
  app: 'inflight', badge: 'IN-FLIGHT', title: 'IN-FLIGHT PERFORMANCE',
  onAircraft: () => { form.refresh(); if (last) compute(true); },
});


bindApp({
  src: 'inflight', store, watch: ['fl', 'wind', 'dist', 'isaDev'],
  onAircraft: () => form.refresh(),
  pull: (ch, f) => {
    const p = {};
    if (ch.has('tow') && f.tow != null) p.gw = Math.round(f.tow);
    if (ch.has('crzFl') && f.crzFl) p.fl = Math.round(f.crzFl / 100);
    if (ch.has('wind') && f.wind != null) p.wind = Math.round(f.wind);
    if (ch.has('dist') && f.dist != null) p.dist = Math.round(f.dist);
    if (ch.has('isaDev') && f.isaDev != null) p.isaDev = Math.round(f.isaDev);
    return { patch: p, after: () => { if (last) compute(true); } };
  },
  push: st => ({ crzFl: st.fl ? st.fl * 100 : undefined, wind: r0(st.wind), dist: r0(st.dist), isaDev: r0(st.isaDev) }),
});

$('#btn-clear').addEventListener('click', () => {
  if (!confirm('CLEAR ALL IN-FLIGHT INPUTS?')) return;
  store.reset(); last = null; resultsEl.innerHTML = EMPTY;
});
$('#btn-compute').addEventListener('click', () => compute());
settings.on(() => { if (last) compute(true); });

function compute(quiet = false) {
  const s = store.state;
  const ac = ac0();
  if (!s.gw) { if (!quiet) toast('MISSING: GROSS WEIGHT', 'err'); return; }
  const base = { W: s.gw, isaDev: s.isaDev || 0, ai: s.ai };
  let root;
  if (s.mode === 'CRZ') {
    if (!s.fl) { if (!quiet) toast('MISSING: FLIGHT LEVEL', 'err'); return; }
    if (s.spd === 'MACH' && !s.mach) { if (!quiet) toast('MISSING: MACH', 'err'); return; }
    const r = computeCruise(ac, { ...base, ft: s.fl * 100, mode: s.spd, mach: s.mach, wind: s.wind || 0, dist: s.dist || 0 });
    root = renderCruise(ac, r);
  } else if (s.mode === 'HOLD') {
    const r = computeHolding(ac, { ...base, ft: s.holdFl * 100, time: s.holdTime || 30 });
    root = renderHolding(ac, r);
  } else {
    if (!s.fl) { if (!quiet) toast('MISSING: FLIGHT LEVEL', 'err'); return; }
    const r = computeEngineOut(ac, { ...base, ft: s.fl * 100 });
    root = renderEo(ac, r);
  }
  last = true;
  const top = resultsEl.scrollTop;
  resultsEl.replaceChildren(root);
  resultsEl.scrollTop = quiet ? top : 0;
  if (!quiet && matchMedia('(max-width: 900px) and (orientation: portrait)').matches) resultsEl.scrollIntoView({ behavior: 'smooth' });
}

function header(title, ac, r, text) {
  return h('div', { class: 'res-head' },
    h('h2', {}, title),
    h('span', { class: 'tag' }, ac.name),
    h('span', { class: 'tag' }, `ISA${r.isaDev >= 0 ? '+' : ''}${r.isaDev}`),
    r.ai !== 'OFF' ? h('span', { class: 'tag' }, `A-ICE ${r.ai}`) : null,
    h('span', { class: `tag ${r.ok ? 'ok' : 'err'}` }, r.ok ? 'OK' : 'CHECK'),
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn small', onclick: () => copyText(text) }, 'COPY'),
    h('button', { class: 'btn small', onclick: () => window.print() }, 'PRINT'));
}

function msgs(r) {
  const m = [...r.errors.map(e => ['err', e]), ...r.warnings.map(w => ['warn', w])];
  return m.length ? h('ul', { class: 'msgs' }, m.map(([c, t]) => h('li', { class: c }, t))) : null;
}

const stamp = () => new Date().toISOString().slice(0, 16).replace('T', ' ') + 'Z';

// ---------------------------------------------------------------- cruise
function renderCruise(ac, r) {
  const p = r.sel;
  const text = [
    `FLYPERF IN-FLIGHT CRUISE  ${ac.name}  ${stamp()}`,
    `GW ${Wt(r.W)}${wu()}  ISA${r.isaDev >= 0 ? '+' : ''}${r.isaDev}  ${r.mode}`,
    `OPT ${r.opt ? fmtFl(r.opt.ft) : '---'}  MAX ${fmtFl(r.lim.max)} (${r.lim.limit})`,
    `${fmtFl(r.ft)}  M${p.M.toFixed(3)}  IAS ${Math.round(p.cas)}  TAS ${Math.round(p.tas)}  FF ${Wt(p.ff)}${wu()}/H`,
    r.trip ? `${r.trip.dist} NM: FUEL ${Wt(r.trip.fuel)}${wu()}  TIME ${fmtTime(r.trip.time)}  END WT ${Wt(r.trip.endW)}` : '',
    'FOR FLIGHT SIMULATION USE ONLY',
  ].filter(Boolean).join('\n');
  const root = h('div', { class: 'res' }, header(`CRUISE ${fmtFl(r.ft)}`, ac, r, text));
  root.append(h('div', { class: 'tiles compact' },
    cell('OPT FL', r.opt ? fmtFl(r.opt.ft) : '—', r.mode, 'hl'),
    cell('MAX FL', fmtFl(r.lim.max), r.lim.limit, r.ft > r.lim.max + 50 ? 'bad' : 'hl'),
    cell(r.mode === 'MACH' ? 'MACH' : `${r.mode} MACH`, `M${p.M.toFixed(3).slice(1)}`, `IAS ${Math.round(p.cas)} · TAS ${Math.round(p.tas)}`, 'hl'),
    cell('FUEL FLOW', `${Wt(p.ff)}<small>${wu()}/H</small>`, `${Wt(p.ffEng)} /ENG`),
    cell('SPEC RANGE', `${(p.sr / (settings.get('wt') === 'lb' ? 2.20462 : 1)).toFixed(1)}`, `NM/1000${wu()} · GND ${(p.gsr / (settings.get('wt') === 'lb' ? 2.20462 : 1)).toFixed(1)}`),
  ));
  const m = msgs(r); if (m) root.append(m);

  if (r.trip) {
    root.append(h('div', { class: 'card' }, h('h4', {}, `FUEL / TIME · ${r.trip.dist} NM AT ${fmtFl(r.ft)}`), h('div', { class: 'body kv' },
      kv('FUEL', `${Wt(r.trip.fuel)} ${wu()}`), kv('TIME', fmtTime(r.trip.time)), kv('END WEIGHT', `${Wt(r.trip.endW)} ${wu()}`),
      kv('GROUND SPEED', `${Math.round(p.gs)} KT`), kv('WIND', `${r.wind >= 0 ? 'TL' : 'HD'} ${Math.abs(r.wind)} KT`), kv('AVG FF', `${Wt(r.trip.fuel / r.trip.time)} ${wu()}/H`),
    ), h('div', { class: 'body muted', style: { fontSize: '11px', paddingTop: 0 } }, 'LEVEL CRUISE ONLY — CLIMB / DESCENT / RESERVES NOT INCLUDED')));
  }

  const best = Math.max(...r.rows.map(x => x.sr));
  const selFt = r.rows.reduce((bf, x) => (Math.abs(x.ft - r.ft) < Math.abs(bf - r.ft) ? x.ft : bf), r.rows[0].ft);
  const optFt = r.opt ? r.rows.reduce((b, x) => (Math.abs(x.ft - r.opt.ft) < Math.abs(b - r.opt.ft) ? x.ft : b), r.rows[0].ft) : null;
  root.append(h('div', { class: 'card' }, h('h4', {}, `ALTITUDE TABLE · ${r.mode}`, h('span', { class: 'muted' }, `GW ${Wt(r.W)} ${wu()}`)), h('div', { class: 'body' }, h('table', { class: 't' },
    h('tr', {}, h('th', {}, 'FL'), h('th', { class: 'num' }, 'MACH'), h('th', { class: 'num' }, 'IAS'), h('th', { class: 'num' }, 'TAS'), h('th', { class: 'num' }, `FF ${wu()}/H`), h('th', { class: 'num' }, 'BUFFET'), h('th', {}, 'SPECIFIC RANGE'), h('th', {}, '')),
    r.rows.map(x => h('tr', { class: x.ft === selFt ? 'sel' : '' },
      h('td', {}, fmtFl(x.ft)), h('td', { class: 'num' }, x.M.toFixed(3)), h('td', { class: 'num' }, Math.round(x.cas)), h('td', { class: 'num' }, Math.round(x.tas)),
      h('td', { class: 'num' }, Wt(x.ff)), h('td', { class: `num ${x.buffetG < 1.3 ? 'err' : ''}` }, `${x.buffetG.toFixed(2)}G`),
      h('td', { style: { width: '22%' } }, h('div', { class: `bar ${x.above ? 'err' : ''}` }, h('i', { style: { width: Math.max(0, (x.sr / best - 0.7) / 0.3 * 100) + '%' } }))),
      h('td', { class: x.above ? 'err' : 'ok' }, x.above ? 'ABOVE MAX' : x.ft === optFt ? 'OPT' : ''))),
  ))));

  root.append(h('div', { class: 'card' }, h('h4', {}, 'ALTITUDE LIMITS'), h('div', { class: 'body kv' },
    kv('BUFFET (1.3 G)', fmtFl(r.lim.buffet)), kv('THRUST (300 FPM)', fmtFl(r.lim.thrust)), kv('CERTIFIED', fmtFl(r.lim.ceiling)),
    kv('SEL FL BUFFET MARGIN', `${p.buffetG.toFixed(2)} G`), kv('RESIDUAL CLIMB', `${Math.max(0, Math.round(p.roc / 10) * 10)} FPM`), kv('MMO / VMO', `M${ac.crz.mmo.toFixed(2)} / ${ac.crz.vmo} KT`),
  )));
  return root;
}

// ---------------------------------------------------------------- holding
function renderHolding(ac, r) {
  const p = r.p;
  const text = [
    `FLYPERF IN-FLIGHT HOLDING  ${ac.name}  ${stamp()}`,
    `GW ${Wt(r.W)}${wu()}  ${fmtFl(r.ft)}`,
    `SPEED ${Math.round(p.cas)} KT (M${p.M.toFixed(2)})  FF ${Wt(p.ff)}${wu()}/H`,
    `${r.time} MIN: FUEL ${Wt(r.fuel)}${wu()}  END WT ${Wt(r.endW)}`,
    'FOR FLIGHT SIMULATION USE ONLY',
  ].join('\n');
  const root = h('div', { class: 'res' }, header(`HOLDING ${fmtFl(r.ft)}`, ac, { ...r, isaDev: store.get('isaDev') || 0, ai: store.get('ai') }, text));
  root.append(h('div', { class: 'tiles compact' },
    cell(isBoeing(ac) ? 'HOLD SPEED' : 'GREEN DOT', `${Math.round(p.cas)}<small>KT</small>`, `M${p.M.toFixed(2)} · TAS ${Math.round(p.tas)}`, p.overLimit ? 'bad' : 'hl'),
    cell('FUEL FLOW', `${Wt(p.ff)}<small>${wu()}/H</small>`, `${Wt(p.ffEng)} /ENG`),
    cell(`FUEL ${r.time} MIN`, `${Wt(r.fuel)}<small>${wu()}</small>`, `END WT ${Wt(r.endW)}`, 'hl'),
    cell('ICAO MAX', p.icaoLimit ? `${p.icaoLimit}<small>KT</small>` : 'M.83', fmtFl(r.ft)),
    cell('LEG / LAP', `${r.legMin}<small>MIN</small>`, `≈ ${r.lapMin} MIN PER PATTERN`),
  ));
  const m = msgs(r); if (m) root.append(m);
  root.append(h('div', { class: 'card' }, h('h4', {}, 'HOLDING TABLE', h('span', { class: 'muted' }, `GW ${Wt(r.W)} ${wu()} · MIN DRAG SPEED`)), h('div', { class: 'body' }, h('table', { class: 't' },
    h('tr', {}, h('th', {}, 'FL'), h('th', { class: 'num' }, 'IAS'), h('th', { class: 'num' }, 'MACH'), h('th', { class: 'num' }, 'TAS'), h('th', { class: 'num' }, `FF ${wu()}/H`), h('th', { class: 'num' }, `FUEL ${r.time} MIN`), h('th', { class: 'num' }, 'ICAO MAX')),
    r.rows.map(x => h('tr', { class: Math.abs(x.ft - r.ft) < 2500 ? 'sel' : '' },
      h('td', {}, fmtFl(x.ft)), h('td', { class: `num ${x.overLimit ? 'warn' : ''}` }, Math.round(x.cas)), h('td', { class: 'num' }, x.M.toFixed(2)), h('td', { class: 'num' }, Math.round(x.tas)),
      h('td', { class: 'num' }, Wt(x.ff)), h('td', { class: 'num' }, Wt(x.ff * r.time / 60)), h('td', { class: 'num' }, x.icaoLimit || 'M.83'))),
  )), h('div', { class: 'body muted', style: { fontSize: '11px', paddingTop: 0 } }, 'INCLUDES 5 % FOR TURNS. CLEAN CONFIGURATION.')));
  return root;
}

// ---------------------------------------------------------------- engine out
function renderEo(ac, r) {
  const gdName = isBoeing(ac) ? 'E/O SPEED' : 'GREEN DOT';
  const text = [
    `FLYPERF IN-FLIGHT ENGINE OUT  ${ac.name}  ${stamp()}`,
    `GW ${Wt(r.W)}${wu()}  ISA${r.isaDev >= 0 ? '+' : ''}${r.isaDev}  FROM ${fmtFl(r.ft)}`,
    `${gdName} ${Math.round(r.gd)} KT  GROSS CEILING ${fmtFl(r.ceil.gross)}  NET LEVEL OFF ${fmtFl(r.ceil.net)}`,
    `DRIFT DOWN TO NET LEVEL OFF: ${Math.round(r.netProf.dist)} NM / ${Math.round(r.netProf.time)} MIN`,
    'FOR FLIGHT SIMULATION USE ONLY',
  ].join('\n');
  const root = h('div', { class: 'res' }, header(`ENGINE OUT · ${fmtFl(r.ft)}`, ac, r, text));
  root.append(h('div', { class: 'tiles compact' },
    cell(gdName, `${Math.round(r.gd)}<small>KT</small>`, 'DRIFT DOWN SPEED', 'hl'),
    cell('GROSS CEILING', fmtFl(r.ceil.gross), 'MCT · MIN DRAG', 'hl'),
    cell('NET LEVEL OFF', fmtFl(r.ceil.net), `GROSS − ${(r.ceil.netMargin * 100).toFixed(1)} %`, 'hl'),
    cell('DRIFT DOWN', `${Math.round(r.netProf.dist)}<small>NM</small>`, `${Math.round(r.netProf.time)} MIN TO NET LEVEL`),
    cell('EO FUEL FLOW', `${Wt(r.eoCruise.ff)}<small>${wu()}/H</small>`, `AT ${fmtFl(r.eoCruise.ft)} · ${Math.round(r.eoCruise.cas)} KT`),
  ));
  const m = msgs(r); if (m) root.append(m);
  root.append(h('div', { class: 'card' }, h('h4', {}, 'DRIFT DOWN PROFILE'), h('div', { class: 'body diagram' }, driftChart(r)),
    h('div', { class: 'env-legend' }, h('span', {}, h('i', { style: { background: 'var(--c-blue)' } }), 'GROSS'), h('span', {}, h('i', { style: { background: 'var(--c-amber)' } }), 'NET (OBSTACLE CLEARANCE)'))));
  root.append(h('div', { class: 'card' }, h('h4', {}, 'EO CEILING vs WEIGHT', h('span', { class: 'muted' }, `ISA${r.isaDev >= 0 ? '+' : ''}${r.isaDev}`)), h('div', { class: 'body' }, h('table', { class: 't' },
    h('tr', {}, h('th', {}, `WEIGHT ${wu()}`), h('th', { class: 'num' }, gdName), h('th', { class: 'num' }, 'GROSS'), h('th', { class: 'num' }, 'NET')),
    r.rows.map(x => h('tr', { class: Math.abs(x.W - r.W) < (r.rows[1]?.W - r.rows[0]?.W || 1e9) / 2 ? 'sel' : '' },
      h('td', {}, Wt(x.W)), h('td', { class: 'num' }, `${Math.round(x.gd)} KT`), h('td', { class: 'num' }, fmtFl(x.gross)), h('td', { class: 'num' }, fmtFl(x.net))))))));
  root.append(h('div', { class: 'card' }, h('h4', {}, 'PROCEDURE (SIMPLIFIED)'), h('div', { class: 'body' }, h('ol', { class: 'proc' },
    h('li', {}, 'THRUST LEVERS MCT / CON — A/THR OFF'),
    h('li', {}, `SPEED ${gdName} ${Math.round(r.gd)} KT (DRIFT DOWN)`),
    h('li', {}, `DESCEND TO ${fmtFl(Math.floor(r.ceil.gross / 1000) * 1000)} OR BELOW — CHECK MSA / NET PROFILE`),
    h('li', {}, 'AFTER LEVEL OFF: EO LRC, CONSIDER DIVERSION')))));
  return root;
}

function driftChart(r) {
  const W = 640, H = 230, L = 52, R = 14, T = 12, B = 30;
  const xMax = Math.max(50, r.grossProf.dist, r.netProf.dist) * 1.08;
  const yMax = Math.ceil((r.ft + 2000) / 5000) * 5000;
  const yMin = Math.max(0, Math.floor((r.ceil.net - 4000) / 5000) * 5000);
  const X = x => L + x / xMax * (W - L - R);
  const Y = y => T + (1 - (y - yMin) / (yMax - yMin)) * (H - T - B);
  const g = S('svg', { viewBox: `0 0 ${W} ${H}` });
  for (let y = yMin; y <= yMax; y += 5000) {
    g.append(S('line', { x1: L, x2: W - R, y1: Y(y), y2: Y(y), stroke: 'var(--grid)' }));
    g.append(S('text', { x: L - 6, y: Y(y) + 4, fill: 'var(--muted)', 'font-size': 11, 'text-anchor': 'end' }, fmtFl(y)));
  }
  const xs = xMax > 400 ? 100 : xMax > 150 ? 50 : 20;
  for (let x = 0; x <= xMax; x += xs) {
    g.append(S('line', { x1: X(x), x2: X(x), y1: T, y2: H - B, stroke: 'var(--grid)' }));
    g.append(S('text', { x: X(x), y: H - B + 16, fill: 'var(--muted)', 'font-size': 11, 'text-anchor': 'middle' }, `${x}`));
  }
  g.append(S('text', { x: W - R, y: H - 4, fill: 'var(--dim)', 'font-size': 10, 'text-anchor': 'end', 'font-weight': 700 }, 'NM'));
  const line = (prof, col, dash) => {
    const pts = [...prof.pts.map(p => [p.x, p.ft]), [xMax, prof.level]];
    return S('polyline', { points: pts.map(([x, y]) => `${X(x)},${Y(y)}`).join(' '), fill: 'none', stroke: col, 'stroke-width': 2.5, 'stroke-dasharray': dash || null });
  };
  g.append(line(r.grossProf, 'var(--c-blue)'), line(r.netProf, 'var(--c-amber)', '6 4'));
  for (const [y, lab, col] of [[r.ceil.gross, 'GROSS CEILING', 'var(--c-blue)'], [r.ceil.net, 'NET LEVEL OFF', 'var(--c-amber)']]) {
    g.append(S('text', { x: W - R - 2, y: Y(y) - 5, fill: col, 'font-size': 10, 'font-weight': 800, 'text-anchor': 'end' }, `${lab} ${fmtFl(y)}`));
  }
  g.append(S('circle', { cx: X(0), cy: Y(r.ft), r: 5, fill: 'var(--c-red)' }));
  g.append(S('text', { x: X(0) + 8, y: Y(r.ft) - 6, fill: 'var(--c-red)', 'font-size': 11, 'font-weight': 800 }, 'ENG FAIL'));
  return g;
}

registerSW();
installHint('IN-FLIGHT');
