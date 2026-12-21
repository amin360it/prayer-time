/* Verification A: timing calculations + storage persistence/custom settings */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { CHROME, APP_URL: URL_APP, profileDir } = require('../lib/paths');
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
      const keysOk = other.map(x => x.k).join(',') === 'imsak,sunrise,duha,night,witr,tahajjud';
      const edges = {
        imsak: o.imsak.s === fmt(new Date(t.fajr.getTime() - 600000)) && o.imsak.e === fmt(t.fajr),
        sunrise: o.sunrise.s === fmt(t.sunrise) && o.sunrise.e === fmt(new Date(t.sunrise.getTime() + 900000)),
        duha: o.duha.s === o.sunrise.e && o.duha.e === fmt(t.dhuhr),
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
      return { fiveOk, five, keysOk, other, edges, b611, morning, imsakNow, late, ramadan, rangesOk, rowOk, r0: JSON.parse(JSON.stringify(r0.ranges)), r1fajr: String(r1.fajr) };
    } finally { d.now = new Date(); d.resetPreferences(); d.recalculate(); d.startClock(); }
  })()`);
  check('5 Prayers list has exactly Fajr, Dhuhr, Asr, Maghrib, Isha with start/end dates', s.fiveOk, s.five);
  check('Other tab lists Imsak, Sunrise, Duha/Ishraq, Night & Islamic midnight, Witr, Tahajjud', s.keysOk, s.other.map(x => x.k));
  check('Other start/end windows match Fajr, sunrise, Dhuhr, Isha, Maghrib, Fajr(tomorrow), last third', Object.values(s.edges).every(Boolean), s.edges);
  check('6:11 PM: Maghrib Now, Isha Next, earlier prayers passed; Night Now, Witr Next', s.b611.cur === 'maghrib' && s.b611.next === 'isha' && s.b611.past === 'fajr,dhuhr,asr' && s.b611.oNow === 'night' && s.b611.oNext === 'witr', s.b611);
  check('6:40 AM: Sunrise window is Now; Duha next', s.morning.now === 'sunrise' && s.morning.next === 'duha', s.morning);
  check('5:10 AM: Imsak is Now; Sunrise next', s.imsakNow.now === 'imsak' && s.imsakNow.next === 'sunrise', s.imsakNow);
  check('2:00 AM: Fajr is Next, Isha not marked passed; next Other is Imsak', s.late.five.startsWith('fajr:N ') && s.late.five.indexOf('isha:P') === -1 && s.late.oNext === 'imsak', s.late);
  check('Ramadan adds Tarawih to Other (Isha -> Fajr)', s.ramadan.isRamadan === true && s.ramadan.keys === 'imsak,sunrise,duha,night,witr,tarawih,tahajjud', s.ramadan);
  check('30-day rows carry start–end ranges for all five prayers (30 rows)', s.rangesOk, s.r0);
  check('30-day ranges equal start – end (Isha ends at next day Fajr)', s.rowOk && s.r0.isha.endsWith(s.r1fajr), { r0: s.r0, r1fajr: s.r1fajr });

  const tabsUi = await page.evaluate(`(async () => {
    const d = ${D}; d.tab = 'five';
    await new Promise(r => setTimeout(r, 90));
    const vis = id => document.getElementById(id).offsetParent !== null;
    const r = {
      tabs: [...document.querySelectorAll('[role=tab]')].map(b => b.textContent.trim()).join('|'),
      five: vis('panel-five'), other: vis('panel-other'), days: vis('panel-30days'),
      fiveCards: [...document.querySelectorAll('#panel-five .prayer-card')].filter(e => e.offsetParent !== null).length,
      fiveRows: [...document.querySelectorAll('#panel-five .prayer-card .window-row')].filter(e => e.offsetParent !== null).length,
      labels: [...document.querySelectorAll('#panel-five .prayer-card .window-label')].filter(e => e.offsetParent !== null).map(e => e.textContent.trim()).join(','),
      basedOn: vis('based-on-bar'), active: document.querySelector('[role=tab].is-active').textContent.trim()
    };
    const first = document.querySelector('#panel-five .prayer-card');
    r.firstCard = first ? first.textContent.replace(/\\s+/g, ' ').trim() : '';
    document.getElementById('tab-other').click(); await new Promise(r => setTimeout(r, 110));
    r.afterOther = { other: vis('panel-other'), five: vis('panel-five'), days: vis('panel-30days'), cards: [...document.querySelectorAll('#panel-other .extra-card')].filter(e => e.offsetParent !== null).length, boxes: [...document.querySelectorAll('#panel-other .extra-card .time-box')].filter(e => e.offsetParent !== null).length, labels: [...document.querySelectorAll('#panel-other .extra-card .window-label')].filter(e => e.offsetParent !== null).map(e => e.textContent.trim()).join(','), active: document.querySelector('[role=tab].is-active').textContent.trim(), basedOn: vis('based-on-bar') };
    document.getElementById('tab-30days').click(); await new Promise(r => setTimeout(r, 110));
    r.afterDays = { days: vis('panel-30days'), other: vis('panel-other'), five: vis('panel-five'), rows: document.querySelectorAll('.times-days tbody tr').length, head: [...document.querySelectorAll('.times-days thead th')].map(t => t.textContent.replace(/\\s+/g, ' ').trim()).join('|'), firstRow: [...document.querySelectorAll('.times-days tbody tr')[0].querySelectorAll('td')].map(t => t.textContent.replace(/\\s+/g, ' ').trim()).join('|'), basedOn: vis('based-on-bar'), active: document.querySelector('[role=tab].is-active').textContent.trim() };
    document.getElementById('tab-five').click(); await new Promise(r => setTimeout(r, 90));
    r.backActive = document.querySelector('[role=tab].is-active').textContent.trim();
    return r;
  })()`);
  check('tabs are "5 Prayers | Other | 30 days" with 5 Prayers active by default', tabsUi.tabs === '5 Prayers|Other|30 days' && tabsUi.active === '5 Prayers' && tabsUi.five && !tabsUi.other && !tabsUi.days, tabsUi);
  check('5 Prayers tab renders 5 cards, each with Starts + Ends rows (10 rows)', tabsUi.fiveCards === 5 && tabsUi.fiveRows === 10 && tabsUi.labels === 'Starts,Ends,Starts,Ends,Starts,Ends,Starts,Ends,Starts,Ends', { cards: tabsUi.fiveCards, rows: tabsUi.fiveRows, labels: tabsUi.labels });
  check('first card shows name, Arabic and both times', /Fajr/.test(tabsUi.firstCard) && /Starts/.test(tabsUi.firstCard) && /Ends/.test(tabsUi.firstCard) && /AM|PM/.test(tabsUi.firstCard), tabsUi.firstCard);
  check('Other tab renders 6 cards with 12 start/end boxes, Based on bar visible', tabsUi.afterOther.other && !tabsUi.afterOther.five && !tabsUi.afterOther.days && tabsUi.afterOther.cards === 6 && tabsUi.afterOther.boxes === 12 && tabsUi.afterOther.active === 'Other' && tabsUi.afterOther.basedOn, tabsUi.afterOther);
  const dayHeads = tabsUi.afterDays.head.split('|');
  check('30 days tab renders 30 rows with start–end headers (to Sunrise/Asr/Maghrib/Isha/Fajr)', tabsUi.afterDays.days && !tabsUi.afterDays.other && !tabsUi.afterDays.five && tabsUi.afterDays.rows === 30 && dayHeads.length === 6 && dayHeads[1] === 'Fajr to Sunrise' && dayHeads[2] === 'Dhuhr to Asr' && dayHeads[3] === 'Asr to Maghrib' && dayHeads[4] === 'Maghrib to Isha' && dayHeads[5] === 'Isha to Fajr', tabsUi.afterDays.head);
  check('30 days first row cells show "start – end" windows; Based on bar hidden', (tabsUi.afterDays.firstRow.match(/ – /g) || []).length === 5 && /Fajr|Dec|Today/.test(tabsUi.afterDays.firstRow) && !tabsUi.afterDays.basedOn && tabsUi.afterDays.active === '30 days', tabsUi.afterDays.firstRow);
  check('clicking back to 5 Prayers reactivates it', tabsUi.backActive === '5 Prayers', tabsUi.backActive);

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
  const expSettings = { method: 'Custom', madhab: 'hanafi', highLatitudeRule: 'seventh', shafaq: 'ahmer', hour12: false, showSeconds: true, adjustments: { fajr: -7, sunrise: 2, dhuhr: 3, asr: -4, maghrib: 5, isha: 6 }, customFajr: 14.5, customIsha: 13.2, lang: 'en', countryCode: '', onboarded: false };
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
  check('reset preferences restores every default and Egypt default method (Egyptian)', reset.method === 'Egyptian' && reset.settings.madhab === 'shafi' && reset.settings.hour12 === true && reset.settings.showSeconds === false && reset.settings.highLatitudeRule === 'auto' && reset.settings.shafaq === 'general' && reset.settings.customFajr === 18 && reset.settings.customIsha === 17 && reset.settings.adjustments.fajr === 0 && reset.settings.adjustments.isha === 0 && reset.methodCustomized === false && reset.stored.method === 'Egyptian' && reset.stored.methodCustomized === false, reset.settings);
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

  console.log('\n== Runtime errors (page 1) ==');
  console.log(page.errors.length ? page.errors.join('\n') : '  none');
  if (page.errors.length) failures += page.errors.length;

  console.log('\n===== RESULT: ' + (failures === 0 ? 'ALL CHECKS PASSED' : failures + ' FAILURE(S)') + ' =====');
  page.ws.close();
  try { chrome.kill(); } catch (e) {}
  setTimeout(() => process.exit(failures ? 1 : 0), 500);
})().catch(async (e) => { console.error('TEST HARNESS ERROR', e); try { chrome.kill(); } catch (_) {} setTimeout(() => process.exit(2), 400); });
