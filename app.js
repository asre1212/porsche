import { finderBookmark, receiveFinderPage } from "./finder-bookmark.js";
import { startAutoUpdates } from "./app-update.js";
import { appraise, forecast, MODEL_NOTES, FORECAST_SOURCES } from "./model.js";
import { cachedRelease, checkMarketUpdate } from "./market-data.js";
import {
  FinderError,
  findListingSnapshot,
  importListing,
  normalizeFinderUrl,
  parseListing,
} from "./finder.js";

const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const usd = (n) =>
  Number.isFinite(n)
    ? n.toLocaleString("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 0,
      })
    : "—";
const number = (n) => (Number.isFinite(n) ? n.toLocaleString("en-US") : "—");
const optionKey = (o) =>
  [o.code || "", o.name, o.category || "", o.price ?? ""].join("|");
const clean = (text) =>
  String(text ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]/g, "");
const safeUrl = (s) => {
  try {
    const u = new URL(s);
    return ["https:", "http:"].includes(u.protocol) ? u.href : "";
  } catch {
    return "";
  }
};
const link = (url, label) =>
  safeUrl(url)
    ? '<a target="_blank" rel="noopener noreferrer" href="' +
      esc(safeUrl(url)) +
      '">' +
      esc(label) +
      "</a>"
    : esc(label);
const t = (id, text) => {
  $(id).textContent = text;
};
const today = new Date().toLocaleDateString("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "America/New_York",
});
const key = "apex-ledger-v1";
function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private or full storage */
  }
}
function setOptions(id, values, chosen) {
  const el = $(id);
  el.replaceChildren(...values.map((v) => new Option(String(v), String(v))));
  el.value = String(chosen);
  if (el.selectedIndex < 0 && el.length) el.selectedIndex = 0;
}
function numeric(id) {
  const field = $(id);
  return field.value.trim() !== "" &&
    field.validity.valid &&
    Number.isFinite(field.valueAsNumber)
    ? field.valueAsNumber
    : null;
}
async function json(name) {
  const r = await fetch("./data/" + name + ".json");
  if (!r.ok) throw new Error("Could not load " + name);
  return r.json();
}
const blank = () => ({
  model: "718",
  year: 2023,
  trim: "Cayman GTS 4.0",
  miles: null,
  ask: null,
  annualMiles: 5000,
  transmission: "",
  adjustment: 0,
  sticker: null,
  delivery: null,
  selected: [],
  extras: [],
  listing: null,
});
let catalog,
  sales,
  examples,
  validation,
  retail,
  car = blank(),
  localSales = [],
  options = [],
  spec,
  archiveLimit = 35,
  importSequence = 0,
  activeImport = null,
  deviceListings = [];
let restoringUpdate = false;
let lastRenderedCar;
const allSales = () => [...sales, ...localSales];
function normalizedTrim(v) {
  return clean(
    String(v)
      .replace(/\b(?:porsche|718|911|coupe|coupé)\b/gi, "")
      .replace(/spyder\s+718/gi, "Spyder"),
  );
}
function refreshSelectors() {
  const family = car.model;
  const rows = catalog.vehicles.filter((r) => r.family === family);
  const years = [...new Set(rows.map((r) => r.year))].sort((a, b) => b - a);
  if (car.listing && car.year && !years.includes(car.year))
    years.push(car.year);
  if (car.listing && car.year == null) years.unshift("Select year");
  setOptions("family", ["718", "911"], family);
  setOptions("year", years, car.year ?? "Select year");
  car.year = Number($("year").value) || null;
  const choices = rows.filter((r) => r.year === car.year);
  const selected =
    choices.find(
      (r) => r.trim === car.trim && r.generation === car.generation,
    ) ||
    choices.find((r) => r.trim === car.trim) ||
    choices.find((r) => normalizedTrim(r.trim) === normalizedTrim(car.trim));
  if (!selected && car.listing && car.trim)
    choices.push({ trim: car.trim, generation: car.generation || "" });
  const dropdown = $("trim");
  dropdown.replaceChildren(
    ...choices.map((r) => {
      const duplicate = choices.some((x) => x !== r && x.trim === r.trim);
      const opt = new Option(
        r.trim + (duplicate ? " · " + r.generation : ""),
        r.trim,
      );
      opt.dataset.generation = r.generation || "";
      return opt;
    }),
  );
  const position = choices.findIndex(
    (r) => r === selected || (!selected && car.listing && r.trim === car.trim),
  );
  dropdown.selectedIndex = position < 0 ? 0 : position;
  car.trim = dropdown.value;
  car.generation = dropdown.selectedOptions[0]?.dataset.generation || "";
  spec = rows.find(
    (r) =>
      r.year === car.year &&
      r.trim === car.trim &&
      r.generation === car.generation,
  );
  options = (catalog.optionSets?.[spec?.optionsKey] || [])
    .map((i) => catalog.options[i])
    .filter(Boolean);
  const matchYears = rows
    .filter(
      (r) =>
        r.trim === car.trim &&
        (!spec?.generation || r.generation === spec.generation),
    )
    .map((r) => r.year);
  setOptions(
    "sale-year",
    matchYears.length
      ? [...new Set(matchYears)].sort((a, b) => b - a)
      : [car.year],
    car.year,
  );
}
function renderInputs() {
  showCarResults(true);
  refreshSelectors();
  for (const id of [
    "ask",
    "miles",
    "transmission",
    "annualMiles",
    "adjustment",
    "sticker",
    "delivery",
  ])
    $(id).value = car[id] ?? "";
  $("option-query").value = "";
  $("custom-option").value = "";
  $("example").value = car.exampleId || "";
  const l = car.listing;
  $("url").value = car.exampleId ? "" : l?.url || "";
  $("source-note").innerHTML = l
    ? (car.exampleId
        ? "Example snapshot"
        : l.dataSource === "snapshot"
          ? "Historical Finder snapshot"
          : l.dataSource === "pasted"
            ? "Copied Finder listing"
            : "Finder import") +
      " · " +
      esc(l.asOf || "Date unavailable") +
      " · " +
      (l.url ? link(l.url, "View listing") : "Copied page text") +
      (l.unlisted ? " · Unlisted" : "")
    : "Manual entry";
  $("import-facts").textContent = l
    ? [
        l.vin && "VIN " + l.vin,
        l.exterior,
        l.interior,
        l.cpo === true ? "Porsche Approved CPO" : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  renderOptions();
  renderResult();
}
function renderOptions() {
  const selected = new Set(car.selected);
  const q = clean($("option-query").value);
  const ranked = options.filter(
    (row) =>
      !q || clean([row.name, row.code, row.category].join(" ")).includes(q),
  );
  ranked.sort(
    (a, b) =>
      Number(selected.has(optionKey(b))) - Number(selected.has(optionKey(a))) ||
      String(a.category).localeCompare(String(b.category)) ||
      a.name.localeCompare(b.name),
  );
  $("option-list").innerHTML = ranked.length
    ? ranked
        .map(
          (row) =>
            '<label class="option-row"><input type="checkbox" data-opt="' +
            esc(optionKey(row)) +
            '" ' +
            (selected.has(optionKey(row)) ? "checked" : "") +
            "><span>" +
            esc(row.name) +
            (row.code ? " <small>(" + esc(row.code) + ")</small>" : "") +
            "</span><small>" +
            esc(row.price == null ? "Unpriced" : usd(row.price)) +
            "</small></label>",
        )
        .join("")
    : '<p class="note">No matching catalog options. Add an option from the window sticker below.</p>';
  $("extras").innerHTML = car.extras
    .map(
      (x, i) =>
        '<div class="extra"><span>' +
        esc(x.name) +
        '</span><input type="number" min="0" step="1" inputmode="numeric" aria-label="Original price for ' +
        esc(x.name) +
        '" placeholder="Price ($)" data-extra-cost="' +
        i +
        '" value="' +
        esc(x.price ?? "") +
        '" style="width:100px"><button type="button" class="text-btn" data-remove="' +
        i +
        '">Remove</button></div>',
    )
    .join("");
  const variantSource = String(spec?.source || "");
  $("catalog-credit").innerHTML = variantSource.startsWith("http")
    ? link(variantSource, "Year and trim source")
    : "See factory details on the original window sticker.";
  if (spec?.optionSource && spec.optionSource !== variantSource)
    $("catalog-credit").innerHTML +=
      " · " + link(spec.optionSource, "Option prices");
  if (car.listing?.msrpSource)
    $("catalog-credit").innerHTML +=
      " · " + link(car.listing.msrpSource, "Documented sticker total");
  if (car.listing?.stickerUrl)
    $("catalog-credit").innerHTML +=
      " · " + link(car.listing.stickerUrl, "Original window sticker");
  else if (car.listing?.windowStickerAvailable)
    $("catalog-credit").innerHTML +=
      " · " + link(car.listing.url, "View sticker on Finder");
}
function factory() {
  const chosen = new Set(car.selected);
  const items = [
    ...options.filter((o) => chosen.has(optionKey(o))),
    ...car.extras,
  ];
  const base = spec?.baseMsrp ?? null;
  const priced = items.filter((o) => Number.isFinite(o.price));
  const subtotal =
    base == null
      ? null
      : base + priced.reduce((n, o) => n + o.price, 0) + (car.delivery ?? 0);
  t("base-msrp", usd(base));
  t("total-msrp", usd(car.sticker ?? subtotal));
  t(
    "total-label",
    car.sticker ? "Original sticker MSRP" : "Configured subtotal",
  );
  const unknown = items.length - priced.length;
  t(
    "msrp-note",
    car.sticker
      ? "Original window sticker total takes precedence over the catalog build."
      : (base == null ? "Base MSRP unavailable. " : "") +
          items.length +
          " option" +
          (items.length === 1 ? "" : "s") +
          " selected" +
          (unknown ? ", " + unknown + " unpriced" : "") +
          ". " +
          (car.delivery == null ? "Delivery excluded." : "Delivery included.") +
          " Confirm the build against its sticker.",
  );
  if (
    car.listing?.dataSource === "snapshot" &&
    !Array.isArray(car.listing?.options)
  ) {
    $("msrp-note").textContent +=
      " The saved listing has no equipment breakdown.";
  }
  return car.sticker ?? subtotal;
}
function table(head, rows) {
  return (
    '<div class="table-wrap"><table><thead><tr>' +
    head.map((x) => '<th scope="col">' + esc(x) + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (row) =>
          "<tr>" + row.map((x) => "<td>" + x + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table></div>"
  );
}
function salesTable(records) {
  return table(
    ["Vehicle", "Miles", "Gearbox", "Sold", "Sale price", "Source"],
    records.map((s) => [
      esc(s.year + " " + s.trim),
      number(s.miles),
      esc(s.transmission || "—"),
      esc(s.date),
      link(s.url, usd(s.price)),
      esc(s.source),
    ]),
  );
}
function renderResult() {
  factory();
  const v = {
    ...car,
    msrp: car.sticker,
    generation: spec?.generation,
    body: spec?.body,
    vin: car.listing?.vin,
    url: car.listing?.url,
  };
  const result = appraise(v, allSales(), today, validation.fit);
  const askScenario =
    !Number.isFinite(result.value) && car.ask > 0 && car.miles != null;
  const anchor = askScenario
    ? { value: car.ask, low: car.ask, high: car.ask }
    : result;
  const outlook = forecast(v, anchor, today);
  const has = Number.isFinite(result.value);
  t("asking", usd(car.ask));
  t(
    "grade",
    result.verdict === "Unrated" ? "Unrated" : result.verdict + " price",
  );
  $("grade").dataset.grade = result.verdict;
  t("market-value", has ? usd(result.value) : "Awaiting evidence");
  t(
    "vehicle-title",
    (car.year || "Year needed") + " Porsche " + car.model + " " + car.trim,
  );
  t("range-low", has ? usd(result.low) + " low" : "—");
  t("range-high", has ? usd(result.high) + " high" : "—");
  const bar = $("range-bar");
  bar.style.left = has
    ? Math.max(
        0,
        Math.min(
          100,
          ((result.value - result.low) / (result.high - result.low || 1)) * 100,
        ),
      ) + "%"
    : "50%";
  bar.parentNode.style.opacity = has ? "1" : ".3";
  t("counter", usd(result.counter));
  t(
    "gap",
    has && car.ask > 0
      ? (((car.ask - result.value) / result.value) * 100 >= 0 ? "+" : "") +
          (((car.ask - result.value) / result.value) * 100).toFixed(1) +
          "%"
      : "—",
  );
  t(
    "support",
    has
      ? result.confidence +
          " confidence · " +
          result.comps.length +
          " matched sales"
      : result.reason || "Enter vehicle details to find comparable sales.",
  );
  t("comp-count", result.comps.length + " matched");
  t(
    "comp-basis",
    has
      ? "Reported hammer prices are shown below. The market estimate includes a modeled buyer fee of " +
          usd(result.buyerFee) +
          (result.adjustment
            ? " and your " + usd(result.adjustment) + " adjustment"
            : "") +
          "." +
          (result.stickerComps && result.stickerAdjustment
            ? " Sticker adjustment: " +
              usd(result.stickerAdjustment) +
              " from " +
              result.stickerComps +
              " comparable stickers."
            : "")
      : "Matches require the same trim, generation, body and transmission.",
  );
  $("comps").innerHTML = result.comps.length
    ? salesTable(result.comps)
    : '<p class="empty">No qualifying matches for this configuration.</p>';
  t(
    "forecast-basis",
    outlook.length
      ? (askScenario ? "From asking price" : "From market estimate") +
          " · " +
          number(car.annualMiles ?? 5000) +
          " mi/year"
      : "Enter a price and mileage for a projection.",
  );
  $("horizons").innerHTML = outlook.length
    ? '<div class="year-values">' +
      outlook
        .map(
          (r) =>
            "<div><span>Year " +
            r.years +
            "</span><strong>" +
            usd(r.value) +
            "</strong></div>",
        )
        .join("") +
      "</div>" +
      outlookChart(anchor, outlook)
    : "";
  document.querySelector(".forecast-more").hidden = !outlook.length;
  $("outlook").innerHTML = outlook.length
    ? table(
        ["Horizon", "Est. value", "Value range", "Loss¹"],
        outlook.map((r) => [
          r.years + " year" + (r.years === 1 ? "" : "s"),
          "<b>" + usd(r.value) + "</b>",
          usd(r.low) + "–" + usd(r.high),
          usd(r.loss) + " (" + Number(r.lossPct).toFixed(1) + "%)",
        ]),
      ) +
      '<p class="small">¹ Change from ' +
      (askScenario ? "the asking price" : "today’s estimated value") +
      ". " +
      (outlook.at(-1).miles != null
        ? "Year 5 odometer: " + number(outlook.at(-1).miles) + " mi."
        : "") +
      "</p>"
    : '<p class="empty">Projection unavailable for this configuration.</p>';
  renderRetail();
  const renderedCar = JSON.stringify(car);
  if (!restoringUpdate && renderedCar !== lastRenderedCar) save(key, car);
  lastRenderedCar = renderedCar;
}
function outlookChart(result, rows) {
  const points = [
    { years: 0, value: result.value, low: result.low, high: result.high },
    ...rows,
  ];
  const highest = Math.max(...points.map((p) => p.high)),
    lowest = Math.min(...points.map((p) => p.low));
  const x = (p) => 8 + (p.years / 5) * 354,
    y = (value) => 7 + (62 * (highest - value)) / Math.max(1, highest - lowest);
  const path = (list, key) =>
    list.map((p) => x(p).toFixed(1) + "," + y(p[key]).toFixed(1)).join(" ");
  return (
    '<svg class="forecast-chart" viewBox="0 0 372 80" preserveAspectRatio="none" role="img" aria-label="Estimated value and scenario range from today through year five"><polygon fill="#e2ead9" points="' +
    path(points, "high") +
    " " +
    path([...points].reverse(), "low") +
    '"/><polyline fill="none" stroke="#477052" stroke-width="2" vector-effect="non-scaling-stroke" points="' +
    path(points, "value") +
    '"/>' +
    points
      .map(
        (p) =>
          '<circle r="2.8" fill="#36513b" cx="' +
          x(p) +
          '" cy="' +
          y(p.value) +
          '"><title>' +
          esc((p.years ? "Year " + p.years : "Today") + " · " + usd(p.value)) +
          "</title></circle>",
      )
      .join("") +
    "</svg>"
  );
}
function renderRetail() {
  const context = $("dealer-context");
  context.hidden = !retail?.rows?.length;
  if (context.hidden) return;
  const generation = spec?.generation;
  const matches = retail.rows
    .filter((s) => {
      if (
        s.model !== car.model ||
        normalizedTrim(s.trim) !== normalizedTrim(car.trim) ||
        s.id === car.listing?.id ||
        Math.abs(s.year - car.year) > 2
      )
        return false;
      if (car.transmission && s.transmission !== car.transmission) return false;
      if (car.listing?.cpo != null && s.cpo !== car.listing.cpo) return false;
      const other = catalog.vehicles.find(
        (r) =>
          r.family === s.model &&
          r.year === s.year &&
          normalizedTrim(r.trim) === normalizedTrim(s.trim) &&
          r.generation === generation,
      );
      return Boolean(other);
    })
    .sort(
      (a, b) =>
        Math.abs(a.miles - (car.miles ?? 0)) -
        Math.abs(b.miles - (car.miles ?? 0)),
    );
  const prices = matches.map((o) => o.ask).sort((a, b) => a - b),
    middle = Math.floor(prices.length / 2),
    median =
      prices.length % 2
        ? prices[middle]
        : (prices[middle - 1] + prices[middle]) / 2;
  t(
    "retail-count",
    matches.length + " other listing" + (matches.length === 1 ? "" : "s"),
  );
  t(
    "retail-basis",
    (matches.length >= 3
      ? "Median advertised price " + usd(median) + ". "
      : "") +
      "Finder snapshot " +
      retail.asOf +
      ". Advertised prices provide dealer context. The estimate and counter use closed sales.",
  );
  $("retail-table").innerHTML = matches.length
    ? table(
        ["Vehicle", "Odometer", "CPO", "Advertised"],
        matches
          .slice(0, 8)
          .map((s) => [
            esc(s.year + " " + s.trim),
            number(s.miles) + " mi",
            s.cpo === true ? "Yes" : s.cpo === false ? "No" : "—",
            link(s.url, usd(s.ask)),
          ]),
      )
    : '<p class="empty">No other matching dealer listings in this snapshot.</p>';
}
function renderArchive() {
  const q = clean($("archive-query").value);
  const f = $("archive-family").value;
  const records = allSales()
    .filter(
      (v) =>
        (!f || v.model === f) &&
        clean(
          [v.year, v.trim, v.model, v.source, v.transmission, v.vin].join(" "),
        ).includes(q),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  t("archive-count", number(records.length) + " records");
  $("archive-table").innerHTML = records.length
    ? salesTable(records.slice(0, archiveLimit))
    : '<p class="empty">No records match this search.</p>';
  $("more-sales").hidden = records.length <= archiveLimit;
}
function renderMethod() {
  const v = validation,
    m = v.test?.metrics ?? v.holdout?.metrics ?? {};
  const pct = (x) => (x == null ? "—" : Number(x).toFixed(1) + "%");
  const summary = v.test
    ? "For " +
      v.test.from +
      " through " +
      v.test.through +
      ", the model could price " +
      v.test.scored +
      " of " +
      v.test.targets +
      " eligible held-out sales. Each prediction used only preceding transactions."
    : "The trial compares predictions with subsequent completed sales.";
  const trialTable = table(
    ["Test measure", "Appraisal model", "Peer median"],
    [
      [
        "Median absolute error",
        pct(m.medianAbsolutePct),
        pct(v.baseline?.metrics?.medianAbsolutePct),
      ],
      [
        "Mean absolute error ($)",
        usd(m.maeUsd),
        usd(v.baseline?.metrics?.maeUsd),
      ],
      [
        "Within estimated range",
        pct(m.rangeCoveragePct),
        pct(v.baseline?.metrics?.rangeCoveragePct),
      ],
    ],
  );
  const resale = v.resaleChecks?.metrics,
    withSticker = v.stickerTrial?.test,
    withoutSticker = v.stickerTrial?.zeroAdjustmentTest;
  const checks =
    (withSticker?.n
      ? "<p>Among " +
        withSticker.n +
        " held-out cars with enough documented stickers, median error was " +
        pct(withSticker.medianAbsolutePct) +
        " with the sticker adjustment and " +
        pct(withoutSticker.medianAbsolutePct) +
        " without it.</p>"
      : "") +
    (resale?.n
      ? "<p>The depreciation scenario was also compared with " +
        resale.n +
        " actual repeat-sale pairs. Median absolute error was " +
        pct(resale.medianAbsolutePct) +
        ". These pairs span different holding periods and provide limited evidence for a full five-year forecast.</p>"
      : "");
  $("model-info").innerHTML =
    '<div class="measure"><b>' +
    number(sales.length) +
    " documented sale records</b><br>" +
    number(catalog.vehicles.length) +
    " U.S. year and submodel combinations · Data checked " +
    esc(validation.asOf) +
    " · Sufficient auction evidence for " +
    number(v.configurationCoverage?.all?.supportedVariants) +
    " configurations at typical mileage · Latest sale " +
    esc(validation.dataThrough) +
    "</div><h3>How the appraisal works</h3><p>Matched sales supply the market estimate. Gearbox, generation, body, odometer and sale date affect comparability. The estimate includes a modeled auction buyer fee. The optional adjustment lets you account for a documented warranty or condition difference. Taxes and registration are excluded.</p><p>The opening counter is a negotiation target. Original sticker prices describe the build. When enough comparable cars have documented original stickers, the model can adjust for the difference in total MSRP. Itemized options without resale evidence carry no separate premium.</p><h3>Trial results</h3><p>" +
    esc(summary) +
    "</p>" +
    trialTable +
    checks +
    '<p>Auction hammer-price accuracy is measured separately from the modeled fee. Dealer asking prices and negotiated retail sales have no comparable holdout test.</p><p><a href="./data/validation.json">Full validation results</a></p><h3>Ownership outlook</h3><p>' +
    esc(MODEL_NOTES.forecast) +
    '</p><div class="link-row">' +
    FORECAST_SOURCES.slice(0, 2)
      .map((v) => link(v.url, v.name))
      .join("") +
    '</div><h3>Sources & data coverage</h3><p>Porsche Finder supplies listing specifications. The sale archive links every transaction to its source. Dealer asking prices and unsold bids are excluded from the sales model. Dates and dollar values refer to the U.S. market.</p><p>Contains information from RetroConfigurator (retroconfigurator.com), made available under the Open Database License (ODbL). The archive has been reorganized and supplemented for this application. Coverage and pricing vary by year. Some colors and exclusive-order options require a window sticker.</p><div class="link-row">' +
    [
      ["https://finder.porsche.com/us/en-US/", "Porsche Finder"],
      ["https://www.retroconfigurator.com/data-license", "Catalog license"],
      [
        "https://www.iseecars.com/car/porsche-911/resale-value",
        "Depreciation research",
      ],
      ["https://bringatrailer.com/how-bat-works/", "BaT fees"],
      ["https://carsandbids.com/what-is/", "Cars & Bids fees"],
    ]
      .map(([u, s]) => link(u, s))
      .join("") +
    '<a href="./data/CATALOG-LICENSE.txt">Attribution &amp; license</a><a href="./data/catalog.json">Catalog data</a></div>';
  for (const heading of $("model-info").querySelectorAll("h3")) {
    const group = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = heading.textContent;
    group.append(summary);
    heading.before(group);
    while (heading.nextSibling && heading.nextSibling.nodeName !== "H3") {
      group.append(heading.nextSibling);
    }
    heading.remove();
  }
}
function showView() {
  const hash = location.hash.slice(1);
  const id = ["appraisal", "sales", "method"].includes(hash)
    ? hash
    : "appraisal";
  document.querySelector(".hero").hidden = id !== "appraisal";
  for (const sec of document.querySelectorAll(".view"))
    sec.hidden = sec.id !== id;
  for (const a of document.querySelectorAll("nav a")) {
    if (a.hash === "#" + id) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  if (id === "sales") renderArchive();
  if (id === "method" && !$("model-info").childElementCount) renderMethod();
}
function applyListing(l, exampleId) {
  const fresh = blank();
  for (const k of ["year", "model", "trim", "ask", "miles", "transmission"])
    fresh[k] = l[k] ?? (k === "transmission" ? "" : null);
  if (!fresh.model || !fresh.trim)
    throw new Error(
      "The listing is missing its submodel. Fill in the vehicle details manually.",
    );
  car = {
    ...fresh,
    annualMiles: car.annualMiles ?? 5000,
    listing: l,
    sticker: l.msrp || null,
    exampleId,
  };
  refreshSelectors();
  const lookup = new Map();
  for (const o of options) {
    const name = clean(o.name);
    lookup.set(name, lookup.has(name) ? null : o);
  }
  for (const name of new Set((l.options || []).filter(Boolean))) {
    const match = lookup.get(clean(name));
    if (match) {
      if (!car.selected.includes(optionKey(match)))
        car.selected.push(optionKey(match));
    } else car.extras.push({ name, price: null });
  }
  $("url").value = l.url || "";
  renderInputs();
}
function rememberListing(listing) {
  const stamped = { ...listing, lastRead: new Date().toISOString() };
  deviceListings = [
    stamped,
    ...deviceListings.filter((row) => row.id !== listing.id),
  ].slice(0, 30);
  save(key + "-finder", deviceListings);
}

function showCarResults(show) {
  $("vehicle-results").hidden = !show;
  $("restore-car").hidden = show;
}
function importStatus(msg, kind = "") {
  $("open-finder").hidden = true;
  t("import-status", msg);
  $("use-snapshot").hidden = true;
  $("import-status").className = kind;
}
async function doImport(e) {
  e?.preventDefault();
  activeImport?.abort();
  activeImport = new AbortController();
  const seq = ++importSequence;
  const input = $("url").value.trim();
  let previous = null;
  showCarResults(false);
  $("paste-form").hidden = true;
  const btn = $("import-btn");
  btn.disabled = true;
  t("import-btn", "Reading…");
  importStatus("Reading the Finder listing. This can take a few seconds.");
  try {
    const dealerRows =
      retail?.rows.map((row) => ({ ...row, asOf: retail.asOf })) ?? [];
    previous = findListingSnapshot(input, [
      ...examples,
      ...dealerRows,
      ...deviceListings,
    ]);
    if (navigator.onLine === false)
      throw new FinderError(
        "network",
        "An internet connection is needed to read a new Finder listing.",
      );
    // Finder sometimes serves its full detail URL when the shared ID URL fails.
    const url = normalizeFinderUrl(input);
    const liveUrl =
      previous && /^\w{6}$/i.test(url.split("/").pop()) ? previous.url : url;
    const l = await importListing(liveUrl, {
      signal: activeImport.signal,
      timeoutMs: previous ? 8000 : 30000,
    });
    if (seq !== importSequence) return;
    if (l.unlisted) {
      previous = findListingSnapshot(input, [
        ...(previous ? [previous] : []),
        { ...l, lastRead: new Date().toISOString() },
      ]);
      throw new FinderError(
        "unavailable",
        "Porsche marks this listing unlisted.",
      );
    }
    const missing = [
      ["year", l.year],
      ["asking price", l.ask],
      ["mileage", l.miles],
    ]
      .filter(([, value]) => value == null)
      .map(([name]) => name);
    if (
      missing.length &&
      previous &&
      (!l.vin || !previous.vin || previous.vin === l.vin)
    ) {
      throw new FinderError(
        "incomplete",
        "The reader omitted " + missing.join(" and ") + ".",
      );
    }
    $("paste-form").hidden = true;
    applyListing(l, null);
    if (missing.length) {
      setEntryMode("manual");
      $("source-note").append(" · Enter " + missing.join(" and "));
      return;
    }
    if (l.id && l.year && l.ask > 0 && Number.isFinite(l.miles)) {
      rememberListing(l);
    }
    importStatus(
      l.year
        ? "Imported " +
            l.year +
            " " +
            l.trim +
            ". Review the price, equipment and sticker."
        : "Imported " + l.trim + ". Select its model year to continue.",
      "status-ok",
    );
  } catch (err) {
    if (seq !== importSequence) return;
    importStatus(
      err.message ||
        "Unable to read this listing. Paste the listing text to continue.",
      "error",
    );
    if (
      !previous &&
      [
        "denied",
        "restricted",
        "rate",
        "network",
        "incomplete",
        "format",
        "model",
        "aborted",
      ].includes(err.code)
    ) {
      $("open-finder").href = normalizeFinderUrl(input);
      $("open-finder").hidden = false;
    }
    if (err.code !== "url") {
      const id = normalizeFinderUrl(input).slice(-6).toUpperCase();
      $("import-status").prepend(id + " · ");
    }
    if (previous) {
      if (err.code === "unavailable") {
        previous = { ...previous, unlisted: true };
        rememberListing(previous);
      }
      const openSnapshot = () => {
        $("paste-form").hidden = true;
        applyListing(previous, null);
        importStatus(
          "Loaded a Finder snapshot dated " +
            previous.asOf +
            ". Confirm the advertised price and availability with the dealer.",
        );
      };
      if (
        !previous.unlisted &&
        [
          "network",
          "rate",
          "denied",
          "restricted",
          "aborted",
          "incomplete",
          "format",
        ].includes(err.code)
      ) {
        openSnapshot();
      } else if (err.code === "unavailable" || previous.unlisted) {
        const offline = $("use-snapshot");
        offline.hidden = false;
        offline.textContent = "View historical listing from " + previous.asOf;
        offline.onclick = openSnapshot;
      }
    }
  } finally {
    if (seq === importSequence) {
      activeImport = null;
      btn.disabled = false;
      t("import-btn", "Import listing");
    }
  }
}
function stopImport() {
  importSequence++;
  activeImport?.abort();
  activeImport = null;
  $("import-btn").disabled = false;
  t("import-btn", "Import listing");
}
function setEntryMode(mode) {
  for (const button of document.querySelectorAll("[data-mode]")) {
    const active = button.dataset.mode === mode;
    button.setAttribute("aria-pressed", String(active));
    $(button.getAttribute("aria-controls")).hidden = !active;
  }
}
function bind() {
  const bookmark = finderBookmark(new URL("./", location.href).href);
  $("finder-bookmark").href = bookmark;
  $("copy-bookmark").onclick = async () => {
    try {
      await navigator.clipboard.writeText(bookmark);
      $("copy-bookmark").textContent = "Address copied";
    } catch {
      $("bookmark-address").hidden = false;
      $("bookmark-address").value = bookmark;
      $("bookmark-address").select();
    }
  };
  $("restore-car").onclick = () => {
    stopImport();
    setEntryMode("finder");
    renderInputs();
    $("paste-form").hidden = true;
    importStatus("Previous appraisal restored.");
  };
  $("view-price").onclick = () => {
    showCarResults(true);
    $("vehicle-title").focus();
  };
  for (const button of document.querySelectorAll("[data-mode]")) {
    button.onclick = () => {
      stopImport();
      setEntryMode(button.dataset.mode);
      if (button.dataset.mode !== "finder") {
        showCarResults(true);
        importStatus("");
      }
    };
  }
  $("link-form").onsubmit = doImport;
  $("url").oninput = () => {
    stopImport();
    importStatus("Import the link to load this vehicle.");
  };
  const box = document.querySelector(".import-bar");
  box.ondragover = (e) => {
    e.preventDefault();
    box.classList.add("dragging");
  };
  box.ondragleave = () => box.classList.remove("dragging");
  box.ondrop = (e) => {
    setEntryMode("finder");
    e.preventDefault();
    box.classList.remove("dragging");
    const url = (
      e.dataTransfer.getData("text/uri-list") ||
      e.dataTransfer.getData("text/plain")
    )
      .split(/\r?\n/)
      .find((s) => s.trim() && !s.startsWith("#"));
    if (url) {
      $("url").value = url.trim();
      doImport();
    }
  };
  $("toggle-paste").onclick = () => {
    $("paste-form").hidden = !$("paste-form").hidden;
    if (!$("paste-form").hidden) {
      if ($("url").value === car.listing?.url) $("url").value = "";
      $("paste-text").focus();
    }
  };
  $("paste-form").onsubmit = (e) => {
    e.preventDefault();
    stopImport();
    try {
      const url = $("url").value.trim();
      const l = parseListing($("paste-text").value, url || undefined);
      applyListing(l, null);
      $("paste-form").hidden = true;
      importStatus(
        "Applied copied listing text. Verify the imported fields.",
        "status-ok",
      );
    } catch (error) {
      importStatus(error.message, "error");
    }
  };
  $("example").onchange = () => {
    const l = examples.find((v) => v.id === $("example").value);
    if (l) {
      stopImport();
      applyListing(l, l.id);
      importStatus("Example loaded.");
    }
  };
  $("reset").onclick = () => {
    stopImport();
    car = blank();
    $("url").value = "";
    renderInputs();
    importStatus("Enter a vehicle or import a listing.");
  };
  for (const id of ["family", "year", "trim"])
    $(id).onchange = () => {
      stopImport();
      const previous = { ...car };
      const family = $("family").value,
        year = Number($("year").value),
        trim = $("trim").value;
      if (id === "year" && previous.listing && !previous.year) {
        car.year = year;
        renderInputs();
        importStatus("Model year applied. Review the imported fields.");
        return;
      }
      car = {
        ...blank(),
        model: family,
        year,
        trim,
        generation: $("trim").selectedOptions[0]?.dataset.generation,
        annualMiles: previous.annualMiles,
      };
      $("url").value = "";
      renderInputs();
      importStatus(
        "Configuration changed. Enter the price and mileage for this car.",
      );
    };
  for (const id of [
    "ask",
    "miles",
    "annualMiles",
    "adjustment",
    "sticker",
    "delivery",
    "transmission",
  ])
    $(id).addEventListener(id === "transmission" ? "change" : "input", () => {
      car[id] = id === "transmission" ? $(id).value : numeric(id);
      renderResult();
    });
  $("option-query").oninput = renderOptions;
  $("option-list").onchange = (e) => {
    const box = e.target;
    if (!box.matches("[data-opt]")) return;
    car.selected = car.selected.filter((s) => s !== box.dataset.opt);
    if (box.checked) car.selected.push(box.dataset.opt);
    renderResult();
  };
  $("add-option").onclick = () => {
    const name = $("custom-option").value.trim();
    if (
      name &&
      !car.extras.some((o) => clean(o.name) === clean(name)) &&
      !car.selected.some((v) => clean(v) === clean(name))
    )
      car.extras.push({ name, price: null });
    $("custom-option").value = "";
    renderOptions();
    renderResult();
  };
  $("extras").onclick = (e) => {
    if (!e.target.matches("[data-remove]")) return;
    car.extras.splice(Number(e.target.dataset.remove), 1);
    renderOptions();
    renderResult();
  };
  $("extras").oninput = (e) => {
    const el = e.target;
    if (el.matches("[data-extra-cost]")) {
      car.extras[Number(el.dataset.extraCost)].price =
        el.value !== "" && el.validity.valid ? el.valueAsNumber : null;
      renderResult();
    }
  };
  $("sale-date").max = today;
  $("add-sale").onsubmit = (e) => {
    e.preventDefault();
    try {
      const url = safeUrl($("sale-url").value);
      if (!url) throw Error("Enter an HTTP or HTTPS sale record.");
      if (
        allSales().some(
          (s) => s.url.replace(/\/$/, "") === url.replace(/\/$/, ""),
        )
      )
        throw Error("This sale is already recorded.");
      const when = $("sale-date").value;
      if (!when || when > today) throw Error("Choose a completed sale date.");
      localSales.push({
        model: car.model,
        trim: car.trim,
        year: Number($("sale-year").value),
        date: when,
        miles: numeric("sale-miles"),
        price: numeric("sale-price"),
        transmission: $("sale-gear").value || null,
        source: "Owner-entered",
        url,
        generation: spec?.generation,
      });
      save(key + "-sales", localSales);
      $("add-sale").reset();
      refreshSelectors();
      renderResult();
      t("sale-status", " Sale added to this device.");
    } catch (err) {
      t("sale-status", err.message);
    }
  };
  for (const id of ["archive-family", "archive-query"])
    $(id).oninput = () => {
      archiveLimit = 35;
      renderArchive();
    };
  $("more-sales").onclick = () => {
    archiveLimit += 60;
    renderArchive();
  };
  addEventListener("hashchange", () => {
    if (location.hash.startsWith("#finder-page=")) location.reload();
    else showView();
  });
}
// Keep unfinished form text and the current car private to the tab being updated.
const resumeKey = key + "-update-resume";
const draftFields = [
  "url",
  "paste-text",
  "custom-option",
  "option-query",
  "archive-query",
  "archive-family",
  "sale-year",
  "sale-date",
  "sale-price",
  "sale-miles",
  "sale-gear",
  "sale-url",
];
function saveUpdateView() {
  if (
    $("app").hidden ||
    activeImport ||
    $("vehicle-results").hidden ||
    !$("use-snapshot").hidden
  )
    return false;
  const view = {
    car,
    mode: document.querySelector("[data-mode][aria-pressed=true]").dataset.mode,
    fields: Object.fromEntries(draftFields.map((id) => [id, $(id).value])),
    paste: !$("paste-form").hidden,
    open: Array.from(
      document.querySelectorAll("details[open] > summary"),
      (s) => s.textContent.trim(),
    ),
    scroll: window.scrollY,
    archiveLimit,
  };
  try {
    sessionStorage.setItem(resumeKey, JSON.stringify(view));
    return true;
  } catch {
    return false;
  }
}
function takeUpdateView() {
  try {
    const view = JSON.parse(sessionStorage.getItem(resumeKey));
    sessionStorage.removeItem(resumeKey);
    return view;
  } catch {
    return null;
  }
}
function restoreUpdateView(view) {
  setEntryMode(view.mode);
  for (const id of draftFields)
    if (typeof view.fields?.[id] === "string") $(id).value = view.fields[id];
  $("paste-form").hidden = !view.paste;
  archiveLimit = view.archiveLimit || 35;
  renderOptions();
  showView();
  for (const summary of document.querySelectorAll("details > summary")) {
    if (view.open.includes(summary.textContent.trim()))
      summary.parentElement.open = true;
  }
  requestAnimationFrame(() => window.scrollTo(0, view.scroll));
}
async function start() {
  [catalog, examples, validation, sales] = await Promise.all([
    json("catalog"),
    json("examples"),
    json("validation"),
    Promise.all([json("sales718"), json("sales911")]).then((a) => a.flat()),
  ]);
  try {
    retail = await json("retail");
  } catch {
    retail = null;
  }
  const localRelease = cachedRelease();
  if (
    localRelease &&
    localRelease.validation.asOf >= validation.asOf &&
    localRelease.validation.dataThrough >= validation.dataThrough
  ) {
    validation = localRelease.validation;
    sales = localRelease.sales;
  }
  for (const e of examples)
    $("example").append(
      new Option(e.year + " " + e.trim + " · " + usd(e.ask), e.id),
    );
  const resume = takeUpdateView();
  restoringUpdate = Boolean(resume);
  const saved = resume?.car ?? read(key, null);
  deviceListings = read(key + "-finder", []);
  if (!Array.isArray(deviceListings)) deviceListings = [];
  localSales = read(key + "-sales", []);
  if (!Array.isArray(localSales)) localSales = [];
  if (saved && ["718", "911"].includes(saved.model)) {
    car = { ...blank(), ...saved };
    renderInputs();
  } else {
    const usable = examples.filter(
      (e) => e.ask > 0 && e.miles >= 0 && !e.unlisted,
    );
    const supported = usable.filter(
      (e) => appraise(e, sales, today, validation.fit).value,
    );
    const first =
      supported.find((e) => e.trim === "Cayman GTS 4.0") ||
      supported.find((e) => e.trim === "Boxster GTS 4.0") ||
      supported[0] ||
      usable[0] ||
      examples[0];
    if (first) applyListing(first, first.id);
    else renderInputs();
  }
  bind();
  showView();
  $("loading").hidden = true;
  $("app").hidden = false;
  if (resume) restoreUpdateView(resume);
  if (location.hash.startsWith("#finder-page=")) {
    const fragment = location.hash;
    history.replaceState(
      null,
      "",
      location.pathname + location.search + "#appraisal",
    );
    try {
      const page = receiveFinderPage(fragment, normalizeFinderUrl);
      if (!page) throw Error("Unable to read the shared page.");
      setEntryMode("finder");
      $("url").value = page.url;
      $("paste-text").value = page.text;
      $("paste-form").hidden = false;
      importStatus("Finder page received. Tap Read text to import.");
      $("paste-form").querySelector("button:not([type=button])").focus();
    } catch (error) {
      importStatus(error.message, "error");
    }
  }
  const launch = new URL(location.href);
  const requested = launch.searchParams.get("finder");
  if (requested) {
    launch.searchParams.delete("finder");
    history.replaceState(null, "", launch.href);
    try {
      setEntryMode("finder");
      $("url").value = normalizeFinderUrl(
        /^[a-z0-9]{6}$/i.test(requested)
          ? "https://finder.porsche.com/us/en-US/details/" +
              requested.toUpperCase()
          : requested,
      );
      doImport();
    } catch (error) {
      importStatus(error.message, "error");
    }
  }
  restoringUpdate = false;
  checkMarketUpdate(validation, (release) => {
    validation = release.validation;
    sales = release.sales;
    $("model-info").replaceChildren();
    renderResult();
    showView();
  });
}
startAutoUpdates(saveUpdateView);
start().catch((err) => {
  t(
    "loading",
    "Unable to load appraisal data. Reconnect and reload. " + err.message,
  );
  $("loading").className = "error";
});
