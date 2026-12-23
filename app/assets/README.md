# `assets/` — vendored runtime assets

Everything the app needs at runtime (outside `index.html` itself and the root-level
`manifest.webmanifest` / `sw.js` offline shell files) lives in this **lowercase** folder and is
served with **relative** paths (`assets/...`), so `index.html` works from `file://` and from any
sub-path on a static host. Never rename this folder to `ASSETS/` and never reference `/assets/...`
(absolute paths break `file://` and sub-path hosting). No CSS, JS, font, icon or image is loaded
from a CDN or Google Fonts.

## Contents

| Path | What it is | Source / notes |
| --- | --- | --- |
| `js/adhan-4.4.3.umd.min.js` | Prayer-time calculation engine | Adhan.js 4.4.3 UMD bundle |
| `js/alpinejs-3.14.9.min.js` | Reactive UI runtime (`defer`) | Alpine.js 3.14.9 CDN build |
| `js/tailwindcss-3.4.17.js` | Utility CSS (browser JIT build) | Tailwind CSS Play CDN 3.4.17, vendored |
| `js/i18n.js` | **Generated** translation bundle (`window.SALAH_I18N`) | Built from `SCRIPTS/src/i18n/*.json` by `SCRIPTS/tools/build-i18n.js` — do not edit by hand |
| `css/fonts.css` | `@font-face` declarations rewritten to local `../fonts/` URLs | Google Fonts CSS for 7 Noto families (variable weights, all subsets) |
| `fonts/noto-*.woff2` | Self-hosted Noto fonts (30 files, 1,490,156 bytes): Noto Sans 300–700, Noto Sans Arabic 400–700, Noto Naskh Arabic 400–700, Noto Nastaliq Urdu 400–700, Noto Sans Bengali 400–700, Noto Sans Devanagari 400–700, Noto Sans Thai 400–700 | Latin/Cyrillic/Greek/Vietnamese, Arabic/math/symbols, Bengali, Devanagari and Thai subsets |
| `img/favicon.svg`, `img/pattern.svg`, `img/select-chevron.svg`, `img/select-chevron-light.svg` | Favicon, background pattern and dark/light select chevrons | Extracted from former inline data URIs in `index.html`; light chevron added for the light theme |
| `licenses/*` | 10 upstream license texts: Adhan.js, Alpine.js, Tailwind CSS and OFL texts for all 7 Noto families | Keep with redistributed assets |
| `manifest.json` | Integrity manifest: `path`, `bytes`, `sha256` and `source` for every file above | Regenerated/updated by the asset and i18n build tools |

`assets/README.md` and `assets/manifest.json` themselves are not listed in the manifest.
There are currently **49 manifest files / 2,542,901 bytes** (30 font files, 4 JS bundles, 4 SVGs,
`fonts.css`, 10 licenses). The generated translation bundle (`js/i18n.js`, 531,833 bytes; 30
languages × 277 keys) is rebuilt whenever translations change. The root
`manifest.webmanifest` and `sw.js` provide the installable/offline app shell for http(s) hosting.

## Manifest and integrity checks

```bash
node SCRIPTS/tools/verify-assets.js
```

The offline verifier:

1. Checks every file under `assets/` (except `manifest.json` and this `README.md`) is listed in
   `manifest.json` with matching byte length and SHA-256, and every listed file exists.
2. Resolves every local `href`/`src` and inline CSS `url(...)` in `index.html`, requiring relative
   paths that stay inside the project and exist on disk.
3. Rejects CDN / Google Fonts static references and inline `data:image/svg+xml` markup, and allows
   only the documented runtime API hosts plus the SVG namespace / Adhan attribution link.
4. Validates `css/fonts.css` (30 `@font-face` blocks across the 7 Noto families, relative
   `../fonts/*.woff2` URLs, all 30 font files referenced, no remote/absolute URLs).
5. Checks the root web manifest link/file and offline service-worker registration/`sw.js` exist.

The check currently reports **103 passed, 0 failed**.

Run it after any change under `assets/` or `index.html`; it is the last step of `build.bat`.

## Runtime APIs (not vendored)

External static libraries/fonts are vendored, but these live services are intentionally called at
runtime and are allow-listed by `verify-assets.js`:

- `geocoding-api.open-meteo.com` — city search.
- `api.open-meteo.com` — timezone lookup by coordinates.
- `api.bigdatacloud.net` — reverse geocoding of browser GPS coordinates.
- `ipwho.is` (primary) and `ipapi.co` (fallback) — approximate IP location.
- `timeapi.io` — timezone lookup fallback by coordinates.

Nominatim is not used. If you add another static asset, place it here, reference it relatively as
`assets/...`, add/update its manifest entry (or re-vendor with `SCRIPTS/tools/fetch-assets.js` when
network is available), and rerun `verify-assets.js` and `build-app.js`.

## Rebuilding / re-vendoring

```bash
node SCRIPTS/tools/build-i18n.js      # rebuild js/i18n.js + update its manifest entry (no network)
node SCRIPTS/tools/fetch-assets.js    # re-download Noto fonts, libraries, licenses + manifest (network)
node SCRIPTS/tools/build-app.js       # copy index + manifest + sw + assets/ into generated app/
```

Do not hand-edit `js/i18n.js`, `manifest.json` hashes, or any file under generated `app/assets/`.
Full rebuild: run `build.bat` from the project root.

## Naming caution on Windows / Git

Git on Windows can hide case-only renames. Keep paths lowercase and verify tracked casing with
`git ls-files | grep '^assets/'` (PowerShell: `git ls-files | Select-String '^assets/'`). If a
case-only rename is needed, do it in two steps (`git mv ASSETS assets-tmp` then `git mv assets-tmp
assets`) so the index records `assets/...`.
