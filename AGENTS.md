# AGENTS.md — Salah Times (prayer-time)

Guidance for AI agents working in this repository.

## Project overview

**Salah Times** is an offline-capable Islamic prayer-times web app (single-page, no bundler, no npm
dependencies). The primary source is **`index.html`** — a self-contained Alpine.js + Tailwind page
using a vendored **Adhan.js 4.4.3** calculation engine. `prayer-time.hta` is a legacy Windows HTA copy
and does not include the i18n/onboarding work; keep `index.html` as the source of truth.

The source tree has small Node build scripts (generated translation bundle, standalone `app/`
export, asset verification), run together by `build.bat`. Runtime assets live in **lowercase
`assets/`** (never `ASSETS/`), and `app/` is the self-contained deployable copy of `index.html` +
`assets/` with relative paths.

Key features:

- Prayer times for all 24 calculation methods, live countdown, Qibla compass, high-latitude rules,
  Ramadan handling, and a 30-day timetable.
- Three timetable tabs: **5 Prayers** (each obligatory prayer with start–end window), **Other**
  (Imsak, Sunrise, Duha/Ishraq, night & Islamic midnight, Witr, Tahawwuj, Tarawih in Ramadan), and
  **30 days** (start–end ranges for all five prayers).
- Hero card shows the **current prayer window** while one is active (name, start, end, time remaining,
  progress), falling back to the next prayer during the sunrise–Dhuhr gap (including Isha after
  midnight running until today's Fajr).
- Location system: IP auto-locate, city search, manual coordinates, country defaults, timezone lookup
  fallbacks, and validated persisted location.
- Settings persisted to `localStorage` under `salah.settings.v1` and `salah.location.v1`, with
  sanitization, corrupt-storage recovery, blocked-storage warning, and multi-tab `storage` sync.
- i18n: 30 languages / 276 keys (UI strings in `assets/js/i18n.js` generated from
  `SCRIPTS/src/i18n/*.json`). **Default language is English (`en`); Bengali (`bn`, Bangladesh) is
  second in the language list.** The UI wires translations through `t()` in JS, `x-text="t(...)"` in
  Alpine templates, and a static-DOM pass (`translateStaticDom`) that maps English text/attributes
  to message keys. RTL languages set `<html dir="rtl">`; dates/hijri use `Intl` with the active
  locale. A first-run onboarding modal lets users pick language/country or auto-locate.

## File map

```
index.html                     Primary app (markup, CSS, JS all inline)
build.bat                      Windows build: rebuild i18n, rebuild app/, verify assets
prayer-time.hta                Legacy Windows desktop copy (not i18n-wired)
app/                           GENERATED standalone deployable app (index.html + assets/)
assets/                        Vendored runtime assets (manifest.json + licenses); lowercase only
  js/i18n.js                   GENERATED translations — do not edit by hand
  js/adhan-4.4.3.umd.min.js    Prayer calculation engine
  js/alpinejs-3.14.9.min.js    Reactivity
  js/tailwindcss-3.4.17.js     CSS utilities (offline build)
  css/fonts.css, fonts/, img/  Local fonts and icons
SCRIPTS/
  src/i18n/en.json             English message keys (source of truth for keys)
  src/i18n/<lang>.json          Translations for each language
  src/i18n/languages.json      Language metadata (code, native, locale, rtl)
  src/i18n/overrides.json      Manual translation corrections re-applied on every build
  tools/build-i18n.js          Regenerate assets/js/i18n.js from locale files + overrides
  tools/build-app.js           Rebuild standalone deployable app/ folder (index.html + assets)
  tools/build-countries.js     Regenerate the COUNTRY_DATA block in index.html
  tools/fetch-assets.js        Re-vendor external libraries/fonts/licenses + manifest (network)
  tools/verify-assets.js       Offline asset integrity/checksum check
  lib/paths.js                 Shared project paths + Chrome path override
  tests/salah-test-a.js        Browser tests: timing methods, tabs, persistence, multi-tab sync
  tests/salah-test-b.js        Browser tests: location search/manual/fallbacks/locateMe
  audit/salah-mobile-audit2.js Responsive layout audit at 16 viewport widths
  output/logs/, output/screenshots/, .profiles/   Generated test artifacts
```

## Commands

```bash
# Run the app: open index.html directly (file:// works). Tests drive Chrome via CDP.

node SCRIPTS/tools/verify-assets.js          # asset manifest + local references check
node SCRIPTS/tests/salah-test-a.js           # timing, tabs, storage, multi-tab suite
node SCRIPTS/tests/salah-test-b.js           # location suite (uses live search APIs)
node SCRIPTS/audit/salah-mobile-audit2.js    # mobile/desktop viewport layout audit

node SCRIPTS/tools/build-i18n.js             # rebuild assets/js/i18n.js after editing JSON
node SCRIPTS/tools/build-i18n.js --auto      # machine-translate missing keys (network, build-time)
node SCRIPTS/tools/build-i18n.js --auto --fix-placeholders
node SCRIPTS/tools/build-i18n.js --refresh   # re-translate all locales (overrides.json re-applied)
node SCRIPTS/tools/build-app.js              # rebuild standalone app/ after editing index.html/assets
```

Windows one-shot build (from cmd or PowerShell): `build.bat` runs `build-i18n.js`, `build-app.js`,
and `verify-assets.js` in order and exits non-zero if any step fails. From Git Bash run
`cmd //c build.bat`.

`app/` is the complete standalone deployable web app (`app/index.html` + `app/assets/...` with
relative paths). Rebuild it with `node SCRIPTS/tools/build-app.js` (or `build.bat`) after any change
to `index.html`, `assets/`, or translations. It can be uploaded as-is to any static host and also
works from `file://`. Never edit files under `app/` by hand.

Chrome defaults to `C:/Program Files/Google/Chrome/Application/chrome.exe`; override with
`CHROME_PATH`. Node 22+ is required (global `fetch`, `WebSocket`). Test suites spawn headless Chrome
and use temporary profiles under `SCRIPTS/.profiles/`.

## Conventions & rules

- **Single-file app**: edit `index.html` directly. No bundler, no npm dependencies.
- **Lowercase assets**: all paths are `assets/...` (case-sensitive hosts like GitHub Pages/Linux
  reject `ASSETS`). Keep the folder name lowercase; on Windows/git, case-only renames can look
  unchanged locally — verify with `git ls-files` if assets seem to disappear.
- **Offline assets**: never reference CDNs or remote fonts in `index.html`. Only runtime API hosts
  are allowed (Open-Meteo, BigDataCloud, ipwho.is, ipapi.co, timeapi.io). After changing assets,
  update `assets/manifest.json` hashes (or rerun `fetch-assets.js` / `build-i18n.js`);
  `verify-assets.js` must pass.
- **Translations**: add new UI strings as keys in `SCRIPTS/src/i18n/en.json`, wire them with
  `t('key')` (or `x-text="t('key')"`), then run `node SCRIPTS/tools/build-i18n.js`. Never edit
  `assets/js/i18n.js` by hand. Keep English values byte-identical to the strings the tests assert.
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
  abbreviations and hyphen-joins full-word locales (e.g. দক্ষিণ-পশ্চিম).
- **Prayer windows**: Fajr→Sunrise, Dhuhr→Asr, Asr→Maghrib, Maghrib→Isha, Isha→next Fajr. The hero
  card's `currentPrayer` must reflect the running window (including Isha after midnight from
  yesterday's Isha to today's Fajr) and be null during the sunrise→Dhuhr gap.
- **Storage**: validate/sanitize everything read from `localStorage`; never persist the built-in
  Makkah fallback (`source: 'default'`); persist settings immediately on input/change; keep tabs in
  sync via the `storage` event and flush on `pagehide`.
- **Tests act as the spec**: before finishing a change, run the relevant suite above. Tests force
  English (`waitReady` sets `lang='en'` and closes onboarding in memory) because they assert English
  UI strings — preserve that helper when editing tests. Restore modified test expectations only when
  the behavior intentionally changed, and report checks that could not run (e.g. network-dependent
  ones) as limitations.
- **Generated artifacts** under `SCRIPTS/output/` and `SCRIPTS/.profiles/` are not source; avoid
  committing large profile folders.
