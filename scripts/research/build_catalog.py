"""Build the U.S. catalog from public factual data. Python 3.10+, standard library."""
import argparse
from collections import defaultdict
from datetime import date
from html import unescape
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.request import Request, urlopen

ARCHIVE = 'https://www.retroconfigurator.com/porsche/'
CONFIG = 'https://configurator.porsche.com/en-US/mode/model/'
OVERVIEW = 'https://www.porsche.com/usa/models/911/configure/'
ARCHIVES = 'f 930 964 993 996 997-1 997-2 991-1 991-2 992-1 cayman-982 boxster-982'.split()
# One public, year-specific list of U.S. trim and option codes per line.
CG_IDS = {
    '718-Cayman': '25951 27003 28442 29541 30903 31364 32064 32917 33752',
    '718-Boxster': '25842 27002 28441 29625 30906 31363 32331 32916 33751',
    '911': '25627 26810 27934 29071 30408 31365 32545 33051 33567 34229',
}
ATTRIBUTION = ('Contains information from RetroConfigurator (retroconfigurator.com), '
               'made available under the Open Database License (ODbL).')
FINDER_EXAMPLES = [
    'https://finder.porsche.com/us/en-US/details/porsche-718-boxster-gts-40-preowned-L6N2GN',
    'https://finder.porsche.com/us/en-US/details/V9002E',
    'https://finder.porsche.com/us/en-US/details/porsche-718-cayman-gts-40-preowned-WK356D',
]


def file_text(cache, filename, url):
    path = cache / filename
    if not path.exists():
        request = Request(url, headers={'User-Agent': 'US-price-catalog/1.0'})
        with urlopen(request, timeout=25) as response:
            data = response.read()
        path.write_bytes(data)
    return path.read_text()


def body_style(trim):
    if 'Targa' in trim or '50 Years Porsche Design' in trim:
        return 'Targa'
    if any(x in trim for x in ('Cabriolet', 'Boxster', 'Spyder', 'Speedster', 'Roadster', 'Spirit 70', 'S/C')):
        return 'Cabriolet'
    return 'Coupe'


def option(name, code, category, price):
    return (name, code, category, price)


def key(o):
    return (o[1] or o[0]).casefold()


def group(name):
    name = name.lower()
    groups = [
        ('Packages', r'package|\bpkg\b'), ('Paint and finishes', r'paint|metallic|color|colour'),
        ('Wheels and brakes', r'wheels?|brakes?|calipers?|tires?'),
        ('Seats and interior', r'seats?|leather|interior|trim|stitch|headrest|floor mats?'),
        ('Powertrain and chassis', r'gear|transmission|pdk|suspension|sport chrono|exhaust|steering|axle'),
        ('Audio and technology', r'audio|sound system|bose|burmester|assistance|assist|cruise|navigation'),
        ('Exterior and lighting', r'exterior|roof|headlight|mirror|door|glass|lights?|spoiler|bumper'),
    ]
    return next((category for category, pattern in groups if re.search(pattern, name)), 'Other equipment')


def canonical_name(raw, family_class):
    trim = re.sub(r'\b(?:RWD|AWD|Coupe)\b', '', raw).replace('  ', ' ').strip()
    if family_class == '911':
        trim = trim.removeprefix('911 ')
        if trim.startswith('Targa ') or 'Speedster' in trim:
            trim = trim.replace(' Cabriolet', '')
        if 'Carrera GTS' in trim and 'AWD' in raw:
            trim = trim.replace('Carrera GTS', 'Carrera 4 GTS')
        if '50 Years Porsche Design' in trim:
            return 'Edition 50 Years Porsche Design'
        if 'GT3' in trim and 'Touring' in trim:
            return 'GT3 with Touring Package'
        if 'Turbo S Exclusive' in trim:
            return trim.replace('Exclusive', 'Exclusive Series') if 'Series' not in trim else trim
        return trim
    trim = trim.removeprefix('718 ')
    base = family_class.split('-')[-1]
    if trim.startswith(('Boxster', 'Cayman', 'Spyder')):
        return trim
    return f'{base} {trim}'.strip()


def generation(year, family, trim):
    if family == '718':
        return '982'
    if year < 2020:
        return '991.2'
    if year < 2025 or (year == 2025 and (trim.startswith('Turbo') or trim == 'GT3 RS')):
        return '992.1'
    return '992.2'


def record(year, family, trim, gen, base, source):
    return dict(year=year, family=family, trim=trim, generation=gen, body=body_style(trim),
                baseMsrp=base, source=source, equipment={})


def import_archive(vehicles, cache):
    for slug in ARCHIVES:
        doc = json.loads(file_text(cache, slug + '.json', ARCHIVE + slug + '.json'))
        family = '911' if doc['model'] == '911' else '718'
        gen = doc['generation'] if family == '911' else '982'
        model_class = '911' if family == '911' else '718-' + doc['model']
        by_fit = defaultdict(dict)
        for item in doc['options']:
            for p in item['prices']:
                code = item['code'] if item['code_is_factory'] else None
                o = option(item['name'], code, item['category'], p['usd'])
                for name in p['trims']:
                    for year in p['years']:
                        by_fit[name, year][key(o)] = o
        for t in doc['trims']:
            name = t['name']
            if family == '718' or slug in ('991-1','991-2','992-1'):
                name = canonical_name(name, model_class) if 'Coupe' not in name else name
            for p in t['base_prices']:
                year = p['year']
                v = record(year, family, name, gen, p['usd'], doc['page'])
                v['equipment'] = by_fit[t['name'], year]
                vehicles[year, family, gen, name] = v


def import_year_sheets(vehicles, cache):
    for model_class, values in CG_IDS.items():
        family = model_class.split('-')[0]
        for year, code in enumerate(values.split(), 2017):
            url = f'https://www.cargurus.com/Cars/{year}-Porsche-{model_class}-Trims-c{code}'
            html = file_text(cache, f'cg-{model_class}-{year}-{code}.html', url)
            blocks = re.split(r'<div[^>]+id="trim_t\d+"[^>]*>', html)[1:]
            if not blocks:
                raise ValueError('Missing CarGurus trim table: ' + url)
            for b in blocks:
                raw = re.search(r'class="cg-trims-trimName">([^<]+)', b)[1].strip()
                trim = canonical_name(raw, model_class)
                gen = generation(year, family, trim)
                lookup = (year, family, gen, trim)
                # Older sources disagree on carryover configurations. Add only cataloged
                # archival versions there. 2025 Style Editions appear on US model sheets.
                if lookup not in vehicles and year < 2025 and (year, trim) != (2019, 'Turbo S Exclusive Series Cabriolet'):
                    continue
                base = re.search(r'Price</strong>\s*<span[^>]*>\$([\d,]+)\s*<span[^>]+>MSRP', b)
                if not base:
                    continue
                v = vehicles.setdefault(lookup, record(year, family, trim, gen, None, url))
                v['baseMsrp'] = int(base[1].replace(',', ''))
                if v['source'] != url:
                    v['archiveSource'] = v['source']
                v['source'] = url
                v['optionSource'] = url
                rows = re.findall(r'cg-trims-optionCode">([^<]*)</td>\s*<td>([^<]*)</td>\s*<td class="cg-trims-optionMSRP">\$([\d,]+)', b)
                for code, name, usd in rows:
                    name, code = unescape(name).strip(), unescape(code).strip() or None
                    prior = v['equipment'].get((code or name).casefold())
                    o = option(prior[0] if prior else name, code,
                               prior[2] if prior else group(name), int(usd.replace(',', '')))
                    # Respect a period archive price when available; the exact VIN sticker
                    # has precedence at appraisal time when prices changed within a year.
                    if not prior or prior[3] is None:
                        v['equipment'][key(o)] = o


class ModelOverview(HTMLParser):
    def __init__(self):
        super().__init__()
        self.models = []

    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if name != 'props' or '"modelCards"' not in value:
                continue
            for _, card in json.loads(value)['modelCards'][1]:
                m = card['model'][1]
                if m['modelRange'][1] == '911':
                    self.models.append((m['modelName'][1], m['modelType'][1], int(m['modelYear'][1]),
                                        m['price'][1]['value'][1]))


def import_configurator(vehicles, cache):
    page = ModelOverview()
    page.feed(file_text(cache, 'official911.html', OVERVIEW))
    if not page.models:
        raise ValueError('Porsche US model overview contains no models')
    for raw_name, code, year, base in page.models:
        trim = canonical_name(raw_name, '911')
        gen = generation(year, '911', trim)
        url = CONFIG + code
        page_html = file_text(cache, code + '.html', url)
        graphs = re.findall(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>', page_html, re.S)
        cars = [x for g in graphs for x in json.loads(g).get('@graph', []) if 'Car' in x.get('@type', [])]
        if len(cars) != 1 or int(cars[0]['modelDate']) != year:
            raise ValueError('Porsche build model year differs from model overview: ' + url)
        v = record(year, '911', trim, gen, base, OVERVIEW)
        v['optionSource'] = url
        for addon in cars[0]['offers']['addOn']:
            if addon.get('priceCurrency') == 'USD':
                o = option(addon['name'], None, group(addon['name']), int(float(addon['price'])))
                v['equipment'][key(o)] = o
        vehicles[year, '911', gen, trim] = v


def add_special_editions(vehicles):
    records = [
        (2023, 'Carrera GTS Cabriolet America Edition', 184920,
         'https://newsroom.porsche.com/en_US/2022/products/porsche-911-carrera-gts-cabriolet-america-edition-28711.html',
         [('Extended interior package', None, 'Packages', 7510)]),
        (2026, 'Carrera T Club Coupe', None,
         'https://newsroom.porsche.com/en_US/2025/products/porsche-911-club-coupe-celebrates-seven-decades-of-porsche-club-of-america.html', []),
        (2027, 'GT3 90 F. A. Porsche', 387000,
         'https://www.porsche.com/usa/models/911/911-gt3-fa90/911-gt3-fa90/', []),
    ]
    for year, name, base, url, equipment in records:
        gen = generation(year, '911', name)
        v = record(year, '911', name, gen, base, url)
        v['equipment'] = {key(o): o for o in equipment}
        vehicles[year, '911', gen, name] = v
    # These two collector cars never carried a US-market new-car base MSRP.
    for year, gen, name in [(1973, 'F (Original)', 'Carrera RS 2.7'), (1996, '993', 'GT2')]:
        v = vehicles[year, '911', gen, name]
        v['baseMsrp'] = None
        v['marketNote'] = 'Imported collector model; US base MSRP unavailable.'


def dump_catalog(vehicles, output, as_of):
    options, sets = {}, {}
    records = []
    for _, v in sorted(vehicles.items()):
        items = sorted(v.pop('equipment').values(), key=lambda o: (o[2], o[0], o[1] or ''))
        indexes = tuple(options.setdefault(o, len(options)) for o in items)
        v['optionsKey'] = sets.setdefault(indexes, len(sets))
        records.append(v)
    catalog = dict(asOf=as_of, market='US', currency='USD', attribution=ATTRIBUTION,
        license='https://www.retroconfigurator.com/data-license', sources=[
            ARCHIVE, OVERVIEW, 'https://newsroom.porsche.com/en_US/model-range/718.html',
            'https://newsroom.porsche.com/en_US/2024/products/porsche-new-911-world-premiere-hybrid-36337.html',
            *FINDER_EXAMPLES], vehicles=records,
        options=[dict(zip(('name', 'code', 'category', 'price'), o)) for o in options], optionSets=list(sets))
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(catalog, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f'{len(records)} year/trim records, {len(options)} option/price combinations, {output.stat().st_size:,} bytes.')


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--cache', type=Path, required=True, help='Public-source HTML/JSON download cache')
    cli.add_argument('--output', type=Path, default=Path(__file__).resolve().parents[2] / 'public/data/catalog.json')
    cli.add_argument('--as-of', default=date.today().isoformat())
    args = cli.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    vehicles = {}
    import_archive(vehicles, args.cache)
    import_year_sheets(vehicles, args.cache)
    import_configurator(vehicles, args.cache)
    add_special_editions(vehicles)
    dump_catalog(vehicles, args.output, args.as_of)
