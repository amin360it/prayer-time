# `SCRIPTS/` — build tools, tests, audit and probes

All development tooling lives here. Nothing in this folder is loaded by the app at runtime.
Run commands from the project root (`prayer-time/`), for example:

```bash
node SCRIPTS/tools/verify-assets.js
node SCRIPTS/tests/salah-test-a.js
```

Node **22+** is required (global `fetch` and `WebSocket`). Browser scripts launch headless Chrome
via CDP; Chrome defaults to `C:/Program Files/Google/Chrome/Application/chrome.exe` and can be
overridden with the `CHROME_PATH` environment variable. Shared paths/constants live in
`lib/paths.js`; the Node copy of Adhan used by reference checks is `lib/adhan.umd.min.js`.

## Directory map

```
SCRIPTS/
  lib/            paths.js (project/APP_URL/Chrome/output dirs) + adhan.umd.min.js reference build
  src/i18n/       Translation source: en.json (286 keys), <lang>.json (30 locales),
                  languages.json (metadata: code/native/english/locale/gtx/rtl),
                  overrides.json (manual corrections re-applied on every build)
  tools/          Build, asset vendoring and verification scripts
  tests/          Browser suites (CDP) and reference calculation checks
  audit/          Responsive layout audit + screenshots
  probes/         Focused diagnostic probes (i18n/hero/RTL, tabs, 30-day table)
  archive/        Historical scripts/snapshots kept for reference only (see archive/README.md)
  output/         Generated artifacts: logs/, screenshots/, country/i18n review text files
  .profiles/      Ephemeral Chrome profile directories created by browser scripts (git-ignored; auto-removed on script exit and by build.bat)
```

## Tools (`SCRIPTS/tools/`)

| Script | Network? | Purpose |
| --- | --- | --- |
| `build-i18n.js` | only with `--auto`/`--refresh` | Builds `assets/js/i18n.js` from `src/i18n/*.json`, re-applying `overrides.json` and validating `{placeholders}`; updates the `js/i18n.js` entry in `assets/manifest.json`. Prints total English fallbacks (expected `0`). |
| `build-app.js` | no | Recreates generated `app/` as `index.html` + `assets/` copy + `manifest.webmanifest` + `sw.js` (relative paths preserved). Never hand-edit `app/`. |
| `verify-assets.js` | no | Offline integrity checks: manifest coverage + bytes/SHA-256, local `index.html` references/CSS URLs exist, no CDN/remote static hosts, only allowed runtime API URLs, `fonts.css` has 30 Noto blocks / 7 families with all 30 woff2 files, root manifest + service worker exist; currently **106 checks**. |
| `build-countries.js` | yes | Regenerates `output/countries.txt` (pipe rows `code|name|capital|lat|lng|tz|method|lang`) from restcountries + tz-lookup. Its output is pasted into the embedded `COUNTRY_DATA` block in `index.html`. |
| `fetch-assets.js` | yes | Re-vendors third-party JS libraries, the 7 Noto families (30 woff2 files), OFL/library licenses and rewritten `fonts.css`, then rewrites `assets/manifest.json` (image SVGs are kept as extracted; stale old font files are not auto-pruned). |

`build-i18n.js` flags:

```bash
node SCRIPTS/tools/build-i18n.js                     # rebuild from locale files (no network)
node SCRIPTS/tools/build-i18n.js --auto              # machine-translate missing keys (Google endpoint, build-time)
node SCRIPTS/tools/build-i18n.js --auto --fix-placeholders
node SCRIPTS/tools/build-i18n.js --refresh           # re-translate all non-English locales (keeps overrides.json)
```

Windows one-shot build: `build.bat` runs `build-i18n.js` → `build-app.js` → `verify-assets.js` and
removes `SCRIPTS/.profiles/` on both success and failure. `lib/paths.js` tracks each process's
profile directory, registers a `process.on('exit')` cleanup that removes only its own directory and
then the empty `.profiles/` folder (safe when scripts run in parallel), and exports
`stopChrome(chrome)` (taskkill `/T /F` on Windows, SIGKILL elsewhere), which all browser
suites/audit/probes use on shutdown so Chrome no longer holds profile files locked.

## Tests (`SCRIPTS/tests/`)

Browser suites spawn their own headless Chrome, open `index.html` from `file://` and drive it over
CDP. Output is plain text (`PASS`/`FAIL` lines + final result); capture it to a log if desired
(PowerShell `*>` writes UTF-16, so read logs with `Get-Content`).

| Script | What it covers |
| --- | --- |
| `salah-test-a.js` | **8 sections, 128 checks** — initial load/auto-location/timing; all 24 methods in browser; time simulation (boundaries, rollover, high latitude, Ramadan); custom settings persistence; corrupt/blocked storage resilience; multi-tab `storage` sync; **hero accuracy** (pre-Fajr Isha→Fajr, Fajr, sunrise→Dhuhr gap showing active Sunrise and Duha windows, exact Dhuhr, Maghrib, 23:00 Isha, 05:00 at 98%) with getters + DOM; **tabs/hero** (tablist below hero in prayer-times section, default `Today`, Now/Next summary pills + one combined chronological Other + 5-prayer strip at top of hero with Now/Next badges, no background moon, semantic Today table `Islamic Period | Prayer | Starts | Ends` with Awwabin, period mapping, references/notes, animated live (`currentPulseRow`/`currentSheenRow`) + next (`nextPulseRow`/`nextSheenRow`) row highlights and live progress bar, Now/Next badges matching current/next items, 30-day table); **i18n/countries/RTL** (30 languages, 197 countries, `setCountry('BD')` keeps English/LTR then explicit `bn` with tabs `আজ`/`30 দিন`, `setCountry('SA')` keeps Bengali then explicit Arabic, `ur` switch keeps country, reset preservation, RTL mobile 390 px drawer/select/sticky column); **light/dark mode** (toggle, `html.light`, meta theme-color, persistence, reload restore) and zero runtime errors. |
| `salah-test-b.js` | **14 sections, 94 checks** — baseline Makkah; live city search UI/chooseCity (section 1, live Open-Meteo); search race/short-query handling (mocked fetch); invalid manual coordinates; manual Dhaka coords + reload (live timezone lookup); mocked GPS success with live reverse geocode; denied GPS → mocked IP fallback; `ipLocate` validation/secondary provider (mocked); total locate failure; timezone/country alias normalization; pending-lookup cancellation; timezone fallback on failure; `loadLocation` validation & default never persisted; final reload; **first-run onboarding & persistence** (fresh storage cleared on next document, mocked `ipwho.is` Karachi, Escape blocked, Urdu + country pick keeps Urdu/RTL, explicit Bengali wins, Get started, Skip, Use my current location with mocked GPS denial, `setCountry('')` + auto-locate, normal `applyLocation` never changes language/countryCode, `SA` reload keeps `dir=rtl`). Zero runtime errors. |
| `salah-verify-all-methods.js` | Node reference script comparing all 23 preset methods computed with Adhan.js against the Aladhan API across several cities (live network). Not part of the browser suites. |
| `salah-verify-timing.js` | Node reference script comparing method timings/Dhuhr seconds against Aladhan (live network). |

Notes for editing/test reliability:

- `waitReady()` in the suites **forces English in memory** (`lang='en'`, `applyLanguage()`,
  `recalculate()`, closes onboarding without persisting) so English-string assertions stay valid.
- Do **not** use `waitReady()` for first-run onboarding checks; `waitBootFresh()` boots without
  forcing language or dismissing onboarding.
- Reactive Alpine DOM may lag state by a tick. After `d.now = new Date(...); d.recalculate()`, wait
  ~60–75 ms before reading hero DOM (`salah-test-a.js` section 7 does this).
- To simulate a first visit, remove `salah.settings.v1`/`salah.location.v1` via
  `Page.addScriptToEvaluateOnNewDocument` on the next document — clearing and reloading in the page
  lets the old page's `pagehide` flush re-persist the keys.
- Some `salah-test-b.js` checks depend on live search/reverse-geocode/timezone APIs (see
  [TODOS.md](../TODOS.md)); run with network access and report skipped/unavailable network checks as
  limitations.

## Responsive audit (`SCRIPTS/audit/`)

`salah-mobile-audit2.js` runs **16 viewport widths** (300, 320, 340, 360, 375, 390, 414, 430, 480,
640, 768, 1024, 1199, 1200, 1280, 1440 px) and checks layout for the **Today** (default, combined
five prayers + Other times) and **30 days** tabs, hero (tablist below the hero in the prayer-times
section in order Today → 30 days; Now/Next pills before the single combined `#hero-times-strip` at
the top of the hero with no background moon, visible/fitting/matching chronological `heroGlance`
names with current/next highlights and Now/Next badge text; no old separate strips), header/hero
cards, drawer, location modal, semantic Today timetable table (`Islamic Period | Prayer |
Starts | Ends` fixed layout, 4 columns per row, period icon/label on every row, Arabic/name,
single-line Starts/Ends cells with references, Other notes, Now/Next badges, Awwabin row),
animated live row (`currentPulseRow` + `currentSheenRow` + visible elapsed progress bar) and next
obligatory row (`nextPulseRow` + `nextSheenRow`), sticky table columns, compass label/tick
geometry at six headings (ticks inside dial, labels upright/inside/non-overlapping/correctly
placed) and no horizontal overflow (with and without seconds where applicable). It currently
records **770 passes, 0 failures**, zero runtime errors.

It rewrites PNGs into `SCRIPTS/output/screenshots/audit/` (clears old `.png` files there first;
screenshots are generated for widths 320/390/768/1280). Those PNGs are tracked in git; restore them
after a run (`git checkout -- SCRIPTS/output/screenshots/audit`) unless you intend to update
baselines. Runtime profiles go to `SCRIPTS/.profiles/`.

## Probes (`SCRIPTS/probes/`)

Diagnostic scripts that print structured JSON/screenshots for manual review; they are not pass/fail
gates (exit code 0 with `ERRORS []` is the success signal).

- `salah-i18n-probe.js` — boots a fresh visit (onboarding open) and reports desktop/mobile modal
  fit/overflow, Escape-stays-open, option counts (30 languages / 198 country options), independent
  language/country flows (Urdu + country `BD` keeps Urdu/RTL until explicit Bengali; `SA` pick keeps
  the explicit language and only changes method/location; `setCountry('SA')` keeps Bengali until
  explicit Arabic; combined hero strip/Now-Next pills badge logging; combined Today timetable
  live-row + next-row highlight/animation, period, Awwabin and progress logging), light-theme
  metrics + screenshots, hero state+DOM matrix across times of day (including
  sunrise–Dhuhr gap and 23:00/05:00 Isha windows), RTL mobile drawer/select/table metrics, Arabic
  `COMPASS_RTL` geometry at 0/45/90/180/270° (labels upright, inside, non-overlapping, ticks inside
  dial), and runtime errors. Writes screenshots to `SCRIPTS/output/screenshots/i18n/`
  (`onboarding-desktop.png`, `onboarding-mobile.png`, `ar-desktop.png`, `ar-mobile.png`,
  `ar-mobile-30days.png`, `light-desktop.png`, `light-mobile.png`) — treat as review artifacts and
  delete/ignore them when finished.
- `salah-measure-days.js` — measures 30-day table width/wrapping across viewports (console output).
- `salah-newtabs-probe.js` — measures/render-checks the tabs and writes PNGs to
  `SCRIPTS/output/screenshots/probe/`.

## Generated output (`SCRIPTS/output/`)

Not runtime source. `output/logs/` holds runner logs (a few historical logs are tracked; new logs
from runs are untracked — clean them up before finishing); `output/screenshots/` holds audit/probe
PNGs (audit and probe PNGs under `screenshots/audit` and `screenshots/probe` are tracked; i18n
probe screenshots are local artifacts). `output/countries.txt` and the `i18n-*.txt` review files are
working artifacts from the country/i18n generation passes.

## Conventions and safeguards

- Never commit ephemeral profiles (`SCRIPTS/.profiles/`, git-ignored; removed automatically on
  browser-script exit and by `build.bat`) or large logs/screenshots unless intentionally updating
  tracked baselines.
- Keep `lib/paths.js` as the single source for `APP_URL`/Chrome/output paths so the project can be
  moved as a whole.
- Preserve the English test contract in `salah-test-a.js`/`salah-test-b.js`; tests act as the spec.
- See [../SKILLS.md](../SKILLS.md) for step-by-step playbooks and [../AGENTS.md](../AGENTS.md) for
  repository rules.
