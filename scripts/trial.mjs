import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {appraise,quantile,projectResale,vehicleId,cohortKey} from '../public/model.js';
const file = path => fileURLToPath(new URL(path,import.meta.url));
const json = path => JSON.parse(readFileSync(file(path),'utf8'));
const cutoff = '2026-10-01';
const records = [...json('../public/data/sales718.json'),...json('../public/data/sales911.json')]
  .sort((a,b)=>a.date.localeCompare(b.date) || a.url.localeCompare(b.url));
const pilot = json('./trial-pilot.json');
const pilotVins = new Set(pilot.map(r=>r.vin));
const mean = a => a.length ? a.reduce((s,n)=>s+n,0)/a.length : null;
const round = (n,places=2) => n === null ? null : +n.toFixed(places);
const signed = rows=>rows.map(r=>(r.predicted-r.actual)/r.actual);
const percent = fraction => fraction === null ? null : round(fraction*100);
const metrics = rows => {
  const err=signed(rows), abs=err.map(Math.abs);
  return {n:rows.length, medianAbsolutePct:percent(quantile(abs,.5)),
    meanAbsolutePct:percent(mean(abs)),signedBiasPct:percent(mean(err)),maeUsd:round(mean(rows.map(r=>Math.abs(r.predicted-r.actual))),0),
    rangeCoveragePct:percent(mean(rows.map(r=>+(r.low<=r.actual && r.actual<=r.high))))};
};
const dateBefore = date => new Date(Date.parse(date)-86400000).toISOString().slice(0,10);
const options = [
  {name:'Unweighted peer median',method:'median',mileageSlope:0,yearSlope:0},
  {name:'Similarity weights',method:'weighted',mileageSlope:0,yearSlope:0},
  {name:'Weights and mild mileage normalization',method:'weighted',mileageSlope:.04,yearSlope:0},
  {name:'Weights, mileage and model year',method:'weighted',mileageSlope:.08,yearSlope:.025}
];
// Starts with a separate real 718 pilot. Its VINs cannot become independent final-period targets.
function pilotTrial() {
  const rows=[];
  for (const target of pilot) {
    const peers=pilot.filter(p=>p.date<target.date && Date.parse(target.date)-Date.parse(p.date)<365*3*86400000 &&
      p.trim===target.trim && p.transmission===target.transmission && Math.abs(p.year-target.year)<=3 && p.vin!==target.vin);
    if(peers.length<3)continue;
    const prices=peers.map(p=>p.price), pre={date:target.date,trim:target.trim,actual:target.price};
    const comparisons=[quantile(prices,.5)];
    for(const slope of [0,.02,.04,.08]){
      let sw=0, sp=0;
      for(const p of peers){
        const miles=Math.log((target.miles+5000)/(p.miles+5000)), lag=(Date.parse(target.date)-Date.parse(p.date))/86400000;
        const w=2**(-lag/470 -Math.abs(p.year-target.year)/2-Math.abs(miles));
        sp+=p.price*Math.exp(-slope*miles)*w;
        sw+=w;
      }
      comparisons.push(sp/sw);
    }
    rows.push({...pre,comparisons});
  }
  return {records:pilot.length,tests:rows.length,note:'Frozen exploratory sample collected before the production data-quality review. Modified cars discovered in review were removed from the production comparable archive.',variants:['Median','Weights','Mileage 0.02','Mileage 0.04','Mileage 0.08'].map((name,i)=>{
    const m=metrics(rows.map(r=>({...r,predicted:r.comparisons[i]})));delete m.rangeCoveragePct;return {name,...m};
  })};
}
const identified = records.filter(vehicleId);
const firstDate = new Map();
for(const s of identified)if(!firstDate.has(s.vin))firstDate.set(s.vin,s.date);
const test=identified.filter(s=>s.date>=cutoff && !pilotVins.has(s.vin) && firstDate.get(s.vin)===s.date);
const firstEvents = new Set();
const testUnique=test.filter(s=>{if(firstEvents.has(s.vin))return false;firstEvents.add(s.vin);return true;});
const calibration=identified.filter(s=>s.date<cutoff && firstDate.get(s.vin)===s.date);
const calVins = new Set();
const calibrationUnique=calibration.filter(s=>{if(calVins.has(s.vin))return false;calVins.add(s.vin);return true;});
function run(targets,settings) {
  const rows=[];
  for(const s of targets){
    const date=dateBefore(s.date);
    const a=appraise({...s,adjustment:0,ask:null},identified,date,settings);
    if(!a.value)continue;
    const fee=Math.max(250,Math.min(7500,s.price*.05));
    // Hammer errors compare like with like. Coverage compares fee-equivalent amounts.
    rows.push({date:s.date,model:s.model,trim:s.trim,vin:s.vin,source:s.url,actual:s.price,predicted:a.hammer,
      low:a.low-fee,high:a.high-fee,comps:a.comps.length,stickerComps:a.stickerComps});
  }
  return rows;
}
const trials=options.map(candidate=>{
  const rows=run(calibrationUnique,{...candidate,radius:.1});
  return {candidate,metrics:metrics(rows)};
});
// Median absolute percentage error is robust to collector outliers. Break ties on mean absolute error.
const chosen=trials.filter(t=>t.metrics.n>0).sort((a,b)=>a.metrics.medianAbsolutePct-b.metrics.medianAbsolutePct ||
  a.metrics.meanAbsolutePct-b.metrics.meanAbsolutePct)[0]?.candidate ?? options[0];
const stickerTrials=[0,.15,.3,.5].map(stickerShare=>{
  const observed=run(calibrationUnique,{...chosen,stickerShare,radius:.1}).filter(r=>r.stickerComps>=2);
  return {stickerShare,metrics:metrics(observed)};
});
const noSticker=stickerTrials[0].metrics;
const preferred=stickerTrials.filter(c=>c.metrics.n>=15 &&
  c.metrics.medianAbsolutePct<=noSticker.medianAbsolutePct && c.metrics.meanAbsolutePct<=noSticker.meanAbsolutePct)
  .sort((a,b)=>a.metrics.meanAbsolutePct-b.metrics.meanAbsolutePct || a.stickerShare-b.stickerShare)[0];
const stickerShare=preferred?.stickerShare||0;
const calRows=run(calibrationUnique,{...chosen,stickerShare,radius:.1});
const calibrationErrors=calRows.map(r=>Math.abs(Math.log(r.predicted/r.actual))).sort((a,b)=>a-b);
const rank=Math.min(calibrationErrors.length-1,Math.ceil(.80*(calibrationErrors.length+1))-1);
const radius=Math.max(.08,calibrationErrors.length>=12?calibrationErrors[rank]:.18);
const fit={stickerShare,method:chosen.method,mileageSlope:chosen.mileageSlope,yearSlope:chosen.yearSlope,radius:round(radius,5)};
const testRows=run(testUnique,fit);
const section=(all,rows)=>({targets:all.length,scored:rows.length,coveragePct:percent(rows.length/all.length||0),
  from:all[0]?.date??null,through:all.at(-1)?.date??null,metrics:metrics(rows),
  byModel:Object.fromEntries(['718','911'].map(m=>[m,metrics(rows.filter(r=>r.model===m))]))});
// Include all observed repeat-sale pairs at least half a year apart, with consistent odometers.
const byIdentity=new Map();
for(const sale of identified){
  if(!byIdentity.has(sale.vin)) byIdentity.set(sale.vin,[]);
  byIdentity.get(sale.vin).push(sale);
}
const paired=new Map();
const pairKey=r=>r.startUrl.split('?')[0].replace(/\/$/,'')+' '+r.endUrl.split('?')[0].replace(/\/$/,'');
for(const group of byIdentity.values()){
  for(let i=1;i<group.length;i++){
    const a=group[i-1], b=group[i], years=(Date.parse(b.date)-Date.parse(a.date))/(365.25*86400000);
    if(years<.5 || years>5.5 || a.miles>b.miles || a.trim!==b.trim || a.transmission!==b.transmission) continue;
    const r={year:a.year,model:a.model,trim:a.trim,startDate:a.date,endDate:b.date,
      startMiles:a.miles,endMiles:b.miles,startPrice:a.price,endPrice:b.price,startUrl:a.url,endUrl:b.url};
    paired.set(pairKey(r),r);
  }
}
for(const s of json('./trial-resales.json')) if(!paired.has(pairKey(s)))paired.set(pairKey(s),s);
const resaleChecks=[...paired.values()].map(s=>{
  const years=(Date.parse(s.endDate)-Date.parse(s.startDate))/(365.25*86400000);
  const vehicle={...s,miles:s.startMiles,annualMiles:(s.endMiles-s.startMiles)/years};
  const anchor={value:s.startPrice,low:s.startPrice,high:s.startPrice};
  const scenario=projectResale(vehicle,anchor,s.startDate,years);
  return {year:s.year,model:s.model,trim:s.trim,years:round(years),actual:s.endPrice,
    predicted:scenario.value,low:scenario.low,high:scenario.high,source:s.endUrl,priorSource:s.startUrl};
});
const asOf=new Date().toISOString().slice(0,10);
const catalog=json('../public/data/catalog.json');
const pools=new Map();
for(const s of records){
  const key=cohortKey(s);
  if(!key)continue;
  if(!pools.has(key))pools.set(key,[]);
  pools.get(key).push(s);
}
const recentFrom=new Date(Date.parse(asOf)-1096*86400000).toISOString().slice(0,10);
const coverage=catalog.vehicles.map(row=>{
  let matches=0;
  for(const transmission of ['Manual','PDK','Tiptronic']){
    const v={model:row.family,year:row.year,trim:row.trim,generation:row.generation,transmission};
    const pool=pools.get(cohortKey(v)) || [];
    if(pool.length<3)continue;
    const nearby=pool.filter(p=>Math.abs(p.year-row.year)<=3 && p.date<=asOf && p.date>=recentFrom);
    if(nearby.length<3) continue;
    const probe={...v,miles:quantile(nearby.map(p=>p.miles),.5)};
    if(appraise(probe,pool,asOf,fit).value)matches++;
  }
  return {family:row.family,matches};
});
const configCoverage=Object.fromEntries(['718','911','all'].map(f=>{
  const rows=f==='all'?coverage:coverage.filter(r=>r.family===f);
  return [f,{catalogVariants:rows.length,supportedVariants:rows.filter(r=>r.matches>0).length}];
}));
const report={
  asOf,configurationCoverage:{...configCoverage,method:'Probe each catalog year/trim at the matched recent peer median mileage in each gearbox. A configuration counts if any gearbox receives a supported valuation. Specific mileages, gearboxes and as-of dates can yield different results.'},dataThrough:records.at(-1)?.date,records:records.length,identified:identified.length,
  cutoff,pilot:pilotTrial(),resaleChecks:{metrics:metrics(resaleChecks),rows:resaleChecks,
    byApproximateHorizon:Object.fromEntries([1,3,5].map(n=>[n,metrics(resaleChecks.filter(r=>Math.abs(r.years-n)<=.5))])),
    note:'Adjacent sales of the same VIN in the archive, supplemented by seven individually sourced same-car repeat histories. Pairs span 0.5 to 5.5 years with consistent reported mileage. The projection starts from the first hammer price using actual subsequent mileage. Small, selected samples, rounded odometers, repairs and market cycles limit their predictive value.'},candidates:trials.map(t=>({name:t.candidate.name,metrics:t.metrics})),
  selected:chosen.name,fit,stickerTrial:{
    method:'For documented VIN sticker totals and at least two same-year, same-trim and gearbox peers with sticker totals, trial 0%, 15%, 30% or 50% retention of the sticker difference. Limit the correction to ±7% of estimated hammer. Select on at least 15 pre-cutoff predictions if both mean and median percentage error improve or tie. Compare with zero adjustment on identical held-out cars.',
    candidates:stickerTrials,selected:stickerShare,
    test:metrics(testRows.filter(r=>r.stickerComps>=2)),
    zeroAdjustmentTest:metrics(run(testUnique,{...fit,stickerShare:0}).filter(r=>r.stickerComps>=2))},
  calibration:section(calibrationUnique,run(calibrationUnique,fit)),
  test:section(testUnique,testRows),baseline:section(testUnique,run(testUnique,{...options[0],radius:fit.radius})),
  method:'The first 54-sale 718 pilot compared five approaches. Calibration chooses the lowest median absolute percentage error through 2026-09-30. Each target uses only sales strictly before its day, excluding its VIN; only VIN-identified sales enter the trial. Final testing starts 2026-10-01 on first-seen VINs outside the pilot. Previously completed test-period auctions can inform later valuations. Prices are winning bids. Range coverage is measured in buyer-equivalent dollars. Rounded USD MAE and signed bias supplement median error.',
  limitations:'A curated enthusiast-auction sample. Only configurations with sufficiently recent exact peers can be scored. Dealer retail transactions, CPO premiums and future resale values have no independent holdout. Forecasts use scenarios; their ranges are not statistical confidence intervals.',
  historicalExamples:testRows.slice(-5).map(({vin,low,high,...row})=>row)
};
writeFileSync(file('../public/model-fit.js'),'// Generated by node scripts/trial.mjs using the calibration period only.\nexport const MODEL_FIT = '+JSON.stringify(fit)+';\n');
writeFileSync(file('../public/data/validation.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({records:report.records,fit,selected:report.selected,calibration:report.calibration,test:report.test,baseline:report.baseline},null,2));
