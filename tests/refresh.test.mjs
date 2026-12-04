import test from 'node:test';
import assert from 'node:assert/strict';
import { auctionURL, mergeSale, parseSale } from '../scripts/refresh-sales.mjs';

const url = 'https://bringatrailer.com/listing/2021-porsche-718-cayman-gt4-38/';
const vehicles = [{year:2021,family:'718',trim:'Cayman GT4',generation:'982'}];
// Compact excerpt of the 2026-11-20 outcome, with gallery, article, domain navigation and discussion omitted.
const factExcerpt = `URL Source: ${url}

# 9k-Mile 2021 Porsche 718 Cayman GT4 6-Speed

Sold for **USD $112,000**11/20/2026
[View Result](${url}#listing-bid)

[**Location**Located in United States](https://bringatrailer.com/location/united-states/)

**Listing Details**
*   Chassis: [WP0AC2A89MK289045]
*   9k Miles
*   Six-Speed Manual Transaxle
`;
const parse = (s, asOf='2026-12-04') => parseSale(s,url,vehicles,asOf);
test('uses the completed US auction hammer price and sourced configuration', () => {
  assert.deepEqual(parse(factExcerpt), {url,year:2021,model:'718',trim:'Cayman GT4',generation:'982',vin:'WP0AC2A89MK289045',
    date:'2026-11-20',price:112000,miles:9000,transmission:'Manual',source:'Bring a Trailer'});
});
for (const [description,original,replacement] of [
  ['bid-only listing','Sold for','Bid to'],['Canadian currency','USD','CAD'],
  ['unknown country','Located in United States','Located in Canada'],
  ['branded paperwork','9k Miles','Salvage Title\n*   9k Miles'],
  ['uncertain odometer','9k Miles','9k Miles Shown, TMU'],['distance reported in km','9k Miles','9k Kilometers'],
  ['noncatalog edition','GT4 6-Speed','GT4 Clubsport 6-Speed'],
  ['invalid VIN','WP0AC2A89MK289045','WP0AC2A89IK289045'],['bad date','11/20/2026','02/30/2026'],
  ['other listing in response',url,'https://bringatrailer.com/listing/other/'],
]) test('rejects '+description,()=>assert.throws(()=>parse(factExcerpt.replace(original,replacement))));
test('disregards sold results appearing below the primary result', () => {
  assert.throws(()=>parse(factExcerpt.replace('Sold for','Current bid').replace('[**Location**','Sold for **USD $99,000**11/20/2026\n[**Location**')));
});
test('rejects future sales and nonauction URLs', () => {
  assert.throws(()=>parse(factExcerpt,'2026-11-19'));
  for(const other of ['http://bringatrailer.com/listing/sample/','https://example.com/listing/x/',
    'https://bringatrailer.com/porsche/911/','https://name@bringatrailer.com/listing/x/']) assert.throws(()=>auctionURL(other));
});
test('deduplicates syndicated VIN/date, flags conflicts and retains genuine repeat sales', () => {
  const row=parse(factExcerpt), archive=[];
  assert.equal(mergeSale(archive,row),true);
  assert.equal(mergeSale(archive,{...row,url:'https://other.example/lot'}),false);
  assert.throws(()=>mergeSale(archive,{...row,price:111000}));
  assert.equal(mergeSale(archive,{...row,url:'https://other.example/lot',date:'2026-12-03'}),true);
  assert.equal(archive.length,2);
});
