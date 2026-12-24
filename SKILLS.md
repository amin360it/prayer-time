# SKILLS.md — Maintenance playbooks

Repeatable procedures for common changes in this repository. Read [AGENTS.md](AGENTS.md) first for
the rules; this file tells you **how** to apply them safely. Run commands from the project root
(`prayer-time/`). Node 22+ is required; browser scripts need Chrome (override path with
`CHROME_PATH` when it is not at the default Windows location).

## 1. Run and verify the app

- **Just use it:** open `index.html` directly in a browser (`file://` works; no server needed).
- **Deploy:** upload the generated `app/` folder (`app/index.html`, `app/assets/...`,
  `app/manifest.webmanifest`, `app/sw.js`). Over http(s) the service worker pre-caches the shell and
  every manifest asset for offline relaunch; `file://` works directly.
- **After a change, run the relevant checks:**

```bash
node SCRIPTS/tools/verify-assets.js
node SCRIPTS/tests/salah-test-a.js
node SCRIPTS/tests/salah-test-b.js
node SCRIPTS/audit/salah-mobile-audit2.js
```

PowerShell tip: logs redirected with `*>` are UTF-16; read them with `Get-Content` (not every
viewer auto-detects it).

- Every browser test starts its own headless Chrome on a unique CDP port with an ephemeral profile
  under `SCRIPTS/.profiles/` (git-ignored) and loads `file:///.../index.html`. Shared helpers in
  `lib/paths.js` track the profile directory created by each process, remove only that directory on
  exit (removing `.profiles/` when empty — parallel-safe), and export `stopChrome()` to kill the
  Chrome process tree so no files stay locked; `build.bat` removes `.profiles/` too.
- `waitReady` in the suites deliberately forces English in memory (`d.settings.lang='en'`,
  `applyLanguage()`, `recalculate()`, closes onboarding without persisting) because those checks
  assert English UI strings. Keep that behaviour when editing existing tests. First-run suites use
  the separate `waitBootFresh` helper (which never forces English) plus mocked IP responses.

## 2. Change UI text or add a translation key

1. Edit **`SCRIPTS/src/i18n/en.json`** (source of truth for keys and English values). Keep existing
   English strings byte-identical when tests assert them; add new keys with `{placeholders}` kept
   intact.
2. In `index.html`, wire visible text with `x-text="t('key')"` / `:aria-label="t('key')"` /
   `:title="t('key')"`, or `this.t('key')` in JS. Add the key to each place you render it.
3. If an element outputs **proper names or already-translated text** (language native names,
   method `label`/`region`, country/capital names, template-formatted times/dates, the 30-day
   "Based on" subtitle, etc.), put **`data-no-i18n`** on it so `translateStaticDom()` does not
   reverse-map its text back into English or another translation.
4. Add per-locale translations in `SCRIPTS/src/i18n/<code>.json`. For **manual corrections that must
   survive rebuilds**, put them in **`SCRIPTS/src/i18n/overrides.json`** under the locale code
   (e.g. `{ "bn": { "heroNext": "…" } }`). `build-i18n.js` re-applies overrides on every build.
   Never edit `assets/js/i18n.js` by hand.
5. Build and check that English fallbacks are zero:

```bash
node SCRIPTS/tools/build-i18n.js
# Wrote assets/js/i18n.js (...), English fallbacks total: 0
```

6. If placeholders are missing/mangled, rerun with `--auto`, or `--refresh` (re-translates all
   non-English locales, keeps `overrides.json`), or `--fix-placeholders` to re-translate only broken
   placeholder entries. Network is required only for `--auto`/`--refresh` translation.
7. Run `salah-i18n-probe.js` to spot-check rendering/RTL, then `salah-test-a.js` (sections 7–8 cover
   localized tabs, methods notes, dates, RTL and reset preservation) and rebuild `app/`.

## 3. Add or correct a language

Languages are metadata-driven from `SCRIPTS/src/i18n/languages.json`:

- `code`, `native`, `english`, `locale` (BCP-47 used for `Intl`), `gtx` (Google Translate code used
  at build time), `rtl` (boolean).
- The build writes both the bundle (`assets/js/i18n.js`) and its metadata (`window.SALAH_I18N`).
- Onboarding/settings `<select id="lang-select">` / `#onb-lang` iterate `languages` from the getter,
  which keeps **English first, Bengali second**, then the remaining metadata order.
- In `index.html`, `i18nRtl(code)` sets `<html dir="rtl">`; CSS RTL overrides live under
  `html[dir="rtl"]` (mirrored drawer, select chevron, switches, sticky 30-day date column).
  Date/time formatting uses `latnLocale(lang, calendar)` so digits stay Latin (`-u-nu-latn`).
- To add a language: add its entry + `SCRIPTS/src/i18n/<code>.json` (or run
  `build-i18n.js --auto` to generate translations from `en.json`), add specific corrections to
  `overrides.json`, run the build, extend the language-list assertion in `salah-test-a.js` section 8
  (currently 30 languages, 4 RTL), and rebuild `app/`.

## 4. Update country data or country defaults

- `index.html` embeds the pipe-delimited **`COUNTRY_DATA`** block
  (`code|name|capital|lat|lng|tz|method|lang`) with **197 rows** (192 UN members + `XK`, `PS`, `TW`,
  `VA`, `EH`) and uses `countryDisplayName()`, `countryByCode()`, `findCountryByName()`,
  `countryDefaultMethod()`, `countryCapital()`, `countryTz()`.
- `SCRIPTS/output/countries.txt` is generated by **`SCRIPTS/tools/build-countries.js`** (network
  required; sources restcountries + tz-lookup; mappings for method/language live in that tool).
  `build-countries.js` describes the format/columns; regenerate it, then paste/update the
  `COUNTRY_DATA` template literal in `index.html` (keep the exact pipe format and one row per line).
- Country selection applies only country-related state: `setCountry(code)` sets `countryCode`, the
  country's capital coordinates, timezone and default method (`methodCustomized=false`), persists
  and recalculates; `onbPreviewCountry(code)` previews only the default method (capital/timezone
  info comes from `onbCountryInfo()`). **Neither ever changes the language, RTL or `onbLangTouched`**
  — language and country are independent explicit choices. `setCountry('')` clears `countryCode`,
  persists, and triggers `autoLocate()`. Normal `applyLocation()` never changes the UI language or
  `countryCode`; location detection (IP/GPS) only detects location.
- Do **not** translate method labels/regions (`localizedMethod()` localizes only `note`/`rule`), and
  keep country/language rows aligned with the 30 supported language codes in `languages.json`.
- Tests to update when counts change: `salah-test-a.js` section 8 (197 countries / 198 onboarding
  options / 30 languages) and `salah-test-b.js` section 14. Always rerun `salah-test-b.js`.

## 5. Change hero card / prayer-window logic

The hero view model is computed in `index.html` (search for `get currentSalah`, `get nextObligatory`,
`get hero`). Window rules:

| Period | Current salah | Next obligatory |
| --- | --- | --- |
| Yesterday Isha → today Fajr (pre-dawn) | Isha, starts **yesterday**, ends **today** at Fajr | today's Fajr |
| Fajr → Sunrise | Fajr | today's Dhuhr |
| Sunrise → Dhuhr | **none** (`currentPrayer`/`currentSalah` null; hero shows active Other: Sunrise, then Duha/Ishraq) | today's Dhuhr |
| Dhuhr → Asr | Dhuhr | Asr |
| Asr → Maghrib | Asr | Maghrib |
| Maghrib → Isha | Maghrib | Isha |
| Isha → tomorrow Fajr | Isha, starts today, ends **tomorrow** at Fajr | tomorrow's Fajr |

- `nextObligatory` skips the `sunrise` event and crosses into tomorrow's Fajr when needed.
- Gap (Sunrise → Dhuhr): `currentOther` selects the active `otherTimes` item (`Sunrise` until Duha
  starts, then `Duha / Ishraq`); `currentPrayer`/`currentSalah` stay `null`. The hero mirrors the
  live timetable row: `hero.mode === 'other'`, `hero.gap === true`, `hero.current` = the enriched
  Other window, `hero.name` = that item (never Dhuhr), `hero.label === t('timeRemainingIn', { name })`,
  `hero.gapText === t('noPrayerNow')`, `hero.nextLabel === t('heroNext', { name: next.name, ... })`
  (Dhuhr), `hero.aria === t('heroProgressAria', { name })`; progress and countdown run over the
  active Other window and equal the live row's progress. The top Now pill reads `Now <Other>`,
  the Next pill `Next Dhuhr <time>`, Starts/Ends plus the gap+next line are visible, and the Next
  panel shows Dhuhr. Fallback `mode:'waiting'` (no active Other) keeps
  `hero.label === t('timeUntilPrayer')`, `hero.aria === t('heroWaitingProgressAria')`, `noPrayerNow`
  and no Starts/Ends.
- Active state: `hero.mode === 'current'`, top Now pill shows `Now <name>`, Next pill shows
  `Next <next> <time>`, `hero.nextLabel === t('heroNext', { name, day, time })`,
  `hero.aria === t('heroProgressAria', { name })`, start/end labels use
  `t('heroStarted'/'heroEnds'/'dayYesterday'/'dayToday'/'dayTomorrow')`, and DOM attributes
  (`role=progressbar`, `aria-valuenow`, `aria-label`) update via Alpine.
- Preserve legacy getters (`currentPrayer`, `nextPrayer`, `previousPrayer`, `progress`,
  `countdown`, `heroProgress`, `heroCountdown`, `prayerCards`, `fivePrayers`, `otherTimes`,
  `extras`) and keep `heroProgress === hero.progress`, `heroCountdown === hero.countdown`.
- The hero layout starts with a Now / Next salah summary (`.hero-pill-now`/`.hero-pill-next`) and
  `#hero-times-strip` (`.hero-strip`) at the top, then the current-prayer heading/content; the
  `Today | 30 days` tablist (`role="tablist"`) sits **below `.hero` in the prayer-times section**;
  default `tab: 'today'`. `#hero-times-strip` renders `heroGlance`: one combined row of
  `.today-chip` cells in chronological order — Imsak, Fajr, Sunrise, Duha / Ishraq, Dhuhr, Asr,
  Maghrib, Awwabin, Isha, Night & Islamic midnight, Witr, Tarawih (Ramadan only), Tahajjud / Qiyam. Other
  items use `o.isNow`/`o.isNext`; prayer items use `p.isCurrent` and `hero.next.key === p.key` with
  `!p.passed && !p.isCurrent`. Current/next chips carry `is-current`/`is-next` plus an explicit
  `.chip-badge` (`badge-now`/`badge-next`, text `t('badgeNow')`/`t('badgeNext')`) rendered via a
  nested `x-if` so inactive chips have no badge element.
- The Today panel renders `todayTimetable` as a semantic `<table class="timetable-table">` (thead
  `Islamic Period | Prayer | Starts | Ends`; `tbody.timetable-item` rows with optional
  `tr.timetable-note-row`, `.timetable-notes` for `fiveNote` + `otherNote`). Each row carries
  `data-period` and a period cell (`.period-icon`/`.period-label` from `PERIOD_META`/`PERIOD_BY_KEY`),
  prayer name/Arabic, `.window-time` + `.window-sub` in Starts/Ends, and optional Now/Next badges.
  Awwabin is in `otherTimes` (Maghrib→Isha) and in `TODAY_ORDER` after `maghrib`; because it
  overlaps Maghrib, `currentSalah` stays Maghrib and only the row whose key is `liveKey` is
  `is-live`/`is-current` (Other rows are never `is-next`). The running obligatory salah — or the
  active Other window during a gap — is `is-live` with `currentSheenRow` + `currentPulseRow`
  animations and a visible `.timetable-progress` bar whose width follows elapsed-window
  percentage; the next obligatory prayer row is `is-next` with `nextSheenRow` + `nextPulseRow`
  (gold) and both get visible Now/Next badges. Keep panel ids (`panel-today`, `panel-30days`) and
  test/audit expectations in sync if reordering. The hero has no background moon/stars.
- **Theme**: default dark; `settings.theme` (`'dark'`/`'light'`) is sanitized/persisted, applied by
  `applyTheme()` (`html.light` class + `#theme-color-meta`), pre-applied by a head script, and
  toggled from the header button (`themeToggle` key). Add light overrides inside the `html.light`
  CSS block for new components or Tailwind color utilities, and keep the `select-chevron-light.svg`
  asset in the manifest.
- **Compass**: `.compass-label.n/e/s/w` positions live in CSS (11%/50%/89% + `translate(-50%,-50%)`);
  `dialStyle` rotates `.compass-dial`, `labelStyle` only counter-rotates `.compass-label-text`, and
  `.compass-ticks` lives inside `.compass-dial`. Never put `top/left/transform` for labels in inline
  styles — Alpine's `:style` replaces them. Verify with the audit/probe compass geometries
  (upright, inside, non-overlapping, tick centering via unrotated `ticks.offsetWidth/offsetHeight`).
- When testing time-dependent UI in Chrome/CDP: call `d.stopClock(); d.now = new Date(...);
  d.recalculate();` and then **wait ~60–75 ms** before reading the DOM — Alpine renders the reactive
  bindings asynchronously. `salah-test-a.js` section 7 and `salah-i18n-probe.js` have full matrices
  (00:30 pre-Fajr, Fajr, sunrise+60s Sunrise gap, sunrise+2h Duha gap, exact Dhuhr, 18:11 Maghrib,
  23:00 Isha, 05:00 post-midnight at 98%). Restore `d.startClock()` after manual-clock tests.

## 6. Change onboarding or stored settings/location

- Keys: **`salah.settings.v1`** and **`salah.location.v1`**. `DEFAULT_SETTINGS` has
  `lang:'en'`, `countryCode:''`, `onboarded:false`. `methodCustomized` is persisted as a companion
  field in the settings JSON but is **not** part of the sanitized `d.settings` object.
- First visit: `init()` opens onboarding when `!settings.onboarded`; with no saved location it also
  starts `autoLocate()` (IP fallback) behind the modal. `modal-open` is applied when
  `settingsOpen || locationOpen || onboardOpen`; Escape (`@keydown.escape.window`) closes only the
  settings/location modals, never onboarding.
- Onboarding state/actions in `index.html`: `onbLang`, `onbCountry`, `onbLangTouched`,
  `onbPreviewLang(code)`, `onbPreviewCountry(code)`, `onbCountryInfo()`, `onbCountryMethod()`,
  `finishOnboarding(useLocation)`, `skipOnboarding()`.
  - `onbPreviewLang` sets `onbLangTouched = true` and previews RTL/language live.
  - `onbPreviewCountry` previews only the country's default method (plus `onbCountryInfo` capital /
    timezone readout); it never touches `onbLang`, `settings.lang`, RTL or `onbLangTouched`.
  - `finishOnboarding(false)` always uses the explicit language (`onbLang || settings.lang`), never a
    country language; if a country is selected it applies that country's capital, timezone, default
    method, `countryCode`, `methodCustomized=false`; persists everything and closes.
  - Language and country are independent explicit choices; the hint keys `onbCountryHint` /
    `countrySettingHint` state this in all 30 locales (edit `en.json` + locale JSONs, then rebuild
    with `build-i18n.js`).
  - `finishOnboarding(true)` does the same, then sets `userChoseLocation=false` and calls
    `locateMe()` (GPS → reverse geocode, falling back to IP).
  - `skipOnboarding()` sets `onboarded=true`, persists and closes (keeping any auto-located fallback
    location already saved).
- `setLanguage(code)` persists and re-applies the language; `resetPreferences()` preserves
  `lang`/`countryCode`/`onboarded` and resets the rest (method back to the country default,
  `methodCustomized=false`). `applyLocation(loc, opts)` persists settings + location unless source is
  `'default'`; it maps the country default method only when `!opts.keepMethod && !methodCustomized`
  and **never** changes `lang` or `countryCode`.
- Testing first runs reliably: `pagehide` flushes settings/location back to `localStorage` on
  reload, so to simulate a clear, inject a `Page.addScriptToEvaluateOnNewDocument` script that
  removes both keys on the next document (then remove the script). Mock IP by overriding
  `window.fetch` for `ipwho.is` (`Page.addScriptToEvaluateOnNewDocument` for navigation-wide
  mocks) and mock GPS by overriding `window.getBrowserPosition`. `salah-test-b.js` section 14 has
  working patterns for all of these.

## 7. Update assets and rebuild the standalone app

- Runtime assets live only under lowercase **`assets/`**. Never create or reference `ASSETS/` or
  `/assets/...` absolute paths. On Windows, case-only renames need care: verify the tracked casing
  with `git ls-files` after renaming (use a two-step `git mv ASSETS assets-tmp` → `git mv
  assets-tmp assets`).
- Typography is self-hosted **Noto**: `assets/css/fonts.css` has 30 variable `@font-face` blocks
  across 7 families (`Noto Sans`, `Noto Sans Arabic`, `Noto Naskh Arabic`, `Noto Nastaliq Urdu`,
  `Noto Sans Bengali`, `Noto Sans Devanagari`, `Noto Sans Thai`) and `assets/fonts/` holds the 30
  woff2 subsets. Update the Tailwind `fontFamily` config, `body` font stack and
  `html[lang="..."]` overrides in `index.html` when adding a script/family, then update
  `FONTS_CSS_URL`/`LICENSES` in `fetch-assets.js` and the Noto assertions in `verify-assets.js`.
- `assets/manifest.json` records path + bytes + sha256 + source for every asset (except
  `manifest.json` and `README.md`). `build-i18n.js` updates `js/i18n.js`; `fetch-assets.js`
  re-downloads the Noto fonts, libraries and licenses (network) and rewrites `fonts.css` + manifest
  metadata. New static files must be added to the manifest (and `verify-assets.js` must pass);
  delete stale font/library files before re-vendoring since `fetch-assets.js` does not prune them.
- Offline shell: root `manifest.webmanifest` points at local `assets/img/favicon.svg`;
  `sw.js` pre-caches `index.html`, `manifest.webmanifest` and every `assets/manifest.json` entry
  on install, uses network-first navigation with cached-shell fallback, cache-first for same-origin
  static assets, and leaves cross-origin runtime API calls to the network. Registration in
  `index.html` runs only on `http(s)`. **Bump `CACHE_VERSION` in `sw.js`** after changing the shell
  or assets so clients refresh; rebuild `app/` so `app/sw.js` and `app/manifest.webmanifest` match.
- Runtime network APIs are not vendored: only `geocoding-api.open-meteo.com`,
  `api.open-meteo.com`, `api.bigdatacloud.net`, `ipwho.is`, `ipapi.co` and `timeapi.io` may remain
  as remote URLs in `index.html`. No CDNs, Google Fonts or inline `data:image/svg+xml` assets.
- After changing `index.html`, `assets/`, `manifest.webmanifest`, `sw.js` or translations, rebuild
  **`app/`** with `node SCRIPTS/tools/build-app.js` (or run `build.bat`) and re-run
  `verify-assets.js`. `app/` is generated: copy over it with the tool, never hand-edit files inside
  it.

## 8. Layout / RTL checks

- `SCRIPTS/audit/salah-mobile-audit2.js` exercises 16 viewport widths (300–1440 px) across the two
  tabs (Today + 30 days), hero tablist/combined strip, sections, drawer, modals and compass
  label/tick geometry at six headings; it rewrites PNGs in `SCRIPTS/output/screenshots/audit/`
  (restore tracked baselines unless updating them). `lib/paths.js` auto-removes the ephemeral
  `SCRIPTS/.profiles/` folder on exit.
- RTL checks live in `salah-test-a.js` section 8 (desktop metrics + 390 px mobile drawer/select/sticky
  date column), `salah-i18n-probe.js` (visual screenshots `ar-desktop.png`, `ar-mobile.png` under
  `SCRIPTS/output/screenshots/i18n/`, which is not tracked — delete or ignore after review), and the
  probe's `COMPASS_RTL` geometry block (labels upright/inside/non-overlapping at 5 headings).
- The audit's hero check asserts the tablist is below the hero in the prayer-times section (order
  Today → 30 days), Now/Next pills precede the combined `.hero-strip` (`#hero-times-strip`) at the
  top of the hero with no background moon decoration, there is exactly one `.hero-strip`
  with no old separate strips, it fits horizontally at every width, matches the chronological
  `heroGlance` names, carries the expected `is-current`/`is-next` highlights and **Now**/**Next**
  badge text, and keeps chip heights compact. The Today audit checks the semantic 4-column table
  (fixed layout, period icon/label every row, Awwabin row, single-line Starts/Ends times with
  references, Other notes, no overflow, footnote rows), exactly one live row animating
  (`currentPulseRow` + `currentSheenRow`) with a visible progress bar matching the current window,
  and the next obligatory salah row animating (`nextPulseRow` + `nextSheenRow`). Keep
  these expectations updated if the hero/timetable layout changes.
- When adding a UI element on RTL, prefer logical utilities (`ms-`/`me-`/`start-`/`end-`,
  `text-start`) or add an `html[dir="rtl"]` override; test that `document.documentElement.dir`
  becomes `rtl` for `ar/ur/fa/ps` and returns to `ltr` for other languages, and that the page has
  no horizontal overflow at 320–390 px.
