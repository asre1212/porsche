import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeFinderUrl, parseListing, importListing, findListingSnapshot } from '../public/finder.js';

const fixture = name => new URL('./fixtures/' + name, import.meta.url);
const pages = JSON.parse(await readFile(fixture('finder-pages.json'), 'utf8'));
const schema = await readFile(fixture('finder-schema.html'), 'utf8');
const snapshots = JSON.parse(await readFile(new URL('../public/data/examples.json', import.meta.url), 'utf8'));
const carUrl = pages.find(car => car.id === '3KXZGZ').url;
const expectedError = code => err => err.code === code;

// Independent expected values transcribed from advertised totals and odometer fields.
const expected = {
  '050Q72': [2015, 'Carrera S', 16007, 107162, 'PDK'],
  '24PDWZ': [2023, 'Cayman GT4', 8130, 151156, 'PDK'],
  '3KLVVM': [2024, 'Boxster GTS 4.0', 16098, 119116, 'Manual'],
  '3KXZGZ': [2023, 'Cayman GTS 4.0', 12658, 125500, 'PDK'],
  '6O9DRX': [2024, 'Cayman', 15561, 77399, 'PDK'],
  '825XZQ': [2025, 'Cayman GTS 4.0', 3009, 132128, 'PDK'],
  '9P2KDO': [2021, 'Spyder', 16661, 132995, 'PDK'],
  'D44503': [2024, 'Cayman GTS 4.0', 14506, 114899, 'PDK'],
  L6NGLZ: [null, 'Boxster GTS 4.0', 7260, null, 'Manual'],
  V4R7MR: [2018, 'Targa 4S', 30068, 145116, 'PDK'],
  WK356D: [2023, 'Cayman GTS 4.0', 9965, 120254, 'PDK'],
  EKNG6K: [2022, 'Carrera S', 16118, 144989, 'PDK'],
  EKOQ4K: [2017, 'Carrera 4S Cabriolet', 59998, 103491, 'PDK'],
  XGG83N: [2026, 'Carrera GTS', 5390, 211999, null],
};

for (const row of pages) {
  test('Finder rendered page ' + row.id, () => {
    if (['245G02', 'OGGQ67', 'P0REDG'].includes(row.id)) {
      assert.throws(() => parseListing(row.text, row.url), expectedError('unavailable'));
      return;
    }
    const result = parseListing(row.text, row.url);
    assert.deepEqual([result.year, result.trim, result.miles, result.ask, result.transmission], expected[row.id]);
    assert.equal(result.msrp, ({ EKNG6K:146520, XGG83N:228600 })[row.id] ?? null);
    assert.equal(result.unlisted, row.id === 'WK356D');
    assert.deepEqual(result.options, snapshots.find(car => car.id === row.id).options.slice(0,2));
    assert.equal(result.cpo, row.id !== '050Q72');
    assert.ok(result.exterior && result.interior);
    if (row.id === 'EKOQ4K') assert.equal(result.vin, 'WP0CB2A97HS154818');
  });
}

test('reads identified schema car and categorised optional equipment from HTML', () => {
  const result = parseListing(schema, carUrl);
  assert.deepEqual([result.id, result.year, result.miles, result.ask, result.transmission, result.vin],
    ['3KXZGZ',2023,12658,125500,'PDK','WP0AD2A81PS271317']);
  assert.deepEqual(result.options, ['Premium Package', 'Luggage Net in Passenger Footwell']);
  assert.equal(result.status, 'listed');
});

test('rejects invalid sources; supports Finder links from filtered search and short ID links', () => {
  const short = 'https://finder.porsche.com/us/en-US/details/3KXZGZ';
  assert.equal(normalizeFinderUrl(short + '?model=718#photos'), short);
  assert.equal(normalizeFinderUrl(carUrl + '/?model=718'), carUrl);
  for (const invalid of ['http:' + carUrl.slice(6), 'https://not-porsche.com/us/en-US/details/3KXZGZ',
    'https://finder.porsche.com@foo.com/us/en-US/details/3KXZGZ', 'https://finder.porsche.com:8080/us/en-US/details/3KXZGZ',
    'https://user@finder.porsche.com/us/en-US/details/3KXZGZ', carUrl.replace('/us/', '/ca/'), carUrl.replace('/details/','/search/')]) {
    assert.throws(() => normalizeFinderUrl(invalid), expectedError('url'));
  }
});

test('missing ask stays blank despite recommended vehicles, financing payments and MSRP text', () => {
  const x = parseListing('2023 Porsche 718 Cayman GTS 4.0 (982)\nMileage 2,000 mi\nFinance from $1,001 / month\nOriginal MSRP $105,000\nSimilar Listings\n$135,000\n2025 Porsche 718 Cayman GT4 RS', carUrl);
  assert.equal(x.msrp,105000); assert.equal(x.ask,null); assert.equal(x.cpo,null); assert.equal(x.transmission,null);
});

test('reads a direct sticker link or marks a dealer modal as available', () => {
  const button = '<button data-testid="monroney-label-link" aria-label="See Window Sticker">Window Sticker</button>';
  const modal = parseListing(schema.replace('</body>', button + '</body>'), carUrl);
  assert.equal(modal.stickerUrl,null); assert.equal(modal.windowStickerAvailable,true);
  const link = 'https://monroneylabels.com/cars/11786389-2023-porsche-911/window_sticker.pdf';
  const linked = parseListing(schema.replace('</body>', '<a href="' + link + '">View Window Sticker</a></body>'), carUrl);
  assert.equal(linked.stickerUrl,link);
});

test('does not use a different car from a recommended vehicle schema', () => {
  const wrong = schema.replaceAll('3KXZGZ', 'D44503');
  assert.equal(parseListing(wrong, carUrl).ask, null);
});

test('permits a zero-mile reading, rejects a new listing and a non-sports car', () => {
  assert.equal(parseListing('2023 Porsche 911 Carrera\nMileage 0 mi').miles,0);
  assert.throws(() => parseListing('2023 Porsche 911 Carrera\nNew\n$150,000'),expectedError('new'));
  assert.throws(() => parseListing('2023 Porsche Macan S\nPre-Owned\n$60,000'),expectedError('model'));
  assert.throws(() => parseListing('<html><title>Vercel Security Checkpoint</title></html>',carUrl),expectedError('restricted'));
});

test('uses HTML reader response and preserves canonical identity', async () => {
  let target;
  const car = await importListing(carUrl + '?ignored=1', {fetchImpl: async (u,opts) => {
    target = u;
    assert.equal(opts.credentials, 'omit');
    return Response.json({data:{url:carUrl,finalUrl:carUrl,html:schema,httpStatus:200}});
  }});
  assert.equal(car.ask,125500); assert.equal(car.dataSource,'reader');
  assert.equal(target,'https://r.jina.ai/' + carUrl);
});

test('accepts an explicit upstream endpoint serving a plain page', async () => {
  const out = await importListing(carUrl, { endpoint:'https://example.com/api/finder', fetchImpl:async u => {
    assert.equal(new URL(u).searchParams.get('url'),carUrl);
    return new Response(schema);
  }});
  assert.equal(out.id,'3KXZGZ');
});

test('returns actionable errors on upstream outage, rate limit and unavailable IDs', async () => {
  for (const [status,code] of [[429,'rate'],[404,'unavailable'],[410,'unavailable'],[503,'network']]) {
    await assert.rejects(importListing(carUrl,{fetchImpl:async () => new Response('',{status})}),expectedError(code));
  }
  await assert.rejects(importListing(carUrl,{fetchImpl:async()=>Response.json({data:{httpStatus:429,html:'checking'}})}),expectedError('restricted'));
  await assert.rejects(importListing(carUrl,{fetchImpl:async()=>Response.json({data:{html:schema,url:carUrl,finalUrl:'https://finder.porsche.com/us/en-US/search'}})}),expectedError('unavailable'));
});

test('handles cancellation and a stalled response', async () => {
  const waitForSignal = (_, {signal}) => new Promise((_,reject) => {
    if (signal.aborted) reject(new Error('aborted'));
    else signal.addEventListener('abort', () => reject(new Error('aborted')), {once:true});
  });
  const ctrl = new AbortController(); ctrl.abort();
  await assert.rejects(importListing(carUrl,{fetchImpl:waitForSignal, signal:ctrl.signal}),expectedError('aborted'));
  await assert.rejects(importListing(carUrl,{fetchImpl:waitForSignal,timeoutMs:10}),expectedError('aborted'));
});


const retail = JSON.parse(await readFile(new URL('../public/data/retail.json', import.meta.url), 'utf8'));
const dealerSnapshots = retail.rows.map(row => ({ ...row, asOf: retail.asOf }));
const archive = [...snapshots, ...dealerSnapshots];

test('both Finder URL forms recover each uniquely identified archived vehicle', () => {
  for (const row of archive) {
    const long = findListingSnapshot(row.url, archive);
    const short = findListingSnapshot('https://finder.porsche.com/us/en-US/details/' + row.id + '?source=test', archive);
    assert.deepEqual(short, long);
    assert.equal(long.id, row.id);
    assert.equal(long.vin, row.vin ?? long.vin);
    assert.equal(long.model, row.model);
    assert.equal(long.year, row.year);
    assert.equal(long.dataSource, 'snapshot');
    assert.equal(long.ask, row.ask);
    assert.equal(long.miles, row.miles);
    assert.equal(long.trim, row.trim);
    assert.ok(long.options.length > 0);
  }
});

test('snapshot matching excludes foreign URLs, absent records and mismatched record URLs', () => {
  const row = dealerSnapshots[0];
  assert.throws(() => findListingSnapshot(row.url.replace('finder.porsche.com', 'example.com'), archive), expectedError('url'));
  assert.equal(findListingSnapshot(row.url, []), null);
  assert.equal(findListingSnapshot(row.url, [{...row,url:dealerSnapshots[1].url}]), null);
  assert.equal(findListingSnapshot(row.url, [{...row,asOf:null}]), null);
});

test('the latest capture wins with its own recorded price and options', () => {
  const row = snapshots[0];
  const newer = {...row, asOf:'2027-01-02', ask:109900, options:undefined, msrp:undefined};
  const hit = findListingSnapshot(row.url, [newer,row]);
  assert.equal(hit.ask,109900);
  assert.equal(hit.options,undefined);
  const closed = {...row, unlisted:true, lastRead:'2026-12-04T22:30:00.000Z'};
  assert.equal(findListingSnapshot(row.url, [row,closed]).unlisted,true);
});

test('imports a published text rendition when reader HTML is unavailable', async () => {
  const headers = [];
  const out = await importListing(carUrl, {fetchImpl:async (_, options) => {
    headers.push(options.headers.Accept);
    return headers.length === 1 ? Response.json({data:{httpStatus:429}}) :
      new Response('URL Source: ' + carUrl + '\n' + pages.find(p=>p.id==='3KXZGZ').text);
  }});
  assert.deepEqual(headers, ['application/json','text/plain']);
  assert.equal(out.ask,125500);
});

test('refuses a different vehicle and respects the reader rate limit', async () => {
  await assert.rejects(importListing(carUrl,{fetchImpl:async()=>Response.json({data:{url:carUrl.replace('3KXZGZ','D44503'),html:schema}})}), expectedError('identity'));
  let count=0;
  await assert.rejects(importListing(carUrl,{fetchImpl:async()=>{count++;return new Response('',{status:429});}}),expectedError('rate'));
  assert.equal(count,1);
});

test('the browser handoff accepts bounded text and only US Finder URLs', async () => {
  const {receiveFinderPage} = await import('../public/finder-bookmark.js');
  const pack=(url,text)=>'#finder-page='+new URLSearchParams({url,text});
  assert.deepEqual(receiveFinderPage(pack(carUrl,'Cayman & options'),normalizeFinderUrl),{url:carUrl,text:'Cayman & options'});
  assert.throws(()=>receiveFinderPage(pack('https://example.com/','Cayman'),normalizeFinderUrl),expectedError('url'));
  assert.equal(receiveFinderPage(pack(carUrl,'a'.repeat(40001)),normalizeFinderUrl),null);
});

test('retries the screenshot error and failed preflight with a simple text request', async () => {
  for (const kind of ['503','preflight','stalled']) {
    const requests = [];
    const handle = async (url, {headers, signal}) => {
      requests.push(headers);
      if (headers.Accept === 'text/plain') return new Response(pages.find(p=>p.id==='3KXZGZ').text);
      if (kind === '503') return new Response('', {status:503});
      if (kind === 'preflight') throw new TypeError('Failed to fetch');
      return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new Error('Timed out')),{once:true}));
    };
    const listing = await importListing(carUrl, {fetchImpl:handle, timeoutMs:200});
    assert.equal(listing.ask,125500);
    assert.deepEqual(requests[1],{Accept:'text/plain'});
  }
});

test('an explicit reader denial is terminal', async () => {
  let calls=0;
  await assert.rejects(importListing(carUrl,{fetchImpl:async()=>{calls++;return new Response('',{status:403})}}),expectedError('denied'));
  assert.equal(calls,1);
});
