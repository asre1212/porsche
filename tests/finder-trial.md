# Porsche Finder import trial

On December 4, 2026, the browser app's exported `importListing()` was run against 17 distinct US Finder vehicle IDs with the public reader. This run used the real network. Our dated examples were independently checked against the vehicles' published odometers and advertised prices (including the dealer fees Finder includes). The figures below describe this sample only.

| Result | Count | Finder IDs |
| --- | ---: | --- |
| Imported year, trim, miles and ask matching the captured listing | 10 | 3KXZGZ, V4R7MR, 3KLVVM, 6O9DRX, 9P2KDO, 050Q72, D44503, 825XZQ, 24PDWZ, L6NGLZ |
| Returned the expected sold result | 1 | 245G02 |
| The upstream site restricted retrieval; importer returned a message and the UI offers pasted text | 6 | EKNG6K, WK356D, XGG83N, EKOQ4K, OGGQ67, P0REDG |

The long Finder URL imported L6NGLZ successfully. The short ID URL for the same vehicle returned an upstream restriction. Three of the imported cars are naturally aspirated GTS 4.0 examples with the PDK gearbox; the run also covered a manual Boxster, a GT4, a Spyder, a base Cayman, a 911 Carrera S and a 911 Targa 4S. Source HTML for the Long Beach 718, for example, exposed eight individual options. The advertised $119,116 included $122 in dealer fees. The six restricted URLs returned no synthetic vehicle data. A US GitHub Pages origin was allowed by the reader's CORS preflight, and a GET with that origin and the app's response format succeeded for a full HTML detail page.

`node --test tests/finder.test.mjs` replays 17 factual page extracts, one structured HTML extract and network error conditions without network access. The extracts cover a sold car showing other cars' asking prices, an unlisted car retaining its historical ask, an incomplete rendition missing its year and price, multiple model generations and transmission types, missing MSRP, and dealer-stated original MSRP. The suite also tests invalid URLs, unsupported/new cars, conflicting structured vehicle IDs, sticker links, and cancellation. The page extracts retain only vehicle fields and a small sample of option names.

Sources are linked per vehicle in [examples.json](../public/data/examples.json) and [finder-pages.json](fixtures/finder-pages.json). Two examples preserve an original MSRP from the dealer's earlier advertisement; `msrpSource` links the matching VIN on a second publisher. A button on Finder can open a window-sticker modal without publishing a direct PDF link in page HTML. The importer reports the button and offers the original listing for those cars.

## Dated Finder records

The app also has 94 distinct Finder vehicles available after its first online load. The 88 dealer records and 14 worked examples share eight vehicle IDs. All 94 include factory equipment. The 88 dealer records contain 1,720 equipment entries from each vehicle’s Included Options section. Standard Equipment is excluded. The archive test replays both link forms for each vehicle and verifies the recorded model, year, submodel, VIN when documented, odometer and advertised price.

The phone-sized browser trial disables networking and opens a 2023 Boxster from the archive. It verifies the dated $69,645 ask, 17,493 miles, VIN and 11 selected options after opening the saved record. It also checks a missing ID, reopening the car offline, a newer device-local price overriding an older snapshot, and confirmation before opening an explicitly unlisted or sold record. Rate-limit and sold responses in this second trial are simulated. Live network results from the original 17-link trial appear above. When a short Finder link has a verified descriptive URL, the app tries that URL for the live read.

## December 5 real-link trial

Eight U.S. Finder URLs were entered through the app at a 390 px viewport using the public network. The trial used the actual reader and recorded the displayed import status. Two unavailable vehicles kept the previous appraisal on screen and reported their sale status.

| Finder ID | Result | Advertised ask | Miles |
| --- | --- | ---: | ---: |
| XG5X2X | Reader · 2025 Cayman GTS 4.0 manual, 35 options | $135,285 | 13,929 |
| 50DVWM | Reader · 2022 Targa 4S | $180,172 | 21,300 |
| D44503 | Reader · 2024 Cayman GTS 4.0 | $114,899 | 14,506 |
| K5QD7X | Reader · 2022 Targa 4S | $159,991 | 10,048 |
| V4R7MR | Dated Finder snapshot, December 4 | $145,116 | 30,068 |
| P0VKQG | Sold or unavailable | — | — |
| G0O4EW | Sold or unavailable | — | — |
| 95P67D | Reader restricted, offered browser import | — | — |

The Chantilly listing was also opened directly in a browser. A Chromium replay of its captured Finder HTML verified the bookmark handoff retained its VIN, manual transmission, advertised ask, odometer and 35 selected options. Safari on physical iPhone was not tested. Reader availability and prices change over time.

### Sacramento Boxster and reader outages

The short Finder link [NKKV79](https://finder.porsche.com/us/en-US/details/NKKV79) opened in a browser, while the reader returned a checkpoint. The December 5 capture records VIN WP0CD2A89SK230595, a 2025 718 Boxster GTS 4.0 with PDK, 9,686 miles, 20 listed options and a $140,049 headline ask including $172 in disclosed fees. [Sacramento dealer inventory](https://sacramento.porsche.com/en/inventory/porsche/search?condition=used&page=5) independently showed the matching VIN, mileage and fee-inclusive ask.

The import tests cover a reader HTTP 503, a failed browser fetch and a stalled rich request followed by a working text rendition. The browser test forces both requests to fail for the Sacramento URL, verifies the dated vehicle record, then tries an unknown ID and verifies that the previous car’s price is hidden.
