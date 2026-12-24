/* Probe i18n, onboarding, hero windows (state + DOM) and RTL layout. */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { CHROME, APP_URL, SCREENSHOTS, profileDir, stopChrome } = require('../lib/paths');
const PORT = 9360;
const OUT = path.join(SCREENSHOTS, 'i18n');
fs.mkdirSync(OUT, { recursive: true });
const profile = profileDir('probe-i18n');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const D = `Alpine.$data(document.querySelector('[x-data]'))`;
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--window-size=1280,950', 'about:blank'], { stdio: 'ignore' });

async function connect(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const q = pending.get(m.id); pending.delete(m.id);
      m.error ? q.reject(new Error(JSON.stringify(m.error))) : q.resolve(m.result);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id; pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
    setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); reject(new Error('CDP timeout: ' + method)); } }, 20000);
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1400));
    return r.result.value;
  };
  await send('Runtime.enable'); await send('Page.enable');
  return { send, evaluate, ws };
}
const shot = async (page, name) => {
  const s = await page.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(s.data, 'base64'));
};

(async () => {
  for (let i = 0; i < 150; i++) {
    try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); if (r.ok) break; } catch (_) {}
    await sleep(150);
  }
  const t = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(APP_URL), { method: 'PUT' })).json();
  const page = await connect(t);
  const errors = [];
  page.ws.addEventListener('message', ev => {
    try {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value).join(' '));
    } catch (_) {}
  });
  for (let i = 0; i < 200; i++) {
    const ok = await page.evaluate(`(() => { const el = document.querySelector('[x-data]'); if (!el || !window.Alpine || !window.adhan) return false; const d = Alpine.$data(el); return !!d && !d.booting && !!d.dayTimes; })()`).catch(() => false);
    if (ok) break;
    await sleep(150);
  }
  console.log('booted');

  /* ---------------- Fresh-visit onboarding (still open) ---------------- */
  const onb0 = await page.evaluate(`(async () => {
    const d = ${D};
    await new Promise(r => setTimeout(r, 450));
    const root = document.querySelector('[x-data]');
    const vis = el => !!el && el.offsetParent !== null && el.getBoundingClientRect().width > 0;
    const modal = [...document.querySelectorAll('.modal')].find(vis);
    const r = modal.getBoundingClientRect();
    const vw = window.innerWidth;
    const over = [];
    for (const el of modal.querySelectorAll('*')) {
      const er = el.getBoundingClientRect();
      if (er.width > 0 && er.height > 0 && el.offsetParent !== null && (er.right > r.right + 0.8 || er.left < r.left - 0.8)) over.push({ tag: el.tagName, cls: String(el.className).slice(0, 40), text: (el.textContent || '').trim().slice(0, 20) });
    }
    // Escape must not close onboarding
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await new Promise(r2 => setTimeout(r2, 120));
    return {
      open: d.onboardOpen, visible: vis(modal), modalOpen: document.documentElement.classList.contains('modal-open'),
      afterEscape: d.onboardOpen, langOptions: document.querySelectorAll('#onb-lang option').length,
      countryOptions: document.querySelectorAll('#onb-country option').length,
      lang: d.settings.lang, langs: d.languages.map(l => l.code), langCount: d.languages.length, countries: d.countries.length,
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir, title: document.title,
      modal: { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), vw, vh: window.innerHeight, scrollH: modal.scrollHeight, clientH: modal.clientHeight },
      overflows: over.slice(0, 6), bodyOverflow: getComputedStyle(document.body).overflow, pageOverflow: document.documentElement.scrollWidth > vw + 1
    };
  })()`);
  console.log('ONBOARDING_DESKTOP', JSON.stringify(onb0, null, 2));
  await shot(page, 'onboarding-desktop.png');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await sleep(350);
  const onbM = await page.evaluate(`(async () => {
    const d = ${D};
    const vis = el => !!el && el.offsetParent !== null && el.getBoundingClientRect().width > 0;
    const modal = [...document.querySelectorAll('.modal')].find(vis);
    const r = modal.getBoundingClientRect();
    const vw = window.innerWidth;
    const over = [];
    for (const el of modal.querySelectorAll('*')) {
      const er = el.getBoundingClientRect();
      if (er.width > 0 && er.height > 0 && el.offsetParent !== null && (er.right > r.right + 0.8 || er.left < r.left - 0.8)) over.push({ tag: el.tagName, cls: String(el.className).slice(0, 40), text: (el.textContent || '').trim().slice(0, 20) });
    }
    const btns = [...modal.querySelectorAll('button')].filter(el => el.offsetParent !== null).map(b => { const br = b.getBoundingClientRect(); return { h: Math.round(br.height), w: Math.round(br.width), t: b.textContent.trim().slice(0, 24), inside: br.left >= r.left - 0.8 && br.right <= r.right + 0.8 }; });
    return { rect: { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), vw, vh: window.innerHeight }, scrollH: modal.scrollHeight, clientH: modal.clientHeight, overflows: over.slice(0, 6), btns, pageOverflow: document.documentElement.scrollWidth > vw + 1 };
  })()`);
  console.log('ONBOARDING_MOBILE', JSON.stringify(onbM, null, 2));
  await shot(page, 'onboarding-mobile.png');

  /* ---------------- Onboarding actions: language ur -> country BD (no auto language) -> language bn -> finish ---------------- */
  const res = await page.evaluate(`(async () => {
    const d = ${D};
    const out = {};
    // Change language via the real <select> to Urdu
    const langSel = document.querySelector('#onb-lang');
    langSel.value = 'ur'; langSel.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 280));
    out.urPreview = { lang: d.settings.lang, onbLang: d.onbLang, htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir, title: document.title, open: d.onboardOpen };
    // Pick Bangladesh in country select: previews capital + default method only, keeping the explicit Urdu/RTL language
    const cSel = document.querySelector('#onb-country');
    cSel.value = 'BD'; cSel.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 280));
    out.bdPreview = {
      onbCountry: d.onbCountry, onbLang: d.onbLang, lang: d.settings.lang, method: d.settings.method,
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir, open: d.onboardOpen,
      onboarded: d.settings.onboarded, info: d.onbCountryInfo(), methodShown: d.onbCountryMethod(),
      countryCode: d.settings.countryCode, dir: getComputedStyle(document.documentElement).direction,
      bodyDir: getComputedStyle(document.body).direction
    };
    // Explicitly switch language to Bengali via the real <select>
    const langSel2 = document.querySelector('#onb-lang');
    langSel2.value = 'bn'; langSel2.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 280));
    out.bnPick = { lang: d.settings.lang, onbLang: d.onbLang, htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir, open: d.onboardOpen, title: document.title };
    // Click "Get started" via the real button
    const startBtn = [...document.querySelectorAll('.modal button')].find(b => b.textContent.trim() === d.t('onbStart'));
    startBtn.click();
    await new Promise(r => setTimeout(r, 450));
    out.afterStart = {
      open: d.onboardOpen, lang: d.settings.lang, countryCode: d.settings.countryCode, onboarded: d.settings.onboarded,
      method: d.settings.method, loc: { name: d.location.name, country: d.location.country, tz: d.location.timezone, source: d.location.source },
      stored: JSON.parse(localStorage.getItem('salah.settings.v1')),
      storedLoc: JSON.parse(localStorage.getItem('salah.location.v1')),
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir,
      modalOpen: document.documentElement.classList.contains('modal-open'), title: document.title,
      heading: document.querySelector('#next-prayer-heading').textContent.trim(),
      heroName: d.hero.name
    };
    out.bnStatic = {
      tabs: [...document.querySelectorAll('[role=tab]')].map(x => x.textContent.trim()),
      activeTab: (document.querySelector('[role=tab].is-active') || {}).textContent ? document.querySelector('[role=tab].is-active').textContent.trim() : '',
      tabsBelowHero: (() => { const tl = document.querySelector('[role=tablist]'); const hero = document.querySelector('.hero'); return !!(tl && hero && (hero.compareDocumentPosition(tl) & Node.DOCUMENT_POSITION_FOLLOWING) && tl.closest('section[aria-labelledby="today-heading"]')); })(),
      heroStripAtTop: (() => { const s = document.getElementById('hero-times-strip'); const h = document.getElementById('next-prayer-heading'); return !!(s && h && (s.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING)); })(),
      heroChips: [...document.querySelectorAll('#hero-times-strip .today-chip')].map(c => c.textContent.replace(/\\s+/g, ' ').trim()),
      heroBadges: [...document.querySelectorAll('#hero-times-strip .chip-badge')].map(b => b.textContent.trim()),
      qiblaH: document.querySelector('#qibla-heading').textContent.trim(),
      sunH: document.querySelector('#sun-heading').textContent.trim(),
      prayerH: document.querySelector('#today-heading').textContent.trim(),
      extras: d.extras.map(e => e.name),
      otherNames: d.otherTimes.map(e => e.name),
      otherRefs: d.otherTimes[0] ? [d.otherTimes[0].startRef, d.otherTimes[0].endRef, d.otherTimes[0].note] : [],
      day: d.thirtyDays[0].day + ' / ' + d.thirtyDays[0].weekday,
      greg: d.gregorian, hijri: d.hijri, clock: d.clock, dayLength: d.dayLength,
      methodNote: d.methodInfo.note, methodLabel: d.methodInfo.label,
      todayNotes: [...document.querySelectorAll('#panel-today .timetable-notes p')].map(p => p.textContent.trim()),
      todayCards: document.querySelectorAll('#panel-today .timetable-row').length,
      todayHead: [...document.querySelectorAll('#panel-today thead th')].map(th => th.textContent.trim()),
      periods: [...document.querySelectorAll('#panel-today .timetable-row .period-label')].map(e => e.textContent.trim()),
      liveKey: (document.querySelector('#panel-today .timetable-row.is-live') || { getAttribute: () => null }).getAttribute('data-key'),
      liveAnim: (() => { const el = document.querySelector('#panel-today .timetable-row.is-live td'); return el ? getComputedStyle(el).animationName : ''; })(),
      nextAnim: (() => { const el = document.querySelector('#panel-today .timetable-row.is-next:not(.is-live) td'); return el ? getComputedStyle(el).animationName : ''; })(),
      heroNowPill: (document.querySelector('.hero-pill-now') || {}).textContent.replace(/\\s+/g, ' ').trim(),
      heroNextPill: (document.querySelector('.hero-pill-next') || {}).textContent.replace(/\\s+/g, ' ').trim(),
      fiveNote: [...document.querySelectorAll('#panel-today .timetable-notes p')].map(p => p.textContent).join(' | '),
      hero: { name: d.hero.name, label: d.hero.label, aria: d.hero.aria, next: d.hero.nextLabel },
      timings: d.fivePrayers.map(p => p.startTime + '/' + p.endTime)
    };
    return out;
  })()`);
  console.log(JSON.stringify(res, null, 2));

  /* ---------------- Country switch in settings (no auto language) then explicit Arabic -> RTL ---------------- */
  const sa = await page.evaluate(`(async () => {
    const d = ${D};
    d.settingsOpen = true;
    await new Promise(r => setTimeout(r, 700));
    // Real <select> in the drawer: country sets capital/method only, language stays explicit (Bengali/LTR)
    const cs = document.querySelector('#country-select');
    cs.value = 'SA'; cs.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 500));
    const afterCountry = { lang: d.settings.lang, countryCode: d.settings.countryCode, method: d.settings.method, htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir, locName: d.location.name };
    // Explicitly switch to Arabic in the real language select -> RTL
    const ls = document.querySelector('#lang-select');
    ls.value = 'ar'; ls.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 500));
    const drawer = document.querySelector('.drawer').getBoundingClientRect();
    const close = document.querySelector('.drawer .icon-btn').getBoundingClientRect();
    const sel = getComputedStyle(document.querySelector('#country-select'));
    const firstTh = document.querySelector('table.times-days th');
    const rtl = document.documentElement.dir === 'rtl';
    d.tab = '30days';
    await new Promise(r => setTimeout(r, 300));
    const td = document.querySelector('table.times-days tbody td');
    const st = getComputedStyle(td);
    const row = {
      afterCountry,
      lang: d.settings.lang, countryCode: d.settings.countryCode, method: d.settings.method,
      loc: { name: d.location.name, country: d.location.country, timezone: d.location.timezone },
      htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir, title: document.title,
      stored: JSON.parse(localStorage.getItem('salah.settings.v1')),
      drawer: { left: Math.round(drawer.left), right: Math.round(drawer.right), width: Math.round(drawer.width) },
      close: { left: Math.round(close.left), right: Math.round(close.right) },
      select: { bgPos: sel.backgroundPosition, padL: sel.paddingLeft, padR: sel.paddingRight, dir: sel.direction },
      tableDir: getComputedStyle(document.querySelector('table.times-days')).direction,
      sticky: { position: st.position, left: st.left, right: st.right, textAlign: st.textAlign },
      pageOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      drawerLocalized: { title: document.querySelector('.drawer h2').textContent.trim(), reset: [...document.querySelectorAll('.drawer button')].pop().textContent.trim() },
      toast: d.toast
    };
    d.settingsOpen = false;
    await new Promise(r => setTimeout(r, 350));
    d.tab = 'today';
    return row;
  })()`);
  console.log('SA_RTL_MOBILE', JSON.stringify(sa, null, 2));

  /* ---------------- Compass geometry in RTL (Arabic) at fixed headings ---------------- */
  const compassRtl = await page.evaluate(`(async () => {
    const d = ${D};
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const compass = document.querySelector('.compass');
    const dial = compass.querySelector('.compass-dial');
    const ticks = compass.querySelector('.compass-dial .compass-ticks');
    const centerEl = compass.querySelector('.compass-center');
    const keys = ['n', 'e', 's', 'w'];
    const labelEls = keys.map(k => compass.querySelector('.compass-label.' + k));
    const textEls = keys.map(k => compass.querySelector('.compass-label.' + k + ' .compass-label-text'));
    const mat = (el) => { const t = getComputedStyle(el).transform; if (!t || t === 'none') return [1, 0, 0, 1, 0, 0]; const m = t.match(/matrix\\(([^)]+)\\)/); return m ? m[1].split(',').map(Number) : [1, 0, 0, 1, 0, 0]; };
    const mul = (A, B) => [A[0]*B[0]+A[2]*B[1], A[1]*B[0]+A[3]*B[1], A[0]*B[2]+A[2]*B[3], A[1]*B[2]+A[3]*B[3], 0, 0];
    const inter = (a, b) => !(a.right <= b.left + 0.5 || a.left >= b.right - 0.5 || a.bottom <= b.top + 0.5 || a.top >= b.bottom - 0.5);
    const orig = d.heading;
    const out = { dir: document.documentElement.dir, lang: d.settings.lang, ticksInsideDial: !!ticks && ticks.parentElement === dial, labels: labelEls.map(e => e.textContent.trim()), headings: [], issues: [] };
    for (const h of [0, 45, 90, 180, 270]) {
      const rad = h * Math.PI / 180;
      d.heading = h;
      for (let tries = 0; tries < 40; tries++) {
        await wait(50);
        const dm = mat(dial), txm = mat(textEls[0]);
        if (Math.abs(dm[0] - Math.cos(-rad)) < 0.02 && Math.abs(dm[1] - Math.sin(-rad)) < 0.02 && Math.abs(dm[2] + Math.sin(-rad)) < 0.02 && Math.abs(dm[3] - Math.cos(-rad)) < 0.02 && Math.abs(txm[0] - 1) < 0.02 && Math.abs(txm[1]) < 0.02 && Math.abs(txm[2]) < 0.02 && Math.abs(txm[3] - 1) < 0.02) break;
      }
      const cr = compass.getBoundingClientRect();
      const cx = cr.left + cr.width / 2, cy = cr.top + cr.height / 2, side = cr.width;
      const dm = mat(dial);
      const dialOk = Math.abs(dm[0] - Math.cos(-rad)) < 0.02 && Math.abs(dm[1] - Math.sin(-rad)) < 0.02 && Math.abs(dm[2] + Math.sin(-rad)) < 0.02 && Math.abs(dm[3] - Math.cos(-rad)) < 0.02;
      const rec = { h, dialOk, labels: [] };
      const textRects = [];
      for (let i = 0; i < 4; i++) {
        const el = labelEls[i], tx = textEls[i];
        const r = el.getBoundingClientRect();
        const tR = tx.getBoundingClientRect();
        textRects.push(tR);
        const mx = r.left + r.width / 2, my = r.top + r.height / 2;
        const baseDx = i === 0 ? 0 : i === 1 ? 0.39 * side : i === 2 ? 0 : -0.39 * side;
        const baseDy = i === 0 ? -0.39 * side : i === 1 ? 0 : i === 2 ? 0.39 * side : 0;
        const expX = cx + baseDx * Math.cos(-rad) - baseDy * Math.sin(-rad);
        const expY = cy + baseDx * Math.sin(-rad) + baseDy * Math.cos(-rad);
        const tm = mul(dm, mat(tx));
        const upright = Math.abs(tm[0] - 1) < 0.02 && Math.abs(tm[1]) < 0.02 && Math.abs(tm[2]) < 0.02 && Math.abs(tm[3] - 1) < 0.02;
        const inside = tR.left >= cr.left - 0.5 && tR.right <= cr.right + 0.5 && tR.top >= cr.top - 0.5 && tR.bottom <= cr.bottom + 0.5;
        rec.labels.push({ k: keys[i], text: el.textContent.trim(), dx: +(mx - expX).toFixed(2), dy: +(my - expY).toFixed(2), upright, inside });
      }
      const cen = centerEl.getBoundingClientRect();
      const cenDx = cen.left + cen.width / 2 - cx, cenDy = cen.top + cen.height / 2 - cy;
      const overlaps = [];
      for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) if (inter(textRects[i], textRects[j])) overlaps.push(keys[i] + keys[j]);
      for (let i = 0; i < 4; i++) {
        const tR = textRects[i];
        const tcx = tR.left + tR.width / 2 - cx - cenDx, tcy = tR.top + tR.height / 2 - cy - cenDy;
        const nearest = Math.hypot(Math.max(0, Math.abs(tcx) - tR.width / 2), Math.max(0, Math.abs(tcy) - tR.height / 2));
        if (nearest < cen.width / 2 - 0.3) overlaps.push(keys[i] + '-center');
      }
      const tickR = ticks ? ticks.getBoundingClientRect() : null;
      const tickCenterOk = !!tickR && Math.abs((tickR.left + tickR.width / 2) - cx) < 0.6 && Math.abs((tickR.top + tickR.height / 2) - cy) < 0.6 && Math.abs(ticks.offsetWidth - (side - 6)) <= 1.5 && Math.abs(ticks.offsetHeight - (side - 6)) <= 1.5;
      rec.overlaps = overlaps; rec.tickCenterOk = tickCenterOk;
      rec.ok = dialOk && tickCenterOk && overlaps.length === 0 && rec.labels.every(l => l.upright && l.inside && Math.abs(l.dx) <= 1.2 && Math.abs(l.dy) <= 1.2);
      out.headings.push(rec);
      if (!rec.ok) out.issues.push(rec);
    }
    d.heading = orig; await wait(230);
    out.ok = out.ticksInsideDial && out.headings.every(x => x.ok);
    return out;
  })()`);
  console.log('COMPASS_RTL', JSON.stringify(compassRtl, null, 2));

  /* ---------------- Hero accuracy at fixed times (Dhaka) ---------------- */
  const hero = await page.evaluate(`(async () => {
    const d = ${D};
    d.settingsOpen = false; d.locationOpen = false; d.onboardOpen = false;
    d.setLanguage('en');
    d.applyLocation({ name: 'Dhaka', region: 'Dhaka Division', country: 'Bangladesh', lat: 23.8103, lng: 90.4125, timezone: 'Asia/Dhaka', source: 'search' });
    d.settings.method = 'Karachi'; d.methodCustomized = false; d.settings.hour12 = true; d.settings.showSeconds = false;
    d.tab = 'today';
    d.stopClock(); d.recalculate();
    const out = {};
    const tick = () => new Promise(r => setTimeout(r, 60));
    const at = async (label, iso) => {
      d.now = new Date(iso); d.recalculate(); await tick();
      const h = d.hero, cs = d.currentSalah, no = d.nextObligatory;
      const bar = document.querySelector('.hero [role=progressbar]');
      const liveEl = document.querySelector('#panel-today .timetable-row.is-live');
      const liveProg = liveEl ? liveEl.querySelector('.timetable-progress') : null;
      out[label] = {
        now: d.now.toISOString(),
        currentPrayer: d.currentPrayer ? { key: d.currentPrayer.key, start: d.currentPrayer.startTime, end: d.currentPrayer.endTime, endName: d.currentPrayer.endName } : null,
        currentSalah: cs ? { key: cs.key, startTime: cs.startTime, endTime: cs.endTime, startDay: cs.startDay, endDay: cs.endDay, startDayLabel: cs.startDayLabel, endDayLabel: cs.endDayLabel, startLabel: cs.startLabel, endLabel: cs.endLabel, progress: Math.round(cs.progress), remaining: cs.remaining, countdown: cs.countdown, state: 'ok' } : null,
        nextObligatory: no ? { key: no.key, name: no.name, day: no.day, dayLabel: no.dayLabel, time: no.time, tomorrow: no.tomorrow } : null,
        hero: { mode: h.mode, gap: !!h.gap, name: h.name, label: h.label, countdown: h.countdown, progress: Math.round(h.progress), nextLabel: h.nextLabel, gapText: h.gapText || '', beginsLabel: h.beginsLabel || '', aria: h.aria },
        vars: { heroProgress: d.heroProgress, heroCountdown: d.heroCountdown },
        dom: {
          heading: document.querySelector('#next-prayer-heading').textContent.trim(),
          countdown: document.querySelector('.hero .mono.mt-1').textContent.trim(),
          nowPill: document.querySelector('.hero-pill-now').textContent.replace(/\\s+/g, ' ').trim(),
          nextPill: (document.querySelector('.hero-pill-next') || {}).textContent.replace(/\\s+/g, ' ').trim(),
          live: liveEl ? { key: liveEl.getAttribute('data-key'), anim: getComputedStyle(liveEl.querySelector('td')).animationName, nextAnim: (() => { const n = document.querySelector('#panel-today .timetable-row.is-next:not(.is-live) td'); return n ? getComputedStyle(n).animationName : ''; })(), progress: liveProg ? liveProg.getAttribute('aria-valuenow') : null } : null,
          label: (document.querySelector('.hero .hero-pill-now .hero-pill-label') || {}).textContent.trim(),
          name: document.querySelector('.hero [role=progressbar]').getAttribute('aria-label'),
          barNow: bar.getAttribute('aria-valuenow'),
          lines: [...document.querySelectorAll('.hero p')].map(p => p.textContent.replace(/\\\\s+/g, ' ').trim()).filter(Boolean)
        }
      };
    };
    const t = d.dayTimes;
    await at('at0030', '2026-12-19T18:30:00Z');       // 00:30 local Dec 20 -> yesterday Isha -> today Fajr
    await at('at0530', '2026-12-19T23:30:00Z');       // 05:30 local -> Fajr -> Sunrise
    await at('atSunrise', new Date(t.sunrise.getTime() + 60000).toISOString()); // gap after sunrise -> active Sunrise
    await at('atDuha', new Date(t.sunrise.getTime() + 2 * 3600000).toISOString()); // Duha window -> active Duha/Ishraq
    await at('atDhuhr', new Date(t.dhuhr.getTime()).toISOString());             // exact Dhuhr start
    await at('at1811', '2026-12-20T12:11:00Z');       // 18:11 local -> Maghrib -> Isha
    await at('at2300', '2026-12-20T17:00:00Z');       // 23:00 local -> Isha -> tomorrow Fajr
    await at('at0500', '2026-12-20T23:00:00Z');       // 05:00 next day -> yesterday Isha -> today Fajr
    d.now = new Date(); d.recalculate(); d.startClock();
    return out;
  })()`);
  console.log('HERO', JSON.stringify(hero, null, 2));

  /* ---------------- Screenshots: Arabic RTL desktop/mobile ---------------- */
  await page.send('Emulation.clearDeviceMetricsOverride');
  await page.evaluate(`(async () => { const d = ${D}; d.setLanguage('ar'); d.setCountry('SA'); d.settingsOpen = false; d.locationOpen = false; d.tab = 'today'; await new Promise(r => setTimeout(r, 500)); })()`);
  await sleep(500);
  await shot(page, 'ar-desktop.png');

  await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await sleep(450);
  await shot(page, 'ar-mobile.png');
  await page.evaluate(`(async () => { const d = ${D}; d.tab = '30days'; await new Promise(r => setTimeout(r, 250)); })()`);
  await shot(page, 'ar-mobile-30days.png');

  /* ---------------- Light theme screenshots (English, desktop/mobile) ---------------- */
  await page.send('Emulation.clearDeviceMetricsOverride');
  await page.evaluate(`(async () => {
    const d = ${D};
    d.setLanguage('en');
    if (!d.isLight) d.toggleTheme();
    d.tab = 'today'; d.settingsOpen = false; d.locationOpen = false;
    await new Promise(r => setTimeout(r, 450));
  })()`);
  await sleep(400);
  const lightTheme = await page.evaluate(`(() => {
    const d = ${D};
    const hero = document.querySelector('.hero');
    const chip = document.querySelector('.today-chip.is-current');
    const live = document.querySelector('.timetable-row.is-live');
    const liveEl = live ? live.querySelector('.timetable-progress span') : null;
    return {
      isLight: d.isLight, htmlClass: document.documentElement.classList.contains('light'),
      meta: document.getElementById('theme-color-meta').content,
      bodyBg: getComputedStyle(document.body).backgroundColor, bodyColor: getComputedStyle(document.body).color,
      cardBg: getComputedStyle(document.querySelector('.card')).backgroundColor,
      chipBg: chip ? getComputedStyle(chip).backgroundColor : null,
      liveAnim: live ? getComputedStyle(live.querySelector('td')).animationName : '',
      liveBorder: live ? getComputedStyle(live.querySelector('td')).borderTopColor : '',
      liveBarBg: liveEl ? getComputedStyle(liveEl).backgroundImage : '',
      moonDecor: hero.querySelectorAll('.pointer-events-none').length,
      tabsBelowHero: (() => { const tl = document.querySelector('[role=tablist]'); return !!(tl && tl.closest('section[aria-labelledby="today-heading"]') && !hero.contains(tl)); })()
    };
  })()`);
  console.log('LIGHT_THEME', JSON.stringify(lightTheme, null, 2));
  await shot(page, 'light-desktop.png');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await sleep(400);
  await shot(page, 'light-mobile.png');
  await page.evaluate(`(async () => { const d = ${D}; if (d.isLight) d.toggleTheme(); await new Promise(r => setTimeout(r, 150)); })()`);

  console.log('ERRORS', JSON.stringify(errors));
  page.ws.close(); try { stopChrome(chrome); } catch (_) {}
  setTimeout(() => process.exit(0), 300);
})().catch(e => { console.error(e); try { stopChrome(chrome); } catch (_) {} setTimeout(() => process.exit(1), 300); });
