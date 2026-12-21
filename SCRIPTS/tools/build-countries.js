/*
 * One-time generator for the embedded COUNTRIES table in index.html.
 *
 * Sources (build-time only; the app itself stays offline for country data):
 *   - restcountries dataset (capital coordinates, ISO codes, region, languages)
 *     https://raw.githubusercontent.com/restcountries/restcountries/master/src/main/resources/countriesV3.1.json
 *   - tz-lookup 6.1.25 (offline coordinate -> IANA time zone)
 *     https://unpkg.com/tz-lookup@6.1.25/tz.js
 *
 * Output: SCRIPTS/output/countries.txt  (pipe-delimited rows: code|name|capital|lat|lng|tz|method|lang)
 * Usage:  node SCRIPTS/tools/build-countries.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const OUT_DIR = path.resolve(__dirname, '..', 'output');
const OUT_FILE = path.join(OUT_DIR, 'countries.txt');

const RC_URL = 'https://raw.githubusercontent.com/restcountries/restcountries/master/src/main/resources/countriesV3.1.json';
const TZ_URL = 'https://unpkg.com/tz-lookup@6.1.25/tz.js';

const VALID_METHODS = new Set([
  'Karachi', 'MuslimWorldLeague', 'Egyptian', 'NorthAmerica', 'UmmAlQura', 'Dubai', 'Kuwait', 'Qatar',
  'Singapore', 'Turkey', 'Tehran', 'MoonsightingCommittee', 'ShiaIthnaAshari', 'JAKIM', 'Kemenag', 'Gulf',
  'Tunisia', 'Algeria', 'Morocco', 'Jordan', 'France', 'Russia', 'Portugal', 'Custom'
]);
const VALID_LANGS = new Set(['en', 'ar', 'ur', 'fa', 'ps', 'ckb', 'sd', 'bn', 'hi', 'id', 'ms', 'tr', 'fr', 'es', 'de', 'pt', 'it', 'nl', 'ru', 'bs', 'sq', 'az', 'uz', 'zh', 'ja', 'ko', 'sw', 'ha', 'so', 'th', 'vi', 'tl']);

/* Calculation method per ISO2 (defaults to MuslimWorldLeague). */
const METHOD = {
  SA: 'UmmAlQura', BH: 'UmmAlQura', OM: 'UmmAlQura', YE: 'UmmAlQura', PS: 'UmmAlQura',
  AE: 'Dubai', KW: 'Kuwait', QA: 'Qatar', JO: 'Jordan', LB: 'ShiaIthnaAshari', IQ: 'ShiaIthnaAshari',
  IR: 'Tehran', TR: 'Turkey',
  PK: 'Karachi', IN: 'Karachi', BD: 'Karachi', AF: 'Karachi', LK: 'Karachi', NP: 'Karachi', BT: 'Karachi', MV: 'Karachi',
  ID: 'Kemenag', MY: 'JAKIM', BN: 'JAKIM', SG: 'Singapore',
  EG: 'Egyptian', SD: 'Egyptian', LY: 'Egyptian', SY: 'Egyptian',
  TN: 'Tunisia', DZ: 'Algeria', MA: 'Morocco', EH: 'Morocco',
  GB: 'MoonsightingCommittee', IE: 'MoonsightingCommittee',
  FR: 'France', MC: 'France', PT: 'Portugal', RU: 'Russia', BY: 'Russia',
  US: 'NorthAmerica', CA: 'NorthAmerica'
};

/* UI language per ISO2 (every country maps to a supported locale; English is the fallback). */
const LANG = {
  // Arabic
  SA: 'ar', AE: 'ar', BH: 'ar', KW: 'ar', QA: 'ar', OM: 'ar', YE: 'ar', JO: 'ar', LB: 'ar', SY: 'ar', IQ: 'ar', PS: 'ar',
  EG: 'ar', SD: 'ar', LY: 'ar', TN: 'ar', DZ: 'ar', MA: 'ar', MR: 'ar', EH: 'ar', KM: 'ar', TD: 'ar', DJ: 'ar', ER: 'ar',
  // South / Central Asia
  PK: 'ur', IN: 'hi', BD: 'bn', AF: 'ps', IR: 'fa', TJ: 'fa', NP: 'hi',
  ID: 'id', MY: 'ms', BN: 'ms', SG: 'ms',
  TR: 'tr', CY: 'tr', AZ: 'az', UZ: 'uz', TM: 'uz', KZ: 'ru', KG: 'ru', RU: 'ru', BY: 'ru',
  // East & Southeast Asia
  CN: 'zh', JP: 'ja', KR: 'ko', KP: 'ko', TH: 'th', VN: 'vi', PH: 'tl', TL: 'pt',
  // Africa
  TZ: 'sw', KE: 'sw', UG: 'sw', RW: 'sw', SO: 'so', NG: 'ha', NE: 'ha',
  // Europe
  FR: 'fr', MC: 'fr', LU: 'fr', BE: 'nl', NL: 'nl', SR: 'nl',
  ES: 'es', MX: 'es', GT: 'es', HN: 'es', SV: 'es', NI: 'es', CR: 'es', PA: 'es', CO: 'es', VE: 'es', EC: 'es',
  PE: 'es', BO: 'es', PY: 'es', UY: 'es', AR: 'es', CL: 'es', DO: 'es', CU: 'es', GQ: 'es',
  DE: 'de', AT: 'de', CH: 'de', LI: 'de',
  IT: 'it', SM: 'it', VA: 'it',
  PT: 'pt', BR: 'pt', AO: 'pt', MZ: 'pt', CV: 'pt', GW: 'pt', ST: 'pt',
  BA: 'bs', HR: 'bs', RS: 'bs', ME: 'bs',
  AL: 'sq', XK: 'sq', MK: 'sq',
  // Francophone Africa & Americas & Oceania
  SN: 'fr', CI: 'fr', ML: 'fr', BF: 'fr', TG: 'fr', BJ: 'fr', GN: 'fr', CD: 'fr', CG: 'fr', GA: 'fr', CM: 'fr', CF: 'fr',
  MG: 'fr', MU: 'fr', SC: 'fr', BI: 'fr', HT: 'fr', VU: 'fr',
  // Other commonly listed countries / territories
  EH: 'ar', XK: 'sq', TW: 'zh'
};

/* Fixes for tz-lookup outliers (capital coordinates near time-zone borders). */
const TZ_FIX = {
  EH: 'Africa/El_Aaiun', GD: 'America/Grenada', LC: 'America/St_Lucia',
  TL: 'Asia/Dili', VN: 'Asia/Ho_Chi_Minh'
};

function langFor(c) {
  if (LANG[c.cca2]) return LANG[c.cca2];
  // Francophone countries in Africa (French is an official language) fall back to French.
  if (c.region === 'Africa' && Object.keys(c.languages || {}).includes('fra')) return 'fr';
  return 'en';
}

function methodFor(c) {
  return METHOD[c.cca2] || 'MuslimWorldLeague';
}

(async () => {
  console.log('Fetching country dataset…');
  const rc = await (await fetch(RC_URL, { signal: AbortSignal.timeout(30000) })).json();
  console.log('restcountries entries:', rc.length);
  const tzSrc = await (await fetch(TZ_URL, { signal: AbortSignal.timeout(30000) })).text();
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(tzSrc + '\nthis.tzlookup = tzlookup;', sandbox);
  const tzlookup = sandbox.tzlookup;
  if (typeof tzlookup !== 'function') throw new Error('tz-lookup failed to load');

  const pick = rc.filter((c) => c.unMember || ['PS', 'VA', 'EH', 'XK', 'TW'].includes(c.cca2));
  const seen = new Set();
  const rows = [];
  const skipped = [];
  for (const c of pick) {
    const code = c.cca2;
    if (!code || seen.has(code)) continue;
    const cap = Array.isArray(c.capital) && c.capital[0];
    const latlng = (c.capitalInfo && c.capitalInfo.latlng) || c.latlng;
    if (!cap || !latlng || latlng.length < 2) { skipped.push(code + ':' + c.name.common + ' (missing capital/latlng)'); continue; }
    const lat = Math.round(latlng[0] * 10000) / 10000;
    const lng = Math.round(latlng[1] * 10000) / 10000;
    let tz;
    try { tz = tzlookup(lat, lng); } catch (_) { tz = null; }
    if (TZ_FIX[code]) tz = TZ_FIX[code];
    if (!tz) { skipped.push(code + ':' + c.name.common + ' (no tz)'); continue; }
    let tzOk = false;
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); tzOk = true; } catch (_) {}
    if (!tzOk) { skipped.push(code + ':' + c.name.common + ' (invalid tz ' + tz + ')'); continue; }
    const method = methodFor(c);
    const lang = langFor(c);
    if (!VALID_METHODS.has(method)) throw new Error('bad method ' + method + ' for ' + code);
    if (!VALID_LANGS.has(lang)) throw new Error('bad lang ' + lang + ' for ' + code);
    const safe = (s) => String(s).replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
    rows.push({
      code, name: safe(c.name.common), capital: safe(cap), lat, lng, tz, method, lang,
      un: !!c.unMember
    });
    seen.add(code);
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const text = rows.map((r) => [r.code, r.name, r.capital, r.lat, r.lng, r.tz, r.method, r.lang].join('|')).join('\n');
  fs.writeFileSync(OUT_FILE, text + '\n', 'utf8');

  const byLang = {};
  const byMethod = {};
  for (const r of rows) { byLang[r.lang] = (byLang[r.lang] || 0) + 1; byMethod[r.method] = (byMethod[r.method] || 0) + 1; }
  console.log('countries written:', rows.length, '(UN members:', rows.filter(r => r.un).length + ', observers:', rows.filter(r => !r.un).map(r => r.code).join(',') + ')');
  console.log('skipped:', skipped.length ? skipped.join('; ') : 'none');
  console.log('languages:', JSON.stringify(byLang));
  console.log('methods:', JSON.stringify(byMethod));
  console.log('output:', OUT_FILE, fs.statSync(OUT_FILE).size, 'bytes');
  console.log('sample:', rows.slice(0, 4).map((r) => [r.code, r.name, r.capital, r.lat, r.lng, r.tz, r.method, r.lang].join('|')).join('\n         '));
})().catch((e) => { console.error(e); process.exit(1); });
