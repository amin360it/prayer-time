/* Verification B: location detection, search, manual coords, fallbacks & request races */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { CHROME, APP_URL: URL_APP, profileDir, stopChrome } = require('../lib/paths');
const adhan = require('../lib/adhan.umd.min.js');

const PORT = 9350;
const profile = profileDir('test-b');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const D = `Alpine.$data(document.querySelector('[x-data]'))`;
const PRAYERS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];

const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });

let passes = 0, failures = 0;
function check(name, cond, extra) {
  if (cond) { passes++; console.log('  PASS ' + name); }
  else { failures++; console.log('  FAIL ' + name + (extra !== undefined ? ' :: ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : '')); }
}

async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const errors = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') {
      const ed = m.params.exceptionDetails;
      const frames = ((ed.stackTrace && ed.stackTrace.callFrames) || []).slice(0, 5).map(f => (f.functionName || '(anon)') + '@' + f.url + ':' + f.lineNumber + ':' + f.columnNumber).join(' <- ');
      errors.push('EXCEPTION@' + Date.now() + ' ' + ((ed.exception && ed.exception.description) || ed.text) + ' | ' + frames);
    }
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('CONSOLE ' + m.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 300));
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id; pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
    setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); reject(new Error('CDP timeout: ' + method)); } }, 45000);
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails).slice(0, 800));
    return r.result.value;
  };
  await send('Runtime.enable'); await send('Page.enable');
  return { send, evaluate, errors, ws };
}

async function waitReady(page, ms = 25000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const ok = await page.evaluate(`(() => { const el = document.querySelector('[x-data]'); if (!el || !window.Alpine || !window.adhan) return false; const d = Alpine.$data(el); return !!d && !d.booting && !!d.dayTimes && !!d.location; })()`);
      if (ok) {
        // These checks assert the English UI strings; force English in-memory if needed.
        try { await page.evaluate(`(() => { const d = ${D}; if (d.onboardOpen) d.onboardOpen = false; if (d.settings.lang !== 'en') { d.settings.lang = 'en'; d.applyLanguage(); d.recalculate(); } })()`); } catch (e) {}
        return;
      }
    } catch (e) {}
    await sleep(150);
  }
  throw new Error('waitReady timeout');
}

async function waitBootFresh(page, ms = 25000) {
  // Like waitReady, but never forces English or closes the onboarding modal (first-run tests).
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const ok = await page.evaluate(`(() => { const el = document.querySelector('[x-data]'); if (!el || !window.Alpine || !window.adhan) return false; const d = Alpine.$data(el); return !!d && !d.booting && !!d.dayTimes && !!d.location; })()`);
      if (ok) return;
    } catch (e) {}
    await sleep(150);
  }
  throw new Error('waitBootFresh timeout');
}

async function waitFor(page, expr, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (await page.evaluate(`(() => { try { return !!(${expr}); } catch (e) { return false; } })()`)) return true; } catch (e) {}
    await sleep(150);
  }
  return false;
}

const SNAP = `(() => {
  const d = ${D};
  const raw = (v) => JSON.parse(JSON.stringify(v));
  return raw({
    location: { name: d.location.name, region: d.location.region, country: d.location.country, lat: d.location.lat, lng: d.location.lng, timezone: d.location.timezone, source: d.location.source },
    method: d.settings.method,
    methodLabel: d.methodInfo && d.methodInfo.label,
    methodCustomized: d.methodCustomized,
    approximate: d.approximate,
    locationOpen: d.locationOpen,
    settingsOpen: d.settingsOpen,
    locating: d.locating,
    manualLoading: d.manualLoading,
    searching: d.searching,
    searched: d.searched,
    searchQuery: d.searchQuery,
    searchError: d.searchError,
    locateError: d.locateError,
    error: d.error,
    notice: d.notice,
    toast: d.toast,
    coordsLabel: d.coordsLabel,
    utcOffsetLabel: d.utcOffsetLabel,
    userChoseLocation: d.userChoseLocation,
    dayKey: d.dayKey,
    todayParts: d.todayParts ? { year: d.todayParts.year, month: d.todayParts.month, day: d.todayParts.day } : null,
    storedLocation: JSON.parse(localStorage.getItem('salah.location.v1') || 'null'),
    storedSettings: JSON.parse(localStorage.getItem('salah.settings.v1') || 'null'),
    cards: d.prayerCards.map(c => ({ key: c.key, name: c.name, time: c.time })),
    thirtyOk: (d.thirtyDays || []).length === 30 && d.thirtyDays.every(r => ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'].every(k => r[k] && r[k] !== '\u2014'))
  });
})()`;

async function snap(page) { return page.evaluate(SNAP); }

function refCards(loc, parts, methodId) {
  const coords = new adhan.Coordinates(loc.lat, loc.lng);
  const p = adhan.CalculationMethod[methodId]();
  p.madhab = adhan.Madhab.Shafi;
  p.highLatitudeRule = adhan.HighLatitudeRule.recommended(coords);
  p.polarCircleResolution = adhan.PolarCircleResolution.AqrabBalad;
  p.shafaq = 'general';
  p.adjustments = { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 };
  const pt = new adhan.PrayerTimes(coords, new Date(parts.year, parts.month - 1, parts.day, 12), p);
  const fmt = (d) => new Intl.DateTimeFormat('en-US', { timeZone: loc.timezone, hour: 'numeric', minute: '2-digit', hourCycle: 'h12' }).format(d);
  const out = {};
  for (const k of PRAYERS) out[k] = fmt(pt[k]);
  return out;
}

const near = (a, b, eps = 1e-4) => Math.abs(Number(a) - Number(b)) <= eps;

(async () => {
  for (let i = 0; i < 100; i++) { try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); if (r.ok) break; } catch (e) {} await sleep(200); }
  const target = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(URL_APP), { method: 'PUT' })).json();
  const page = await connect(target);
  await waitReady(page);
  console.log('\n== 0. Baseline (Makkah, unmodified method) == @' + Date.now());
  await page.evaluate(`(() => { window.__t = Date.now(); return true; })()`);
  await page.evaluate(`(() => { const d = ${D}; d.methodCustomized = false; d.settings = Object.assign({}, d.settings, { madhab: 'shafi', highLatitudeRule: 'auto', shafaq: 'general', hour12: true, showSeconds: false, adjustments: { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 } }); d.applyLocation({ name: 'Makkah', region: 'Makkah Province', country: 'Saudi Arabia', lat: 21.4225, lng: 39.8262, timezone: 'Asia/Riyadh', source: 'search' }); d.locationOpen = false; d.settingsOpen = false; d.notice = ''; d.error = ''; d.toast = ''; d.locateError = ''; d.searchError = ''; })()`);
  let s = await snap(page);
  check('baseline applied Makkah and stored it', s.location.name === 'Makkah' && s.location.timezone === 'Asia/Riyadh' && s.storedLocation && s.storedLocation.name === 'Makkah', s.location);
  check('baseline country default is UmmAlQura for Saudi Arabia', s.method === 'UmmAlQura' && s.methodCustomized === false && s.storedSettings.method === 'UmmAlQura', { method: s.method, stored: s.storedSettings });

  /* ===================== 1. SEARCH UI -> CHOOSE LONDON ===================== */
  console.log('\n== 1. City search UI, results rendering & chooseCity ==');
  await page.evaluate(`(async () => { const d = ${D}; d.openLocation(); await new Promise(r => setTimeout(r, 60)); })()`);
  const typed = await page.evaluate(`(async () => {
    const d = ${D};
    const inp = document.querySelector('input[aria-label="Search for a city"]');
    if (!inp) return { ok: false, why: 'no input' };
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(inp, 'London');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    return { ok: true, q: d.searchQuery, open: d.locationOpen };
  })()`);
  check('typing into search input updates query while modal is open', typed.ok && typed.q === 'London' && typed.open === true, typed);
  const searched = await waitFor(page, `${D}.searched === true && ${D}.searching === false && ${D}.searchResults.length > 0`, 18000);
  check('live Open-Meteo city search returns results for London', searched);
  if (searched) await sleep(180);
  s = await snap(page);
  const rawResults = await page.evaluate(`JSON.parse(JSON.stringify(${D}.searchResults.map(x => ({ key: x.key, name: x.name, region: x.region, country: x.country, lat: x.lat, lng: x.lng, timezone: x.timezone, sub: x.sub }))))`);
  const first = rawResults[0] || {};
  console.log('   first result:', JSON.stringify(first));
  check('results carry valid coordinates, label parts, key and IANA timezone', rawResults.length > 0 && rawResults.every(r => r.key && r.name && isFinite(r.lat) && isFinite(r.lng) && r.lat >= -90 && r.lat <= 90 && r.lng >= -180 && r.lng <= 180 && r.timezone && r.sub), rawResults[0]);
  check('London (United Kingdom) appears in results', rawResults.some(r => r.name === 'London' && r.country === 'United Kingdom'), rawResults.map(r => r.name + '/' + r.country));
  check('first result is London, United Kingdom with Europe/London', first.name === 'London' && first.country === 'United Kingdom' && first.timezone === 'Europe/London' && near(first.lat, 51.50853, 0.01) && near(first.lng, -0.12574, 0.01), first);
  const btns = await page.evaluate(`JSON.parse(JSON.stringify([...document.querySelectorAll('.result-btn')].map(el => el.textContent.replace(/\\s+/g, ' ').trim())))`);
  check('result buttons render inside the modal for every result', btns.length === rawResults.length && btns.every(t => t.length > 0), { dom: btns.length, model: rawResults.length });
  const clicked = await page.evaluate(`(() => {
    const list = [...document.querySelectorAll('.result-btn')];
    const b = list.find(el => /London/.test(el.textContent) && /United Kingdom/.test(el.textContent));
    if (!b) return false;
    b.click();
    return true;
  })()`);
  check('clicked the London, United Kingdom result button', clicked === true);
  const londonSet = await waitFor(page, `${D}.locationOpen === false && ${D}.location.name === 'London'`, 6000);
  check('chooseCity applies London and closes the modal', londonSet);
  s = await snap(page);
  console.log('   applied:', JSON.stringify({ loc: s.location, method: s.method, toast: s.toast }));
  check('London coords/country/timezone/source applied', s.location.name === 'London' && s.location.region === 'England' && s.location.country === 'United Kingdom' && near(s.location.lat, 51.50853, 0.001) && near(s.location.lng, -0.12574, 0.001) && s.location.timezone === 'Europe/London' && s.location.source === 'search', s.location);
  check('search result clears approximate flag and shows confirmation toast', s.approximate === false && /^Location set to London/.test(s.toast) && s.searchError === '' && s.locationOpen === false, { approximate: s.approximate, toast: s.toast });
  check('UK country default method applied when method not customized', s.method === 'MoonsightingCommittee' && s.methodCustomized === false && s.storedSettings.method === 'MoonsightingCommittee', { method: s.method, methodCustomized: s.methodCustomized });
  check('London location persisted to localStorage (source search)', s.storedLocation && s.storedLocation.name === 'London' && s.storedLocation.timezone === 'Europe/London' && s.storedLocation.source === 'search' && near(s.storedLocation.lat, 51.50853, 0.001), s.storedLocation);
  check('timetable recalculated for London (all 6 cards and 30 days valid)', s.cards.length === 6 && s.cards.every(c => c.time && c.time !== '\u2014') && s.thirtyOk && s.coordsLabel === '51.5085\u00b0, -0.1257\u00b0', { coords: s.coordsLabel, cards: s.cards });

  /* ===================== 2. SEARCH RACE / STALE RESPONSES / <2 CHARS ===================== */
  console.log('\n== 2. Search stale-response protection & short query clearing ==');
  const race = await page.evaluate(`(async () => {
    const d = ${D};
    const orig = window.fetch;
    const jsonRes = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
    try {
      window.fetch = function (url, opts) {
        const u = String(url);
        if (u.indexOf('geocoding-api.open-meteo.com') >= 0 && u.indexOf('name=London') >= 0) {
          return new Promise((resolve) => { window.__staleResolve = () => resolve(jsonRes({ results: [{ id: 901, name: 'London', latitude: 51.5085, longitude: -0.1257, timezone: 'Europe/London', country: 'United Kingdom', admin1: 'England' }] })); });
        }
        if (u.indexOf('geocoding-api.open-meteo.com') >= 0 && u.indexOf('name=Tokyo') >= 0) {
          return Promise.resolve(jsonRes({ results: [{ id: 902, name: 'Tokyo', latitude: 35.6895, longitude: 139.6917, timezone: 'Asia/Tokyo', country: 'Japan', admin1: 'Tokyo' }] }));
        }
        return orig.apply(this, arguments);
      };
      d.openLocation();
      d.searchQuery = 'London';
      const p1 = d.searchCities();
      const sawSearching = d.searching;
      d.searchQuery = 'Tokyo';
      const p2 = d.searchCities();
      await p2;
      const midway = { results: d.searchResults.map(x => x.name), searching: d.searching, searched: d.searched, error: d.searchError };
      window.__staleResolve();
      await p1;
      await new Promise(r => setTimeout(r, 100));
      const after = { results: d.searchResults.map(x => x.name), searching: d.searching, searched: d.searched, error: d.searchError };

      d.searchQuery = 'L';
      await d.searchCities();
      const shortQ = { results: d.searchResults.length, searching: d.searching, searched: d.searched, error: d.searchError };

      window.fetch = function (url, opts) {
        const u = String(url);
        if (u.indexOf('geocoding-api.open-meteo.com') >= 0 && u.indexOf('name=Paris') >= 0) {
          return new Promise((resolve) => { window.__parisResolve = () => resolve(jsonRes({ results: [{ id: 903, name: 'Paris', latitude: 48.8566, longitude: 2.3522, timezone: 'Europe/Paris', country: 'France', admin1: 'Ile-de-France' }] })); });
        }
        return orig.apply(this, arguments);
      };
      d.searchQuery = 'Paris';
      const p3 = d.searchCities();
      const pendingBefore = d.searching;
      d.searchQuery = 'P';
      await d.searchCities();
      const shortDuring = { searching: d.searching, results: d.searchResults.length, searched: d.searched };
      window.__parisResolve();
      await p3;
      await new Promise(r => setTimeout(r, 100));
      const shortAfter = { searching: d.searching, results: d.searchResults.length, searched: d.searched };
      return { sawSearching, midway, after, shortQ, pendingBefore, shortDuring, shortAfter };
    } finally {
      window.fetch = orig;
    }
  })()`);
  console.log('   race:', JSON.stringify(race));
  check('new query marks searching while pending', race.sawSearching === true);
  check('newer Tokyo query wins over pending London request', race.midway.results.length === 1 && race.midway.results[0] === 'Tokyo' && race.midway.searching === false && race.midway.searched === true && race.midway.error === '', race.midway);
  check('late stale London response is dropped', race.after.results.length === 1 && race.after.results[0] === 'Tokyo' && race.after.searching === false && race.after.searched === true, race.after);
  check('query shorter than 2 chars clears results and errors', race.shortQ.results === 0 && race.shortQ.searching === false && race.shortQ.searched === false && race.shortQ.error === '', race.shortQ);
  check('shrinking query (<2 chars) while a request is pending cancels it', race.pendingBefore === true && race.shortDuring.searching === false && race.shortDuring.results === 0 && race.shortDuring.searched === false && race.shortAfter.searching === false && race.shortAfter.results === 0 && race.shortAfter.searched === false, { pendingBefore: race.pendingBefore, during: race.shortDuring, after: race.shortAfter });
  s = await snap(page);
  check('race tests did not change the applied London location', s.location.name === 'London' && s.storedLocation && s.storedLocation.name === 'London' && s.locationOpen === true);

  /* ===================== 3. INVALID MANUAL COORDINATES / INVALID APPLY ===================== */
  console.log('\n== 3. Invalid manual coordinates and invalid location payloads ==');
  const invalid = await page.evaluate(`(async () => {
    const d = ${D};
    if (!d.locationOpen) d.openLocation();
    const beforeLoc = JSON.stringify(d.location);
    const beforeStored = localStorage.getItem('salah.location.v1');
    d.searchError = ''; d.manualLoading = false; d.manualLat = 91; d.manualLng = 0;
    await d.applyManual();
    const oobLat = { err: d.searchError, loading: d.manualLoading, open: d.locationOpen };
    d.searchError = ''; d.manualLat = 0; d.manualLng = 181;
    await d.applyManual();
    const oobLng = { err: d.searchError, loading: d.manualLoading, open: d.locationOpen };
    d.searchError = ''; d.manualLat = null; d.manualLng = null;
    await d.applyManual();
    const nulls = { err: d.searchError, open: d.locationOpen };
    d.searchError = ''; d.manualLat = ''; d.manualLng = '';
    await d.applyManual();
    const emptyStr = { err: d.searchError, loading: d.manualLoading };
    const applyNull = d.applyLocation(null);
    const applyEmpty = d.applyLocation({ lat: '', lng: '' });
    const applyText = d.applyLocation({ lat: 'abc', lng: 30 });
    const applyOobLat = d.applyLocation({ lat: 90.0001, lng: 10 });
    const applyOobLng = d.applyLocation({ lat: 23.8, lng: -180.0001 });
    const applyBool = d.applyLocation({ lat: true, lng: false });
    d.searchError = '';
    await d.chooseCity({ key: 'bad', name: 'Bad City', region: '', country: '', lat: null, lng: 90, timezone: 'Asia/Dhaka', sub: '' });
    const badCity = { err: d.searchError, open: d.locationOpen };
    return {
      oobLat, oobLng, nulls, emptyStr, badCity,
      falsyApplies: [applyNull, applyEmpty, applyText, applyOobLat, applyOobLng, applyBool],
      locationUnchanged: JSON.stringify(d.location) === beforeLoc,
      storageUnchanged: localStorage.getItem('salah.location.v1') === beforeStored
    };
  })()`);
  console.log('   invalid:', JSON.stringify({ oobLat: invalid.oobLat, oobLng: invalid.oobLng, nulls: invalid.nulls, badCity: invalid.badCity, falsyApplies: invalid.falsyApplies }));
  const latErr = 'Enter a latitude between -90 and 90 and a longitude between -180 and 180.';
  check('latitude > 90 rejected with clear error, modal stays open', invalid.oobLat.err === latErr && invalid.oobLat.loading === false && invalid.oobLat.open === true, invalid.oobLat);
  check('longitude > 180 rejected with clear error', invalid.oobLng.err === latErr && invalid.oobLng.loading === false && invalid.oobLng.open === true, invalid.oobLng);
  check('null manual coordinates rejected', invalid.nulls.err === latErr && invalid.nulls.open === true, invalid.nulls);
  check('empty-string manual coordinates rejected', invalid.emptyStr.err === latErr && invalid.emptyStr.loading === false, invalid.emptyStr);
  check('applyLocation rejects null/empty/text/out-of-range/boolean coordinates', invalid.falsyApplies.every(v => v === false), invalid.falsyApplies);
  check('chooseCity rejects a result with invalid coordinates', invalid.badCity.err.indexOf('invalid coordinates') >= 0 && invalid.badCity.open === true, invalid.badCity);
  check('invalid inputs never changed location or stored location', invalid.locationUnchanged && invalid.storageUnchanged);

  /* ===================== 4. VALID MANUAL COORDS -> DHAKA, TIMEZONE, PERSISTENCE ===================== */
  console.log('\n== 4. Manual coordinates (Dhaka), timezone resolution, reload persistence ==');
  const manual = await page.evaluate(`(async () => {
    const d = ${D};
    if (!d.locationOpen) d.openLocation();
    d.searchError = ''; d.toast = ''; d.manualLat = 23.8103; d.manualLng = 90.4125;
    const p = d.applyManual();
    const loadingDuring = d.manualLoading;
    await p;
    return { loadingDuring, loadingAfter: d.manualLoading };
  })()`);
  check('applyManual shows loading state while resolving timezone', manual.loadingDuring === true && manual.loadingAfter === false, manual);
  s = await snap(page);
  console.log('   manual:', JSON.stringify({ loc: s.location, toast: s.toast, method: s.method, coords: s.coordsLabel }));
  check('manual coordinates applied with resolved Asia/Dhaka timezone', s.location.name === 'Custom location' && s.location.country === '' && s.location.region === '23.81\u00b0, 90.41\u00b0' && near(s.location.lat, 23.8103, 1e-6) && near(s.location.lng, 90.4125, 1e-6) && s.location.timezone === 'Asia/Dhaka' && s.location.source === 'manual', s.location);
  check('manual apply closes modal, clears errors, not approximate, toast confirms', s.locationOpen === false && s.searchError === '' && s.error === '' && s.approximate === false && /^Location updated/.test(s.toast), { open: s.locationOpen, err: s.searchError, toast: s.toast });
  check('manual location persisted with source manual', s.storedLocation && s.storedLocation.name === 'Custom location' && s.storedLocation.source === 'manual' && s.storedLocation.timezone === 'Asia/Dhaka' && near(s.storedLocation.lat, 23.8103, 1e-6) && near(s.storedLocation.lng, 90.4125, 1e-6), s.storedLocation);
  check('manual apply with no country keeps current method and methodCustomized flag', s.method === 'MoonsightingCommittee' && s.methodCustomized === false && s.storedSettings.method === 'MoonsightingCommittee', { method: s.method, customized: s.methodCustomized });
  check('timetable recalculated for manual coords', s.coordsLabel === '23.8103\u00b0, 90.4125\u00b0' && s.cards.length === 6 && s.thirtyOk, { coords: s.coordsLabel, thirtyOk: s.thirtyOk });
  const refDhaka = refCards(s.location, s.todayParts, s.method);
  const cardsDhaka = Object.fromEntries(s.cards.map(c => [c.key, c.time]));
  check('manual-location cards match independent Adhan reference exactly', PRAYERS.every(k => cardsDhaka[k] === refDhaka[k]), { app: cardsDhaka, ref: refDhaka });

  await page.send('Page.reload', { ignoreCache: true });
  await waitReady(page);
  await sleep(700);
  s = await snap(page);
  console.log('   after reload:', JSON.stringify({ loc: s.location, method: s.method, notice: s.notice, toast: s.toast }));
  check('manual location survives full page reload', s.location.name === 'Custom location' && s.location.source === 'manual' && s.location.timezone === 'Asia/Dhaka' && near(s.location.lat, 23.8103, 1e-6) && near(s.location.lng, 90.4125, 1e-6), s.location);
  check('auto-locate does not override a saved location on reload', s.notice === '' && s.approximate === false && s.locationOpen === false && s.toast === '', { notice: s.notice, approximate: s.approximate });
  check('saved preferences restored with location (method kept)', s.method === 'MoonsightingCommittee' && s.methodCustomized === false && s.storedSettings.method === 'MoonsightingCommittee' && s.storedSettings.madhab === 'shafi', { method: s.method, stored: s.storedSettings });
  check('reloaded timetable matches reference for saved manual location', PRAYERS.every(k => Object.fromEntries(s.cards.map(c => [c.key, c.time]))[k] === refDhaka[k]) && s.thirtyOk && s.coordsLabel === '23.8103\u00b0, 90.4125\u00b0', s.cards);

  /* ===================== 5. LOCATE ME (GPS MOCK) SUCCESS ===================== */
  console.log('\n== 5. locateMe GPS success (mocked position + live reverse geocode/timezone) == @' + Date.now());
  const gps = await page.evaluate(`(async () => {
    const d = ${D};
    const origGbp = window.getBrowserPosition;
    d.methodCustomized = false;
    d.settings.method = 'MuslimWorldLeague';
    d.persistSettings();
    d.openLocation();
    d.locateError = ''; d.error = ''; d.toast = '';
    let loadingDuring = null;
    try {
      window.getBrowserPosition = async () => ({ coords: { latitude: 51.5074, longitude: -0.1278 } });
      const overrideWorked = String(window.getBrowserPosition).indexOf('51.5074') >= 0;
      const p = d.locateMe();
      loadingDuring = d.locating;
      await p;
      return { overrideWorked, loadingDuring, finalLocating: d.locating };
    } finally {
      window.getBrowserPosition = origGbp;
    }
  })()`);
  check('locateMe reports locating state while resolving', gps.overrideWorked === true && gps.loadingDuring === true && gps.finalLocating === false, gps);
  s = await snap(page);
  console.log('   gps:', JSON.stringify({ loc: s.location, method: s.method, toast: s.toast, err: s.locateError }));
  check('GPS position resolves timezone plus reverse-geocoded place', s.location.source === 'gps' && near(s.location.lat, 51.5074, 1e-6) && near(s.location.lng, -0.1278, 1e-6) && s.location.timezone === 'Europe/London' && !!s.location.name, s.location);
  check('GPS success closes modal, clears errors and confirms via toast', s.locationOpen === false && s.locateError === '' && s.error === '' && /^Location set to /.test(s.toast), { open: s.locationOpen, err: s.locateError, toast: s.toast });
  check('GPS location not marked approximate and persisted with source gps', s.approximate === false && s.storedLocation && s.storedLocation.source === 'gps' && s.storedLocation.timezone === 'Europe/London' && near(s.storedLocation.lat, 51.5074, 1e-6), { approx: s.approximate, stored: s.storedLocation });
  if (s.location.country) {
    check('GPS reverse-geocoded UK country triggers MoonsightingCommittee default', s.location.country.indexOf('United Kingdom') === 0 && s.method === 'MoonsightingCommittee' && s.storedSettings.method === 'MoonsightingCommittee', { country: s.location.country, method: s.method });
  } else {
    console.log('  SKIP  GPS reverse-geocode returned no country (network unavailable)');
  }
  check('GPS-located timetable valid', s.cards.length === 6 && s.cards.every(c => c.time && c.time !== '\u2014') && s.thirtyOk);

  /* ===================== 6. LOCATE ME DENIED -> IP FALLBACK ===================== */
  console.log('\n== 6. locateMe permission denied -> IP fallback == @' + Date.now());
  const denied = await page.evaluate(`(async () => {
    const d = ${D};
    const origGbp = window.getBrowserPosition;
    const origFetch = window.fetch;
    const jsonRes = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const calls = [];
    d.methodCustomized = false;
    d.settings.method = 'MuslimWorldLeague';
    d.persistSettings();
    d.openLocation();
    d.locateError = ''; d.error = ''; d.toast = '';
    let loadingDuring = null;
    try {
      window.getBrowserPosition = () => Promise.reject({ code: 1, message: 'User denied Geolocation' });
      window.fetch = function (url, opts) {
        const u = String(url);
        if (u.indexOf('ipwho.is') >= 0) {
          calls.push('ipwho');
          return Promise.resolve(jsonRes({ success: true, city: 'Karachi', region: 'Sindh', country: 'Pakistan', latitude: 24.8607, longitude: 67.0011, timezone: { id: 'Asia/Karachi' } }));
        }
        if (u.indexOf('ipapi.co') >= 0) {
          calls.push('ipapi');
          return Promise.resolve(jsonRes({ city: 'Wrong', country_name: 'United States', latitude: 40, longitude: -74, timezone: 'America/New_York' }));
        }
        return origFetch.apply(this, arguments);
      };
      const p = d.locateMe();
      loadingDuring = d.locating;
      await p;
      return { loadingDuring, calls };
    } finally {
      window.getBrowserPosition = origGbp;
      window.fetch = origFetch;
    }
  })()`);
  check('denied geolocation shows locating state then finishes', denied.loadingDuring === true && JSON.stringify(denied.calls) === JSON.stringify(['ipwho']), denied);
  s = await snap(page);
  console.log('   denied fallback:', JSON.stringify({ loc: s.location, method: s.method, toast: s.toast, approx: s.approximate }));
  check('denied geolocation falls back to IP location', s.location.source === 'ip' && s.location.name === 'Karachi' && s.location.country === 'Pakistan' && s.location.timezone === 'Asia/Karachi' && near(s.location.lat, 24.8607, 1e-6) && near(s.location.lng, 67.0011, 1e-6), s.location);
  check('fallback closes modal with permission-denied approximate toast', s.locationOpen === false && s.locateError === '' && s.error === '' && (s.toast.indexOf('permission was denied') >= 0 && s.toast.indexOf('approximate location') >= 0), { open: s.locationOpen, err: s.locateError, toast: s.toast });
  check('IP fallback marked approximate, persisted, and applies Pakistan default method', s.approximate === true && s.storedLocation && s.storedLocation.source === 'ip' && s.storedLocation.name === 'Karachi' && s.method === 'Karachi' && s.storedSettings.method === 'Karachi', { approx: s.approximate, method: s.method, stored: s.storedLocation });

  /* ===================== 7. IP LOCATE VALIDATION / SECONDARY FALLBACK ===================== */
  console.log('\n== 7. ipLocate validation & secondary provider ==');
  const ipChain = await page.evaluate(`(async () => {
    const d = ${D};
    const origFetch = window.fetch;
    const jsonRes = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: { 'Content-Type': 'application/json' } });
    try {
      const calls = [];
      window.fetch = function (url, opts) {
        const u = String(url);
        if (u.indexOf('ipwho.is') >= 0) { calls.push('ipwho'); return Promise.resolve(jsonRes({ success: true, city: 'Bad', country: 'Nowhere', latitude: 200, longitude: 10, timezone: { id: 'Invalid/Zone' } })); }
        if (u.indexOf('ipapi.co') >= 0) { calls.push('ipapi'); return Promise.resolve(jsonRes({ city: 'Dubai', region: 'Dubai', country_name: 'United Arab Emirates', latitude: 25.2048, longitude: 55.2708, timezone: 'Asia/Dubai' })); }
        return origFetch.apply(this, arguments);
      };
      const first = await d.ipLocate();
      const firstCalls = calls.slice();

      calls.length = 0;
      window.fetch = function (url, opts) {
        const u = String(url);
        if (u.indexOf('ipwho.is') >= 0) { calls.push('ipwho'); return Promise.resolve(jsonRes({ success: true, city: 'Dubai', region: 'Dubai', country: 'United Arab Emirates', latitude: 25.2048, longitude: 55.2708, timezone: { id: 'Not/Real' } })); }
        if (u.indexOf('api.open-meteo.com/v1/forecast') >= 0) { calls.push('open-meteo'); return Promise.resolve(jsonRes({ timezone: 'Asia/Dubai' })); }
        if (u.indexOf('timeapi.io') >= 0) { calls.push('timeapi'); return Promise.resolve(jsonRes({ timeZone: 'Invalid/Zone' })); }
        return origFetch.apply(this, arguments);
      };
      const second = await d.ipLocate();
      const secondCalls = calls.slice();
      return { first: JSON.parse(JSON.stringify(first)), firstCalls, second: JSON.parse(JSON.stringify(second)), secondCalls };
    } finally {
      window.fetch = origFetch;
    }
  })()`);
  console.log('   ip chain:', JSON.stringify(ipChain));
  check('ipwho invalid coords rejected, ipapi.co secondary used', JSON.stringify(ipChain.firstCalls) === JSON.stringify(['ipwho', 'ipapi']) && ipChain.first && ipChain.first.name === 'Dubai' && ipChain.first.country === 'United Arab Emirates' && ipChain.first.timezone === 'Asia/Dubai' && near(ipChain.first.lat, 25.2048, 1e-6) && ipChain.first.source === 'ip', ipChain.first);
  check('invalid IP timezone resolved via lookupTimezone chain', ipChain.second && ipChain.second.timezone === 'Asia/Dubai' && ipChain.secondCalls[0] === 'ipwho' && ipChain.secondCalls.indexOf('open-meteo') >= 0, { second: ipChain.second, calls: ipChain.secondCalls });

  /* ===================== 8. LOCATE ME TOTAL FAILURE -> MODAL STAYS OPEN + ERROR ===================== */
  console.log('\n== 8. locateMe failure with denied GPS and unavailable IP == @' + Date.now());
  const failure = await page.evaluate(`(async () => {
    const d = ${D};
    const origGbp = window.getBrowserPosition;
    const origFetch = window.fetch;
    const before = { loc: JSON.stringify(d.location), stored: localStorage.getItem('salah.location.v1') };
    d.openLocation();
    d.locateError = ''; d.error = ''; d.toast = '';
    let loadingDuring = null;
    let errorVisible = false;
    try {
      window.getBrowserPosition = () => Promise.reject({ code: 2, message: 'Position unavailable' });
      window.fetch = function (url, opts) {
        const u = String(url);
        if (u.indexOf('ipwho.is') >= 0 || u.indexOf('ipapi.co') >= 0) return Promise.resolve(new Response('', { status: 500 }));
        return origFetch.apply(this, arguments);
      };
      const p = d.locateMe();
      loadingDuring = d.locating;
      await p;
      await new Promise(r => setTimeout(r, 300));
      const paras = [...document.querySelectorAll('p')].filter(el => el.offsetParent !== null && /Could not access your location/.test(el.textContent || ''));
      errorVisible = paras.length > 0;
    } finally {
      window.getBrowserPosition = origGbp;
      window.fetch = origFetch;
    }
    const dbg = [...document.querySelectorAll('p')].filter(el => /Could not access/.test(el.textContent || '')).map(el => ({ o: el.offsetParent !== null, d: getComputedStyle(el).display, style: el.getAttribute('style'), cloak: el.hasAttribute('x-cloak'), modal: el.closest('.modal') ? getComputedStyle(el.closest('.modal')).display : null }));
    return {
      loadingDuring, loadingAfter: d.locating, open: d.locationOpen, locateError: d.locateError, error: d.error,
      locationUnchanged: JSON.stringify(d.location) === before.loc,
      storageUnchanged: localStorage.getItem('salah.location.v1') === before.stored,
      errorVisible, cardsOk: d.prayerCards.length === 6 && d.prayerCards.every(c => c.time && c.time !== '\u2014')
    };
  })()`);
  console.log('   failure:', JSON.stringify(failure));
  check('failed locateMe ends loading and keeps modal open', failure.loadingDuring === true && failure.loadingAfter === false && failure.open === true, failure);
  check('failed locateMe surfaces clear error in state and visible UI', failure.locateError.indexOf('Could not access your location') >= 0 && failure.error === failure.locateError && failure.errorVisible === true, failure);
  check('failed locateMe leaves location/storage/timetable untouched', failure.locationUnchanged === true && failure.storageUnchanged === true && failure.cardsOk === true);

  /* ===================== 9. INVALID TIMEZONE FALLBACK & HELPERS ===================== */
  console.log('\n== 9. Timezone validation/fallback and country alias normalization ==');
  const aliases = await page.evaluate(`({
    ukLong: countryDefaultMethod('United Kingdom of Great Britain and Northern Ireland'),
    ukSpaces: countryDefaultMethod('  United   Kingdom  '),
    uk: countryDefaultMethod('United Kingdom'),
    turkiyeAscii: countryDefaultMethod('Turkiye'),
    turkiyeUnicode: countryDefaultMethod('T\u00fcrkiye'),
    russianFed: countryDefaultMethod('Russian Federation'),
    usa: countryDefaultMethod('United States of America'),
    iranLong: countryDefaultMethod('Iran, Islamic Republic of'),
    syriaLong: countryDefaultMethod('Syrian Arab Republic'),
    unknown: countryDefaultMethod('Atlantis'),
    empty: countryDefaultMethod(''),
    nil: countryDefaultMethod(null),
    deviceTz: deviceTimeZone()
  })`);
  console.log('   aliases:', JSON.stringify(aliases));
  check('country aliases normalize to the right default methods', aliases.ukLong === 'MoonsightingCommittee' && aliases.ukSpaces === 'MoonsightingCommittee' && aliases.uk === 'MoonsightingCommittee' && aliases.turkiyeAscii === 'Turkey' && aliases.turkiyeUnicode === 'Turkey' && aliases.russianFed === 'Russia' && aliases.usa === 'NorthAmerica' && aliases.iranLong === 'Tehran' && aliases.syriaLong === 'Egyptian', aliases);
  check('unknown/empty country returns null and device timezone is valid', aliases.unknown === null && aliases.empty === null && aliases.nil === null && !!aliases.deviceTz, aliases);

  const tzBad = await page.evaluate(`(() => {
    const d = ${D};
    const device = deviceTimeZone();
    const ok = d.applyLocation({ name: 'Bad TZ', region: '', country: '', lat: 23.81, lng: 90.41, timezone: 'Not/A_Zone', source: 'manual' });
    const stored = JSON.parse(localStorage.getItem('salah.location.v1') || 'null');
    return { ok, tz: d.location.timezone, device, sameAsDevice: d.location.timezone === device, storedTz: stored && stored.timezone, valid: isValidTimeZone(d.location.timezone), approximate: d.approximate };
  })()`);
  console.log('   invalid tz apply:', JSON.stringify(tzBad));
  check('applyLocation replaces invalid timezone with device timezone', tzBad.ok === true && tzBad.sameAsDevice === true && tzBad.valid === true && tzBad.storedTz === tzBad.device && tzBad.approximate === false, tzBad);

  const tzHelpers = await page.evaluate(`(async () => {
    const orig = window.fetch;
    const jsonRes = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: { 'Content-Type': 'application/json' } });
    const run = async (handler, fn) => { window.fetch = handler; try { return await fn(); } finally { window.fetch = orig; } };
    try {
      const out = {};
      let calls = [];
      out.secondary = await run(function (url) {
        const u = String(url);
        if (u.indexOf('api.open-meteo.com') >= 0) { calls.push('open-meteo'); return Promise.resolve(jsonRes({ timezone: 'Invalid/Zone' })); }
        if (u.indexOf('timeapi.io') >= 0) { calls.push('timeapi'); return Promise.resolve(jsonRes({ timeZone: 'Asia/Tokyo' })); }
        return orig.apply(this, arguments);
      }, () => lookupTimezone(35.68, 139.69));
      out.secondaryCalls = calls.slice();

      calls = [];
      out.throwThenSecondary = await run(function (url) {
        const u = String(url);
        if (u.indexOf('api.open-meteo.com') >= 0) { calls.push('open-meteo'); return Promise.reject(new TypeError('network down')); }
        if (u.indexOf('timeapi.io') >= 0) { calls.push('timeapi'); return Promise.resolve(jsonRes({ timeZone: 'Europe/Paris' })); }
        return orig.apply(this, arguments);
      }, () => lookupTimezone(48.85, 2.35));
      out.throwCalls = calls.slice();

      calls = [];
      out.bothInvalid = await run(function (url) {
        const u = String(url);
        if (u.indexOf('api.open-meteo.com') >= 0) { calls.push('open-meteo'); return Promise.resolve(jsonRes({ timezone: 'Bad/Zone' })); }
        if (u.indexOf('timeapi.io') >= 0) { calls.push('timeapi'); return Promise.resolve(jsonRes({ timeZone: 'Also/Bad' })); }
        return orig.apply(this, arguments);
      }, () => lookupTimezone(10, 10));
      out.bothCalls = calls.slice();

      out.resolveFallback = await run(function () { return Promise.resolve(new Response('', { status: 500 })); }, () => resolveTimezone(10, 10));
      out.deviceTz = deviceTimeZone();
      out.validDevice = isValidTimeZone(out.deviceTz);
      return out;
    } finally {
      window.fetch = orig;
    }
  })()`);
  console.log('   tz helpers:', JSON.stringify(tzHelpers));
  check('lookupTimezone rejects invalid primary timezone and uses valid timeapi.io', tzHelpers.secondary === 'Asia/Tokyo' && JSON.stringify(tzHelpers.secondaryCalls) === JSON.stringify(['open-meteo', 'timeapi']), tzHelpers);
  check('lookupTimezone tolerates primary network throw and uses secondary', tzHelpers.throwThenSecondary === 'Europe/Paris' && JSON.stringify(tzHelpers.throwCalls) === JSON.stringify(['open-meteo', 'timeapi']), tzHelpers);
  check('lookupTimezone returns null when both providers invalid', tzHelpers.bothInvalid === null && JSON.stringify(tzHelpers.bothCalls) === JSON.stringify(['open-meteo', 'timeapi']), tzHelpers);
  check('resolveTimezone falls back to device timezone when both fail', tzHelpers.resolveFallback === tzHelpers.deviceTz && tzHelpers.validDevice === true, tzHelpers);

  /* ===================== 10. openLocation CANCELLATION OF PENDING REQUESTS ===================== */
  console.log('\n== 10. openLocation cancels pending chooseCity/applyManual lookups ==');
  const cancel = await page.evaluate(`(async () => {
    const d = ${D};
    const orig = window.fetch;
    const jsonRes = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
    try {
      d.openLocation();
      d.searchQuery = ''; d.searchResults = []; d.searched = false; d.searchError = ''; d.toast = '';
      const before = { loc: JSON.stringify(d.location), stored: localStorage.getItem('salah.location.v1') };
      let resolveChooseLookup = null;
      window.fetch = function (url, opts) {
        const u = String(url);
        if (u.indexOf('api.open-meteo.com/v1/forecast') >= 0) {
          return new Promise((resolve) => { resolveChooseLookup = () => resolve(jsonRes({ timezone: 'Africa/Lagos' })); });
        }
        return orig.apply(this, arguments);
      };
      const pChoose = d.chooseCity({ key: 'slow', name: 'Slow City', region: '', country: '', lat: 10.5, lng: 20.5, timezone: '', sub: '' });
      const chooseLoading = d.searching;
      await new Promise(r => setTimeout(r, 60));
      const choosePending = { searching: d.searching, open: d.locationOpen };
      d.openLocation();
      const chooseAfterReopen = { searching: d.searching, open: d.locationOpen, results: d.searchResults.length, query: d.searchQuery };
      resolveChooseLookup();
      await pChoose;
      await new Promise(r => setTimeout(r, 80));
      const chooseFinal = { locUnchanged: JSON.stringify(d.location) === before.loc, storageUnchanged: localStorage.getItem('salah.location.v1') === before.stored, toast: d.toast, open: d.locationOpen, searching: d.searching };

      d.openLocation();
      d.manualLat = 10.5; d.manualLng = 20.5; d.searchError = ''; d.toast = '';
      let resolveManualLookup = null;
      window.fetch = function (url, opts) {
        const u = String(url);
        if (u.indexOf('api.open-meteo.com/v1/forecast') >= 0) {
          return new Promise((resolve) => { resolveManualLookup = () => resolve(jsonRes({ timezone: 'Africa/Lagos' })); });
        }
        return orig.apply(this, arguments);
      };
      const pManual = d.applyManual();
      const manualLoading = d.manualLoading;
      await new Promise(r => setTimeout(r, 60));
      const manualPending = { loading: d.manualLoading, open: d.locationOpen };
      d.openLocation();
      resolveManualLookup();
      await pManual;
      await new Promise(r => setTimeout(r, 80));
      const manualFinal = { locUnchanged: JSON.stringify(d.location) === before.loc, storageUnchanged: localStorage.getItem('salah.location.v1') === before.stored, toast: d.toast, open: d.locationOpen, loading: d.manualLoading, searchError: d.searchError };

      return { chooseLoading, choosePending, chooseAfterReopen, chooseFinal, manualLoading, manualPending, manualFinal };
    } finally {
      window.fetch = orig;
    }
  })()`);
  console.log('   cancel:', JSON.stringify(cancel));
  check('pending chooseCity lookup active until openLocation re-opens modal', cancel.chooseLoading === true && cancel.choosePending.searching === true && cancel.choosePending.open === true && cancel.chooseAfterReopen.searching === false && cancel.chooseAfterReopen.open === true && cancel.chooseAfterReopen.results === 0 && cancel.chooseAfterReopen.query === '', cancel);
  check('stale chooseCity response dropped after openLocation', cancel.chooseFinal.locUnchanged === true && cancel.chooseFinal.storageUnchanged === true && cancel.chooseFinal.toast === '' && cancel.chooseFinal.open === true && cancel.chooseFinal.searching === false, cancel.chooseFinal);
  check('pending applyManual lookup active until openLocation re-opens modal', cancel.manualLoading === true && cancel.manualPending.loading === true && cancel.manualPending.open === true, cancel);
  check('stale applyManual response dropped after openLocation', cancel.manualFinal.locUnchanged === true && cancel.manualFinal.storageUnchanged === true && cancel.manualFinal.toast === '' && cancel.manualFinal.open === true && cancel.manualFinal.loading === false && cancel.manualFinal.searchError === '', cancel.manualFinal);

  /* ===================== 11. chooseCity TZ LOOKUP FAILURE -> DEVICE TZ FALLBACK ===================== */
  console.log('\n== 11. chooseCity timezone lookup failure falls back to device timezone ==');
  const cityTzFail = await page.evaluate(`(async () => {
    const d = ${D};
    const orig = window.fetch;
    const device = deviceTimeZone();
    try {
      window.fetch = function (url, opts) {
        const u = String(url);
        if (u.indexOf('api.open-meteo.com') >= 0 || u.indexOf('timeapi.io') >= 0) return Promise.resolve(new Response('', { status: 503 }));
        return orig.apply(this, arguments);
      };
      d.openLocation();
      d.locateError = ''; d.error = ''; d.toast = '';
      await d.chooseCity({ key: 'fallback', name: 'Fallback City', region: 'Test State', country: 'India', lat: 28.6139, lng: 77.209, timezone: '', sub: 'Test State, India' });
      const stored = JSON.parse(localStorage.getItem('salah.location.v1') || 'null');
      return {
        device, name: d.location.name, country: d.location.country, tz: d.location.timezone, source: d.location.source,
        approx: d.approximate, open: d.locationOpen, searching: d.searching, toast: d.toast, error: d.searchError, toast2: d.error,
        stored, method: d.settings.method, cardCount: d.prayerCards.length, thirtyOk: (d.thirtyDays || []).length === 30 && d.thirtyDays.every(r => r.fajr && r.fajr !== '\u2014')
      };
    } finally {
      window.fetch = orig;
    }
  })()`);
  console.log('   tz-fail city:', JSON.stringify({ name: cityTzFail.name, tz: cityTzFail.tz, device: cityTzFail.device, toast: cityTzFail.toast, method: cityTzFail.method }));
  check('chooseCity without timezone applies city using device timezone fallback', cityTzFail.name === 'Fallback City' && cityTzFail.country === 'India' && cityTzFail.tz === cityTzFail.device && cityTzFail.source === 'search' && cityTzFail.approx === false && cityTzFail.open === false && cityTzFail.searching === false, cityTzFail);
  check('timezone fallback toast warns user and location is persisted', cityTzFail.toast.indexOf('Location set to Fallback City') === 0 && cityTzFail.toast.indexOf('time zone lookup failed, using device time zone') >= 0 && cityTzFail.stored && cityTzFail.stored.name === 'Fallback City' && cityTzFail.stored.timezone === cityTzFail.device && cityTzFail.stored.source === 'search', { toast: cityTzFail.toast, stored: cityTzFail.stored });
  check('fallback city applies India default and recalculates valid timetable', cityTzFail.method === 'Karachi' && cityTzFail.cardCount === 6 && cityTzFail.thirtyOk === true, { method: cityTzFail.method });

  /* ===================== 12. loadLocation VALIDATION & DEFAULT NEVER PERSISTED ===================== */
  console.log('\n== 12. loadLocation validation and default fallback never persisted ==');
  const storageVal = await page.evaluate(`(() => {
    const d = ${D};
    const good = localStorage.getItem('salah.location.v1');
    const testLoad = (raw) => {
      try {
        if (raw === null) localStorage.removeItem('salah.location.v1');
        else localStorage.setItem('salah.location.v1', raw);
        const r = d.loadLocation();
        return r === null ? null : JSON.parse(JSON.stringify(r));
      } catch (e) { return 'THREW:' + e.message; }
    };
    const cases = {};
    cases.corruptJson = testLoad('{not json');
    cases.nullJson = testLoad('null');
    cases.array = testLoad('[1,2,3]');
    cases.missingLat = testLoad(JSON.stringify({ name: 'No coords', lng: 10, timezone: 'Asia/Dhaka', source: 'manual' }));
    cases.oobLat = testLoad(JSON.stringify({ name: 'OOB', lat: 91, lng: 10, timezone: 'Asia/Dhaka', source: 'manual' }));
    cases.oobLng = testLoad(JSON.stringify({ name: 'OOB', lat: 10, lng: -181, timezone: 'Asia/Dhaka', source: 'manual' }));
    cases.emptyStrings = testLoad(JSON.stringify({ name: 'Empty', lat: '', lng: '', timezone: 'Asia/Dhaka', source: 'manual' }));
    cases.boolCoords = testLoad(JSON.stringify({ name: 'Bool', lat: true, lng: false, timezone: 'Asia/Dhaka', source: 'manual' }));
    cases.badTz = testLoad(JSON.stringify({ name: 'BadTz', lat: 23.8, lng: 90.4, timezone: 'Not/AZone', source: 'manual' }));
    cases.defaultSource = testLoad(JSON.stringify({ name: 'Makkah', lat: 21.4225, lng: 39.8262, timezone: 'Asia/Riyadh', source: 'default' }));
    cases.validNumericStrings = testLoad(JSON.stringify({ name: 'Valid', lat: '23.8103', lng: '90.4125', timezone: 'Asia/Dhaka', source: 'manual', region: 'r', country: 'c' }));
    cases.missingKey = testLoad(null);
    if (good === null) localStorage.removeItem('salah.location.v1'); else localStorage.setItem('salah.location.v1', good);
    const restored = localStorage.getItem('salah.location.v1') === good;

    const locBefore = JSON.parse(JSON.stringify(d.location));
    d.location = { name: 'Makkah', region: 'Makkah Province', country: 'Saudi Arabia', lat: 21.4225, lng: 39.8262, timezone: 'Asia/Riyadh', source: 'default' };
    const persistDefault = d.persistLocation();
    const storageAfterDefault = localStorage.getItem('salah.location.v1') === good;
    d.location = locBefore;
    return JSON.parse(JSON.stringify({ cases, restored, persistDefault, storageAfterDefault }));
  })()`);
  console.log('   loadLocation:', JSON.stringify({ invalidAllNull: ['corruptJson','nullJson','array','missingLat','oobLat','oobLng','emptyStrings','boolCoords','badTz','defaultSource','missingKey'].map(k => storageVal.cases[k]), valid: storageVal.cases.validNumericStrings, restored: storageVal.restored, persistDefault: storageVal.persistDefault }));
  check('loadLocation rejects corrupt JSON/null/array/missing coords', ['corruptJson', 'nullJson', 'array', 'missingLat', 'emptyStrings', 'boolCoords', 'missingKey'].every(k => storageVal.cases[k] === null), storageVal.cases);
  check('loadLocation rejects out-of-range coords, invalid timezone and default source', storageVal.cases.oobLat === null && storageVal.cases.oobLng === null && storageVal.cases.badTz === null && storageVal.cases.defaultSource === null, storageVal.cases);
  check('loadLocation accepts numeric-string coords and normalizes them', storageVal.cases.validNumericStrings && storageVal.cases.validNumericStrings.name === 'Valid' && near(storageVal.cases.validNumericStrings.lat, 23.8103, 1e-6) && near(storageVal.cases.validNumericStrings.lng, 90.4125, 1e-6) && storageVal.cases.validNumericStrings.timezone === 'Asia/Dhaka' && storageVal.cases.validNumericStrings.source === 'manual', storageVal.cases.validNumericStrings);
  check('persistLocation refuses to store source=default and storage restored', storageVal.persistDefault === false && storageVal.storageAfterDefault === true && storageVal.restored === true, storageVal);

  /* ===================== 13. FINAL RELOAD PERSISTENCE ===================== */
  console.log('\n== 13. Final reload restores last valid location & settings ==');
  await page.send('Page.reload', { ignoreCache: true });
  await waitReady(page);
  await sleep(700);
  s = await snap(page);
  console.log('   final reload:', JSON.stringify({ loc: s.location, method: s.method, notice: s.notice, toast: s.toast }));
  check('final location persists across reload (Fallback City, device tz)', s.location.name === 'Fallback City' && s.location.country === 'India' && s.location.timezone === cityTzFail.device && s.location.source === 'search' && s.locationOpen === false && s.notice === '', s.location);
  check('final settings persist across reload (method Karachi) and no IP override', s.method === 'Karachi' && s.storedSettings && s.storedSettings.method === 'Karachi' && s.storedLocation && s.storedLocation.name === 'Fallback City' && s.approximate === false, { method: s.method, storedLoc: s.storedLocation });
  check('final reload timetable valid for all 6 prayers + 30 days', s.cards.length === 6 && s.cards.every(c => c.time && c.time !== '\u2014') && s.thirtyOk === true, s.cards);

  /* ===================== 14. FIRST-RUN ONBOARDING, PREVIEWS, SKIP / LOCATION, COUNTRY RESET & RELOAD ===================== */
  console.log('\n== 14. First-run onboarding, language/country previews, Skip/Use location, country reset, reload ==');
  // Mock IP geolocation (ipwho.is -> Karachi, Pakistan) on every navigation for deterministic first-visit autoLocate.
  const injectedIp = await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    const orig = window.fetch.bind(window);
    const jsonRes = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
    window.fetch = function (url, opts) {
      const u = String(url);
      if (u.indexOf('ipwho.is') >= 0) return Promise.resolve(jsonRes({ success: true, city: 'Karachi', region: 'Sindh', country: 'Pakistan', latitude: 24.8607, longitude: 67.0011, timezone: { id: 'Asia/Karachi' } }));
      return orig(url, opts);
    };
  })();` });
  // Fresh visit: clear persisted keys on the next document before the app boots (pagehide resets storage during unload).
  async function freshVisit() {
    const injectedClear = await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.removeItem('salah.settings.v1'); localStorage.removeItem('salah.location.v1'); } catch (e) {}` });
    try {
      await page.send('Page.reload', { ignoreCache: true });
      await waitBootFresh(page);
      await waitFor(page, `${D}.location.source === 'ip' && ${D}.location.name === 'Karachi' && document.querySelectorAll('#onb-lang option').length === 30 && document.querySelectorAll('#onb-country option').length === 198`, 10000);
      await sleep(350);
    } finally {
      await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: injectedClear.identifier });
    }
  }
  async function reloadFresh() {
    await page.send('Page.reload', { ignoreCache: true });
    await waitBootFresh(page);
    await sleep(500);
  }

  await freshVisit();
  const firstRun = await page.evaluate(`(async () => {
    const d = ${D};
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const langSel = document.querySelector('#onb-lang');
    const cSel = document.querySelector('#onb-country');
    const before = {
      open: d.onboardOpen, onboarded: d.settings.onboarded, modalOpen: document.documentElement.classList.contains('modal-open'),
      lang: d.settings.lang, onbLang: d.onbLang, onbCountry: d.onbCountry, countryCode: d.settings.countryCode, method: d.settings.method,
      langOptions: langSel ? langSel.options.length : 0, countryOptions: cSel ? cSel.options.length : 0,
      loc: { name: d.location.name, region: d.location.region, country: d.location.country, timezone: d.location.timezone, source: d.location.source },
      approximate: d.approximate, notice: d.notice, htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir,
      title: document.title,
      skipVisible: [...document.querySelectorAll('.modal button')].some(b => b.offsetParent !== null && b.textContent.trim() === d.t('onbSkip')),
      useLocVisible: [...document.querySelectorAll('.modal button')].some(b => b.offsetParent !== null && b.textContent.trim() === d.t('onbUseLocation')),
      startVisible: [...document.querySelectorAll('.modal button')].some(b => b.offsetParent !== null && b.textContent.trim() === d.t('onbStart'))
    };
    // Escape must not close onboarding
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wait(150);
    return { before, openAfterEscape: d.onboardOpen, modalAfterEscape: document.documentElement.classList.contains('modal-open') };
  })()`);
  console.log('   firstRun visit:', JSON.stringify(firstRun.before));
  check('firstRun visit opens onboarding over the auto-located IP fallback (Karachi, Pakistan, en, 30 languages, 198 country options)',
    firstRun.before.open === true && firstRun.before.onboarded === false && firstRun.before.modalOpen === true && firstRun.before.lang === 'en' && firstRun.before.onbLang === 'en' && firstRun.before.onbCountry === '' && firstRun.before.countryCode === '' && firstRun.before.method === 'Karachi' && firstRun.before.langOptions === 30 && firstRun.before.countryOptions === 198 && firstRun.before.loc.name === 'Karachi' && firstRun.before.loc.country === 'Pakistan' && firstRun.before.loc.timezone === 'Asia/Karachi' && firstRun.before.loc.source === 'ip' && firstRun.before.approximate === true && firstRun.before.notice !== '' && firstRun.before.htmlLang === 'en' && firstRun.before.htmlDir === 'ltr',
    firstRun.before);
  check('firstRun visit onboarding shows Get started, Use my current location and Skip for now', firstRun.before.startVisible && firstRun.before.useLocVisible && firstRun.before.skipVisible, firstRun.before);
  check('Escape leaves onboarding open and page locked (modal-open)', firstRun.openAfterEscape === true && firstRun.modalAfterEscape === true, { open: firstRun.openAfterEscape, modalOpen: firstRun.modalAfterEscape });

  const preview = await page.evaluate(`(async () => {
    const d = ${D};
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const out = {};
    const langSel = document.querySelector('#onb-lang');
    langSel.value = 'ur'; langSel.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(280);
    out.ur = {
      lang: d.settings.lang, onbLang: d.onbLang, touched: d.onbLangTouched, open: d.onboardOpen,
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir, title: document.title,
      modalOpen: document.documentElement.classList.contains('modal-open'),
      startText: (() => { const b = [...document.querySelectorAll('.modal button')].find(x => x.offsetParent !== null && x.textContent.trim() === d.t('onbStart')); return b ? b.textContent.trim() : ''; })()
    };
    const cSel = document.querySelector('#onb-country');
    cSel.value = 'SA'; cSel.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(280);
    out.sa = {
      onbCountry: d.onbCountry, onbLang: d.onbLang, touched: d.onbLangTouched, lang: d.settings.lang, method: d.settings.method,
      open: d.onboardOpen, onboarded: d.settings.onboarded, countryCode: d.settings.countryCode,
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir, title: document.title,
      info: d.onbCountryInfo(), methodShown: d.onbCountryMethod(),
      selectDir: getComputedStyle(document.querySelector('#onb-country')).direction
    };
    // Manual language override after a country pick must win at finish
    const langSel2 = document.querySelector('#onb-lang');
    langSel2.value = 'bn'; langSel2.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(280);
    out.bnPick = {
      lang: d.settings.lang, onbLang: d.onbLang, touched: d.onbLangTouched, open: d.onboardOpen,
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir, title: document.title,
      startText: (() => { const b = [...document.querySelectorAll('.modal button')].find(x => x.offsetParent !== null && x.textContent.trim() === d.t('onbStart')); return b ? b.textContent.trim() : ''; })()
    };
    const startBtn = [...document.querySelectorAll('.modal button')].find(b => b.offsetParent !== null && b.textContent.trim() === d.t('onbStart'));
    if (startBtn) startBtn.click();
    await wait(550);
    out.finished = {
      open: d.onboardOpen, modalOpen: document.documentElement.classList.contains('modal-open'),
      lang: d.settings.lang, countryCode: d.settings.countryCode, onboarded: d.settings.onboarded,
      method: d.settings.method, methodCustomized: d.methodCustomized,
      loc: { name: d.location.name, region: d.location.region, country: d.location.country, timezone: d.location.timezone, source: d.location.source, lat: d.location.lat, lng: d.location.lng },
      approximate: d.approximate, htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir, title: document.title,
      heading: document.querySelector('#next-prayer-heading').textContent.trim(), heroName: d.hero.name,
      stored: JSON.parse(localStorage.getItem('salah.settings.v1') || 'null'),
      storedLoc: JSON.parse(localStorage.getItem('salah.location.v1') || 'null')
    };
    return out;
  })()`);
  console.log('   preview:', JSON.stringify({ ur: preview.ur, sa: preview.sa, bnPick: preview.bnPick }));
  check('language pick Urdu previews RTL immediately while onboarding stays open', preview.ur.lang === 'ur' && preview.ur.onbLang === 'ur' && preview.ur.touched === true && preview.ur.open === true && preview.ur.htmlLang === 'ur' && preview.ur.htmlDir === 'rtl' && /[\u0600-\u06FF]/.test(preview.ur.title) && preview.ur.modalOpen === true && /[\u0600-\u06FF]/.test(preview.ur.startText), preview.ur);
  check('country pick Saudi Arabia previews only capital/Riyadh info + Umm al-Qura method, keeping the explicit Urdu/RTL language (no auto language), without finishing', preview.sa.onbCountry === 'SA' && preview.sa.onbLang === 'ur' && preview.sa.touched === true && preview.sa.lang === 'ur' && preview.sa.method === 'UmmAlQura' && preview.sa.open === true && preview.sa.onboarded === false && preview.sa.countryCode === '' && preview.sa.htmlLang === 'ur' && preview.sa.htmlDir === 'rtl' && /[\u0600-\u06FF]/.test(preview.sa.title) && preview.sa.info === 'Riyadh · Asia/Riyadh' && /Qura/.test(preview.sa.methodShown) && preview.sa.selectDir === 'rtl', preview.sa);
  check('manual language pick Bengali after country pick sets touched and switches back to LTR', preview.bnPick.lang === 'bn' && preview.bnPick.onbLang === 'bn' && preview.bnPick.touched === true && preview.bnPick.open === true && preview.bnPick.htmlLang === 'bn' && preview.bnPick.htmlDir === 'ltr' && /[\u0980-\u09FF]/.test(preview.bnPick.title) && preview.bnPick.startText === 'শুরু করুন', preview.bnPick);
  const fin = preview.finished;
  check('Get started closes onboarding with manually chosen Bengali while applying Saudi country/location/method', fin.open === false && fin.modalOpen === false && fin.lang === 'bn' && fin.countryCode === 'SA' && fin.onboarded === true && fin.method === 'UmmAlQura' && fin.methodCustomized === false && fin.loc.name === 'Riyadh' && fin.loc.country === 'Saudi Arabia' && fin.loc.timezone === 'Asia/Riyadh' && fin.loc.source === 'country' && fin.htmlLang === 'bn' && fin.htmlDir === 'ltr' && /[\u0980-\u09FF]/.test(fin.title) && fin.heading === fin.heroName, fin);
  check('Get started persists language/country/methodCustomized/onboarded and country-source location', fin.stored && fin.stored.lang === 'bn' && fin.stored.countryCode === 'SA' && fin.stored.method === 'UmmAlQura' && fin.stored.onboarded === true && fin.stored.methodCustomized === false && fin.storedLoc && fin.storedLoc.name === 'Riyadh' && fin.storedLoc.source === 'country' && fin.storedLoc.timezone === 'Asia/Riyadh', { stored: fin.stored, storedLoc: fin.storedLoc });

  await reloadFresh();
  const afterReload1 = await page.evaluate(`(() => {
    const d = ${D};
    return {
      open: d.onboardOpen, onboarded: d.settings.onboarded, lang: d.settings.lang, countryCode: d.settings.countryCode, method: d.settings.method, methodCustomized: d.methodCustomized,
      loc: { name: d.location.name, country: d.location.country, timezone: d.location.timezone, source: d.location.source },
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir, title: document.title,
      modalOpen: document.documentElement.classList.contains('modal-open'),
      stored: JSON.parse(localStorage.getItem('salah.settings.v1') || 'null')
    };
  })()`);
  console.log('   reload after Get started:', JSON.stringify(afterReload1));
  check('reload after Get started does not reopen onboarding and restores Bengali + Saudi Arabia + Riyadh', afterReload1.open === false && afterReload1.onboarded === true && afterReload1.lang === 'bn' && afterReload1.countryCode === 'SA' && afterReload1.method === 'UmmAlQura' && afterReload1.methodCustomized === false && afterReload1.loc.name === 'Riyadh' && afterReload1.loc.country === 'Saudi Arabia' && afterReload1.loc.timezone === 'Asia/Riyadh' && afterReload1.loc.source === 'country' && afterReload1.htmlLang === 'bn' && afterReload1.htmlDir === 'ltr' && /[\u0980-\u09FF]/.test(afterReload1.title) && afterReload1.modalOpen === false && afterReload1.stored && afterReload1.stored.lang === 'bn' && afterReload1.stored.countryCode === 'SA', afterReload1);

  // Skip path on a fresh visit
  await freshVisit();
  const skipped = await page.evaluate(`(async () => {
    const d = ${D};
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const before = { open: d.onboardOpen, onboarded: d.settings.onboarded, lang: d.settings.lang, countryCode: d.settings.countryCode, loc: d.location.name, source: d.location.source };
    const btn = [...document.querySelectorAll('.modal button')].find(b => b.offsetParent !== null && b.textContent.trim() === d.t('onbSkip'));
    if (btn) btn.click();
    await wait(450);
    const raw = JSON.parse(localStorage.getItem('salah.settings.v1') || 'null');
    return {
      before, clicked: !!btn, open: d.onboardOpen, onboarded: d.settings.onboarded, lang: d.settings.lang, countryCode: d.settings.countryCode,
      modalOpen: document.documentElement.classList.contains('modal-open'), storedOnboarded: raw && raw.onboarded, storedLang: raw && raw.lang,
      storedLoc: JSON.parse(localStorage.getItem('salah.location.v1') || 'null')
    };
  })()`);
  console.log('   skip:', JSON.stringify(skipped));
  check('Skip for now closes onboarding, marks onboarded and keeps English + auto-located IP fallback persisted', skipped.before.open === true && skipped.before.onboarded === false && skipped.before.lang === 'en' && skipped.clicked === true && skipped.open === false && skipped.onboarded === true && skipped.lang === 'en' && skipped.countryCode === '' && skipped.modalOpen === false && skipped.storedOnboarded === true && skipped.storedLang === 'en' && skipped.storedLoc && skipped.storedLoc.name === 'Karachi' && skipped.storedLoc.source === 'ip', skipped);
  await reloadFresh();
  const skipReload = await page.evaluate(`(() => {
    const d = ${D};
    return { open: d.onboardOpen, onboarded: d.settings.onboarded, lang: d.settings.lang, countryCode: d.settings.countryCode, method: d.settings.method,
      locName: d.location.name, locSource: d.location.source, approximate: d.approximate, htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir };
  })()`);
  check('reload after Skip does not reopen onboarding and keeps auto-located IP fallback', skipReload.open === false && skipReload.onboarded === true && skipReload.lang === 'en' && skipReload.countryCode === '' && skipReload.method === 'Karachi' && skipReload.locName === 'Karachi' && skipReload.locSource === 'ip' && skipReload.approximate === true && skipReload.htmlLang === 'en' && skipReload.htmlDir === 'ltr', skipReload);

  // Use my current location path on a fresh visit: mocked GPS rejects -> mocked IP resolves Karachi, English stays
  await freshVisit();
  const useLoc = await page.evaluate(`(async () => {
    const d = ${D};
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    window.__gpsCalls = 0;
    window.getBrowserPosition = () => { window.__gpsCalls++; return Promise.reject({ code: 1, message: 'User denied Geolocation' }); };
    d.toast = ''; d.locateError = ''; d.error = '';
    const before = { open: d.onboardOpen, onboarded: d.settings.onboarded, lang: d.settings.lang, countryCode: d.settings.countryCode };
    const btn = [...document.querySelectorAll('.modal button')].find(b => b.offsetParent !== null && b.textContent.trim() === d.t('onbUseLocation'));
    if (btn) btn.click();
    for (let i = 0; i < 90; i++) {
      if (window.__gpsCalls > 0 && !d.locating && d.toast && /permission was denied/.test(d.toast)) break;
      await wait(100);
    }
    await wait(300);
    const raw = JSON.parse(localStorage.getItem('salah.settings.v1') || 'null');
    return {
      clicked: !!btn, gpsCalls: window.__gpsCalls, before,
      open: d.onboardOpen, onboarded: d.settings.onboarded, lang: d.settings.lang, countryCode: d.settings.countryCode,
      method: d.settings.method, methodCustomized: d.methodCustomized, locating: d.locating,
      loc: { name: d.location.name, country: d.location.country, timezone: d.location.timezone, source: d.location.source },
      approximate: d.approximate, toast: d.toast, locateError: d.locateError, error: d.error,
      modalOpen: document.documentElement.classList.contains('modal-open'), htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir,
      storedLang: raw && raw.lang, storedCountryCode: raw && raw.countryCode, storedOnboarded: raw && raw.onboarded, storedMethod: raw && raw.method,
      storedLoc: JSON.parse(localStorage.getItem('salah.location.v1') || 'null')
    };
  })()`);
  console.log('   use location:', JSON.stringify(useLoc));
  check('Use my current location closes onboarding and marks onboarded while keeping English', useLoc.before.open === true && useLoc.clicked === true && useLoc.gpsCalls === 1 && useLoc.open === false && useLoc.onboarded === true && useLoc.lang === 'en' && useLoc.countryCode === '' && useLoc.modalOpen === false && useLoc.htmlLang === 'en' && useLoc.htmlDir === 'ltr' && useLoc.storedLang === 'en' && useLoc.storedOnboarded === true && useLoc.storedCountryCode === '', useLoc);
  check('Use my current location falls back to mocked IP (Karachi, Pakistan, Asia/Karachi, approximate) with denied toast', useLoc.loc.name === 'Karachi' && useLoc.loc.country === 'Pakistan' && useLoc.loc.timezone === 'Asia/Karachi' && useLoc.loc.source === 'ip' && useLoc.approximate === true && useLoc.method === 'Karachi' && useLoc.methodCustomized === false && useLoc.locating === false && useLoc.toast.indexOf('permission was denied') >= 0 && useLoc.toast.indexOf('approximate location') >= 0 && useLoc.locateError === '' && useLoc.error === '' && useLoc.storedMethod === 'Karachi' && useLoc.storedLoc && useLoc.storedLoc.source === 'ip' && useLoc.storedLoc.name === 'Karachi', useLoc);

  const countryFlow = await page.evaluate(`(async () => {
    const d = ${D};
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const out = {};
    d.setCountry('SA');
    await wait(320);
    out.sa = {
      lang: d.settings.lang, countryCode: d.settings.countryCode, method: d.settings.method, methodCustomized: d.methodCustomized,
      loc: { name: d.location.name, country: d.location.country, timezone: d.location.timezone, source: d.location.source },
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir,
      stored: JSON.parse(localStorage.getItem('salah.settings.v1') || 'null'),
      storedLoc: JSON.parse(localStorage.getItem('salah.location.v1') || 'null')
    };
    d.setLanguage('ar');
    await wait(220);
    d.setCountry('');
    for (let i = 0; i < 70; i++) {
      if (d.location.name === 'Karachi' && d.location.source === 'ip' && d.settings.method === 'Karachi') break;
      await wait(100);
    }
    await wait(320);
    const raw = JSON.parse(localStorage.getItem('salah.settings.v1') || 'null');
    out.cleared = {
      lang: d.settings.lang, countryCode: d.settings.countryCode, method: d.settings.method, methodCustomized: d.methodCustomized,
      loc: { name: d.location.name, country: d.location.country, timezone: d.location.timezone, source: d.location.source },
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir,
      storedCountryCode: raw && raw.countryCode, storedLang: raw && raw.lang, storedMethod: raw && raw.method,
      storedLoc: JSON.parse(localStorage.getItem('salah.location.v1') || 'null')
    };
    const ok = d.applyLocation({ name: 'London', region: 'England', country: 'United Kingdom', lat: 51.5074, lng: -0.1278, timezone: 'Europe/London', source: 'search' });
    await wait(300);
    const raw2 = JSON.parse(localStorage.getItem('salah.settings.v1') || 'null');
    out.normalLoc = {
      ok, lang: d.settings.lang, countryCode: d.settings.countryCode, method: d.settings.method,
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir,
      loc: { name: d.location.name, country: d.location.country, timezone: d.location.timezone, source: d.location.source },
      storedLang: raw2 && raw2.lang, storedCode: raw2 && raw2.countryCode, storedMethod: raw2 && raw2.method
    };
    d.setCountry('SA');
    await wait(320);
    out.saAgain = { lang: d.settings.lang, dir: document.documentElement.dir, countryCode: d.settings.countryCode, method: d.settings.method, locName: d.location.name, locTz: d.location.timezone };
    return out;
  })()`);
  console.log('   country flow:', JSON.stringify(countryFlow));
  const csa = countryFlow.sa;
  check('setCountry(SA) applies Riyadh, Asia/Riyadh, UmmAlQura (methodCustomized false) and country source without changing explicit English/LTR', csa.lang === 'en' && csa.countryCode === 'SA' && csa.method === 'UmmAlQura' && csa.methodCustomized === false && csa.loc.name === 'Riyadh' && csa.loc.country === 'Saudi Arabia' && csa.loc.timezone === 'Asia/Riyadh' && csa.loc.source === 'country' && csa.htmlLang === 'en' && csa.htmlDir === 'ltr' && csa.stored && csa.stored.lang === 'en' && csa.stored.countryCode === 'SA' && csa.stored.method === 'UmmAlQura' && csa.stored.methodCustomized === false && csa.storedLoc && csa.storedLoc.name === 'Riyadh' && csa.storedLoc.source === 'country', csa);
  const ccl = countryFlow.cleared;
  check('explicit Arabic then setCountry("") clears countryCode without changing language (Arabic/RTL stays) and triggers autoLocate IP fallback (Karachi/Pakistan, Karachi method)', ccl.lang === 'ar' && ccl.countryCode === '' && ccl.method === 'Karachi' && ccl.loc.name === 'Karachi' && ccl.loc.country === 'Pakistan' && ccl.loc.timezone === 'Asia/Karachi' && ccl.loc.source === 'ip' && ccl.htmlLang === 'ar' && ccl.htmlDir === 'rtl' && ccl.storedCountryCode === '' && ccl.storedLang === 'ar' && ccl.storedMethod === 'Karachi' && ccl.storedLoc && ccl.storedLoc.name === 'Karachi' && ccl.storedLoc.source === 'ip', ccl);
  const cnl = countryFlow.normalLoc;
  check('normal applyLocation (search) applies country default method but never changes language or countryCode', cnl.ok === true && cnl.lang === 'ar' && cnl.countryCode === '' && cnl.method === 'MoonsightingCommittee' && cnl.htmlLang === 'ar' && cnl.htmlDir === 'rtl' && cnl.loc.name === 'London' && cnl.loc.country === 'United Kingdom' && cnl.loc.timezone === 'Europe/London' && cnl.loc.source === 'search' && cnl.storedLang === 'ar' && cnl.storedCode === '' && cnl.storedMethod === 'MoonsightingCommittee', cnl);
  check('re-selecting SA before reload restores Arabic/Riyadh/UmmAlQura', countryFlow.saAgain.lang === 'ar' && countryFlow.saAgain.dir === 'rtl' && countryFlow.saAgain.countryCode === 'SA' && countryFlow.saAgain.method === 'UmmAlQura' && countryFlow.saAgain.locName === 'Riyadh' && countryFlow.saAgain.locTz === 'Asia/Riyadh', countryFlow.saAgain);

  await reloadFresh();
  const afterReload2 = await page.evaluate(`(() => {
    const d = ${D};
    return {
      open: d.onboardOpen, onboarded: d.settings.onboarded, lang: d.settings.lang, countryCode: d.settings.countryCode, method: d.settings.method, methodCustomized: d.methodCustomized,
      locName: d.location.name, locCountry: d.location.country, locTz: d.location.timezone, locSource: d.location.source, approximate: d.approximate,
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir, pageDir: getComputedStyle(document.documentElement).direction,
      title: document.title, modalOpen: document.documentElement.classList.contains('modal-open'),
      selectDir: getComputedStyle(document.querySelector('#country-select')).direction,
      stored: JSON.parse(localStorage.getItem('salah.settings.v1') || 'null'),
      storedLoc: JSON.parse(localStorage.getItem('salah.location.v1') || 'null')
    };
  })()`);
  console.log('   reload after SA:', JSON.stringify(afterReload2));
  check('reload preserves Saudi Arabia Arabic/RTL (html dir=rtl, page + select direction rtl, Arabic title, no onboarding)', afterReload2.open === false && afterReload2.onboarded === true && afterReload2.lang === 'ar' && afterReload2.countryCode === 'SA' && afterReload2.method === 'UmmAlQura' && afterReload2.methodCustomized === false && afterReload2.locName === 'Riyadh' && afterReload2.locCountry === 'Saudi Arabia' && afterReload2.locTz === 'Asia/Riyadh' && afterReload2.locSource === 'country' && afterReload2.approximate === false && afterReload2.htmlLang === 'ar' && afterReload2.htmlDir === 'rtl' && afterReload2.pageDir === 'rtl' && /[\u0600-\u06FF]/.test(afterReload2.title) && afterReload2.modalOpen === false && afterReload2.selectDir === 'rtl' && afterReload2.stored && afterReload2.stored.lang === 'ar' && afterReload2.stored.countryCode === 'SA' && afterReload2.stored.method === 'UmmAlQura' && afterReload2.stored.onboarded === true && afterReload2.storedLoc && afterReload2.storedLoc.name === 'Riyadh' && afterReload2.storedLoc.source === 'country', afterReload2);

  // Cleanup: stop IP mocking and clear persisted test keys.
  try { await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: injectedIp.identifier }); } catch (e) {}
  await page.evaluate(`(() => { try { localStorage.removeItem('salah.settings.v1'); localStorage.removeItem('salah.location.v1'); } catch (e) {} return true; })()`);
  await sleep(250);

  await sleep(300);
  console.log('\nRuntime errors:', page.errors.length ? page.errors.join('\n') : 'none');
  check('zero runtime/console errors during location tests', page.errors.length === 0, page.errors);

  console.log('\n==============================');
  console.log(`RESULT: ${passes} passed, ${failures} failed`);
  console.log('==============================');
  try { await fetch('http://127.0.0.1:' + PORT + '/json/close/' + target.id); } catch (e) {}
  page.ws.close();
  try { stopChrome(chrome); } catch (e) {}
  setTimeout(() => process.exit(failures ? 1 : 0), 400);
})().catch((e) => {
  console.error('HARNESS ERROR:', e && e.stack || e);
  try { stopChrome(chrome); } catch (_) {}
  setTimeout(() => process.exit(2), 400);
});
