/*
 * Builds the standalone deployable web app in /app.
 *
 * Usage:
 *   node SCRIPTS/tools/build-app.js
 *
 * Copies index.html, the web app manifest, the offline service worker and the
 * complete assets/ tree (js, css, fonts, img, licenses, manifest) into app/
 * with relative paths preserved, so app/ can be uploaded to any static host
 * as-is (also works from file://; the service worker activates over http(s)).
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const APP = path.join(ROOT, 'app');
const SRC_assets = path.join(ROOT, 'assets');
const OUT_assets = path.join(APP, 'assets');

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dest, ent.name);
    if (ent.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

fs.rmSync(APP, { recursive: true, force: true });
fs.mkdirSync(APP, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'index.html'), path.join(APP, 'index.html'));
for (const file of ['manifest.webmanifest', 'sw.js']) {
  const src = path.join(ROOT, file);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(APP, file));
}
copyDir(SRC_assets, OUT_assets);

let count = 0;
(function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    count += ent.isFile() ? 1 : 0;
    if (ent.isDirectory()) walk(path.join(dir, ent.name));
  }
})(APP);

console.log('Built standalone app in app/ (' + count + ' files)');
