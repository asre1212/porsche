import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discover, venueURL, weekly } from './refresh-weekly.mjs';

const asOf='2026-12-04', base='https://pistonprice.com', index='/cars/2021-porsche-718-cayman-gt4-38';
const url='https://bringatrailer.com/listing/2021-porsche-718-cayman-gt4-38/';
const table='<ul class="ssr-rows"><li><a href="'+index+'">2021 Porsche 718 Cayman GT4</a>: Sold for $80,000 before fee · Nov 20, 2026 · Bring a Trailer · 9,000 miles</li></ul>';
const detail='<a href="'+url+'">View the original listing on Bring a Trailer</a>';
const outcome=`URL Source: ${url}

# 9k-Mile 2021 Porsche 718 Cayman GT4 6-Speed

Sold for **USD $112,000**11/20/2026
[View Result](${url}#listing-bid)
[**Location**Located in United States](https://bringatrailer.com/location/united-states/)

**Listing Details**
*   Chassis: [WP0AC2A89MK289045]
*   9k Miles
*   Six-Speed Manual Transaxle
*   Clean Carfax Report
`;
const vehicles=[{year:2021,family:'718',trim:'Cayman GT4',generation:'982'}];
const setup=(primary,stage) => ({vehicles,asOf,perMarket:1,markets:['/porsche/cayman/718'],pause:0,stage,
  archive:{'718':[],'911':[]},fetchPage:async u=>{
    if (u==='https://r.jina.ai/'+url) {if (primary instanceof Error) throw primary; return primary;}
    if(u===base+index) return detail;
    return table;
  }});

test('discovers recent closed BaT candidates only; resolves only original BaT details',()=>{
  assert.deepEqual(discover(table,asOf),[base+index]);
  for(const [old,other] of [['Sold for','Bid to'],['Bring a Trailer','Cars &amp; Bids'],['2026','2023']])
    assert.deepEqual(discover(table.replace(old,other),asOf),[]);
  assert.throws(()=>discover('<h1>Unavailable</h1>',asOf));
  assert.equal(venueURL(detail),url);
  assert.throws(()=>venueURL(detail.replace('bringatrailer.com','example.com')));
});
test('stages the primary venue price and leaves the archive intact', async()=>{
  const parent=await mkdtemp(join(tmpdir(),'refresh-sales-'));
  try {
    const args=setup(outcome,join(parent,'next'));
    const result=await weekly(args);
    assert.equal(result.added,1);
    assert.equal((JSON.parse(await readFile(join(args.stage,'sales718.json'),'utf8')))[0].price,112000);
    assert.deepEqual(args.archive,{'718':[],'911':[]});
  } finally {await rm(parent,{recursive:true,force:true});}
});
test('fails closed for blocked upstreams and skips ineligible auctions',async()=>{
  await assert.rejects(()=>weekly(setup(Error('HTTP 429'))),/incomplete/);
  await assert.rejects(()=>weekly({...setup(outcome),fetchPage:async()=>'<title>Access denied</title>'}),/incomplete/);
  const result=await weekly(setup(outcome.replace('Sold for','Bid to')));
  assert.equal(result.added,0);
  assert.equal(result.rejected.length,1);
});
test('automated additions exclude materially modified cars, including 4.5L conversions',async()=>{
  const result=await weekly(setup(outcome.replace('Clean Carfax Report','4.5L Flat-Six\n*   Clean Carfax Report')));
  assert.equal(result.verified,0);
  assert.equal(result.added,0);
});
test('known canonical URLs bypass refetching a primary listing',async()=>{
  const args=setup(Error('Primary should not have been requested'));
  args.archive['718'].push({url:url+'?tracking=1'});
  const result=await weekly(args);
  assert.equal(result.existing,1);
  assert.deepEqual(result.inaccessible,[]);
});
