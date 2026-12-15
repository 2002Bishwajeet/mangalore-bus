# Mangalore Bus — product spec

Source of truth for what the app does. Mirrored from the owner's handoff doc (2026-12-08). The product name is **Mangalore Bus** (#187, #207); the repo is `mangalore-bus`, the app is served at the root of https://mangalorebus.in/ (`www` is a CNAME to `2002bishwajeet.github.io`), and storage keys keep `mb:v1:`. Route data comes from a separate site, MangaluruBus (mangaluru-bus.in). Change this file only through a PR the owner approves.

## Goal and scope

Build a tiny, offline-first PWA that answers one question for anyone in Mangalore: **"Which bus do I take from here to there, and where do I catch it?"** No install, no account. Open the link once on any phone, and it keeps working in airplane mode.

Why it should exist: Google Maps has no bus data for Mangalore, Chalo is not available there, and the open route data that does exist has no stop coordinates. Locals manage on word of mouth; visitors cannot.

**The app does exactly four things:**

1. **Nearby:** from the phone's GPS, the 3 closest stops, walking distance, and the bus numbers that stop there.
2. **Plan:** pick a destination (stop or landmark) and get up to 3 trip options: which stop to walk to, which bus number, where to get off, any change of bus.
3. **Live search:** search-as-you-type across stops, landmarks and route numbers, from the first letter, tolerant of spelling variants ("Kankanady" finds "Kankanadi"), fully offline.
4. **Recents:** the last 10 destinations and routes, plus pinned places ("Stay", "Work"), kept only on the phone.
5. **Routes:** browse every route by number, with its stop list, operator (private or KSRTC), rough frequency, departure times where known, and fare.
6. **Fares:** the fare range and the student concession for each trip option and route.
7. **Get-off alert:** during a trip, the phone vibrates and shows a notification one stop before you need to get off.
8. **Report:** a "this is wrong" button that sends the report to the report worker, which files it as a GitHub issue for the owner. Riders never need GitHub or email; offline, a report waits on the phone and goes when the phone is back online.

**Non-goals (do not build):** live bus positions or live arrival predictions, server-sent push notifications, ticketing, accounts, analytics beyond cookieless visit counts (Cloudflare Web Analytics, owner decision 2026-12-10), turn-by-turn walking directions, a backend of any kind except the report worker (owner decision 2026-12-09: a small backend for crowdsourced reports is allowed; see Report worker). No real-time feed of Mangalore city buses is public, so the app shows scheduled departure times where a timetable exists and frequency ("about every 10 min") everywhere else, never a predicted arrival.

## Hard constraints

These are pass/fail. If a feature breaks one, cut the feature.

| Constraint | Target | How to check |
|---|---|---|
| App shell (HTML + CSS + JS, gzipped) | ≤ 60 KB | vite build report; CI fails above budget |
| Route + stop data (gzipped) | ≤ 100 KB | size of network.json.gz |
| Map module (MapLibre + pmtiles), gzipped | loaded lazily, never in the shell | network tab on first paint |
| Offline map file | ≤ 10 MB | size of mangalore.pmtiles |
| First usable screen on a slow 3G, low-end Android | ≤ 3 s | Lighthouse mobile, Moto G Power profile |
| Works without the map | yes | block WebGL or the map file; Nearby, Plan, Routes still work as lists |
| Offline after first visit | 100% of features | airplane mode, reload, use every screen |
| Browsers | Android Chrome 80+, iOS Safari 15+, Samsung Internet, Firefox Android | build target es2019, no top-level await |
| Languages | English, ಕನ್ನಡ (Kannada), हिन्दी (Hindi) | switch in settings, default from navigator.language |

**Lightweight rules**

- Preact, no UI component library, no CSS framework, no icon font. About 10 inline SVG icons from Material Symbols.
- System font stack only. Kannada and Devanagari render with the phone's own fonts; do not ship web fonts.
- The map is an enhancement: a "Show map" toggle loads it. Every answer must be readable as a list first, because old phones without WebGL are common.

**Localisation rules**

- UI strings live in src/i18n/{en,kn,hi}.json, flat keys, no runtime i18n library (a 20-line t() helper is enough).
- Stop and route names: use OSM name:kn / name:hi when the matched OSM stop has them, else show the English name. Never machine-translate stop names, because a wrong name sends people to the wrong place.
- Numbers and distances are formatted with Intl.NumberFormat for the chosen locale. Distances in metres under 1 km, else km with one decimal.
- Have a Kannada speaker review kn.json before sharing the link widely; mark it "needs review" in the README until then.

## Screens and design (Material You / Material 3)

The app follows Material 3, implemented by hand with CSS custom properties. Do not pull in @material/web or MUI: they would blow the 60 KB budget.

> **Superseded (owner, 2026-12-08):** the theme below is replaced by `docs/DESIGN.md` (Kannada-flag yellow route plates, ink chrome, yellow header field). Layout, screens, states and hard constraints in this spec still apply.

**Theme**

- **Character: Material 3 structure, Mangalore materials.** The seed colour is Mangalore tile terracotta #B4532A (the red clay roof tiles the city is known for). Laterite stone and coastal teal come in as the M3 tertiary colour, so the generated palette feels like red roofs, laterite walls and the Arabian Sea.
- Generate the M3 colour scheme at build time with @material/material-color-utilities (devDependency only) from that seed, overriding the tertiary source with teal #00696D. Emit light and dark token sets into src/styles/tokens.css as --md-sys-color-* variables; switch with prefers-color-scheme.
- One motif only: a thin repeating SVG of the overlapping arcs of a Mangalore tile roof, as the bottom edge of the top app bar and as the empty-state illustration. Inline SVG, under 1 KB, drawn in --md-sys-color-primary at low opacity. No photos, no textures, no gradients: they cost bytes and hurt readability.
- Use tonal surfaces for depth (surface, surface-container-low, surface-container, surface-container-high), not shadows.
- Shape: 8 px small, 12 px medium (cards), 16 px large (sheets), 28 px extra-large (search bar), full for chips and FAB.
- Type: M3 type scale on the system stack. Headline small 24/32, title medium 16/24 weight 500, body large 16/24, label large 14/20 weight 500. Never below 14 px.
- Touch targets at least 48 × 48 px. Contrast at least 4.5:1 (the generated M3 pairs already meet this; keep text on its on-* pair). Check the terracotta primary in dark mode specifically.
- Motion: only standard M3 easing on sheet open/close, 200 ms; honour prefers-reduced-motion.

**Layout:** one column on phones, up to 720 px centred on tablets; desktops (≥ 1024 px) use a left rail and list/detail panes (owner decision 2026-12-08, `docs/DESIGN.md` Wide screens). On phones and tablets a bottom **navigation bar** with three destinations: Nearby, Plan, Routes. Settings sits behind an icon in the top app bar.

| Screen | M3 components | What it shows |
|---|---|---|
| Nearby (home) | Top app bar with search bar, "Locate me" FAB, cards | Search bar on top (tap opens live search). Under it, pinned places and recents as chips, then the 3 nearest stops as cards: stop name, distance, walking minutes, route-number chips. If location is denied, the search bar does the job. Location is asked for only on a tap, never on open (owner decision 2026-12-08): until it is allowed, a card says why ("Find stops near you", used on this phone only) with a "Use my location" button, and the last known stops if any; once allowed, later visits find you without a tap. After a denial the card stays: "Location is off for this site", how to turn it on for the user's platform, "Try again", and search; it turns into nearby stops on its own once location is allowed. A card with more than 8 routes ends its plate row with "All N buses": on a wide layout it opens the stop beside the list; on a phone, which has no stop screen, it expands the row in place (see #148; owner to confirm). |
| Live search | Full-screen M3 search view | Results update on every keystroke, grouped: Recent, Stops, Places, Routes. Matches in all three languages and known spelling variants. Tapping a stop or place goes to Plan with it as "To"; tapping a route opens it. |
| Plan | Search bar, cards | "From" defaults to my location once location is allowed; until then it is empty, with "My location" in its picker (owner decision 2026-12-08). "To" uses live search. Up to 3 trip cards: walk to stop → bus number chip → get off at stop → (change bus) → walk. Each card shows transfers, total walking, next departures or frequency, fare and student fare. A "Start trip" button turns on the get-off alert. |
| Trip in progress | Full-screen map with a bottom sheet (#78); a card and progress list when the map cannot load | Stops passed, next stop, "Get off at X" in large type. Keeps the screen on (Wake Lock). Vibrates and notifies one stop before. "End trip" button. |
| Routes | Search bar, list | All routes, searchable by number or place. Each row: number, from → to, a KSRTC badge on KSRTC routes only (the operator filter covers the rest), and "via <stop>" when two routes share both ends (#136). |
| Route detail | Top app bar with back, list | Ordered stop list, frequency, departure times if known, fare, operator, "Wrong bus?" and "Doesn't run anymore" text buttons. |
| Map (optional) | Bottom sheet over full-screen map | Opened from any card. Shows my location, the stops in the answer and the route line. Lazy-loaded. |
| Settings | List with radio buttons | Language, theme (system/light/dark), buses to show (all/private/KSRTC), pinned places, "Clear recents", data date and app version, offline map status, attribution and licences. |

**Empty and error states** (each must exist, as one line of text plus one action):

- Location off or denied: "Location is off. Search for a stop instead, or allow location in your browser settings."
- No stop within 1.5 km: "No bus stop nearby. Nearest is X, 2.3 km away."
- No route found: "No bus goes between these two places, even with changes. Try a nearby landmark."
- No bus of the chosen operator: "No KSRTC bus goes there. Private buses do: N ways." plus Show all buses.
- Offline before first full cache: "Open once with internet to save the app for offline use."

## Data pipeline

Data quality is the whole product. A Node script (scripts/build-data.ts, run with tsx) merges the sources below into one public/data/network.json. It runs locally and in a monthly GitHub Action; the app never fetches anything else at runtime.

**Sources**

| Source | Gives | Use as | Licence |
|---|---|---|---|
| [Wikipedia: Mangaluru City Bus routes](https://en.wikipedia.org/wiki/Mangalore_City_Bus_routes) | Current route number, start, end, old number, frequency, via points | Source of truth for numbers and frequency | CC BY-SA 4.0: attribute, share data alike |
| [mrkushalsm/Mangalore-Bus-Routes](https://github.com/mrkushalsm/Mangalore-Bus-Routes) public/data/bus-data.csv | 179 routes: id,busNumber,description,stops (stops ;-separated, no coordinates) | Ordered stop sequences | MIT |
| OpenStreetMap via Overpass API | highway=bus_stop, public_transport=platform, amenity=bus_station, plus place=* and named landmarks in the bbox | Stop coordinates, name:kn/name:hi, landmark search | ODbL: attribute, share data alike |
| [KSRTC Mangaluru bus stand timetable](https://ksrtc.karnataka.gov.in/storage/pdf-files/Time%20Table/Mangaluru.pdf) (official PDF, from KSRTC's [bus station wise services](https://ksrtc.karnataka.gov.in/new-page/Bus%20station%20wise%20services/en)) | 542 scheduled departures a day from the KSRTC (Bejai) stand: From, To, Service Class, Via Place, Departure Time; mostly inter-city, with a suburban layer such as Mudipu via Thokkottu | Departure times for KSRTC routes through the stand | Public PDF on ksrtc.karnataka.gov.in, credited. Switched on by `ksrtcTimetable.permitted` in data/manual/sources.json (#142, #176). Credit: "Timings: KSRTC (ksrtc.karnataka.gov.in)" |
| data/manual/timings.json (hand-collected) | Private-bus departure times from the timing boards and time-keepers at the service bus stand and other terminals | Departure times for private routes | ODbL (same as output) |
| data/manual/fares.json (hand-maintained) | Fare rules per operator: minimum fare, stage fares where collected, student concession | Fare display | ODbL (same as output) |
| data/manual/*.json (others, in repo) | Aliases, coordinate overrides, KSRTC city routes, corrections, boarding points | Wins over every other source | ODbL (same as output) |

[mangaloretaxi.com city routes](https://mangaloretaxi.com/travel-plus/buses/mangalore-city-bus-routes/) is for manual cross-checks only; do not scrape it.

**Merge rules, in order**

1. Snapshot raw inputs into data/raw/ (Wikipedia page HTML, the CSV, Overpass JSON) with the fetch date. Builds read only from data/raw/, so they are reproducible.
2. Parse the Wikipedia table into routes. Its numbers are current; the CSV's numbers look like the pre-renumbering set (its "1A State Bank – Tannirbhavi" matches a 2013 list).
3. Join CSV stop sequences onto Wikipedia routes by csv.busNumber == wiki.oldNumber, then confirm the endpoints roughly match (fuzzy name match on first and last stop). Unconfirmed joins go to the report, not the output.
4. CSV routes with no Wikipedia match: keep them with numberConfidence: "old" and show them as unconfirmed (see Unconfirmed routes).
5. Add KSRTC city routes from data/manual/ksrtc.json (empty at first; filled by hand from news and from what you see on the street).
6. Apply data/manual/corrections.json last. Then add the boarding points in data/manual/boarding.json to their stops (see Boarding points).
7. Assume every route also runs in reverse unless oneWay: true is set manually.
8. Since April 2023 all city buses start from the service bus stand, not the State Bank city stand. Map the stop name "State Bank" to the service bus stand's coordinates.

**Unconfirmed routes** (#305): a route with numberConfidence "old" comes only from old lists (Wikipedia, the old CSV, the blog), with no current source (MangaluruBus, KSRTC) and no correction. An `addRoute`, `renumber` or `replaceStops` in corrections.json, which is what riders and the boards at the bus stands tell us, marks it "current". The app never deletes them (the owner removes routes with `discontinue`) but never passes them off as running:

- Routes list: confirmed routes first; unconfirmed ones in their own searchable section at the end, "Unconfirmed: from old lists", with one line saying they may no longer run.
- Route screen: a banner at the top, "Unconfirmed: from old lists. This bus may no longer run.", holding "Wrong bus?" and "Doesn't run anymore".
- Stop screen and Nearby card: unconfirmed plates after the confirmed ones, as outline plates read out as "Bus N, unconfirmed"; a direction only unconfirmed routes take comes after the confirmed directions. "All N buses" counts confirmed routes only; when every confirmed plate already shows, the fold reads "+N unconfirmed".
- Plan: trips on unconfirmed routes are offered only when no trip on confirmed routes exists, walking included, under a heading saying so.

**Stop matching (name → coordinates)**

1. Normalise names: lowercase, strip punctuation and the words "bus stop", "stand", "circle", "junction"; apply data/manual/aliases.json (for example urva stores → urwa store, thannirbavi → tannirbhavi, kankanady → kankanadi).
2. Exact match against normalised OSM stop names, then fuzzy (Jaro-Winkler ≥ 0.92), then OSM landmark and place names.
3. Same name, several OSM nodes (both sides of a road): keep the centroid if they are within 150 m, else flag.
4. data/manual/stops.json overrides everything: { "name": "Urwa Store", "lat": …, "lon": … }.
5. The build writes data/report.md: unmatched stop names (with how many routes use each), ambiguous matches, unconfirmed route joins. Fix the top of that list by hand first; it is ordered by impact.

Overpass bbox (`BBOX` in scripts/fetch-raw.ts, also used for the offline map): south 12.70, west 74.78, north 13.15, east 75.10 (Talapady to Mulki, coast to Bajpe and Vamanjoor).

**Output schema** (network.json, also precached gzipped):

```ts
type Network = {
  version: string;          // e.g. "2026-12-08"
  sources: { name: string; url: string; licence: string; fetched: string }[];
  stops: {
    id: string;             // slug of name.en, e.g. "urwa-store"; stops on a route claim theirs before stops only corrections use; see Id history
    name: { en: string; kn?: string; hi?: string };
    lat: number; lon: number;
    aliases: string[];
    approx?: true;          // placed at the area or landmark it is named after, not on a known bus stop
    points?: {              // where buses stop, when that differs by direction or route; see Boarding points
      lat: number; lon: number;
      routes?: string[];    // route ids that stop here
      toward?: string;      // the next stop's id in the direction of travel
      source: string;       // the rider report or survey it came from
    }[];
  }[];
  routes: {
    id: string;             // slug of the number ("45c"); of number + from + to for every route that shares its number ("45c-state-bank-kaikamba"); -2, -3 by stop sequence for the rest, after those that keep theirs (see Id history); given after corrections.json, so added and renumbered routes follow it too
    number: string;         // current number, e.g. "37A"
    numberConfidence: "current" | "old";
    operator: "private" | "ksrtc";
    from: string; to: string;   // stop ids
    stopIds: string[];          // ordered
    headwayMin?: number;        // 10, 30, 60, 120; absent when "irregular"
    headwayText: string;        // as published: "Every 30 mins", "Irregular"
    departures?: {              // only where a timetable exists
      fromStopId: string;
      times: string[];          // "06:40", local time, sorted
      days: "daily" | "weekdays" | "sundays";
      source: string; checked: string;  // where it came from, date verified
    }[];
    oneWay: boolean;
    shape?: string;             // encoded polyline, optional, hand-traced later
  }[];
  fares: {
    operator: "private" | "ksrtc";
    minimumInr: number;
    stages?: { upToStops: number; inr: number }[];  // only if collected
    studentDiscountPct?: number;  // e.g. 60
    studentNote: string;          // e.g. "with student card"
    source: string; checked: string;
  }[];
  places: {
    id: string;             // slug of the name, e.g. "kadri-park"; -2, -3 from south to north for namesakes more than 150 m apart; see Id history
    name: string; lat: number; lon: number; nearStopIds: string[];
  }[];
  moved: Record<"stop" | "place" | "route", Record<string, string>>;  // old id → current id, see Id history
  searchIndex: unknown;       // prebuilt at build time, see Live search
};
```

**Id history:** ids end up in links, pins, recents and a saved trip, so a refresh must not break them. A stop or place keeps the id of the nearest one in the committed network.json within 800 m under the same slug, stops on a route first. A route keeps the id of a committed route it still runs (the same ends and 70% of its stops in order, likest first) while that id is still its number, or number + ends, with or without a -2, -3. So a new namesake takes a free -2, -3 suffix, never an id in use. The build compares its output with the committed network.json and appends every stop, place or route id that changed (old → new) to data/manual/id-history.json, which never loses an entry. A gone stop or place moved to the nearest new one within 800 m that shares one of its names; a gone route to the route with its number and ends, else to its renumbering (the same ends and 70% of its stops in order). network.json ships the history as `moved`, each old id resolved to the id in use now, and the app looks every id it reads up through it. corrections.json and timings.json may use an old id; the build resolves them the same way. Each correction names a route by its id after the corrections above it; timings apply after all corrections.

**Boarding points (#183):** one stop name is one map point, but at a big junction buses stop on the side of the road they are heading for, and some routes stop apart from the rest. data/manual/boarding.json (empty at first) lists those places, one entry per point, filled from rider reports and surveys, never invented. An entry looks like this (an example, not data):

```jsonc
[
  // Kankanady, the side for buses toward Falnir; a second entry with "toward": "pumpwell" gives the other side.
  { "stopId": "kankanady", "lat": 12.87012, "lon": 74.85904, "toward": "falnir", "source": "#123 rider report" }
]
```

`stopId`, `toward` and `routes` are ids from network.json; old ids follow the Id history. The build stops on a stop it does not have, and validation on a point with no source, more than 300 m from its stop, or toward a stop or for a route the network lacks. For a bus on a route heading for a next stop, the app takes the point that lists the route and that `toward`, then one with that `toward` that lists no routes, then one that lists the route and names no other direction, then the stop's own point. `npm run data:crowd` turns stop marks into points: 2+ riders within 25 m, at least one of them sent from the stop (`source` gps); a spot marked only by map picks, or by one rider, is listed as a candidate for the owner to check. Plan's walks, the walking-directions link, the Trip map's board and exit markers and the get-off alert use it; stop lists, search and Nearby keep the stop's own point and name.

**Far stop marks (#319):** when the rider's fix is more than 400 m (`FAR_M`, `src/routing/geo.ts`) from the chosen stop, the mark sheet shows the distance ("<stop> is 650 m from you.") in place of the send button, offers "Mark <nearby stop> instead" for the nearest stop within 400 m (on the picked bus, or any stop when none is picked), and keeps "<stop> is here: send anyway" as a text button. In `npm run data:crowd`, far marks for the same stop from 2+ riders within 25 m (`CLUSTER_M`) of each other go to a "Stop may be in the wrong place: check" table in data/report.md, with the median spot, the riders and the distance from the stop, for the owner to move the stop if they are right. They never become boarding points. A single rider's far marks, and marks for a stop the network lacks, stay under "Far marks".

**Monthly refresh:** a GitHub Action on the 1st of each month re-fetches data/raw/, rebuilds, and opens a pull request with the diff and the new report.md. It never deploys by itself, because a changed route list needs a human look. Merging the PR deploys.

**Timings**

- Timetables do exist, but in different places. KSRTC publishes its scheduled departures as a PDF per bus stand: 542 a day from the Mangaluru stand, starting with a Mudipu bus via Thokkottu at 05:00. Private buses run on permitted timings kept by time-keepers and timing boards at the terminals, not published online.
- So: import KSRTC departures from the official PDF once KSRTC permits it, and collect private timings by hand. Photograph the timing boards at the service bus stand, Kankanadi and Surathkal, and enter them into data/manual/timings.json with the date checked.
- KSRTC import (#142): with `ksrtcTimetable.permitted` true in data/manual/sources.json, `npm run data:fetch:ksrtc` snapshots the PDF as `pdftotext -layout` text into data/raw/ksrtc/ (needs poppler-utils), dated by the PDF's own export date, which becomes `checked`. The build matches each row to the one KSRTC route through the stand that ends at its destination and stops at its via places (the PDF has no route numbers) and adds those times, `days: "daily"`, boarding at the stand. Rows that fit no route, or several, go to data/report.md. Where timings.json times the same route from the same stop, each entry there dated before the timetable is dropped, the timetable is dropped when none is, and the report lists every dropped entry. While the flag is false nothing fetches the PDF, the build never reads it, and network.json is unchanged; the PDF and its text are never committed before then.
- In the UI: show "Next: 10:40, 10:55" when departures exist, otherwise the frequency. Mark any timing older than 6 months as "may have changed".

**Fares**

Fares go into data/manual/fares.json, entered by hand and dated, because none is published as a table. Starting facts, to verify with a conductor:

- Private buses (DKBOA): fares rose on 13 June 2026 by ₹1 for tickets of ₹12–20 and ₹2 above ₹20, so the minimum is about ₹13. Students keep a 60% concession with the student card. [Daijiworld, Jun 2026](https://daijiworld.com/news/newsDisplay?newsID=1317007)
- KSRTC in Mangaluru: the minimum fare rose from ₹10 to ₹15 in November 2026. [Daijiworld, Nov 2026](https://daijiworld.com/news/newsDisplay?newsID=1336431)
- Until stage fares are collected, show "from ₹X" per operator and the student line; never show an exact trip fare that was not collected. Once a conductor's stage table is entered, compute the trip fare from stops ridden.

## Routing

Routing runs entirely in the browser, in a Web Worker so the UI never freezes. With about 180 routes and a few hundred stops, a simple transfer search answers in well under 50 ms; do not port RAPTOR or OpenTripPlanner.

**Steps**

1. **Candidate stops.** Origin: stops within 800 m of the GPS fix (widen to 1.5 km if none). Destination: stops within 800 m of the chosen place. When an end is a stop: the stop itself and the stops within 300 m of it, with the walk counted (owner decision 2026-12-08). Distance = haversine × 1.3 as a walking estimate.
2. **Direct trips.** For each route that visits an origin stop and later a destination stop (or earlier, when the route is two-way), record board stop, alight stop, stops ridden. Drop any ride whose ridden distance (haversine between consecutive stops) is more than 2.5 × the straight line from board to alight stop: a loop or a wrong-way ride (owner decision 2026-12-08). This applies to every ride in steps 2–4.
3. **One change.** Index stopId → routeIds. For route A from the origin and route B to the destination, any shared stop is a transfer point. Also allow a walk of up to 300 m between two different stops as a transfer.
4. **Two changes.** Only if steps 2 and 3 found nothing, search one more level. Cap total candidates at 500.
5. **Score each trip** in rough minutes, lower is better:
    - walking: metres ÷ 75
    - riding: stops ridden × 2.5, or the ridden distance at 18 km/h if that is longer (owner decision 2026-12-08)
    - waiting: half the headway of each bus taken (headwayMin / 2, or 20 when irregular or unknown)
    - each change of bus: + 10

    For ranking only, never shown, riders would rather board where they stand (issue 256): the walk to the first stop counts double (FIRST_WALK_WEIGHT 2), plus 1 min for each origin stop nearer than the one boarded at (STOP_PASSED_MIN 1).

6. **Return the top 3**, with no two using the same sequence of route numbers, ranked by score plus 10 per change: a trip with a change only goes above one without when it saves more than 10 min, and a tie goes to the trip with fewer changes (owner decision on #76). Options that board at the same stop and get off the first bus at the same stop collapse to the best of them. The best trip from the nearest origin stop is always among the 3 when it ranks within 10 min of the best (NEAREST_STOP_WITHIN_MIN 10; issue 256). Show the score only as words ("about 35 min") with a note that it is an estimate.
7. **Walking** (owner decision 2026-12-08). When the direct walk from start to destination is 2 km or less, it is an option too: one walk leg, scored metres ÷ 75, always among the 3 shown. Drop every bus trip that does not score better than walking, or that walks as far. A walk of 10 min or less goes first unless a bus ranks more than 5 min better. Its card says "Walk" with the minutes and distance: no plate, no fare, no "Start trip".

Stop counts and straight lines between stops are a stand-in for ride time because there are no timetables. When routes get traced shapes later, switch the ridden distance to shape length ÷ 15 km/h.

## Stack, offline caching and repo layout

**Stack (decided, do not swap):** Vite + Preact + TypeScript, plain CSS with M3 tokens, vite-plugin-pwa (Workbox), MapLibre GL JS + pmtiles (lazy chunk), deployed as static files to GitHub Pages. No other runtime dependencies without a size check.

**Offline caching**

- Precache (on first visit): app shell, network.json, i18n files, icons, manifest. This is everything needed for Nearby, Plan and Routes.
- Map assets (map chunk, mangalore.pmtiles, style JSON, glyphs, sprites) download in the background right after the first visit when on Wi-Fi or when the user taps "Download offline map" in Settings. Show progress and size.
- **PMTiles gotcha:** MapLibre reads .pmtiles with HTTP Range requests. Cache the full file once and serve ranges from it with Workbox's RangeRequestsPlugin (workbox-range-requests). Test this in airplane mode; it is the most likely thing to break.
- Make the map file with the pmtiles CLI: pmtiles extract https://build.protomaps.com/<YYYYMMDD>.pmtiles public/map/mangalore.pmtiles --bbox=74.78,12.70,75.10,13.15 --maxzoom=15, using a current build date from maps.protomaps.com/builds. Lower maxzoom to 14 if the file exceeds 10 MB.
- Self-host the Protomaps style, sprites and only the Latin glyph ranges from protomaps/basemaps-assets. Map labels stay English; the app's lists carry the localised names.
- New data or app version: check for one when the app opens and when it comes back to the foreground (at most every 30 minutes). With no trip active, apply it without asking at the next safe moment: right away if the app was just opened or brought back (no input in the first 3 s, no text field focused or filled), otherwise the next time the page is hidden. The reload keeps the current screen. During a trip, never reload on its own: show a snackbar "Updated, tap to reload", and apply it once the trip has ended and the page is hidden.
- iOS Safari may clear a site's storage after about a week without a visit unless the app is on the home screen. Show a one-time M3 banner on iOS: "To keep it working offline, tap Share, then Add to Home Screen." with an inline Share icon.
- Call navigator.storage.persist() after the first successful plan.

**Location:** navigator.geolocation.watchPosition with enableHighAccuracy: true only while Nearby or Plan is visible; stop watching otherwise to save battery. GPS works without mobile data; the first fix may take 10 to 30 s, so show "Finding you…" with the last known position if there is one.

**Live search:** build the index at build time into network.json (normalised names in all three languages, aliases, route numbers, plus character trigrams for typo tolerance). At runtime: prefix match first, then trigram overlap, ranked by exact > prefix > fuzzy, then by distance from the user when location is known. Debounce 80 ms, show results from the first character, cap at 20. Hand-roll it (about 100 lines); no search library.

**Recents and pinned places:** localStorage key mb:v1:recents (last 10 destinations and routes, newest first, de-duplicated) and mb:v1:pinned (up to 5 named places). Wrap every read and write in try/catch; the app must work if storage is blocked. Nothing leaves the phone.

**Get-off alert (no server, no push):** server-sent Web Push is out of scope: there is no live event to push, it would need a backend, and iOS allows it only for home-screen apps. Instead, while a trip is active and the app is open: keep the screen on with the Wake Lock API, watch position, and when the user is within 300 m of the stop before their alighting stop, vibrate and call registration.showNotification() from the service worker. Ask for notification permission only when the user taps "Start trip". Say plainly in the UI that the alert needs the app open and the screen on, because browsers pause location in the background.

**Repo layout**

```
mangalore-bus/
  data/
    raw/                # dated snapshots, committed
    manual/             # aliases.json, stops.json, ksrtc.json, corrections.json
    report.md           # generated: unmatched stops, weak joins
  scripts/
    build-data.ts       # raw + manual → public/data/network.json
    fetch-raw.ts        # Wikipedia, CSV, Overpass → data/raw/
    gen-tokens.ts       # seed colour → src/styles/tokens.css
  public/
    data/network.json
    map/                # mangalore.pmtiles, style.json, glyphs/, sprites/
    icons/              # PWA icons, maskable
  src/
    app.tsx  router.ts  # 3 tabs + route detail + settings
    screens/            # Nearby, Plan, Routes, RouteDetail, Settings
    map/                # lazy MapView
    routing/            # worker.ts, search.ts, score.ts
    i18n/               # en.json kn.json hi.json t.ts
    styles/             # tokens.css base.css components.css
  .github/workflows/    # deploy.yml, monthly-data.yml
  LICENSE (MIT, code)   DATA_LICENSE.md (ODbL + CC BY-SA notes)
```

Attribution shown in Settings and on the map: "© OpenStreetMap contributors", "Route data: MangaluruBus (mangaluru-bus.in), Wikipedia contributors (CC BY-SA 4.0), Mangalore-Bus-Routes (MIT)" with a link to https://mangaluru-bus.in/, "Map: Protomaps".

## Report worker

The app's only backend: a Cloudflare Worker with a D1 database in `worker/`, deployed from CI (`.github/workflows/worker.yml`). It takes rider reports without a GitHub account.

- `POST /reports`: JSON `{ kind: "stop-mark" | "problem", appVersion, lat?, lon?, accuracy?, stopId?, route?, toward?, text?, source?, clientId }`. A stop mark needs `lat`/`lon` inside Mangaluru (lat 12.6–13.2, lon 74.7–75.2); a problem report may leave them out. `text` is at most 1000 characters. `source` is `"gps"` (sent from the stop, the default) or `"map"` (a spot picked on the map, #244), on stop marks only; a problem report with a `source` is invalid. Answers 201 `{ id }`, 400 for an invalid report, 429 past the rate limit.
- Rate limits: 30 reports an hour per `clientId` (a random id the app makes and keeps on the phone), and a per-IP limit from Cloudflare's rate-limiting binding keyed by `CF-Connecting-IP`. The IP is never written to the database.
- `GET /reports?since=<iso>`: the reports as JSON for the import script, with `rider` and without `clientId`. Needs `Authorization: Bearer <ADMIN_TOKEN>` (a Worker secret); 401 otherwise.
- Served at `https://api.mangalorebus.in`, a Cloudflare custom domain.
- CORS: only `https://mangalorebus.in`, `https://www.mangalorebus.in`, `http://localhost:5173` and the comma-separated `APP_ORIGINS` var.
- Stored: one `reports` table (`worker/schema.sql`) with id, created_at, the fields above, `rider` and `status` (`new` | `accepted` | `rejected`). No IP, no account, no personal data. A rider's location is stored only when they send a report themselves.
- Retention: a daily cron clears `clientId` from reports older than a day (it is only needed for the hourly limit) and deletes reports older than 180 days.
- Rider key (#194): `rider` is HMAC-SHA256 of `clientId` keyed by `RIDER_SALT` (a Worker secret), hex, first 16 characters. It is a one-way keyed hash: it can't be reversed to the phone's id, and it is used only to count how many different riders agree on a spot (#186). It is kept as long as the report. Without `RIDER_SALT` the Worker answers every `POST /reports` with 503 and stores nothing. A `reports` table made before #194 needs `ALTER TABLE reports ADD COLUMN rider TEXT` run once by hand; `CREATE TABLE IF NOT EXISTS` won't add it.
- GitHub issues (#226): after a `problem` report is stored, the Worker opens an issue for it in `GITHUB_REPO` (a var, `2002Bishwajeet/mangalore-bus`) through the GitHub REST API with `GITHUB_TOKEN` (a Worker secret: a fine-grained token with Issues read/write on that repo only). It runs in `ctx.waitUntil`, so the rider gets the 201 first. The issue is public, so it carries only: title `Rider report: <stop or route> — <first 60 characters of the text's first paragraph>` (the app sends the route id and puts the rider's words first, then the trip and data version it showed); the stop's name, id, its own coordinates from the app's `network.json` and a link to it in the app; the route and direction; the text in a code block; the app version; the date; the report id. Never the rider's location, accuracy, `clientId` or `rider`. Anything that looks like a phone number or email address is replaced with `[removed]` and the issue says "Contact details removed". Label `rider-report`, created if the repo lacks it. The issue number is stored on the report (`issue`).
- "No longer runs" reports (#304): a `problem` report with `route` set and text starting `[no longer runs]` does not get an issue of its own. Each route has one issue, titled `Route {number} reported as no longer running` and labelled `rider-report` and `data`. Its body gives the number of distinct riders who reported it and the `discontinue` correction line for `data/manual/corrections.json`, and is rewritten with the new count on every repeat. Later reports on the route become comments on it, and a closed issue is reopened. A report that arrives while another report on the same route is still being filed waits for the daily cron.
- At most 20 issues a day (UTC); a report past that goes into the digest. When GitHub fails, the report is kept and the daily cron tries again, at most 3 attempts in all (`issue_tries`; `filed_at` is when its own issue was filed). Stop marks never get an issue of their own.
- Digest: the daily cron adds the new stop marks, a table per stop with the number of marks, distinct riders, the median position and the source (how many gps and map marks), and the problem reports past the cap to one "Rider stop marks" issue: it opens it the first time and comments on it after that. It skips reports already accepted or rejected, and takes whole rows only up to GitHub's comment size: rows it covers get that issue's number, and the rest wait for the next day. `npm run data:crowd` is still what applies the marks.
- Without `GITHUB_TOKEN` or `GITHUB_REPO` nothing goes to GitHub and reports are only stored. A table made before #226 needs `worker/migrations/0001_report_issue.sql` applied once (`npx wrangler d1 migrations apply DB --remote`, or `npx wrangler d1 execute DB --remote --file migrations/0001_report_issue.sql`), and one made before #244 needs `0002_stop_mark_source.sql` the same way.

## Build order

Ship something usable after step 4; the rest improves it.

1. **Data first.** fetch-raw.ts + build-data.ts + report.md. Stop here and show the report: how many stops matched, which did not.
2. **Hand-fix the top 30 unmatched stops** in data/manual/stops.json (pick coordinates on openstreetmap.org). Rebuild.
3. **Routing worker** with unit tests on fixture data (a 5-route toy network) and on the real network.json.
4. **Shell + Nearby + Plan + Routes as lists**, M3 tokens, i18n, PWA precache. Deploy. This is the MVP.
5. **Lazy map** with PMTiles, range-request caching and the "Download offline map" flow.
6. **Polish:** iOS home-screen banner, update snackbar, empty states, Kannada and Hindi review, monthly data Action.

## Testing

Testing has four layers, all run in CI on every pull request; a red layer blocks the merge.

| Layer | Tool | What it proves |
|---|---|---|
| Data validation | Vitest + a schema check in build-data.ts | Every route has ≥ 2 stops; every stop id resolves; coordinates fall inside the bbox; no two consecutive stops more than 5 km apart (catches wrong matches); every timing and fare has a source and a checked date; report.md has no unmatched stop used by more than 3 routes. |
| Unit | Vitest | Routing on a 5-route fixture network (direct, one change, two changes, walk transfer, no result); scoring order; search ranking and typo tolerance; t() falls back to English for a missing key; fare display rules. |
| End to end | Playwright, Chromium (Pixel 5) and WebKit (iPhone 13) | Fake GPS with context.setGeolocation, go offline with context.setOffline(true) after the first load, then run every golden trip through the real UI: Nearby shows the right stops, live search finds the destination, Plan shows the expected bus, the trip screen fires the get-off alert when the fake position moves near the stop. Also: recents survive a reload, language switch changes every string, app works with storage blocked. |
| Performance | Lighthouse CI + size-limit | The budgets in Hard constraints, on a throttled mobile profile. |

**Golden trips (****tests/golden-trips.json****):** the core of the testing. Each entry is a real journey, verified on the street, with origin coordinates, destination and the expected answer:

```json
{ "name": "State Bank to Katipalla", "from": [12.8679, 74.8389], "to": "katipalla-kaikamba",
  "expect": { "firstRoute": "37A", "changes": 0 }, "verified": "2026-12-10", "by": "field" }
```

Start with 10 trips covering the routes you actually use. The coordinates above are a placeholder near the service bus stand; replace them with the ones from your phone. Every bug report from the field becomes a new golden trip before it is fixed.

**Field test protocol:** for each real ride, open the app before leaving, note what it said (stop, bus, get-off point, fare), then what actually happened. Any mismatch becomes a GitHub issue with the label data or app, and a golden trip.

## Acceptance checks

- All four test layers green in CI.
- Lighthouse mobile: PWA installable, Performance ≥ 90, Accessibility ≥ 95.
- Shell ≤ 60 KB gz and data ≤ 100 KB gz, enforced in CI.
- Visit once online, switch to airplane mode, close the tab, reopen: Nearby, live search, Plan, Routes and recents all work.
- Same in airplane mode after "Download offline map": the map renders and pans with no network errors in the console.
- With WebGL disabled, every screen still answers as a list and the map toggle explains why it is off.
- Live search returns results from the first letter, finds "Kankanady" when typed "kankanadi", and answers within 50 ms on a low-end phone.
- Plan from State Bank to Katipalla Kaikamba returns a direct 45C first (MangaluruBus data; every 10 min).
- Plan between two stops on different routes returns a one-change trip naming the change stop.
- Trip cards show departure times where known, frequency otherwise, and "from ₹X" with the student line.
- Get-off alert fires one stop early in the Playwright test and on a real ride.
- Every route in network.json has all its stops matched to coordinates, or appears in report.md.
- Switching to ಕನ್ನಡ and हिन्दी changes every UI string; no English keys leak.
- Dark mode follows the system; the terracotta primary passes 4.5:1 contrast in both themes.
- Works on a real low-end Android (2 GB RAM) and an iPhone on iOS 15 or later.
- **Field test:** 10 golden trips verified on real buses in Mangalore, all passing.

## Sources

- [Mangaluru City Bus routes, Wikipedia](https://en.wikipedia.org/wiki/Mangalore_City_Bus_routes)
- [mrkushalsm/Mangalore-Bus-Routes on GitHub](https://github.com/mrkushalsm/Mangalore-Bus-Routes) and its [route CSV](https://raw.githubusercontent.com/mrkushalsm/Mangalore-Bus-Routes/master/public/data/bus-data.csv)
- [City buses move to the service bus stand, Udayavani, Apr 2023](https://www.udayavani.com/?p=1452518)
- [PMTiles for MapLibre GL, Protomaps docs](https://docs.protomaps.com/pmtiles/maplibre)
- [Basemap downloads and maxzoom, Protomaps docs](https://docs.protomaps.com/basemaps/downloads)

