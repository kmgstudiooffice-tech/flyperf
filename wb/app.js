// W&B — weight & balance / loadsheet module.
import { h, $, settings, Store, Form, toast, registerSW, installHint, copyText, fmtU, unitLabel, openKeypad, toDisplay, fromDisplay, decFor } from '../shared/js/ui.js';
import { mountShell, currentAircraft, importSimbrief, exportTransfer } from '../shared/js/shell.js';
import { computeWB, distributePax, distributeCargo, loadsheetText } from '../shared/js/wb.js';
import { s as S } from '../shared/js/svg.js';
import { thsLabel } from '../shared/js/aircraft.js';

const store = new Store('flyperf.wb', {
  flight: '', from: '', to: '', dow: null, dowCg: null, paxWt: null,
  blockFuel: null, taxiFuel: 200, tripFuel: null, rtow: null,
});

const resultsEl = $('#results');
let form = null;

const Wt = v => fmtU('wt', v);
const kv = (k, v) => h('div', {}, h('span', {}, k), h('b', {}, v));

function totalPax() { const ac = currentAircraft(); return ac.wb.zones.reduce((s, z) => s + (store.get('pax_' + z.id) || 0), 0); }
function totalCargo() { const ac = currentAircraft(); return ac.wb.holds.reduce((s, x) => s + (store.get('cargo_' + x.id) || 0), 0); }

function askTotal(anchor, label, kind, max, cb) {
  const dec = decFor(kind, 0);
  openKeypad(anchor, {
    label, value: null, dec, min: 0, max: kind ? Number(toDisplay(kind, max).toFixed(0)) : max, unit: kind ? unitLabel(kind) : 'PAX',
    onDone: v => cb(kind ? fromDisplay(kind, v) : v),
  });
}

function schema(ac) {
  const seats = ac.wb.zones.reduce((s, z) => s + z.seats, 0);
  const holdMax = ac.wb.holds.reduce((s, x) => s + x.max, 0);
  return [
    {
      title: 'FLIGHT / DRY OPERATING', id: 'flight',
      head: f => h('button', { class: 'btn small', onclick: () => f.patch({ dow: null, dowCg: null }) }, 'DEFAULT DOW'),
      fields: [
        { type: 'text', key: 'flight', label: 'FLIGHT', upper: true, maxlength: 8, placeholder: 'FLT NO' },
        { type: 'text', key: 'from', label: 'FROM', upper: true, maxlength: 4, placeholder: 'ICAO' },
        { type: 'text', key: 'to', label: 'TO', upper: true, maxlength: 4, placeholder: 'ICAO' },
        { type: 'num', key: 'dow', label: 'DOW', kind: 'wt', min: Math.round(ac.wt.dow * 0.8), max: Math.round(ac.wt.dow * 1.2), optional: true },
        { type: 'num', key: 'dowCg', label: 'DOW CG', unit: '%MAC', dec: 1, min: 10, max: 45, optional: true },
        { type: 'info', key: 'dowInfo', label: 'DEFAULT', render: () => `${Wt(ac.wt.dow)} · ${ac.wb.dowCg.toFixed(1)}%` },
      ],
    },
    {
      title: `PASSENGERS (MAX ${seats})`, id: 'pax',
      head: f => h('div', { style: { display: 'flex', gap: '6px' } },
        h('button', { class: 'btn small', onclick: e => askTotal(e.currentTarget, 'TOTAL PAX', null, seats, n => f.patch(Object.fromEntries(Object.entries(distributePax(ac, Math.round(n))).map(([k, v]) => ['pax_' + k, v])))) }, 'TOTAL → DISTRIBUTE')),
      fields: [
        ...ac.wb.zones.map(z => ({ type: 'num', key: 'pax_' + z.id, label: `ZONE ${z.id} (${z.seats})`, unit: 'PAX', min: 0, max: z.seats })),
        { type: 'num', key: 'paxWt', label: 'PAX WEIGHT', kind: 'wt', min: 50, max: 130, optional: true },
        { type: 'info', key: 'paxTot', label: 'TOTAL', render: () => `${totalPax()} PAX` },
      ],
    },
    {
      title: `CARGO / BAGGAGE (MAX ${Wt(holdMax)} ${unitLabel('wt')})`, id: 'cargo',
      head: f => h('div', { style: { display: 'flex', gap: '6px' } },
        h('button', { class: 'btn small', onclick: e => askTotal(e.currentTarget, 'TOTAL CARGO', 'wt', holdMax, kg => f.patch(Object.fromEntries(Object.entries(distributeCargo(ac, kg)).map(([k, v]) => ['cargo_' + k, v])))) }, 'TOTAL → DISTRIBUTE')),
      fields: [
        ...ac.wb.holds.map(x => ({ type: 'num', key: 'cargo_' + x.id, label: `${x.id} (≤${Wt(x.max)})`, kind: 'wt', min: 0, max: x.max })),
        { type: 'info', key: 'cargoTot', label: 'TOTAL', render: () => `${Wt(totalCargo())} ${unitLabel('wt')}` },
      ],
    },
    {
      title: 'FUEL', id: 'fuel',
      fields: [
        { type: 'num', key: 'blockFuel', label: 'BLOCK FUEL', kind: 'wt', min: 0, max: ac.wt.fuelCap },
        { type: 'num', key: 'taxiFuel', label: 'TAXI FUEL', kind: 'wt', min: 0, max: 3000 },
        { type: 'num', key: 'tripFuel', label: 'TRIP FUEL', kind: 'wt', min: 0, max: ac.wt.fuelCap },
        { type: 'info', key: 'tof', label: 'TAKEOFF FUEL', render: st => `${Wt(Math.max(0, (st.blockFuel || 0) - (st.taxiFuel || 0)))} ${unitLabel('wt')}` },
        { type: 'info', key: 'cap', label: 'CAPACITY', render: () => `${Wt(ac.wt.fuelCap)} ${unitLabel('wt')}` },
        { type: 'num', key: 'rtow', label: 'RTOW (PERF)', kind: 'wt', min: Math.round(ac.wt.dow), max: ac.wt.mtow, optional: true },
      ],
    },
  ];
}

function buildForm() {
  const ac = currentAircraft();
  if (form) form.destroy();
  form = new Form($('#form'), store, schema(ac), { onChange: () => recompute() });
}

function inputFor(ac) {
  const st = store.state;
  return {
    dow: st.dow ?? undefined, dowCg: st.dowCg ?? undefined, paxWt: st.paxWt ?? settings.get('paxWt') ?? 84,
    pax: Object.fromEntries(ac.wb.zones.map(z => [z.id, st['pax_' + z.id] || 0])),
    cargo: Object.fromEntries(ac.wb.holds.map(x => [x.id, st['cargo_' + x.id] || 0])),
    blockFuel: st.blockFuel || 0, taxiFuel: st.taxiFuel || 0, tripFuel: st.tripFuel || 0, rtow: st.rtow || undefined,
  };
}

let lastRes = null;
function recompute() {
  const ac = currentAircraft();
  const r = computeWB(ac, inputFor(ac));
  lastRes = r;
  render(ac, r);
}

function render(ac, r) {
  const wu = unitLabel('wt');
  const st = store.state;
  const root = h('div', { class: 'res' });
  const head = h('div', { class: 'res-head' },
    h('h2', {}, `${st.flight || 'LOADSHEET'} ${st.from || '----'}–${st.to || '----'}`),
    h('span', { class: 'tag' }, ac.name),
    h('span', { class: `tag ${r.ok ? 'ok' : 'err'}` }, r.ok ? 'WITHIN LIMITS' : 'CHECK LIMITS'));
  root.append(head);
  const tile = (k, w, cg, max, cls = '') => h('div', { class: `tile ${cls}` }, h('div', { class: 'k' }, k),
    h('div', { class: 'v', html: `${Wt(w)}<small>${wu}</small>` }),
    h('div', { class: 's' }, `${cg != null ? 'CG ' + cg.toFixed(1) + '%' : ''}${max ? ' · MAX ' + Wt(max) : ''}`));
  root.append(h('div', { class: 'tiles compact' },
    tile('ZFW', r.zfw, r.zfwCg, ac.wt.mzfw, r.zfw > ac.wt.mzfw ? 'bad' : 'hl'),
    tile('TOW', r.tow, r.towCg, ac.wt.mtow, r.tow > ac.wt.mtow ? 'bad' : 'hl'),
    tile('LAW', r.lw, r.lwCg, ac.wt.mlw, r.lw > ac.wt.mlw ? 'bad' : 'hl'),
    h('div', { class: 'tile' }, h('div', { class: 'k' }, `${thsLabel(ac)} TO`), h('div', { class: 'v', html: r.thsText.replace(' ', '&nbsp;') }), h('div', { class: 's' }, `TOCG ${r.towCg.toFixed(1)}%MAC`)),
  ));
  const msgs = [...r.errors.map(e => ['err', e]), ...r.warnings.map(w => ['warn', w])];
  if (msgs.length) root.append(h('ul', { class: 'msgs' }, msgs.map(([c, m]) => h('li', { class: c }, m))));

  root.append(h('div', { class: 'res-actions' },
    h('button', { class: 'btn', onclick: () => send(ac, r) }, 'SEND TO PERF / LOADSHEET'),
    h('button', { class: 'btn', onclick: () => copyText(loadsheetText(ac, r, { flight: st.flight, from: st.from, to: st.to, date: new Date().toISOString().slice(0, 10) })) }, 'COPY LOADSHEET'),
    h('button', { class: 'btn', onclick: () => window.print() }, 'PRINT'),
  ));

  // envelope + load diagram side by side on wide screens
  root.append(h('div', { class: 'card' }, h('h4', {}, 'CG ENVELOPE (%MAC)'), h('div', { class: 'body diagram' }, envelopeChart(ac, r)),
    h('div', { class: 'env-legend' },
      h('span', {}, h('i', { style: { background: 'var(--c-blue)' } }), 'TAKEOFF'), h('span', {}, h('i', { style: { background: 'var(--c-green)' } }), 'LANDING'),
      h('span', {}, h('i', { style: { background: 'var(--c-amber)' } }), 'ZFW'), h('span', { class: 'muted' }, 'APPROXIMATE ENVELOPES — SIM USE ONLY'))));

  // weights table
  const row = (n, v, max) => {
    const m = max - v; const pct = Math.min(100, v / max * 100);
    return h('tr', {}, h('td', {}, n), h('td', { class: 'num' }, Wt(v)), h('td', { class: 'num' }, Wt(max)), h('td', { class: `num ${m < 0 ? 'err' : 'ok'}` }, (m >= 0 ? '+' : '') + Wt(m)),
      h('td', { style: { width: '28%' } }, h('div', { class: `bar ${m < 0 ? 'err' : pct > 98 ? 'warn' : ''}` }, h('i', { style: { width: pct + '%' } }))));
  };
  root.append(h('div', { class: 'card' }, h('h4', {}, `WEIGHTS (${wu})`, h('span', { class: r.underload < 0 ? 'err' : 'ok' }, `UNDERLOAD ${Wt(r.underload)} · ${r.limitBy}`)),
    h('div', { class: 'body' }, h('table', { class: 't' },
      h('tr', {}, h('th', {}, ''), h('th', { class: 'num' }, 'ACTUAL'), h('th', { class: 'num' }, 'MAX'), h('th', { class: 'num' }, 'MARGIN'), h('th', {}, '')),
      row('ZFW', r.zfw, ac.wt.mzfw), row('TAXI', r.ramp, ac.wt.mtw), row('TOW', r.tow, ac.wt.mtow), row('LAW', r.lw, ac.wt.mlw)))));

  root.append(h('div', { class: 'card' }, h('h4', {}, 'LOAD DISTRIBUTION'), h('div', { class: 'body diagram' }, loadDiagram(ac, r)),
    h('div', { class: 'body kv' },
      kv('PAYLOAD', `${Wt(r.payload)} ${wu}`), kv('PAX', `${r.paxTotal} × ${Wt(r.paxWt)} ${wu}`), kv('CARGO', `${Wt(r.cargoTotal)} ${wu}`),
      kv('DOW / CG', `${Wt(r.dow)} / ${r.dowCg.toFixed(1)}%`), kv('TOF / TRIP', `${Wt(r.tof)} / ${Wt(r.trip)}`), kv('ALLOWED TOW', `${Wt(r.allowedTow)} ${wu}`))));

  root.append(h('div', { class: 'card' }, h('h4', {}, 'LOADSHEET'), h('div', { class: 'body' }, h('pre', { class: 'sheet' }, loadsheetText(ac, r, { flight: st.flight, from: st.from, to: st.to, date: new Date().toISOString().slice(0, 10) })))));

  const top = resultsEl.scrollTop;
  resultsEl.replaceChildren(root);
  resultsEl.scrollTop = top;
}

function envelopeChart(ac, r) {
  const W = 640, H = 330, L = 56, R = 14, T = 12, B = 34;
  const env = ac.wb.envelopes;
  const all = [...env.takeoff, ...env.landing, ...env.zfw];
  const xMin = Math.floor(Math.min(...all.map(p => p[0]), r.zfwCg, r.towCg, r.lwCg) / 5) * 5 - 2;
  const xMax = Math.ceil(Math.max(...all.map(p => p[0]), r.zfwCg, r.towCg, r.lwCg) / 5) * 5 + 2;
  const yMin = Math.min(...all.map(p => p[1]), r.zfw) * 0.97;
  const yMax = Math.max(ac.wt.mtow, r.tow, r.ramp) * 1.03;
  const X = x => L + (x - xMin) / (xMax - xMin) * (W - L - R);
  const Y = y => T + (1 - (y - yMin) / (yMax - yMin)) * (H - T - B);
  const g = S('svg', { viewBox: `0 0 ${W} ${H}`, class: 'wb-diagram' });
  for (let x = Math.ceil(xMin / 5) * 5; x <= xMax; x += 5) {
    g.append(S('line', { x1: X(x), x2: X(x), y1: T, y2: H - B, stroke: 'var(--grid)' }));
    g.append(S('text', { x: X(x), y: H - B + 16, fill: 'var(--muted)', 'font-size': 11, 'text-anchor': 'middle' }, `${x}%`));
  }
  const step = ac.wt.mtow > 150000 ? 20000 : 5000;
  for (let y = Math.ceil(yMin / step) * step; y <= yMax; y += step) {
    g.append(S('line', { x1: L, x2: W - R, y1: Y(y), y2: Y(y), stroke: 'var(--grid)' }));
    g.append(S('text', { x: L - 6, y: Y(y) + 4, fill: 'var(--muted)', 'font-size': 11, 'text-anchor': 'end' }, `${Math.round(toDisplay('wt', y) / 1000)}t`.replace('t', settings.get('wt') === 'lb' ? 'k' : 't')));
  }
  const poly = (pts, stroke, dash, fill) => S('polygon', { points: pts.map(p => `${X(p[0])},${Y(p[1])}`).join(' '), fill: fill || 'none', stroke, 'stroke-width': 2, 'stroke-dasharray': dash || null });
  g.append(poly(env.takeoff, 'var(--c-blue)', null, 'rgba(40,120,220,.06)'));
  g.append(poly(env.landing, 'var(--c-green)', '6 4'));
  g.append(poly(env.zfw, 'var(--c-amber)', '3 3'));
  // max weight lines
  for (const [w, lab] of [[ac.wt.mtow, 'MTOW'], [ac.wt.mlw, 'MLW'], [ac.wt.mzfw, 'MZFW']]) {
    g.append(S('text', { x: W - R - 2, y: Y(w) - 4, fill: 'var(--dim)', 'font-size': 10, 'text-anchor': 'end', 'font-weight': 700 }, lab));
  }
  g.append(S('polyline', { points: [[r.zfwCg, r.zfw], [r.towCg, r.tow], [r.lwCg, r.lw]].map(p => `${X(p[0])},${Y(p[1])}`).join(' '), fill: 'none', stroke: 'var(--muted)', 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }));
  const pt = (cg, w, color, label) => [S('circle', { cx: X(cg), cy: Y(w), r: 7, fill: color, stroke: 'var(--panel)', 'stroke-width': 2 }),
    S('text', { x: X(cg) + 11, y: Y(w) + 4, fill: color, 'font-size': 12, 'font-weight': 800 }, label)];
  g.append(...pt(r.zfwCg, r.zfw, 'var(--c-amber)', 'ZFW'), ...pt(r.lwCg, r.lw, 'var(--c-green)', 'LAW'), ...pt(r.towCg, r.tow, 'var(--c-blue)', 'TOW'));
  g.append(S('text', { x: 6, y: H - 6, fill: 'var(--dim)', 'font-size': 10, 'font-weight': 700 }, settings.get('wt') === 'lb' ? 'WT ×1000 LB' : 'WT (T)'));
  return g;
}

function loadDiagram(ac, r) {
  const W = 640, H = 150;
  const arms = [...ac.wb.zones.map(z => z.arm), ...ac.wb.holds.map(x => x.arm)];
  const a0 = Math.min(...arms) - 4, a1 = Math.max(...arms) + 4;
  const X = a => 30 + (a - a0) / (a1 - a0) * (W - 60);
  const g = S('svg', { viewBox: `0 0 ${W} ${H}`, class: 'wb-diagram' });
  // fuselage
  g.append(S('path', { d: `M14 75 Q20 30 70 30 H${W - 60} L${W - 10} 60 V90 L${W - 60} 120 H70 Q20 120 14 75 Z`, fill: 'var(--panel2)', stroke: 'var(--line2)', 'stroke-width': 2 }));
  // MAC marker
  const lemac = ac.wb.lemac, temac = lemac + ac.wb.mac;
  g.append(S('rect', { x: X(lemac), y: 22, width: X(temac) - X(lemac), height: 106, fill: 'rgba(40,120,220,.08)', stroke: 'var(--c-blue)', 'stroke-dasharray': '3 3' }));
  g.append(S('text', { x: X(lemac) + 3, y: 18, fill: 'var(--muted)', 'font-size': 9, 'font-weight': 700 }, 'MAC'));
  const zw = (W - 120) / ac.wb.zones.length / 1.15;
  r.zones.forEach(z => {
    const f = z.pax / z.seats;
    const x = X(z.arm) - zw / 2;
    g.append(S('rect', { x, y: 38, width: zw, height: 34, rx: 3, fill: 'var(--panel)', stroke: 'var(--line2)' }));
    g.append(S('rect', { x, y: 38, width: zw * f, height: 34, rx: 3, fill: 'rgba(230,150,30,.45)' }));
    g.append(S('text', { x: x + zw / 2, y: 52, fill: 'var(--text)', 'font-size': 11, 'font-weight': 800, 'text-anchor': 'middle' }, z.id));
    g.append(S('text', { x: x + zw / 2, y: 66, fill: 'var(--muted)', 'font-size': 11, 'text-anchor': 'middle' }, `${z.pax}/${z.seats}`));
  });
  const hw = 62;
  r.holds.forEach(x0 => {
    const f = x0.weight / x0.max;
    const x = X(x0.arm) - hw / 2;
    g.append(S('rect', { x, y: 80, width: hw, height: 32, rx: 3, fill: 'var(--panel)', stroke: 'var(--line2)' }));
    g.append(S('rect', { x, y: 80, width: hw * Math.min(1, f), height: 32, rx: 3, fill: f > 1 ? 'rgba(220,50,60,.6)' : 'rgba(40,120,220,.35)' }));
    g.append(S('text', { x: x + hw / 2, y: 93, fill: 'var(--text)', 'font-size': 10, 'font-weight': 800, 'text-anchor': 'middle' }, x0.id));
    g.append(S('text', { x: x + hw / 2, y: 106, fill: 'var(--muted)', 'font-size': 10, 'text-anchor': 'middle' }, Wt(x0.weight)));
  });
  // CG markers
  const cgArm = pct => lemac + ac.wb.mac * pct / 100;
  for (const [pct, c] of [[r.zfwCg, 'var(--c-amber)'], [r.towCg, 'var(--c-blue)']]) {
    g.append(S('path', { d: `M${X(cgArm(pct))} 124 l-6 10 h12 z`, fill: c }));
  }
  g.append(S('text', { x: X(cgArm(r.towCg)) + 9, y: 143, fill: 'var(--c-blue)', 'font-size': 10, 'font-weight': 800 }, `TOCG ${r.towCg.toFixed(1)}%`));
  return g;
}

function send(ac, r) {
  if (!r.ok) toast('WARNING: LOADSHEET HAS LIMIT EXCEEDANCES', 'warn');
  const st = store.state;
  exportTransfer({ src: 'W&B', ac: ac.id, tow: Math.round(r.tow), towCg: Math.round(r.towCg * 10) / 10, zfw: Math.round(r.zfw), zfwCg: Math.round(r.zfwCg * 10) / 10, lw: Math.round(r.lw), lwCg: Math.round(r.lwCg * 10) / 10, from: st.from, to: st.to, flight: st.flight,
    load: { dow: Math.round(r.dow), dowCg: r.dowCg, paxWt: r.paxWt, pax: Object.fromEntries(r.zones.map(z => [z.id, z.pax])), cargo: Object.fromEntries(r.holds.map(x => [x.id, Math.round(x.weight)])), block: r.block, taxi: r.taxi, trip: r.trip } })
    .then(ok => { if (ok) toast('TO PERF / LDG PERF / LOADSHEET / IN-FLIGHT で「W&B ⇣」を押して取り込み', 'info', 4500); });
}

function applyOfp(o) {
  const ac = currentAircraft();
  buildForm();
  const p = { flight: o.flight || '', from: o.origin || '', to: o.dest || '' };
  if (o.oew) p.dow = o.oew;
  if (o.paxWt) p.paxWt = o.paxWt;
  if (o.pax != null) Object.entries(distributePax(ac, o.pax)).forEach(([k, v]) => { p['pax_' + k] = v; });
  if (o.cargo != null) Object.entries(distributeCargo(ac, o.cargo)).forEach(([k, v]) => { p['cargo_' + k] = v; });
  if (o.block != null) p.blockFuel = o.block;
  if (o.taxi != null) p.taxiFuel = o.taxi;
  if (o.trip != null) p.tripFuel = o.trip;
  form.patch(p);
  if (o.zfw && Math.abs(o.zfw - computeWB(ac, inputFor(ac)).zfw) > 300) toast('ZFW DIFFERS FROM OFP — CHECK DOW', 'warn', 4000);
}

mountShell({
  badge: 'W&B', title: 'WEIGHT & BALANCE',
  actions: [{ label: 'SIMBRIEF', onClick: () => importSimbrief(applyOfp) }],
  onAircraft: () => { buildForm(); recompute(); },
  onSettings: el => {
    const inp = h('input', { type: 'number', value: settings.get('paxWt'), min: 50, max: 130, inputmode: 'numeric' });
    inp.addEventListener('change', () => { settings.set('paxWt', Number(inp.value) || 84); recompute(); });
    el.append(h('div', { class: 'set-row' }, h('label', {}, 'STD PAX WEIGHT (KG)'), inp));
  },
});

$('#btn-clear').addEventListener('click', () => {
  if (!confirm('RESET ALL LOAD DATA?')) return;
  store.reset(); buildForm(); recompute();
});
$('#btn-compute').addEventListener('click', () => lastRes && send(currentAircraft(), lastRes));
settings.on(() => recompute());

buildForm();
recompute();
registerSW();
installHint('W&B');
