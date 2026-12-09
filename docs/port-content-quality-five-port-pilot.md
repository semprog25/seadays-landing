# Five-port content quality pilot

Baseline `1a994651fe67cce873ac635593f3894d0ed890c5`. Official sources checked 9 December 2026. All five pages retain `noindex, follow` and remain outside the sitemap.

## How the generic content reached the site

`scripts/lib/bulkPortPublication/passengerDraftSynthesize.js` supplies generic introduction, call-plan and public transport text when the draft lacks suitable material. Earlier batches carried those defaults into `data/public-port-guides.json` alongside useful local research. The normal renderer can regenerate those strings as written. Its legacy FAQ path also derives answers from transport and entry fields, sometimes adding an awkward place prefix or truncating an answer.

This pilot corrects the five existing guide records in their source file. `scripts/lib/portGuideSections.js` uses each guide’s optional `travelerQuestions` list for both visible answers and FAQPage data. The list supplies up to three authored answers and avoids the legacy prefix and clipping. Setting `thingsToDo.showDurationEstimates` to false retains all three call-plan cards with qualitative labels. Existing guides keep their rendering behavior. Research provenance, owner decisions and publication flags remain as recorded.

## Source ledger

| Port | Passenger decision | Official evidence |
| --- | --- | --- |
| Åndalsnes | Start from the assigned quay, use the waterfront and mountaineering centre as a local plan, and make the gondola or Rauma Railway the main outing when the return works. | [Molde og Romsdal Havn cruise guidance](https://www.molde-romsdalhavn.no/cruise) identifies Tindekaia and the gondola. [Bane NOR](https://www.banenor.no/en/traffic-and-travel/railway-stations/-a-2/andalsnes/) identifies the station, railway and Entur planner. [Norwegian Mountaineering Centre](https://www.tindesenteret.no/) confirms the museum. |
| Helsinki | Plan the connection from the actual cruise quay and use Suomenlinna as a dedicated ferry outing. On a shorter call, group Market Square, the Old Market Hall and the Esplanade. | [Port of Helsinki cruise quays](https://www.portofhelsinki.fi/en/passengers/information-for-passengers/international-cruise-ships/cruise-quays/) lists the four harbour areas. [HSL](https://www.hsl.fi/en/travelling/visitors/suomenlinna) confirms the Market Square ferry. [Helsinki official tourism](https://www.myhelsinki.fi/visit/eat-and-drink/quick-guide-helsinki-market-halls/) covers the Old Market Hall. [Finnish Ministry for Foreign Affairs](https://um.fi/visa-requirement-and-travel-documents-accepted-by-finland) provides passport-specific entry guidance. |
| Tallinn | Separate the Cruise Terminal from the ferry gates. Group the lower Old Town for a short call, then add Toompea or Fat Margaret when time permits. | [Port of Tallinn map](https://www.ts.ee/en/map/) separates the cruise area from ferry terminals A and D. [Port transport](https://www.ts.ee/en/public-transport/) locates Vanasadam. [Visit Tallinn Old Town](https://web.visittallinn.ee/eng/visitor/ideas-tips/tips-and-guides/best-places-in-tallinn-old-town) and [Visit Tallinn highlights](https://www.visittallinn.ee/eng/visitor/ideas-tips/top-guides/best-of-tallinn) cover the named sights. [Estonian Ministry of Foreign Affairs](https://vm.ee/en/consular-visa-and-travel-information/visa-information/who-does-not-need-visa-visit-estonia) provides official visa guidance. |
| Lisbon | Choose the riverfront and Baixa, the uphill Alfama and castle route, or a separate Belém outing. Save the exact terminal for the return. | [Lisbon Cruise Port FAQ](https://lisboncruiseport.pt/frequently-asked-questions/) identifies both terminals and the nearby Blue Line stations. [Visit Lisboa port guide](https://www.visitlisboa.com/en/places/lisbon-cruise-port) identifies Jardim do Tabaco. [Visit Lisboa Praça do Comércio](https://www.visitlisboa.com/en/places/praca-do-comercio-terreiro-do-paco) and [castle](https://www.visitlisboa.com/en/places/castelo-de-sao-jorge) confirm the destinations. [Carris route 15E](https://www.carris.pt/viaje/carreiras/15E) lists Mosteiro Jerónimos. |
| Halifax | Use the Seaport and Harbourwalk as the short plan. Choose the Citadel climb or the Alderney ferry as a separate extension. Confirm the arrival point for tender calls. | [Port of Halifax visitor information](https://www.porthalifax.ca/cruise/information-for-cruise-visitors/) and [schedule](https://www.porthalifax.ca/cruise/cruise-schedule/) cover the passenger pavilions and quay assignments. [Build Nova Scotia Harbourwalk map](https://buildns.ca/wp-content/uploads/2025/06/Halifax_Harbourwalk_PDF-2025.pdf), [Parks Canada Pier 21](https://parks.canada.ca/culture/designation/lieu-site/quai-21-pier) and [Halifax Citadel](https://parks.canada.ca/lhn-nhs/ns/halifax) confirm the named stops. [Halifax Transit Rider’s Guide](https://cdn.halifax.ca/sites/default/files/documents/transportation/halifax-transit/halifax-transit-riders-guide-june-2025.pdf#page=145) confirms the Alderney connection. [Immigration, Refugees and Citizenship Canada](https://www.canada.ca/en/immigration-refugees-citizenship/services/visit-canada/entry-requirements-country.html) distinguishes air and cruise arrivals. |

## Regeneration and checks

Use the normal targeted port generator with the five slugs. In the shared workspace, dependencies resolve through the adjacent application checkout’s `node_modules`.

```sh
export SEADAYS_REGEN_PORT_SLUGS=andalsnes-norway,helsinki-finland,tallinn-estonia,lisbon-portugal,halifax-ns-canada
node scripts/regenerate-port-pages.js
node scripts/test-port-content-quality-pilot.js
```

All five guides regenerated identically twice. The targeted test compares 11 authored answers against both visible HTML and FAQPage JSON-LD. The protected-output comparison verified 41 resolvable jump links, the same section order, and byte parity outside the intended copy and schema fields apart from whitespace. Photo and credit markup, affiliates, recommendations, reviews, CSS, canonicals and robots directives matched the baseline. Unrelated guide records and the sitemap were unchanged.

## Preserving reviewed records during import

Both adapter writers identify protected guides from the file already on disk. Passenger-editorial records, authored traveller questions, sourced entry guidance and recorded approval fields act as protection markers. Bulk imports can retain protected records unchanged while adding or updating ordinary records. The writer rejects removal, identity changes or claims on protected identities from another slot, and keeps the existing homonym checks.

For an intentional content edit, review the field diff against the persisted guide and record the `describeEditorialGuideEdit(before, after)` result alongside the approval. Pass that exact result separately as `{ reviewedEditorialEdits: { [appPortId]: approvedEdit } }` to either writer. The descriptor contains the sorted changed field paths and SHA-256 hashes of both complete records. Produce it from the independently reviewed pair, before invoking the importer. Editing identity, research provenance or publication permissions requires its own workflow. An editorial edit cannot clear the last protection marker.

The shared writer compares the on-disk records and writes under one lock, then replaces the file atomically. If a process is interrupted and leaves `data/.public-port-guides.json.lock`, check that no writer holds it before clearing it. `node scripts/test-port-guide-editorial-writer.js` covers both writer entry points, including stale Halifax input, identity moves, provenance and permissions, exact approvals, ordinary imports and write contention.

## Remaining inventory and effort

The exact audit phrase occurs on 329 browse-listed guides at the baseline and on 324 after the pilot. Five non-directory aliases also contain it and stay outside this inventory and pilot. The only other browse-directory exception is the Venice routing hub. To reproduce the remaining browse-listed inventory from this commit, intersect the text signature with the existing directory links.

```sh
comm -12 \
  <(git grep -l -F 'Pick one neighbourhood or excursion scale' HEAD -- 'ports/*/index.html' | sed 's/^HEAD://' | LC_ALL=C sort) \
  <(rg -o --no-filename 'href="/ports/[a-z0-9-]+/"' ports/index.html | sed 's#href="/##; s#"$#index.html#' | LC_ALL=C sort -u)
```

Use Aalborg’s structure as the quality bar. Begin with the actual arrival point and one practical local route. Add a named alternative only when the facts support it. Verify the return independently, omit unsupported estimates, and answer questions that change a passenger’s decision. Start with batches of five to ten source-complete ports. The archive comparison found 291 of the 324 guides with both a hash-matched research packet and archived source links. Allow 12–20 hours for the first 30 ports and roughly 100–200 hours for all 324 if source reuse holds. Ports with unclear arrival logistics or missing official evidence need separate research and may be held. Future releases need independent review, exact changed-path coverage and publication preflight.
