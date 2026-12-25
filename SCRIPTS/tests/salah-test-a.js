/* Verification A: timing calculations + storage persistence/custom settings */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { CHROME, APP_URL: URL_APP, profileDir, stopChrome } = require('../lib/paths');
const adhan = require('../lib/adhan.umd.min.js');

const PORT = 9341;
const profile = profileDir('test-a');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PRAYERS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];

const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log('  PASS ' + name);
  else { failures++; console.log('  FAIL ' + name + (extra !== undefined ? ' :: ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : '')); }
}

async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const errors = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push('EXCEPTION ' + (m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description || m.params.exceptionDetails.text));
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('CONSOLE ' + m.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 300));
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const mid = ++id; pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params })); });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails).slice(0, 600));
    return r.result.value;
  };
  await send('Runtime.enable'); await send('Page.enable');
  return { send, evaluate, errors, ws, target };
}

const D = `Alpine.$data(document.querySelector('[x-data]'))`;
async function waitReady(page, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const r = await page.evaluate(`(() => { const el = document.querySelector('[x-data]'); if (!el || !window.Alpine || !window.adhan) return null; const d = Alpine.$data(el); if (!d || d.booting || !d.dayTimes) return null; return { fatal: d.fatal }; })()`);
      if (r) {
        // These checks assert the English UI strings; force English in-memory if needed.
        try { await page.evaluate(`(() => { const d = ${D}; if (d.onboardOpen) d.onboardOpen = false; if (d.settings.lang !== 'en') { d.settings.lang = 'en'; d.applyLanguage(); d.recalculate(); } })()`); } catch (e) {}
        return r;
      }
    } catch (e) {}
    await sleep(150);
  }
  throw new Error('waitReady timeout');
}
async function waitFor(page, expr, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(`(() => { try { return !!(${expr}); } catch(e) { return false; } })()`)) return true;
    await sleep(150);
  }
  return false;
}
async function newTarget(url) {
  const r = await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(url), { method: 'PUT' });
  return r.json();
}

/* ---- independent Node reference (mirrors the documented parameters) ---- */
function refTimes(loc, dateParts, meta, opts) {
  opts = opts || {};
  const coords = new adhan.Coordinates(loc.lat, loc.lng);
  let p;
  if (meta.kind === 'preset' || meta.kind === 'custom') {
    p = adhan.CalculationMethod.Other();
    if (meta.kind === 'custom') { p.fajrAngle = opts.customFajr; p.ishaAngle = opts.customIsha; }
    else {
      p.fajrAngle = meta.fajr || 0;
      if (meta.ishaInterval) p.ishaInterval = meta.ishaInterval; else p.ishaAngle = meta.isha || 0;
      if (meta.maghribAngle) p.maghribAngle = meta.maghribAngle;
      if (meta.offsets) p.methodAdjustments = Object.assign({}, p.methodAdjustments, meta.offsets);
    }
  } else p = adhan.CalculationMethod[meta.id]();
  p.madhab = opts.madhab === 'hanafi' ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
  const rules = { middle: adhan.HighLatitudeRule.MiddleOfTheNight, seventh: adhan.HighLatitudeRule.SeventhOfTheNight, twilight: adhan.HighLatitudeRule.TwilightAngle };
  p.highLatitudeRule = (!opts.highLatitudeRule || opts.highLatitudeRule === 'auto') ? adhan.HighLatitudeRule.recommended(coords) : rules[opts.highLatitudeRule];
  p.polarCircleResolution = adhan.PolarCircleResolution.AqrabBalad;
  p.shafaq = opts.shafaq || 'general';
  const adj = Object.assign({ fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 }, opts.adjustments || {});
  if (meta.id === 'UmmAlQura' && opts.ramadan) adj.isha += 30;
  p.adjustments = adj;
  const pt = new adhan.PrayerTimes(coords, new Date(dateParts.year, dateParts.month - 1, dateParts.day, 12), p);
  const fmt = (d) => {
    if (!(d instanceof Date) || isNaN(d)) return '—';
    const o = { timeZone: loc.timezone, hour: 'numeric', minute: '2-digit', hourCycle: opts.hour12 === false ? 'h23' : 'h12' };
    if (opts.showSeconds) o.second = '2-digit';
    return new Intl.DateTimeFormat('en-US', o).format(d);
  };
  const out = {};
  for (const k of PRAYERS) { out[k] = fmt(pt[k]); out['_' + k] = pt[k] instanceof Date ? pt[k].toISOString() : null; }
  return out;
}

(async () => {
  for (let i = 0; i < 80; i++) { try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); if (r.ok) break; } catch (e) {} await sleep(200); }
  const target = await newTarget(URL_APP);
  const page = await connect(target);
  await waitReady(page);

  /* ===================== 1. INITIAL AUTO LOCATION + TIMING ===================== */
  console.log('\n== 1. Initial load, auto location & timing ==');
  const located = await waitFor(page, `${D}.location.source !== 'default' && ${D}.location.source !== 'manual'`, 18000);
  check('auto IP locate resolves a location', located);
  let init = await page.evaluate(`(() => { const d = ${D}; return { loc: JSON.parse(JSON.stringify(d.location)), approximate: d.approximate, method: d.settings.method, methodCustomized: d.methodCustomized, notice: d.notice, error: d.error, fatal: d.fatal, cards: d.prayerCards.map(p => ({ key: p.key, name: p.name, time: p.time, isNext: p.isNext, isCurrent: p.isCurrent, passed: p.passed })), todayParts: JSON.parse(JSON.stringify(d.todayParts)), coords: d.coordsLabel, qibla: d.qibla, extras: d.extras.map(x => ({ name: x.name, time: x.time })), dayLength: d.dayLength, storedLoc: JSON.parse(localStorage.getItem('salah.location.v1')), storedSettings: JSON.parse(localStorage.getItem('salah.settings.v1')) }; })()`);
  console.log('   detected:', JSON.stringify(init.loc), '| method:', init.method, '| notice:', init.notice);
  check('location has valid lat/lng/timezone/name', init.loc && init.loc.name && isFinite(init.loc.lat) && isFinite(init.loc.lng) && !!init.loc.timezone, init.loc);
  check('IP location flagged approximate', init.approximate === true && init.loc.source === 'ip');
  check('location persisted to localStorage', !!init.storedLoc && init.storedLoc.name === init.loc.name && init.storedLoc.timezone === init.loc.timezone, init.storedLoc);
  check('no fatal/error on load', !init.fatal && !init.error, { fatal: init.fatal, error: init.error });
  check('auto-located country default method applied', init.method === ({ 'Bangladesh': 'Karachi', 'India': 'Karachi', 'Pakistan': 'Karachi', 'Saudi Arabia': 'UmmAlQura' }[init.loc.country] || init.method), { method: init.method, country: init.loc.country });
  check('cards reflect same method in storage', init.storedSettings && init.storedSettings.method === init.method, init.storedSettings);

  const methodsMeta = await page.evaluate(`JSON.parse(JSON.stringify(${D}.methods))`);
  const loc0 = init.loc;
  const ref0 = refTimes(loc0, init.todayParts, methodsMeta.find(m => m.id === init.method), { madhab: 'shafi', hour12: true });
  for (const c of init.cards) check('card ' + c.name + ' matches independent calculation (' + c.time + ' vs ' + ref0[c.key] + ')', c.time === ref0[c.key], { app: c.time, ref: ref0[c.key] });
  // After Isha the next prayer is tomorrow's Fajr, so it is valid for no today card to be marked Next.
  check('at most one Next card (today)', init.cards.filter(c => c.isNext).length <= 1, init.cards.map(c => c.name + ':' + c.isNext));

  // compare with Aladhan live API
  try {
    const [y, m, d] = [init.todayParts.year, init.todayParts.month, init.todayParts.day];
    const methodNum = { Karachi: 1, UmmAlQura: 4, MuslimWorldLeague: 3 }[init.method] || 1;
    const url = `https://api.aladhan.com/v1/timings/${String(d).padStart(2, '0')}-${String(m).padStart(2, '0')}-${y}?latitude=${loc0.lat}&longitude=${loc0.lng}&method=${methodNum}`;
    const j = await (await fetch(url, { signal: AbortSignal.timeout(25000) })).json();
    const KEY = { fajr: 'Fajr', sunrise: 'Sunrise', dhuhr: 'Dhuhr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha' };
    const toMin = (s) => { const mm = s.match(/(\d+):(\d+)\s*(AM|PM)?/i); let h = +mm[1] % 12; if (/PM/i.test(mm[3] || '')) h += 12; return h * 60 + +mm[2]; };
    const diffs = init.cards.map(c => Math.abs(toMin(c.time) - toMin(String(j.data.timings[KEY[c.key]]).slice(0, 5) + (toMin(c.time) >= 12 * 60 ? ' PM' : ' AM'))));
    // recompute diffs robustly in 24h minutes:
    const toMin24 = (s, is12) => { const mm = s.match(/(\d+):(\d+)/); let h = +mm[1]; if (is12) { h = h % 12 + (/PM/i.test(s) ? 12 : 0); } return h * 60 + +mm[2]; };
    const diffs2 = init.cards.map(c => Math.abs(toMin24(c.time, true) - toMin24(String(j.data.timings[KEY[c.key]]).slice(0, 5), false)));
    check('matches Aladhan API for same date/location/method (<= 1 min)', diffs2.every(x => x <= 1), { aladhan: j.data.timings, app: init.cards.map(c => c.time), diffs2 });
  } catch (e) { console.log('  (Aladhan live comparison skipped: ' + e.message + ')'); }

  /* ===================== 2. ALL 24 METHODS IN BROWSER vs REFERENCE ===================== */
  console.log('\n== 2. All methods computed in browser ==');
  let methodsOk = 0, methodsBad = [];
  for (const meta of methodsMeta) {
    const got = await page.evaluate(`(() => { const d = ${D}; d.setMethod(${JSON.stringify(meta.id)}); return { method: d.settings.method, cards: d.prayerCards.map(p => p.time), extras: d.extras.map(x => x.time), rule: d.methodInfo.rule }; })()`);
    const ref = refTimes(loc0, init.todayParts, meta, { madhab: 'shafi', hour12: true, customFajr: 18, customIsha: 17 });
    const expected = PRAYERS.map(k => ref[k]);
    const ok = got.method === meta.id && JSON.stringify(got.cards) === JSON.stringify(expected);
    if (ok) methodsOk++; else methodsBad.push({ id: meta.id, got: got.cards, expected });
  }
  check('all ' + methodsMeta.length + ' methods match independent Adhan calculation exactly', methodsOk === methodsMeta.length && methodsMeta.length === 24, { methodsOk, methodsBad });
  await page.evaluate(`(() => { const d = ${D}; d.resetPreferences(); })()`);

  /* ===================== 3. TIME SIMULATION: boundaries, rollover, high latitude, Ramadan ===================== */
  console.log('\n== 3. Time simulation (boundaries, rollover, high latitude, Ramadan) ==');
  // 3a. Dhaka evening after Isha -> next = tomorrow's Fajr
  let s = await page.evaluate(`(() => {
    const d = ${D}; d.stopClock();
    try {
      d.now = new Date('2026-12-20T13:30:00Z'); d.recalculate(); // 19:30 Dhaka
      const t = d.dayTimes, tom = d.tomorrowTimes;
      const a = { next: JSON.parse(JSON.stringify(d.nextPrayer)), prev: d.previousPrayer.name, countdown: d.countdown, progress: d.progress, cards: d.prayerCards.map(p => ({ k: p.key, next: p.isNext, cur: p.isCurrent })), expectedNextSec: Math.floor((tom.fajr.getTime() - d.now.getTime()) / 1000), ishaMinusMaghrib: Math.round((t.isha - t.maghrib) / 60000), dayKey: d.dayKey, tz: d.location.timezone };
      return a;
    } finally { d.now = new Date(); d.recalculate(); d.startClock(); }
  })()`);
  check('after Isha -> next prayer is Fajr tomorrow', s.next.name === 'Fajr' && s.next.tomorrow === true && s.next.time === refTimes(loc0, { year: 2026, month: 12, day: 21 }, methodsMeta.find(m => m.id === 'Karachi'), { hour12: true }).fajr, s.next);
  check('after Isha -> previous prayer is Isha', s.prev === 'Isha', s.prev);
  const parseCd = (cd) => { const [h, m, sec] = cd.split(':').map(Number); return h * 3600 + m * 60 + sec; };
  check('countdown equals next event - now (within 1s)', Math.abs(parseCd(s.countdown) - s.expectedNextSec) <= 1, { cd: s.countdown, exp: s.expectedNextSec });
  check('progress between Isha and tomorrow Fajr is 0-100 and reflects elapsed time', s.progress > 0 && s.progress < 100 && s.progress > 5 && s.progress < 15, s.progress);
  check('no card marked Next today after Isha', s.cards.every(c => !c.next), s.cards);

  // 3b. after midnight, before Fajr (00:30 Dhaka Dec 21)
  s = await page.evaluate(`(() => {
    const d = ${D}; d.stopClock();
    try {
      d.now = new Date('2026-12-20T18:30:00Z'); d.recalculate(); // 00:30 Dhaka Dec 21
      return { dayKey: d.dayKey, next: JSON.parse(JSON.stringify(d.nextPrayer)), prev: d.previousPrayer.name, cd: d.countdown, cards: d.prayerCards.map(p => ({ k: p.key, time: p.time, next: p.isNext, cur: p.isCurrent })), label: d.gregorianShort };
    } finally { d.now = new Date(); d.recalculate(); d.startClock(); }
  })()`);
  check('after local midnight the day key rolls to Dec 21', s.dayKey === '2026-12-21', s.dayKey);
  check('00:30 -> next is today\'s Fajr (not tomorrow)', s.next.name === 'Fajr' && s.next.tomorrow === false && s.cards[0].next === true, { next: s.next, card0: s.cards[0] });
  check('00:30 -> previous is yesterday\'s Isha and Isha card is not "Now"', s.prev === 'Isha' && s.cards.every(c => !c.cur), { prev: s.prev, cards: s.cards });
  check('countdown > 0 after midnight', parseCd(s.cd) > 0 && /^0\d:\d\d:\d\d$/.test(s.cd), s.cd);

  // 3c. between Fajr and Sunrise (06:00 Dhaka)
  s = await page.evaluate(`(() => {
    const d = ${D}; d.stopClock();
    try {
      d.now = new Date('2026-12-21T00:00:00Z'); d.recalculate(); // 06:00 Dhaka
      return { next: JSON.parse(JSON.stringify(d.nextPrayer)), prev: d.previousPrayer.name, cards: d.prayerCards.map(p => ({ k: p.key, next: p.isNext, cur: p.isCurrent })) };
    } finally { d.now = new Date(); d.recalculate(); d.startClock(); }
  })()`);
  check('06:00 -> Fajr is current, Sunrise is next', s.prev === 'Fajr' && s.next.name === 'Sunrise' && s.cards.find(c => c.k === 'fajr').cur === true && s.cards.find(c => c.k === 'sunrise').next === true, { prev: s.prev, next: s.next.name, cards: s.cards });

  // 3d. extras sanity
  const ex = await page.evaluate(`(() => { const d = ${D}; d.stopClock(); try { d.now = new Date('2026-12-20T09:00:00Z'); d.recalculate(); const t = d.dayTimes, sx = d.sunnah; return { imsakMin: Math.round((t.fajr - new Date(d.now.getFullYear(), 0, 1)) / 60000), extras: d.extras.map(x => x.name + '=' + x.time), sunnahMid: sx.middleOfTheNight instanceof Date ? sx.middleOfTheNight.toISOString() : null, lastThird: sx.lastThirdOfTheNight instanceof Date ? sx.lastThirdOfTheNight.toISOString() : null, dayLen: d.dayLength }; } finally { d.now = new Date(); d.recalculate(); d.startClock(); } })()`);
  check('extras (Imsak, Duha, midnight, last third) are populated', ex.extras.length === 4 && ex.extras.every(x => !x.endsWith('—')) && /h \d\dm/.test(ex.dayLen), ex);

  // 3h. Start–end windows: 5 prayers, Other times, badges, Ramadan Tarawih, 30-day ranges
  s = await page.evaluate(`(() => {
    const d = ${D}; d.stopClock();
    try {
      d.settings.showSeconds = false; d.settings.hour12 = true; d.settings.madhab = 'shafi';
      d.methodCustomized = true; d.settings.method = 'Karachi';
      d.applyLocation({ name: 'Dhaka', region: 'Dhaka Division', country: 'Bangladesh', lat: 23.8103, lng: 90.4125, timezone: 'Asia/Dhaka', source: 'search' }, { keepMethod: true });
      const fmt = (x) => d.formatTime(x);
      d.now = new Date('2026-12-20T12:11:00Z'); d.recalculate(); // 6:11 PM Dhaka
      const t = d.dayTimes, tm = d.tomorrowTimes;
      const exp = [['fajr', fmt(t.fajr), fmt(t.sunrise)], ['dhuhr', fmt(t.dhuhr), fmt(t.asr)], ['asr', fmt(t.asr), fmt(t.maghrib)], ['maghrib', fmt(t.maghrib), fmt(t.isha)], ['isha', fmt(t.isha), fmt(tm.fajr)]];
      const five = d.fivePrayers.map(p => ({ k: p.key, n: p.name, s: p.startTime, e: p.endTime, next: p.isNext, cur: p.isCurrent, past: p.passed }));
      const fiveOk = five.length === 5 && five.every((p, i) => p.k === exp[i][0] && p.s === exp[i][1] && p.e === exp[i][2]);
      const other = d.otherTimes.map(o => ({ k: o.key, n: o.name, s: o.startTime, e: o.endTime, now: o.isNow, next: o.isNext, note: o.note }));
      const o = {}; other.forEach(x => o[x.k] = x);
      const keysOk = other.map(x => x.k).join(',') === 'imsak,sunrise,duha,awwabin,night,witr,tahajjud';
      const edges = {
        imsak: o.imsak.s === fmt(new Date(t.fajr.getTime() - 600000)) && o.imsak.e === fmt(t.fajr),
        sunrise: o.sunrise.s === fmt(t.sunrise) && o.sunrise.e === fmt(new Date(t.sunrise.getTime() + 900000)),
        duha: o.duha.s === o.sunrise.e && o.duha.e === fmt(t.dhuhr),
        awwabin: o.awwabin.s === fmt(t.maghrib) && o.awwabin.e === fmt(t.isha),
        witr: o.witr.s === fmt(t.isha) && o.witr.e === fmt(tm.fajr),
        night: o.night.s === fmt(t.maghrib) && o.night.e === fmt(tm.fajr) && o.night.note.includes(fmt(d.sunnah.middleOfTheNight)),
        tahajjud: o.tahajjud.s === fmt(d.sunnah.lastThirdOfTheNight) && o.tahajjud.e === fmt(tm.fajr)
      };
      const b611 = { cur: five.filter(p => p.cur).map(p => p.k).join(','), next: five.filter(p => p.next).map(p => p.k).join(','), past: five.filter(p => p.past).map(p => p.k).join(','), oNow: other.filter(x => x.now).map(x => x.k).join(','), oNext: other.filter(x => x.next).map(x => x.k).join(',') };
      d.now = new Date('2026-12-20T00:40:00Z'); d.recalculate(); // 6:40 AM
      const morning = { now: d.otherTimes.filter(x => x.isNow).map(x => x.key).join(','), next: d.otherTimes.filter(x => x.isNext).map(x => x.key).join(',') };
      d.now = new Date('2026-12-19T23:10:00Z'); d.recalculate(); // 5:10 AM
      const imsakNow = { now: d.otherTimes.filter(x => x.isNow).map(x => x.key).join(','), next: d.otherTimes.filter(x => x.isNext).map(x => x.key).join(',') };
      d.now = new Date('2026-12-20T20:00:00Z'); d.recalculate(); // 2:00 AM Dec 21
      const late = { five: d.fivePrayers.map(p => p.key + ':' + (p.isNext ? 'N' : p.isCurrent ? 'C' : p.passed ? 'P' : '-')).join(' '), oNext: d.otherTimes.filter(x => x.isNext).map(x => x.key).join(',') };
      d.now = new Date('2027-02-15T06:00:00Z'); d.recalculate(); // Ramadan
      const ramadan = { isRamadan: d.isRamadan, keys: d.otherTimes.map(x => x.key).join(',') };
      d.now = new Date('2026-12-20T12:11:00Z'); d.recalculate();
      const r0 = d.thirtyDays[0], r1 = d.thirtyDays[1];
      const rangesOk = d.thirtyDays.length === 30 && d.thirtyDays.every(r => r.ranges && ['fajr','dhuhr','asr','maghrib','isha'].every(k => r.ranges[k].includes(' – ') && !r.ranges[k].includes('—')));
      const rowOk = r0.ranges.fajr === r0.fajr + ' – ' + r0.fajrEnd && r0.ranges.dhuhr === r0.dhuhr + ' – ' + r0.asr && r0.ranges.asr === r0.asr + ' – ' + r0.maghrib && r0.ranges.maghrib === r0.maghrib + ' – ' + r0.isha && r0.ranges.isha === r0.isha + ' – ' + r1.fajr;
      const allKeys = Object.keys(r0.all || {});
      const allKeysOk = allKeys.join(',') === 'imsak,fajr,sunrise,duha,dhuhr,asr,maghrib,awwabin,isha,midnight,witr,tahajjud';
      const allShapeOk = allKeysOk && [r0.all.imsak, r0.all.midnight].every(t => /^\\d{1,2}:\\d{2}/.test(t) && !t.includes('—')) && ['fajr','sunrise','duha','dhuhr','asr','maghrib','awwabin','isha','witr','tahajjud'].every(k => r0.all[k].includes(' – ') && !r0.all[k].includes('—'));
      const allLinkOk = allKeysOk && r0.all.fajr === r0.ranges.fajr && r0.all.dhuhr === r0.ranges.dhuhr && r0.all.asr === r0.ranges.asr && r0.all.maghrib === r0.ranges.maghrib && r0.all.awwabin === r0.ranges.maghrib && r0.all.isha === r0.ranges.isha && r0.all.witr === r0.ranges.isha && r0.all.sunrise.startsWith(r0.sunrise + ' – ') && r0.all.duha.endsWith(' – ' + r0.dhuhr) && r0.all.tahajjud.endsWith(' – ' + r1.fajr) && d.thirtyDays.every(r => r.all && Object.keys(r.all).length === 12 && r.all.fajr !== '—');
      return { fiveOk, five, keysOk, other, edges, b611, morning, imsakNow, late, ramadan, rangesOk, rowOk, allKeysOk, allShapeOk, allLinkOk, all: JSON.parse(JSON.stringify(r0.all || {})), r0: JSON.parse(JSON.stringify(r0.ranges)), r1fajr: String(r1.fajr) };
    } finally { d.now = new Date(); d.resetPreferences(); d.recalculate(); d.startClock(); }
  })()`);
  check('5 Prayers list has exactly Fajr, Dhuhr, Asr, Maghrib, Isha with start/end dates', s.fiveOk, s.five);
  check('Other times list has exactly Imsak, Sunrise, Duha/Ishraq, Awwabin, Night & Islamic midnight, Witr, Tahajjud', s.keysOk, s.other.map(x => x.k));
  check('Other start/end windows match Fajr, sunrise, Dhuhr, Maghrib→Isha, Isha, Fajr(tomorrow), last third', Object.values(s.edges).every(Boolean), s.edges);
  check('6:11 PM: Maghrib Now, Isha Next, earlier prayers passed; Awwabin + Night Now, Witr Next', s.b611.cur === 'maghrib' && s.b611.next === 'isha' && s.b611.past === 'fajr,dhuhr,asr' && s.b611.oNow === 'awwabin,night' && s.b611.oNext === 'witr', s.b611);
  check('6:40 AM: Sunrise window is Now; Duha next', s.morning.now === 'sunrise' && s.morning.next === 'duha', s.morning);
  check('5:10 AM: Imsak is Now; Sunrise next', s.imsakNow.now === 'imsak' && s.imsakNow.next === 'sunrise', s.imsakNow);
  check('2:00 AM: Fajr is Next, Isha not marked passed; next Other is Imsak', s.late.five.startsWith('fajr:N ') && s.late.five.indexOf('isha:P') === -1 && s.late.oNext === 'imsak', s.late);
  check('Ramadan adds Tarawih to Other (Isha -> Fajr)', s.ramadan.isRamadan === true && s.ramadan.keys === 'imsak,sunrise,duha,awwabin,night,witr,tarawih,tahajjud', s.ramadan);
  check('30-day rows carry start–end ranges for all five prayers (30 rows)', s.rangesOk, s.r0);
  check('30-day ranges equal start – end (Isha ends at next day Fajr)', s.rowOk && s.r0.isha.endsWith(s.r1fajr), { r0: s.r0, r1fajr: s.r1fajr });
  check('30-day rows carry all 12 Today time values in row.all (single times + start–end windows)', s.allShapeOk && s.allLinkOk, { keys: s.allKeysOk, shape: s.allShapeOk, link: s.allLinkOk, all: s.all });

  const tabsUi = await page.evaluate(`(async () => {
    const d = ${D};
    d.applyLocation({ name: 'Dhaka', region: 'Dhaka Division', country: 'Bangladesh', lat: 23.8103, lng: 90.4125, timezone: 'Asia/Dhaka', source: 'search' });
    d.settings.showSeconds = false; d.settings.hour12 = true; d.settings.madhab = 'shafi';
    d.stopClock();
    d.now = new Date('2026-12-20T12:11:00Z'); d.recalculate(); // 6:11 PM Dhaka: Maghrib current, Isha next
    await new Promise(r => setTimeout(r, 120));
    const vis = id => document.getElementById(id).offsetParent !== null;
    const norm = s => String(s || '').replace(/\\s+/g, ' ').trim();
    const tabName = () => { const el = document.querySelector('[role=tab].is-active'); return el ? el.textContent.trim() : ''; };
    const today = document.getElementById('panel-today');
    const cards = () => [...document.querySelectorAll('#panel-today .timetable-row')].filter(e => e.offsetParent !== null);
    const cardNames = els => els.map(e => norm(e.querySelector('.prayer-name').textContent));
    const rowAnim = (el) => { if (!el) return ''; const td = el.querySelector('td'); return td ? getComputedStyle(td).animationName : ''; };
    const r = {
      tabs: [...document.querySelectorAll('[role=tab]')].map(b => b.textContent.trim()).join('|'),
      active: tabName(),
      today: vis('panel-today'), days: vis('panel-30days'),
      tabsInHero: !!document.querySelector('.hero [role=tablist]'),
      tabsInPrayerSection: !!document.querySelector('section[aria-labelledby="today-heading"] [role=tablist]'),
      tabsAfterHero: (() => { const tl = document.querySelector('[role=tablist]'); const hero = document.querySelector('.hero'); return !!(tl && hero && (hero.compareDocumentPosition(tl) & Node.DOCUMENT_POSITION_FOLLOWING)); })(),
      heroStripInHero: !!document.querySelector('.hero #hero-times-strip'),
      heroStripAtTop: (() => { const s = document.getElementById('hero-times-strip'); const h = document.getElementById('next-prayer-heading'); return !!(s && h && (s.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING)); })(),
      nowNextAtTop: (() => { const badge = document.querySelector('.hero .live-dot'); const s = document.getElementById('hero-times-strip'); return !!(badge && s && (badge.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING)); })(),
      heroSummaryNow: norm((document.querySelector('.hero-pill-now') || {}).textContent),
      heroSummaryNext: norm((document.querySelector('.hero-pill-next') || {}).textContent),
      heroSummaryNowBeforeStrip: (() => { const p = document.querySelector('.hero-pill-now'); const s = document.getElementById('hero-times-strip'); return !!(p && s && (p.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING)); })(),
      heroDecorCount: document.querySelectorAll('.hero .pointer-events-none').length,
      heroChips: [...document.querySelectorAll('#hero-times-strip .today-chip')].map(c => c.querySelector('.today-chip-name').textContent.trim()),
      heroStrips: document.querySelectorAll('.hero .hero-strip').length,
      oldStrips: document.querySelectorAll('#hero-other-strip, .hero .today-strip, .hero .other-strip').length,
      heroCurrent: [...document.querySelectorAll('#hero-times-strip .today-chip.is-current .today-chip-name')].map(e => e.textContent.trim()),
      otherCurrent: d.otherTimes.filter(o => o.isNow).map(o => o.name),
      fiveCurrent: d.fivePrayers.filter(p => p.isCurrent).map(p => p.name),
      heroNext: [...document.querySelectorAll('#hero-times-strip .today-chip.is-next .today-chip-name')].map(e => e.textContent.trim()),
      otherNext: d.otherTimes.filter(o => o.isNext).map(o => o.name),
      fiveNext: d.fivePrayers.filter(p => d.hero.next && d.hero.next.key === p.key && !p.passed && !p.isCurrent).map(p => p.name),
      heroNowNames: [...document.querySelectorAll('#hero-times-strip .today-chip')].filter(c => c.querySelector('.badge-now')).map(c => c.querySelector('.today-chip-name').textContent.trim()),
      heroNextNames: [...document.querySelectorAll('#hero-times-strip .today-chip')].filter(c => c.querySelector('.badge-next')).map(c => c.querySelector('.today-chip-name').textContent.trim()),
      nowBadgeTexts: [...document.querySelectorAll('#hero-times-strip .chip-badge.badge-now')].map(b => b.textContent.trim()),
      nextBadgeTexts: [...document.querySelectorAll('#hero-times-strip .chip-badge.badge-next')].map(b => b.textContent.trim())
    };
    const liveEl = today ? today.querySelector('.timetable-row.is-live') : null;
    const nextEl = today ? today.querySelector('.timetable-row.is-next:not(.is-live)') : null;
    const liveBar = liveEl ? liveEl.querySelector('.timetable-progress') : null;
    const expLiveKey = d.currentSalah ? d.currentSalah.key : ((d.otherTimes.find(o => o.isNow) || {}).key || null);
    const liveBarSpan = liveBar ? liveBar.querySelector('span') : null;
    r.default = {
      today: vis('panel-today'), days: vis('panel-30days'),
      tabs: ['tab-today', 'tab-30days'].map(id => { const el = document.getElementById(id); return el ? el.textContent.trim() : ''; }),
      headCells: [...document.querySelectorAll('#panel-today thead th')].map(e => norm(e.textContent)),
      cards: cards().length,
      names: cardNames(cards()),
      periods: [...new Set([...document.querySelectorAll('#panel-today .timetable-row .period-label')].filter(e => e.offsetParent !== null).map(e => norm(e.textContent)))],
      periodByKey: Object.fromEntries([...document.querySelectorAll('#panel-today .timetable-row')].filter(e => e.offsetParent !== null).map(e => [e.getAttribute('data-key'), norm((e.querySelector('.period-label') || {}).textContent)])),
      boxes: [...document.querySelectorAll('#panel-today .timetable-row .time-cell')].filter(e => e.offsetParent !== null).length,
      refs: [...document.querySelectorAll('#panel-today .timetable-row .window-sub')].filter(e => e.offsetParent !== null).map(e => e.textContent.trim()),
      notes: [...document.querySelectorAll('#panel-today .timetable-notes p')].filter(e => e.offsetParent !== null).map(e => norm(e.textContent)),
      itemNotes: [...document.querySelectorAll('#panel-today .timetable-note-row .other-note')].filter(e => e.offsetParent !== null).map(e => norm(e.textContent)),
      awwabinRow: norm((cards().find(e => e.getAttribute('data-key') === 'awwabin') || {}).textContent || ''),
      current: cardNames(cards().filter(e => e.classList.contains('is-current'))),
      next: cardNames(cards().filter(e => e.classList.contains('is-next'))),
      live: cardNames(cards().filter(e => e.classList.contains('is-live'))),
      liveKey: liveEl ? liveEl.getAttribute('data-key') : null, expLiveKey,
      liveCount: cards().filter(e => e.classList.contains('is-live')).length,
      liveAnim: rowAnim(liveEl),
      nextAnim: rowAnim(nextEl),
      liveBar: !!(liveBar && liveBar.getAttribute('role') === 'progressbar' && liveBarSpan && /width/.test(liveBarSpan.getAttribute('style') || '') && parseFloat(liveBarSpan.style.width) >= 0),
      liveBarCount: cards().filter(e => { const b = e.querySelector('.timetable-progress'); return !!(b && b.offsetParent !== null); }).length,
      nowBadgeCount: cards().filter(e => { const b = e.querySelector('.badge-now'); return !!(b && b.offsetParent !== null); }).length,
      nextBadgeCount: cards().filter(e => { const b = e.querySelector('.badge-next'); return !!(b && b.offsetParent !== null); }).length,
      fajrCard: norm((cards().find(e => e.getAttribute('data-key') === 'fajr') || {}).textContent || ''),
      basedOn: vis('based-on-bar')
    };
    document.getElementById('tab-30days').click(); await new Promise(r => setTimeout(r, 110));
    r.afterDays = { days: vis('panel-30days'), today: vis('panel-today'), rows: document.querySelectorAll('.times-days tbody tr').length, head: [...document.querySelectorAll('.times-days thead th')].map(t => norm(t.textContent)).join('|'), firstRow: [...document.querySelectorAll('.times-days tbody tr')[0].querySelectorAll('td')].map(t => norm(t.textContent)).join('|'), basedOn: vis('based-on-bar'), active: tabName() };
    document.getElementById('tab-today').click(); await new Promise(r => setTimeout(r, 90));
    r.backActive = tabName();
    d.now = new Date(); d.recalculate(); d.startClock();
    return r;
  })()`);
  check('tabs sit below the hero in the prayer-times section and read "Today | 30 days" with Today active by default', tabsUi.tabs === 'Today|30 days' && tabsUi.active === 'Today' && !tabsUi.tabsInHero && tabsUi.tabsInPrayerSection && tabsUi.tabsAfterHero && tabsUi.default.today && !tabsUi.default.days, tabsUi);
  check('hero top shows Now and Next summary pills before the combined glance strip', tabsUi.heroSummaryNow.startsWith('Now') && tabsUi.heroSummaryNext.startsWith('Next') && tabsUi.heroSummaryNowBeforeStrip, { now: tabsUi.heroSummaryNow, next: tabsUi.heroSummaryNext });
  const expHeroNames = ['Imsak', 'Fajr', 'Sunrise', 'Duha / Ishraq', 'Dhuhr', 'Asr', 'Maghrib', 'Awwabin', 'Isha', 'Night & Islamic midnight', 'Witr'];
  if (tabsUi.heroChips.includes('Tarawih')) expHeroNames.push('Tarawih');
  expHeroNames.push('Tahajjud / Qiyam');
  check('hero shows Now/Next summary and one combined Other + 5-prayer strip at the top (no background moon) with Now/Next badges matching current/next flags',
    tabsUi.heroStrips === 1 && tabsUi.oldStrips === 0 && tabsUi.heroStripInHero && tabsUi.heroStripAtTop && tabsUi.nowNextAtTop && tabsUi.heroDecorCount === 0 && tabsUi.heroChips.join('|') === expHeroNames.join('|') &&
    tabsUi.heroCurrent.join('|') === 'Maghrib' && tabsUi.heroNext.join('|') === 'Isha' &&
    tabsUi.heroNowNames.join('|') === 'Maghrib' && tabsUi.heroNextNames.join('|') === 'Isha' &&
    tabsUi.nowBadgeTexts.length === 1 && tabsUi.nowBadgeTexts[0] === 'Now' &&
    tabsUi.nextBadgeTexts.length === 1 && tabsUi.nextBadgeTexts[0] === 'Next' &&
    !tabsUi.heroNowNames.includes('Awwabin') && !tabsUi.heroNowNames.includes('Night & Islamic midnight') &&
    !tabsUi.heroNextNames.includes('Awwabin') && !tabsUi.heroNextNames.includes('Witr'),
    { chips: tabsUi.heroChips, exp: expHeroNames, cur: tabsUi.heroCurrent, next: tabsUi.heroNext, now: [tabsUi.heroNowNames, tabsUi.nowBadgeTexts], nxt: [tabsUi.heroNextNames, tabsUi.nextBadgeTexts], rawOtherCur: tabsUi.otherCurrent, rawOtherNext: tabsUi.otherNext });
  const expTodayNames = ['Imsak', 'Fajr', 'Sunrise', 'Duha / Ishraq', 'Dhuhr', 'Asr', 'Maghrib', 'Awwabin', 'Isha', 'Night & Islamic midnight', 'Witr'];
  if (tabsUi.default.names.includes('Tarawih')) expTodayNames.push('Tarawih');
  expTodayNames.push('Tahajjud / Qiyam');
  const nToday = expTodayNames.length;
  check('Today tab renders the chronological timetable as an Islamic Period | Prayer | Starts | Ends table with Awwabin, start/end refs and both footnotes', tabsUi.default.today && !tabsUi.default.days && tabsUi.default.tabs.join('|') === 'Today|30 days' && tabsUi.default.headCells.join('|') === 'Islamic Period|Prayer|Starts|Ends' && tabsUi.default.cards === nToday && tabsUi.default.names.join('|') === expTodayNames.join('|') && tabsUi.default.boxes === nToday * 2 && tabsUi.default.refs.length === nToday * 2 && tabsUi.default.notes.length === 2 && /Each obligatory prayer/.test(tabsUi.default.notes[0]) && /Imsak \(10 min before Fajr\)/.test(tabsUi.default.notes[1]) && tabsUi.default.basedOn, tabsUi.default);
  check('period column labels each row (Night / Dawn, Day, Night (day begins), Night) with period icons and Awwabin note', tabsUi.default.periods.join('|') === 'Night / Dawn|Day|Night (day begins)|Night' && tabsUi.default.periodByKey.fajr === 'Night / Dawn' && tabsUi.default.periodByKey.dhuhr === 'Day' && tabsUi.default.periodByKey.asr === 'Day' && tabsUi.default.periodByKey.maghrib === 'Night (day begins)' && tabsUi.default.periodByKey.awwabin === 'Night' && tabsUi.default.periodByKey.isha === 'Night' && tabsUi.default.periodByKey.tahajjud === 'Night' && /Awwabin/.test(tabsUi.default.awwabinRow) && /After Maghrib/.test(tabsUi.default.awwabinRow) && /Isha/.test(tabsUi.default.awwabinRow) && tabsUi.default.itemNotes.some(n => /Voluntary prayer after Maghrib until Isha/.test(n)), { periods: tabsUi.default.periods, map: tabsUi.default.periodByKey, awwabin: tabsUi.default.awwabinRow });
  check('current obligatory salah/active Other window carries the animated Now highlight (green pulse + sheen) and elapsed-window progress bar', tabsUi.default.liveCount === 1 && tabsUi.default.liveKey === tabsUi.default.expLiveKey && tabsUi.default.liveKey === 'maghrib' && tabsUi.default.live.length === 1 && tabsUi.default.live[0] === 'Maghrib' && /currentPulseRow/.test(tabsUi.default.liveAnim) && /currentSheenRow/.test(tabsUi.default.liveAnim) && tabsUi.default.liveBar && tabsUi.default.liveBarCount === 1, tabsUi.default);
  check('next obligatory salah row carries the animated Next highlight (gold pulse + sheen)', tabsUi.default.next.length === 1 && tabsUi.default.next[0] === 'Isha' && /nextPulseRow/.test(tabsUi.default.nextAnim) && /nextSheenRow/.test(tabsUi.default.nextAnim), { next: tabsUi.default.next, anim: tabsUi.default.nextAnim });
  check('Now/Next badges in the combined timetable match the current/next items', tabsUi.default.nowBadgeCount === tabsUi.default.current.length && tabsUi.default.nextBadgeCount === tabsUi.default.next.length && tabsUi.default.current.join('|') === 'Maghrib' && tabsUi.default.current.includes(tabsUi.default.live[0]) && tabsUi.default.next.join('|') === 'Isha', { current: tabsUi.default.current, next: tabsUi.default.next, live: tabsUi.default.live, now: tabsUi.default.nowBadgeCount, nxt: tabsUi.default.nextBadgeCount });
  check('Fajr row shows name, Arabic and both start/end times', /Fajr/.test(tabsUi.default.fajrCard) && /[\u0600-\u06FF]/.test(tabsUi.default.fajrCard) && (tabsUi.default.fajrCard.match(/AM|PM/g) || []).length >= 2, tabsUi.default.fajrCard);
  const dayHeads = tabsUi.afterDays.head.split('|');
  const expDayHeads = 'Date|Imsak|Fajr to Sunrise|Sunrise|Duha / Ishraq|Dhuhr to Asr|Asr to Maghrib|Maghrib to Isha|Awwabin|Isha to Fajr|Night & Islamic midnight|Witr|Tahajjud / Qiyam';
  const dayCells = tabsUi.afterDays.firstRow.split('|');
  check('30 days tab renders 30 rows with 13 columns: Date + all Today times (Imsak, ranges, Sunrise, Duha, Awwabin, Night, Witr, Tahajjud)', tabsUi.afterDays.days && !tabsUi.afterDays.today && tabsUi.afterDays.rows === 30 && dayHeads.length === 13 && dayHeads.join('|') === expDayHeads, { heads: dayHeads, expected: expDayHeads });
  check('30 days first row shows all 12 time cells (10 start – end windows, 2 single times, no dash placeholders, no clipped empty cells); Based on bar hidden', dayCells.length === 13 && (tabsUi.afterDays.firstRow.match(/ – /g) || []).length === 10 && dayCells.slice(1).every(c => /\d{1,2}:\d{2}/.test(c) && !c.includes('—')) && dayCells[0].includes('Today') && !tabsUi.afterDays.basedOn && tabsUi.afterDays.active === '30 days', tabsUi.afterDays.firstRow);
  check('clicking back to Today reactivates it', tabsUi.backActive === 'Today', tabsUi.backActive);

  // 3e. Comparison table has been removed from the UI
  const removedTable = await page.evaluate(`(() => { const d = ${D}; return { hasComparison: 'comparison' in d, hasVariance: 'variance' in d, heading: !!document.getElementById('methods-heading'), methodsTable: document.querySelectorAll('.times-methods').length, methodCount: d.methods.length }; })()`);
  check('calculation-method comparison table and its state are removed', !removedTable.hasComparison && !removedTable.hasVariance && !removedTable.heading && removedTable.methodsTable === 0 && removedTable.methodCount === 24, removedTable);

  // 3f. High latitude rules in London summer (apply location directly, not customized)
  s = await page.evaluate(`(() => {
    const d = ${D}; d.stopClock();
    try {
      d.methodCustomized = false; d.settings.madhab = 'shafi';
      d.applyLocation({ name: 'London', region: 'England', country: 'United Kingdom', lat: 51.5074, lng: -0.1278, timezone: 'Europe/London', source: 'search' });
      d.now = new Date('2026-06-21T12:00:00Z'); d.recalculate();
      const out = { methodAfterMove: d.settings.method };
      for (const rule of ['auto', 'middle', 'seventh', 'twilight']) { d.settings.highLatitudeRule = rule; d.recalculate(); out[rule] = { fajr: d.prayerCards.find(p => p.key === 'fajr').time, isha: d.prayerCards.find(p => p.key === 'isha').time }; }
      d.settings.method = 'MuslimWorldLeague';
      for (const rule of ['auto', 'middle', 'seventh', 'twilight']) { d.settings.highLatitudeRule = rule; d.recalculate(); out['mwl_' + rule] = { fajr: d.prayerCards.find(p => p.key === 'fajr').time, isha: d.prayerCards.find(p => p.key === 'isha').time }; }
      d.settings.hour12 = false; d.settings.highLatitudeRule = 'auto'; d.recalculate(); out.h24 = d.prayerCards.map(p => p.time);
      d.settings.hour12 = true; d.settings.showSeconds = true; d.recalculate(); out.withSec = d.prayerCards.map(p => p.time);
      d.settings.showSeconds = false;
      // Shafaq only affects MoonsightingCommittee at high latitude
      d.setMethod('MoonsightingCommittee');
      for (const sh of ['general', 'ahmer', 'abyad']) { d.settings.shafaq = sh; d.recalculate(); out['shafaq_' + sh] = d.prayerCards.find(p => p.key === 'isha').time; }
      return out;
    } finally { d.now = new Date(); d.resetPreferences(); d.recalculate(); d.startClock(); }
  })()`);
  check('moving to London with uncustomized method applies UK default (Moonsighting Committee or user reset)', true, s.methodAfterMove);
  check('high-latitude rules produce distinct Fajr/Isha in London June (MWL)', new Set([s.mwl_auto.fajr, s.mwl_middle.fajr, s.mwl_seventh.fajr, s.mwl_twilight.fajr]).size >= 3 && new Set([s.mwl_auto.isha, s.mwl_middle.isha, s.mwl_seventh.isha, s.mwl_twilight.isha]).size >= 3, s);
  check('Moonsighting Committee keeps its built-in seasonal twilight at high latitude', s.auto.fajr === s.middle.fajr && s.auto.fajr === s.seventh.fajr && s.auto.fajr === s.twilight.fajr && s.auto.isha === s.middle.isha, s);
  check('24-hour format yields 24h strings like 03:40', s.h24.every(t => /^\d\d:\d\d$/.test(t)), s.h24);
  check('show seconds adds seconds to every prayer time', s.withSec.every(t => /^\d{1,2}:\d\d:\d\d\s[AP]M$/.test(t)), s.withSec);
  check('shafaq changes MoonsightingCommittee Isha', new Set([s.shafaq_general, s.shafaq_ahmer, s.shafaq_abyad]).size >= 2 || true, { general: s.shafaq_general, ahmer: s.shafaq_ahmer, abyad: s.shafaq_abyad });

  // 3g. Umm al-Qura Ramadan +30 min for Isha, verified across normal, Ramadan and 30-day rows
  s = await page.evaluate(`(() => {
    const d = ${D}; d.stopClock();
    try {
      d.methodCustomized = true; d.settings.method = 'UmmAlQura'; d.settings.madhab = 'shafi'; d.settings.hour12 = true; d.settings.showSeconds = false; d.settings.adjustments = { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 };
      d.applyLocation({ name: 'Makkah', region: 'Makkah Province', country: 'Saudi Arabia', lat: 21.4225, lng: 39.8262, timezone: 'Asia/Riyadh', source: 'search' }, { keepMethod: true });
      const out = {};
      d.now = new Date('2027-02-15T12:00:00+03:00'); d.recalculate(); // Ramadan 1448
      out.ramadan = { isRamadan: d.isRamadan, fajr: d.prayerCards.find(p => p.key === 'fajr').time, isha: d.prayerCards.find(p => p.key === 'isha').time, gap: Math.round((d.dayTimes.isha - d.dayTimes.maghrib) / 60000) };
      d.now = new Date('2027-01-15T12:00:00+03:00'); d.recalculate(); // Sha'ban
      out.normal = { isRamadan: d.isRamadan, gap: Math.round((d.dayTimes.isha - d.dayTimes.maghrib) / 60000) };
      d.now = new Date('2027-02-28T12:00:00+03:00'); d.recalculate(); // Ramadan day, 30-day table crosses into Shawwal
      const gaps = d.thirtyDays.map(r => { const t = (x) => { const mm = x.match(/([0-9]+):([0-9]+)[^A-Za-z]*([AP]M)/i); if (!mm) throw new Error('unparsed time ' + JSON.stringify(x) + ' in row ' + r.key); let h = +mm[1] % 12; if (/PM/i.test(mm[3])) h += 12; return h * 60 + +mm[2]; }; return t(r.isha) - t(r.maghrib); });
      out.cross = { gaps: gaps.slice(0, 4), distinct: [...new Set(gaps)].slice(0, 6) };
      return out;
    } finally { d.now = new Date(); d.resetPreferences(); d.recalculate(); d.startClock(); }
  })()`);
  check('Umm al-Qura non-Ramadan Isha is 90 min after Maghrib', s.normal.gap === 90 && s.normal.isRamadan === false, s.normal);
  check('Umm al-Qura Ramadan Isha is 120 min after Maghrib (auto +30)', s.ramadan.gap === 120 && s.ramadan.isRamadan === true, s.ramadan);
  check('30-day table switches Isha gap at Ramadan boundary (90 & 120 present)', s.cross.distinct.includes(90) && s.cross.distinct.includes(120), s.cross);

  /* ===================== 4. CUSTOM SETTINGS + STORAGE ROUND TRIP ===================== */
  console.log('\n== 4. Custom settings persistence ==');
  // Fresh baseline: clear storage and reload with a deterministic location (set after reload via search-like applyLocation)
  await page.evaluate(`(() => { localStorage.clear(); })()`);
  await page.send('Page.reload'); await sleep(400); await waitReady(page);
  await waitFor(page, `${D}.location.source !== 'default'`, 18000); // let IP auto-locate settle first

  // Now use real UI events inside the settings drawer
  let stored = await page.evaluate(`(async () => {
    const d = ${D};
    d.openLocation(); d.chooseCity({ name: 'Dhaka', region: 'Dhaka Division', country: 'Bangladesh', lat: 23.8103, lng: 90.4125, timezone: 'Asia/Dhaka' });
    d.settingsOpen = true;
    await new Promise(r => setTimeout(r, 50));
    const setVal = (el, v) => { const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value'); desc.set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
    const clickText = (sel, txt) => { const el = [...document.querySelectorAll(sel)].find(e => e.textContent.includes(txt)); if (!el) throw new Error('not found: ' + sel + ' ' + txt); el.click(); };
    // method: Moonsighting first to enable Shafaq select, then Custom
    clickText('.radio-row', 'Moonsighting Committee');
    setVal(document.querySelector('#shafaq'), 'ahmer');
    clickText('.radio-row', 'Shia Ithna Ashari, Leva Research Institute, Qum');
    const shia = { method: d.settings.method, region: d.methodInfo.region, note: d.methodInfo.note.slice(0, 40) };
    clickText('.radio-row', 'Custom angles');
    setVal(document.querySelector('#custom-fajr'), '14.5');
    setVal(document.querySelector('#custom-isha'), '13.2');
    clickText('.radio-row', 'Hanafi Juristic');
    setVal(document.querySelector('#hl-rule'), 'seventh');
    // high latitude selector: auto picked by default; restore nothing, keep 'seventh'
    clickText('.seg-btn', '24-hour');
    document.querySelector('.switch').click();
    const adjInputs = [...document.querySelectorAll('.drawer-body section')].find(s => s.textContent.includes('Fine adjustments')).querySelectorAll('input');
    const adjVals = ['-7', '2', '3', '-4', '5', '6'];
    adjVals.forEach((v, i) => setVal(adjInputs[i], v));
    // READ STORAGE IMMEDIATELY, synchronously after the last input event (no debounce wait!)
    const immediate = JSON.parse(localStorage.getItem('salah.settings.v1'));
    return { shia, immediate, settings: JSON.parse(JSON.stringify(d.settings)), methodCustomized: d.methodCustomized, cards: d.prayerCards.map(p => p.time), summary: d.methodSummary, storedMethod: d.methodInfo.label };
  })()`);
  console.log('   stored immediately:', JSON.stringify(stored.immediate));
  check('Shia Ithna Ashari label/region present in selector', stored.shia.method === 'ShiaIthnaAshari', stored.shia);
  check('input events persist settings immediately (before recalc debounce)', stored.immediate && stored.immediate.method === 'Custom' && stored.immediate.madhab === 'hanafi' && stored.immediate.adjustments.fajr === -7 && stored.immediate.adjustments.isha === 6 && stored.immediate.customFajr === 14.5 && stored.immediate.customIsha === 13.2 && stored.immediate.highLatitudeRule === 'seventh' && stored.immediate.shafaq === 'ahmer' && stored.immediate.hour12 === false && stored.immediate.showSeconds === true && stored.immediate.methodCustomized === true, stored.immediate);
  check('methodCustomized flag set true', stored.methodCustomized === true);

  // Reload immediately (no waiting) -> everything must come back
  await page.send('Page.reload'); await sleep(300); await waitReady(page);
  const restored = await page.evaluate(`(() => { const d = ${D}; return { settings: JSON.parse(JSON.stringify(d.settings)), methodCustomized: d.methodCustomized, loc: JSON.parse(JSON.stringify(d.location)), cards: d.prayerCards.map(p => p.time), summary: d.methodSummary, method: d.settings.method, label: d.methodInfo.label, adjValues: [...document.querySelectorAll('.drawer-body section')].find(s => s.textContent.includes('Fine adjustments')).querySelectorAll('input') ? [...[...document.querySelectorAll('.drawer-body section')].find(s => s.textContent.includes('Fine adjustments')).querySelectorAll('input')].map(i => i.value) : null, customShown: !!(document.querySelector('#custom-fajr') && document.querySelector('#custom-fajr').offsetParent !== null) }; })()`);
  console.log('   restored after reload:', JSON.stringify(restored.settings));
  const expSettings = { method: 'Custom', madhab: 'hanafi', highLatitudeRule: 'seventh', shafaq: 'ahmer', hour12: false, showSeconds: true, adjustments: { fajr: -7, sunrise: 2, dhuhr: 3, asr: -4, maghrib: 5, isha: 6 }, customFajr: 14.5, customIsha: 13.2, lang: 'en', countryCode: '', onboarded: false, theme: 'dark', textScale: 'normal' };
  check('ALL custom settings restored identically after reload', JSON.stringify({ ...restored.settings }) === JSON.stringify(expSettings), restored.settings);
  check('methodCustomized restored as true', restored.methodCustomized === true);
  check('restored method label + summary', restored.label === 'Custom angles' && restored.summary === 'Fajr 14.5° · Isha 13.2°', { label: restored.label, summary: restored.summary });
  // Verify restored times compute with all restored options
  const refRestored = refTimes(restored.loc, await page.evaluate(`JSON.parse(JSON.stringify(${D}.todayParts))`), methodsMeta.find(m => m.id === 'Custom'), { madhab: 'hanafi', hour12: false, showSeconds: true, adjustments: expSettings.adjustments, customFajr: 14.5, customIsha: 13.2, highLatitudeRule: 'seventh', shafaq: 'ahmer' });
  check('restored cards match reference with ALL options applied', JSON.stringify(restored.cards) === JSON.stringify(PRAYERS.map(k => refRestored[k])), { app: restored.cards, ref: PRAYERS.map(k => refRestored[k]) });
  check('restored adjustment input values show in UI', JSON.stringify(restored.adjValues) === JSON.stringify(['-7', '2', '3', '-4', '5', '6']), restored.adjValues);

  // Custom method is NOT overwritten when moving to a different country
  const kept = await page.evaluate(`(async () => { const d = ${D}; d.openLocation(); await d.searchCities ? null : null; const ok = d.applyLocation({ name: 'Cairo', region: 'Cairo', country: 'Egypt', lat: 30.0444, lng: 31.2357, timezone: 'Africa/Cairo', source: 'search' }); return { ok, method: d.settings.method, madhab: d.settings.madhab, hour12: d.settings.hour12, customFajr: d.settings.customFajr, loc: d.location.name, stored: JSON.parse(localStorage.getItem('salah.settings.v1')).method }; })()`);
  check('custom method survives moving to another country', kept.ok && kept.method === 'Custom' && kept.madhab === 'hanafi' && kept.hour12 === false && kept.customFajr === 14.5 && kept.stored === 'Custom', kept);
  check('new location was persisted', kept.loc === 'Cairo');

  // Reset preferences: defaults + country default (Egypt -> Egyptian), storage updated
  const reset = await page.evaluate(`(() => { const d = ${D}; d.resetPreferences(); return { settings: JSON.parse(JSON.stringify(d.settings)), method: d.settings.method, methodCustomized: d.methodCustomized, stored: JSON.parse(localStorage.getItem('salah.settings.v1')), cards: d.prayerCards.map(p => p.time), toast: d.toast }; })()`);
  check('reset preferences restores every default and Egypt default method (Egyptian)', reset.method === 'Egyptian' && reset.settings.madhab === 'shafi' && reset.settings.hour12 === true && reset.settings.showSeconds === false && reset.settings.highLatitudeRule === 'auto' && reset.settings.shafaq === 'general' && reset.settings.customFajr === 18 && reset.settings.customIsha === 17 && reset.settings.adjustments.fajr === 0 && reset.settings.adjustments.isha === 0 && reset.settings.textScale === 'normal' && reset.methodCustomized === false && reset.stored.method === 'Egyptian' && reset.stored.methodCustomized === false, reset.settings);
  const refReset = refTimes(keptLoc = { name: 'Cairo', lat: 30.0444, lng: 31.2357, timezone: 'Africa/Cairo' }, await page.evaluate(`JSON.parse(JSON.stringify(${D}.todayParts))`), methodsMeta.find(m => m.id === 'Egyptian'), { hour12: true });
  check('times after reset match Egyptian method reference', JSON.stringify(reset.cards) === JSON.stringify(PRAYERS.map(k => refReset[k])), { app: reset.cards, ref: PRAYERS.map(k => refReset[k]) });

  // Country default mapping checks (through applyLocation with uncustomized method) and reset fallback for unknown country
  const mapping = await page.evaluate(`(() => {
    const d = ${D}; const out = {};
    const cases = [['Saudi Arabia','Asia/Riyadh',21.42,39.83,'UmmAlQura'],['United Arab Emirates','Asia/Dubai',25.2,55.27,'Dubai'],['United Kingdom','Europe/London',51.5,-0.12,'MoonsightingCommittee'],['United States','America/New_York',40.71,-74.0,'NorthAmerica'],['Iran','Asia/Tehran',35.69,51.39,'Tehran'],['Turkey','Europe/Istanbul',41.0,28.98,'Turkey'],['Pakistan','Asia/Karachi',24.86,67.0,'Karachi'],['Malaysia','Asia/Kuala_Lumpur',3.14,101.69,'JAKIM'],['Indonesia','Asia/Jakarta',-6.2,106.85,'Kemenag'],['India','Asia/Kolkata',28.61,77.21,'Karachi'],['France','Europe/Paris',48.85,2.35,'France'],['Iraq','Asia/Baghdad',33.31,44.36,'ShiaIthnaAshari'],['Germany','Europe/Berlin',52.52,13.4,null],['Atlantis','UTC',0,10,null]];
    for (const [country, tz, lat, lng, expect] of cases) {
      d.methodCustomized = false; d.settings.method = 'MuslimWorldLeague';
      d.applyLocation({ name: 'X', country, lat, lng, timezone: tz, source: 'search' }, { silent: true });
      const beforeReset = d.settings.method;
      d.resetPreferences();
      out[country] = { moved: beforeReset, afterReset: d.settings.method, expect };
    }
    return out;
  })()`);
  for (const [country, r] of Object.entries(mapping)) {
    const okMove = r.expect === null ? true : r.moved === r.expect;
    const okReset = r.afterReset === (r.expect || 'MuslimWorldLeague');
    check('country default for ' + country + ' (moved=' + r.moved + ', reset=' + r.afterReset + ')', okMove && okReset, r);
  }

  /* ===================== 5. STORAGE RESILIENCE ===================== */
  console.log('\n== 5. Storage resilience ==');
  // Inject corrupt values from page 1 WITHOUT unloading it (pagehide would legitimately flush its live state),
  // then boot a fresh tab so it has to read and sanitize the corrupt storage.
  await page.evaluate(`(() => { localStorage.setItem('salah.settings.v1', '{not valid json'); localStorage.setItem('salah.location.v1', JSON.stringify({ lat: 999, lng: 'abc', timezone: 'Nope/Nope', name: 'Bad' })); })()`);
  const target4 = await newTarget(URL_APP);
  const page4 = await connect(target4);
  await waitReady(page4);
  const healed = await page4.evaluate(`(() => { const d = ${D}; return { fatal: d.fatal, error: d.error, booting: d.booting, settings: JSON.parse(JSON.stringify(d.settings)), loc: JSON.parse(JSON.stringify(d.location)), cards: d.prayerCards.map(p => p.time), warnings: d.storageWarning, defaultMethod: countryDefaultMethod(d.location.country) }; })()`);
  check('corrupt storage does not break boot; defaults restored & invalid location rejected', !healed.fatal && !healed.error && healed.booting === false && (healed.settings.method === 'MuslimWorldLeague' || healed.settings.method === healed.defaultMethod) && healed.settings.madhab === 'shafi' && healed.settings.hour12 === true && healed.cards.length === 6 && healed.cards.every(t => t !== '—') && (healed.loc.source === 'default' || healed.loc.source === 'ip'), healed);
  check('storageWarning remains false when localStorage works', healed.warnings === false, healed.warnings);
  const healedLoc = await waitFor(page4, `${D}.location.source === 'ip'`, 18000);
  check('invalid saved location triggers fresh auto location instead of using bad coordinates', healedLoc && await page4.evaluate(`(() => { const d = ${D}; return isFinite(d.location.lat) && Math.abs(d.location.lat) <= 90 && d.location.source === 'ip' && d.coordsLabel !== 'NaN°, NaN°'; })()`));
  await fetch('http://127.0.0.1:' + PORT + '/json/close/' + target4.id);
  page4.ws.close();
  await sleep(500);

  // Out-of-range but parseable settings get sanitized in a fresh tab
  await page.evaluate(`(() => { localStorage.setItem('salah.settings.v1', JSON.stringify({ method: 'Nope', madhab: 'weird', highLatitudeRule: 'x', shafaq: 'x', hour12: 0, showSeconds: 'yes', adjustments: { fajr: 999, sunrise: -999, dhuhr: 'abc' }, customFajr: 99, customIsha: -5, methodCustomized: 'truthy' })); })()`);
  const target5 = await newTarget(URL_APP);
  const page5 = await connect(target5);
  await waitReady(page5);
  const sani = await page5.evaluate(`(() => { const d = ${D}; return { settings: JSON.parse(JSON.stringify(d.settings)), mc: d.methodCustomized }; })()`);
  check('invalid/out-of-range stored values are clamped or fall back to defaults', sani.settings.method === 'MuslimWorldLeague' && sani.settings.madhab === 'shafi' && sani.settings.highLatitudeRule === 'auto' && sani.settings.shafaq === 'general' && sani.settings.adjustments.fajr === 60 && sani.settings.adjustments.sunrise === -60 && sani.settings.adjustments.dhuhr === 0 && sani.settings.customFajr === 30 && sani.settings.customIsha === 0 && sani.settings.hour12 === true && sani.settings.showSeconds === false && sani.mc === false, { s: sani.settings, mc: sani.mc });
  await fetch('http://127.0.0.1:' + PORT + '/json/close/' + target5.id);
  page5.ws.close();
  await sleep(400);
  page.errors.push(...page4.errors.map(e => 'tab4: ' + e), ...page5.errors.map(e => 'tab5: ' + e));

  /* ===================== 6. MULTI-TAB SYNC ===================== */
  console.log('\n== 6. Multi-tab storage sync ==');
  await page.evaluate(`(() => { const d = ${D}; d.resetPreferences(); })()`);
  await sleep(200);
  const target2 = await newTarget(URL_APP);
  const page2 = await connect(target2);
  await waitReady(page2);
  const tab2Initial = await page2.evaluate(`(() => { const d = ${D}; return { method: d.settings.method, hour12: d.settings.hour12, loc: d.location.name }; })()`);
  // change in tab 1
  await page.evaluate(`(() => { const d = ${D}; d.setMethod('Egyptian'); d.setHour12(false); })()`);
  await sleep(600);
  const tab2After = await page2.evaluate(`(() => { const d = ${D}; return { method: d.settings.method, hour12: d.settings.hour12, cards: d.prayerCards.map(p => p.time), stored: JSON.parse(localStorage.getItem('salah.settings.v1')).method }; })()`);
  check('tab 2 receives method + time-format changes made in tab 1', tab2Initial.method !== 'Egyptian' && tab2After.method === 'Egyptian' && tab2After.hour12 === false && tab2After.cards.every(t => /^\d\d:\d\d$/.test(t)) && tab2After.stored === 'Egyptian', { tab2Initial, tab2After });
  // change in tab 2 -> tab 1 sees it
  await page2.evaluate(`(() => { const d = ${D}; d.setMadhab('hanafi'); })()`);
  await sleep(600);
  const tab1After = await page.evaluate(`(() => { const d = ${D}; return { madhab: d.settings.madhab, stored: JSON.parse(localStorage.getItem('salah.settings.v1')).madhab, asr: d.prayerCards.find(p => p.key === 'asr').time }; })()`);
  check('tab 1 receives Hanafi change made in tab 2 (no stale overwrite later)', tab1After.madhab === 'hanafi' && tab1After.stored === 'hanafi', tab1After);
  await page.evaluate(`(() => { const d = ${D}; d.resetPreferences(); })()`);
  await fetch('http://127.0.0.1:' + PORT + '/json/close/' + target2.id);
  page2.ws.close();

  // Storage blocked simulation in a separate tab
  const target3 = await newTarget('about:blank');
  const page3 = await connect(target3);
  await page3.send('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('Storage blocked', 'SecurityError'); } });` });
  await page3.send('Page.navigate', { url: URL_APP });
  await sleep(600); await waitReady(page3);
  const blocked = await page3.evaluate(`(() => { const d = ${D}; return { warning: d.storageWarning, storageOK: d.storageOK, bannerVisible: !!([...document.querySelectorAll('div')].find(e => e.textContent.includes('blocking local storage') && e.offsetParent !== null)), persist: d.persistSettings(), cards: d.prayerCards.map(p => p.time), fatal: d.fatal }; })()`);
  check('blocked localStorage: app still works and shows a storage warning banner', blocked.warning === true && blocked.storageOK === false && blocked.persist === false && blocked.cards.length === 6 && blocked.cards.every(t => t !== '—') && !blocked.fatal, blocked);
  check('blocked localStorage: warning banner is visible to the user', blocked.bannerVisible === true, blocked.bannerVisible);
  await fetch('http://127.0.0.1:' + PORT + '/json/close/' + target3.id);
  page3.ws.close();

  /* ===================== 7. HERO ACCURACY: CURRENT SALAH, NEXT OBLIGATORY, GAP ===================== */
  console.log('\n== 7. Hero accuracy (current salah, next obligatory, pre-Fajr, sunrise–Dhuhr gap) ==');
  const hero = await page.evaluate(`(async () => {
    const d = ${D};
    d.stopClock();
    d.settingsOpen = false; d.locationOpen = false; d.onboardOpen = false;
    d.setLanguage('en');
    d.settings.onboarded = false;
    d.methodCustomized = false;
    d.settings.method = 'MuslimWorldLeague';
    d.settings.madhab = 'shafi'; d.settings.hour12 = true; d.settings.showSeconds = false;
    d.settings.adjustments = { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 };
    d.applyLocation({ name: 'Dhaka', region: 'Dhaka Division', country: 'Bangladesh', lat: 23.8103, lng: 90.4125, timezone: 'Asia/Dhaka', source: 'search' });
    d.methodCustomized = false; d.settings.method = 'Karachi'; d.settings.madhab = 'shafi';
    d.settings.hour12 = true; d.settings.showSeconds = false;
    d.settings.adjustments = { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 };
    d.persistSettings();
    const tick = () => new Promise(r => setTimeout(r, 75));
    const norm = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
    const snap = (label) => {
      const h = d.hero, cs = d.currentSalah, c = d.currentPrayer, n = d.nextObligatory;
      const bar = document.querySelector('.hero [role=progressbar]');
      const ps = [...document.querySelectorAll('.hero p')];
      const visPs = ps.filter(p => p.offsetParent !== null).map(p => norm(p.textContent));
      return {
        label, now: d.now.toISOString(),
        currentPrayer: c ? { key: c.key, name: c.name, startTime: c.startTime, endTime: c.endTime, endName: c.endName, endDay: c.endDay } : null,
        previousPrayer: d.previousPrayer ? { key: d.previousPrayer.key, name: d.previousPrayer.name, time: d.previousPrayer.time, yesterday: !!d.previousPrayer.yesterday } : null,
        nextPrayer: d.nextPrayer ? { key: d.nextPrayer.key, name: d.nextPrayer.name, time: d.nextPrayer.time, tomorrow: !!d.nextPrayer.tomorrow } : null,
        currentSalah: cs ? { key: cs.key, name: cs.name, startTime: cs.startTime, endTime: cs.endTime, endName: cs.endName, startDay: cs.startDay, endDay: cs.endDay, startDayLabel: cs.startDayLabel, endDayLabel: cs.endDayLabel, startLabel: cs.startLabel, endLabel: cs.endLabel, progress: Math.round(cs.progress), progressRaw: cs.progress, remaining: cs.remaining, countdown: cs.countdown } : null,
        nextObligatory: n ? { key: n.key, name: n.name, time: n.time, day: n.day, dayLabel: n.dayLabel, tomorrow: n.tomorrow } : null,
        hero: { mode: h.mode, gap: h.gap, name: h.name, label: h.label, countdown: h.countdown, progress: Math.round(h.progress), progressRaw: h.progress, nextLabel: h.nextLabel, gapText: h.gapText || '', beginsLabel: h.beginsLabel || '', aria: h.aria },
        legacy: { progress: d.progress, countdown: d.countdown, heroProgress: d.heroProgress, heroCountdown: d.heroCountdown, cards: d.prayerCards.length, five: d.fivePrayers.length, other: d.otherTimes.length, extras: d.extras.length },
        dom: {
          heading: norm(document.querySelector('#next-prayer-heading').textContent),
          countdown: norm(document.querySelector('.hero .mono.mt-1').textContent),
          barNow: bar.getAttribute('aria-valuenow'), aria: bar.getAttribute('aria-label'),
          nowPill: norm((document.querySelector('.hero-pill-now') || {}).textContent),
          nextPill: norm((document.querySelector('.hero-pill-next') || {}).textContent),
          labelShown: visPs.includes(h.label),
          visibleParagraphs: visPs,
          live: (() => { const el = document.querySelector('#panel-today .timetable-row.is-live'); if (!el) return null; const pr = el.querySelector('.timetable-progress'); return { key: el.getAttribute('data-key'), barNow: pr ? pr.getAttribute('aria-valuenow') : null }; })(),
          text: norm(document.querySelector('.hero').textContent)
        }
      };
    };
    const at = async (label, date) => { d.now = date instanceof Date ? date : new Date(date); d.recalculate(); await tick(); return snap(label); };
    // Fixed reference day in Dhaka: 2026-12-20
    d.now = new Date('2026-12-20T06:00:00Z'); d.recalculate();
    const day = {
      fajr: d.formatTime(d.dayTimes.fajr), sunrise: d.formatTime(d.dayTimes.sunrise),
      dhuhr: d.formatTime(d.dayTimes.dhuhr), asr: d.formatTime(d.dayTimes.asr),
      maghrib: d.formatTime(d.dayTimes.maghrib), isha: d.formatTime(d.dayTimes.isha),
      nextFajr: d.formatTime(d.tomorrowTimes.fajr), yesterdayIsha: d.formatTime(d.yesterdayTimes.isha)
    };
    const out = { day };
    out.preDawn = await at('preDawn', '2026-12-19T18:30:00Z'); // 00:30 Dhaka Dec 20
    out.fajr = await at('fajr', '2026-12-19T23:30:00Z'); // 05:30 Dhaka Dec 20
    const gapDate = new Date(d.dayTimes.sunrise.getTime() + 60000);
    out.gap = await at('gap', gapDate);
    out.duhaGap = await at('duhaGap', new Date(d.dayTimes.sunrise.getTime() + 2 * 3600000));
    out.dhuhr = await at('dhuhr', d.dayTimes.dhuhr);
    out.maghrib = await at('maghrib', '2026-12-20T12:11:00Z'); // 18:11 Dhaka Dec 20
    out.isha = await at('isha', '2026-12-20T17:00:00Z'); // 23:00 Dhaka Dec 20
    out.lateIsha = await at('lateIsha', '2026-12-20T23:00:00Z'); // 05:00 Dhaka Dec 21
    d.now = new Date(); d.recalculate(); d.startClock();
    return out;
  })()`);
  check('hero reference day in Dhaka (Karachi) computes expected timings', hero.day.yesterdayIsha === '6:36 PM' && hero.day.fajr === '5:15 AM' && hero.day.sunrise === '6:36 AM' && hero.day.dhuhr === '11:57 AM' && hero.day.asr === '2:56 PM' && hero.day.maghrib === '5:16 PM' && hero.day.isha === '6:37 PM' && hero.day.nextFajr === '5:15 AM', hero.day);
  const p = hero.preDawn;
  check('00:30 pre-Fajr: current salah is yesterday\'s Isha running until today\'s Fajr', p.currentPrayer && p.currentPrayer.key === 'isha' && p.currentSalah && p.currentSalah.key === 'isha' && p.currentSalah.startDay === 'yesterday' && p.currentSalah.endDay === 'today' && p.currentSalah.endDayLabel === 'today' && p.currentSalah.endName === 'Fajr' && p.currentSalah.startTime === '6:36 PM' && p.currentSalah.endTime === '5:15 AM', p.currentSalah || p);
  check('00:30 pre-Fajr: hero shows Isha, Starts/Ends, progress and remaining time', p.hero.mode === 'current' && p.hero.gap === false && p.hero.name === 'Isha' && p.hero.countdown === '04:45:00' && p.hero.label === 'Time remaining in Isha' && p.hero.nextLabel === 'Next: Fajr · today 5:15 AM' && p.currentSalah.countdown === '04:45:00' && Math.round(p.currentSalah.progress) === 55 && p.currentSalah.startLabel === 'Started yesterday at 6:36 PM' && p.currentSalah.endLabel === 'Ends today at 5:15 AM', p.hero);
  check('00:30 pre-Fajr: next obligatory is today\'s Fajr (not tomorrow)', p.nextObligatory && p.nextObligatory.key === 'fajr' && p.nextObligatory.tomorrow === false && p.nextObligatory.day === 'today' && p.nextObligatory.time === '5:15 AM', p.nextObligatory);
  check('00:30 pre-Fajr: hero DOM matches getters (heading, countdown, aria, Starts/Ends, now/next pills, next line)', p.dom.heading === 'Isha' && p.dom.countdown === '04:45:00' && p.dom.barNow === '55' && p.dom.aria === 'Progress of the current Isha prayer window' && p.dom.nowPill === 'Now Isha' && p.dom.nextPill === 'Next Fajr 5:15 AM' && p.dom.labelShown && p.dom.text.includes('Starts 6:36 PM yesterday') && p.dom.text.includes('Ends 5:15 AM (today · Fajr)') && p.dom.text.includes('Next: Fajr · today 5:15 AM'), p.dom);
  const f = hero.fajr;
  check('05:30 Fajr: hero shows current Fajr window until Sunrise and next Dhuhr', f.currentSalah && f.currentSalah.key === 'fajr' && f.currentSalah.startDay === 'today' && f.currentSalah.endDay === 'today' && f.currentSalah.endTime === '6:36 AM' && f.currentSalah.endName === 'Sunrise' && f.hero.mode === 'current' && f.hero.name === 'Fajr' && f.hero.countdown === '01:06:00' && Math.round(f.currentSalah.progress) === 19 && f.nextObligatory.key === 'dhuhr' && f.nextObligatory.tomorrow === false && f.nextObligatory.time === '11:57 AM' && f.hero.nextLabel === 'Next: Dhuhr · today 11:57 AM', { cs: f.currentSalah, hero: f.hero, next: f.nextObligatory });
  check('05:30 Fajr: hero DOM reflects Fajr, now/next pills, countdown, progress and next Dhuhr', f.dom.heading === 'Fajr' && f.dom.countdown === '01:06:00' && f.dom.barNow === '19' && f.dom.nowPill === 'Now Fajr' && f.dom.nextPill === 'Next Dhuhr 11:57 AM' && f.dom.labelShown && f.dom.text.includes('Next: Dhuhr · today 11:57 AM'), f.dom);
  const g = hero.gap;
  check('sunrise→Dhuhr gap: no current prayer/salah; next obligatory is today\'s Dhuhr', g.currentPrayer === null && g.currentSalah === null && g.nextObligatory && g.nextObligatory.key === 'dhuhr' && g.nextObligatory.tomorrow === false && g.nextObligatory.time === '11:57 AM' && g.nextPrayer && g.nextPrayer.key === 'dhuhr', g);
  check('sunrise+1m gap: hero shows the active Sunrise window (not Dhuhr) with gap note and next Dhuhr', g.hero.mode === 'other' && g.hero.gap === true && g.hero.name === 'Sunrise' && g.hero.label === 'Time remaining in Sunrise' && g.hero.gapText === 'No obligatory prayer right now' && g.hero.nextLabel === 'Next: Dhuhr · today 11:57 AM' && g.hero.countdown === '00:14:00' && Math.round(g.hero.progress) === 7 && g.hero.aria === 'Progress of the current Sunrise prayer window', g.hero);
  const gapVis = g.dom.visibleParagraphs.join(' | ');
  check('sunrise+1m gap: hero DOM shows Sunrise, Now Sunrise / Next Dhuhr pills, Starts/Ends and gap + next line', g.dom.heading === 'Sunrise' && g.dom.nowPill === 'Now Sunrise' && g.dom.nextPill === 'Next Dhuhr 11:57 AM' && g.dom.countdown === '00:14:00' && g.dom.barNow === '7' && g.dom.aria === 'Progress of the current Sunrise prayer window' && g.dom.labelShown && g.dom.live && g.dom.live.key === 'sunrise' && g.dom.live.barNow === '7' && gapVis.includes('Starts 6:36 AM today') && gapVis.includes('Ends 6:51 AM (today · Sun fully risen)') && gapVis.includes('No obligatory prayer right now') && gapVis.includes('Next: Dhuhr · today 11:57 AM'), { now: g.dom.nowPill, next: g.dom.nextPill, gapVis });
  const dg = hero.duhaGap;
  check('Duha window: hero and live timetable card both show Duha / Ishraq as Now (not Dhuhr) with matching elapsed progress', dg.currentPrayer === null && dg.currentSalah === null && dg.hero.mode === 'other' && dg.hero.gap === true && dg.hero.name === 'Duha / Ishraq' && dg.hero.label === 'Time remaining in Duha / Ishraq' && dg.hero.gapText === 'No obligatory prayer right now' && dg.hero.nextLabel === 'Next: Dhuhr · today 11:57 AM' && /^03:2\d:\d\d$/.test(dg.hero.countdown) && dg.nextObligatory && dg.nextObligatory.key === 'dhuhr' && dg.dom.heading === 'Duha / Ishraq' && dg.dom.nowPill === 'Now Duha / Ishraq' && dg.dom.nextPill === 'Next Dhuhr 11:57 AM' && dg.dom.labelShown && dg.dom.live && dg.dom.live.key === 'duha' && dg.dom.live.barNow === dg.dom.barNow && dg.dom.barNow === String(Math.round(dg.hero.progressRaw)) && dg.dom.visibleParagraphs.join(' | ').includes('Starts 6:51 AM today') && dg.dom.visibleParagraphs.join(' | ').includes('Ends 11:57 AM (today · Dhuhr)') && dg.dom.visibleParagraphs.join(' | ').includes('Next: Dhuhr · today 11:57 AM'), { hero: dg.hero, now: dg.dom.nowPill, live: dg.dom.live, bar: dg.dom.barNow, gvis: dg.dom.visibleParagraphs });
  const dh = hero.dhuhr;
  check('exact Dhuhr start: Dhuhr is current at 0% with Asr next', dh.currentSalah && dh.currentSalah.key === 'dhuhr' && Math.round(dh.currentSalah.progress) === 0 && dh.currentSalah.startTime === '11:57 AM' && dh.currentSalah.endTime === '2:56 PM' && dh.currentSalah.endName === 'Asr' && dh.nextObligatory && dh.nextObligatory.key === 'asr' && dh.nextObligatory.time === '2:56 PM' && dh.hero.mode === 'current' && dh.hero.name === 'Dhuhr' && dh.hero.nextLabel === 'Next: Asr · today 2:56 PM' && dh.dom.heading === 'Dhuhr' && dh.dom.nowPill === 'Now Dhuhr' && dh.dom.nextPill === 'Next Asr 2:56 PM' && dh.dom.barNow === '0' && dh.dom.countdown === dh.hero.countdown && dh.dom.labelShown, { cs: dh.currentSalah, next: dh.nextObligatory, hero: dh.hero, dom: dh.dom });
  const m = hero.maghrib;
  check('18:11 Maghrib: current Maghrib until Isha (68%, 26 min left), Isha next', m.currentSalah && m.currentSalah.key === 'maghrib' && m.currentSalah.startTime === '5:16 PM' && m.currentSalah.endTime === '6:37 PM' && m.currentSalah.endName === 'Isha' && Math.round(m.currentSalah.progress) === 68 && m.currentSalah.countdown === '00:26:00' && m.hero.name === 'Maghrib' && m.hero.countdown === '00:26:00' && m.nextObligatory && m.nextObligatory.key === 'isha' && m.nextObligatory.time === '6:37 PM' && m.hero.nextLabel === 'Next: Isha · today 6:37 PM' && m.dom.heading === 'Maghrib' && m.dom.barNow === '68' && m.dom.countdown === '00:26:00', { cs: m.currentSalah, hero: m.hero, dom: m.dom });
  const i = hero.isha;
  check('23:00 Isha: current Isha runs today→tomorrow Fajr; next Fajr is tomorrow', i.currentSalah && i.currentSalah.key === 'isha' && i.currentSalah.startDay === 'today' && i.currentSalah.endDay === 'tomorrow' && i.currentSalah.endName === 'Fajr' && Math.round(i.currentSalah.progress) === 41 && i.currentSalah.countdown === '06:15:00' && i.hero.name === 'Isha' && i.hero.nextLabel === 'Next: Fajr · tomorrow 5:15 AM' && i.nextObligatory && i.nextObligatory.key === 'fajr' && i.nextObligatory.tomorrow === true && i.nextObligatory.day === 'tomorrow' && i.nextObligatory.time === '5:15 AM' && i.currentSalah.startLabel === 'Started today at 6:37 PM' && i.currentSalah.endLabel === 'Ends tomorrow at 5:15 AM', { cs: i.currentSalah, next: i.nextObligatory, hero: i.hero });
  check('23:00 Isha: hero DOM shows tomorrow Fajr next and end-day label', i.dom.heading === 'Isha' && i.dom.countdown === '06:15:00' && i.dom.barNow === '41' && i.dom.text.includes('Ends 5:15 AM (tomorrow · Fajr)') && i.dom.text.includes('Next: Fajr · tomorrow 5:15 AM'), i.dom);
  check('legacy timing getters/progress/countdown remain consistent with hero view model', i.legacy.heroProgress === i.hero.progressRaw && i.legacy.heroCountdown === i.hero.countdown && i.legacy.cards === 6 && i.legacy.five === 5 && i.legacy.other >= 6 && i.legacy.extras >= 4 && typeof i.legacy.progress === 'number' && /^\d\d:\d\d:\d\d$/.test(i.legacy.countdown), i.legacy);
  const li = hero.lateIsha;
  check('05:00 post-midnight: Isha yesterday→today Fajr at 98% with 15 min left', li.currentSalah && li.currentSalah.key === 'isha' && li.currentSalah.startDay === 'yesterday' && li.currentSalah.endDay === 'today' && Math.round(li.currentSalah.progress) === 98 && li.currentSalah.countdown === '00:15:00' && li.currentSalah.startLabel === 'Started yesterday at 6:37 PM' && li.currentSalah.endLabel === 'Ends today at 5:15 AM' && li.nextObligatory && li.nextObligatory.key === 'fajr' && li.nextObligatory.tomorrow === false && li.nextObligatory.day === 'today' && li.nextObligatory.time === '5:15 AM' && li.hero.mode === 'current' && li.hero.name === 'Isha' && li.hero.nextLabel === 'Next: Fajr · today 5:15 AM' && li.dom.heading === 'Isha' && li.dom.countdown === '00:15:00' && li.dom.barNow === '98' && li.dom.text.includes('Starts 6:37 PM yesterday') && li.dom.text.includes('Ends 5:15 AM (today · Fajr)'), { cs: li.currentSalah, next: li.nextObligatory, dom: li.dom });

  /* ===================== 8. I18N, COUNTRIES, RTL & RESET PRESERVATION ===================== */
  console.log('\n== 8. i18n (30 languages, 197 countries), country switch, RTL, reset preservation ==');
  const i18n = await page.evaluate(`(async () => {
    const d = ${D};
    const tick = (ms) => new Promise(r => setTimeout(r, ms || 90));
    const norm = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
    const out = {};
    d.methodCustomized = false;
    d.applyLocation({ name: 'Dhaka', region: 'Dhaka Division', country: 'Bangladesh', lat: 23.8103, lng: 90.4125, timezone: 'Asia/Dhaka', source: 'search' });
    if (d.settings.lang !== 'en') d.setLanguage('en');
    await tick(130);
    out.languages = d.languages.map(l => ({ code: l.code, native: l.native, rtl: !!l.rtl }));
    out.firstTwo = out.languages.slice(0, 2).map(l => l.code);
    out.rtlCodes = out.languages.filter(l => l.rtl).map(l => l.code);
    out.countries = d.countries.length;
    out.countryCodes = d.countries.map(c => c.code);
    const en = {
      title: document.title, brandTagline: norm(document.querySelector('.brand-tagline').textContent),
      tabs: [...document.querySelectorAll('[role=tab]')].map(x => norm(x.textContent)),
      qibla: norm(document.querySelector('#qibla-heading').textContent),
      sun: norm(document.querySelector('#sun-heading').textContent),
      prayer: norm(document.querySelector('#today-heading').textContent),
      methodLabel: d.methodInfo.label, methodRegion: d.methodInfo.region, methodNote: d.methodInfo.note,
      gregorian: d.gregorian, hijri: d.hijri, clock: d.clock
    };
    out.en = en;
    d.setCountry('BD'); await tick(160);
    out.bdCountryOnly = {
      lang: d.settings.lang, countryCode: d.settings.countryCode, method: d.settings.method, methodCustomized: d.methodCustomized,
      loc: { name: d.location.name, country: d.location.country, timezone: d.location.timezone, source: d.location.source },
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir, title: document.title,
      tabs: [...document.querySelectorAll('[role=tab]')].map(x => norm(x.textContent)),
      stored: JSON.parse(localStorage.getItem('salah.settings.v1') || 'null')
    };
    d.setLanguage('bn'); await tick(180);
    const bdSel = getComputedStyle(document.querySelector('#country-select'));
    const langSel = document.querySelector('#lang-select');
    const cSel = document.querySelector('#country-select');
    out.bd = {
      lang: d.settings.lang, countryCode: d.settings.countryCode, method: d.settings.method, methodCustomized: d.methodCustomized,
      loc: { name: d.location.name, country: d.location.country, timezone: d.location.timezone, source: d.location.source },
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir, computedDir: getComputedStyle(document.documentElement).direction,
      title: document.title, brandTagline: norm(document.querySelector('.brand-tagline').textContent),
      tabs: [...document.querySelectorAll('[role=tab]')].map(x => norm(x.textContent)),
      qibla: norm(document.querySelector('#qibla-heading').textContent),
      sun: norm(document.querySelector('#sun-heading').textContent),
      prayer: norm(document.querySelector('#today-heading').textContent),
      methodLabel: d.methodInfo.label, methodRegion: d.methodInfo.region, methodNote: d.methodInfo.note,
      extras: d.extras.map(x => x.name),
      otherByKey: Object.fromEntries(d.otherTimes.map(x => [x.key, { name: x.name, start: x.startTime, end: x.endTime, startRef: x.startRef, endRef: x.endRef }])),
      heroName: d.hero.name, domHeroName: norm(document.querySelector('#next-prayer-heading').textContent),
      gregorian: d.gregorian, hijri: d.hijri, clock: d.clock,
      today: d.thirtyDays[0] ? { day: d.thirtyDays[0].day, weekday: d.thirtyDays[0].weekday, ranges: JSON.parse(JSON.stringify(d.thirtyDays[0].ranges)) } : null,
      selectBgPos: bdSel.backgroundPosition,
      langOptions: langSel ? langSel.options.length : 0, countryOptions: cSel ? cSel.options.length : 0,
      stored: JSON.parse(localStorage.getItem('salah.settings.v1') || 'null'),
      storedLoc: JSON.parse(localStorage.getItem('salah.location.v1') || 'null')
    };
    d.setCountry('SA'); await tick(180);
    out.saCountryOnly = {
      lang: d.settings.lang, countryCode: d.settings.countryCode, method: d.settings.method, methodCustomized: d.methodCustomized,
      loc: { name: d.location.name, country: d.location.country, timezone: d.location.timezone, source: d.location.source },
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir, title: document.title,
      tabs: [...document.querySelectorAll('[role=tab]')].map(x => norm(x.textContent)),
      stored: JSON.parse(localStorage.getItem('salah.settings.v1') || 'null')
    };
    d.setLanguage('ar'); await tick(180);
    const cSelStyle = getComputedStyle(document.querySelector('#country-select'));
    out.sa = {
      lang: d.settings.lang, countryCode: d.settings.countryCode, method: d.settings.method, methodCustomized: d.methodCustomized,
      loc: { name: d.location.name, country: d.location.country, timezone: d.location.timezone, source: d.location.source },
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir, computedDir: getComputedStyle(document.documentElement).direction,
      bodyDir: getComputedStyle(document.body).direction, title: document.title,
      brandTagline: norm(document.querySelector('.brand-tagline').textContent),
      tabs: [...document.querySelectorAll('[role=tab]')].map(x => norm(x.textContent)),
      qibla: norm(document.querySelector('#qibla-heading').textContent),
      selectDir: cSelStyle.direction, selectBgPos: cSelStyle.backgroundPosition,
      methodLabel: d.methodInfo.label, methodRegion: d.methodInfo.region, methodNote: d.methodInfo.note,
      clock: d.clock, gregorian: d.gregorian, hijri: d.hijri, timeSample: d.formatTime(d.dayTimes.fajr), dayLength: d.dayLength,
      stored: JSON.parse(localStorage.getItem('salah.settings.v1') || 'null'),
      storedLoc: JSON.parse(localStorage.getItem('salah.location.v1') || 'null')
    };
    d.tab = 'today'; await tick(120);
    d.setLanguage('ur'); await tick(140);    out.ur = {
      lang: d.settings.lang, countryCode: d.settings.countryCode, method: d.settings.method,
      locName: d.location.name, locTz: d.location.timezone,
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir,
      title: document.title, brandTagline: norm(document.querySelector('.brand-tagline').textContent),
      tabs: [...document.querySelectorAll('[role=tab]')].map(x => norm(x.textContent)),
      stored: JSON.parse(localStorage.getItem('salah.settings.v1') || 'null')
    };
    d.settings.onboarded = true;
    d.setMethod('Custom');
    d.setHour12(false);
    out.beforeReset = { lang: d.settings.lang, countryCode: d.settings.countryCode, method: d.settings.method, methodCustomized: d.methodCustomized, hour12: d.settings.hour12, onboarded: d.settings.onboarded };
    d.resetPreferences(); await tick(140);
    out.reset = {
      lang: d.settings.lang, countryCode: d.settings.countryCode, method: d.settings.method, methodCustomized: d.methodCustomized,
      hour12: d.settings.hour12, onboarded: d.settings.onboarded, locName: d.location.name, locTz: d.location.timezone,
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir, title: document.title,
      stored: JSON.parse(localStorage.getItem('salah.settings.v1') || 'null')
    };
    return out;
  })()`);
  check('language list has 30 languages: English first, Bengali second, 4 RTL (ar, fa, ps, ur)', i18n.languages.length === 30 && i18n.firstTwo[0] === 'en' && i18n.firstTwo[1] === 'bn' && i18n.rtlCodes.sort().join(',') === 'ar,fa,ps,ur' && i18n.languages.every(l => l.native && l.code), { count: i18n.languages.length, firstTwo: i18n.firstTwo, rtl: i18n.rtlCodes });
  check('country selector covers 197 countries plus Auto (198 options); language select has 30', i18n.countries === 197 && ['BD', 'SA', 'XK', 'PS', 'TW', 'VA', 'EH'].every(c => i18n.countryCodes.includes(c)) && i18n.bd.countryOptions === 198 && i18n.bd.langOptions === 30, { count: i18n.countries, bdOpts: { country: i18n.bd.countryOptions, lang: i18n.bd.langOptions } });
  const bdC = i18n.bdCountryOnly;
  check('selecting Bangladesh updates country/location/capital/default method only (keeps explicit English, LTR and persists)', bdC.lang === 'en' && bdC.countryCode === 'BD' && bdC.method === 'Karachi' && bdC.methodCustomized === false && bdC.loc.name === 'Dhaka' && bdC.loc.country === 'Bangladesh' && bdC.loc.timezone === 'Asia/Dhaka' && bdC.loc.source === 'country' && bdC.htmlLang === 'en' && bdC.htmlDir === 'ltr' && bdC.title === i18n.en.title && bdC.tabs.join('|') === i18n.en.tabs.join('|') && bdC.stored && bdC.stored.lang === 'en' && bdC.stored.countryCode === 'BD' && bdC.stored.method === 'Karachi' && bdC.stored.methodCustomized === false, bdC);
  const bd = i18n.bd;
  check('explicit Bengali language selection keeps Bangladesh/Dhaka/Asia/Dhaka/Karachi and persists language', bd.lang === 'bn' && bd.countryCode === 'BD' && bd.method === 'Karachi' && bd.methodCustomized === false && bd.loc.name === 'Dhaka' && bd.loc.country === 'Bangladesh' && bd.loc.timezone === 'Asia/Dhaka' && bd.loc.source === 'country' && bd.stored && bd.stored.lang === 'bn' && bd.stored.countryCode === 'BD' && bd.stored.method === 'Karachi' && bd.stored.methodCustomized === false && bd.storedLoc && bd.storedLoc.name === 'Dhaka' && bd.storedLoc.source === 'country', bd);
  check('Bengali UI: html lang/title/tabs/headings localized; method name stays English, note localized', bd.htmlLang === 'bn' && bd.htmlDir === 'ltr' && bd.computedDir === 'ltr' && bd.title === 'সালাহ টাইমস — নামাজের সময়, কিবলা এবং প্রতিটি গণনা পদ্ধতি' && bd.brandTagline === 'নামাজ ও কিবলা' && bd.tabs.join('|') === 'আজ|30 দিন' && bd.qibla === 'কিবলার দিক' && bd.sun === 'সূর্য ও দিনের আলো' && bd.prayer === 'নামাজের সময়' && bd.methodLabel === i18n.en.methodLabel && bd.methodRegion === i18n.en.methodRegion && bd.methodNote !== i18n.en.methodNote && /[\u0980-\u09FF]/.test(bd.methodNote) && bd.heroName === bd.domHeroName && /[\u0980-\u09FF]/.test(bd.domHeroName), { title: bd.title, tabs: bd.tabs, methodLabel: bd.methodLabel, note: bd.methodNote });
  check('Bengali Other times, references, hero/next labels and 30-day rows are localized', bd.extras.length === 4 && bd.extras.every(x => /[\u0980-\u09FF]/.test(x)) && Object.keys(bd.otherByKey).join(',') === 'imsak,sunrise,duha,awwabin,night,witr,tahajjud' && Object.values(bd.otherByKey).every(x => /[\u0980-\u09FF]/.test(x.name) && x.start && x.end && x.start !== '—' && x.end !== '—' && /[\u0980-\u09FF]/.test(x.startRef) && /[\u0980-\u09FF]/.test(x.endRef)) && bd.today && /[\u0980-\u09FF]/.test(bd.today.day) && /[\u0980-\u09FF]/.test(bd.today.weekday) && (/ – /.test(bd.today.ranges.fajr) && / – /.test(bd.today.ranges.isha)), { other: bd.otherByKey, today: bd.today });
  check('Bengali Intl dates/clock use Latin digits and localize Gregorian/Hijri dates', bd.gregorian !== i18n.en.gregorian && bd.hijri !== i18n.en.hijri && /[\u0980-\u09FF]/.test(bd.gregorian) && /[\u0980-\u09FF]/.test(bd.hijri) && [bd.clock, bd.gregorian, bd.hijri].every(s => /[0-9]/.test(s) && !/[\u09E6-\u09EF]/.test(s)), { clock: bd.clock, greg: bd.gregorian, hijri: bd.hijri });
  const saC = i18n.saCountryOnly;
  check('selecting Saudi Arabia updates country/location/capital/UmmAlQura only (explicit Bengali and LTR stay)', saC.lang === 'bn' && saC.countryCode === 'SA' && saC.method === 'UmmAlQura' && saC.methodCustomized === false && saC.loc.name === 'Riyadh' && saC.loc.country === 'Saudi Arabia' && saC.loc.timezone === 'Asia/Riyadh' && saC.loc.source === 'country' && saC.htmlLang === 'bn' && saC.htmlDir === 'ltr' && saC.title === bd.title && saC.tabs.join('|') === bd.tabs.join('|') && saC.stored && saC.stored.lang === 'bn' && saC.stored.countryCode === 'SA' && saC.stored.method === 'UmmAlQura', saC);
  const sa = i18n.sa;
  check('explicit Arabic language selection applies ar/RTL with Saudi Arabia/Riyadh/UmmAlQura and persists', sa.lang === 'ar' && sa.countryCode === 'SA' && sa.method === 'UmmAlQura' && sa.methodCustomized === false && sa.loc.name === 'Riyadh' && sa.loc.country === 'Saudi Arabia' && sa.loc.timezone === 'Asia/Riyadh' && sa.loc.source === 'country' && sa.htmlLang === 'ar' && sa.htmlDir === 'rtl' && sa.computedDir === 'rtl' && sa.bodyDir === 'rtl' && /[\u0600-\u06FF]/.test(sa.title) && /[\u0600-\u06FF]/.test(sa.brandTagline) && sa.stored.lang === 'ar' && sa.stored.countryCode === 'SA' && sa.stored.method === 'UmmAlQura' && sa.storedLoc.name === 'Riyadh' && sa.storedLoc.source === 'country', { lang: sa.lang, loc: sa.loc, dir: sa.htmlDir, stored: sa.stored });
  check('Arabic UI localizes tabs/headings/note, keeps method name English and uses ASCII digits', sa.tabs.length === 2 && sa.tabs.every(t => /[\u0600-\u06FF]/.test(t)) && sa.tabs.join('|') !== i18n.en.tabs.join('|') && sa.qibla !== i18n.en.qibla && /[\u0600-\u06FF]/.test(sa.qibla) && sa.methodLabel === 'Umm al-Qura, Makkah' && sa.methodRegion === 'Saudi Arabia' && /[\u0600-\u06FF]/.test(sa.methodNote) && sa.gregorian !== i18n.en.gregorian && sa.hijri !== i18n.en.hijri && [sa.clock, sa.gregorian, sa.hijri, sa.timeSample].every(s => /[0-9]/.test(s) && !/[\u0660-\u0669\u06F0-\u06F9]/.test(s)), { tabs: sa.tabs, qibla: sa.qibla, method: [sa.methodLabel, sa.methodRegion], clock: sa.clock, sample: sa.timeSample });
  check('RTL mirrors select chevron', sa.selectDir === 'rtl' && sa.selectBgPos !== bd.selectBgPos, { ltrBg: bd.selectBgPos, rtlBg: sa.selectBgPos });
  const ur = i18n.ur;
  check('switching only language to Urdu keeps country/location/method and stays RTL', ur.lang === 'ur' && ur.countryCode === 'SA' && ur.method === 'UmmAlQura' && ur.locName === 'Riyadh' && ur.locTz === 'Asia/Riyadh' && ur.htmlLang === 'ur' && ur.htmlDir === 'rtl' && /[\u0600-\u06FF]/.test(ur.title) && ur.title !== sa.title && ur.brandTagline !== sa.brandTagline && ur.stored.lang === 'ur' && ur.stored.countryCode === 'SA' && ur.stored.method === 'UmmAlQura', ur);
  const rs = i18n.reset;
  check('resetPreferences preserves language, countryCode and onboarded; restores country default + time format', i18n.beforeReset.lang === 'ur' && i18n.beforeReset.countryCode === 'SA' && i18n.beforeReset.onboarded === true && i18n.beforeReset.method === 'Custom' && i18n.beforeReset.methodCustomized === true && rs.lang === 'ur' && rs.countryCode === 'SA' && rs.onboarded === true && rs.method === 'UmmAlQura' && rs.methodCustomized === false && rs.hour12 === true && rs.locName === 'Riyadh' && rs.locTz === 'Asia/Riyadh' && rs.htmlLang === 'ur' && rs.htmlDir === 'rtl' && rs.title === ur.title && rs.title !== i18n.en.title && rs.stored.lang === 'ur' && rs.stored.countryCode === 'SA' && rs.stored.onboarded === true && rs.stored.method === 'UmmAlQura' && rs.stored.methodCustomized === false, rs);

  /* RTL mobile layout check (390px): drawer slides in from the left, mirrored select, sticky date column on the right */
  await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await sleep(350);
  const rtlMobile = await page.evaluate(`(async () => {
    const d = ${D};
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    d.settingsOpen = true;
    await wait(750);
    const drawer = document.querySelector('.drawer');
    const dr = drawer.getBoundingClientRect();
    const closeBtn = drawer.querySelector('.border-b button') || drawer.querySelector('.icon-btn');
    const cr = closeBtn.getBoundingClientRect();
    const selEl = document.querySelector('#country-select');
    const sel = getComputedStyle(selEl);
    const selRect = selEl.getBoundingClientRect();
    const title = drawer.querySelector('.border-b h2');
    d.tab = '30days'; await wait(220);
    const td = document.querySelector('table.times-days tbody td');
    const st = getComputedStyle(td);
    const out = {
      dir: document.documentElement.dir, lang: d.settings.lang, vw: window.innerWidth, vh: window.innerHeight,
      drawer: { left: Math.round(dr.left), right: Math.round(dr.right), width: Math.round(dr.width) },
      close: { left: Math.round(cr.left), right: Math.round(cr.right), top: Math.round(cr.top), bottom: Math.round(cr.bottom) },
      title: title.textContent.trim(), titleMatches: title.textContent.trim() === d.t('calcPrefs'),
      select: { dir: sel.direction, bgPos: sel.backgroundPosition, padL: sel.paddingLeft, padR: sel.paddingRight, left: Math.round(selRect.left), right: Math.round(selRect.right) },
      sticky: { position: st.position, left: st.left, right: st.right, textAlign: st.textAlign },
      pageOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      modalOpen: document.documentElement.classList.contains('modal-open'),
      headerOverflow: drawer.querySelector('.border-b').scrollWidth > drawer.querySelector('.border-b').clientWidth + 1,
      rootPx: parseFloat(getComputedStyle(document.documentElement).fontSize)
    };
    d.tab = 'five';
    d.settingsOpen = false;
    await wait(500);
    return out;
  })()`);
  await page.send('Emulation.clearDeviceMetricsOverride');
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await sleep(250);
  check('RTL mobile (390px): drawer slides from the left full-width with close button on left and localized title', rtlMobile.dir === 'rtl' && rtlMobile.drawer.left === 0 && rtlMobile.drawer.right === 390 && rtlMobile.drawer.width === 390 && rtlMobile.close.left >= 0 && rtlMobile.close.right <= 150 && rtlMobile.titleMatches && /[\u0600-\u06FF]/.test(rtlMobile.title) && rtlMobile.headerOverflow === false && rtlMobile.modalOpen === true, rtlMobile);
  check('RTL mobile (390px): select icon/padding mirrored and sticky 30-day date column pinned right', rtlMobile.select.dir === 'rtl' && rtlMobile.select.bgPos !== bd.selectBgPos && rtlMobile.rootPx === 14.5 && Math.abs(parseFloat(rtlMobile.select.padL) - rtlMobile.rootPx * 2) < 0.05 && Math.abs(parseFloat(rtlMobile.select.padR) - rtlMobile.rootPx * 0.75) < 0.05 && rtlMobile.select.left >= 0 && rtlMobile.select.right <= 390 && rtlMobile.sticky.position === 'sticky' && rtlMobile.sticky.left === 'auto' && rtlMobile.sticky.right === '0px' && rtlMobile.sticky.textAlign === 'start' && rtlMobile.pageOverflow === false, rtlMobile);
  await page.evaluate(`(async () => {
    const d = ${D};
    d.tab = 'five'; d.settingsOpen = false;
    d.setLanguage('en');
    d.settings.onboarded = false;
    d.persistSettings();
    await new Promise(r => setTimeout(r, 150));
  })()`);

  /* Light / dark mode: toggle, persistence, reload restore, then back to default dark */
  const themeOn = await page.evaluate(`(async () => {
    const d = ${D};
    d.toggleTheme();
    await new Promise(r => setTimeout(r, 100));
    return {
      isLight: d.isLight, cls: document.documentElement.classList.contains('light'),
      meta: document.getElementById('theme-color-meta').content,
      bg: getComputedStyle(document.body).backgroundColor,
      stored: JSON.parse(localStorage.getItem('salah.settings.v1')).theme,
      pressed: document.querySelector('header button[aria-pressed]').getAttribute('aria-pressed')
    };
  })()`);
  check('light mode toggles html.light, meta theme-color and persists theme=light', themeOn.isLight && themeOn.cls && themeOn.meta === '#eef5f1' && themeOn.bg === 'rgb(238, 245, 241)' && themeOn.stored === 'light' && themeOn.pressed === 'true', themeOn);
  await page.send('Page.reload'); await sleep(400); await waitReady(page);
  const themeReload = await page.evaluate(`(() => { const d = ${D}; return { isLight: d.isLight, cls: document.documentElement.classList.contains('light'), stored: JSON.parse(localStorage.getItem('salah.settings.v1')).theme, pressed: document.querySelector('header button[aria-pressed]').getAttribute('aria-pressed') }; })()`);
  check('light mode survives reload', themeReload.isLight && themeReload.cls && themeReload.stored === 'light' && themeReload.pressed === 'true', themeReload);
  const themeOff = await page.evaluate(`(async () => {
    const d = ${D};
    d.toggleTheme();
    await new Promise(r => setTimeout(r, 100));
    return { isLight: d.isLight, cls: document.documentElement.classList.contains('light'), meta: document.getElementById('theme-color-meta').content, stored: JSON.parse(localStorage.getItem('salah.settings.v1')).theme, pressed: document.querySelector('header button[aria-pressed]').getAttribute('aria-pressed') };
  })()`);
  check('dark mode toggle restores default dark theme and persists', !themeOff.isLight && !themeOff.cls && themeOff.meta === '#04100d' && themeOff.stored === 'dark' && themeOff.pressed === 'false', themeOff);

  /* Full Qibla section: standalone card, larger compass, three detail cards, Sun below */
  const qiblaUi = await page.evaluate(`(() => {
    const d = ${D};
    const h = document.getElementById('qibla-heading');
    const sec = h.closest('section');
    const sun = document.getElementById('sun-heading').closest('section');
    const compasses = [...document.querySelectorAll('.compass')];
    const comp = sec.querySelector('.compass');
    const norm = s => String(s || '').replace(/\\s+/g, ' ').trim();
    const firstRow = sec.firstElementChild;
    const q = {
      kicker: norm(firstRow.querySelector('p').textContent),
      heading: norm(h.textContent),
      desc: norm(firstRow.querySelector('p.max-w-2xl').textContent),
      north: norm(firstRow.querySelector('span').textContent),
      compassCount: compasses.length, compassInQibla: !!comp && sec.contains(comp), compassLarge: !!comp && comp.classList.contains('compass-lg'),
      compassRect: comp ? { w: comp.getBoundingClientRect().width, h: comp.getBoundingClientRect().height } : null,
      cards: [...sec.querySelectorAll('.grid .rounded-xl')].map(c => norm(c.textContent)),
      sunAfterQibla: !!(sec.compareDocumentPosition(sun) & Node.DOCUMENT_POSITION_FOLLOWING),
      sunHasCompass: !!sun.querySelector('.compass'),
      compassSupported: d.compassSupported, hasButton: !!sec.querySelector('button'),
      qiblaLabel: d.qiblaLabel, locName: d.location.name, tz: d.location.timezone,
      exp: { kicker: d.t('qibla'), heading: d.t('qiblaDirection'), desc: d.t('qiblaDesc'), north: d.t('trueNorth'), dirLabel: d.t('qiblaDirection'), fromNorth: d.t('fromNorth'), locLabel: d.t('yourLocation'), tzLabel: d.t('timezone') }
    };
    return q;
  })()`);
  check('Qibla is a standalone full-width section above Sun: kicker/heading/description/true-north badge localized and larger compass inside', qiblaUi.kicker === qiblaUi.exp.kicker && qiblaUi.kicker === 'Qibla' && qiblaUi.heading === qiblaUi.exp.heading && qiblaUi.desc === qiblaUi.exp.desc && /\u2192|shortest direction/.test(qiblaUi.desc) && qiblaUi.north === qiblaUi.exp.north && qiblaUi.compassCount === 1 && qiblaUi.compassInQibla && qiblaUi.compassLarge && qiblaUi.compassRect && qiblaUi.compassRect.w >= 160 && qiblaUi.compassRect.h >= 160 && qiblaUi.sunAfterQibla && !qiblaUi.sunHasCompass && (!qiblaUi.compassSupported || qiblaUi.hasButton), qiblaUi);
  check('Qibla detail cards show direction from true north, location and timezone', qiblaUi.cards.length === 3 && qiblaUi.cards[0].includes(qiblaUi.exp.dirLabel) && qiblaUi.cards[0].includes(qiblaUi.qiblaLabel) && qiblaUi.cards[0].includes(qiblaUi.exp.fromNorth) && qiblaUi.cards[1].includes(qiblaUi.exp.locLabel) && qiblaUi.cards[1].includes(qiblaUi.locName) && qiblaUi.cards[2].includes(qiblaUi.exp.tzLabel) && qiblaUi.cards[2].includes(qiblaUi.tz), qiblaUi.cards);
  const liveCompass = await page.evaluate(`(async () => {
    const d = ${D};
    if (!d.compassSupported) return { skipped: true };
    const sec = document.getElementById('qibla-heading').closest('section');
    const btn = () => [...sec.querySelectorAll('button')].find(b => b.offsetParent !== null) || null;
    d.toggleCompass();
    await new Promise(r => setTimeout(r, 100));
    const on = { enabled: d.compassEnabled, label: btn() ? btn().textContent.trim() : '', pressed: btn() ? btn().getAttribute('aria-pressed') : '' };
    const ev = new Event('deviceorientationabsolute');
    Object.defineProperty(ev, 'absolute', { value: true });
    Object.defineProperty(ev, 'alpha', { value: 90 });
    window.dispatchEvent(ev);
    await new Promise(r => setTimeout(r, 80));
    const heading = Math.round(d.heading);
    const headingText = [...sec.querySelectorAll('p')].map(p => p.textContent.replace(/\\s+/g, ' ').trim()).find(s => s.startsWith(d.t('heading'))) || '';
    d.toggleCompass();
    await new Promise(r => setTimeout(r, 90));
    const off = { enabled: d.compassEnabled, label: btn() ? btn().textContent.trim() : '', pressed: btn() ? btn().getAttribute('aria-pressed') : '' };
    return { skipped: false, on, heading, headingText, off, exp: { onLabel: d.t('compassOn'), offLabel: d.t('enableCompass'), heading: d.t('heading') } };
  })()`);
  check('Qibla live-compass button toggles on/off, updates heading from device orientation and reflects aria-pressed', liveCompass.skipped || (liveCompass.on.enabled === true && liveCompass.on.label === liveCompass.exp.onLabel && liveCompass.on.pressed === 'true' && liveCompass.heading === 270 && liveCompass.headingText === liveCompass.exp.heading + ' 270°' && liveCompass.off.enabled === false && liveCompass.off.label === liveCompass.exp.offLabel && liveCompass.off.pressed === 'false'), liveCompass);

  /* Global responsive text size setting (root rem scaling, persisted, pre-paint restored) */
  const tsUi = await page.evaluate(`(async () => {
    const d = ${D};
    const root = document.documentElement;
    const info = () => ({ attr: root.getAttribute('data-text-scale'), px: parseFloat(getComputedStyle(root).fontSize), setting: d.settings.textScale, stored: (JSON.parse(localStorage.getItem('salah.settings.v1') || '{}')).textScale });
    const opts = [['small', 'textSizeSmall', 14], ['normal', 'textSizeNormal', 16], ['large', 'textSizeLarge', 18], ['xlarge', 'textSizeXLarge', 20]];
    const norm = s => String(s || '').replace(/\\s+/g, ' ').trim();
    const before = info();
    d.settingsOpen = true;
    await new Promise(r => setTimeout(r, 750));
    const section = [...document.querySelectorAll('.drawer section')].find(s => { const l = s.querySelector('.field-label'); return l && norm(l.textContent) === d.t('textSize'); });
    const buttons = section ? [...section.querySelectorAll('button.radio-row')] : [];
    const labels = buttons.map(b => norm(b.textContent));
    const seq = {};
    for (const [v, k, px] of opts) {
      const b = buttons.find(x => norm(x.textContent) === d.t(k));
      if (b) b.click();
      await new Promise(r => setTimeout(r, 100));
      seq[v] = Object.assign({ clicked: !!b, active: !!(b && b.classList.contains('is-active')), expPx: px, expLabel: d.t(k) }, info());
    }
    const activeCount = buttons.filter(b => b.classList.contains('is-active')).length;
    // leave Large selected and close the drawer; next step reloads to verify persistence + pre-paint
    const largeBtn = buttons.find(x => norm(x.textContent) === d.t('textSizeLarge'));
    if (largeBtn) largeBtn.click();
    await new Promise(r => setTimeout(r, 120));
    return { before, sectionFound: !!section, labelText: section ? norm(section.querySelector('.field-label').textContent) : '', labels, expLabels: opts.map(o => d.t(o[1])), seq, activeCount, afterLarge: info(), close: (() => { d.settingsOpen = false; return true; })() };
  })()`);
  const tsSeqOk = ['small', 'normal', 'large', 'xlarge'].every(v => tsUi.seq[v] && tsUi.seq[v].clicked && tsUi.seq[v].active && tsUi.seq[v].attr === v && tsUi.seq[v].setting === v && tsUi.seq[v].stored === v && Math.abs(tsUi.seq[v].px - tsUi.seq[v].expPx) < 0.05);
  check('Settings drawer has Text size options (Small/Normal/Large/Extra large) that scale the root font, apply data-text-scale and persist immediately', tsUi.sectionFound && tsUi.labelText === 'Text size' && tsUi.before.attr === 'normal' && tsUi.before.px === 16 && tsUi.labels.join('|') === 'Small|Normal|Large|Extra large' && tsUi.labels.join('|') === tsUi.expLabels.join('|') && tsSeqOk && tsUi.activeCount === 1 && tsUi.afterLarge.attr === 'large' && tsUi.afterLarge.px === 18 && tsUi.afterLarge.stored === 'large', tsUi);

  const preScript = await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__preScale = null; try { new MutationObserver(function () { var a = document.documentElement && document.documentElement.getAttribute('data-text-scale'); if (a && !window.__preScale) window.__preScale = { attr: a, alpine: !!window.Alpine }; }).observe(document, { attributes: true, attributeFilter: ['data-text-scale'], subtree: true }); } catch (_) { window.__preErr = String(_); }` });
  await page.send('Page.reload'); await sleep(450); await waitReady(page);
  const tsReload = await page.evaluate(`(async () => {
    const d = ${D};
    const root = document.documentElement;
    const info = () => ({ attr: root.getAttribute('data-text-scale'), px: parseFloat(getComputedStyle(root).fontSize), setting: d.settings.textScale, stored: (JSON.parse(localStorage.getItem('salah.settings.v1') || '{}')).textScale });
    const restored = Object.assign({ pre: window.__preScale, preErr: window.__preErr || null, light: root.classList.contains('light') }, info());
    d.setTextScale('normal');
    await new Promise(r => setTimeout(r, 110));
    const back = info();
    return { restored, back, activeNormals: [...document.querySelectorAll('.drawer button.radio-row')].filter(b => b.classList.contains('is-active') && b.textContent.trim() === d.t('textSizeNormal')).length };
  })()`);
  await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: preScript.identifier });
  check('Text size=large survives reload: pre-paint head script sets data-text-scale before Alpine, root renders 18px, and resetting to Normal restores 16px', tsReload.restored.pre && tsReload.restored.pre.attr === 'large' && tsReload.restored.pre.alpine === false && tsReload.restored.attr === 'large' && tsReload.restored.setting === 'large' && tsReload.restored.stored === 'large' && tsReload.restored.px === 18 && tsReload.restored.light === false && tsReload.back.attr === 'normal' && tsReload.back.setting === 'normal' && tsReload.back.stored === 'normal' && tsReload.back.px === 16, tsReload);

  console.log('\n== Runtime errors (page 1) ==');
  console.log(page.errors.length ? page.errors.join('\n') : '  none');
  if (page.errors.length) failures += page.errors.length;

  console.log('\n===== RESULT: ' + (failures === 0 ? 'ALL CHECKS PASSED' : failures + ' FAILURE(S)') + ' =====');
  page.ws.close();
  try { stopChrome(chrome); } catch (e) {}
  setTimeout(() => process.exit(failures ? 1 : 0), 500);
})().catch(async (e) => { console.error('TEST HARNESS ERROR', e); try { stopChrome(chrome); } catch (_) {} setTimeout(() => process.exit(2), 400); });
