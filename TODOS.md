# TODOS.md — Open backlog

Status as of 2026-12-22. The main hardening/i18n/onboarding work is complete (see
[PROGRESS.md](PROGRESS.md) for verification results). The items below are known limitations or
optional follow-ups, not blockers.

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
