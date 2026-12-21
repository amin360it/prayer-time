/*
 * Vendors every external static asset used by prayer-time/index.html into
 * prayer-time/ASSETS/ and writes ASSETS/manifest.json.
 *
 * Usage:
 *   node SCRIPTS/tools/fetch-assets.js
 *
 * What it downloads:
 *   ASSETS/js/tailwindcss-3.4.17.js       Tailwind CSS Play CDN (browser JIT)
 *   ASSETS/js/alpinejs-3.14.9.min.js      Alpine.js 3.14.9 CDN build
 *   ASSETS/js/adhan-4.4.3.umd.min.js      Adhan.js 4.4.3 UMD bundle
 *   ASSETS/css/fonts.css                  Google Fonts CSS rewritten to local ../fonts/ URLs
 *   ASSETS/fonts/*.woff2                  Amiri 400/700 + Outfit variable (latin / latin-ext / arabic)
 *   ASSETS/licenses/*                     upstream license texts (best effort)
 *   ASSETS/manifest.json                  path + bytes + sha256 + source for every file in ASSETS
 *
 * The image assets (img/favicon.svg, img/pattern.svg, img/select-chevron.svg) were
 * extracted from inline data URIs in index.html and are kept as-is; this script
 * only records them in the manifest.
 *
 * Runtime API endpoints (Open-Meteo geocoding/forecast, BigDataCloud reverse
 * geocode, ipwho.is / ipapi.co, timeapi.io) are live services, not static
 * assets, and are deliberately not vendored.
 *
 * Requires Node 22+ (global fetch). Network access is needed only to run this.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..');   // prayer-time/
const ASSETS = path.join(ROOT, 'ASSETS');
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const FONTS_CSS_URL = 'https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Outfit:wght@300;400;500;600;700&display=swap';

const VENDOR = [
  { file: 'js/tailwindcss-3.4.17.js', url: 'https://cdn.tailwindcss.com/3.4.17', note: 'Tailwind CSS Play CDN v3.4.17 (self-contained browser JIT build)' },
  { file: 'js/alpinejs-3.14.9.min.js', url: 'https://cdn.jsdelivr.net/npm/alpinejs@3.14.9/dist/cdn.min.js', note: 'Alpine.js 3.14.9 CDN build' },
  { file: 'js/adhan-4.4.3.umd.min.js', url: 'https://cdn.jsdelivr.net/npm/adhan@4.4.3/lib/bundles/adhan.umd.min.js', note: 'Adhan.js 4.4.3 UMD bundle' },
];

const LICENSES = [
  { file: 'licenses/tailwindcss-LICENSE.txt', url: 'https://cdn.jsdelivr.net/npm/tailwindcss@3.4.17/LICENSE' },
  { file: 'licenses/alpinejs-LICENSE.md', url: 'https://raw.githubusercontent.com/alpinejs/alpine/v3.14.9/LICENSE.md' },
  { file: 'licenses/adhanjs-LICENSE.txt', url: 'https://raw.githubusercontent.com/batoulapps/adhan-js/v4.4.3/LICENSE' },
  { file: 'licenses/amiri-OFL.txt', url: 'https://raw.githubusercontent.com/google/fonts/main/ofl/amiri/OFL.txt' },
  { file: 'licenses/outfit-OFL.txt', url: 'https://raw.githubusercontent.com/google/fonts/main/ofl/outfit/OFL.txt' },
];

const LOCAL_SOURCES = {
  'img/favicon.svg': 'extracted from index.html <link rel="icon"> data URI',
  'img/pattern.svg': 'extracted from index.html body background data URI',
  'img/select-chevron.svg': 'extracted from index.html select.input background data URI',
};

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function fetchOk(url, headers) {
  const res = await fetch(url, { headers: headers || {}, redirect: 'follow' });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
  return Buffer.from(await res.arrayBuffer());
}

function writeAsset(rel, buf) {
  const dest = path.join(ASSETS, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  return dest;
}

async function vendorLibs(sources) {
  for (const item of VENDOR) {
    const buf = await fetchOk(item.url);
    writeAsset(item.file, buf);
    sources.set(item.file, item.url);
    console.log('  ' + item.file.padEnd(34) + String(buf.length).padStart(8) + ' B  <- ' + item.url);
  }
}

async function vendorFonts(sources) {
  const css = (await fetchOk(FONTS_CSS_URL, { 'User-Agent': BROWSER_UA })).toString('utf8');
  const blockRe = /\/\*\s*([\w-]+)\s*\*\/\s*@font-face\s*\{([\s\S]*?)\}/g;
  const blocks = [];
  let m;
  while ((m = blockRe.exec(css))) {
    const subset = m[1];
    const body = m[2];
    const family = (body.match(/font-family:\s*'([^']+)'/) || [])[1];
    const weight = (body.match(/font-weight:\s*(\d+)/) || [])[1] || '400';
    const url = (body.match(/url\((https:\/\/[^)]+)\)/) || [])[1];
    if (!family || !url) throw new Error('Unexpected @font-face block for subset "' + subset + '"');
    blocks.push({ subset, family, weight, url, body });
  }
  if (!blocks.length) throw new Error('No @font-face blocks parsed from Google Fonts CSS');

  // Outfit is served as a variable font: the same woff2 URL backs every weight
  // block, so name those files by family+subset only; Amiri gets weight in the name.
  const usage = new Map();
  for (const b of blocks) usage.set(b.url, (usage.get(b.url) || 0) + 1);
  const fileFor = new Map();
  for (const b of blocks) {
    if (fileFor.has(b.url)) continue;
    const name = usage.get(b.url) > 1
      ? `${slug(b.family)}-${b.subset}.woff2`
      : `${slug(b.family)}-${b.subset}-${b.weight}.woff2`;
    fileFor.set(b.url, name);
  }

  for (const [url, name] of fileFor) {
    const buf = await fetchOk(url, { 'User-Agent': BROWSER_UA });
    writeAsset('fonts/' + name, buf);
    sources.set('fonts/' + name, url);
    console.log('  ' + ('fonts/' + name).padEnd(34) + String(buf.length).padStart(8) + ' B  <- ' + url);
  }

  const header = [
    '/*',
    ' * fonts.css — self-hosted copy of the Google Fonts stylesheet used by index.html.',
    ' * Original URL: ' + FONTS_CSS_URL,
    ' * Vendored into ASSETS by SCRIPTS/tools/fetch-assets.js; font files live in ../fonts/.',
    ' * Families: Amiri (400, 700; arabic + latin + latin-ext) and Outfit (variable 300-700; latin + latin-ext).',
    ' */',
    '',
  ].join('\n');
  const outCss = blocks.map((b) => {
    const local = '../fonts/' + fileFor.get(b.url);
    const body = b.body.split(b.url).join(local).replace(/\n\s*\n/g, '\n');
    return `/* ${b.subset} */\n@font-face {${body}}`;
  }).join('\n') + '\n';
  const cssOut = header + outCss;
  writeAsset('css/fonts.css', Buffer.from(cssOut, 'utf8'));
  sources.set('css/fonts.css', FONTS_CSS_URL + ' (rewritten to local ../fonts/ URLs)');
  console.log('  ' + 'css/fonts.css'.padEnd(34) + String(Buffer.byteLength(cssOut)).padStart(8) + ' B  <- ' + FONTS_CSS_URL);
}

async function vendorLicenses(sources) {
  for (const item of LICENSES) {
    try {
      const buf = await fetchOk(item.url);
      writeAsset(item.file, buf);
      sources.set(item.file, item.url);
      console.log('  ' + item.file.padEnd(34) + String(buf.length).padStart(8) + ' B  <- ' + item.url);
    } catch (e) {
      console.warn('  WARN could not fetch ' + item.file + ': ' + e.message);
    }
  }
}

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

function writeManifest(sources) {
  const files = walk(ASSETS).map((rel) => {
    const buf = fs.readFileSync(path.join(ASSETS, rel));
    return {
      path: rel,
      bytes: buf.length,
      sha256: sha256(buf),
      source: sources.get(rel) || LOCAL_SOURCES[rel] || 'unknown',
    };
  });
  const manifest = {
    project: 'prayer-time',
    generatedAt: new Date().toISOString(),
    note: 'Static assets vendored locally for index.html. Runtime API endpoints are live services and are not vendored.',
    totalBytes: files.reduce((n, f) => n + f.bytes, 0),
    files,
  };
  fs.writeFileSync(path.join(ASSETS, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log('\n  manifest.json: ' + files.length + ' files, ' + manifest.totalBytes + ' bytes total');
}

(async () => {
  console.log('Vendoring assets into ' + ASSETS);
  fs.mkdirSync(ASSETS, { recursive: true });
  const sources = new Map();
  console.log('\nLibraries:');
  await vendorLibs(sources);
  console.log('\nFonts:');
  await vendorFonts(sources);
  console.log('\nLicenses:');
  await vendorLicenses(sources);
  console.log('\nManifest:');
  writeManifest(sources);
  console.log('Done.');
})().catch((e) => {
  console.error('FETCH ASSETS FAILED:', e && e.stack || e);
  process.exit(1);
});
