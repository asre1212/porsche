import { MODEL_FIT } from './model-fit.js';

export const MODEL_NOTES = {
  comparisons: 'US auction sales are matched on model, trim, body, generation and transmission. Up to 12 nearby sales from the preceding 36 months set the value. At least three distinct comparable cars and one sale within 18 months are required.',
  basis: 'Buyer-equivalent auction value uses a current illustrative 5% vehicle buyer fee capped at $7,500, before tax and shipping. Enter any independently justified condition, equipment or warranty difference in dollars. With a documented original sticker and at least two same-year sticker peers, the model can apply a calibrated share of their sticker difference, capped at 7% of hammer. Individual options have no automatic premium.',
  uncertainty: 'The fair range uses historical prediction errors and local price dispersion. The counter sits in the lower half of the range, capped below the asking price. Condition, accident history, unusual equipment and regional demand can materially change the outcome.',
  forecast: 'Planning scenarios annualize published five-year retention and apply it to today’s used value. Annual mileage is measured relative to an assumed 5,000-mile reference to avoid counting normal use twice. Cars at least 15 years old and GT/limited-production variants use a flat-market starting assumption. Annual market stresses of ±5 log points (±8 for collectors) widen the range by horizon. These are scenario bands.'
};

export const FORECAST_SOURCES = [
  { name: 'iSeeCars · 2026 five-year study', url: 'https://www.iseecars.com/cars-that-hold-their-value-study' },
  { name: 'iSeeCars · convertible residuals', url: 'https://www.iseecars.com/resale-value/luxury-convertibles' },
  { name: 'Bring a Trailer · buyer fees', url: 'https://bringatrailer.com/how-bat-works/' },
  { name: 'Cars & Bids · buyer fees', url: 'https://carsandbids.com/what-is/' },
  { name: 'PCARMARKET · buyer agreement', url: 'https://www.pcarmarket.com/buyer-agreement' }
];

const DAY = 86400000;
const finite = n => n !== null && n !== undefined && n !== '' && Number.isFinite(Number(n));
const round = n => Math.round(n / 100) * 100;
const day = date => Date.parse(String(date).slice(0,10) + 'T00:00:00Z') / DAY;
const limit = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const fee = value => limit(value * .05, 250, 7500);
const mileageLog = (a,b) => Math.log((a + 5000) / (b + 5000));

export function quantile(numbers, p) {
  if (!numbers.length) return null;
  const sorted = [...numbers].sort((a,b) => a-b);
  const index = (sorted.length - 1) * p;
  return sorted[Math.floor(index)] + (sorted[Math.ceil(index)]-sorted[Math.floor(index)]) * (index % 1);
}

function trimKey(value) {
  return String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(porsche|911|718|coupe|base)\b/g, '')
    .replace(/\b(boxster )?spyder\b/g, 'spyder')
    .replace(/\b(?:with )?touring package\b/g, 'touring')
    .replace(/\b930 (?=turbo)/g, '')
    .replace(/\bcarrera 3\.2\b/g, 'carrera')
    .replace(/\b(25th anniversary( edition)?|25 year edition)\b/g, '25 years')
    .replace(/\b(4\.0|40)\b/g, '40')
    .replace(/[^a-z0-9]/g, '');
}

function gearbox(value) {
  if (/manual|[5-7][ -]speed(?!.*pdk)/i.test(value || '') && !/pdk|auto|tiptronic/i.test(value)) return 'Manual';
  if (/pdk|doppelkupplung/i.test(value || '')) return 'PDK';
  if (/tiptronic/i.test(value || '')) return 'Tiptronic';
  return null;
}

function generation(car) {
  const family = String(car.model), y = +car.year, trim = trimKey(car.trim);
  if (family === '718') return y >= 2017 && y <= 2025 ? '982' : null;
  if (family !== '911') return null;
  const explicit = (car.generation || '').toString().toLowerCase().replace(/(99[1267])[\s-]+([12])\b/, '$1.$2');
  if (/^f[ (–-]|^f$/.test(explicit) || (!explicit && y>=1965 && y<=1973)) return 'f-series';
  if (/g-series|g[ -]model/.test(explicit)) return /turbo/.test(trim) ? '930' : 'g-series';
  if (y>=1974 && y<=1988 && !explicit) return /turbo/.test(trim) ? '930' : 'g-series';
  const exact = explicit.match(/\b(99[1276]\.[12]|99[36]|964|930)\b/);
  if (exact && exact[1] !== '996') return exact[1];
  // Overlap years with an unknown phase require a documented generation.
  if (y >= 2026 && !/gt3rs/.test(trim)) return '992.2';
  if (y >= 2020 && y <= 2024 && !/speedster/.test(trim)) return '992.1';
  if (y >= 2017 && y <= 2019 && !(y === 2017 && /^gt3/.test(trim))) return '991.2';
  if (y >= 2014 && y <= 2016) return '991.1';
  if (y === 2013 && /^carrera/.test(trim)) return '991.1';
  if (y >= 2009 && y <= 2011 && !(y === 2009 && /turbo|gt[23]/.test(trim))) return '997.2';
  if (y >= 2006 && y <= 2008) return '997.1';
  if (y >= 2002 && y <= 2004) return '996.2';
  if (y >= 1999 && y <= 2001) return '996.1';
  if (exact?.[1] === '996') return null;
  return null;
}

export function vehicleId(car) {
  const id=String(car?.vin || '').trim().toUpperCase();
  if (/^[A-HJ-NPR-Z0-9]{17}$/.test(id)) return id;
  return +car.year<1981 && /^[A-Z0-9]{6,16}$/.test(id) ? id : '';
}

export function cohortKey(car) {
  const gen=generation(car), trim=trimKey(car.trim), tx=gearbox(car.transmission);
  return gen && trim && tx ? [car.model,gen,trim,tx].join('|') : null;
}

export function comparableSales(vehicle, sales, asOf) {
  const end = day(asOf), gen = generation(vehicle), trim = trimKey(vehicle.trim), tx = gearbox(vehicle.transmission);
  if (!gen || !trim || !tx || !Number.isFinite(end) || !finite(vehicle.miles) || +vehicle.miles < 0) return [];
  const subjectVin = vehicleId(vehicle);
  const unique = new Map();
  for (const sale of sales) {
    const daysAgo = end - day(sale.date);
    if (!Number.isFinite(daysAgo) || daysAgo < 0 || daysAgo > 1096 || !finite(sale.price) || +sale.price <= 0 ||
        !finite(sale.miles) || +sale.miles < 0 || trimKey(sale.trim) !== trim || String(sale.model) !== String(vehicle.model) ||
        generation(sale) !== gen || gearbox(sale.transmission) !== tx || Math.abs(sale.year - vehicle.year) > 3) continue;
    const vin = vehicleId(sale);
    if ((subjectVin && subjectVin === vin) || (vehicle.url && vehicle.url === sale.url)) continue;
    const key = vin || sale.url;
    if (!key || (unique.has(key) && unique.get(key).date >= sale.date)) continue;
    const milesDifference = mileageLog(+vehicle.miles, +sale.miles);
    const weight = 2 ** (-daysAgo/470 - Math.abs(sale.year - vehicle.year)/2 - Math.abs(milesDifference));
    unique.set(key, { ...sale, daysAgo, weight, milesDifference });
  }
  return [...unique.values()].sort((a,b) => b.weight-a.weight || b.date.localeCompare(a.date)).slice(0,12);
}

function unrated(reason, comps, asOf) {
  return { value:null, low:null, high:null, counter:null, verdict:'Unrated', reason, comps,
    confidence:'Insufficient', marketDate:asOf, basis:MODEL_NOTES.basis, hammer:null };
}

export function appraise(vehicle, sales, asOf = new Date().toISOString().slice(0,10), settings = MODEL_FIT) {
  if (!finite(vehicle.year) || !finite(vehicle.miles) || +vehicle.miles < 0 || !gearbox(vehicle.transmission))
    return unrated('Enter the model year, mileage and transmission to match completed sales.', [], asOf);
  const peers = comparableSales(vehicle,sales,asOf);
  if (peers.length < 3) return unrated('At least three recent, same-generation sales with the same trim, body and gearbox are needed.',peers,asOf);
  if (Math.min(...peers.map(p=>p.daysAgo)) > 548) return unrated('The latest matching sale is more than 18 months old.',peers,asOf);
  if (!peers.some(p=>Math.abs(p.miles-vehicle.miles) <= Math.max(18000,+vehicle.miles*.45)))
    return unrated('Comparable mileages are too far from this car for a supported price.',peers,asOf);

  const baseline = settings.method === 'median';
  const comps = peers.map(p => {
    const shift = baseline ? 0 : limit(-settings.mileageSlope*p.milesDifference + settings.yearSlope*(vehicle.year-p.year), -.22,.22);
    return {...p,adjusted:Math.round(p.price*Math.exp(shift))};
  });
  const logs = comps.map(p=>Math.log(p.adjusted));
  const mid = quantile(logs,.5);
  const w = comps.reduce((sum,p)=>sum+p.weight,0);
  const guardedMean = logs.reduce((sum,l,i)=>sum+limit(l,mid-.27,mid+.27)*comps[i].weight,0)/w;
  const peerHammer = baseline ? quantile(comps.map(p=>p.price),.5) : Math.exp(guardedMean);
  const stickerComps = finite(vehicle.msrp) && +vehicle.msrp>0 ? comps.filter(p=>
    +p.year === +vehicle.year && finite(p.msrp) && +p.msrp>0) : [];
  let stickerAdjustment = 0;
  if (stickerComps.length>=2 && settings.stickerShare>0) {
    const stickerWeight=stickerComps.reduce((w,p)=>w+p.weight,0);
    const typicalSticker=stickerComps.reduce((sum,p)=>sum+p.msrp*p.weight,0)/stickerWeight;
    stickerAdjustment=limit((+vehicle.msrp-typicalSticker)*settings.stickerShare,-peerHammer*.07,peerHammer*.07);
  }
  const hammer = peerHammer+stickerAdjustment;
  const docAdjustment = finite(vehicle.adjustment) ? +vehicle.adjustment : 0;
  if (!Number.isFinite(docAdjustment) || hammer+fee(hammer)+docAdjustment <= 0)
    return unrated('The entered adjustment would reduce the estimate below zero.',comps,asOf);
  const acquisition = n => n + fee(n);
  const unrounded = acquisition(hammer)+docAdjustment;
  const empiricalSpread = 1.28 * 1.4826 * quantile(logs.map(l=>Math.abs(l-mid)),.5);
  const radius = Math.max(.06,settings.radius,empiricalSpread) * (comps.length<5 ? 1.12 : 1);
  const low = Math.max(100,round(acquisition(hammer*Math.exp(-radius))+docAdjustment));
  const high = Math.max(low,round(acquisition(hammer*Math.exp(radius))+docAdjustment));
  const value = Math.max(low,round(unrounded));
  const ask = finite(vehicle.ask) && +vehicle.ask > 0 ? +vehicle.ask : null;
  const verdict = !ask ? 'Unrated' : ask < low ? 'Good' : ask > high ? 'Bad' : 'Fair';
  const anchor = Math.sqrt(low*value);
  const opening = ask ? Math.min(ask*.99,anchor) : anchor;
  return { value,low,high,counter:ask ? Math.min(ask,Math.max(1,Math.floor(opening/250)*250)) : null,
    verdict,reason:ask ? '' : 'Enter the asking price for a deal rating and counteroffer.',comps,
    confidence:comps.length>=8 && radius<=.15 ? 'Higher' : comps.length>=5 && radius<=.20 ? 'Moderate' : 'Limited',
    marketDate:asOf, latestSale:comps.map(c=>c.date).sort().at(-1),basis:MODEL_NOTES.basis,
    stickerAdjustment:Math.round(stickerAdjustment),stickerComps:stickerComps.length,stickerShare:settings.stickerShare||0,
    hammer:Math.round(hammer), buyerFee:Math.round(fee(hammer)), adjustment:docAdjustment, radius,
    mileageSlope:settings.mileageSlope };
}

export function projectResale(vehicle, appraisal, asOf, years) {
  if (!appraisal?.value || !finite(vehicle.miles) || !Number.isFinite(day(asOf)) || !finite(years) || years<=0) return null;
  const annualMiles = finite(vehicle.annualMiles) ? limit(+vehicle.annualMiles,0,100000) : 5000;
  const trim = trimKey(vehicle.trim);
  const open = /boxster|spyder|cabriolet|targa|speedster/.test(trim);
  const age = Number(String(asOf).slice(0,4)) - Number(vehicle.year);
  const collector = age>=15 || /gt[234]|spyder|speedster|sportclassic|dakar|25years|exclusiveseries/.test(trim) || trim==='st' || trim==='r';
  const retention = collector ? 1 : String(vehicle.model)==='718' ? (open ? .831 : .904) : (open ? .849 : .889);
  const annualLog = Math.log(retention)/5;
  const stress = collector ? .08 : .05;
  const miles = Math.round(+vehicle.miles + years*annualMiles);
  // Five-year family averages include normal use. Adjust only for departure from reference use.
  const move = annualLog*years - .06*mileageLog(miles,+vehicle.miles+years*5000);
  const value = Math.max(100,round(appraisal.value*Math.exp(move)));
  const low = Math.max(100,round(appraisal.low*Math.exp(move-stress*years)));
  const high = Math.max(low,round(appraisal.high*Math.exp(move+stress*years)));
  return { years,miles,value,low,high,loss:appraisal.value-value,
    lossPct:Math.round((1-value/appraisal.value)*1000)/10,
    retention,annualMiles,referenceMiles:5000,collector };
}

export function forecast(vehicle, appraisal, asOf = new Date().toISOString().slice(0,10)) {
  return [1,3,5].map(years => projectResale(vehicle,appraisal,asOf,years)).filter(Boolean);
}
