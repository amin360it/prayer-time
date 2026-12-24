# AGENTS.md — Salah Times (prayer-time)

Guidance for AI agents working in this repository.

## Project overview

**Salah Times** is an offline-capable Islamic prayer-times web app (single-page, no bundler, no npm
dependencies). The primary source is **`index.html`** — a self-contained Alpine.js + Tailwind page
using a vendored **Adhan.js 4.4.3** calculation engine. `prayer-time.hta` is a legacy Windows HTA copy
and does not include the i18n/onboarding work; keep `index.html` as the source of truth.

The source tree has small Node build scripts (generated translation bundle, standalone `app/`
export, asset verification), run together by `build.bat`. Runtime static assets live in
**lowercase `assets/`** (never `ASSETS/`), and `app/` is the self-contained deployable copy of
`index.html` + `assets/` + `manifest.webmanifest` + `sw.js` with relative paths. All CSS, JS,
SVG icons/pattern and self-hosted **Noto** fonts are vendored locally; no CDN or Google Fonts
requests remain. Over http(s) the root manifest + service worker allow offline relaunch after the
first load; `file://` works directly.

Key features:

- Prayer times for all 24 calculation methods, live countdown, Qibla compass, high-latitude rules,
  Ramadan handling, and a 30-day timetable.
- Two timetable tabs: **Today** (default; one chronological semantic table with columns **Islamic
  Period | Prayer | Starts | Ends**, combining the five obligatory prayers with the Other times —
  Imsak, Sunrise, Duha/Ishraq, **Awwabin** (after Maghrib until Isha), night & Islamic midnight,
  Witr, Tarawih in Ramadan, Tahajjud/Qiyam — each row showing its Islamic period icon/label,
  start–end window, references/notes and Now/Next badges) and **30 days** (start–end ranges for all
  five prayers). The tablist lives **below the hero** in the prayer-times section (before the
  panels); `tab` defaults to `'today'`.
- The Today table marks the current salah/active Other window with `is-live` (green
  `currentSheenRow` + `currentPulseRow` animations and an elapsed-window progress bar) and the next
  obligatory prayer with `is-next` (gold `nextSheenRow` + `nextPulseRow`), leaving Other rows
  non-next so only the next salah animates (getter `todayTimetable`; CSS
  `currentPulseRow`/`currentSheenRow`/`nextPulseRow`/`nextSheenRow`, disabled under
  `prefers-reduced-motion` via the global animation-duration override).
- Hero card opens with an explicit **Now / Next salah summary** (`.hero-pill-now`/`.hero-pill-next`)
  and one unified glance strip
  (`#hero-times-strip`, getter `heroGlance`) at the top, interleaving `otherTimes` and
  `fivePrayers` chronologically (Imsak, Fajr, Sunrise, Duha, Dhuhr, Asr, Maghrib, Awwabin, Isha,
  Night, Witr, Tarawih in Ramadan, Tahajjud) with current/next highlights and explicit
  **Now**/**Next** chip badges. Below it shows the **active window** (name, starts/ends with yesterday/today/tomorrow
  labels, remaining time, progress, next obligatory prayer): the running obligatory salah, or
  during the sunrise–Dhuhr gap the active Other window (Sunrise until Duha begins, then
  Duha/Ishraq until Dhuhr) so the hero mirrors the live timetable row while
  `currentPrayer`/`currentSalah` remain null. In that gap the heading and top Now pill name the
  active Other window, the gap line (`noPrayerNow`) names the next obligatory prayer (`heroNext`),
  and the Next pill/panel point to Dhuhr. A minimal `mode:'waiting'` fallback remains if no
  active window exists. (Yesterday's Isha stays the current salah until today's Fajr after
  midnight.) The hero background has no moon/star decoration.
- **Light & dark mode**: default dark; header toggle switches `html.light` and persists
  `settings.theme` (`'dark'`/`'light'`) with a pre-paint head script to avoid theme flash.
- Location system: IP auto-locate, city search, manual coordinates, country defaults, timezone lookup
  fallbacks, and validated persisted location. Location detection only detects location; language and
  country are independent explicit user choices.
- Settings persisted to `localStorage` under `salah.settings.v1` and `salah.location.v1`, with
  sanitization, corrupt-storage recovery, blocked-storage warning, and multi-tab `storage` sync.
- i18n: 30 languages / 286 keys (UI strings in `assets/js/i18n.js` generated from
  `SCRIPTS/src/i18n/*.json`). **Default language is English (`en`); Bengali (`bn`, Bangladesh) is
  second in the language list.** The UI wires translations through `t()` in JS, `x-text="t(...)"` in
  Alpine templates, and a static-DOM pass (`translateStaticDom`) that maps English text/attributes
  to message keys. RTL languages set `<html dir="rtl">`; dates/hijri use `Intl` with the active
  locale. A first-run onboarding modal lets users pick language/country or auto-locate.

## File map

```
index.html                     Primary app (markup, CSS, JS all inline)
manifest.webmanifest          Web app manifest (local SVG icon, standalone/theme)
sw.js                          Offline-first service worker (pre-caches index + manifest assets)
build.bat                      Windows build: rebuild i18n, rebuild app/, verify assets
prayer-time.hta                Legacy Windows desktop copy (not i18n-wired)
app/                           GENERATED standalone deployable app (index + manifest + sw + assets)
assets/                        Vendored runtime assets (manifest.json + licenses); lowercase only
  js/i18n.js                   GENERATED translations — do not edit by hand
  js/adhan-4.4.3.umd.min.js    Prayer calculation engine
  js/alpinejs-3.14.9.min.js    Reactivity
  js/tailwindcss-3.4.17.js     CSS utilities (offline build)
  css/fonts.css, fonts/, img/  Local Noto fonts (7 families, 30 woff2), CSS and SVG icons/pattern
  licenses/, manifest.json     Upstream licenses + path/bytes/sha256/source integrity manifest
SCRIPTS/
  src/i18n/en.json             English message keys (source of truth for keys)
  src/i18n/<lang>.json          Translations for each language
  src/i18n/languages.json      Language metadata (code, native, locale, rtl)
  src/i18n/overrides.json      Manual translation corrections re-applied on every build
  tools/build-i18n.js          Regenerate assets/js/i18n.js from locale files + overrides
  tools/build-app.js           Rebuild standalone deployable app/ folder (index.html + assets)
  tools/build-countries.js     Regenerate the COUNTRY_DATA block in index.html (network)
  tools/fetch-assets.js        Re-vendor external libraries/fonts/licenses + manifest (network)
  tools/verify-assets.js       Offline asset integrity/checksum check
  lib/paths.js                 Shared project paths + Chrome path override + profile cleanup/stopChrome
  tests/salah-test-a.js        Browser tests: timing methods, tabs, hero, i18n, storage, multi-tab sync
  tests/salah-test-b.js        Browser tests: location flows, onboarding/first-run persistence
  tests/salah-verify-*.js      Node reference checks vs Aladhan (network)
  audit/salah-mobile-audit2.js Responsive layout audit at 16 viewport widths
  probes/salah-i18n-probe.js   i18n/onboarding/hero/RTL diagnostic probe (JSON + screenshots)
  probes/salah-newtabs-probe.js, salah-measure-days.js   Tab/table diagnostics
  archive/                     Historical scripts/snapshots (see archive/README.md)
  output/logs/, output/screenshots/, .profiles/   Generated test artifacts (.profiles auto-cleaned)
README.md, SKILLS.md, PROGRESS.md, TODOS.md, assets/README.md, SCRIPTS/README.md   Docs
```

## Commands

```bash
# Run the app: open index.html directly (file:// works). Tests drive Chrome via CDP.

node SCRIPTS/tools/verify-assets.js          # asset manifest + local references check
node SCRIPTS/tests/salah-test-a.js           # timing, hero, i18n, tabs, storage, multi-tab suite
node SCRIPTS/tests/salah-test-b.js           # location + first-run onboarding suite (some live APIs)
node SCRIPTS/audit/salah-mobile-audit2.js    # mobile/desktop viewport layout audit
node SCRIPTS/probes/salah-i18n-probe.js      # i18n/onboarding/hero/RTL probe + screenshots

node SCRIPTS/tools/build-i18n.js             # rebuild assets/js/i18n.js after editing JSON
node SCRIPTS/tools/build-i18n.js --auto      # machine-translate missing keys (network, build-time)
node SCRIPTS/tools/build-i18n.js --auto --fix-placeholders
node SCRIPTS/tools/build-i18n.js --refresh   # re-translate all locales (overrides.json re-applied)
node SCRIPTS/tools/build-app.js              # rebuild standalone app/ after editing index.html/assets
```

Windows one-shot build (from cmd or PowerShell): `build.bat` runs `build-i18n.js`, `build-app.js`,
and `verify-assets.js` in order and exits non-zero if any step fails. From Git Bash run
`cmd //c build.bat`.

`app/` is the complete standalone deployable web app (`app/index.html` + `app/manifest.webmanifest`
+ `app/sw.js` + `app/assets/...` with relative paths). Rebuild it with
`node SCRIPTS/tools/build-app.js` (or `build.bat`) after any change to `index.html`, `assets/`,
`manifest.webmanifest`, `sw.js`, or translations. It can be uploaded as-is to any static host and
also works from `file://`. Never edit files under `app/` by hand. Bump `CACHE_VERSION` in `sw.js`
whenever app shell/assets change so returning online users refresh their cached copy.

Chrome defaults to `C:/Program Files/Google/Chrome/Application/chrome.exe`; override with
`CHROME_PATH`. Node 22+ is required (global `fetch`, `WebSocket`). Test suites spawn headless Chrome
and use temporary profiles under `SCRIPTS/.profiles/`. `lib/paths.js` tracks the profile directories
created by each process and registers an exit handler that removes its own directory (parallel-safe)
and then removes `SCRIPTS/.profiles/` once it is empty; it also exports `stopChrome()` (kills the
Chrome process tree on Windows so no child keeps files locked). `build.bat` removes `.profiles` on
success and failure. Browser scripts import `stopChrome` from `../lib/paths` instead of calling
`chrome.kill()`.

## Conventions & rules

- **Single-file app**: edit `index.html` directly. No bundler, no npm dependencies.
- **Lowercase assets**: all paths are `assets/...` (case-sensitive hosts like GitHub Pages/Linux
  reject `ASSETS`). Keep the folder name lowercase **and tracked that way** — on Windows/git,
  case-only renames look unchanged locally. Verify the index with `git ls-files` (PowerShell:
  `git ls-files | Select-String '^assets/'`); if the index shows `ASSETS/`, fix it in two steps
  (`git mv ASSETS assets-tmp` then `git mv assets-tmp assets`).
- **Offline assets**: never reference CDNs or remote fonts in `index.html`. Only runtime API hosts
  are allowed (Open-Meteo, BigDataCloud, ipwho.is, ipapi.co, timeapi.io). All static CSS/JS/icons/
  SVG/images/fonts (Noto families via `assets/css/fonts.css` + `assets/fonts/*.woff2`) are local;
  after changing assets, update `assets/manifest.json` hashes (or rerun `fetch-assets.js` /
  `build-i18n.js`); `verify-assets.js` must pass. Keep `manifest.webmanifest` and `sw.js` in sync
  (relative paths, cache version bump) — `verify-assets.js` checks they exist and are wired.
- **Translations**: add new UI strings as keys in `SCRIPTS/src/i18n/en.json`, wire them with
  `t('key')` (or `x-text="t('key')"`), then run `node SCRIPTS/tools/build-i18n.js`. Never edit
  `assets/js/i18n.js` by hand. Keep English values byte-identical to the strings the tests assert.
- **Light/dark toggle**: the header theme button uses `icon('sun')` in dark mode and `icon('moon')`
  in light mode; do not confuse it with the removed hero background moon (the brand logo mark keeps
  its crescent).
- **Manual translation corrections**: put per-locale fixes in `SCRIPTS/src/i18n/overrides.json`
  under the locale code (e.g. `"bn": { "key": "..." }`), not only in the locale JSON. `build-i18n.js`
  overlays overrides onto `<lang>.json` on every build, so they survive `--refresh` and machine
  translation. Bengali (`bn`) carries a large correction set there; keep terminology consistent
  (e.g. যোহর / এশা, দিক, প্রকৃত উত্তর, গণনা, হিজরি, compass cardinal words).
- **Default language**: `DEFAULT_SETTINGS.lang = 'en'`; the `languages` getter returns English first,
  Bengali second, then the rest.
- **Do not translate proper names**: language options always show each language's native name;
  calculation-method names and their region lists stay in English. `localizedMethod()` returns raw
  `label`/`region` and localizes only `note`/`rule`.
- **`data-no-i18n` guard**: `translateStaticDom()` skips any subtree marked `data-no-i18n`. Put it on
  language `<select>` / `<option :x-text="l.native">` elements and on any element rendering
  proper names (method `label`/`region` outputs) — otherwise the static English→key reverse lookup
  re-translates Alpine-rendered English text into the UI language. When adding an `x-text` element
  that outputs untranslated names, add `data-no-i18n`.
- **Compass**: `cardinal()` translates N/E/S/W via `compassN/E/S/W` keys; it concatenates 1–2 char
  abbreviations and hyphen-joins full-word locales (e.g. দক্ষিণ-পশ্চিম). Cardinal label positions live
  in CSS (`.compass-label.n/e/s/w` at 11%/50%/89% with `translate(-50%,-50%)`), never inline styles
  that Alpine's `:style` would override. The `.compass-dial` rotates via `dialStyle`; each
  `.compass-label-text` counter-rotates via `labelStyle` so labels stay upright, inside the compass
  and non-overlapping at every heading and in RTL. `.compass-ticks` sits inside `.compass-dial` so
  angle marks rotate with the dial. Audit/probe geometry checks measure `.compass-label-text` rects
  and use unrotated `ticks.offsetWidth/offsetHeight` for tick centering.
- **Hero & tabs**: the `role="tablist"` (order **Today**, **30 days**) sits below
  `.hero` inside the prayer-times section (`section[aria-labelledby="today-heading"]`) before the
  panels; default `tab: 'today'`. Panel ids stay `panel-today`, `panel-30days`. The Today panel
  renders `todayTimetable` as a semantic `<table class="timetable-table">` (thead columns
  `timetablePeriod`, `timetablePrayer`, `starts`, `ends`; `tbody.timetable-item` per row, optional
  `tr.timetable-note-row` for Other notes; `.timetable-notes` footnotes stay below). Rows carry
  `data-period` and a period cell with `.period-icon`/`.period-label` from `PERIOD_META`/
  `PERIOD_BY_KEY` (`imsak,fajr` → Night / Dawn; `sunrise,duha,dhuhr,asr` → Day; `maghrib` → Night
  (day begins); `awwabin,isha,night,witr,tarawih,tahajjud` → Night), plus `.prayer-name`,
  `.prayer-arabic`, `.window-time`/`.window-sub` in the Starts/Ends cells, `.badge-now`/
  `.badge-next`, and `.timetable-progress` on the live row. Awwabin lives in `otherTimes`
  (Maghrib→Isha) and follows Maghrib in `TODAY_ORDER`; only the row whose key is `liveKey` is
  `is-live`/`is-current` (Other rows are never `is-next`), and the next obligatory prayer row is
  `is-next`. `is-live` animates `currentSheenRow`/`currentPulseRow`; `is-next` animates
  `nextSheenRow`/`nextPulseRow`. The hero starts with Now/Next
  pills (`.hero-pill-now` with `badgeNow`, `.hero-pill-next` with `badgeNext`) then
  `#hero-times-strip`, which renders `heroGlance`: one `.hero-strip` of
  `.today-chip` cells combining `otherTimes` and `fivePrayers` chronologically (Imsak, Fajr,
  Sunrise, Duha, Dhuhr, Asr, Maghrib, Awwabin, Isha, Night, Witr, Tarawih in Ramadan, Tahajjud). Other chips
  use `o.isNow`/`o.isNext`; prayer chips use `p.isCurrent` and `hero.next.key === p.key` while
  `!p.passed && !p.isCurrent`. Current/next chips carry `is-current`/`is-next` and render a
  `.chip-badge` (`badge-now`/`badge-next` with `t('badgeNow')`/`t('badgeNext')`) via a nested
  `x-if`; inactive chips have no badge node. Keep `otherTimes` free of any UI-only flags leaking
  into calculations.
- **Prayer windows**: Fajr→Sunrise, Dhuhr→Asr, Asr→Maghrib, Maghrib→Isha, Isha→next Fajr. The hero
  card's `currentSalah`/`currentPrayer` must reflect the running window (including yesterday's Isha
  after midnight until today's Fajr) and be null during the sunrise→Dhuhr gap. In that gap the hero
  must mirror the Today timetable's active Other item via `currentOther` (Sunrise until Duha begins,
  then Duha/Ishraq until Dhuhr): `hero.mode === 'other'`, `hero.gap === true`, `hero.current` = the
  enriched Other window, `hero.name` = that Other item (not Dhuhr), `hero.label` =
  `timeRemainingIn`, `hero.gapText` = `noPrayerNow`, `hero.nextLabel` = `heroNext` for Dhuhr,
  progress/countdown over the active Other window (same as the live row). The top Now pill shows
  the active Other name (`badgeNow` + name), Next pill shows Dhuhr; the Starts/Ends line plus the
  gap+next line are visible; the Next panel still shows Dhuhr. The `mode:'waiting'` fallback (no
  active Other window) keeps `timeUntilPrayer`/`heroWaitingProgressAria` with `noPrayerNow` and no
  Starts/Ends. `nextObligatory` skips sunrise and rolls to tomorrow's Fajr when needed. Keep legacy
  getters (`currentPrayer`, `nextPrayer`, `progress`, `countdown`, `heroProgress`, `heroCountdown`,
  `prayerCards`, etc.) consistent with `hero`. Keep the hero free of background moon/star
  decorations (`.hero .pointer-events-none` count stays 0).
- **Onboarding, language & country selection**: opens when `!settings.onboarded`; Escape must not
  close it; `modal-open` includes `onboardOpen`. Onboarding drafts `onbLang`/`onbCountry`. Language
  and country are **independent explicit choices** — never auto-select either one: `setCountry(code)`
  applies the country's capital/location, timezone, default method and `countryCode` (never `lang`,
  RTL or `applyLanguage()`); `onbPreviewCountry(code)` previews only the country's default method
  (capital/timezone info via `onbCountryInfo()`) and must not touch `onbLang`, `settings.lang`, RTL or
  `onbLangTouched`. `finishOnboarding()` always uses the explicit language (`onbLang ||
  settings.lang`) and applies only the manually chosen country's capital/timezone/default
  method/`countryCode` (`methodCustomized=false`). `setCountry('')` clears `countryCode` and triggers
  `autoLocate()`. Normal `applyLocation()` never changes `lang` or `countryCode`. `resetPreferences()`
  preserves `lang`, `countryCode`, `onboarded`, `theme`. The hint keys `onbCountryHint` and
  `countrySettingHint` explain the independence in all 30 locales.
- **Theme**: `settings.theme` is `'dark'` or `'light'`; `applyTheme()` toggles `html.light` and the
  `#theme-color-meta` content, `toggleTheme()` persists it, `init()` and storage sync re-apply it,
  and the `themeToggle` i18n key labels the header button. Light mode is implemented with an
  `html.light ...` CSS override block (base components + used Tailwind color utilities) and
  `assets/img/select-chevron-light.svg`; keep both themes readable when adding markup.
- **Storage schema**: `salah.settings.v1` (sanitized settings object) + companion `methodCustomized`
  in the stored JSON; `DEFAULT_SETTINGS.lang='en'`, `countryCode:''`, `onboarded:false`,
  `theme:'dark'`. Never
  persist `source:'default'` locations. First-run tests simulate a fresh visit by clearing both keys
  in a `Page.addScriptToEvaluateOnNewDocument` script before the next document boots (`pagehide`
  re-persists storage during unload), and mock IP via `window.fetch` (`ipwho.is`) / GPS via
  `window.getBrowserPosition`.
- **Timing tests / reactive DOM**: after setting `d.now` and calling `d.recalculate()`, wait
  ~60–75 ms before reading Alpine-rendered DOM (`salah-test-a.js` section 7, `salah-i18n-probe.js`);
  restore `d.startClock()` afterwards.
- **Storage**: validate/sanitize everything read from `localStorage`; never persist the built-in
  Makkah fallback (`source: 'default'`); persist settings immediately on input/change; keep tabs in
  sync via the `storage` event and flush on `pagehide`.
- **Tests act as the spec**: before finishing a change, run the relevant suite above. Tests force
  English (`waitReady` sets `lang='en'` and closes onboarding in memory) because they assert English
  UI strings — preserve that helper when editing tests. First-run/onboarding checks use
  `waitBootFresh()` in `salah-test-b.js`, which never forces English or closes onboarding; keep both
  helpers. Restore modified test expectations only when the behavior intentionally changed, and
  report checks that could not run (e.g. network-dependent ones) as limitations.
- **Generated artifacts** under `SCRIPTS/output/` and `SCRIPTS/.profiles/` are not source; avoid
  committing large profile folders. `SCRIPTS/.profiles/` is auto-cleaned when browser scripts exit
  (each process removes only its own profile directory, then the shared folder when empty) and by
  `build.bat`, so an absent folder after a run is expected. Audit screenshots under
  `SCRIPTS/output/screenshots/audit/` are tracked and rewritten by audit runs — restore them
  (`git checkout -- SCRIPTS/output/screenshots/audit`) unless updating baselines; i18n probe
  screenshots and run logs are untracked local artifacts.
- **Docs**: keep `README.md`, `SKILLS.md`, `PROGRESS.md`, `TODOS.md`, `assets/README.md`,
  `SCRIPTS/README.md`, `SCRIPTS/archive/README.md` and this file in sync when counts, commands,
  behavior or conventions change. `app/` is generated — rebuild it after `index.html`/assets/i18n
  edits with `node SCRIPTS/tools/build-app.js`.
