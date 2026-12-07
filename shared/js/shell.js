// App shell shared by the separate modules: top bar, settings, imports,
// cross-app transfer, and the airport/runway + weather panels.

import { h, $, settings, modal, toast, Store, online, copyText, readClipboard, fmtU, esc, isStandalone } from './ui.js';
import { listAircraft, getAircraft } from './aircraft.js';
import { loadAirports, findAirport, searchAirports, saveUserRunway, deleteUserRunway } from './airports.js';
import { parseMetar, fetchMetar } from './metar.js';
import { loadSimbrief, autoSimbrief, syncCode, importCode, getFlight, onFlight, SRC_NAMES, clearFlight } from './flight.js';
import { CONTAMINANTS, rwycc, RWYCC_TEXT, contaminant } from './rwycond.js';
import { windComponents } from './atmos.js';

export const VERSION = '1.3.1';

export function currentAircraft() { return getAircraft(settings.get('aircraft')); }

// ------------------------------------------------------------ top bar
export const MODULES = [['takeoff', 'TO PERF'], ['landing', 'LDG PERF'], ['wb', 'W&B'], ['loadsheet', 'LOADSHEET'], ['inflight', 'IN-FLIGHT']];

// All-in-one mode: running in a browser tab, or inside the FlyPerf suite home
// screen app (portal launched standalone) — modules share storage there.
export function isSuite() {
  try { if (sessionStorage.getItem('flyperf.suite') === '1') return true; } catch { /* */ }
  return !isStandalone();
}

function openSwitcher(current) {
  const m = modal({
    title: 'FLYPERF APPS',
    body: el => {
      const grid = h('div', { class: 'switcher' });
      for (const [id, name] of MODULES) {
        grid.append(h('a', { class: `sw-item ${id === current ? 'on' : ''}`, href: `../${id}/` }, h('img', { src: `../${id}/icons/icon-192.png`, alt: '' }), h('span', {}, name)));
      }
      el.append(grid, h('div', { style: { marginTop: '12px' } }, h('a', { class: 'btn small', href: '../' }, 'HOME')));
    },
  });
  return m;
}

export function mountShell({ app, home = false, badge, title, actions = [], onAircraft, onSettings }) {
  if (app) { try { localStorage.setItem('flyperf.lastApp', app); } catch { /* */ } }
  const sel = h('select', { class: 'ac-select', 'aria-label': 'Aircraft' },
    listAircraft().map(a => h('option', { value: a.id }, `${a.name}  (${a.engine})`)));
  sel.value = settings.get('aircraft');
  sel.addEventListener('change', () => { settings.set('aircraft', sel.value); onAircraft && onAircraft(currentAircraft()); });
  settings.on(keys => { if (keys.includes('aircraft')) sel.value = settings.get('aircraft'); });

  const bar = $('#topbar');
  const suite = isSuite();
  bar.append(...[
    suite && !home ? h('button', { class: 'icon-btn top apps-btn', 'aria-label': 'Apps', title: 'APPS', onclick: () => openSwitcher(app) }, appsIcon()) : null,
    h('div', { class: 'brand' }, h('span', { class: 'badge' }, badge), h('span', { class: 'title' }, 'FlyPerf')),
    h('div', { class: 'ac-wrap' }, sel),
    h('div', { class: 'spacer' }),
    h('button', { class: 'btn top', onclick: () => loadSimbrief(), title: 'Load latest SimBrief OFP into all apps' }, 'SIMBRIEF'),
    h('button', { class: 'btn top', onclick: () => openSync(), title: 'Sync flight data' }, '⇅ SYNC'),
    ...actions.map(a => h('button', { class: `btn top ${a.primary ? 'primary' : ''}`, onclick: a.onClick, title: a.title || a.label }, a.label)),
    h('button', { class: 'icon-btn top', 'aria-label': 'Day / night', title: 'DAY / NIGHT', onclick: () => settings.set('theme', settings.get('theme') === 'night' ? 'day' : 'night') }, themeIcon()),
    h('button', { class: 'icon-btn top', 'aria-label': 'Settings', onclick: () => openSettings(onSettings) }, '⚙'),
  ].filter(Boolean));
  const net = h('span', { class: 'net' });
  online(net);
  const syncEl = h('button', { class: 'sync-st', onclick: () => openSync() });
  const drawSync = () => {
    const f = getFlight();
    const t = f._t ? new Date(f._t) : null;
    const id = [f.flight, f.from && f.to ? `${f.from}-${f.to}` : f.from || f.to].filter(Boolean).join(' ');
    syncEl.textContent = t ? `⇅ ${id || 'FLIGHT'} · ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')} ${SRC_NAMES[f._src] || ''}` : '⇅ NO FLIGHT DATA';
  };
  drawSync(); onFlight(drawSync);
  $('#statusbar').append(
    h('span', { class: 'sim-only' }, 'FOR FLIGHT SIMULATION USE ONLY — NOT FOR REAL-WORLD OPERATIONS'),
    h('span', { class: 'spacer' }),
    syncEl, net, h('span', { class: 'ver' }, `v${VERSION}`),
  );
  autoSimbrief();
}

function appsIcon() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20'); svg.setAttribute('width', '18'); svg.setAttribute('height', '18');
  svg.innerHTML = [2, 8, 14].flatMap(y => [2, 8, 14].map(x => `<rect x="${x}" y="${y}" width="4" height="4" rx="1" fill="currentColor"/>`)).join('');
  return svg;
}

// ------------------------------------------------------------ sync dialog
export function openSync() {
  const f = getFlight();
  const kvr = (k, v) => h('div', {}, h('span', {}, k), h('b', {}, v ?? '—'));
  const fmtW = v => (v == null ? '—' : fmtU('wt', v));
  const ta = h('textarea', { rows: 3, placeholder: 'FLYPERF:… (SYNC コードを貼り付け)', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
  const doImport = text => {
    const n = importCode(text);
    if (n < 0) { toast('INVALID SYNC CODE', 'err'); return false; }
    toast(n ? `SYNC CODE IMPORTED (${n} ITEMS)` : 'ALREADY UP TO DATE', n ? 'ok' : 'info');
    return true;
  };
  const m = modal({
    title: 'FLIGHT DATA SYNC',
    wide: true,
    body: el => {
      el.append(
        h('div', { class: 'kv sync-kv' },
          kvr('FLIGHT', f.flight), kvr('ROUTE', f.from || f.to ? `${f.from || '----'} → ${f.to || '----'}` : null), kvr('AIRCRAFT', f.ac),
          kvr('RWY DEP / ARR', f.depRwy || f.arrRwy ? `${f.depRwy || '--'} / ${f.arrRwy || '--'}` : null),
          kvr('ZFW', fmtW(f.zfw)), kvr('TOW', fmtW(f.tow)), kvr('LW', fmtW(f.lw)),
          kvr('PAX / CARGO', f.paxTotal != null ? `${f.paxTotal} / ${fmtW(f.cargoTotal)}` : null),
          kvr('BLOCK / TRIP', f.block != null ? `${fmtW(f.block)} / ${fmtW(f.trip)}` : null),
          kvr('CRZ FL', f.crzFl ? 'FL' + Math.round(f.crzFl / 100) : null),
          kvr('LAST UPDATE', f._t ? `${new Date(f._t).toLocaleTimeString()} ${SRC_NAMES[f._src] || ''}` : null)),
        h('div', { class: 'sync-btns' },
          h('button', { class: 'btn primary', onclick: () => { loadSimbrief(); m.close(); } }, 'LOAD SIMBRIEF OFP'),
          h('button', { class: 'btn', onclick: () => copyText(syncCode()) }, 'COPY SYNC CODE'),
          h('button', { class: 'btn', onclick: async () => { const c = await readClipboard(); if (c && doImport(c)) m.close(); else if (!c) toast('PASTE THE CODE BELOW', 'info'); } }, 'PASTE SYNC CODE'),
          h('button', { class: 'btn danger', onclick: () => { if (confirm('START A NEW FLIGHT? (SHARED FLIGHT DATA IS CLEARED)')) { clearFlight('code'); m.close(); } } }, 'NEW FLIGHT')),
        ta,
        h('p', { class: 'note' },
          '入力したフライト情報（便名・空港・滑走路・METAR・重量・旅客/貨物/燃料・巡航高度など）は全アプリで共通化されます。',
          h('br'), '・統合アプリ「FlyPerf」（ポータルをホーム画面に追加）やブラウザでは自動で同期されます。',
          h('br'), '・個別にホーム画面へ追加したアプリは iOS の仕様で保存領域が分かれるため、SIMBRIEF で同じ OFP を読み込むか、COPY SYNC CODE → 別アプリで PASTE SYNC CODE で同期してください。'),
      );
    },
    actions: [{ label: 'CLOSE' }, { label: 'IMPORT PASTED CODE', primary: true, onClick: () => (ta.value.trim() ? doImport(ta.value) : (toast('NO CODE', 'warn'), false)) }],
  });
}

function themeIcon() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20'); svg.setAttribute('width', '18'); svg.setAttribute('height', '18');
  svg.innerHTML = '<circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10 2.5a7.5 7.5 0 0 1 0 15z" fill="currentColor"/>';
  return svg;
}

function autoSeg() {
  const wrap = h('div', { class: 'seg' });
  const draw = () => { wrap.innerHTML = ''; [['ON', true], ['OFF', false]].forEach(([l, v]) => wrap.append(h('button', { class: settings.get('simbriefAuto') === v ? 'on' : '', onclick: () => { settings.set('simbriefAuto', v); draw(); } }, l))); };
  draw();
  return wrap;
}

function themeSeg() {
  const wrap = h('div', { class: 'seg' });
  const draw = () => { wrap.innerHTML = ''; [['day', 'DAY'], ['night', 'NIGHT']].forEach(([v, l]) => wrap.append(h('button', { class: settings.get('theme') === v ? 'on' : '', onclick: () => { settings.set('theme', v); draw(); } }, l))); };
  draw();
  return wrap;
}

export function openSettings(extra) {
  const segs = (key, opts) => {
    const wrap = h('div', { class: 'seg' });
    const draw = () => { wrap.innerHTML = ''; for (const o of opts) wrap.append(h('button', { class: settings.get(key) === o ? 'on' : '', onclick: () => { settings.set(key, o); draw(); } }, o)); };
    draw();
    return wrap;
  };
  const sb = h('input', { type: 'text', value: settings.get('simbriefUser') || '', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: 'username or pilot ID' });
  const kp = h('div', { class: 'seg' });
  const drawKp = () => { kp.innerHTML = ''; [['ON', true], ['OFF', false]].forEach(([l, v]) => kp.append(h('button', { class: settings.get('keypad') === v ? 'on' : '', onclick: () => { settings.set('keypad', v); drawKp(); } }, l))); };
  drawKp();
  modal({
    title: 'SETTINGS',
    body: el => {
      el.append(
        h('div', { class: 'set-row' }, h('label', {}, 'WEIGHT'), segs('wt', ['kg', 'lb'])),
        h('div', { class: 'set-row' }, h('label', {}, 'DISTANCE'), segs('dist', ['m', 'ft'])),
        h('div', { class: 'set-row' }, h('label', {}, 'PRESSURE'), segs('press', ['hPa', 'inHg'])),
        h('div', { class: 'set-row' }, h('label', {}, 'ON-SCREEN KEYPAD'), kp),
        h('div', { class: 'set-row' }, h('label', {}, 'DISPLAY'), themeSeg()),
        h('div', { class: 'set-row' }, h('label', {}, 'SIMBRIEF USER'), sb),
        h('div', { class: 'set-row' }, h('label', {}, 'AUTO LOAD NEW OFP'), autoSeg()),
      );
      if (extra) extra(el);
      el.append(h('p', { class: 'note' },
        'FlyPerf はフライトシミュレーター専用の簡易性能計算ツールです。計算値は公開情報をもとにした近似モデルであり、実機の運航に使用することはできません。',
        h('br'), '空港・滑走路データ: OurAirports (Public Domain)。'));
    },
    actions: [{ label: 'DONE', primary: true, onClick: () => { settings.set('simbriefUser', sb.value.trim()); } }],
  });
}

// ------------------------------------------------------------ airport / runway panel
export function airportPanel(role, extraFields = []) {
  // role: 'to' | 'ldg'
  const rwyOpts = st => {
    const ap = findAirport(st.icao);
    const o = (ap?.rwys || []).map(r => [r.ident, `${r.ident}  ${r.src === 'user' ? '★ ' : ''}${role === 'to' ? r.tora : r.lda} m`]);
    return [['', ap ? '— SELECT —' : '— ENTER ICAO —'], ...o, ['CUSTOM', 'CUSTOM / MANUAL']];
  };
  const fields = [
    {
      type: 'text', key: 'icao', label: 'AIRPORT', upper: true, maxlength: 4, placeholder: 'ICAO',
      onChange: (v, form) => selectAirport(form, role, v),
      button: { label: '🔍', onClick: form => airportSearch(form, role) },
    },
    { type: 'select', key: 'rwy', label: 'RUNWAY', options: rwyOpts, onChange: (v, form) => applyRunway(form, role, v) },
    { type: 'info', key: 'apName', label: '', full: true, render: st => { const ap = findAirport(st.icao); return ap ? `<span class="ap-name">${esc(ap.name)}${ap.city ? ' · ' + esc(ap.city) : ''}</span>` : '<span class="muted">—</span>'; } },
  ];
  if (role === 'to') {
    fields.push(
      { type: 'num', key: 'tora', label: 'TORA', kind: 'dist', min: 300, max: 6000 },
      { type: 'num', key: 'toda', label: 'TODA', kind: 'dist', min: 300, max: 7000 },
      { type: 'num', key: 'asda', label: 'ASDA', kind: 'dist', min: 300, max: 7000 },
      { type: 'num', key: 'shift', label: 'INTERSECTION SHIFT', kind: 'dist', min: 0, max: 4000 },
      { type: 'seg', key: 'lineup', label: 'LINE-UP', options: [['0', 'NONE'], ['90', '90°'], ['180', '180°']], wide: true },
    );
  } else {
    fields.push({ type: 'num', key: 'lda', label: 'LDA', kind: 'dist', min: 300, max: 6000 });
  }
  fields.push(
    { type: 'num', key: 'elev', label: 'ELEVATION', unit: 'ft', min: -1500, max: 15000, neg: true },
    { type: 'num', key: 'hdg', label: 'RWY HDG (TRUE)', unit: '°', min: 0, max: 360 },
    { type: 'num', key: 'slope', label: 'SLOPE (+UP)', unit: '%', dec: 1, min: -2, max: 2, neg: true },
    ...extraFields,
  );
  return {
    title: 'AIRPORT / RUNWAY', id: 'airport', fields,
    head: form => h('button', { class: 'btn small', onclick: () => saveRunwayDialog(form, role) }, '★ SAVE RWY'),
  };
}

export async function selectAirport(form, role, icao, preferRwy) {
  await loadAirports();
  const ap = findAirport(icao);
  if (!ap) {
    if (icao) toast(`${icao}: NOT IN DATABASE — USE CUSTOM`, 'warn');
    form.patch({ rwy: 'CUSTOM' });
    return;
  }
  if (ap.icao !== icao) form.set('icao', ap.icao, true);
  let pick = preferRwy && ap.rwys.find(r => r.ident === preferRwy.replace(/^RW/, ''));
  if (!pick) pick = ap.rwys.find(r => r.ident === form.get('rwy'));
  if (!pick) pick = null;
  if (pick) applyRunway(form, role, pick.ident);
  else form.patch({ rwy: '', elev: ap.elev });
}

export function applyRunway(form, role, ident) {
  if (!ident || ident === 'CUSTOM') { form.set('rwy', ident || ''); return; }
  const ap = findAirport(form.get('icao'));
  const r = ap?.rwys.find(x => x.ident === ident);
  if (!r) return;
  const p = { rwy: ident, elev: r.elev, hdg: r.hdg, slope: r.slope || 0 };
  if (role === 'to') Object.assign(p, { tora: r.tora, toda: r.toda || r.tora, asda: r.asda || r.tora, shift: 0 });
  else p.lda = r.lda;
  form.patch(p);
}

function airportSearch(form, role) {
  const inp = h('input', { type: 'text', placeholder: 'ICAO / IATA / NAME / CITY', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false' });
  const list = h('div', { class: 'search-list' });
  let m;
  const run = async () => {
    await loadAirports();
    list.innerHTML = '';
    for (const a of searchAirports(inp.value, 30)) {
      list.append(h('button', { class: 'search-item', onclick: () => { m.close(); form.set('icao', a.icao); selectAirport(form, role, a.icao); } },
        h('b', {}, a.icao), h('span', {}, ` ${a.iata ? '(' + a.iata + ') ' : ''}${a.name}`), h('span', { class: 'muted' }, a.city ? ' · ' + a.city : '')));
    }
  };
  inp.addEventListener('input', run);
  m = modal({ title: 'AIRPORT SEARCH', body: el => el.append(inp, list) });
  setTimeout(() => inp.focus(), 50);
}

function saveRunwayDialog(form, role) {
  const st = form.store.state;
  const icao = st.icao;
  if (!/^[A-Z0-9]{3,4}$/.test(icao || '')) { toast('ENTER AN AIRPORT CODE FIRST', 'warn'); return; }
  const ident = h('input', { type: 'text', value: st.rwy && st.rwy !== 'CUSTOM' ? st.rwy : '', placeholder: 'e.g. 34R or 34R-B2', autocapitalize: 'characters' });
  const ap = findAirport(icao);
  const users = (ap?.rwys || []).filter(r => r.src === 'user');
  modal({
    title: `SAVE RUNWAY · ${icao}`,
    body: el => {
      el.append(h('p', { class: 'note' }, '現在の滑走路データ (TORA/TODA/ASDA/LDA・標高・方位・勾配) をユーザー滑走路として保存します。インターセクション名を付けて保存することもできます。'),
        h('div', { class: 'set-row' }, h('label', {}, 'IDENT'), ident));
      if (users.length) {
        el.append(h('h4', {}, 'SAVED'));
        for (const u of users) el.append(h('div', { class: 'set-row' }, h('span', {}, `${u.ident} · ${u.tora} m`), h('button', { class: 'btn small danger', onclick: e => { deleteUserRunway(icao, u.ident); e.target.closest('.set-row').remove(); form.refresh(); } }, 'DELETE')));
      }
    },
    actions: [{ label: 'CANCEL' }, {
      label: 'SAVE', primary: true, onClick: () => {
        const id = ident.value.trim().toUpperCase();
        if (!id) { toast('IDENT REQUIRED', 'err'); return false; }
        const base = ap?.rwys.find(r => r.ident === st.rwy) || {};
        const shift = role === 'to' ? (st.shift || 0) : 0;
        const rec = {
          ident: id, hdg: st.hdg ?? base.hdg ?? 0, elev: st.elev ?? base.elev ?? 0, slope: st.slope ?? 0,
          tora: Math.round((role === 'to' ? st.tora : base.tora ?? st.lda) - shift),
          toda: Math.round((role === 'to' ? st.toda : base.toda ?? st.lda) - shift),
          asda: Math.round((role === 'to' ? st.asda : base.asda ?? st.lda) - shift),
          lda: Math.round(role === 'ldg' ? st.lda : base.lda ?? st.tora),
        };
        saveUserRunway(icao, rec);
        form.patch({ rwy: id, shift: 0 });
        applyRunway(form, role, id);
        toast(`RUNWAY ${icao}/${id} SAVED`, 'ok');
      },
    }],
  });
}

// ------------------------------------------------------------ weather panel
export function weatherPanel() {
  return {
    title: 'WEATHER / RUNWAY CONDITION', id: 'wx',
    fields: [
      {
        type: 'custom', key: 'metar', full: true,
        render: (el, form) => {
          const ta = h('textarea', { rows: 2, placeholder: 'METAR (貼り付け or FETCH)', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false' });
          ta.addEventListener('change', () => { form.set('metar', ta.value.trim().toUpperCase()); applyMetar(form, ta.value); });
          const fetchBtn = h('button', { class: 'btn small', onclick: async () => {
            const icao = form.get('icao');
            if (!icao) { toast('ENTER AIRPORT FIRST', 'warn'); return; }
            fetchBtn.disabled = true; fetchBtn.textContent = '…';
            const m = await fetchMetar(icao);
            fetchBtn.disabled = false; fetchBtn.textContent = 'FETCH';
            if (!m) { toast('METAR FETCH FAILED — PASTE MANUALLY', 'err'); return; }
            form.set('metar', m); applyMetar(form, m);
          } }, 'FETCH');
          el.append(h('label', {}, 'METAR'), h('div', { class: 'metar-row' }, ta, h('div', { class: 'metar-btns' }, fetchBtn, h('button', { class: 'btn small', onclick: () => applyMetar(form, ta.value) }, 'DECODE'))));
          el._ta = ta;
        },
        update: (el, form) => { if (document.activeElement !== el._ta) el._ta.value = form.get('metar') || ''; },
      },
      { type: 'num', key: 'windDir', label: 'WIND DIR', unit: '°', min: 0, max: 360 },
      { type: 'num', key: 'windSpd', label: 'WIND SPD', unit: 'kt', min: 0, max: 99 },
      {
        type: 'info', key: 'windComp', label: 'COMPONENTS', render: st => {
          const w = windComponents(st.windDir || 0, st.windSpd || 0, st.hdg || 0);
          const hw = Math.round(w.head), xw = Math.round(w.cross);
          return `<span class="${hw < 0 ? 'warn' : ''}">${hw >= 0 ? 'HW' : 'TW'} ${Math.abs(hw)}</span> · <span>XW ${Math.abs(xw)}${xw === 0 ? '' : xw > 0 ? ' R' : ' L'}</span>`;
        },
      },
      { type: 'num', key: 'oat', label: 'OAT', unit: '°C', min: -55, max: 60, neg: true },
      { type: 'num', key: 'qnh', label: 'QNH', kind: 'press', min: 900, max: 1080 },
      { type: 'select', key: 'rwyCond', label: 'RUNWAY CONDITION', options: CONTAMINANTS.map(c => [c.id, c.label]), wide: true },
      { type: 'num', key: 'depth', label: 'DEPTH', unit: 'mm', min: 0, max: 100, show: st => contaminant(st.rwyCond).depth },
      {
        type: 'info', key: 'rwyccInfo', label: 'RWYCC', render: st => {
          const c = rwycc(st.rwyCond, st.depth || 0, st.oat);
          return `<span class="rwycc rwycc-${c}">${c}</span> ${RWYCC_TEXT[c]}`;
        },
      },
    ],
  };
}

export function applyMetar(form, raw) {
  const m = parseMetar(raw);
  const p = {};
  if (m.windSpd != null) { p.windDir = m.windDir; p.windSpd = m.windSpd; }
  if (m.oat != null) p.oat = m.oat;
  if (m.qnh != null) p.qnh = m.qnh;
  if (!Object.keys(p).length) { if (raw) toast('METAR: NOTHING DECODED', 'warn'); return; }
  if (m.rwyHint && form.get('rwyCond') === 'DRY') { p.rwyCond = m.rwyHint; toast(`PRECIPITATION (${m.weather.join(' ')}) — RWY SET TO ${m.rwyHint}, CHECK`, 'warn', 4000); }
  if (m.windVrb) toast('VARIABLE WIND — ENTER MOST CRITICAL DIRECTION', 'warn', 4000);
  if (m.gust) toast(`GUST ${m.gust} KT REPORTED`, 'info');
  form.patch(p);
  toast('METAR DECODED', 'ok', 1500);
}

export function wxDefaults() {
  return { icao: '', rwy: '', elev: 0, hdg: 0, slope: 0, metar: '', windDir: 0, windSpd: 0, oat: 15, qnh: 1013, rwyCond: 'DRY', depth: 0 };
}

export function fmtDist(v) { return fmtU('dist', v); }
export { Store };
