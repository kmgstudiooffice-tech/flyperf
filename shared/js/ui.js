// Shared UI toolkit: persistent store, form rendering, numeric keypad,
// modal/toast, unit display, PWA helpers.

import { conv } from './atmos.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------------------------------------------------------------- store
export class Store {
  constructor(key, defaults) {
    this.key = key;
    this.defaults = structuredClone(defaults);
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(key) || '{}'); } catch { saved = {}; }
    this.state = { ...structuredClone(defaults), ...saved };
    this.subs = new Set();
  }
  get(k) { return this.state[k]; }
  set(k, v, silent = false) {
    if (this.state[k] === v) return;
    this.state[k] = v;
    this.save();
    if (!silent) this.emit([k]);
  }
  patch(obj, silent = false) {
    Object.assign(this.state, obj);
    this.save();
    if (!silent) this.emit(Object.keys(obj));
  }
  reset() { this.state = structuredClone(this.defaults); this.save(); this.emit(Object.keys(this.state)); }
  save() { try { localStorage.setItem(this.key, JSON.stringify(this.state)); } catch { /* quota */ } }
  on(fn) { this.subs.add(fn); return () => this.subs.delete(fn); }
  emit(keys) { for (const fn of this.subs) fn(keys, this.state); }
}

// Global settings shared by all modules (each installed PWA keeps its own copy).
export const settings = new Store('flyperf.settings', {
  wt: 'kg', dist: 'm', press: 'hPa', simbriefUser: '', keypad: true, aircraft: 'A20N', paxWt: 84, theme: 'day', simbriefAuto: true,
});

// Day / night theme
function applyTheme() {
  const night = settings.get('theme') === 'night';
  document.documentElement.dataset.theme = night ? 'night' : 'day';
  const m = document.querySelector('meta[name=theme-color]');
  if (m) m.setAttribute('content', night ? '#0a0f15' : '#1d3149');
}
if (typeof document !== 'undefined') { applyTheme(); settings.on(applyTheme); }

// ---------------------------------------------------------------- units
export const unitLabel = kind => ({ wt: settings.get('wt'), dist: settings.get('dist'), press: settings.get('press') }[kind] || '');

export function toDisplay(kind, v) {
  if (v == null || v === '' || Number.isNaN(v)) return null;
  if (!kind) return v;
  return conv[kind][unitLabel(kind)](v);
}
export function fromDisplay(kind, v) {
  if (v == null || Number.isNaN(v)) return null;
  if (!kind) return v;
  return conv[kind + 'In'][unitLabel(kind)](v);
}
export function decFor(kind, dec) {
  if (kind === 'press') return settings.get('press') === 'inHg' ? 2 : 0;
  return dec ?? 0;
}
export function fmt(v, dec = 0) {
  if (v == null || v === '' || !Number.isFinite(Number(v))) return '---';
  return Number(v).toFixed(dec);
}
// format internal value of a kind with unit
export function fmtU(kind, v, dec) {
  const d = decFor(kind, dec);
  const x = toDisplay(kind, v);
  if (x == null || !Number.isFinite(x)) return '---';
  return `${x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
}

// ---------------------------------------------------------------- toast / modal
export function toast(msg, type = 'info', ms = 2600) {
  let wrap = $('.toasts');
  if (!wrap) { wrap = h('div', { class: 'toasts' }); document.body.append(wrap); }
  const t = h('div', { class: `toast ${type}` }, msg);
  wrap.append(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
}

export function modal({ title, body, actions = [], wide = false }) {
  const content = h('div', { class: 'modal-body' });
  if (typeof body === 'function') body(content); else if (body) content.append(body);
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
  const foot = h('div', { class: 'modal-foot' }, actions.map(a => h('button', {
    class: `btn ${a.primary ? 'primary' : ''} ${a.danger ? 'danger' : ''}`,
    onclick: async () => { const r = a.onClick ? await a.onClick(content) : undefined; if (r !== false) close(); },
  }, a.label)));
  const box = h('div', { class: `modal ${wide ? 'wide' : ''}`, role: 'dialog' },
    h('div', { class: 'modal-head' }, h('h2', {}, title), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: close }, '✕')),
    content, actions.length ? foot : null);
  const back = h('div', { class: 'modal-back', onclick: e => { if (e.target === back) close(); } }, box);
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  document.body.append(back);
  return { close, el: content };
}

// ---------------------------------------------------------------- keypad
let kpState = null;
export function openKeypad(anchor, { label, value, dec = 0, neg = false, min, max, unit = '', onDone, allowEmpty = false }) {
  closeKeypad();
  let buf = value == null || value === '' ? '' : String(Number(value).toFixed(dec));
  let fresh = true;
  const disp = h('div', { class: 'kp-disp' });
  const err = h('div', { class: 'kp-err' });
  const render = () => { disp.textContent = buf === '' ? (allowEmpty ? 'AUTO' : '–') : buf; disp.classList.toggle('fresh', fresh && buf !== ''); };
  const press = k => {
    err.textContent = '';
    if (k === 'ENT') return commit();
    if (k === '⌫') { buf = fresh ? '' : buf.slice(0, -1); fresh = false; return render(); }
    if (k === 'CLR') { buf = ''; fresh = false; return render(); }
    if (k === '±') { if (!neg) return; buf = buf.startsWith('-') ? buf.slice(1) : '-' + (fresh ? '' : buf); fresh = false; return render(); }
    if (fresh) { buf = ''; fresh = false; }
    if (k === '.') { if (dec === 0 || buf.includes('.')) return; if (buf === '' || buf === '-') buf += '0'; }
    if (buf.replace('-', '').length >= 9) return;
    buf += k; render();
  };
  const commit = () => {
    if (buf === '' || buf === '-') {
      if (allowEmpty) { closeKeypad(); onDone(null); return; }
      err.textContent = 'ENTER A VALUE'; return;
    }
    const v = Number(buf);
    if (!Number.isFinite(v)) { err.textContent = 'INVALID'; return; }
    if ((min != null && v < min) || (max != null && v > max)) {
      err.textContent = `RANGE ${fmt(min, dec)} – ${fmt(max, dec)} ${unit}`;
      box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake');
      return;
    }
    closeKeypad(); onDone(v);
  };
  const keys = ['7', '8', '9', '⌫', '4', '5', '6', 'CLR', '1', '2', '3', '±', '0', '.', 'ENT'];
  const grid = h('div', { class: 'kp-grid' }, keys.map(k => h('button', {
    class: `kp-key ${k === 'ENT' ? 'ent' : ''} ${(k === '±' && !neg) || (k === '.' && !dec) ? 'dis' : ''} ${/[0-9.]/.test(k) ? '' : 'fn'}`,
    onpointerdown: e => { e.preventDefault(); press(k); },
  }, k === 'ENT' ? 'ENTER' : k)));
  const rangeTxt = min != null && max != null ? `${fmt(min, dec)} … ${fmt(max, dec)} ${unit}` : unit;
  const box = h('div', { class: 'kp' },
    h('div', { class: 'kp-head' }, h('span', { class: 'kp-label' }, label), h('span', { class: 'kp-range' }, rangeTxt)),
    disp, err, grid);
  const back = h('div', { class: 'kp-back', onpointerdown: e => { if (e.target === back) { e.preventDefault(); closeKeypad(); } } }, box);
  document.body.append(back);
  // position near anchor
  const r = anchor.getBoundingClientRect();
  const bw = 300, bh = 370;
  let left = Math.min(window.innerWidth - bw - 10, Math.max(10, r.left + r.width / 2 - bw / 2));
  let top = r.bottom + 8;
  if (top + bh > window.innerHeight - 10) top = Math.max(10, r.top - bh - 8);
  if (r.left > window.innerWidth / 2 && r.left - bw - 12 > 0 && top === r.bottom + 8 && top + bh > window.innerHeight) left = r.left - bw - 12;
  Object.assign(box.style, { left: left + 'px', top: top + 'px' });
  anchor.classList.add('editing');
  const onKey = e => {
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === '.' || e.key === ',') press('.');
    else if (e.key === '-') press('±');
    else if (e.key === 'Backspace') press('⌫');
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); press('ENT'); }
    else if (e.key === 'Escape') closeKeypad();
    else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);
  kpState = { back, anchor, onKey };
  render();
}
export function closeKeypad() {
  if (!kpState) return;
  kpState.back.remove();
  kpState.anchor.classList.remove('editing');
  document.removeEventListener('keydown', kpState.onKey);
  kpState = null;
}

// ---------------------------------------------------------------- form
// schema: [{ title, id, fields: [field] }]
// field: { type: num|seg|select|text|info|custom, key, label, kind, unit, dec, min, max, neg,
//          options, show(state), onChange(v, form), wide }
export class Form {
  constructor(root, store, schema, { onChange } = {}) {
    this.root = root; this.store = store; this.schema = schema; this.onChange = onChange;
    this.fields = new Map();
    this.render();
    this.unsubs = [store.on(keys => this.refresh(keys)), settings.on(() => this.refresh())];
  }
  destroy() { this.unsubs.forEach(u => u()); this.root.innerHTML = ''; }
  get(k) { return this.store.get(k); }
  set(k, v, silent = false) { this.store.set(k, v, silent); if (!silent) this.changed([k]); }
  patch(obj) { this.store.patch(obj); this.changed(Object.keys(obj)); }
  changed(keys) { this.onChange && this.onChange(keys); }

  render() {
    this.root.innerHTML = '';
    for (const p of this.schema) {
      const panel = h('section', { class: `panel ${p.class || ''}`, id: p.id ? `panel-${p.id}` : null },
        p.title ? h('header', { class: 'panel-head' }, h('h3', {}, p.title), p.head ? p.head(this) : null) : null);
      const grid = h('div', { class: 'fgrid' });
      for (const f of p.fields) {
        const el = this.renderField(f);
        this.fields.set(f.key || f.id || Math.random(), { f, el });
        grid.append(el);
      }
      panel.append(grid);
      if (p.foot) panel.append(p.foot(this));
      this.root.append(panel);
    }
    this.refresh();
  }

  renderField(f) {
    const wrap = h('div', { class: `field f-${f.type} ${f.wide ? 'wide' : ''} ${f.full ? 'full' : ''}`, 'data-key': f.key || '' });
    if (f.label) wrap.append(h('label', {}, f.label));
    switch (f.type) {
      case 'num': {
        const btn = h('button', { class: 'num-input', type: 'button' }, h('span', { class: 'val' }), h('span', { class: 'unit' }));
        btn.addEventListener('click', () => this.editNum(f, btn));
        wrap.append(btn);
        break;
      }
      case 'seg': {
        const seg = h('div', { class: 'seg' });
        for (const [v, l] of this.opts(f)) {
          seg.append(h('button', { type: 'button', 'data-v': String(v), onclick: () => { this.set(f.key, v); f.onChange && f.onChange(v, this); } }, l));
        }
        wrap.append(seg);
        break;
      }
      case 'select': {
        const sel = h('select', { onchange: e => { const o = this.opts(f).find(([v]) => String(v) === e.target.value); const v = o ? o[0] : e.target.value; this.set(f.key, v); f.onChange && f.onChange(v, this); } });
        wrap.append(sel);
        break;
      }
      case 'text': {
        const inp = h('input', { type: 'text', autocomplete: 'off', autocorrect: 'off', autocapitalize: f.upper ? 'characters' : 'off', spellcheck: 'false', maxlength: f.maxlength || 200, placeholder: f.placeholder || '' });
        const commit = () => {
          let v = inp.value.trim(); if (f.upper) v = v.toUpperCase();
          if (v !== (this.get(f.key) || '')) { this.set(f.key, v); f.onChange && f.onChange(v, this); }
        };
        inp.addEventListener('change', commit);
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') { inp.blur(); } });
        if (f.upper) inp.addEventListener('input', () => { const p = inp.selectionStart; inp.value = inp.value.toUpperCase(); inp.setSelectionRange(p, p); });
        wrap.append(inp);
        if (f.button) wrap.append(h('button', { class: 'btn small inline', type: 'button', onclick: () => f.button.onClick(this) }, f.button.label));
        break;
      }
      case 'textarea': {
        const ta = h('textarea', { rows: f.rows || 2, autocomplete: 'off', autocorrect: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: f.placeholder || '' });
        ta.addEventListener('change', () => { const v = ta.value.trim().toUpperCase(); this.set(f.key, v); f.onChange && f.onChange(v, this); });
        wrap.append(ta);
        break;
      }
      case 'info': wrap.append(h('div', { class: 'info-val' })); break;
      case 'custom': f.render(wrap, this); break;
    }
    return wrap;
  }

  opts(f) { return typeof f.options === 'function' ? f.options(this.store.state) : f.options; }

  editNum(f, btn) {
    const kind = f.kind;
    const dec = decFor(kind, f.dec);
    const cur = toDisplay(kind, this.get(f.key));
    const unit = kind ? unitLabel(kind) : (f.unit || '');
    const lim = v => (v == null ? null : Number(toDisplay(kind, typeof v === 'function' ? v(this.store.state) : v).toFixed(dec)));
    const done = v => {
      const val = v == null ? null : fromDisplay(kind, v);
      this.set(f.key, val);
      f.onChange && f.onChange(val, this);
    };
    if (!settings.get('keypad')) {
      const r = prompt(`${f.label} (${unit})`, cur == null ? '' : Number(cur).toFixed(dec));
      if (r == null) return;
      if (r.trim() === '' && f.optional) return done(null);
      const n = Number(r.replace(',', '.'));
      const mn = lim(f.min), mx = lim(f.max);
      if (!Number.isFinite(n) || (mn != null && n < mn) || (mx != null && n > mx)) { toast(`${f.label}: OUT OF RANGE`, 'err'); return; }
      return done(n);
    }
    openKeypad(btn, { label: f.label, value: cur, dec, neg: !!f.neg, min: lim(f.min), max: lim(f.max), unit, allowEmpty: !!f.optional, onDone: done });
  }

  refresh() {
    const st = this.store.state;
    for (const { f, el } of this.fields.values()) {
      const vis = f.show ? f.show(st) : true;
      el.hidden = !vis;
      if (!vis) continue;
      if (f.labelFn) el.querySelector('label').textContent = f.labelFn(st);
      const v = st[f.key];
      switch (f.type) {
        case 'num': {
          const dec = decFor(f.kind, f.dec);
          const d = toDisplay(f.kind, v);
          el.querySelector('.val').textContent = d == null || !Number.isFinite(d) ? (f.optional ? 'AUTO' : '---') : Number(d).toFixed(dec);
          el.querySelector('.unit').textContent = f.kind ? unitLabel(f.kind) : (f.unit || '');
          el.classList.toggle('empty', d == null);
          el.classList.toggle('derived', !!(f.derived && f.derived(st)));
          break;
        }
        case 'seg': {
          const opts = this.opts(f);
          const seg = el.querySelector('.seg');
          if (seg.children.length !== opts.length || [...seg.children].some((b, i) => b.dataset.v !== String(opts[i][0]))) {
            seg.innerHTML = '';
            for (const [ov, l] of opts) seg.append(h('button', { type: 'button', 'data-v': String(ov), onclick: () => { this.set(f.key, ov); f.onChange && f.onChange(ov, this); } }, l));
          }
          for (const b of seg.children) b.classList.toggle('on', b.dataset.v === String(v));
          break;
        }
        case 'select': {
          const sel = el.querySelector('select');
          const opts = this.opts(f);
          const sig = opts.map(o => o[0] + ':' + o[1]).join('|');
          if (sel.dataset.sig !== sig) {
            sel.innerHTML = '';
            for (const [ov, l] of opts) sel.append(h('option', { value: String(ov) }, l));
            sel.dataset.sig = sig;
          }
          sel.value = String(v ?? '');
          break;
        }
        case 'text': case 'textarea': {
          const inp = el.querySelector('input,textarea');
          if (document.activeElement !== inp) inp.value = v ?? '';
          break;
        }
        case 'info': el.querySelector('.info-val').innerHTML = f.render(st); break;
        case 'custom': f.update && f.update(el, this); break;
      }
    }
  }
}

// ---------------------------------------------------------------- PWA helpers
export function registerSW() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).then(reg => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw && nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            toast('UPDATE AVAILABLE — RELAUNCH TO APPLY', 'info', 5000);
          }
        });
      });
    }).catch(() => {});
  }
}

export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

export function installHint(name) {
  const key = 'flyperf.hint.' + name;
  if (isStandalone() || localStorage.getItem(key)) return;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!ios) return;
  const bar = h('div', { class: 'install-hint' },
    h('span', {}, `ホーム画面に追加: 共有ボタン ⎋ →「ホーム画面に追加」で ${name} をアプリとして使えます`),
    h('button', { class: 'icon-btn', onclick: () => { localStorage.setItem(key, '1'); bar.remove(); } }, '✕'));
  document.body.append(bar);
}

export function online(el) {
  const upd = () => { el.textContent = navigator.onLine ? 'ONLINE' : 'OFFLINE'; el.className = 'net ' + (navigator.onLine ? 'on' : 'off'); };
  window.addEventListener('online', upd); window.addEventListener('offline', upd); upd();
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('COPIED TO CLIPBOARD', 'ok'); return true; }
  catch {
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } }); ta.value = text; document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove(); toast(ok ? 'COPIED TO CLIPBOARD' : 'COPY FAILED', ok ? 'ok' : 'err'); return ok;
  }
}

export async function readClipboard() {
  try { return await navigator.clipboard.readText(); } catch { return null; }
}
