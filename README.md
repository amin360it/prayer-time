# Salah Times (`prayer-time`)

A self-contained, offline-capable Islamic prayer-times web app. The whole app lives in
**`index.html`** (markup, styles and logic inline) and loads only vendored local files — JS
libraries, CSS, SVG icons/pattern, and self-hosted **Noto** fonts — from lowercase **`assets/`**.
Open it directly from disk (`file://`) or serve it from any static host.

`app/` is the generated, self-contained deployable copy of `index.html`, `assets/`,
`manifest.webmanifest` and `sw.js`. `prayer-time.hta` is a frozen legacy Windows HTA copy and is
not part of the i18n/onboarding work.

## Features

- **24 calculation methods** — 13 major (Karachi, Muslim World League, Egyptian, ISNA/North America,
  Umm al-Qura, Dubai, Kuwait, Qatar, Singapore, Turkey, Tehran, Moonsighting Committee, Shia Ithna
  Ashari), 10 regional (JAKIM, Kemenag, Gulf, Tunisia, Algeria, Morocco, Jordan, France, Russia,
  Portugal) and **Custom** (Fajr/Isha angles). Asr is Standard (Shafi) or Hanafi; high-latitude
  rules, Shafaq, per-prayer minute adjustments, 12h/24h clock and optional seconds are supported.
- **Two timetable tabs** (tablist sits below the hero, above the panels)
  - **Today** (default) — one chronological timetable table with columns **Islamic Period |
    Prayer | Starts | Ends**, combining the five obligatory prayers with the Other times: Imsak,
    Sunrise, Duha / Ishraq, **Awwabin** (after Maghrib until Isha), Night & Islamic midnight, Witr,
    Tahajjud / Qiyam, plus **Tarawih** during Ramadan. Each row labels its Islamic period with an
    icon (Night / Dawn, Day, Night (day begins), Night), shows Arabic and prayer name, single-line
    Starts/Ends times with references, notes for Other rows, and Now/Next badges. The current salah
    (or active Other window during a gap) carries the animated green pulse + sheen, the next
    obligatory prayer carries the animated gold pulse + sheen, and the live row shows an
    elapsed-window progress bar.
  - **30 days** — per-day start–end ranges for all five obligatory prayers; the date column stays
    sticky while swiping sideways on small screens.
- **Compact current-salah hero** — opens with an explicit **Now / Next salah** summary row and one
  combined **Other + 5 Prayers** glance strip at the top (all Other times and the five prayer starts
  in chronological order, incl. Tarawih in Ramadan, with current/next highlights and explicit
  **Now**/**Next** badges). Below it shows the active prayer window with starts/ends day labels
  (yesterday/today/tomorrow), remaining time, progress bar and a gold secondary **Next prayer**
  panel. The background has no moon/star decoration. Full table rows follow in the Today tab
  below, with Qibla/sun details after them:
  - Fajr → Sunrise, Dhuhr → Asr, Asr → Maghrib, Maghrib → Isha, Isha → next day's Fajr.
  - Pre-Fajr (after midnight) the current salah is **yesterday's Isha** running until today's Fajr.
  - During the sunrise → Dhuhr gap there is no current obligatory prayer, so the hero follows the
    active Other window from the timetable (Sunrise until Duha starts, then Duha / Ishraq): the
    heading and Now pill name that window, Starts/Ends and progress match its live row, and the
    gap line + Next pill/panel point to Dhuhr (no false Dhuhr "current" heading or "Now —").
- **Qibla compass & sun card** — device-orientation compass with fallback bearings (dial, angle
  tick marks and needle rotate together while N/E/S/W labels stay upright and inside the compass at
  every heading, including RTL), plus sun / day-length details.
- **Location** — browser geolocation (BigDataCloud reverse geocode), IP fallback
  (`ipwho.is` → `ipapi.co`), city search (Open-Meteo geocoding), manual coordinates, and timezone
  resolution (`api.open-meteo.com` forecast lookup → `timeapi.io` → device timezone). The built-in
  Makkah fallback is never persisted.
- **Offline assets, installable shell & Noto typography** — all runtime CSS/JS, SVG icons/pattern
  and fonts are vendored locally (no CDN or Google Fonts requests). Typography uses self-hosted
  **Noto Sans** (Latin/Cyrillic/Greek/Vietnamese), **Noto Sans Arabic / Naskh Arabic**, **Noto
  Nastaliq Urdu**, **Noto Sans Bengali**, **Noto Sans Devanagari** and **Noto Sans Thai**.
  `manifest.webmanifest` + `sw.js` pre-cache the app shell and every manifest asset when hosted
  over http(s), so subsequent launches work offline; `file://` works directly without a server.
- **30-language UI & all-country selection**
  - Languages: `en, ar, ur, fa, ps, bn, hi, id, ms, tr, fr, es, de, pt, it, nl, ru, bs, sq, az, uz,
    zh, ja, ko, sw, ha, so, th, vi, tl` - 286 UI keys, English default, Bengali second.
  - RTL for `ar, ur, fa, ps` (mirrored drawer, selects, sticky date column and logical spacing).
  - Dates, times and Hijri dates are formatted with `Intl` in the active locale using Latin digits
    (`-u-nu-latn`).
  - Proper names are not translated: language options always show native names, and calculation
    method names/regions stay English (only method notes/rules are localized).
  - Embedded **197-country** dataset (192 UN members + `XK`, `PS`, `TW`, `VA`, `EH`) with capital,
    coordinates, IANA timezone, default method and language.
- **First-visit onboarding** — pick a language, pick a country (previews capital/timezone and
  default method), or use current location / skip. Language and country are **independent explicit
  choices**: neither is auto-selected, a country pick never changes the language or RTL, a language
  pick never changes the country, and "Get started" applies the chosen language plus only the
  manually selected country's capital/default method. Location detection (IP/GPS) only detects the
  location; Escape does not dismiss onboarding.
- **Light & dark mode** — a header toggle switches the full UI between dark (default) and light
  themes (`html.light`), updates the browser `theme-color`, and persists `theme` in settings.
- **Persistence** — `localStorage` keys `salah.settings.v1` and `salah.location.v1`, with schema
  sanitization, corrupt-storage recovery, a visible warning when storage is unavailable, immediate
  writes, multi-tab `storage` sync and a `pagehide` flush. **Reset preferences** preserves `lang`,
  `countryCode` and `onboarded` and restores the country-default method and time format.

## Quick start

- **Run locally:** open `index.html` in a modern browser (works from `file://`). No dev server,
  bundler or npm install is needed.
- **Deploy:** upload the generated `app/` folder as-is (`app/index.html`, `app/assets/`,
  `app/manifest.webmanifest`, `app/sw.js`; all relative paths). Works on static hosts and from
  `file://`; over http(s) the service worker caches the shell and assets for offline relaunch.
- **Rebuild after edits:** run `build.bat` (Windows) or the individual commands below.

```bash
# From the project root (Node 22+ required; tests need Chrome + CDP)
node SCRIPTS/tools/build-i18n.js           # rebuild assets/js/i18n.js + manifest entry
node SCRIPTS/tools/build-app.js            # rebuild standalone app/
node SCRIPTS/tools/verify-assets.js        # offline manifest + local-reference check
node SCRIPTS/tests/salah-test-a.js         # timing, hero accuracy, i18n, storage, multi-tab
node SCRIPTS/tests/salah-test-b.js         # location flows, onboarding, persistence
node SCRIPTS/audit/salah-mobile-audit2.js  # 16-viewport responsive audit + screenshots
node SCRIPTS/probes/salah-i18n-probe.js    # i18n/onboarding/hero/RTL probe
```

`build.bat` runs `build-i18n.js` → `build-app.js` → `verify-assets.js` and fails fast; it also removes
the ephemeral `SCRIPTS/.profiles/` folder on success and failure, and every browser script cleans up
its own profile directory on exit (removing `.profiles/` when empty) via `SCRIPTS/lib/paths.js`. See
[SCRIPTS/README.md](SCRIPTS/README.md) for every script and option, and [SKILLS.md](SKILLS.md) for
step-by-step maintenance playbooks.

## Runtime APIs (online only)

Static assets are fully local; these live hosts are the only runtime network calls (and are
deliberately not vendored):

| Host | Used for |
| --- | --- |
| `geocoding-api.open-meteo.com` | City search results |
| `api.open-meteo.com` | Timezone lookup by coordinates when a city timezone is missing |
| `api.bigdatacloud.net` | Reverse geocoding of browser GPS coordinates |
| `ipwho.is` | Primary approximate IP location |
| `ipapi.co` | Secondary IP location fallback |
| `timeapi.io` | Timezone lookup fallback by coordinates |

Nominatim is not used. If the network is unavailable, saved/default location and device timezone
fallbacks keep the app usable, and all UI/assets load locally.

## Browser support

Modern evergreen browsers with `Intl.DateTimeFormat`, `localStorage`, `fetch`, `AbortController`,
CSS grid/flex and (optionally) geolocation/device-orientation APIs. Offline shell caching additionally
uses Service Workers and the Web App Manifest when served over http(s); `file://` needs neither.
Verification uses headless Chrome via CDP; set `CHROME_PATH` if Chrome is not at the default
Windows path.

## Project layout

```
index.html                  Primary app (markup, CSS, JS inline) — edit this
manifest.webmanifest        Web app manifest (local SVG icon, standalone display/theme)
sw.js                       Offline-first service worker (caches index + manifest assets)
assets/                     Vendored local runtime assets (lowercase only), see assets/README.md
app/                        GENERATED standalone deployable copy (index + manifest + sw + assets)
build.bat                   Windows one-shot build (i18n → app → verify)
SCRIPTS/                    Build tools, tests, audit/probes, i18n source, generated output
prayer-time.hta             Frozen legacy HTA copy (no i18n/onboarding changes)
```

Documentation:

- [SKILLS.md](SKILLS.md) — repeatable maintenance playbooks (translations, countries, hero,
  onboarding, assets, release).
- [AGENTS.md](AGENTS.md) — repository conventions and rules for AI agents/contributors.
- [PROGRESS.md](PROGRESS.md) — current status and recorded verification results.
- [TODOS.md](TODOS.md) — known limitations and optional follow-ups.
- [assets/README.md](assets/README.md) — asset inventory, provenance, licensing and manifest checks.
- [SCRIPTS/README.md](SCRIPTS/README.md) — tools, tests, audit, probes and generated output.
- [SCRIPTS/archive/README.md](SCRIPTS/archive/README.md) — historical archived scripts/snapshots.

Third-party libraries, fonts and licenses are vendored under `assets/`; see `assets/licenses/`.
