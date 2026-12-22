/*
 * Offline asset integrity check for prayer-time.
 *
 * Usage:
 *   node SCRIPTS/tools/verify-assets.js
 *
 * Verifies:
 *   1. Every file in assets/manifest.json exists and matches its recorded bytes + sha256,
 *      and no file under assets (other than manifest.json / README.md) is unlisted.
 *   2. Every local href/src/url() referenced by index.html resolves to an existing file
 *      under assets (relative paths only — absolute "/assets/..." breaks file:// and subpath hosting).
 *   3. index.html and its inline styles no longer reference external static-asset hosts
 *      (CDNs, Google Fonts); runtime API endpoints (Open-Meteo, BigDataCloud, ipwho.is,
 *      ipapi.co, timeapi.io) are allowed and expected.
 *   4. assets/css/fonts.css only points at existing local woff2 files via relative ../fonts/ paths.
 *
 * No network access is needed. Exit code 0 = all checks passed.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..');       // prayer-time/
const assets = path.join(ROOT, 'assets');
const INDEX = path.join(ROOT, 'index.html');
const MANIFEST = path.join(assets, 'manifest.json');

const CDN_HOST_RE = /(cdn\.tailwindcss\.com|cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|cdnjs\.cloudflare\.com|ajax\.googleapis\.com|code\.jquery\.com|stackpath\.bootstrapcdn\.com|kit\.fontawesome\.com|use\.fontawesome\.com)/i;

let passes = 0;
let failures = 0;
function check(name, cond, extra) {
  if (cond) { passes++; console.log('  PASS ' + name); }
  else { failures++; console.log('  FAIL ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra).slice(0, 400) : '')); }
}

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

function walk(dir, base = '') {
  let out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (ent.name === 'manifest.json' || ent.name === 'README.md') continue;
    const rel = base ? base + '/' + ent.name : ent.name;
    if (ent.isDirectory()) out = out.concat(walk(path.join(dir, ent.name), rel));
    else out.push(rel);
  }
  return out;
}

const html = fs.readFileSync(INDEX, 'utf8');

console.log('== 1. Manifest integrity ==');
const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
const diskFiles = walk(assets);
const listed = new Map(manifest.files.map((f) => [f.path, f]));
check('manifest lists every file under assets', diskFiles.every((f) => listed.has(f)) && listed.size === diskFiles.length, {
  onDisk: diskFiles.filter((f) => !listed.has(f)), onlyInManifest: [...listed.keys()].filter((f) => !diskFiles.includes(f)),
});
for (const f of manifest.files) {
  const p = path.join(assets, f.path);
  const exists = fs.existsSync(p);
  const buf = exists ? fs.readFileSync(p) : null;
  check('manifest: ' + f.path + ' exists, bytes + sha256 match',
    exists && buf.length === f.bytes && sha256(buf) === f.sha256 && !!f.source,
    exists ? { expected: [f.bytes, f.sha256], actual: [buf.length, sha256(buf)] } : { missing: true });
}

console.log('\n== 2. index.html local asset references ==');
const attrRefs = [];
for (const m of html.matchAll(/\b(href|src)\s*=\s*"([^"]+)"/g)) attrRefs.push({ attr: m[1], ref: m[2] });
const localRefs = attrRefs.filter((r) => !/^(https?:|data:|mailto:|#|javascript:)/i.test(r.ref));
for (const r of localRefs) {
  const clean = r.ref.split(/[?#]/)[0];
  const resolved = path.resolve(ROOT, clean);
  const inside = resolved.startsWith(ROOT + path.sep) || resolved === ROOT;
  check('index.html ' + r.attr + '="' + r.ref + '" resolves inside project and exists', !clean.startsWith('/') && inside && fs.existsSync(resolved), {
    absolute: clean.startsWith('/'), resolved,
  });
}
const styleBlocks = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]);
const inlineCssUrls = styleBlocks.flatMap((css) => [...css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map((m) => m[1]));
for (const u of inlineCssUrls) {
  if (/^data:/i.test(u)) { check('inline CSS data URI left: ' + u.slice(0, 40) + '…', true); continue; }
  if (/^https?:/i.test(u)) { check('inline CSS url is local: ' + u, false); continue; }
  const resolved = path.resolve(ROOT, u);
  check('inline CSS url("' + u + '") exists', !u.startsWith('/') && fs.existsSync(resolved), { resolved });
}
check('favicon is a local SVG file', /<link[^>]+rel="icon"[^>]+href="assets\/img\/favicon\.svg"/.test(html));
check('web app manifest is local and exists', /<link[^>]+rel="manifest"[^>]+href="manifest\.webmanifest"/.test(html) && fs.existsSync(path.join(ROOT, 'manifest.webmanifest')));
check('fonts stylesheet is local (assets/css/fonts.css)', /<link[^>]+rel="stylesheet"[^>]+href="assets\/css\/fonts\.css"/.test(html));
check('Tailwind loads from local assets/js', /<script[^>]+src="assets\/js\/tailwindcss-3\.4\.17\.js"/.test(html));
check('Adhan loads from local assets/js before the app script', /<script[^>]+src="assets\/js\/adhan-4\.4\.3\.umd\.min\.js"><\/script>/.test(html));
check('Alpine loads from local assets/js with defer', /<script[^>]+defer[^>]+src="assets\/js\/alpinejs-3\.14\.9\.min\.js"/.test(html));
check('offline service worker registration is local and sw.js exists', /serviceWorker\.register\('sw\.js'\)/.test(html) && fs.existsSync(path.join(ROOT, 'sw.js')));

console.log('\n== 3. No remaining external static-asset hosts in index.html ==');
const cdnHits = [];
for (const m of html.matchAll(new RegExp(CDN_HOST_RE.source, 'gi'))) {
  const around = html.slice(Math.max(0, m.index - 60), m.index + 60).replace(/\s+/g, ' ');
  cdnHits.push(around);
}
check('index.html contains no CDN / Google Fonts host references', cdnHits.length === 0, cdnHits);
const allowedApis = ['api.open-meteo.com', 'geocoding-api.open-meteo.com', 'api.bigdatacloud.net', 'ipwho.is', 'ipapi.co', 'timeapi.io'];
const remoteUrls = [...new Set(html.match(/https?:\/\/[^\s"'`)<>]+/g) || [])];
const unexpectedRemote = remoteUrls.filter((u) => !allowedApis.some((h) => u.includes(h)) && !/^http:\/\/www\.w3\.org\//.test(u) && !/^https:\/\/github\.com\/batoulapps\/adhan-js/.test(u));
check('only runtime API endpoints (+ SVG namespace / attribution link) remain as remote URLs', unexpectedRemote.length === 0, unexpectedRemote);
check('runtime API endpoints still present (not vendored)', allowedApis.every((h) => html.includes(h)));
check('no inline data:image/svg favicon/background left in index.html markup/CSS', !/data:image\/svg\+xml/.test(html));

console.log('\n== 4. fonts.css integrity ==');
const fontsCssPath = path.join(assets, 'css', 'fonts.css');
const fontsCss = fs.readFileSync(fontsCssPath, 'utf8');
const fontUrls = [...fontsCss.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map((m) => m[1]);
const families = [...new Set([...fontsCss.matchAll(/font-family:\s*'([^']+)'/g)].map((m) => m[1]))];
const NOTO_FAMILIES = ['Noto Sans', 'Noto Sans Arabic', 'Noto Naskh Arabic', 'Noto Nastaliq Urdu', 'Noto Sans Bengali', 'Noto Sans Devanagari', 'Noto Sans Thai'];
check('fonts.css @font-face families are the 7 Noto families', NOTO_FAMILIES.every((f) => families.includes(f)) && families.length === NOTO_FAMILIES.length, families);
check('fonts.css has 30 Noto @font-face blocks (variable subsets)', (fontsCss.match(/@font-face/g) || []).length === 30, (fontsCss.match(/@font-face/g) || []).length);
const badFontUrls = fontUrls.filter((u) => /^https?:/i.test(u) || u.startsWith('/'));
check('fonts.css has no remote or absolute font URLs', badFontUrls.length === 0, badFontUrls);
for (const u of [...new Set(fontUrls)]) {
  const resolved = path.resolve(path.dirname(fontsCssPath), u);
  check('font url ' + u + ' -> existing woff2', fs.existsSync(resolved) && resolved.endsWith('.woff2') && fs.statSync(resolved).size > 1000, { resolved });
}
const referencedFonts = new Set(fontUrls.map((u) => path.basename(u)));
const diskFonts = fs.readdirSync(path.join(assets, 'fonts')).filter((f) => f.endsWith('.woff2'));
check('every font file in assets/fonts is referenced by fonts.css', diskFonts.every((f) => referencedFonts.has(f)) && diskFonts.length === 30, {
  diskFonts, referencedFonts: [...referencedFonts],
});

console.log('\n== 5. Summary ==');
const totalBytes = manifest.files.reduce((n, f) => n + f.bytes, 0);
console.log('  assets: ' + manifest.files.length + ' files, ' + totalBytes + ' bytes (' + (totalBytes / 1024).toFixed(1) + ' KB)');
console.log('  checks: ' + passes + ' passed, ' + failures + ' failed');
console.log('\n===== VERIFY assets: ' + (failures === 0 ? 'ALL CHECKS PASSED' : failures + ' FAILURE(S)') + ' =====');
process.exit(failures ? 1 : 0);
