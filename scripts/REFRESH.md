# Refresh completed sales

Run from the repository root with Node 22 or later. Supply an individual public Bring a Trailer result URL for a 718 or 911. The command reads the primary auction page through Jina Reader and prints one candidate record. Its default mode leaves the archive untouched.

```sh
node scripts/refresh-sales.mjs 'https://bringatrailer.com/listing/2021-porsche-718-cayman-gt4-38/'
```

For reproducible review, save the text returned by `https://r.jina.ai/` followed by the full listing URL. Pass the saved UTF-8 document as an optional second input.

```sh
node scripts/refresh-sales.mjs 'https://bringatrailer.com/listing/2021-porsche-718-cayman-gt4-38/' --snapshot /tmp/sale.txt
```

Verify the printed year, trim, VIN, odometer, sale date and hammer price against the linked primary result. Inspect the seller’s disclosure for accident history or material modifications before including the car. For a verified new record, repeat the command with `--apply`, then run the checks.

```sh
node scripts/refresh-sales.mjs 'https://bringatrailer.com/listing/2021-porsche-718-cayman-gt4-38/' --snapshot /tmp/sale.txt --apply
npm test
npm run trial
git diff --stat
```

The apply step locks the family’s local JSON archive and replaces it atomically. The importer keeps the primary URL, checks URL and VIN/sale-date duplicates, and flags conflicts for manual review. Distinct sales of the same VIN on different dates remain identifiable. The source must expose an explicit completed USD sale, US listing location, dated result, valid Porsche VIN, mileage in miles and a unique model-year/trim match. Missing data, unsupported variants, foreign currencies, unsold bids and branded titles are skipped. An auction-reported rounded odometer remains rounded.

Cars & Bids and PCARMARKET records in the seed archive have their own original listing links. This refresh command handles Bring a Trailer. Aggregators may help locate a listing, but an aggregator’s bid or cached amount can differ from the final hammer. The archive, fitted model and deployment are reviewed and released through the repository workflow.

## Weekly discovery

Each Wednesday at 11:37 UTC, the repository workflow visits the latest market index for 718 Cayman, Boxster and Spyder, 911 generations 996–992, and the 911 family. From each index it inspects up to four recent Bring a Trailer outcomes. A six-week lookback tolerates missed runs. The public Piston Price index supplies links only. Final USD price, sale date, country, VIN, mileage, gearbox and a clean-history report entry come from the original Bring a Trailer page. The index price is discarded. Unsupported special editions, uncertain mileage, and disclosed substantial modifications or branded titles require manual research.

Run discovery locally as a read-only preview:

```sh
node scripts/refresh-weekly.mjs --limit 2
node --test scripts/refresh-weekly.test.mjs
```

Use `--stage /path/to/new-directory` to write prospective replacement archives outside the app. The weekly workflow stages in runner temporary storage, repeats the model trial and tests, rebuilds the offline bundle, and publishes the resulting files in one commit. A conflicting result, failed test or rejected normal Git push leaves the published archive intact. The execution log lists discovered, already archived, verified, excluded and inaccessible listings. If upstream pages are restricted and no candidates can be independently verified, the run reports a failure. Use the Actions tab to rerun it. GitHub may suspend recurring schedules for inactive public repositories.

On December 4, 2026 a live read-only run checked eight market pages and eight candidate auctions. Three already existed, four lacked an unambiguous trim or mileage, and one met the checks. Its primary result was a [2004 911 Turbo Cabriolet at $58,007](https://bringatrailer.com/listing/2004-porsche-911-carrera-cabriolet-44/). A second run encountered two HTTP 429 responses and exited with a failure before staging either archive. A separate Cayman market check independently reproduced the [2021 Cayman GT4 sale at $112,000](https://bringatrailer.com/listing/2021-porsche-718-cayman-gt4-38/).
