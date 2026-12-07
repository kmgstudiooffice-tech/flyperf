// Tiny SVG helpers + runway diagram used by takeoff and landing modules.

const NS = 'http://www.w3.org/2000/svg';

export function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  let style = '';
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue;
    // CSS variables only work through the style attribute
    if (typeof v === 'string' && v.startsWith('var(') && ['fill', 'stroke'].includes(k)) style += `${k}:${v};`;
    else el.setAttribute(k, v);
  }
  if (style) el.setAttribute('style', style + (attrs.style || ''));
  for (const c of kids.flat()) if (c != null) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

// opts: { total, strips: [{from,to,fill,label,dash}], markers: [{x,label,color,above}], ident, unitFmt }
export function runwayDiagram(opts) {
  const W = 640, H = 150, L = 20, R = 20, Y = 62, RH = 30;
  const scale = (W - L - R) / Math.max(1, opts.total);
  const X = d => L + d * scale;
  const g = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Runway diagram' });
  g.append(s('defs', {}, s('pattern', { id: 'hatch', width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
    s('rect', { width: 6, height: 6, fill: 'var(--panel2)' }), s('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: 'var(--line2)', 'stroke-width': 2 }))));
  for (const st of opts.strips || []) {
    g.append(s('rect', { x: X(st.from), y: Y, width: Math.max(0, X(st.to) - X(st.from)), height: RH, fill: st.fill, stroke: st.stroke || 'none', 'stroke-dasharray': st.dash || null, rx: 2 }));
    if (st.label) g.append(s('text', { x: X(st.from) + 4, y: Y + RH + 14, fill: 'var(--muted)', 'font-size': 10, 'font-weight': 700 }, st.label));
  }
  // centreline
  g.append(s('line', { x1: X(0) + 6, x2: X(opts.centreTo ?? opts.total) - 6, y1: Y + RH / 2, y2: Y + RH / 2, stroke: '#d7dee8', 'stroke-width': 1.2, 'stroke-dasharray': '10 8', opacity: 0.6 }));
  if (opts.ident) g.append(s('text', { x: X(0) + 8, y: Y + RH / 2 + 4, fill: '#fff', 'font-size': 12, 'font-weight': 800 }, opts.ident));
  let rowA = 0, rowB = 0;
  const sorted = [...(opts.markers || [])].sort((a, b) => a.x - b.x);
  let lastA = -1e9, lastB = -1e9;
  for (const m of sorted) {
    const x = Math.min(W - R, Math.max(L, X(m.x)));
    const above = m.above !== false;
    let level;
    if (above) { level = x - lastA < 70 ? (rowA + 1) % 2 : 0; rowA = level; lastA = x; }
    else { level = x - lastB < 70 ? (rowB + 1) % 2 : 0; rowB = level; lastB = x; }
    const ty = above ? Y - 8 - level * 16 : Y + RH + 28 + level * 16;
    g.append(s('line', { x1: x, x2: x, y1: above ? ty + 3 : Y + RH, y2: above ? Y + RH : ty - 11, stroke: m.color, 'stroke-width': 2 }));
    g.append(s('circle', { cx: x, cy: Y + RH / 2, r: 4, fill: m.color }));
    g.append(s('text', { x, y: ty, fill: m.color, 'font-size': 11, 'font-weight': 800, 'text-anchor': x > W - 60 ? 'end' : x < 60 ? 'start' : 'middle' }, m.label));
  }
  return g;
}
