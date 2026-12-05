// Reads the public US Porsche Finder listing or the same page copied as text.
// Network and parsing are separate so saved snapshots and tests never make requests.
export class FinderError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'FinderError';
    this.code = code;
  }
}

export function normalizeFinderUrl(input) {
  let url;
  try { url = new URL(String(input ?? '').trim()); } catch { /* invalid below */ }
  const path = url?.pathname.match(/^\/us\/en-us\/details\/((?:[\da-z-]+-)?([\da-z]{6}))\/?$/i);
  if (!url || url.protocol !== 'https:' || url.hostname !== 'finder.porsche.com' ||
      url.username || url.password || url.port || !path) {
    throw new FinderError('url', 'Paste a U.S. Porsche Finder vehicle detail link.');
  }
  return 'https://finder.porsche.com/us/en-US/details/' + path[1];
}

function listingId(url) {
  return url?.match(/([\da-z]{6})$/i)?.[1].toUpperCase() ?? null;
}

// Short and descriptive Finder URLs share the same vehicle ID. Select one
// complete dated record; never combine prices or equipment across vehicles.
export function findListingSnapshot(input, snapshots) {
  const id = listingId(normalizeFinderUrl(input));
  const candidates = snapshots.filter(row => {
    if (row?.id !== id || !/^\d{4}-\d{2}-\d{2}$/.test(row.asOf) ||
        !['718', '911'].includes(row.model) || !row.trim || !Number.isInteger(row.year) ||
        !Number.isFinite(row.ask) || row.ask <= 0 || !Number.isFinite(row.miles) || row.miles < 0) return false;
    try { return listingId(normalizeFinderUrl(row.url)) === id; } catch { return false; }
  });
  candidates.sort((a,b) => b.asOf.localeCompare(a.asOf) ||
    (b.lastRead || '').localeCompare(a.lastRead || '') ||
    Number(!!b.msrp) - Number(!!a.msrp) ||
    (b.options?.length ?? 0) - (a.options?.length ?? 0));
  if (!candidates.length) return null;
  const fullLink = candidates.find(row => normalizeFinderUrl(row.url).split('/').pop().length > 6);
  return { ...candidates[0], url: fullLink?.url ?? candidates[0].url, dataSource: 'snapshot' };
}

function decodeEntities(text) {
  const common = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', reg: '®', ndash: '–', mdash: '—' };
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (original, key) => {
    if (!key.startsWith('#')) return common[key.toLowerCase()] ?? original;
    const code = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : original;
  });
}

function htmlToText(html) {
  return decodeEntities(html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<h([1-6])\b[^>]*>/gi, (_, level) => '\n' + '#'.repeat(Number(level)) + ' ')
    .replace(/<\/?(?:div|p|h[1-6]|li|ul|ol|a|tr|td|dt|dd|br|button|span|section|title|fnssr-p-text)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .split(/\r?\n/).map(line => line.trim().replace(/[\t ]+/g, ' ')).filter(Boolean).join('\n');
}

function readCarSchema(html, url) {
  const cars = [];
  for (const match of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const root = JSON.parse(match[1]);
      for (const node of Array.isArray(root) ? root : (root['@graph'] ?? [root])) {
        if ([node['@type']].flat().includes('Car')) cars.push(node);
      }
    } catch { /* Other readable fields still work if one structured block is malformed. */ }
  }
  if (url) {
    const id = listingId(url);
    for (const car of cars) {
      try {
        if (listingId(normalizeFinderUrl(car.url ?? car.offers?.url ?? car['@id'])) === id) return car;
      } catch { /* This schema may describe a recommended listing. */ }
    }
  }
  return (!url && cars.length === 1) ? cars[0] : null;
}

function labeled(text, key, end) {
  return text.match(new RegExp('(?:^|\\n)' + key + '[:\\s]+([^\\n]+)', 'i'))?.[1]
    ?.split(end ?? /\n/)[0]?.trim() || null;
}

function positiveNumber(value) {
  if (value == null || value === '') return null;
  const n = Number(String(value).replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

const optionHeaders = /^(?:Packages?|Exterior(?: Design| Color| Colors and Materials)?|Interior(?: (?:Leather|Race-Tex|Carbon(?: Fiber)?|Aluminum|Wood|Design|Comfort|Painted|Deviated Stitching))?|Wheels(?: and Tires)?|Engine,? transmission and chassis|Transmission\s*\/\s*Chassis|Chassis|Audio(?:\s*\/\s*Communication)?|Stitching and seat centers|Two-tone leather interior|Infotainment|Comfort and assistance systems|Assistance systems|Lighting and vision|Lights and Vision|Color|Seats|Personalization|Individualization|Others?|Porsche Exclusive Manufaktur)$/i;

function getOptions(text) {
  const content = text.match(/(?:^|\n)(?:#{1,6}\s*)?(?:Included Options|Optional Equipment)\s*\n([\s\S]*?)(?=\n(?:#{1,6}\s*)?(?:Standard Equipment|Warranty|Condition and History|Technical Data|Similar Listings|Important Resources|More Information|Contact Dealership)\s*(?:\n|$)|$)/i);
  if (!content) return [];
  return [...new Set(content[1].split(/\n+/).map(line => line.trim())
    .filter(line => line && !/^#|^Includes? \d+ upgrades?\b|^!\[|^\[|^Note:|^Show (more|less)$/i.test(line))
    .map(line => line.replace(/^(?:[-*•]\s+)+/, '').trim())
    .filter(line => !optionHeaders.test(line) && line.length <= 220))];
}

function carIdentity(text, car, vin) {
  const scopedTitle = text.split(/\n(?:#{1,6}\s*)?(?:Vehicle Equipment|Description|Equipment Highlights)\s*\n/i)[0];
  let heading = scopedTitle.match(/^(?:#{1,6}\s*)?((?:19|20)\d{2})\s+Porsche\s+(718|911)\s+([^\n(]+?)(?:\s*\([^\n)]*\))?\s*$/im);
  const title = scopedTitle.match(/(?:^|\n)(?:Title:\s*)?(?:Used|Pre-Owned|New) Porsche\s+(?:(19\d\d|20\d\d)\s+Porsche\s+)?(718|911)\s+(.+?)\s+for sale at\b/i);
  const schema = String(car?.vehicleConfiguration ?? car?.name ?? '').match(/^(?:Porsche\s+)?(718|911)\s+(.+)$/i);
  let model = schema?.[1] ?? heading?.[2] ?? title?.[2] ?? null;
  let trim = (schema?.[2] ?? heading?.[3] ?? title?.[3])?.trim() || null;
  let year = Number.parseInt(car?.vehicleModelDate ?? car?.modelDate ?? heading?.[1] ?? title?.[1], 10) || null;
  // The 10th VIN position repeats every 30 years. Modern US passenger cars
  // disambiguate the 2010–2039 cycle with a letter in position 7.
  if (!year && vin && /[A-Z]/.test(vin[6])) {
    const offset = 'ABCDEFGHJKLMNPRSTVWXY123456789'.indexOf(vin[9]);
    if (offset !== -1) year = 2010 + offset;
  }
  if (!year && model === '718' && vin) {
    const offset = 'ABCDEFGHJKLMNPRSTVWXY123456789'.indexOf(vin[9]);
    if (offset >= 7 && offset <= 16) year = 2010 + offset;
  }
  if (!model || !trim) throw new FinderError('model', 'The listing must identify a Porsche 718 or 911. Copy its heading and vehicle details.');
  if (trim.length > 90 || /\[|\]|<|>|https?:\/\//.test(trim)) throw new FinderError('model', 'The listing title could not be read.');
  return { model, trim, year };
}


function stickerLink(input) {
  const links = [];
  for (const m of input.matchAll(/<a\b([^>]+)>([\s\S]*?)<\/a>/gi)) {
    if (/window sticker|monroney label/i.test(m[1] + ' ' + m[2])) {
      links.push(m[1].match(/\bhref=["']([^"']+)["']/i)?.[1]);
    }
  }
  const markdown = input.match(/\[(?:View |See |Download )?(?:Window Sticker|Monroney Label)\]\((https:\/\/[^)\s]+)\)/i);
  if (markdown) links.push(markdown[1]);
  for (const value of links) {
    try {
      const candidate = new URL(decodeEntities(value));
      if (candidate.protocol === 'https:' && !candidate.username && !candidate.password &&
          /(?:^|\.)(?:porsche\.com|porsche\.digital|monroneylabels\.com)$/i.test(candidate.hostname) &&
          !candidate.pathname.includes('/details/')) return candidate.href;
    } catch { /* A modal button or invalid URL is not a direct sticker link. */ }
  }
  return null;
}

export function parseListing(input, suppliedUrl = '') {
  const canonical = suppliedUrl ? normalizeFinderUrl(suppliedUrl) : null;
  if (typeof input !== 'string' || input.length > 6_000_000) throw new FinderError('format', 'The listing must be readable text or HTML under 6 MB.');
  const html = /<html\b|<!doctype html|<script\b[^>]*application\/ld\+json|<h1\b/i.test(input);
  const car = html ? readCarSchema(input, canonical) : null;
  const normalized = (html ? htmlToText(input) : input).replace(/\r/g, '').replace(/[\u00a0\u202f]/g, ' ');
  const text = normalized.split(/(?:^|\n)(?:#{1,6}\s*)?(?:Similar Listings|Similar Vehicles|Recommended Vehicles|You may also like)\s*(?=\n|$)/i)[0];
  const header = text.split(/(?:^|\n)(?:#{1,6}\s*)?(?:Description|Vehicle Equipment|Important Resources)\s*(?:\n|$)/i)[0];
  if (/(?:Vercel Security Checkpoint|verify you are human|checking your browser)/i.test(header)) throw new FinderError('restricted', 'Finder restricted automated access. Open the listing and paste its text.');
  if (/this (?:Porsche|vehicle|listing) (?:has been sold|is sold|is currently not available|is no longer available|has been removed)|(?:^|\n)(?:#{1,6}\s*)?(?:Vehicle sold|Listing not found|Page not found)\b/i.test(header) ||
      /(?:SoldOut|OutOfStock|Discontinued)$/i.test(car?.offers?.availability ?? '')) {
    throw new FinderError('unavailable', 'Porsche marks this listing sold or unavailable.');
  }
  if (/(?:^|\n)(?:#{1,6}\s*)?New(?: Vehicle)?\s*(?=\n|$)/i.test(header) || /\/NewCondition$/i.test(car?.itemCondition ?? '')) {
    throw new FinderError('new', 'This Finder link describes a new vehicle. Choose a used listing.');
  }
  const footer = normalized.match(/(?:^|\n)Stock Number:\s*\n[^\n]+\s*\n+(?:VIN:\s*)[A-HJ-NPR-Z0-9]{17}\b/i)?.[0] ?? '';
  const vin = car?.vehicleIdentificationNumber ?? (text + '\n' + footer).match(/\bVIN\s*:?\s*([A-HJ-NPR-Z0-9]{17})\b/i)?.[1]?.toUpperCase() ?? null;
  const { model, trim, year } = carIdentity(text, car, vin);
  const unlisted = /this listing is unlisted/i.test(header);
  const usdOffer = car?.offers?.priceCurrency === 'USD' ? positiveNumber(car.offers.price) : null;
  const ask = usdOffer ?? positiveNumber(header.match(/^(?:Asking Price\s*|Advertised Price\s*)?\$\s*([\d,]+(?:\.\d{2})?)\s*$/im)?.[1]);
  const msrp = positiveNumber(text.match(/\boriginal\s+(?:factory\s+)?MSRP\s*(?:of|was|is|:|-)?\s*\$\s*([\d,]+(?:\.\d{2})?)/i)?.[1]);
  const odo = car?.mileageFromOdometer;
  const milesText = text.match(/(?:^|\n)Mileage\s*:?\s*([\d,]+)\s*(?:mi\b|miles\b)/i)?.[1];
  const miles = odo?.unitCode === 'SMI' && Number.isFinite(Number(odo.value)) && odo.value != null
    ? Number(odo.value) : (milesText == null ? null : Number(milesText.replace(/,/g, '')));
  const transmissionText = car?.vehicleTransmission ?? text.match(/\bTransmission\s*:?\s*(PDK(?:\s*\(Automatic\))?|Manual|Tiptronic(?:\s*S)?|Automatic)/i)?.[1];
  const transmission = transmissionText ? (/PDK/i.test(transmissionText) ? 'PDK' : /Manual/i.test(transmissionText) ? 'Manual' : transmissionText) : null;
  const options = getOptions(text);
  const stickerUrl = stickerLink(input);
  const mentionsSticker = /aria-label=["']See Window Sticker["']/i.test(input) || /^(?:#{1,5} )?Window Sticker\s*$/im.test(text);
  const windowStickerAvailable = stickerUrl ? true : /window sticker (?:of this Porsche )?is (?:currently )?unavailable/i.test(text)
    ? false : (mentionsSticker ? true : null);
  const cpo = /(?:^|\n)Certified Pre[- ]Owned\s*(?=\n|$)/i.test(header) || /Porsche Approved Warranty\s*\d+ months/i.test(header)
    ? true : (/(?:^|\n)Pre[- ]Owned\s*(?=\n|$)/i.test(header) ? false : null);
  if (!year && miles == null && !ask && !vin && !options.length) throw new FinderError('incomplete', 'Finder returned a title without vehicle details. Paste the listing text or enter it manually.');
  return { id: listingId(canonical), url: canonical, title: [year, 'Porsche', model, trim].filter(Boolean).join(' '), year, model, trim,
    miles, ask, msrp, transmission, options, vin, exterior: car?.color ?? labeled(header, 'Exterior color'),
    interior: car?.vehicleInteriorType ?? labeled(header, 'Interior color'), cpo, unlisted,
    status: unlisted ? 'unlisted' : /Request Information|Contact Dealership|Explore Payment and Trade-In/i.test(header) || /InStock$/.test(car?.offers?.availability ?? '') ? 'listed' : 'unknown',
    stickerUrl, windowStickerAvailable, asOf: new Date().toISOString().slice(0, 10), dataSource: 'pasted' };
}

async function fetchReadable(fetchImpl, target, headers, signal, expectedUrl) {
  const res = await fetchImpl(target, { headers, signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (res.status === 429) throw new FinderError('rate', 'The listing reader has reached its rate limit. Paste the Finder page text or retry later.');
  if ([404, 410].includes(res.status)) throw new FinderError('unavailable', 'This Finder listing could not be found.');
  if (res.status === 401 || res.status === 403 || res.status === 451)
    throw new FinderError('denied', 'The listing reader denied this request (HTTP ' + res.status + ').');
  if (!res.ok) throw new FinderError('network', 'The listing reader returned HTTP ' + res.status + '.');
  let body = await res.text();
  if (body.trimStart().startsWith('{')) {
    let obj;
    try { obj = JSON.parse(body); } catch { throw new FinderError('format', 'The listing reader returned an invalid response.'); }
    const data = obj.data ?? obj;
    if (data.url && listingId(normalizeFinderUrl(data.url)) !== listingId(expectedUrl))
      throw new FinderError('identity', 'The reader returned a different vehicle.');
    if (data.finalUrl && data.url) {
      let finalId, sourceId;
      try { finalId = listingId(normalizeFinderUrl(data.finalUrl)); sourceId = listingId(normalizeFinderUrl(data.url)); } catch { /* reject unrelated redirects below */ }
      if (!finalId || finalId !== sourceId) throw new FinderError('unavailable', 'Finder redirected away from this vehicle listing.');
    }
    if (data.httpStatus === 429 || data.httpStatus === 403) throw new FinderError('restricted', 'Finder restricted automated access. Open the listing and paste its text.');
    if (data.httpStatus >= 400) throw new FinderError([404, 410].includes(data.httpStatus) ? 'unavailable' : 'network', 'Finder did not return this listing.');
    body = data.html ?? (data.content ? ('Title: ' + (data.title ?? '') + '\n\n' + data.content) : null);
    if (!body) throw new FinderError('format', 'The listing reader returned no vehicle details.');
  }
  return body;
}

export async function importListing(input, { fetchImpl = globalThis.fetch, endpoint, signal, timeoutMs = 30000 } = {}) {
  const url = normalizeFinderUrl(input);
  const ctrl = new AbortController();
  const cancel = () => ctrl.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, timeoutMs);
  try {
    let target = 'https://r.jina.ai/' + url;
    let headers = { Accept: 'application/json', 'X-Respond-With': 'html' };
    if (endpoint) {
      const proxy = new URL(endpoint, globalThis.location?.href ?? 'http://localhost');
      proxy.searchParams.set('url', url);
      target = proxy.href;
      headers = { Accept: 'text/html, text/plain, application/json' };
    }
    const read = async (requestHeaders, requestSignal = ctrl.signal) => {
      let body;
      try {
        body = await fetchReadable(fetchImpl, target, requestHeaders, requestSignal, url);
      } catch (error) {
        if (error instanceof FinderError || ctrl.signal.aborted) throw error;
        throw new FinderError('network', 'The listing reader could not be reached.');
      }
      const source = body.match(/^URL Source:\s*(https?:\/\/\S+)/im)?.[1];
      if (source && listingId(normalizeFinderUrl(source)) !== listingId(url))
        throw new FinderError('identity', 'The reader returned a different listing.');
      return { ...parseListing(body, url), dataSource: endpoint ? 'finder' : 'reader' };
    };
    let partial;
    // Reserve time for a simple GET if the rich request stalls or its CORS preflight fails.
    const rich = new AbortController();
    const stopRich = () => rich.abort();
    if (ctrl.signal.aborted) stopRich();
    ctrl.signal.addEventListener('abort', stopRich, {once:true});
    const richTimer = endpoint ? null : setTimeout(stopRich, Math.min(10000, timeoutMs / 2));
    try {
      const listing = await read(headers, rich.signal);
      if (endpoint || listing.unlisted || (listing.year && listing.ask && listing.miles != null)) return listing;
      partial = listing;
    } catch (error) {
      // The standard text rendition can be available independently of reader HTML.
      // Respect a rate limit from the reader itself and definitive listing status.
      if (endpoint || ctrl.signal.aborted || !['network', 'restricted', 'format', 'incomplete', 'model'].includes(error.code)) throw error;
    } finally {
      clearTimeout(richTimer);
      ctrl.signal.removeEventListener('abort', stopRich);
    }
    try {
      const listing = await read({ Accept: 'text/plain' });
      if (listing.unlisted || !partial || (listing.year && listing.ask && listing.miles != null)) return listing;
      return partial;
    } catch (error) {
      if (partial && !ctrl.signal.aborted && !['unavailable', 'new', 'url', 'identity'].includes(error.code)) return partial;
      throw error;
    }
  } catch (e) {
    if (ctrl.signal.aborted) throw new FinderError('aborted', signal?.aborted ? 'Import cancelled.' : 'Finder took too long. Paste the listing text or try again.');
    if (e instanceof FinderError) throw e;
    throw new FinderError('network', 'The listing reader could not be reached. Paste the Finder page text or enter the details manually.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}
