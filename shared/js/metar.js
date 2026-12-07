// Minimal METAR decoder (wind, temperature, QNH, weather) + online fetch.

import { INHG } from './atmos.js';

export function parseMetar(raw) {
  const text = (raw || '').toUpperCase().replace(/\s+/g, ' ').trim();
  const out = { raw: text };
  if (!text) return out;
  const t = text.split(' ');
  const icao = t.find(x => /^[A-Z]{4}$/.test(x) && !['METAR', 'SPECI', 'AUTO', 'CAVOK', 'NOSIG', 'TEMPO', 'BECMG'].includes(x));
  if (icao) out.icao = icao;
  for (const tok of t) {
    let m;
    if (out.windSpd == null && (m = tok.match(/^(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?(KT|MPS|KMH)$/))) {
      const f = m[4] === 'MPS' ? 1.943844 : m[4] === 'KMH' ? 0.539957 : 1;
      out.windVrb = m[1] === 'VRB';
      out.windDir = out.windVrb ? 0 : Number(m[1]);
      out.windSpd = Math.round(Number(m[2]) * f);
      if (m[3]) out.gust = Math.round(Number(m[3]) * f);
    } else if (out.oat == null && (m = tok.match(/^(M?\d{2})\/(M?\d{2})?$/))) {
      out.oat = Number(m[1].replace('M', '-'));
      if (m[2]) out.dew = Number(m[2].replace('M', '-'));
    } else if (out.qnh == null && (m = tok.match(/^Q(\d{4})$/))) {
      out.qnh = Number(m[1]);
    } else if (out.qnh == null && (m = tok.match(/^A(\d{4})$/))) {
      out.qnh = Math.round(Number(m[1]) / 100 * INHG * 10) / 10;
    }
  }
  // precipitation hint for runway state
  const wx = t.filter(x => /^(\+|-|VC)?(TS|SH|FZ)?(RA|DZ|SN|SG|PL|GR|GS|UP)+$/.test(x));
  out.weather = wx;
  if (wx.some(x => /FZ/.test(x))) out.rwyHint = 'ICE';
  else if (wx.some(x => /SN|SG|PL/.test(x))) out.rwyHint = 'WETSNOW';
  else if (wx.some(x => /RA|DZ|GR|GS/.test(x))) out.rwyHint = 'WET';
  // MOTNE / runway state group R34L/... not decoded (sim use)
  return out;
}

async function tryFetch(url, ms = 6000) {
  const ctl = new AbortController();
  const id = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
    if (!r.ok) return null;
    const txt = (await r.text()).trim();
    return txt || null;
  } catch { return null; } finally { clearTimeout(id); }
}

export async function fetchMetar(icao) {
  icao = (icao || '').toUpperCase();
  if (!/^[A-Z]{4}$/.test(icao)) return null;
  const sources = [
    `https://aviationweather.gov/api/data/metar?ids=${icao}&format=raw`,
    `https://metar.vatsim.net/${icao}`,
  ];
  for (const s of sources) {
    const txt = await tryFetch(s);
    if (txt && txt.includes(icao)) return txt.split('\n')[0].trim();
  }
  return null;
}
