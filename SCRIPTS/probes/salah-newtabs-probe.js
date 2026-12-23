/* Probe new 5 Prayers / Other / 30 days tabs + screenshots */
const { spawn } = require('child_process');
const fs = require('fs'); const path = require('path');
const { CHROME, APP_URL: URL_APP, SCREENSHOTS, profileDir, stopChrome } = require('../lib/paths');
const PORT = 9351;
const OUT = path.join(SCREENSHOTS, 'probe'); fs.mkdirSync(OUT, { recursive: true });
const profile = profileDir('probe-tabs');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const D = `Alpine.$data(document.querySelector('[x-data]'))`;
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--window-size=1280,1000', 'about:blank'], { stdio: 'ignore' });
async function connect(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const p = new Map();
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && p.has(m.id)) { const q = p.get(m.id); p.delete(m.id); m.error ? q.reject(new Error(JSON.stringify(m.error))) : q.resolve(m.result); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const mid = ++id; p.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params })); setTimeout(() => { if (p.has(mid)) { p.delete(mid); reject(new Error('CDP timeout: ' + method)); } }, 15000); });
  const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 900)); return r.result.value; };
  await send('Runtime.enable'); await send('Page.enable'); return { send, evaluate, ws };
}
(async () => {
  for (let i = 0; i < 100; i++) { try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); if (r.ok) break; } catch (e) {} await sleep(200); }
  const t = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(URL_APP), { method: 'PUT' })).json();
  const page = await connect(t);
  const errs = [];
  await page.send('Runtime.enable');
  for (let i = 0; i < 200; i++) { try { const ok = await page.evaluate(`(() => { const el = document.querySelector('[x-data]'); if (!el || !window.Alpine || !window.adhan) return false; const d = Alpine.$data(el); return !!d && !d.booting && !!d.dayTimes && d.location.source !== 'default'; })()`); if (ok) break; } catch (e) {} await sleep(150); }
  console.log('ready');
  const data = await page.evaluate(`(async () => {
    const d = ${D};
    d.applyLocation({ name: 'Dhaka', region: 'Dhaka Division', country: 'Bangladesh', lat: 23.8103, lng: 90.4125, timezone: 'Asia/Dhaka', source: 'search' });
    d.notice = ''; d.error = ''; d.storageWarning = false;
    await document.fonts.ready;
    await new Promise(r => setTimeout(r, 200));
    const live = {
      tab: d.tab, tabButtons: [...document.querySelectorAll('[role=tab]')].map(b => ({ t: b.textContent.trim(), active: b.classList.contains('is-active'), sel: b.getAttribute('aria-selected') })),
      five: JSON.parse(JSON.stringify(d.fivePrayers.map(p => ({ key: p.key, name: p.name, start: p.startTime, end: p.endTime, isNext: p.isNext, isCurrent: p.isCurrent, passed: p.passed, ref: p.startRef + ' -> ' + p.endRef })))),
      other: JSON.parse(JSON.stringify(d.otherTimes.map(o => ({ key: o.key, name: o.name, start: o.startTime, end: o.endTime, isNow: o.isNow, isNext: o.isNext, sref: o.startRef, eref: o.endRef, note: o.note })))),
      day: ['fajr','sunrise','dhuhr','asr','maghrib','isha'].reduce((a,k) => { a[k] = d.formatTime(d.dayTimes[k]); return a; }, {}),
      tmFajr: d.formatTime(d.tomorrowTimes.fajr), sunnahMid: d.formatTime(d.sunnah.middleOfTheNight), lastThird: d.formatTime(d.sunnah.lastThirdOfTheNight),
      row0: JSON.parse(JSON.stringify(d.thirtyDays[0])), row1: JSON.parse(JSON.stringify(d.thirtyDays[1]))
    };
    // deterministic: 6:11 PM Dhaka Dec 20 2026 = 12:11 UTC
    d.stopClock();
    d.now = new Date('2026-12-20T12:11:00Z'); d.recalculate(); d.tab = 'five';
    await new Promise(r => setTimeout(r, 120));
    const at611 = {
      five: JSON.parse(JSON.stringify(d.fivePrayers.map(p => ({ k: p.key, s: p.startTime, e: p.endTime, next: p.isNext, cur: p.isCurrent, passed: p.passed })))),
      other: JSON.parse(JSON.stringify(d.otherTimes.map(o => ({ k: o.key, s: o.startTime, e: o.endTime, now: o.isNow, next: o.isNext })))),
      domCards: [...document.querySelectorAll('#panel-five .prayer-card')].filter(e => e.offsetParent !== null).map(c => ({ name: c.querySelector('.prayer-name').textContent.trim(), times: [...c.querySelectorAll('.window-time')].map(x => x.textContent.trim()), ref: c.querySelector('.window-ref').textContent.trim(), cls: c.className })),
      otherCards: [...document.querySelectorAll('#panel-other .extra-card')].length
    };
    d.tab = 'other'; await new Promise(r => setTimeout(r, 120));
    at611.otherDom = [...document.querySelectorAll('#panel-other .extra-card')].filter(e => e.offsetParent !== null).map(c => ({ name: c.querySelector('.prayer-name').textContent.trim(), boxes: [...c.querySelectorAll('.time-box')].map(b => b.textContent.replace(/\\s+/g, ' ').trim()), note: c.querySelector('.other-note').textContent.trim(), cls: c.className }));
    d.tab = '30days'; await new Promise(r => setTimeout(r, 120));
    at611.tableHead = [...document.querySelectorAll('.times-days thead th')].map(t => t.textContent.replace(/\\s+/g, ' ').trim());
    at611.tableRow0 = [...document.querySelectorAll('.times-days tbody tr')[0].querySelectorAll('td')].map(t => t.textContent.replace(/\\s+/g, ' ').trim());
    at611.tableRow1 = [...document.querySelectorAll('.times-days tbody tr')[1].querySelectorAll('td')].map(t => t.textContent.replace(/\\s+/g, ' ').trim());
    // Ramadan check: 2027-02-15 12:00 Dhaka
    d.now = new Date('2027-02-15T06:00:00Z'); d.recalculate();
    at611.ramadanOther = d.otherTimes.map(o => o.key);
    at611.ramadanIsRamadan = d.isRamadan;
    // restore live clock
    d.now = new Date(); d.recalculate(); d.startClock(); d.tab = 'five';
    return { live, at611 };
  })()`);
  console.log(JSON.stringify(data, null, 2));

  const cases = [[320, 760, true, false], [320, 760, true, true], [390, 844, true, false], [390, 844, true, true], [768, 950, false, true], [1280, 950, false, false]];
  for (const [W, H, mobile, sec] of cases) {
    await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile, screenWidth: W, screenHeight: H });
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 5 });
    await sleep(220);
    for (const tab of ['five', 'other', '30days']) {
      const m = await page.evaluate(`(async () => {
        const d = ${D};
        document.documentElement.style.scrollBehavior = 'auto';
        d.settings.showSeconds = ${sec}; d.recalculate(); d.tab = '${tab}';
        await new Promise(r => setTimeout(r, 180));
        const sec = document.querySelector('#today-heading').closest('section');
        const top = sec.getBoundingClientRect().top + window.scrollY;
        window.scrollTo(0, Math.max(0, top - 76));
        await new Promise(r => setTimeout(r, 140));
        const vw = window.innerWidth;
        const vis = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
        const clipped = el => { let p = el.parentElement; while (p && p !== document.body) { const cs = getComputedStyle(p); if (['hidden','auto','scroll'].includes(cs.overflowX)) return p.classList.contains('table-wrap'); p = p.parentElement; } return false; };
        const bad = [];
        for (const el of document.querySelectorAll('#panel-five *, #panel-other *, #panel-other, #panel-five')) {
          if (!vis(el) || clipped(el)) continue;
          const r = el.getBoundingClientRect();
          if (r.right > vw + 0.8 || r.left < -0.8) bad.push({ cls: String(el.className).slice(0, 50), t: (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 30), l: Math.round(r.left), r: Math.round(r.right) });
        }
        const cardInfo = [...document.querySelectorAll('#panel-five .prayer-card, #panel-other .extra-card')].filter(vis).map(c => {
          const cr = c.getBoundingClientRect(); const out = [];
          for (const el of c.querySelectorAll('.prayer-name, .prayer-arabic, .window-label, .window-time, .window-ref, .window-sub, .other-note, .badge-now, .badge-next')) {
            if (!vis(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.right > cr.right + 0.6 || r.left < cr.left - 0.6) out.push({ t: el.textContent.trim().slice(0, 24), l: Math.round(r.left), r: Math.round(r.right), cl: Math.round(cr.left), cr: Math.round(cr.right) });
          }
          const wr = [...c.querySelectorAll('.window-row, .time-box')].filter(vis).map(r => { const b = r.getBoundingClientRect(); return Math.round(b.width); });
          return { name: c.querySelector('.prayer-name').textContent.trim(), w: Math.round(cr.width), h: Math.round(cr.height), out, boxes: wr };
        });
        const panels = { five: document.getElementById('panel-five').offsetParent !== null, other: document.getElementById('panel-other').offsetParent !== null, days: document.getElementById('panel-30days').offsetParent !== null };
        const tabs = [...document.querySelectorAll('[role=tab]')].map(b => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), l: Math.round(r.left), r: Math.round(r.right), h: Math.round(r.height) }; });
        return { docOverflow: document.documentElement.scrollWidth > vw + 0.5, pageOverflow: document.body.scrollWidth > vw + 0.5, panels, tabs, bad: bad.slice(0, 6), cardInfo, scrollY: Math.round(window.scrollY) };
      })()`);
      console.log('W=' + W, 'sec=' + sec, tab, JSON.stringify({ ov: m.docOverflow || m.pageOverflow, panels: m.panels, tabs: m.tabs.map(x => x.t + ':' + (x.r - x.l) + 'x' + x.h).join(', '), bad: m.bad, cards: m.cardInfo.map(c => ({ n: c.name, w: c.w, h: c.h, boxes: c.boxes, out: c.out.length ? c.out : undefined })) }));
      const shot = await page.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(OUT, `w${W}-${sec ? 'sec' : 'nosec'}-${tab}.png`), Buffer.from(shot.data, 'base64'));
    }
  }
  page.ws.close(); try { stopChrome(chrome); } catch (e) {}
  setTimeout(() => process.exit(0), 300);
})().catch(e => { console.error(e); try { stopChrome(chrome); } catch (_) {} setTimeout(() => process.exit(1), 300); });
