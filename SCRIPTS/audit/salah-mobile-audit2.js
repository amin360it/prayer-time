/* Responsive audit v2 (5 Prayers / Other / 30 days tabs) for prayer-time app (headless Chrome CDP) */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { CHROME, APP_URL: URL_APP, SCREENSHOTS, profileDir, stopChrome } = require('../lib/paths');

const PORT = 9348;
const OUT = path.join(SCREENSHOTS, 'audit');
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) { if (f.endsWith('.png')) fs.unlinkSync(path.join(OUT, f)); }
const profile = profileDir('audit');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const D = `Alpine.$data(document.querySelector('[x-data]'))`;
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--window-size=1280,1000', 'about:blank'], { stdio: 'ignore' });

let failures = 0;
let passes = 0;
function check(name, cond, extra) {
  if (cond) { passes++; console.log('  PASS ' + name); }
  else { failures++; console.log('  FAIL ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); }
}

async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const errors = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push('EXCEPTION ' + ((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text));
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('CONSOLE ' + m.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 300));
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const mid = ++id; pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params })); });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails).slice(0, 700));
    return r.result.value;
  };
  await send('Runtime.enable'); await send('Page.enable');
  return { send, evaluate, errors, ws };
}

async function screenshot(page, filename, opts = {}) {
  const params = { format: 'png' };
  if (opts.full) {
    const lm = await page.send('Page.getLayoutMetrics');
    const cs = lm.cssContentSize;
    params.captureBeyondViewport = true;
    params.clip = { x: 0, y: 0, width: cs.width, height: Math.min(cs.height, 6000), scale: 1 };
  }
  const r = await page.send('Page.captureScreenshot', params);
  fs.writeFileSync(path.join(OUT, filename), Buffer.from(r.data, 'base64'));
}

async function setViewport(page, width, height, mobile) {
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile, screenWidth: width, screenHeight: height });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 5 });
  await page.send('Emulation.setEmitTouchEventsForMouse', { enabled: mobile, configuration: 'mobile' });
  await sleep(260);
}

/* ---------------- Five Prayers / Other panel audit ---------------- */
const AUDIT_TAB = (sec, tab) => `(async () => {
  const d = ${D};
  d.settings.showSeconds = ${sec};
  if (typeof d.recalculate === 'function') d.recalculate();
  d.tab = '${tab}'; d.settingsOpen = false; d.locationOpen = false; d.notice = ''; d.error = ''; d.storageWarning = false;
  window.scrollTo(0, 0);
  await new Promise(r => setTimeout(r, 220));
  const vw = window.innerWidth, vh = window.innerHeight;
  const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const clipped = (el) => { let p = el.parentElement; while (p && p !== document.body && p !== document.documentElement) { const cs = getComputedStyle(p); if (['hidden','auto','scroll','clip'].includes(cs.overflowX)) return true; p = p.parentElement; } return false; };
  const rounded = (n) => Math.round(n * 10) / 10;
  const desc = (el) => { const r = el.getBoundingClientRect(); return { tag: el.tagName.toLowerCase(), cls: String(el.className.baseVal !== undefined ? el.className.baseVal : el.className).slice(0, 80), text: (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 42), left: rounded(r.left), right: rounded(r.right), top: rounded(r.top), bottom: rounded(r.bottom), width: rounded(r.width), height: rounded(r.height) }; };
  const contains = (outer, inner, pad = 0.8) => inner.left >= outer.left - pad && inner.right <= outer.right + pad && inner.top >= outer.top - pad && inner.bottom <= outer.bottom + pad;
  const intersects = (a, b) => !(a.right <= b.left + 0.5 || a.left >= b.right - 0.5 || a.bottom <= b.top + 0.5 || a.top >= b.bottom - 0.5);
  const boxOf = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };

  const badOverflow = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('.arabesque')) continue;
    if (!vis(el) || clipped(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > vw + 0.8 || r.left < -0.8) badOverflow.push(desc(el));
  }

  const header = document.querySelector('header');
  const brand = header.querySelector('a'); const brandText = header.querySelector('.brand-text');
  const chip = header.querySelector('.location-chip'); const chipName = chip.querySelector('.font-medium');
  const iconBtns = [...header.querySelectorAll('.icon-btn')];
  const br = brand.getBoundingClientRect(), cr = chip.getBoundingClientRect();
  const hdr = {
    brandRight: rounded(br.right), chipLeft: rounded(cr.left), chipW: rounded(cr.width),
    chipNameClient: chipName.clientWidth, chipNameScroll: chipName.scrollWidth, brandTextDisplay: getComputedStyle(brandText).display,
    icons: iconBtns.map(b => { const r = b.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); }),
    overlap: br.right > cr.left + 0.6, rightMost: Math.max(br.right, cr.right, ...iconBtns.map(b => b.getBoundingClientRect().right)),
    coarse: matchMedia('(pointer: coarse)').matches, chipText: chip.textContent.replace(/\\s+/g, ' ').trim()
  };

  const panels = { five: vis(document.getElementById('panel-five')), other: vis(document.getElementById('panel-other')), days: vis(document.getElementById('panel-30days')) };
  const tabEls = [...document.querySelectorAll('[role=tab]')];
  const tabs = tabEls.map(t => { const r = t.getBoundingClientRect(); return { id: t.id, text: t.textContent.trim(), left: rounded(r.left), right: rounded(r.right), top: rounded(r.top), bottom: rounded(r.bottom), w: Math.round(r.width), h: Math.round(r.height), selected: t.getAttribute('aria-selected'), active: t.classList.contains('is-active'), controls: t.getAttribute('aria-controls') }; });
  const activeEl = tabEls.find(t => t.classList.contains('is-active'));
  const basedOnEl = document.getElementById('based-on-bar');
  const basedOn = { visible: vis(basedOnEl), text: basedOnEl ? basedOnEl.textContent.replace(/\\s+/g, ' ').trim() : '', hasChange: !!(basedOnEl && [...basedOnEl.querySelectorAll('button')].find(b => b.textContent.trim() === 'Change' && vis(b))), rect: basedOnEl ? desc(basedOnEl) : null };

  const five = [];
  if (panels.five) {
    for (const c of [...document.querySelectorAll('#panel-five .prayer-card')].filter(vis)) {
      const cs = getComputedStyle(c); const r = c.getBoundingClientRect();
      const pad = { left: r.left + parseFloat(cs.paddingLeft), right: r.right - parseFloat(cs.paddingRight), top: r.top + parseFloat(cs.paddingTop), bottom: r.bottom - parseFloat(cs.paddingBottom) };
      const nameEl = c.querySelector('.prayer-name'); const arEl = c.querySelector('.prayer-arabic'); const refEl = c.querySelector('.window-ref'); const iconEl = c.querySelector('.icon-tile');
      const rows = [...c.querySelectorAll('.window-row')].map(row => {
        const rr = row.getBoundingClientRect(); const rc = getComputedStyle(row); const label = row.querySelector('.window-label'); const timeEl = row.querySelector('.window-time');
        const lr = label.getBoundingClientRect(), tr = timeEl.getBoundingClientRect(), tcs = getComputedStyle(timeEl);
        const lineH = parseFloat(tcs.lineHeight) || parseFloat(tcs.fontSize) * 1.5;
        return {
          label: label.textContent.trim(), time: timeEl.textContent.trim(),
          innerOk: lr.left >= rr.left + parseFloat(rc.paddingLeft) - 0.8 && tr.right <= rr.right - parseFloat(rc.paddingRight) + 0.8 && lr.top >= rr.top - 0.8 && tr.bottom <= rr.bottom + 0.8,
          timeNowrap: tcs.whiteSpace === 'nowrap', timeLines: Math.round(tr.height / lineH), timeW: rounded(tr.width), rowW: rounded(rr.width),
          overlap: intersects(lr, tr), rowInside: rr.left >= pad.left - 0.8 && rr.right <= pad.right + 0.8,
          labelLeft: rounded(lr.left - rr.left)
        };
      });
      const stray = [];
      for (const el of c.querySelectorAll('*')) {
        if (!vis(el)) continue; const er = el.getBoundingClientRect();
        if (er.left < r.left - 0.8 || er.right > r.right + 0.8) stray.push(desc(el));
      }
      const badge = [...c.querySelectorAll('.badge-next, .badge-now, .svg-14')].find(vis);
      five.push({
        name: nameEl.textContent.trim(), arabic: arEl.textContent.trim(), ref: refEl.textContent.trim(), rows,
        w: rounded(r.width), h: rounded(r.height), nameInside: contains(pad, boxOf(nameEl)), arabicInside: contains(pad, boxOf(arEl)),
        refInside: contains(pad, boxOf(refEl)), refOverflow: refEl.scrollWidth > refEl.clientWidth + 1,
        iconInside: contains(pad, boxOf(iconEl)),
        badge: badge ? { cls: String(badge.className.baseVal !== undefined ? badge.className.baseVal : badge.className), inside: contains(pad, boxOf(badge)) } : null,
        cls: c.className, stray, rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom }
      });
    }
  }
  let fivePairOverlap = null;
  for (let i = 0; i < five.length; i++) for (let j = i + 1; j < five.length; j++) if (intersects(five[i].rect, five[j].rect)) fivePairOverlap = five[i].name + '~' + five[j].name;
  const fiveGrid = document.querySelector('#panel-five .five-grid');
  const fiveCols = fiveGrid && vis(fiveGrid) ? getComputedStyle(fiveGrid).gridTemplateColumns.split(' ').filter(Boolean).length : 0;
  const fiveNote = panels.five ? [...document.querySelectorAll('#panel-five > p')].filter(vis).map(p => p.textContent.trim()) : [];

  const other = [];
  if (panels.other) {
    for (const c of [...document.querySelectorAll('#panel-other .extra-card')].filter(vis)) {
      const cs = getComputedStyle(c); const r = c.getBoundingClientRect();
      const pad = { left: r.left + parseFloat(cs.paddingLeft), right: r.right - parseFloat(cs.paddingRight), top: r.top + parseFloat(cs.paddingTop), bottom: r.bottom - parseFloat(cs.paddingBottom) };
      const iconEl = c.querySelector('.icon-tile'); const nameEl = c.querySelector('.prayer-name'); const arEl = c.querySelector('.prayer-arabic'); const noteEl = c.querySelector('.other-note');
      const ir = iconEl.getBoundingClientRect(), noteR = noteEl.getBoundingClientRect();
      const textCol = nameEl.parentElement.getBoundingClientRect();
      const boxes = [...c.querySelectorAll('.time-box')].map(b => {
        const br2 = b.getBoundingClientRect(); const bcs = getComputedStyle(b);
        const label = b.querySelector('.window-label'), timeEl = b.querySelector('.window-time'), subEl = b.querySelector('.window-sub');
        const lr = label.getBoundingClientRect(), tr = timeEl.getBoundingClientRect(), sr = subEl.getBoundingClientRect(), tcs = getComputedStyle(timeEl);
        const lineH = parseFloat(tcs.lineHeight) || parseFloat(tcs.fontSize) * 1.5;
        const innerL = br2.left + parseFloat(bcs.paddingLeft), innerR = br2.right - parseFloat(bcs.paddingRight), innerT = br2.top + parseFloat(bcs.paddingTop), innerB = br2.bottom - parseFloat(bcs.paddingBottom);
        return {
          label: label.textContent.trim(), time: timeEl.textContent.trim(), sub: subEl.textContent.trim(),
          inside: lr.left >= innerL - 0.8 && lr.top >= innerT - 0.8 && tr.left >= innerL - 0.8 && tr.right <= innerR + 0.8 && tr.top >= innerT - 0.8 && tr.bottom <= innerB + 0.8 && sr.left >= innerL - 0.8 && sr.right <= innerR + 0.8 && sr.bottom <= innerB + 0.8,
          timeNowrap: tcs.whiteSpace === 'nowrap', timeLines: Math.round(tr.height / lineH),
          timeW: rounded(tr.width), innerW: rounded(innerR - innerL), timeFits: tr.width <= (innerR - innerL) + 0.8,
          subOverflow: subEl.scrollWidth > subEl.clientWidth + 1 || sr.right > innerR + 0.8,
          w: rounded(br2.width), h: rounded(br2.height)
        };
      });
      const header = c.querySelector('.extra-card-header'); const hr = header.getBoundingClientRect();
      const badgeEl = [...c.querySelectorAll('.badge-now, .badge-next')].find(vis);
      const stray = [];
      for (const el of c.querySelectorAll('*')) { if (!vis(el)) continue; const er = el.getBoundingClientRect(); if (er.left < r.left - 0.8 || er.right > r.right + 0.8) stray.push(desc(el)); }
      other.push({
        name: nameEl.textContent.trim(), arabic: arEl.textContent.trim(), note: noteEl.textContent.trim(), boxes, w: rounded(r.width), h: rounded(r.height), cls: c.className, stray,
        iconTextOverlap: intersects(ir, textCol) && textCol.left < ir.right - 0.5,
        nameInside: contains(pad, boxOf(nameEl)) && contains(pad, boxOf(arEl)), noteInside: contains(pad, noteR), noteOverflow: noteEl.scrollWidth > noteEl.clientWidth + 1,
        headerInside: hr.right <= pad.right + 0.8 && hr.left >= pad.left - 0.8,
        badge: badgeEl ? { text: badgeEl.textContent.trim(), inside: contains(pad, boxOf(badgeEl)), overlapText: intersects(boxOf(badgeEl), textCol) } : null,
        boxesEqual: boxes.length === 2 && Math.abs(boxes[0].w - boxes[1].w) <= 1,
        rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom }
      });
    }
  }
  let otherPairOverlap = null;
  for (let i = 0; i < other.length; i++) for (let j = i + 1; j < other.length; j++) if (intersects(other[i].rect, other[j].rect)) otherPairOverlap = other[i].name + '~' + other[j].name;
  const otherGrid = document.querySelector('#panel-other .other-grid');
  const otherCols = otherGrid && vis(otherGrid) ? getComputedStyle(otherGrid).gridTemplateColumns.split(' ').filter(Boolean).length : 0;
  const otherNote = panels.other ? [...document.querySelectorAll('#panel-other > p')].filter(vis).map(p => p.textContent.trim()) : [];
  const timeBoxesVisible = [...document.querySelectorAll('#panel-other .time-box')].filter(vis).length;

  const heroEl = document.querySelector('.hero');
  const heroTl = document.querySelector('section[aria-labelledby="today-heading"] [role=tablist]');
  const heroH1 = document.getElementById('next-prayer-heading');
  const heroStrip = document.getElementById('hero-times-strip');
  const stripChips = heroStrip ? [...heroStrip.querySelectorAll('.today-chip')] : [];
  const stripR = heroStrip ? heroStrip.getBoundingClientRect() : null;
  const heroR = heroEl ? heroEl.getBoundingClientRect() : null;
  const heroExpected = (() => {
    const om = Object.create(null);
    d.otherTimes.forEach(o => { om[o.key] = o; });
    const pm = Object.create(null);
    d.fivePrayers.forEach(p => { pm[p.key] = p; });
    const order = ['imsak', 'fajr', 'sunrise', 'duha', 'dhuhr', 'asr', 'maghrib', 'isha', 'night', 'witr'];
    if (om.tarawih) order.push('tarawih');
    order.push('tahajjud');
    const next = d.hero && d.hero.next;
    return order.map(key => {
      if (pm[key]) {
        const p = pm[key];
        return { name: p.name, cur: !!p.isCurrent, next: !!(next && next.key === key && !p.passed && !p.isCurrent) };
      }
      const o = om[key];
      return o ? { name: o.name, cur: !!o.isNow, next: !!o.isNext } : null;
    }).filter(Boolean);
  })();
  const hero = {
    inHero: !!(heroEl && heroTl && heroEl.contains(heroTl)),
    belowHero: !!(heroTl && heroEl && (heroEl.compareDocumentPosition(heroTl) & Node.DOCUMENT_POSITION_FOLLOWING) && heroTl.closest('section[aria-labelledby="today-heading"]')),
    tabsText: heroTl ? [...heroTl.querySelectorAll('[role=tab]')].map(t => t.textContent.trim()).join('|') : '',
    stripAtTop: !!(heroStrip && heroH1 && (heroStrip.compareDocumentPosition(heroH1) & Node.DOCUMENT_POSITION_FOLLOWING)),
    decorCount: heroEl ? heroEl.querySelectorAll('.pointer-events-none').length : 0,
    stripVisible: vis(heroStrip),
    stripFit: !!(stripR && heroR && stripR.left >= heroR.left - 0.8 && stripR.right <= heroR.right + 0.8),
    stripScrolls: !!heroStrip && heroStrip.scrollWidth > heroStrip.clientWidth + 1,
    singleStrip: !!heroEl && heroEl.querySelectorAll('.hero-strip').length === 1 && !document.getElementById('hero-other-strip') && !heroEl.querySelector('.today-strip, .other-strip'),
    chipH: stripChips.map(c => Math.round(c.getBoundingClientRect().height)),
    names: stripChips.map(c => c.querySelector('.today-chip-name').textContent.trim()),
    expNames: heroExpected.map(x => x.name),
    highlights: stripChips.map(c => ({ cur: c.classList.contains('is-current'), next: c.classList.contains('is-next') })),
    expCur: heroExpected.map(x => x.cur),
    expNext: heroExpected.map(x => x.next),
    badges: stripChips.map(c => { const b = c.querySelector('.chip-badge'); return b ? b.textContent.trim() : ''; }),
    expBadges: heroExpected.map(x => x.cur ? 'Now' : x.next ? 'Next' : '')
  };

  return {
    vw, vh, tab: '${tab}', sec: ${sec}, docWidth: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth, pageOverflow: document.documentElement.scrollWidth > vw + 0.5 || document.body.scrollWidth > vw + 0.5, badOverflow: badOverflow.slice(0, 6),
    hdr, panels, tabs, basedOn, activeTab: activeEl ? activeEl.textContent.trim() : '', selectedCount: tabs.filter(t => t.selected === 'true').length,
    five, fivePairOverlap, fiveCols, fiveNote,
    other, otherPairOverlap, otherCols, otherNote, timeBoxesVisible, hero
  };
})()`;

/* ---------------- 30-day table audit ---------------- */
const DAYS_PREP = (sec) => `(async () => {
  const d = ${D}; d.settings.showSeconds = ${sec}; if (typeof d.recalculate === 'function') d.recalculate(); d.tab = '30days';
  await new Promise(r => setTimeout(r, 200));
  window.scrollTo(0, 0);
  const wrap = document.querySelector('.times-days').parentElement; wrap.scrollLeft = 0;
  const card = document.querySelector('.times-days').closest('.card');
  window.scrollTo(0, Math.max(0, card.getBoundingClientRect().top + window.scrollY - 70));
  await new Promise(r => setTimeout(r, 80));
  return true;
})()`;
const DAYS_MEASURE = `(() => {
  const d = ${D};
  const wrap = document.querySelector('.times-days').parentElement; const table = document.querySelector('.times-days');
  const wr = wrap.getBoundingClientRect();
  const ths = [...table.querySelectorAll('thead th')]; const rows = [...table.querySelectorAll('tbody tr')];
  const firstRow = rows[0]; const tds = firstRow ? [...firstRow.querySelectorAll('td')] : [];
  const hint = [...document.querySelectorAll('p')].find(p => p.textContent.includes('Swipe the table sideways'));
  const basedOn = document.getElementById('based-on-bar');
  const startEndLabel = [...document.querySelectorAll('#panel-30days p')].find(p => p.textContent.includes('Start') && p.textContent.includes('end'));
  const rowIssues = [];
  let todayBadges = 0;
  rows.forEach((tr, ri) => {
    const cells = [...tr.querySelectorAll('td')];
    if (cells.length !== 6) { rowIssues.push({ ri, cells: cells.length }); return; }
    const badge = [...cells[0].querySelectorAll('span')].find(s => s.textContent.trim() === 'Today');
    if (badge && getComputedStyle(badge).display !== 'none') todayBadges++;
    for (let ci = 1; ci < 6; ci++) {
      const t = cells[ci].textContent.trim();
      if (!/ – /.test(t) || t.includes('—') || cells[ci].scrollWidth > cells[ci].clientWidth + 1 || cells[ci].getBoundingClientRect().width < 40) rowIssues.push({ ri, ci, t, sw: cells[ci].scrollWidth, cw: cells[ci].clientWidth });
    }
    if (cells[0].scrollWidth > cells[0].clientWidth + 1) rowIssues.push({ ri, ci: 0, date: cells[0].textContent.replace(/\\s+/g, ' ').trim() });
  });
  return {
    wrap: { left: wr.left, right: wr.right, width: wr.width, scrollWidth: wrap.scrollWidth, clientWidth: wrap.clientWidth, scrollLeft: wrap.scrollLeft },
    th0: ths[0].getBoundingClientRect().left, th1: ths[1].getBoundingClientRect().left, td0: tds[0].getBoundingClientRect().left, td1: tds[1].getBoundingClientRect().left,
    rowCount: rows.length, hintVisible: !!hint && hint.offsetParent !== null, vw: window.innerWidth, docWidth: document.documentElement.scrollWidth,
    pageOverflow: document.documentElement.scrollWidth > window.innerWidth + 0.5,
    th0Pos: getComputedStyle(ths[0]).position, td0Pos: getComputedStyle(tds[0]).position, tableW: table.getBoundingClientRect().width,
    heads: ths.map(t => t.textContent.replace(/\\s+/g, ' ').trim()),
    firstRow: tds.map(t => t.textContent.replace(/\\s+/g, ' ').trim()),
    lastRow: rows.length ? [...rows[rows.length - 1].querySelectorAll('td')].map(t => t.textContent.replace(/\\s+/g, ' ').trim()) : [],
    rowIssues: rowIssues.slice(0, 6), todayBadges,
    basedOnVisible: !!basedOn && basedOn.offsetParent !== null, basedOnText: basedOn ? basedOn.textContent.replace(/\\s+/g, ' ').trim() : '',
    startEndText: startEndLabel ? startEndLabel.textContent.replace(/\\s+/g, ' ').trim() : '',
    panels: { five: document.getElementById('panel-five').offsetParent !== null, other: document.getElementById('panel-other').offsetParent !== null, days: document.getElementById('panel-30days').offsetParent !== null },
    activeTab: (document.querySelector('[role=tab].is-active') || {}).textContent ? document.querySelector('[role=tab].is-active').textContent.trim() : '',
    sec: ${D}.settings.showSeconds
  };
})()`;

/* ---------------- Compass label / tick geometry audit ---------------- */
const COMPASS_AUDIT = `(async () => {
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
  const out = { ticksInsideDial: !!ticks && ticks.parentElement === dial, headings: [], issues: [] };
  for (const h of [0, 37, 90, 180, 243, 359]) {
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
})()`;

/* ---------------- Drawer audit ---------------- */
const DRAWER_AUDIT = `(async () => {
  const d = ${D}; window.scrollTo(0, 0); d.settingsOpen = true;
  // Allow the 300ms slide-in plus frame scheduling/a slow headless paint to finish.
  await new Promise(r => setTimeout(r, 750));
  const drawer = document.querySelector('.drawer'); const dr = drawer.getBoundingClientRect();
  const head = drawer.querySelector('.border-b'); const close = head.querySelector('button'); const closeR = close.getBoundingClientRect();
  const textBox = head.firstElementChild; const h2 = textBox.querySelector('h2'); const sub = textBox.querySelector('p');
  const subR = sub.getBoundingClientRect(), h2R = h2.getBoundingClientRect();
  const intersects = (a, b) => !(a.right <= b.left + 0.5 || a.left >= b.right - 0.5 || a.bottom <= b.top + 0.5 || a.top >= b.bottom - 0.5);
  const body = drawer.querySelector('.drawer-body');
  const over = [];
  for (const el of drawer.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && el.offsetParent !== null && (r.right > dr.right + 0.8 || r.left < dr.left - 0.8)) over.push({ tag: el.tagName, cls: String(el.className).slice(0, 60), text: (el.textContent || '').slice(0, 24), left: Math.round(r.left), right: Math.round(r.right) });
  }
  const inputs = [...drawer.querySelectorAll('input, select')].filter(e => e.offsetParent !== null);
  const footerBtn = [...drawer.querySelectorAll('button')].find(b => b.textContent.includes('Reset preferences'));
  const fr0 = footerBtn.getBoundingClientRect();
  body.scrollTop = body.scrollHeight;
  await new Promise(r => setTimeout(r, 80));
  const fr = footerBtn.getBoundingClientRect();
  const hit = document.elementFromPoint(fr.left + fr.width / 2, fr.top + fr.height / 2);
  const hitOk = hit === footerBtn || footerBtn.contains(hit);
  const hi = getComputedStyle(document.documentElement), bs = getComputedStyle(document.body);
  return {
    rect: { left: dr.left, right: dr.right, top: dr.top, bottom: dr.bottom, width: dr.width, height: dr.height }, vw: window.innerWidth, vh: window.innerHeight,
    overflows: over.slice(0, 6), bodyClientW: body.clientWidth, bodyScrollW: body.scrollWidth, bodyClientH: body.clientHeight, bodyScrollH: body.scrollHeight, bodyScrollTop: body.scrollTop,
    close: { w: Math.round(closeR.width), h: Math.round(closeR.height), left: Math.round(closeR.left), top: Math.round(closeR.top), bottom: Math.round(closeR.bottom) },
    headerOverlap: intersects(textBox.getBoundingClientRect(), closeR) || sub.scrollWidth > sub.clientWidth + 1 || subR.right > closeR.left + 0.5,
    titleSubOverlap: intersects(h2R, subR), subLines: Math.round(subR.height / (parseFloat(getComputedStyle(sub).lineHeight) || 16)),
    inputFonts: [...new Set(inputs.map(e => parseFloat(getComputedStyle(e).fontSize)))],
    resetBtn: { w: Math.round(fr.width), h: Math.round(fr.height), top: Math.round(fr.top), bottom: Math.round(fr.bottom), inViewport: fr.top >= 0 && fr.bottom <= window.innerHeight + 1, hitOk, scrollTopBefore: Math.round(fr0.top), scrollTopAfter: Math.round(fr.top) },
    modalOpenClass: document.documentElement.classList.contains('modal-open'), bodyOverflow: bs.overflow, htmlOverflow: hi.overflow,
    coarse: matchMedia('(pointer: coarse)').matches
  };
})()`;

/* ---------------- Modal audit ---------------- */
const MODAL_AUDIT = `(async () => {
  const d = ${D}; d.settingsOpen = false; await new Promise(r => setTimeout(r, 280));
  d.locationOpen = true; await new Promise(r => setTimeout(r, 380));
  const m = document.querySelector('.modal'); const r = m.getBoundingClientRect();
  const det = m.querySelector('details'); det.open = true;
  if (${'${inject}'}) {
    d.searchQuery = 'Kuala'; d.searched = true; d.searching = false; d.searchError = '';
    d.searchResults = [
      { key: 'a', name: 'Thiruvananthapuram', sub: 'Kerala, India', timezone: 'Asia/Kolkata', lat: 8.5241, lng: 76.9366 },
      { key: 'b', name: 'Kuala Lumpur', sub: 'Federal Territory of Kuala Lumpur, Malaysia', timezone: 'Asia/Kuala_Lumpur', lat: 3.139, lng: 101.6869 },
      { key: 'c', name: 'Bandar Seri Begawan', sub: 'Brunei-Muara District, Brunei', timezone: 'Asia/Brunei', lat: 4.9031, lng: 114.9398 }
    ];
  }
  await new Promise(r2 => setTimeout(r2, 220));
  const head = m.firstElementChild; const close = head.querySelector('button'); const closeR = close.getBoundingClientRect();
  const textBox = head.firstElementChild; const h2 = textBox.querySelector('h2'); const sub = textBox.querySelector('p');
  const subR = sub.getBoundingClientRect(), h2R = h2.getBoundingClientRect();
  const intersects = (a, b) => !(a.right <= b.left + 0.5 || a.left >= b.right - 0.5 || a.bottom <= b.top + 0.5 || a.top >= b.bottom - 0.5);
  const body = m.querySelector('.modal-body');
  const over = [];
  for (const el of m.querySelectorAll('*')) { const er = el.getBoundingClientRect(); if (er.width > 0 && er.height > 0 && el.offsetParent !== null && (er.right > r.right + 0.8 || er.left < r.left - 0.8)) over.push({ tag: el.tagName, cls: String(el.className).slice(0, 50), text: (el.textContent || '').slice(0, 24), right: Math.round(er.right), left: Math.round(er.left) }); }
  const inputs = [...m.querySelectorAll('input')].filter(e => e.offsetParent !== null);
  const buttons = [...m.querySelectorAll('button')].filter(e => e.offsetParent !== null && !e.closest('.result-btn')).map(e => { const br = e.getBoundingClientRect(); return { label: (e.getAttribute('aria-label') || e.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 26), w: Math.round(br.width), h: Math.round(br.height), right: Math.round(br.right) }; });
  const resultBtns = [...m.querySelectorAll('.result-btn')].filter(e => e.offsetParent !== null).map(e => { const br = e.getBoundingClientRect(); const tz = e.querySelector('.result-tz'); const nm = e.querySelector('.truncate'); return { w: Math.round(br.width), left: Math.round(br.left), right: Math.round(br.right), tzDisplay: tz ? getComputedStyle(tz).display : 'none', nameTrunc: nm ? nm.scrollWidth > nm.clientWidth + 1 : false }; });
  const beforeTop = body.scrollTop; body.scrollTop = body.scrollHeight; await new Promise(r3 => setTimeout(r3, 40)); const afterTop = body.scrollTop; const canScroll = body.scrollHeight > body.clientHeight + 1; body.scrollTop = 0;
  const hi = getComputedStyle(document.documentElement), bs = getComputedStyle(document.body);
  return {
    rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }, vw: window.innerWidth, vh: window.innerHeight,
    overflows: over.slice(0, 6), bodyClientW: body.clientWidth, bodyScrollW: body.scrollWidth, bodyClientH: body.clientHeight, bodyScrollH: body.scrollHeight, bodyOverflowY: getComputedStyle(body).overflowY, canScroll, scrollMoved: afterTop > beforeTop,
    close: { w: Math.round(closeR.width), h: Math.round(closeR.height), left: Math.round(closeR.left) },
    headerOverlap: intersects(textBox.getBoundingClientRect(), closeR) || sub.scrollWidth > sub.clientWidth + 1 || subR.right > closeR.left + 0.5,
    titleSubOverlap: intersects(h2R, subR), subLines: Math.round(subR.height / (parseFloat(getComputedStyle(sub).lineHeight) || 16)),
    inputFonts: [...new Set(inputs.map(e => parseFloat(getComputedStyle(e).fontSize)))], buttons, resultBtns, detailsOpen: det.open,
    currentSummary: m.textContent.includes('Thiruvananthapuram'), modalOpenClass: document.documentElement.classList.contains('modal-open'), bodyOverflow: bs.overflow, htmlOverflow: hi.overflow,
    coarse: matchMedia('(pointer: coarse)').matches
  };
})()`;

(async () => {
  for (let i = 0; i < 100; i++) { try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); if (r.ok) break; } catch (e) {} await sleep(200); }
  const target = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(URL_APP), { method: 'PUT' })).json();
  const page = await connect(target);
  for (let i = 0; i < 160; i++) {
    try { const ok = await page.evaluate(`(() => { const el = document.querySelector('[x-data]'); if (!el || !window.Alpine || !window.adhan) return false; const d = Alpine.$data(el); return !!d && !d.booting && !!d.dayTimes; })()`); if (ok) break; } catch (e) {}
    await sleep(150);
  }
  await page.evaluate(`(async () => {
    const d = ${D};
    // This audit asserts the English UI strings; force English in-memory if needed.
    d.onboardOpen = false;
    if (d.settings.lang !== 'en') { d.settings.lang = 'en'; d.applyLanguage(); }
    d.applyLocation({ name: 'Thiruvananthapuram', region: 'Kerala', country: 'India', lat: 8.5241, lng: 76.9366, timezone: 'Asia/Kolkata', source: 'search' });
    d.notice = ''; d.error = ''; d.storageWarning = false;
    await document.fonts.ready;
  })()`);
  await sleep(400);

  const viewports = [
    { w: 300, h: 700, mobile: true, full: false }, { w: 320, h: 740, mobile: true, full: true }, { w: 340, h: 740, mobile: true, full: false },
    { w: 360, h: 740, mobile: true, full: false }, { w: 375, h: 812, mobile: true, full: false }, { w: 390, h: 844, mobile: true, full: true },
    { w: 414, h: 896, mobile: true, full: false }, { w: 430, h: 844, mobile: true, full: false }, { w: 480, h: 900, mobile: true, full: false },
    { w: 640, h: 900, mobile: true, full: false }, { w: 768, h: 900, mobile: true, full: false },
    { w: 1024, h: 900, mobile: false, full: false }, { w: 1199, h: 900, mobile: false, full: false }, { w: 1200, h: 900, mobile: false, full: false },
    { w: 1280, h: 900, mobile: false, full: false }, { w: 1440, h: 900, mobile: false, full: false }
  ];
  const TABS = 'Other|5 Prayers|30 days';
  const FIVE_NAMES = 'Fajr|Dhuhr|Asr|Maghrib|Isha';
  const OTHER_NAMES = 'Imsak|Sunrise|Duha / Ishraq|Night & Islamic midnight|Witr|Tahajjud / Qiyam';
  const TIME_RE = /^\d{1,2}:\d{2}(:\d{2})? (AM|PM)$/;
  const SHOT_WIDTHS = new Set([320, 390, 768, 1280]);

  for (const vp of viewports) {
    const W = vp.w, H = vp.h;
    console.log('\n================ VIEWPORT ' + W + ' x ' + H + (vp.mobile ? ' (mobile)' : ' (desktop)') + ' ================');
    await setViewport(page, W, H, vp.mobile);
    const expFiveCols = W < 480 ? 1 : W < 768 ? 2 : W < 1200 ? 3 : 5;
    const expOtherCols = W < 640 ? 1 : W < 1024 ? 2 : 3;

    for (const sec of [false, true]) {
      const tag = W + 'px' + (sec ? ' [sec]' : '');

      /* ---------- 5 Prayers ---------- */
      const f = await page.evaluate(AUDIT_TAB(sec, 'five'));
      if (!sec) console.log('  pointer coarse=' + f.hdr.coarse + ', five cols=' + f.fiveCols + ' (exp ' + expFiveCols + '), other cols=' + expOtherCols + ' (exp ' + expOtherCols + '), tabs=' + f.tabs.map(t => t.text + ' ' + t.w + 'x' + t.h).join(', '));
      check(tag + ' [5P]: no page horizontal overflow', !f.pageOverflow && f.badOverflow.length === 0, { doc: f.docWidth, body: f.bodyWidth, vw: f.vw, bad: f.badOverflow });
      check(tag + ' [5P]: header brand/location/icons fit with no overlap', !f.hdr.overlap && f.hdr.rightMost <= W - 8 + 0.6 && f.hdr.chipNameClient > 24, f.hdr);
      if (W <= 768 && sec) check(tag + ' [5P]: touch header icon buttons >= 44px', !f.hdr.coarse || f.hdr.icons.every(s => s.split('x').every(n => +n >= 44)), f.hdr.icons);
      check(tag + ' [5P]: only the 5-prayer panel is visible', f.panels.five && !f.panels.other && !f.panels.days, f.panels);
      const tabOk = f.tabs.length === 3 && f.tabs.map(t => t.text).join('|') === TABS && f.activeTab === '5 Prayers' && f.selectedCount === 1 && f.tabs[1].selected === 'true' && f.tabs[1].active && f.tabs[1].controls === 'panel-five';
      check(tag + ' [5P]: tabs read "Other | 5 Prayers | 30 days"; 5 Prayers active/selected', tabOk, f.tabs);
      const tabGeom = f.tabs.every(t => t.left >= -0.5 && t.right <= W - 7.5 && t.w >= 40) && Math.max(...f.tabs.map(t => t.top)) - Math.min(...f.tabs.map(t => t.top)) <= 1 && f.tabs.every((t, i) => i === 0 || t.left >= f.tabs[i - 1].right - 0.5);
      check(tag + ' [5P]: 3 tabs sit on one row inside viewport (no wrap/clip)', tabGeom, f.tabs);
      check(tag + ' [5P]: tabs are touch-sized (>=40px high) on coarse pointers', !f.hdr.coarse || f.tabs.every(t => t.h >= 40), f.tabs.map(t => t.h));
      check(tag + ' [5P]: "Based on" bar visible with method, Change and GMT offset', f.basedOn.visible && f.basedOn.hasChange && /Based on:/.test(f.basedOn.text) && /GMT\+05:30/.test(f.basedOn.text) && f.basedOn.rect.left >= -0.5 && f.basedOn.rect.right <= W + 0.5, f.basedOn);
      check(tag + ' [5P]: 5 cards (Fajr, Dhuhr, Asr, Maghrib, Isha) in ' + expFiveCols + ' column(s)', f.five.length === 5 && f.five.map(c => c.name).join('|') === FIVE_NAMES && f.fiveCols === expFiveCols && !f.fivePairOverlap, { names: f.five.map(c => c.name), cols: f.fiveCols, overflowX: f.badOverflow, pair: f.fivePairOverlap });
      const badFive = f.five.filter(c => {
        const timeRe = sec ? /^\d{1,2}:\d{2}:\d{2} (AM|PM)$/ : /^\d{1,2}:\d{2} (AM|PM)$/;
        return !(c.rows.length === 2 && c.rows[0].label === 'Starts' && c.rows[1].label === 'Ends' &&
          c.rows.every(rw => timeRe.test(rw.time) && rw.innerOk && rw.timeNowrap && rw.timeLines === 1 && !rw.overlap && rw.rowInside && rw.labelLeft >= 4) &&
          /→/.test(c.ref) && c.nameInside && c.arabicInside && c.refInside && !c.refOverflow && c.iconInside &&
          (!c.badge || c.badge.inside) && c.stray.length === 0);
      });
      check(tag + ' [5P]: every card shows Starts + Ends times on one line inside their rows, refs intact, no stray text', badFive.length === 0, badFive.length ? badFive : f.five.map(c => c.name + ' ' + c.rows.map(r => r.label[0] + ':' + r.time + '(' + Math.round(r.timeW) + 'px)').join(' ') + ' ref=' + c.ref));
      check(tag + ' [5P]: footnote explains start/end windows and is visible', f.fiveNote.length === 1 && /starts and ends/.test(f.fiveNote[0]), f.fiveNote);
      if (sec && SHOT_WIDTHS.has(W)) await screenshot(page, 'w' + W + '-five-sec.png');
      if (!sec && SHOT_WIDTHS.has(W)) await screenshot(page, 'w' + W + '-five.png');
      if (sec && vp.full) await screenshot(page, 'w' + W + '-five-full-sec.png', { full: true });

      /* ---------- Other ---------- */
      const o = await page.evaluate(AUDIT_TAB(sec, 'other'));
      check(tag + ' [Other]: no page horizontal overflow', !o.pageOverflow && o.badOverflow.length === 0, { doc: o.docWidth, body: o.bodyWidth, vw: o.vw, bad: o.badOverflow });
      check(tag + ' [Other]: header brand/location/icons fit with no overlap', !o.hdr.overlap && o.hdr.rightMost <= W - 8 + 0.6 && o.hdr.chipNameClient > 24, o.hdr);
      check(tag + ' [Other]: only the Other panel is visible', !o.panels.five && o.panels.other && !o.panels.days, o.panels);
      check(tag + ' [Other]: tabs stay on one row inside viewport, Other active/selected', o.tabs.map(t => t.text).join('|') === TABS && o.activeTab === 'Other' && o.selectedCount === 1 && o.tabs[0].selected === 'true' && o.tabs[0].active && o.tabs[0].controls === 'panel-other' && o.tabs.every(t => t.left >= -0.5 && t.right <= W - 7.5 && t.w >= 40) && Math.max(...o.tabs.map(t => t.top)) - Math.min(...o.tabs.map(t => t.top)) <= 1, o.tabs);
      check(tag + ' [Other]: "Based on" bar remains visible with Change button', o.basedOn.visible && o.basedOn.hasChange && /GMT\+05:30/.test(o.basedOn.text) && o.basedOn.rect.right <= W + 0.5, o.basedOn);
      check(tag + ' [Other]: 6 cards (Imsak, Sunrise, Duha, Night, Witr, Tahajjud) in ' + expOtherCols + ' column(s)', o.other.length === 6 && o.other.map(c => c.name).join('|') === OTHER_NAMES && o.otherCols === expOtherCols && !o.otherPairOverlap, { names: o.other.map(c => c.name), cols: o.otherCols, pair: o.otherPairOverlap });
      const badOther = o.other.filter(c => {
        const timeRe = sec ? /^\d{1,2}:\d{2}:\d{2} (AM|PM)$/ : /^\d{1,2}:\d{2} (AM|PM)$/;
        return !(c.boxes.length === 2 && c.boxes[0].label === 'Starts' && c.boxes[1].label === 'Ends' &&
          c.boxes.every(b => timeRe.test(b.time) && b.inside && b.timeNowrap && b.timeLines === 1 && b.timeFits && !b.subOverflow && b.sub.length > 0) &&
          c.boxesEqual && c.nameInside && c.headerInside && !c.iconTextOverlap && c.noteInside && !c.noteOverflow && c.note.length > 20 &&
          (!c.badge || (c.badge.inside && !c.badge.overlapText)) && c.stray.length === 0);
      });
      check(tag + ' [Other]: every card shows Starts + Ends boxes (times on one line, refs + note intact, badges clear)', badOther.length === 0, badOther.length ? badOther : o.other.map(c => c.name + ' [' + c.boxes.map(b => b.label[0] + ':' + b.time + '/' + Math.round(b.timeW) + '≤' + Math.round(b.innerW)).join(' ') + ']' + (c.badge ? ' ' + c.badge.text : '')));
      check(tag + ' [Other]: 12 visible time boxes (Starts/Ends per card) and footnote visible', o.timeBoxesVisible === 12 && o.otherNote.length === 1 && /Imsak/.test(o.otherNote[0]) && /Duha/.test(o.otherNote[0]), { boxes: o.timeBoxesVisible, note: o.otherNote });
      if (!sec) {
        const h = o.hero;
        check(W + 'px [hero]: tabs sit below the hero in the prayer-times section ("Other | 5 Prayers | 30 days"); one combined Other + prayer strip at top of hero (no moon) matches data with Now/Next badges, no overflow',
          !h.inHero && h.belowHero && h.tabsText === TABS && h.stripAtTop && h.decorCount === 0 && h.singleStrip && h.stripVisible && h.stripFit && h.names.join('|') === h.expNames.join('|') && h.names.length >= 11 && h.highlights.every((x, i) => x.cur === h.expCur[i] && x.next === h.expNext[i]) && h.badges.join('|') === h.expBadges.join('|') && h.chipH.every(x => x >= 24 && x <= 56),
          h);
      }
      if (sec && SHOT_WIDTHS.has(W)) await screenshot(page, 'w' + W + '-other-sec.png');
      if (!sec && SHOT_WIDTHS.has(W)) await screenshot(page, 'w' + W + '-other.png');
      if (sec && vp.full) await screenshot(page, 'w' + W + '-other-full-sec.png', { full: true });
    }

    /* ---------- 30-day timetable (with seconds = widest content) ---------- */
    await page.evaluate(DAYS_PREP(true));
    await sleep(240);
    const d0 = await page.evaluate(DAYS_MEASURE);
    check(W + 'px [30d]: panel state, 30 rows, 6 headers "Date | Fajr to Sunrise | ... | Isha to Fajr", Based on hidden', d0.panels.days && !d0.panels.five && !d0.panels.other && d0.activeTab === '30 days' && d0.rowCount === 30 && d0.heads.join('|') === 'Date|Fajr to Sunrise|Dhuhr to Asr|Asr to Maghrib|Maghrib to Isha|Isha to Fajr' && !d0.basedOnVisible && /Start – end/.test(d0.startEndText) && /Asia\/Kolkata/.test(d0.startEndText), { p: d0.panels, rows: d0.rowCount, heads: d0.heads, based: d0.basedOnVisible, label: d0.startEndText });
    check(W + 'px [30d]: every time cell shows "start – end" with seconds, no clipped cells, 1 Today badge', d0.rowIssues.length === 0 && d0.todayBadges === 1 && / – /.test(d0.firstRow[1]) && (d0.firstRow[1].match(/:/g) || []).length === 4 && d0.lastRow && / – /.test(d0.lastRow[5]), { issues: d0.rowIssues, today: d0.todayBadges, first: d0.firstRow, last: d0.lastRow });
    check(W + 'px [30d]: no page overflow', !d0.pageOverflow && d0.docWidth <= W + 0.5 && d0.wrap.right <= W + 0.5, { doc: d0.docWidth, vw: d0.vw, wrap: d0.wrap });
    if (W <= 768) {
      await page.evaluate(`(() => { document.querySelector('.times-days').parentElement.scrollLeft = 240; })()`);
      await sleep(100);
      const d1 = await page.evaluate(DAYS_MEASURE);
      const moved = d0.th1 - d1.th1;
      check(W + 'px [30d]: table scrolls sideways inside card, page stays fixed', d0.wrap.scrollWidth > d0.wrap.clientWidth + 20 && d1.pageOverflow === false, { d0: d0.wrap, d1: d1.wrap });
      check(W + 'px [30d]: date column stays sticky while other columns scroll', Math.abs(d1.th0 - d0.th0) < 1 && Math.abs(d1.td0 - d0.td0) < 1 && Math.abs(moved - d1.wrap.scrollLeft) <= 2 && d1.wrap.scrollLeft >= Math.min(60, d0.wrap.scrollWidth - d0.wrap.clientWidth - 1) && d0.th0Pos === 'sticky' && d0.td0Pos === 'sticky', { moved, scrollLeft: d1.wrap.scrollLeft, th0: [d0.th0, d1.th0], td0: [d0.td0, d1.td0], th1: [d0.th1, d1.th1], pos: [d0.th0Pos, d0.td0Pos] });
      check(W + 'px [30d]: swipe hint shown only below 640px', W < 640 ? d0.hintVisible : !d0.hintVisible, d0.hintVisible);
      await page.evaluate(`(() => { document.querySelector('.times-days').parentElement.scrollLeft = 0; })()`);
      if ([320, 390, 768].includes(W)) await screenshot(page, 'w' + W + '-30days-sec.png');
    } else {
      check(W + 'px [30d]: table fits without sideways scroll on desktop/tablet-landscape', d0.wrap.scrollWidth <= d0.wrap.clientWidth + 1 && !d0.hintVisible, { wrap: d0.wrap, hint: d0.hintVisible });
      if (W === 1280) await screenshot(page, 'w' + W + '-30days-sec.png');
    }
    /* without seconds: same ranges must still format cleanly and fit */
    await page.evaluate(DAYS_PREP(false));
    await sleep(220);
    const d2 = await page.evaluate(DAYS_MEASURE);
    const nosFitsOk = W < 1024 || d2.wrap.scrollWidth <= d2.wrap.clientWidth + 1;
    check(W + 'px [30d nos]: every time cell shows "start – end" without seconds, no clipped cells, no page overflow, fits on desktop', d2.rowIssues.length === 0 && d2.pageOverflow === false && nosFitsOk && (W >= 1024 || d2.wrap.scrollWidth > d2.wrap.clientWidth) && !/:\\d{2}:\\d{2} /.test(d2.firstRow.slice(1).join('|')), { issues: d2.rowIssues, first: d2.firstRow, wrap: d2.wrap });

    /* ---------- Compass: labels upright/inside/rotating, ticks inside dial ---------- */
    const comp = await page.evaluate(COMPASS_AUDIT);
    check(W + 'px [compass]: ticks live inside the rotating dial; labels upright, inside, non-overlapping and correctly placed at 6 headings', comp.ok, comp.ok ? { ticksInsideDial: comp.ticksInsideDial, headings: comp.headings.length } : comp);

    if (W <= 768) {
      /* ---- Settings drawer ---- */
      const dr = await page.evaluate(DRAWER_AUDIT);
      check(W + 'px: settings drawer fits viewport without horizontal spill', dr.rect.left >= -0.5 && dr.rect.right <= W + 0.6 && dr.rect.width <= W + 0.5 && dr.overflows.length === 0 && dr.bodyScrollW <= dr.bodyClientW + 1, dr);
      check(W + 'px: drawer header title/subtitle clear of close button', !dr.headerOverlap && !dr.titleSubOverlap, { headerOverlap: dr.headerOverlap, titleSubOverlap: dr.titleSubOverlap, close: dr.close, subLines: dr.subLines });
      check(W + 'px: drawer close button is touch-sized (>=44px on coarse)', !dr.coarse || (dr.close.w >= 44 && dr.close.h >= 44), dr.close);
      check(W + 'px: drawer locks background scroll', dr.modalOpenClass && dr.bodyOverflow === 'hidden' && dr.htmlOverflow === 'hidden', { cls: dr.modalOpenClass, body: dr.bodyOverflow, html: dr.htmlOverflow });
      check(W + 'px: inputs are 16px+ on touch screens (no iOS focus zoom)', dr.inputFonts.every(f => f >= 16), dr.inputFonts);
      check(W + 'px: Reset preferences reachable and clickable after scrolling drawer', dr.resetBtn.inViewport && dr.resetBtn.hitOk && dr.resetBtn.h >= (dr.coarse ? 44 : 36), dr.resetBtn);
      if ([320, 390, 768].includes(W)) await screenshot(page, 'w' + W + '-drawer.png');
      if (W === 320) await screenshot(page, 'w320-drawer-bottom.png');
      await page.evaluate(`(async () => {
        document.querySelector('.drawer button[aria-label="Close settings"]').click();
        await new Promise(r => setTimeout(r, 250));
        for (let i = 0; i < 25; i++) {
          const drawer = document.querySelector('.drawer');
          if (!drawer || drawer.getBoundingClientRect().width < 0.5) break;
          await new Promise(r => setTimeout(r, 60));
        }
        await new Promise(r => setTimeout(r, 60));
      })()`);
      const closed = await page.evaluate(`(() => { const drawer = document.querySelector('.drawer'); const r = drawer.getBoundingClientRect(); return { display: getComputedStyle(drawer).display, w: r.width, cls: document.documentElement.classList.contains('modal-open'), body: getComputedStyle(document.body).overflow }; })()`);
      check(W + 'px: closing drawer restores page and unlocks scroll', closed.w === 0 && !closed.cls && closed.body !== 'hidden', closed);

      /* ---- Location modal ---- */
      const inject = W === 320;
      const md = await page.evaluate(MODAL_AUDIT.replace('${inject}', inject ? 'true' : 'false'));
      check(W + 'px: location modal fits viewport without horizontal spill', md.rect.left >= -0.5 && md.rect.right <= W + 0.6 && md.rect.top >= -0.5 && md.rect.bottom <= H + 0.5 && md.overflows.length === 0 && md.bodyScrollW <= md.bodyClientW + 1, md);
      check(W + 'px: modal header title/subtitle clear of close button', !md.headerOverlap && !md.titleSubOverlap, { headerOverlap: md.headerOverlap, titleSubOverlap: md.titleSubOverlap, close: md.close, subLines: md.subLines });
      check(W + 'px: modal close button touch-sized (>=44px on coarse)', !md.coarse || (md.close.w >= 44 && md.close.h >= 44), md.close);
      check(W + 'px: modal inputs are 16px+ on touch screens', md.inputFonts.every(f => f >= 16), md.inputFonts);
      check(W + 'px: modal action buttons are touch-friendly', md.buttons.filter(b => b.label !== '').every(b => b.h >= (md.coarse ? 44 : 36)), md.buttons);
      check(W + 'px: modal body scrolls internally when content is tall', md.bodyOverflowY === 'auto' && (!md.canScroll || md.scrollMoved) && md.rect.height <= H - 16, { canScroll: md.canScroll, scrollMoved: md.scrollMoved, bodyOverflowY: md.bodyOverflowY, rectH: md.rect.height, clientH: md.bodyClientH, scrollH: md.bodyScrollH });
      check(W + 'px: modal locks background scroll', md.modalOpenClass && md.bodyOverflow === 'hidden' && md.htmlOverflow === 'hidden', { cls: md.modalOpenClass, body: md.bodyOverflow, html: md.htmlOverflow });
      check(W + 'px: modal shows current location and expanded manual coordinates', md.currentSummary && md.detailsOpen, { current: md.currentSummary, detailsOpen: md.detailsOpen });
      if (inject) {
        check(W + 'px: search result rows stay inside modal (long names truncate, no spill)', md.resultBtns.length === 3 && md.resultBtns.every(b => b.left >= md.rect.left && b.right <= md.rect.right && b.tzDisplay === 'none'), md.resultBtns);
        await screenshot(page, 'w320-modal-results.png');
      }
      if ([320, 390, 768].includes(W)) await screenshot(page, 'w' + W + '-modal.png');
      await page.evaluate(`(async () => { document.querySelector('.modal button[aria-label="Close location dialog"]').click(); await new Promise(r => setTimeout(r, 380)); const d = ${D}; d.searchResults = []; d.searchQuery = ''; d.searched = false; })()`);
      const mclosed = await page.evaluate(`(() => { const m = document.querySelector('.modal'); const r = m.getBoundingClientRect(); return { w: r.width, cls: document.documentElement.classList.contains('modal-open'), body: getComputedStyle(document.body).overflow, docWidth: document.documentElement.scrollWidth, vw: window.innerWidth }; })()`);
      check(W + 'px: closing modal restores scrolling and leaves no overflow', mclosed.w === 0 && !mclosed.cls && mclosed.body !== 'hidden' && mclosed.docWidth <= W + 0.5, mclosed);
    }
  }

  console.log('\nTotal passes: ' + passes + ', failures: ' + failures);
  console.log('\nRuntime errors: ' + (page.errors.length ? '\n' + page.errors.join('\n') : 'none'));
  if (page.errors.length) failures += page.errors.length;
  console.log('\n===== MOBILE AUDIT v2: ' + (failures === 0 ? 'ALL CHECKS PASSED' : failures + ' FAILURE(S)') + ' =====');
  console.log('Screenshots in: ' + OUT);
  page.ws.close();
  try { stopChrome(chrome); } catch (e) {}
  setTimeout(() => process.exit(failures ? 1 : 0), 400);
})().catch((e) => { console.error('AUDIT HARNESS ERROR', e); try { stopChrome(chrome); } catch (_) {} setTimeout(() => process.exit(2), 400); });
