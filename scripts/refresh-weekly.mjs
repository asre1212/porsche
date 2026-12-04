import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { auctionURL, mergeSale, parseSale } from './refresh-sales.mjs';

const sources = ['/porsche/cayman/718','/porsche/boxster/982','/porsche/718-spyder',
  '/porsche/911/992','/porsche/911/991','/porsche/911/997','/porsche/911/996','/porsche/911'];
const base = 'https://pistonprice.com';
const directory = fileURLToPath(new URL('../public/data/', import.meta.url));
const day = 86400000;
const recent = (date, asOf) => {
  const lag = Date.parse(asOf) - Date.parse(date);
  return lag >= 0 && lag <= 42 * day;
};

export function discover(html, today) {
  const list = html.match(/<ul class="ssr-rows">([\s\S]*?)<\/ul>/)?.[1];
  if (!list || !list.includes('/cars/')) throw Error('Missing market listing table.');
  const candidates = [];
  const entries = [...list.matchAll(/<li>\s*<a href="(\/cars\/[a-z0-9-]+)">[^<]*<\/a>([^<]*)<\/li>/g)];
  if (!entries.length) throw Error('Unrecognized market table layout.');
  for (const entry of entries) {
    const [, path, description] = entry;
    // The index advertises candidates only. The primary venue supplies every sale fact.
    const date = description.match(/·\s*([A-Z][a-z]{2} \d{1,2}, \d{4})\s*·\s*Bring a Trailer\b/);
    if (date && /\bSold for \$/.test(description) && recent(date[1],today))
      candidates.push(base + path);
  }
  return candidates;
}

export function venueURL(detail) {
  const primary = detail.match(/<a href="([^"]+)">View the original listing on Bring a Trailer<\/a>/)?.[1];
  if (!primary) throw Error('Discovery detail lacks a matching primary auction link.');
  return auctionURL(primary);
}

async function get(url) {
  const response = await fetch(url, {signal:AbortSignal.timeout(45000)});
  if (!response.ok) throw Error('HTTP '+response.status);
  return response.text();
}

export async function weekly({asOf, perMarket, stage, fetchPage = get, archive, vehicles, markets=sources, pause=2500}) {
  const started = structuredClone(archive);
  const seen = new Set();
  const report = {asOf, markets:0, discovered:0, existing:0, verified:0, added:0, newSales:[], rejected:[], inaccessible:[]};
  for (const market of markets) {
    let candidates;
    try {
      candidates = discover(await fetchPage(base+market),asOf).slice(0,perMarket);
      report.markets++;
    } catch (error) {
      report.inaccessible.push({url:base+market,reason:error.message});
      continue;
    }
    for (const index of candidates) {
      if (seen.has(index)) continue;
      seen.add(index);
      report.discovered++;
      let url;
      let source;
      try {
        url = venueURL(await fetchPage(index));
        if (Object.values(started).some(rows=>rows.some(r=>r.url.split(/[?#]/)[0].replace(/\/$/,'') === url.replace(/\/$/,'')))) {
          report.existing++;
          continue;
        }
        if (pause) await new Promise(done=>setTimeout(done,pause));
        source = await fetchPage('https://r.jina.ai/'+url);
        if (!source.includes('URL Source:') || !/^# .+?Porsche\b/im.test(source) || !source.includes('**Listing Details**'))
          throw Error('Primary auction page unavailable.');
      } catch (error) {
        report.inaccessible.push({url:url||index,reason:error.message});
        continue;
      }
      let row;
      try {
        row = parseSale(source,url,vehicles,asOf);
        if (!recent(row.date,asOf)) throw Error('Original auction date outside discovery window.');
        // A closed-auction heading and an explicit clean title/history field limit automated additions.
        const details = source.match(/^\*\*Listing Details\*\*\s*\n((?:\*\s+[^\n]+\n?)+)/m)?.[1] || '';
        const listing = source.slice(source.search(/^# .+?Porsche\b/im)).split(/\n## (?:[\d,]+ Comments|BaT Essentials|Bid on)/,1)[0];
        const modified = /\b(?:DeMan|Manthey|4\.5[- ]?(?:liter|litre|L)\b|engine swap(?:ped)?|ECU (?:tune|remap)|aftermarket (?:supercharger|turbocharger)|roll cage|track build|manufacturer (?:buyback|repurchase)|total loss|structural damage|salvage title|rebuilt title)\b/i;
        if (!row.transmission || modified.test(listing+'\n'+details) || !/\bClean (?:Carfax|AutoCheck)(?: History)? Report\b/i.test(details))
          throw Error('Gearbox or condition requires manual review.');
      } catch (error) {
        report.rejected.push({url,reason:error.message});
        continue;
      }
      report.verified++;
      if (mergeSale(started[row.model],row)) { // Conflicting price/VIN/date aborts staging.
        report.added++;
        report.newSales.push({url:row.url,vin:row.vin,date:row.date,price:row.price});
      }
    }
  }
  console.log(JSON.stringify(report,null,2));
  if (report.markets === 0 || (report.inaccessible.length && !report.verified))
    throw Error('Discovery or independent verification was incomplete. No archives staged.');
  if (stage && report.added) {
    await mkdir(stage,{recursive:false}); // Fresh directory only. A failed run never updates the repository.
    for (const model of ['718','911'])
      await writeFile(resolve(stage,'sales'+model+'.json'),JSON.stringify(started[model])+'\n',{flag:'wx'});
  }
  return report;
}

async function main() {
  const {values:{stage,limit}} = parseArgs({options:{stage:{type:'string'},limit:{type:'string',default:'4'}}});
  const perMarket = Number(limit);
  if (!Number.isInteger(perMarket) || perMarket<1 || perMarket>5) throw Error('Per-market limit must be 1–5.');
  const json = async name => JSON.parse(await readFile(resolve(directory,name+'.json'),'utf8'));
  await weekly({asOf:new Date().toISOString().slice(0,10),perMarket,stage,
    vehicles:(await json('catalog')).vehicles,archive:{'718':await json('sales718'),'911':await json('sales911')}});
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url)
  main().catch(error=>{console.error(error.message);process.exitCode=1;});
