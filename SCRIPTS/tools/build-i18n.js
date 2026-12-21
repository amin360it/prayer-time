/*
 * Builds ASSETS/js/i18n.js from SCRIPTS/src/i18n/*.json and updates
 * ASSETS/manifest.json.
 *
 * Usage:
 *   node SCRIPTS/tools/build-i18n.js            # build from existing locale files
 *   node SCRIPTS/tools/build-i18n.js --auto     # machine-translate missing locale files/keys first
 *   node SCRIPTS/tools/build-i18n.js --refresh  # re-translate every locale from scratch (keeps overrides.json)
 *   node SCRIPTS/tools/build-i18n.js --auto --fix-placeholders  # re-translate placeholder strings the engine mangled
 *
 * Source of truth:
 *   SCRIPTS/src/i18n/languages.json   code, native name, English name, BCP-47 locale, RTL flag
 *   SCRIPTS/src/i18n/en.json          complete English key set (all other locales fall back to it)
 *   SCRIPTS/src/i18n/<code>.json      translations (generated once with --auto, then editable by hand)
 *   SCRIPTS/src/i18n/overrides.json   optional per-locale manual corrections, re-applied on every build
 *
 * Machine translation uses Google Translate's public web endpoint only at build time
 * (no API key); the shipped app is 100% offline for UI strings. Placeholders like
 * {name} are validated; any mismatch falls back to English.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'SCRIPTS', 'src', 'i18n');
const ASSETS = path.join(ROOT, 'ASSETS');
const OUT = path.join(ASSETS, 'js', 'i18n.js');
const MANIFEST = path.join(ASSETS, 'manifest.json');

const args = new Set(process.argv.slice(2));
const AUTO = args.has('--auto') || args.has('--refresh');
const REFRESH = args.has('--refresh');
const FIX_PLACEHOLDERS = args.has('--fix-placeholders');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const languages = JSON.parse(fs.readFileSync(path.join(SRC, 'languages.json'), 'utf8'));
const en = JSON.parse(fs.readFileSync(path.join(SRC, 'en.json'), 'utf8'));
const keys = Object.keys(en);
let overrides = {};
try { overrides = JSON.parse(fs.readFileSync(path.join(SRC, 'overrides.json'), 'utf8')); } catch (_) {}

const placeholderRe = /\{([a-zA-Z0-9_]+)\}/g;
function placeholders(s) { return [...new Set(String(s).match(/\{[a-zA-Z0-9_]+\}/g) || [])].sort().join(','); }
function hasPlaceholders(s) { return placeholders(s) !== ''; }

// Replace {placeholders} with unlikely sentinel tokens before machine translation.
// The engine tends to translate placeholder names ({name} -> {الاسم}); opaque
// uppercase tokens survive intact and are restored after translation.
function protectPlaceholders(s) {
  const map = [];
  const out = String(s).replace(placeholderRe, (_, name) => {
    const token = 'QZX' + name.toUpperCase() + 'QZX';
    map.push([token, '{' + name + '}']);
    return token;
  });
  return { out, map };
}
function restorePlaceholders(s, map) {
  let r = String(s);
  for (const [token, orig] of map) r = r.split(token).join(orig);
  return r;
}

async function translateBatch(gtx, strings) {
  // Keep URL length safely below common 8 KB limits.
  const chunks = [];
  let cur = [], len = 0;
  for (const s of strings) {
    const enc = encodeURIComponent(s);
    if (cur.length && (len + enc.length + 16 > 6200 || cur.length >= 28)) { chunks.push(cur); cur = []; len = 0; }
    cur.push(s); len += enc.length + 4;
  }
  if (cur.length) chunks.push(cur);
  const out = [];
  for (const chunk of chunks) {
    const protectedChunk = chunk.map(protectPlaceholders);
    const url = 'https://translate.googleapis.com/translate_a/t?client=gtx&sl=en&tl=' + encodeURIComponent(gtx) + '&' +
      protectedChunk.map((p) => 'q=' + encodeURIComponent(p.out)).join('&');
    let done = false, lastErr;
    for (let attempt = 0; attempt < 5 && !done; attempt++) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(25000) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        const arr = typeof j === 'string' ? [j] : j;
        if (!Array.isArray(arr) || arr.length !== chunk.length || arr.some((x) => typeof x !== 'string')) {
          throw new Error('unexpected response shape for ' + chunk.length + ' strings: ' + JSON.stringify(j).slice(0, 160));
        }
        out.push(...arr.map((t, i) => restorePlaceholders(t, protectedChunk[i].map)));
        done = true;
      } catch (e) {
        lastErr = e;
        await sleep(700 * (attempt + 1));
      }
    }
    if (!done) throw new Error('translate failed (' + gtx + '): ' + (lastErr && lastErr.message));
    await sleep(160);
  }
  return out;
}

async function ensureLocale(lang) {
  const file = path.join(SRC, lang.code + '.json');
  let dict = null;
  if (!REFRESH && fs.existsSync(file)) {
    try { dict = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { dict = null; }
  }
  if (lang.code === 'en') {
    dict = Object.assign({}, en);
  } else {
    if (dict && FIX_PLACEHOLDERS) {
      for (const k of keys) {
        if (hasPlaceholders(en[k]) && (dict[k] === en[k] || placeholders(dict[k]) !== placeholders(en[k]))) delete dict[k];
      }
    }
    const missing = keys.filter((k) => !dict || typeof dict[k] !== 'string' || !dict[k].trim());
    if (missing.length) {
      if (!AUTO) {
        console.warn('  WARN ' + lang.code + ': missing ' + missing.length + ' keys and --auto not given; using English fallback');
      } else {
        process.stdout.write('  ' + lang.code + ': translating ' + missing.length + ' strings… ');
        const translated = await translateBatch(lang.gtx, missing.map((k) => en[k]));
        dict = dict || {};
        missing.forEach((k, i) => { dict[k] = translated[i]; });
        console.log('done');
      }
    }
    if (dict) {
      // Overlay manual corrections.
      const ov = overrides[lang.code] || {};
      for (const k of keys) {
        if (typeof ov[k] === 'string') dict[k] = ov[k];
        else if (typeof dict[k] !== 'string' || !dict[k].trim()) dict[k] = en[k];
      }
      // Validate placeholders; fall back for malformed entries.
      let fixed = 0;
      for (const k of keys) {
        if (placeholders(dict[k]) !== placeholders(en[k])) {
          console.warn('\n  WARN ' + lang.code + '.' + k + ': placeholder mismatch, falling back to English (' + JSON.stringify(dict[k]).slice(0, 80) + ')');
          dict[k] = en[k]; fixed++;
        }
      }
      // Keep key order identical to en.json.
      const ordered = {};
      for (const k of keys) ordered[k] = dict[k];
      fs.writeFileSync(file, JSON.stringify(ordered, null, 2) + '\n', 'utf8');
    }
  }
  return dict || Object.assign({}, en);
}

function updateManifest() {
  let manifest = { project: 'prayer-time', files: [] };
  try { manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')); } catch (_) {}
  if (!Array.isArray(manifest.files)) manifest.files = [];
  const buf = fs.readFileSync(OUT);
  const entry = {
    path: 'js/i18n.js',
    bytes: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    source: 'generated from SCRIPTS/src/i18n/*.json by SCRIPTS/tools/build-i18n.js'
  };
  const idx = manifest.files.findIndex((f) => f.path === entry.path);
  if (idx >= 0) manifest.files[idx] = entry; else manifest.files.push(entry);
  manifest.files.sort((a, b) => a.path.localeCompare(b.path));
  manifest.totalBytes = manifest.files.reduce((n, f) => n + f.bytes, 0);
  manifest.generatedAt = new Date().toISOString();
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}

(async () => {
  console.log('Building i18n for ' + languages.length + ' languages (' + keys.length + ' keys)…');
  const messages = {};
  let fallbacks = 0;
  for (const lang of languages) {
    const dict = await ensureLocale(lang);
    messages[lang.code] = {};
    let missing = 0;
    for (const k of keys) {
      if (typeof dict[k] === 'string' && dict[k].trim()) messages[lang.code][k] = dict[k];
      else { messages[lang.code][k] = en[k]; missing++; fallbacks++; }
    }
    if (missing) console.log('  ' + lang.code + ': ' + missing + ' English fallbacks');
  }
  const meta = languages.map(({ code, native, english, locale, rtl }) => ({ code, native, english, locale, rtl: !!rtl }));
  const out = [
    '/*',
    ' * Salah Times UI translations — generated file, do not edit by hand.',
    ' * Source: SCRIPTS/src/i18n/*.json via SCRIPTS/tools/build-i18n.js',
    ' * Languages: ' + meta.length + ' · Keys per language: ' + keys.length,
    ' * Loaded locally from ASSETS/js/i18n.js; no network access is needed at runtime.',
    ' */',
    'window.SALAH_I18N = {',
    '  languages: ' + JSON.stringify(meta) + ',',
    '  messages: ' + JSON.stringify(messages),
    '};',
    ''
  ].join('\n');
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, out, 'utf8');
  updateManifest();
  console.log('Wrote ' + path.relative(ROOT, OUT) + ' (' + Buffer.byteLength(out) + ' bytes), English fallbacks total: ' + fallbacks);
  console.log('Manifest updated: ' + path.relative(ROOT, MANIFEST));
})().catch((e) => { console.error('BUILD I18N FAILED:', e && e.stack || e); process.exit(1); });
