#!/usr/bin/env python3
"""Build shared/data/airports.json from OurAirports CSV files (public domain).

Usage: python3 tools/build_airports.py <dir-with-airports.csv-and-runways.csv>
Download the CSVs from https://github.com/davidmegginson/ourairports-data
"""
import csv, json, re, sys, os

src = sys.argv[1] if len(sys.argv) > 1 else '.'
out = os.path.join(os.path.dirname(__file__), '..', 'shared', 'data', 'airports.json')
FT = 0.3048
HARD = re.compile(r'ASP|CON|BIT|PEM|ASF|PAV|TAR|MAC|COP|ASPH|CONC|HARD|PSP', re.I)

airports = {}
for r in csv.DictReader(open(os.path.join(src, 'airports.csv'), encoding='utf-8')):
    if r['type'] not in ('large_airport', 'medium_airport'):
        continue
    icao = (r.get('icao_code') or '').strip()
    if not re.fullmatch(r'[A-Z]{4}', icao):
        icao = r['ident'] if re.fullmatch(r'[A-Z]{4}', r['ident']) else ''
    if not icao:
        continue
    airports[r['id']] = {
        'icao': icao, 'iata': r['iata_code'] or '', 'name': r['name'][:48],
        'city': (r['municipality'] or '')[:32], 'elev': int(float(r['elevation_ft'] or 0)),
        'rwys': [],
    }

def num(v, d=None):
    try:
        return float(v)
    except (TypeError, ValueError):
        return d

for r in csv.DictReader(open(os.path.join(src, 'runways.csv'), encoding='utf-8')):
    a = airports.get(r['airport_ref'])
    if not a or r['closed'] == '1':
        continue
    L = num(r['length_ft'], 0)
    if L < 4500:
        continue
    surf = r['surface'] or ''
    if surf and not HARD.search(surf):
        continue
    W = num(r['width_ft'], 0)
    ends = []
    for p, q in (('le', 'he'), ('he', 'le')):
        ident = (r[p + '_ident'] or '').strip()
        if not ident or ident.startswith('H'):
            continue
        hdg = num(r[p + '_heading_degT'])
        if hdg is None:
            m = re.match(r'(\d{1,2})', ident)
            other = num(r[q + '_heading_degT'])
            hdg = (other + 180) % 360 if other is not None else (int(m.group(1)) * 10 if m else 0)
        e1 = num(r[p + '_elevation_ft'], a['elev'])
        e2 = num(r[q + '_elevation_ft'], e1)
        disp = num(r[p + '_displaced_threshold_ft'], 0) or 0
        slope = round((e2 - e1) / L * 100, 2) if L else 0
        slope = max(-2.0, min(2.0, slope))
        ends.append([ident, round(hdg), round(L * FT), round((L - disp) * FT), int(e1), slope, round(W * FT)])
    a['rwys'].extend(ends)

db = {}
for a in airports.values():
    if not a['rwys']:
        continue
    a['rwys'].sort(key=lambda x: x[0])
    db[a['icao']] = [a['name'], a['city'], a['iata'], a['elev'], a['rwys']]

with open(out, 'w', encoding='utf-8') as f:
    json.dump({'_fmt': 'icao:[name,city,iata,elevFt,[[ident,hdgTrue,toraM,ldaM,thrElevFt,slopePct,widthM]]]',
               '_src': 'OurAirports (public domain)', 'db': db}, f, separators=(',', ':'), ensure_ascii=False)
print(len(db), 'airports ->', out, os.path.getsize(out), 'bytes')
