/* Responsive audit v2 (Today / 30 days tabs) for prayer-time app (headless Chrome CDP) */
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

/* ---------------- Today timetable audit ---------------- */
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

  const panels = { today: vis(document.getElementById('panel-today')), days: vis(document.getElementById('panel-30days')) };
  const tabEls = [...document.querySelectorAll('[role=tab]')];
  const tabs = tabEls.map(t => { const r = t.getBoundingClientRect(); return { id: t.id, text: t.textContent.trim(), left: rounded(r.left), right: rounded(r.right), top: rounded(r.top), bottom: rounded(r.bottom), w: Math.round(r.width), h: Math.round(r.height), selected: t.getAttribute('aria-selected'), active: t.classList.contains('is-active'), controls: t.getAttribute('aria-controls') }; });
  const activeEl = tabEls.find(t => t.classList.contains('is-active'));
  const basedOnEl = document.getElementById('based-on-bar');
  const basedOn = { visible: vis(basedOnEl), text: basedOnEl ? basedOnEl.textContent.replace(/\\s+/g, ' ').trim() : '', hasChange: !!(basedOnEl && [...basedOnEl.querySelectorAll('button')].find(b => b.textContent.trim() === 'Change' && vis(b))), rect: basedOnEl ? desc(basedOnEl) : null };

  const textOf = (el) => el ? el.textContent.replace(/\\s+/g, ' ').trim() : '';
  const table = panels.today ? document.querySelector('#panel-today .timetable-table') : null;
  const tableInfo = table && vis(table) ? (() => {
    const tr = table.getBoundingClientRect();
    const ths = [...table.querySelectorAll('thead th')].filter(vis);
    return {
      left: rounded(tr.left), right: rounded(tr.right), top: rounded(tr.top), bottom: rounded(tr.bottom), width: rounded(tr.width),
      headCells: ths.map(th => textOf(th)),
      fits: tr.left >= -0.8 && tr.right <= vw + 0.8 && table.scrollWidth <= table.clientWidth + 1,
      layout: getComputedStyle(table).tableLayout
    };
  })() : null;
  const rows = [];
  if (table && vis(table)) {
    for (const tb of [...table.querySelectorAll('tbody.timetable-item')].filter(vis)) {
      const row = tb.querySelector('.timetable-row');
      if (!row || !vis(row)) continue;
      const tds = [...row.querySelectorAll(':scope > td')];
      const rr = row.getBoundingClientRect(); const tr = table.getBoundingClientRect();
      const cells = tds.map(td => { const r = td.getBoundingClientRect(); const cs = getComputedStyle(td); return { el: td, left: r.left, right: r.right, top: r.top, bottom: r.bottom, padL: parseFloat(cs.paddingLeft), padR: parseFloat(cs.paddingRight), padT: parseFloat(cs.paddingTop), padB: parseFloat(cs.paddingBottom) }; });
      const cb = (c) => ({ left: c.left + c.padL, right: c.right - c.padR, top: c.top + c.padT, bottom: c.bottom - c.padB });
      const inCell = (el, c, pad) => { if (!el || !vis(el) || !c) return false; const r = el.getBoundingClientRect(), b = cb(c); const p = pad === undefined ? 0.8 : pad; return r.left >= b.left - p && r.right <= b.right + p && r.top >= b.top - p && r.bottom <= b.bottom + p; };
      const c0 = cells[0], c1 = cells[1], c2 = cells[2], c3 = cells[3];
      const periodEl = row.querySelector('.period-label'), periodIcon = row.querySelector('.period-icon');
      const nameEl = row.querySelector('.prayer-name'), arEl = row.querySelector('.prayer-arabic');
      const badgeEl = [...row.querySelectorAll('.badge-now, .badge-next')].find(vis);
      const timeInfo = (cell, timeEl, subEl) => {
        if (!cell || !timeEl || !subEl) return { ok: false };
        const tcs = getComputedStyle(timeEl); const trr = timeEl.getBoundingClientRect(), sr = subEl.getBoundingClientRect(); const b = cb(cell);
        const lineH = parseFloat(tcs.lineHeight) || parseFloat(tcs.fontSize) * 1.5;
        const timeFits = timeEl.scrollWidth <= timeEl.clientWidth + 1 && trr.left >= b.left - 0.8 && trr.right <= b.right + 0.8;
        const subFits = subEl.scrollWidth <= subEl.clientWidth + 1 && sr.left >= b.left - 0.8 && sr.right <= b.right + 0.8 && sr.top >= b.top - 0.8 && sr.bottom <= b.bottom + 0.8;
        const ok = timeFits && subFits && inCell(timeEl, cell) && inCell(subEl, cell) && tcs.whiteSpace === 'nowrap' && Math.round(trr.height / lineH) === 1 && subEl.textContent.trim().length > 0;
        return { ok, time: textOf(timeEl), sub: textOf(subEl), nowrap: tcs.whiteSpace === 'nowrap', lines: Math.round(trr.height / lineH), timeFits, subFits };
      };
      const start = timeInfo(c2, c2 && c2.el.querySelector('.window-time'), c2 && c2.el.querySelector('.window-sub'));
      const end = timeInfo(c3, c3 && c3.el.querySelector('.window-time'), c3 && c3.el.querySelector('.window-sub'));
      const noteRow = tb.querySelector('.timetable-note-row'); const noteEl = noteRow ? noteRow.querySelector('.other-note') : null;
      const noteVis = !!(noteEl && vis(noteEl)); const nr = noteVis ? noteEl.getBoundingClientRect() : null;
      const noteOk = !noteVis || (nr.left >= tr.left - 0.8 && nr.right <= tr.right + 0.8 && noteEl.scrollWidth <= noteEl.clientWidth + 1);
      const live = row.classList.contains('is-live');
      const isNext = row.classList.contains('is-next') && !live;
      const anim = c0 ? getComputedStyle(c0.el).animationName : '';
      const progressEl = row.querySelector('.timetable-progress'); const progressVis = vis(progressEl);
      let progress = null;
      if (progressVis) {
        const barSpan = progressEl.querySelector('span'); const pr = progressEl.getBoundingClientRect(), sr = barSpan.getBoundingClientRect(); const pcell = cb(c1);
        progress = {
          role: progressEl.getAttribute('role'), now: progressEl.getAttribute('aria-valuenow'),
          min: progressEl.getAttribute('aria-valuemin'), max: progressEl.getAttribute('aria-valuemax'),
          aria: progressEl.getAttribute('aria-label') || '',
          widthPct: parseFloat(barSpan.style.width || 'NaN'), barW: rounded(sr.width), trackW: rounded(pr.width),
          inside: pr.left >= pcell.left - 0.8 && pr.right <= pcell.right + 0.8 && pr.top >= pcell.top - 0.8 && pr.bottom <= pcell.bottom + 0.8 && sr.left >= pr.left - 0.8 && sr.right <= pr.right + 0.8 && sr.bottom <= pr.bottom + 0.8
        };
      }
      const periodOk = !!(periodEl && periodIcon && inCell(periodEl, c0) && inCell(periodIcon, c0) && !intersects(boxOf(periodEl), boxOf(periodIcon)) && periodEl.scrollWidth <= periodEl.clientWidth + 1 && periodIcon.getBoundingClientRect().width > 0 && textOf(periodEl).length > 0);
      const nameOk = !!(nameEl && arEl && inCell(nameEl, c1) && inCell(arEl, c1) && textOf(nameEl).length > 0 && textOf(arEl).length > 0);
      const badge = badgeEl ? { text: textOf(badgeEl), inside: inCell(badgeEl, c1), overlapName: intersects(boxOf(badgeEl), boxOf(nameEl)), overlapArabic: intersects(boxOf(badgeEl), boxOf(arEl)) } : null;
      rows.push({
        key: row.getAttribute('data-key'), kind: row.getAttribute('data-kind'), period: textOf(periodEl), name: textOf(nameEl), arabic: textOf(arEl),
        cols: tds.length, periodOk, nameOk, start, end, badge, note: noteVis ? textOf(noteEl) : '', noteOk,
        cellOverflow: !cells.length || !cells.every(c => c.el.scrollWidth <= c.el.clientWidth + 1),
        rowInside: rr.left >= tr.left - 0.8 && rr.right <= tr.right + 0.8 && rr.top >= tr.top - 0.8 && rr.bottom <= tr.bottom + 0.8,
        live, isCurrent: row.classList.contains('is-current'), isNext, anim, progress
      });
    }
  }
  const notes = panels.today ? [...document.querySelectorAll('#panel-today .timetable-notes p')].filter(vis).map(p => p.textContent.trim()) : [];
  const liveKeys = rows.filter(r => r.live).map(r => r.key);
  const nextKeys = rows.filter(r => r.isNext).map(r => r.key);

  const heroEl = document.querySelector('.hero');
  const heroTl = document.querySelector('section[aria-labelledby="today-heading"] [role=tablist]');
  const heroH1 = document.getElementById('next-prayer-heading');
  const heroStrip = document.getElementById('hero-times-strip');
  const stripChips = heroStrip ? [...heroStrip.querySelectorAll('.today-chip')] : [];
  const stripR = heroStrip ? heroStrip.getBoundingClientRect() : null;
  const heroR = heroEl ? heroEl.getBoundingClientRect() : null;
  const expLiveKey = d.currentSalah ? d.currentSalah.key : ((d.otherTimes.find(o => o.isNow) || {}).key || null);
  const heroExpected = (() => {
    const om = Object.create(null);
    d.otherTimes.forEach(o => { om[o.key] = o; });
    const pm = Object.create(null);
    d.fivePrayers.forEach(p => { pm[p.key] = p; });
    const order = ['imsak', 'fajr', 'sunrise', 'duha', 'dhuhr', 'asr', 'maghrib', 'awwabin', 'isha', 'night', 'witr'];
    if (om.tarawih) order.push('tarawih');
    order.push('tahajjud');
    const next = d.hero && d.hero.next;
    return order.map(key => {
      if (pm[key]) {
        const p = pm[key];
        return { name: p.name, cur: key === expLiveKey, next: key !== expLiveKey && !!(next && next.key === key && !p.passed && !p.isCurrent) };
      }
      const o = om[key];
      return o ? { name: o.name, cur: key === expLiveKey, next: false } : null;
    }).filter(Boolean);
  })();
  const hero = {
    inHero: !!(heroEl && heroTl && heroEl.contains(heroTl)),
    belowHero: !!(heroTl && heroEl && (heroEl.compareDocumentPosition(heroTl) & Node.DOCUMENT_POSITION_FOLLOWING) && heroTl.closest('section[aria-labelledby="today-heading"]')),
    tabsText: heroTl ? [...heroTl.querySelectorAll('[role=tab]')].map(t => t.textContent.trim()).join('|') : '',
    stripAtTop: !!(heroStrip && heroH1 && (heroStrip.compareDocumentPosition(heroH1) & Node.DOCUMENT_POSITION_FOLLOWING)),
    nowNextPillAtTop: (() => { const p = document.querySelector('.hero-pill-now'); return !!(p && heroStrip && (p.compareDocumentPosition(heroStrip) & Node.DOCUMENT_POSITION_FOLLOWING)); })(),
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
    table: tableInfo, rows, notes, liveKeys, nextKeys, expLiveKey, hero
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
  const timeRe = /^(?:\\d{1,2}:\\d{2}(?::\\d{2})?\\s[AP]M(?:\\s.\\s\\d{1,2}:\\d{2}(?::\\d{2})?\\s[AP]M)?)$/;
  rows.forEach((tr, ri) => {
    const cells = [...tr.querySelectorAll('td')];
    if (cells.length !== 13) { rowIssues.push({ ri, cells: cells.length }); return; }
    const badge = [...cells[0].querySelectorAll('span')].find(s => s.textContent.trim() === 'Today');
    if (badge && getComputedStyle(badge).display !== 'none') todayBadges++;
    for (let ci = 1; ci < 13; ci++) {
      const t = cells[ci].textContent.trim();
      const single = ci === 1 || ci === 10; // Imsak and Night & Islamic midnight are point times; the rest are windows
      const textOk = timeRe.test(t) && (single ? !/ – /.test(t) : / – /.test(t)) && !t.includes('—');
      if (!textOk || cells[ci].scrollWidth > cells[ci].clientWidth + 1 || cells[ci].getBoundingClientRect().width < 40) rowIssues.push({ ri, ci, t, sw: cells[ci].scrollWidth, cw: cells[ci].clientWidth });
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
    panels: { today: document.getElementById('panel-today').offsetParent !== null, days: document.getElementById('panel-30days').offsetParent !== null },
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

  const viewports = [{ w: 390, h: 844, mobile: true, full: false }];

  const TABS = 'Today|30 days';
  const TODAY_BASE = 'Imsak|Fajr|Sunrise|Duha / Ishraq|Dhuhr|Asr|Maghrib|Awwabin|Isha|Night & Islamic midnight|Witr|Tahajjud / Qiyam';
  const TODAY_RAMADAN = 'Imsak|Fajr|Sunrise|Duha / Ishraq|Dhuhr|Asr|Maghrib|Awwabin|Isha|Night & Islamic midnight|Witr|Tarawih|Tahajjud / Qiyam';
  const TIME_RE = /^\d{1,2}:\d{2}(:\d{2})? (AM|PM)$/;
  const SHOT_WIDTHS = new Set([320, 390, 768, 1280]);
  const PERIOD_EXPECT = { imsak: 'Night / Dawn', fajr: 'Night / Dawn', sunrise: 'Day', duha: 'Day', dhuhr: 'Day', asr: 'Day', maghrib: 'Night (day begins)', awwabin: 'Night', isha: 'Night', night: 'Night', witr: 'Night', tarawih: 'Night', tahajjud: 'Night' };

  for (const vp of viewports) {
    const W = vp.w, H = vp.h;
    console.log('\n================ VIEWPORT ' + W + ' x ' + H + (vp.mobile ? ' (mobile)' : ' (desktop)') + ' ================');
    await setViewport(page, W, H, vp.mobile);

    for (const sec of [false, true]) {
      const tag = W + 'px' + (sec ? ' [sec]' : '');

      /* ---------- Today (combined five prayers + Other times table) ---------- */
      const f = await page.evaluate(AUDIT_TAB(sec, 'today'));
      if (!sec) console.log('  pointer coarse=' + f.hdr.coarse + ', today rows=' + f.rows.length + ', live=' + f.liveKeys.join(',') + ', next=' + f.nextKeys.join(',') + ', tabs=' + f.tabs.map(t => t.text + ' ' + t.w + 'x' + t.h).join(', '));
      check(tag + ' [Today]: no page horizontal overflow', !f.pageOverflow && f.badOverflow.length === 0, { doc: f.docWidth, body: f.bodyWidth, vw: f.vw, bad: f.badOverflow });
      check(tag + ' [Today]: header brand/location/icons fit with no overlap', !f.hdr.overlap && f.hdr.rightMost <= W - 8 + 0.6 && f.hdr.chipNameClient > 24, f.hdr);
      if (W <= 768 && sec) check(tag + ' [Today]: touch header icon buttons >= 44px', !f.hdr.coarse || f.hdr.icons.every(s => s.split('x').every(n => +n >= 44)), f.hdr.icons);
      check(tag + ' [Today]: only the Today panel is visible', f.panels.today && !f.panels.days, f.panels);
      const tabOk = f.tabs.length === 2 && f.tabs.map(t => t.text).join('|') === TABS && f.activeTab === 'Today' && f.selectedCount === 1 && f.tabs[0].selected === 'true' && f.tabs[0].active && f.tabs[0].controls === 'panel-today';
      check(tag + ' [Today]: tabs read "Today | 30 days"; Today active/selected', tabOk, f.tabs);
      const tabGeom = f.tabs.every(t => t.left >= -0.5 && t.right <= W - 7.5 && t.w >= 40) && Math.max(...f.tabs.map(t => t.top)) - Math.min(...f.tabs.map(t => t.top)) <= 1 && f.tabs.every((t, i) => i === 0 || t.left >= f.tabs[i - 1].right - 0.5);
      check(tag + ' [Today]: 2 tabs sit on one row inside viewport (no wrap/clip)', tabGeom, f.tabs);
      check(tag + ' [Today]: tabs are touch-sized (>=40px high) on coarse pointers', !f.hdr.coarse || f.tabs.every(t => t.h >= 40), f.tabs.map(t => t.h));
      check(tag + ' [Today]: "Based on" bar visible with method, Change and GMT offset', f.basedOn.visible && f.basedOn.hasChange && /Based on:/.test(f.basedOn.text) && /GMT\+05:30/.test(f.basedOn.text) && f.basedOn.rect.left >= -0.5 && f.basedOn.rect.right <= W + 0.5, f.basedOn);
      check(tag + ' [Today]: table has 4 columns "Islamic Period | Prayer | Starts | Ends", fixed layout and fits viewport width', !!f.table && f.table.headCells.join('|') === 'Islamic Period|Prayer|Starts|Ends' && f.table.fits && f.table.layout === 'fixed', f.table);
      const rowNames = f.rows.map(r => r.name).join('|');
      check(tag + ' [Today]: 12 rows (or 13 in Ramadan) in chronological order incl. Awwabin', rowNames === TODAY_BASE || rowNames === TODAY_RAMADAN, f.rows.map(r => r.name));
      const periodBad = f.rows.filter(r => r.period !== PERIOD_EXPECT[r.key]);
      check(tag + ' [Today]: Islamic period column labels every row (Night / Dawn, Day, Night (day begins), Night)', periodBad.length === 0 && f.rows.every(r => r.periodOk), { rows: f.rows.map(r => r.key + ':' + r.period), bad: periodBad });
      const badRows = f.rows.filter(r => {
        const timeRe = sec ? /^\d{1,2}:\d{2}:\d{2} (AM|PM)$/ : /^\d{1,2}:\d{2} (AM|PM)$/;
        const noteOk = r.kind === 'other' ? (r.note.length > 20 && r.noteOk) : !r.note;
        return !(r.cols === 4 && r.periodOk && r.nameOk && r.start.ok && r.end.ok && timeRe.test(r.start.time) && timeRe.test(r.end.time) && r.start.sub.length > 0 && r.end.sub.length > 0 &&
          !r.cellOverflow && r.rowInside && noteOk && (!r.badge || (r.badge.inside && !r.badge.overlapName && !r.badge.overlapArabic)));
      });
      check(tag + ' [Today]: every row shows period icon/label, prayer name/arabic, single-line start/end times with refs, Other notes and clear badges', badRows.length === 0, badRows.length ? badRows : f.rows.map(r => r.key + ' [' + r.start.time + '|' + r.end.time + ']' + (r.badge ? ' ' + r.badge.text : '')));
      const live = f.rows.find(r => r.live);
      check(tag + ' [Today]: exactly the current salah/active Other window is live with animated pulse + sheen and elapsed progress bar', f.liveKeys.length === 1 && f.liveKeys[0] === f.expLiveKey && !!live && live.isCurrent &&
        /currentPulseRow/.test(live.anim) && /currentSheenRow/.test(live.anim) && !!live.progress &&
        live.progress.role === 'progressbar' && live.progress.min === '0' && live.progress.max === '100' && +live.progress.now >= 0 && +live.progress.now <= 100 &&
        live.progress.widthPct >= 0 && live.progress.widthPct <= 100 && live.progress.inside && live.progress.trackW > 20 && /prayer window|Progress/.test(live.progress.aria),
        { liveKeys: f.liveKeys, exp: f.expLiveKey, live });
      const nextRows = f.rows.filter(r => r.isNext);
      check(tag + ' [Today]: next salah row (when present) carries animated gold pulse + sheen; at most one next row', nextRows.length <= 1 && f.nextKeys.length === nextRows.length && nextRows.every(r => /nextPulseRow/.test(r.anim) && /nextSheenRow/.test(r.anim)), { keys: f.nextKeys, anim: nextRows.map(r => r.anim) });
      check(tag + ' [Today]: both footnotes visible and every Other row has its note row', f.notes.length === 2 && /obligatory prayer/.test(f.notes[0]) && /Imsak/.test(f.notes[1]) && f.rows.filter(r => r.kind === 'other').every(r => r.note.length > 20), { notes: f.notes, otherNotes: f.rows.filter(r => r.kind === 'other').map(r => r.key + ':' + r.note.length) });
      if (sec && SHOT_WIDTHS.has(W)) await screenshot(page, 'w' + W + '-today-sec.png');
      if (!sec && SHOT_WIDTHS.has(W)) await screenshot(page, 'w' + W + '-today.png');
      if (sec && vp.full) await screenshot(page, 'w' + W + '-today-full-sec.png', { full: true });

      if (!sec) {
        const h = f.hero;
        check(W + 'px [hero]: tabs sit below the hero in the prayer-times section ("Today | 30 days"); Now/Next pills and one combined strip at top of hero (no moon) match data, no overflow',
          !h.inHero && h.belowHero && h.tabsText === TABS && h.stripAtTop && h.nowNextPillAtTop && h.decorCount === 0 && h.singleStrip && h.stripVisible && h.stripFit && h.names.join('|') === h.expNames.join('|') && h.names.length >= 12 && h.highlights.every((x, i) => x.cur === h.expCur[i] && x.next === h.expNext[i]) && h.badges.join('|') === h.expBadges.join('|') && h.chipH.every(x => x >= 24 && x <= 56),
          h);
      }
    }

    /* ---------- 30-day timetable (all times, with seconds = widest content) ---------- */
    await page.evaluate(DAYS_PREP(true));
    await sleep(240);
    const d0 = await page.evaluate(DAYS_MEASURE);
    const headsOk = d0.heads.length === 13 && /Date/.test(d0.heads[0]) && /Imsak/.test(d0.heads[1]) && /Fajr/.test(d0.heads[2]) && /Sunrise/.test(d0.heads[3]) && /Duha/.test(d0.heads[4]) && /Dhuhr/.test(d0.heads[5]) && /Asr/.test(d0.heads[6]) && /Maghrib/.test(d0.heads[7]) && /Awwabin/.test(d0.heads[8]) && /Isha/.test(d0.heads[9]) && /Night|Midnight|Islamic/.test(d0.heads[10]) && /Witr/.test(d0.heads[11]) && /Tahajjud|Qiyam|Last/.test(d0.heads[12]);
    const timeRe = /^(?:\d{1,2}:\d\d(?::\d\d)?\s[AP]M(?:\s.\s\d{1,2}:\d\d(?::\d\d)?\s[AP]M)?|\u2014)$/;
    const rowHasTimes = (row) => row && row.length === 13 && row.slice(1).every(c => timeRe.test(c));
    check(W + 'px [30d]: panel state, 30 rows, 13 headers (Date + all prayer/other times), Based on hidden', d0.panels.days && !d0.panels.today && d0.activeTab === '30 days' && d0.rowCount === 30 && headsOk && !d0.basedOnVisible && /Asia\/Kolkata/.test(d0.startEndText), { p: d0.panels, rows: d0.rowCount, heads: d0.heads, based: d0.basedOnVisible, label: d0.startEndText });
    check(W + 'px [30d]: every time cell shows time/range (with seconds where applicable), no clipped cells, 1 Today badge', d0.rowIssues.length === 0 && d0.todayBadges === 1 && rowHasTimes(d0.firstRow) && rowHasTimes(d0.lastRow), { issues: d0.rowIssues, today: d0.todayBadges, first: d0.firstRow, last: d0.lastRow });
    check(W + 'px [30d]: no page overflow', !d0.pageOverflow && d0.docWidth <= W + 0.5 && d0.wrap.right <= W + 0.5, { doc: d0.docWidth, vw: d0.vw, wrap: d0.wrap });
    if (W <= 1024) {
      const dbg1 = await page.evaluate(`(() => { const el = document.querySelector('.times-days'); if (el && el.parentElement) el.parentElement.scrollLeft = 260; const w = el.parentElement; return { sl: w.scrollLeft, sb: getComputedStyle(w).scrollBehavior, sw: w.scrollWidth, cw: w.clientWidth, active: document.activeElement && document.activeElement.tagName + '.' + document.activeElement.className, innerW: window.innerWidth, tab: ${D}.tab, tabEl: document.querySelector('.times-days') === el }; })()`);
      console.log('SCROLLDBG after-set', JSON.stringify(dbg1));
      await sleep(100);
      const dbg2 = await page.evaluate(`(() => { const el = document.querySelector('.times-days'); const w = el.parentElement; return { sl: w.scrollLeft, tab: ${D}.tab, tabEl: document.querySelector('.times-days') === el, rect: w.getBoundingClientRect().toJSON() }; })()`);
      console.log('SCROLLDBG after-sleep', JSON.stringify(dbg2));
      const d1 = await page.evaluate(DAYS_MEASURE);
      const moved = d0.th1 - d1.th1;
      check(W + 'px [30d]: table scrolls sideways inside card, page stays fixed', d0.wrap.scrollWidth > d0.wrap.clientWidth + 20 && d1.pageOverflow === false, { d0: d0.wrap, d1: d1.wrap });
      check(W + 'px [30d]: date column stays sticky while other columns scroll', Math.abs(d1.th0 - d0.th0) < 1 && Math.abs(d1.td0 - d0.td0) < 1 && Math.abs(moved - d1.wrap.scrollLeft) <= 2 && d1.wrap.scrollLeft >= Math.min(60, d0.wrap.scrollWidth - d0.wrap.clientWidth - 1) && d0.th0Pos === 'sticky' && d0.td0Pos === 'sticky', { moved, scrollLeft: d1.wrap.scrollLeft, th0: [d0.th0, d1.th0], td0: [d0.td0, d1.td0], th1: [d0.th1, d1.th1], pos: [d0.th0Pos, d0.td0Pos] });
      check(W + 'px [30d]: swipe hint shown only below 640px', W < 640 ? d0.hintVisible : !d0.hintVisible, d0.hintVisible);
      await page.evaluate(`(() => { const el = document.querySelector('.times-days'); if (el && el.parentElement) el.parentElement.scrollLeft = 0; })`);
      if ([320, 390, 768, 1024].includes(W)) await screenshot(page, 'w' + W + '-30days-sec.png');
    } else {
      check(W + 'px [30d]: table stays inside card with no page overflow', !d0.pageOverflow && d0.wrap.right <= W + 0.5, { wrap: d0.wrap, hint: d0.hintVisible, pageOverflow: d0.pageOverflow });
      if (W === 1280) await screenshot(page, 'w' + W + '-30days-sec.png');
    }
    /* without seconds: same values must still format cleanly and fit in the card */
    await page.evaluate(DAYS_PREP(false));
    await sleep(220);
    const d2 = await page.evaluate(DAYS_MEASURE);
    const rowHasTimesNoSec = (row) => row && row.length === 13 && row.slice(1).every(c => /^(?:\d{1,2}:\d\d\s[AP]M(?:\s.\s\d{1,2}:\d\d\s[AP]M)?|\u2014)$/.test(c));
    check(W + 'px [30d nos]: every time cell shows time/range without seconds, no clipped cells, no page overflow', d2.rowIssues.length === 0 && d2.pageOverflow === false && rowHasTimesNoSec(d2.firstRow) && !/:\d{2}:\d{2} /.test(d2.firstRow.slice(1).join('|')), { issues: d2.rowIssues, first: d2.firstRow, wrap: d2.wrap });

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
