# Apex Ledger

An installable U.S. Porsche 718 and 911 appraisal workbook. Open the [live GitHub Pages app](https://asre1212.github.io/porsche/) or serve the public directory locally. In iPhone Safari, use **Share → Add to Home Screen**.

## Use the desk

Paste or drop a U.S. Porsche Finder vehicle-detail link, enter a car manually, or open a dated example. The form distinguishes the dealer's asking price, base MSRP, configured subtotal and original window-sticker MSRP. Factory choices, code and price coverage vary by configuration. Use the actual sticker to resolve package dependencies and special-order equipment.

The appraisal gives a Good, Fair or Bad price verdict, a fair range and an opening counter when there are enough matching sales. It shows actual source links, dates, gearboxes and odometers. The optional dollar adjustment accommodates documented condition and warranty differences. Set expected annual miles for one-, three- and five-year depreciation scenarios. A car with too few peers can still show an explicitly asking-price-based ownership scenario.

Dealer asking-price snapshots appear beneath comparable sales for matching configurations. They provide a separate comparison for dealer negotiations.

The last car, selected options and manually added comparables stay in local browser storage. The app works offline after the first complete online load. Live Finder imports use the public Jina Reader HTML and text renditions. When both are unavailable, open the original vehicle in Safari and use the Appraise this Porsche bookmark under Paste listing text. It carries the displayed vehicle text to the app for review. Direct appraisal links can use `?finder=XG5X2X`. When the reader is unavailable, a matching dated Finder record supplies the advertised price, odometer and available equipment. The app labels it historical. Explicitly sold or unlisted cars require opening the historical view. The last 30 successful link imports can also be recovered on the same device. A copied Finder page can be parsed locally for cars without a saved record. Dated examples remain available offline.

The installed app checks for software updates on launch, return to the foreground, reconnection, and every 15 minutes while visible. It verifies the complete release before activation. Open windows refresh automatically when typing or importing finishes and restore the current appraisal and form drafts. A failed or partial download leaves the previous release available offline.

## Evidence and maintenance

The catalog combines Porsche Finder equipment and model names with period data from RetroConfigurator, U.S. trim tables and the Porsche configurator. The auction archive includes U.S. transactions from Bring a Trailer, Cars & Bids and PCARMARKET. Search the Sale records tab or inspect the JSON. Current selection coverage, chronological errors, the peer-median benchmark, repeat-sale depreciation checks and the absence of dealer retail closing prices are detailed in the Method tab and [validation report](public/data/validation.json). The [Finder trial](tests/finder-trial.md) records successful and restricted live imports.

The pricing model selects nearby transactions from the same generation, body/trim and transmission, excludes duplicate cars and tests predictions on strictly earlier sales. The displayed estimate adds an illustrative auction buyer fee to the predicted hammer. A separately tested sticker adjustment can apply when the subject and enough matching cars have documented sticker totals. Ownership forecasts combine published family-level depreciation with mileage assumptions and scenario ranges. They carry greater uncertainty for collector cars and longer horizons.

## Run

Use Node 22+ and Python 3.10+. The browser application has no package dependencies.

```sh
npm test
npm run trial
node scripts/build.mjs
npm start
```

Open http://localhost:8080. Build regenerates the content-versioned service worker. Publish the contents of `public/` at the root or a subpath. Run the optional browser smoke test with Python Playwright installed using `python tests/ui-smoke.py` (or set `CHROME_EXECUTABLE` to a Chromium executable). Use HTTPS for installation and offline functionality. The connected app checks GitHub for validated market releases and keeps a local offline copy on a successful update. See [archive refresh](scripts/REFRESH.md) for verified additions and [catalog builder](scripts/research/build_catalog.py) for source URLs.

Contains information from RetroConfigurator (retroconfigurator.com), made available under the Open Database License (ODbL). See [catalog attribution and license](public/data/CATALOG-LICENSE.txt) and [photograph credit](public/assets/photo-credit.txt).
