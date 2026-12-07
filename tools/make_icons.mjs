// Renders the app icons (PNG) from inline SVG using the preinstalled Playwright.
// Usage: node tools/make_icons.mjs
import { createRequire } from 'module';
import { writeFileSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const plane = 'M0,-6 L26,-3 Q32,0 26,3 L0,6 L-10,22 L-17,22 L-11,5 L-26,4 L-31,13 L-36,13 L-33,0 L-36,-13 L-31,-13 L-26,-4 L-11,-5 L-17,-22 L-10,-22 Z';

const icons = {
  takeoff: { color: '#3aa0ff', label: 'TO', glyph: `
    <rect x="70" y="372" width="372" height="16" rx="8" fill="#2a3644"/>
    <g fill="none" stroke="#3aa0ff" stroke-width="7" stroke-linecap="round" stroke-dasharray="2 22" opacity=".7"><path d="M110 370 Q230 360 330 250"/></g>
    <g transform="translate(330 220) rotate(-28) scale(4.2)"><path d="${plane}" fill="#3aa0ff"/></g>` },
  landing: { color: '#2fd0b0', label: 'LDG', glyph: `
    <rect x="70" y="372" width="372" height="16" rx="8" fill="#2a3644"/>
    <g fill="none" stroke="#2fd0b0" stroke-width="7" stroke-linecap="round" stroke-dasharray="2 22" opacity=".7"><path d="M290 250 Q370 340 420 368"/></g>
    <g transform="translate(220 200) rotate(18) scale(4.2)"><path d="${plane}" fill="#2fd0b0"/></g>` },
  wb: { color: '#f2a33a', label: 'W&B', glyph: `
    <g stroke="#f2a33a" stroke-width="14" stroke-linecap="round" fill="none">
      <path d="M256 130 V380"/><path d="M130 175 H382"/><path d="M190 400 H322"/>
      <path d="M130 175 L88 280 M130 175 L172 280"/><path d="M382 175 L340 280 M382 175 L424 280"/>
    </g>
    <path d="M78 280 H182 Q130 330 78 280 Z" fill="#f2a33a"/><path d="M330 280 H434 Q382 330 330 280 Z" fill="#f2a33a"/>
    <circle cx="256" cy="130" r="18" fill="#f2a33a"/>` },
  loadsheet: { color: '#b08cff', label: 'LS', glyph: `
    <rect x="150" y="90" width="212" height="290" rx="14" fill="none" stroke="#b08cff" stroke-width="14"/>
    <g stroke="#b08cff" stroke-width="12" stroke-linecap="round"><path d="M190 150 H322"/><path d="M190 195 H322"/><path d="M190 240 H280"/></g>
    <path d="M200 305 L238 340 L318 268" fill="none" stroke="#e7eef6" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/>` },
  inflight: { color: '#9ad14b', label: 'IFP', glyph: `
    <g fill="none" stroke="#9ad14b" stroke-width="7" stroke-dasharray="14 12" opacity=".7"><path d="M60 330 H452"/></g>
    <g stroke="#9ad14b" stroke-width="12" stroke-linecap="round" fill="none"><path d="M110 300 V160"/><path d="M86 186 L110 160 L134 186"/></g>
    <g transform="translate(300 230) scale(4.6)"><path d="${plane}" fill="#9ad14b"/></g>` },
  portal: { color: '#3aa0ff', label: 'FP', glyph: `
    <text x="256" y="300" text-anchor="middle" font-family="Helvetica, Arial" font-weight="800" font-size="190" fill="#e7eef6">FP</text>
    <rect x="96" y="340" width="56" height="14" rx="7" fill="#3aa0ff"/><rect x="162" y="340" width="56" height="14" rx="7" fill="#2fd0b0"/><rect x="228" y="340" width="56" height="14" rx="7" fill="#f2a33a"/><rect x="294" y="340" width="56" height="14" rx="7" fill="#b08cff"/><rect x="360" y="340" width="56" height="14" rx="7" fill="#9ad14b"/>` },
};

function svg(def, maskable) {
  const pad = maskable ? 'transform="translate(51 51) scale(0.8)"' : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#18222e"/><stop offset="1" stop-color="#0b1016"/></linearGradient></defs>
    <rect width="512" height="512" ${maskable ? '' : 'rx="0"'} fill="url(#g)"/>
    <g ${pad}>
      ${def.glyph}
      ${def.label !== 'FP' ? `<text x="256" y="470" text-anchor="middle" font-family="Helvetica, Arial" font-weight="800" font-size="64" fill="${def.color}" letter-spacing="4">${def.label.replace('&', '&amp;')}</text>` : ''}
    </g>
  </svg>`;
}

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
async function render(markup, size, file) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:#000">${markup.replace('width="512" height="512"', `width="${size}" height="${size}"`)}</body></html>`);
  const buf = await page.screenshot({ clip: { x: 0, y: 0, width: size, height: size } });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, buf);
}
for (const [app, def] of Object.entries(icons)) {
  const dir = app === 'portal' ? join(root, 'shared', 'icons') : join(root, app, 'icons');
  await render(svg(def), 512, join(dir, 'icon-512.png'));
  await render(svg(def), 192, join(dir, 'icon-192.png'));
  await render(svg(def), 180, join(dir, 'apple-touch-icon.png'));
  await render(svg(def, true), 512, join(dir, 'maskable-512.png'));
  writeFileSync(join(dir, 'icon.svg'), svg(def));
}
await browser.close();
console.log('icons written');
