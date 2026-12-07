// Home screen of the all-in-one FlyPerf app: app picker + current flight.
import { h, $, fmtU, unitLabel } from './ui.js';
import { mountShell, MODULES, openSync } from './shell.js';
import { getFlight, onFlight, loadSimbrief, SRC_NAMES } from './flight.js';

const SUB = { takeoff: '離陸性能', landing: '着陸性能', wb: '重量重心', loadsheet: 'ロードシート', inflight: '飛行中性能' };

mountShell({ app: null, home: true, badge: 'HOME', title: 'FLYPERF' });

const main = $('#ln-main');
const last = localStorage.getItem('flyperf.lastApp');

const tiles = h('div', { class: 'ln-grid' }, MODULES.map(([id, name]) =>
  h('a', { class: `ln-tile ${id === last ? 'on' : ''}`, href: `./${id}/` },
    h('img', { src: `./${id}/icons/icon-192.png`, alt: '' }),
    h('b', {}, name), h('small', {}, SUB[id]))));

const flightBody = h('div', { class: 'kv' });
const flightHead = h('span', { class: 'muted' });
function drawFlight() {
  const f = getFlight();
  const W = v => (v == null ? '—' : `${fmtU('wt', v)} ${unitLabel('wt')}`);
  const kv = (k, v) => h('div', {}, h('span', {}, k), h('b', {}, v ?? '—'));
  flightBody.replaceChildren(
    kv('FLIGHT', f.flight), kv('ROUTE', f.from || f.to ? `${f.from || '----'} → ${f.to || '----'}` : null), kv('AIRCRAFT', f.ac),
    kv('RWY DEP / ARR', f.depRwy || f.arrRwy ? `${f.depRwy || '--'} / ${f.arrRwy || '--'}` : null),
    kv('TOW', W(f.tow)), kv('LW', W(f.lw)),
    kv('PAX', f.paxTotal != null ? String(f.paxTotal) : null), kv('BLOCK FUEL', W(f.block)),
    kv('CRZ FL', f.crzFl ? 'FL' + Math.round(f.crzFl / 100) : null));
  flightHead.textContent = f._t ? `UPDATED ${new Date(f._t).toLocaleTimeString().slice(0, 5)} · ${SRC_NAMES[f._src] || ''}` : 'NO FLIGHT DATA';
}
drawFlight();
onFlight(drawFlight);

main.append(
  h('section', { class: 'ln-card' }, h('header', {}, h('h2', {}, 'FLYPERF APPS')), tiles),
  h('section', { class: 'ln-card' },
    h('header', {}, h('h2', {}, 'CURRENT FLIGHT'), flightHead),
    h('div', { class: 'ln-body' }, flightBody,
      h('div', { class: 'ln-btns' },
        h('button', { class: 'btn primary', onclick: () => loadSimbrief() }, 'LOAD SIMBRIEF OFP'),
        h('button', { class: 'btn', onclick: () => openSync() }, '⇅ SYNC'),
        h('a', { class: 'btn', href: './?guide=1' }, 'GUIDE')))),
);
