import assert from 'node:assert/strict';
import test from 'node:test';
import {appraise,comparableSales,forecast} from '../public/model.js';

const subject={model:'718',trim:'Cayman GTS 4.0',year:2023,miles:10000,ask:110000,transmission:'Manual'};
const records=[0,1,2,3,4,5].map((i)=>({...subject,ask:undefined,price:88000+i*2500,miles:6000+i*1800,
  date:'2026-02-0'+(i+1),url:'https://example.org/sale/'+i,vin:'WP0AD2A80PS00000'+i}));
const asOf='2026-12-04';
test('asking price changes the rating independently of the fitted value',()=>{
  const x=appraise({...subject,ask:50000},records,asOf), y=appraise({...subject,ask:200000},records,asOf);
  assert.equal(x.value,y.value);assert.equal(x.verdict,'Good');assert.equal(y.verdict,'Bad');
  assert.equal(appraise({...subject,ask:x.value},records,asOf).verdict,'Fair');
  assert.ok(x.counter<50000);assert.ok(y.counter<=y.value);
  assert.ok(y.low<y.value && y.high>y.value);
});
test('unknown asking price can still receive a value and never gets a counter',()=>{
  const r=appraise({...subject,ask:null},records,asOf);assert.ok(r.value>0);assert.equal(r.counter,null);assert.equal(r.verdict,'Unrated');
});
test('valuation honors user-documented acquisition adjustments and does not monetize unpriced options',()=>{
  const a=appraise(subject,records,asOf);
  assert.equal(appraise({...subject,adjustment:1000,msrp:150000},records,asOf).value,a.value+1000);
  assert.equal(appraise({...subject,options:['Paint to Sample']},records,asOf).value,a.value);
});
test('three distinct eligible transactions, a nearby mileage and a recent sale are required',()=>{
  for(const r of [
    appraise(subject,records.slice(0,2),asOf),
    appraise(subject,records.map(x=>({...x,vin:'WP0AD2A80PS999999'})),asOf),
    appraise(subject,records,'2030-01-01'),
    appraise({...subject,miles:150000},records,asOf),
    appraise({...subject,miles:null},records,asOf),
    appraise({...subject,transmission:'unknown'},records,asOf)
  ]) {assert.equal(r.value,null);assert.equal(r.verdict,'Unrated');assert.deepEqual(forecast(subject,r,asOf),[]);}
});
test('the subject VIN and URL, future dates, different drivetrain grades, bodies and gearboxes stay out',()=>{
 const extras=[{...records[0],date:'2027-01-01'},{...records[0],trim:'Boxster GTS 4.0'},
   {...records[0],trim:'Cayman GTS'}, {...records[0],transmission:'PDK'}];
 assert.equal(comparableSales({...subject,vin:records[0].vin,url:records[1].url},[...records,...extras],asOf).length,4);
});
test('991.2 and 992.1 do not mix even within a one-year model change',()=>{
 const x={...subject,model:'911',trim:'Carrera 4S Coupe',year:2020,generation:'992.1'};
 const c=records.map(r=>({...r,model:'911',trim:'Carrera 4S',year:2019,generation:'991.2'}));
 assert.equal(appraise(x,c,asOf).value,null);
 assert.ok(appraise(x,c.map(r=>({...r,year:2021,generation:'992.1'})),asOf).value);
});
test('vintage and newer phased 996, US unknown transition years, and phase mismatches are handled',()=>{
 const x={...subject,model:'911',trim:'Carrera',year:2001,generation:'996.1'};
 const c=records.map(r=>({...r,model:'911',trim:'Carrera',year:2002,generation:'996.2'}));
 assert.equal(appraise(x,c,asOf).value,null);
 assert.equal(appraise({...x,year:2012,generation:null},c,asOf).value,null);
});
test('future values honor annual mileage, stress bands and 1/3/5 year horizons',()=>{
 const appraisal=appraise(subject,records,asOf);
 const zero=forecast({...subject,annualMiles:0},appraisal,asOf), used=forecast({...subject,annualMiles:10000},appraisal,asOf);
 assert.deepEqual(used.map(r=>r.years),[1,3,5]);assert.deepEqual(used.map(r=>r.miles),[20000,40000,60000]);
 for(let i=0;i<3;i++){assert.ok(zero[i].value>used[i].value);assert.ok(used[i].low<=used[i].value && used[i].value<=used[i].high);}
 const collector=forecast({...subject,trim:'Cayman GT4',annualMiles:5000},appraisal,asOf);
 assert.equal(collector[2].value,appraisal.value);assert.ok(collector[2].collector);
});
test('sticker adjustment requires two verified same-year peer stickers and is capped',()=>{
 const peers=records.map(r=>({...r,msrp:100000}));
 const settings={method:'weighted',yearSlope:.02,mileageSlope:.04,radius:.12,stickerShare:.3};
 const neutral=appraise({...subject,msrp:100000},peers,asOf,settings);
 const premium=appraise({...subject,msrp:110000},peers,asOf,settings);
 assert.equal(premium.stickerAdjustment,3000);assert.equal(premium.hammer-neutral.hammer,3000);
 assert.equal(appraise({...subject,msrp:null},peers,asOf,settings).stickerAdjustment,0);
 assert.equal(appraise({...subject,msrp:110000},peers.map((r,i)=>i ? {...r,year:2022}:r),asOf,settings).stickerAdjustment,0);
 const capped=appraise({...subject,msrp:970000},peers,asOf,settings);
 assert.ok(capped.stickerAdjustment<=neutral.hammer*.07+1);
});
test('catalog Touring Package, G-series and F-series nomenclature can match original auction names',()=>{
 for(const [year,trim,sourceTrim,gen,sourceGen] of [
   [2018,'GT3 Touring Package','GT3 Touring','991.2','991.2'],
   [1987,'Carrera 3.2 Coupe','Carrera','930 (G-Series)','G-Series'],
   [1987,'930 Turbo Coupe','Turbo','930 (G-Series)','930'],
   [1973,'911 T Coupe','T','F (Original)','F-Series']]){
   const v={...subject,model:'911',year,trim,generation:gen};
   const peers=records.map(r=>({...r,model:'911',year,trim:sourceTrim,generation:sourceGen}));
   assert.ok(appraise(v,peers,asOf).value,trim);
 }
});
