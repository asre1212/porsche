import { open, readFile, rename, writeFile, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const dataDirectory = fileURLToPath(new URL('../public/data/', import.meta.url));
const vinPattern = /^WP0[A-HJ-NPR-Z0-9]{14}$/;
const fail = message => { throw Error(message); };

export function auctionURL(raw) {
  const link = new URL(raw);
  if (link.origin !== 'https://bringatrailer.com' || link.username || link.password ||
      !/^\/listing\/[a-z0-9-]+\/?$/.test(link.pathname)) fail('Expected an individual Bring a Trailer listing.');
  return link.origin + link.pathname.replace(/\/?$/, '/');
}

function matchVehicle(heading, vehicles) {
  const match = heading.match(/^(?:No Reserve:\s*)?(?:[\d.,]+k?-Mile\s+)?(\d{4}) Porsche (718|911) (.+)$/i);
  if (!match) fail('Unrecognized vehicle heading.');
  const [, year, family, suffix] = match;
  const key = value => value.toLowerCase().replace(/\b(?:coupe|[4-8]-speed)\b/g, '')
    .replace(/\bwith touring package\b/g,'touring').replace(/[^a-z0-9.]/g, '');
  const matches = vehicles.filter(v => v.year === +year && v.family === family && key(v.trim) === key(suffix));
  if (matches.length !== 1) fail('Vehicle title does not identify a unique catalog entry.');
  return matches[0];
}

export function parseSale(text, suppliedURL, vehicles, today = new Date().toISOString().slice(0,10)) {
  const url = auctionURL(suppliedURL);
  const stagedURL = text.match(/^URL Source:\s*(\S+)\s*$/m)?.[1];
  if (!stagedURL || auctionURL(stagedURL) !== url) fail('Document source URL differs from request.');
  const title = text.match(/^# ([^\n]+)$/m);
  if (!title) fail('Listing title unavailable.');
  const vehicle = matchVehicle(title[1], vehicles);
  // Only the top-level result may establish a sale. Sidebar, recommendations and bid histories repeat prices.
  const top = text.slice(title.index + title[0].length).split(/\n(?:\[View Result\]|!\[Image \d+: (?!United States)|##? )/,1)[0];
  const sale = top.match(/^Sold for\s+\*{0,2}USD\s+\$([\d,]+)\*{0,2}\s*(?:on\s+)?(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/m);
  if (!sale) fail('No completed, USD-denominated sale in the primary result.');
  const price = Number(sale[1].replaceAll(',',''));
  if (!Number.isSafeInteger(price) || price <= 0) fail('Invalid hammer price.');
  const [, , month, day, digits] = sale;
  const year = digits.length === 4 ? +digits : +digits + 2000;
  const date = [year, month.padStart(2,'0'), day.padStart(2,'0')].join('-');
  const instant = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(+instant) || instant.toISOString().slice(0,10) !== date ||
      date > today || year < vehicle.year-1) fail('Invalid sale date.');
  const article = text.slice(title.index).split(/\n## (?:[\d,]+ Comments|BaT Essentials|Bid on)/,1)[0];
  if (!/\[\*\*Location\*\*Located in United States\]\(https:\/\/bringatrailer\.com\/location\/united-states\/\)/i.test(article))
    fail('An explicit US listing location is required.');
  const details = text.match(/^\*\*Listing Details\*\*\s*\n((?:\*\s+[^\n]+\n?)+)/m)?.[1];
  if (!details) fail('Primary listing details are missing.');
  if (/\b(?:salvage|rebuilt title|branded title|reconstructed title|TMU|true mileage unknown|odometer discrepancy|non-running|flood damage)\b/i.test(article + '\n' + details))
    fail('Title, odometer or vehicle condition requires manual review.');
  const chassis = details.match(/^\*\s+Chassis:\s*\[?([A-Z0-9]+)\b/m)?.[1];
  if (!chassis || !vinPattern.test(chassis)) fail('VIN unavailable.');
  const milesMatch = details.match(/^\*\s+([\d,]+(?:\.\d+)?)(k)? Miles?\s*$/mi);
  if (!milesMatch) fail('Unqualified odometer mileage is required.');
  const miles = Number(milesMatch[1].replaceAll(',','')) * (milesMatch[2] ? 1000 : 1);
  if (!Number.isSafeInteger(miles)) fail('Invalid odometer value.');
  const transmission = /\bPDK\b/.test(details) ? 'PDK' : /\bManual (?:Transaxle|Transmission|Gearbox)\b/i.test(details) ? 'Manual' :
    /\bTiptronic\b/i.test(details) ? 'Tiptronic' : null;
  return {year:vehicle.year,model:vehicle.family,trim:vehicle.trim,generation:vehicle.generation,miles,price,date,
    transmission,vin:chassis,url,source:'Bring a Trailer'};
}

export function mergeSale(existing, row) {
  const match = existing.find(r => r.url?.split(/[?#]/)[0].replace(/\/$/,'') === row.url.replace(/\/$/,'') ||
    (r.vin && r.vin === row.vin && r.date === row.date));
  if (!match) { existing.push(row); return true; }
  if (match.price !== row.price || (match.vin && match.vin !== row.vin) || match.date !== row.date)
    fail('Conflicting existing sale. Compare both primary records before editing.');
  return false;
}

async function run() {
  const { values: {snapshot, apply}, positionals } = parseArgs({ allowPositionals:true, options:{
    snapshot:{type:'string'},apply:{type:'boolean',default:false}
  }});
  if (positionals.length !== 1) fail('Usage: node scripts/refresh-sales.mjs <BaT URL> [--snapshot reader.txt] [--apply]');
  const url = auctionURL(positionals[0]);
  let content;
  if (snapshot) {
    content = await readFile(snapshot, 'utf8');
  } else {
    const response = await fetch('https://r.jina.ai/'+url, {signal:AbortSignal.timeout(45000)});
    if (!response.ok) fail('Public Reader returned HTTP '+response.status+'. Try again later or supply a saved Reader document.');
    content = await response.text();
  }
  const catalog = JSON.parse(await readFile(join(dataDirectory,'catalog.json'),'utf8'));
  const row = parseSale(content, url, catalog.vehicles);
  const archive = join(dataDirectory,'sales'+row.model+'.json');
  const lock = archive + '.lock';
  const temporary = join(dirname(archive),'.refresh-'+process.pid+'.json');
  let handle;
  try {
    if (apply) handle = await open(lock, 'wx');
    const existing = JSON.parse(await readFile(archive,'utf8'));
    const added = mergeSale(existing,row);
    if (apply && added) {
      await writeFile(temporary,JSON.stringify(existing)+'\n',{flag:'wx'});
      await rename(temporary,archive);
    }
    console.log(JSON.stringify({status:added ? (apply ? 'added' : 'ready') : 'already-present',row},null,2));
  } finally {
    if (handle) { await handle.close(); await unlink(temporary).catch(()=>{}); await unlink(lock); }
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  run().catch(error => {console.error(error.message);process.exitCode=1;});
}
