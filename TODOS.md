# TODOS.md — Open backlog

Status as of 2026-12-24. The main hardening/i18n/onboarding work and UI/UX rounds 2–6 are complete
(see [PROGRESS.md](PROGRESS.md) for verification results). The items below are known limitations or
optional follow-ups, not blockers.

## Completed follow-up — UI/UX round 6 (Today table, Awwabin, animated Now + Next rows)

- [x] Redesign the Today timetable as a semantic table (`Islamic Period | Prayer | Starts | Ends`) with fixed layout and responsive column widths; preserve all existing Today rows, notes, references, badges, light/dark, mobile and RTL behavior.
- [x] Label every row with its Islamic period icon/text (`PERIOD_META` / `PERIOD_BY_KEY`: Night / Dawn, Day, Night (day begins), Night) and store `data-period`.
- [x] Add **Awwabin** (`prayer_awwabin`, after Maghrib until Isha) to `otherTimes` and `TODAY_ORDER` after Maghrib, with its reference (`refAfterMaghrib`: after Maghrib), end reference (Isha) and note (`noteAwwabin`); overlapping the Maghrib window keeps Maghrib as the current obligatory prayer while only the live-key row is highlighted.
- [x] Animate the live row with green `currentSheenRow` + `currentPulseRow` and the next obligatory prayer row with gold `nextSheenRow` + `nextPulseRow` (next row never set on Other items); preserve the live elapsed-window progress bar and reduced-motion handling; light-theme overrides use `background-image` so sheen sizing survives.
- [x] Add 9 i18n keys (`timetablePeriod`, `timetablePrayer`, `periodNightStart`, `periodNight`, `periodDawn`, `periodDay`, `prayer_awwabin`, `refAfterMaghrib`, `noteAwwabin`) with Bengali/Arabic overrides; rebuild i18n to 30 languages × 286 keys, 0 English fallbacks.
- [x] Update test A (128 checks), mobile audit (770 passes), i18n probe, docs; bump `CACHE_VERSION` to `salah-times-v7`; rebuild `app/` (54 files).

## Completed follow-up — UI/UX round 5 (combined Today timetable + animated highlight)

- [x] Combine Other + 5 Prayers into one chronological `Today` tab (`todayTimetable`, `panel-today`, `tab-today`), keeping only `Today | 30 days` tabs below the hero (default `tab: 'today'`).
- [x] Show each item's start/end times, references/notes and Now/Next badges; keep both `fiveNote` and `otherNote` visible.
- [x] Animate the current salah / active Other window via `is-live` (`currentPulse` + `currentSheen`) with an elapsed-window progress bar updating from the clock (pre-dawn Isha uses yesterday→today window).
- [x] Gap hero fix: during sunrise→Dhuhr the hero mirrors the active Other window (Sunrise, then Duha/Ishraq) instead of showing Dhuhr as current or a "Now —" pill; heading, top Now pill, Starts/Ends, countdown label/progress and aria all describe that window and match the live Today card, while the gap line and Next pill/panel name Dhuhr; `currentPrayer`/`currentSalah` stay null.
- [x] Keep explicit Now/Next Salah pills at the top of the hero before the combined glance strip.
- [x] Update test A (126 checks), mobile audit (674 passes), i18n probe, docs; bump `CACHE_VERSION` to `salah-times-v6`; rebuild `app/`.

## Completed follow-up — UI/UX round 4 (top strip, tabs below, light/dark)

- [x] Move the combined Other + 5-prayer mini chips strip to the top of the hero with a Now / Next salah summary and current/next highlights + Now/Next badges.
- [x] Move the `Other | 5 Prayers | 30 days` tabs below the hero into the prayer-times section.
- [x] Remove the background moon and star dots from the hero card.
- [x] Add light and dark mode: header toggle, `settings.theme` persistence, pre-paint apply, `html.light` CSS overrides, light select chevron asset, `themeToggle` i18n key (277 keys, 0 fallbacks).
- [x] Keep the location chip readable beside the extra header button (brand text from 430 px).
- [x] Update test A, mobile audit, i18n probe (light screenshots/metrics), docs, bump `CACHE_VERSION` to `salah-times-v4`, rebuild `app/`.

## Completed follow-up — UI/UX round 3 (combined hero strip)

- [x] Combine the hero Other and Today 5-prayer strips into one chronological `#hero-times-strip` (`heroGlance`), removing the duplicate labels/rows.
- [x] Show explicit Now/Next badge text on current/next hero chips (existing chip highlights retained; Tarawih in Ramadan included).
- [x] Update test A, mobile audit and i18n probe for the combined strip/badges; bump `CACHE_VERSION`; rebuild `app/`; update docs.

## Current task — UI/UX round 2 (complete)

Nested checklist for the current request. Kept updated as work proceeded.

- [x] **1. Hero, tabs & Other times**
  - [x] Move the `Other / 5 Prayers / 30 days` tablist into the hero, before the hero content (Other first), keeping the existing visual design and panel/card markup.
  - [x] Default to the first tab (`Other`) and keep `5 Prayers` / `30 days` fully functional; update accessible selected state and tests.
  - [x] Show a compact **Other** times strip in the hero (reuse the existing chip design, highlight current/next Other items, include Tarawih in Ramadan).
  - [x] Keep `Today` 5-prayer strip and the current-prayer / next-prayer hero content unchanged otherwise.
  - [x] Update `salah-test-a.js`, `salah-mobile-audit2.js`, and `salah-i18n-probe.js` for the new tab order/default and hero Other strip.
- [x] **2. Compass directions & angle marks**
  - [x] Fix cardinal labels being displaced by Alpine's `:style` overriding inline `top/left` (move positions to CSS, keep rotation via Alpine).
  - [x] Put angle tick marks inside the rotating dial so ticks and N/E/S/W stay aligned at every heading.
  - [x] Verify labels are upright, inside the compass, non-overlapping, and correctly positioned with RTL; add audit/probe checks.
- [x] **3. No auto language/country selection**
  - [x] Location detection (IP/GPS) may still auto-detect location only; it must not change language or `countryCode`.
  - [x] Country selection/preview must not auto-change language, RTL, or `onbLangTouched`; language and country are independent explicit choices.
  - [x] Onboarding `Get started` uses the explicitly chosen language and only the manually chosen country; update UI hints and translations.
  - [x] Update tests/probe to assert no automatic language/country selection and explicit language selection workflows.
- [x] **4. Build, cleanup & docs**
  - [x] Clean `SCRIPTS/.profiles/` automatically after browser scripts/build (`build.bat`, test/audit/probe script shutdown).
  - [x] Rebuild `app/` and re-run `verify-assets.js`, test A, test B, mobile audit, and i18n/hero/RTL probe.
  - [x] Inspect updated screenshots, restore tracked audit screenshots, remove temporary logs/probe screenshots.
  - [x] Update `AGENTS.md` after implementation is done, plus `README.md`, `PROGRESS.md`, `TODOS.md`, `SKILLS.md`, and related docs.

## Known limitations

- [ ] **Live network in `salah-test-b.js`** — some location/search checks still call live
  Open-Meteo geocoding/forecast, BigDataCloud reverse geocoding and timeapi.io. First-run,
  onboarding and IP-fallback checks mock `fetch`/`getBrowserPosition`, but sections 1, 4, 5 and 9
  can skip/fail offline. Mock all remaining network calls for deterministic CI when convenient.
- [ ] **Legacy HTA not updated** — `prayer-time.hta` is a frozen Windows HTA copy and intentionally
  lacks the i18n, onboarding, 3-tab and hero-window work. Backport only if the HTA is still needed;
  otherwise plan its retirement.
- [ ] **Translation review** — non-English strings were machine-translated (with manual
  `overrides.json` corrections, especially Bengali, Hindi and Dutch). A native-speaker pass on long
  strings in all 30 locales (RTL, Indic, Southeast Asian) is still worthwhile; add fixes to
  `SCRIPTS/src/i18n/overrides.json`, never directly to `assets/js/i18n.js`.
- [ ] **Country capital names in onboarding** — `onbCountryInfo()` currently shows the English
  capital name (`Riyadh · Asia/Riyadh`) even in other UI languages, consistent with treating place
  names as proper names. If localized capitals are wanted, add localized capital data deliberately
  and update the tests/probe.
- [ ] **Network dependency for first-time auto-location** — IP geolocation, city search and some
  timezone lookups require the live APIs listed in the README. Offline first launch falls back to
  the device timezone and the non-persisted default; a bundled offline city/timezone dataset would
  remove that dependency.
- [ ] **Accessibility polish** — onboarding/location/settings overlays are modal (`role="dialog"`,
  `aria-modal="true"`, page scroll locked) but do not yet implement a full focus trap / focus
  restore. Add keyboard focus containment if targeting WCAG AA audits.

## Optional follow-ups

- [ ] **More edge-case timing tests** — extend the hero matrix to DST-transition days,
  high-latitude midnight-sun cases and Ramadan Tarawih visibility in a browser test (existing
  `salah-test-a.js` covers representative boundary states and high-latitude/Ramadan calculations).
- [ ] **Country data refresh** — regenerate `SCRIPTS/output/countries.txt` with
  `build-countries.js` when the UN list, capitals, timezones or default-method mappings change,
  update `COUNTRY_DATA` in `index.html`, and rerun the i18n/country tests (197 rows / 198 onboarding
  options today).
- [ ] **Cross-platform CI** — `build.bat` is Windows-only. Add a shell/CI entry point that runs
  `build-i18n.js`, `build-app.js`, `verify-assets.js`, the browser suites and the audit under
  Linux/macOS with headless Chrome (mock network for determinism).
- [ ] **Screenshot policy** — `SCRIPTS/output/screenshots/audit/*.png` are tracked but rewritten by
  every audit run. Decide whether to keep them as committed baselines (and restore after local
  runs) or untrack/ignore them and keep screenshots as CI artifacts only.
- [ ] **Optional extra languages** — adding a language only requires a `languages.json` entry,
  locale JSON (or `--auto`), overrides and test/count updates; see [SKILLS.md](SKILLS.md) §3.
