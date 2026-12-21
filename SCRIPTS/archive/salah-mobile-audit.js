/* Mobile / responsive audit for prayer-time app using headless Chrome CDP */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9345;
const URL_APP = 'file:///C:/Users/user/repo/prayer-time/index.html';
const OUT = path.join(os.tmpdir(), 'salah-shots');
fs.mkdirSync(OUT, { recursive: true });
const profile = path.join(os.tmpdir(), 'salah-mobile-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const D = `Alpine.$data(document.querySelector('[x-data]'))`;
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--window-size=1280,1000', 'about:blank'], { stdio: 'ignore' });

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log('  PASS ' + name);
  else { failures++; console.log('  FAIL ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); }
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
    params.clip = { x: 0, y: 0, width: cs.width, height: cs.height, scale: opts.scale || 1 };
  }
  const r = await page.send('Page.captureScreenshot', params);
  const p = path.join(OUT, filename);
  fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
  return p;
}

async function setViewport(page, width, height) {
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true, screenWidth: width, screenHeight: height });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.send('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' });
  await sleep(350);
}

/* Browser-side audit function (stringified / evaluated) */
const AUDIT = `(() => {
  const vw = window.innerWidth, vh = window.innerHeight;
  const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && r.bottom > -20000 && r.right > -20000; };
  const clipped = (el) => {
    let p = el.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      const cs = getComputedStyle(p);
      if (['hidden','auto','scroll','clip'].includes(cs.overflowX)) return true;
      p = p.parentElement;
    }
    return false;
  };
  const desc = (el) => {
    const r = el.getBoundingClientRect();
    const t = (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 40);
    return { tag: el.tagName.toLowerCase(), cls: String(el.className.baseVal !== undefined ? el.className.baseVal : el.className).slice(0, 90), text: t, left: Math.round(r.left * 10) / 10, right: Math.round(r.right * 10) / 10, width: Math.round(r.width * 10) / 10, top: Math.round(r.top * 10) / 10, height: Math.round(r.height * 10) / 10 };
  };
  const badOverflow = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('.arabesque') || el.closest('#boot-overlay')) continue;
    if (!vis(el) || clipped(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > vw + 0.8 || r.left < -0.8) badOverflow.push(desc(el));
  }

  const header = document.querySelector('header');
  const brand = header.querySelector('a');
  const brandText = header.querySelector('.brand-text');
  const chip = header.querySelector('.location-chip');
  const chipName = chip.querySelector('.font-medium');
  const chipCountry = chip.querySelector('span.hidden');
  const iconBtns = [...header.querySelectorAll('.icon-btn')];
  const hdr = {
    header: desc(header),
    brand: desc(brand), brandTextDisplay: getComputedStyle(brandText).display, brandTaglineDisplay: getComputedStyle(header.querySelector('.brand-tagline')).display,
    chip: desc(chip), chipName: desc(chipName), chipNameTruncated: chipName.scrollWidth > chipName.clientWidth + 1, chipNameClient: chipName.clientWidth, chipNameScroll: chipName.scrollWidth,
    chipCountryDisplay: getComputedStyle(chipCountry).display,
    icons: iconBtns.map(b => desc(b)),
    overlap: brand.getBoundingClientRect().right > chip.getBoundingClientRect().left + 0.6,
    rightMost: Math.max(brand.getBoundingClientRect().right, chip.getBoundingClientRect().right, ...iconBtns.map(b => b.getBoundingClientRect().right)),
    coarse: matchMedia('(pointer: coarse)').matches
  };

  const cards = [...document.querySelectorAll('.prayer-card')].filter(vis).map(c => {
    const r = c.getBoundingClientRect(); const cs = getComputedStyle(c);
    const pl = parseFloat(cs.paddingLeft), pr = parseFloat(cs.paddingRight);
    const timeEl = c.querySelector('.prayer-time'); const nameEl = c.querySelector('p.truncate');
    const tr = timeEl.getBoundingClientRect(); const nr = nameEl.getBoundingClientRect();
    const tcs = getComputedStyle(timeEl);
    return {
      name: nameEl.textContent, time: timeEl.textContent, cardWidth: Math.round(r.width), cardLeft: Math.round(r.left), cardRight: Math.round(r.right), cardHeight: Math.round(r.height),
      nameWidth: Math.round(nr.width * 10) / 10, nameScroll: nameEl.scrollWidth, nameClient: nameEl.clientWidth, nameTruncated: nameEl.scrollWidth > nameEl.clientWidth + 1,
      timeLeft: Math.round(tr.left * 10) / 10, timeRight: Math.round(tr.right * 10) / 10, timeWidth: Math.round(tr.width * 10) / 10, timeHeight: Math.round(tr.height * 10) / 10, timeFont: parseFloat(tcs.fontSize), lineHeight: tcs.lineHeight,
      timeOverflowsCard: tr.right > r.right - pr + 1, timeWraps: tr.height > parseFloat(tcs.fontSize) * 1.8, overlapNameTime: nr.right > tr.left + 1 && nr.left < tr.right
    };
  });
  const gridToday = document.querySelector('#today-heading').closest('section').querySelector('.grid.grid-cols-2');
  const todayColumns = gridToday ? getComputedStyle(gridToday).gridTemplateColumns.split(' ').length : 0;

  const extras = [...document.querySelectorAll('.extra-card')].filter(vis).map(c => {
    const r = c.getBoundingClientRect(); const cs = getComputedStyle(c); const pr = parseFloat(cs.paddingRight);
    const ps = c.querySelectorAll('p'); const nameEl = ps[0], timeEl = ps[1];
    const tr = timeEl.getBoundingClientRect(); const tcs = getComputedStyle(timeEl);
    return { name: nameEl.textContent, time: timeEl.textContent, cardWidth: Math.round(r.width), nameTruncated: nameEl.scrollWidth > nameEl.clientWidth + 1, time: timeEl.textContent, timeRight: Math.round(tr.right * 10) / 10, cardInnerRight: Math.round((r.right - pr) * 10) / 10, timeOverflows: tr.right > r.right - pr + 1, timeWraps: tr.height > parseFloat(tcs.fontSize) * 1.8, timeHeight: Math.round(tr.height * 10) / 10, timeFont: parseFloat(tcs.fontSize) };
  });
  const gridExtras = document.querySelectorAll('.extra-card')[0] ? document.querySelectorAll('.extra-card')[0].parentElement : null;
  const extraColumns = gridExtras ? getComputedStyle(gridExtras).gridTemplateColumns.split(' ').length : 0;

  const qSec = document.querySelector('#qibla-heading').closest('section');
  const qr = qSec.getBoundingClientRect();
  const qOver = [];
  for (const el of qSec.querySelectorAll('*')) {
    if (!vis(el)) continue; const r = el.getBoundingClientRect();
    if (r.right > qr.right + 1 || r.left < qr.left - 1) qOver.push(desc(el));
  }
  const compass = qSec.querySelector('.compass').getBoundingClientRect();
  const qibla = { card: desc(qSec), compass: desc(qSec.querySelector('.compass')), overflows: qOver, innerWidth: Math.round(qr.width) };

  const tabs = [...document.querySelectorAll('[role=tab]')].map(desc);
  const main = document.querySelector('main').getBoundingClientRect();

  return {
    vw, vh, docScrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth, pageOverflow: document.documentElement.scrollWidth > vw + 0.5 || document.body.scrollWidth > vw + 0.5,
    badOverflow, hdr, cards, gridTodayCols: todayColumns, todayColumns, extras, extraColumns, qibla, tabs, mainWidth: Math.round(main.width),
    modalOpenClass: document.documentElement.classList.contains('modal-open'), bodyOverflow: getComputedStyle(document.body).overflow, htmlOverflow: getComputedStyle(document.documentElement).overflow
  };
})()`;

(async () => {
  for (let i = 0; i < 100; i++) { try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); if (r.ok) break; } catch (e) {} await sleep(200); }
  const target = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(URL_APP), { method: 'PUT' })).json();
  const page = await connect(target);
  // wait ready
  for (let i = 0; i < 150; i++) {
    try { const ok = await page.evaluate(`(() => { const el = document.querySelector('[x-data]'); if (!el || !window.Alpine || !window.adhan) return false; const d = Alpine.$data(el); return !!d && !d.booting && !!d.dayTimes; })()`); if (ok) break; } catch (e) {}
    await sleep(150);
  }
  // deterministic long-name location + seconds to stress layout
  await page.evaluate(`(async () => {
    const d = ${D};
    d.applyLocation({ name: 'Thiruvananthapuram', region: 'Kerala', country: 'India', lat: 8.5241, lng: 76.9366, timezone: 'Asia/Kolkata', source: 'search' });
    if (!d.settings.showSeconds) d.toggleSeconds();
    d.tab = 'today'; d.settingsOpen = false; d.locationOpen = false; d.notice = '';
    await document.fonts.ready;
  })()`);
  await sleep(500);

  const widths = [320, 360, 390, 430, 768];
  for (const W of widths) {
    const H = W <= 360 ? 740 : 844;
    console.log('\n================ VIEWPORT ' + W + ' x ' + H + ' ================');
    await setViewport(page, W, H);
    await page.evaluate(`(() => { const d = ${D}; d.tab = 'today'; d.settingsOpen = false; d.locationOpen = false; window.scrollTo(0, 0); })()`);
    await sleep(350);
    const a = await page.evaluate(AUDIT);
    if (W === 320) console.log('  pointer coarse=' + a.hdr.coarse + ', today cols=' + a.todayColumns + ', extras cols=' + a.extraColumns);
    check(W + 'px: no page horizontal overflow', !a.pageOverflow && a.badOverflow.length === 0, { doc: a.docScrollWidth, body: a.bodyScrollWidth, vw: a.vw, bad: a.badOverflow.slice(0, 8) });
    check(W + 'px: header brand/chip/icons fit without overlap', !a.hdr.overlap && a.hdr.rightMost <= W - 8 + 0.6 && a.hdr.chipNameClient > 20, a.hdr);
    console.log('  header: chip ' + a.hdr.chip.width + 'px, name client/scroll ' + a.hdr.chipNameClient + '/' + a.hdr.chipNameScroll + ', truncated=' + a.hdr.chipNameTruncated + ', brandText=' + a.hdr.brandTextDisplay + ', country=' + a.hdr.chipCountryDisplay + ', icons=' + a.hdr.icons.map(i => i.width + 'x' + i.height).join(','));
    const badCards = a.cards.filter(c => c.timeOverflowsCard || c.nameTruncated || c.timeWraps || c.overlapNameTime);
    check(W + 'px: 6 prayer cards readable (no clipped names/times)', a.cards.length === 6 && badCards.length === 0, badCards.length ? badCards : a.cards.map(c => c.name + ':' + c.time + ' card ' + c.cardWidth + ' name ' + c.nameWidth + ' time ' + c.timeWidth + ' right ' + c.timeRight));
    console.log('  prayer grid cols=' + a.todayColumns + ', card width=' + (a.cards[0] && a.cards[0].cardWidth) + ', time font=' + (a.cards[0] && a.cards[0].timeFont) + ', min name width=' + Math.min(...a.cards.map(c => c.nameWidth)));
    const badExtras = a.extras.filter(e => e.timeOverflows || e.timeWraps);
    check(W + 'px: 4 extras fit (times not overflowing cards)', a.extras.length === 4 && badExtras.length === 0, badExtras.length ? badExtras : a.extras.map(e => e.name + ':' + e.time + ' right ' + e.timeRight + '/' + e.cardInnerRight));
    console.log('  extras cols=' + a.extraColumns + ', card width=' + (a.extras[0] && a.extras[0].cardWidth) + ', truncated names=' + a.extras.filter(e => e.nameTruncated).map(e => e.name).join('|'));
    check(W + 'px: qibla card contents stay inside card', a.qibla.overflows.length === 0, a.qibla.overflows);
    check(W + 'px: tabs fit in viewport', a.tabs.length === 2 && a.tabs.every(t => t.right <= W + 0.6 && t.left >= -0.6), a.tabs);
    await screenshot(page, 'w' + W + '-top.png');
    if (W === 320 || W === 390) await screenshot(page, 'w' + W + '-full.png', { full: true });

    /* 30 days tab */
    await page.evaluate(`(async () => { const d = ${D}; d.tab = '30days'; await new Promise(r => setTimeout(r, 120)); document.querySelector('.times-days').closest('section').scrollIntoView({ block: 'start' }); window.scrollBy(0, -70); })()`);
    await sleep(300);
    const days = await page.evaluate(`(() => {
      const d = ${D}; const wrap = document.querySelector('.times-days').parentElement; const table = document.querySelector('.times-days');
      const wr = wrap.getBoundingClientRect();
      const firstTh = table.querySelector('thead th'); const secondTh = table.querySelectorAll('thead th')[1]; const firstTd = table.querySelector('tbody td');
      const before = { th: firstTh.getBoundingClientRect().left, td: firstTd.getBoundingClientRect().left, second: secondTh.getBoundingClientRect().left };
      wrap.scrollLeft = 240;
      const after = { th: firstTh.getBoundingClientRect().left, td: firstTd.getBoundingClientRect().left, second: secondTh.getBoundingClientRect().left, scrollLeft: wrap.scrollLeft };
      const thBg = getComputedStyle(firstTh).backgroundColor, tdBg = getComputedStyle(firstTd).backgroundColor;
      const rows = table.querySelectorAll('tbody tr').length;
      return { wrapLeft: wr.left, wrapRight: wr.right, wrapWidth: wr.width, wrapScrollWidth: wrap.scrollWidth, tableWidth: table.getBoundingClientRect().width, before, after, thBg, tdBg, rows, hintVisible: !!([...document.querySelectorAll('p')].find(p => p.textContent.includes('Swipe the table sideways') && p.offsetParent !== null)), pageScrollWidth: document.documentElement.scrollWidth, vw: window.innerWidth };
    })()`);
    check(W + 'px: 30-day table scrolls inside its card, not the page', days.rows === 30 && days.wrapScrollWidth > days.wrapWidth && days.wrapRight <= W + 0.5 && days.wrapLeft >= 0 && days.pageScrollWidth <= W + 0.5, days);
    check(W + 'px: 30-day date column stays sticky after sideways scroll', Math.abs(days.after.th - days.before.th) < 1 && Math.abs(days.after.td - days.before.td) < 1 && Math.abs(days.after.second - days.before.second) > 100, days);
    check(W + 'px: 30-day swipe hint shown on phone widths', W > 640 ? true : days.hintVisible, days.hintVisible);
    await screenshot(page, 'w' + W + '-30days.png');

    /* methods section */
    await page.evaluate(`(() => { document.querySelector('#methods-heading').closest('section').scrollIntoView({ block: 'start' }); window.scrollBy(0, -70); })()`);
    await sleep(200);
    if (W === 320 || W === 390) await screenshot(page, 'w' + W + '-methods.png');

    /* settings drawer */
    await page.evaluate(`(() => { const d = ${D}; window.scrollTo(0, 0); d.settingsOpen = true; })()`);
    await sleep(450);
    const drawer = await page.evaluate(`(() => {
      const drawer = document.querySelector('.drawer'); const dr = drawer.getBoundingClientRect();
      const body = drawer.querySelector('.drawer-body'); const footerBtn = drawer.querySelector('button.btn-ghost'); const fr = footerBtn.getBoundingClientRect();
      const inputs = [...drawer.querySelectorAll('input, select')].filter(e => e.offsetParent !== null);
      const over = [];
      for (const el of drawer.querySelectorAll('*')) {
        if (el.closest('.method-list') || el.closest('.drawer-body')) { /* only flag if outside drawer horizontally */ }
        const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0 && (r.right > dr.right + 0.8 || r.left < dr.left - 0.8)) over.push({ tag: el.tagName, cls: String(el.className).slice(0, 60), text: (el.textContent || '').slice(0, 25), left: Math.round(r.left), right: Math.round(r.right) });
      }
      return {
        rect: { left: dr.left, right: dr.right, top: dr.top, bottom: dr.bottom, width: dr.width, height: dr.height }, vw: window.innerWidth, vh: window.innerHeight,
        bodyClientWidth: body.clientWidth, bodyScrollWidth: body.scrollWidth, bodyScrollHeight: body.scrollHeight, bodyClientHeight: body.clientHeight,
        iconBtnSizes: [...drawer.querySelectorAll('.icon-btn')].filter(e => e.offsetParent !== null).map(e => Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height)),
        closeBtn: (() => { const r = drawer.querySelector('.icon-btn').getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); })(),
        inputFontSizes: [...new Set(inputs.map(e => getComputedStyle(e).fontSize))], inputMinHeight: Math.min(...inputs.map(e => Math.round(e.getBoundingClientRect().height))),
        segHeights: [...drawer.querySelectorAll('.seg-btn')].map(e => Math.round(e.getBoundingClientRect().height)),
        radioRowHeights: [...new Set([...drawer.querySelectorAll('.radio-row')].map(e => Math.round(e.getBoundingClientRect().height)))],
        resetBtn: { h: Math.round(fr.height), bottom: fr.bottom, visibleInViewport: fr.bottom <= window.innerHeight + 1 && fr.top >= 0 },
        overflows: over.slice(0, 8),
        modalOpenClass: document.documentElement.classList.contains('modal-open'), bodyOverflow: getComputedStyle(document.body).overflow, htmlOverflow: getComputedStyle(document.documentElement).overflow,
        footerTop: drawer.querySelector('.border-t').getBoundingClientRect().top,
        methodsHint: (() => { const hs = [...drawer.querySelectorAll('p')].filter(p => p.textContent.includes('seasonal twilight formulas')); return hs.map(p => ({ shown: p.offsetParent !== null, text: p.textContent.slice(0, 40) })); })()
      };
    })()`);
    check(W + 'px: settings drawer fits viewport, no horizontal spill', drawer.rect.left >= -0.5 && drawer.rect.right <= W + 0.6 && drawer.rect.width <= W + 0.5 && drawer.overflows.length === 0 && drawer.bodyScrollWidth <= drawer.bodyClientWidth + 1, drawer);
    check(W + 'px: drawer locks background scroll (modal-open + overflow hidden)', drawer.modalOpenClass && drawer.bodyOverflow === 'hidden' && drawer.htmlOverflow === 'hidden', { cls: drawer.modalOpenClass, body: drawer.bodyOverflow, html: drawer.htmlOverflow });
    if (W <= 640) check(W + 'px: drawer inputs are 16px+ to prevent iOS focus zoom', drawer.inputFontSizes.every(f => parseFloat(f) >= 16), drawer.inputFontSizes);
    console.log('  drawer: ' + drawer.rect.width + 'px wide, body scroll ' + drawer.bodyClientWidth + '/' + drawer.bodyScrollWidth + ', close ' + drawer.closeBtn + ', inputs ' + drawer.inputFontSizes.join(',') + ', radio heights ' + drawer.radioRowHeights.join(',') + ', seg ' + drawer.segHeights.join(',') + ', reset ' + drawer.resetBtn.h + 'px, footerTop ' + Math.round(drawer.footerTop));
    await screenshot(page, 'w' + W + '-drawer.png');
    if (W === 320) {
      await page.evaluate(`(() => { const body = document.querySelector('.drawer-body'); body.scrollTop = body.scrollHeight; })()`);
      await sleep(200);
      await screenshot(page, 'w' + W + '-drawer-bottom.png');
    }
    // close drawer
    await page.evaluate(`(async () => { const d = ${D}; d.settingsOpen = false; await new Promise(r => setTimeout(r, 260)); })()`);

    /* location modal */
    await page.evaluate(`(async () => { const d = ${D}; d.openLocation(); await new Promise(r => setTimeout(r, 320)); const det = document.querySelector('.modal details'); if (det) det.open = true; })()`);
    await sleep(220);
    const modal = await page.evaluate(`(() => {
      const m = document.querySelector('.modal'); const r = m.getBoundingClientRect(); const body = m.querySelector('.modal-body'); const html = getComputedStyle(document.documentElement); const bs = getComputedStyle(document.body);
      const inputs = [...m.querySelectorAll('input')].filter(e => e.offsetParent !== null);
      const over = [];
      for (const el of m.querySelectorAll('*')) { const er = el.getBoundingClientRect(); if (er.width > 0 && er.height > 0 && (er.right > r.right + 0.8 || er.left < r.left - 0.8)) over.push({ tag: el.tagName, cls: String(el.className).slice(0, 50), text: (el.textContent || '').slice(0, 24), right: Math.round(er.right), left: Math.round(er.left) }); }
      const buttons = [...m.querySelectorAll('button')].filter(e => e.offsetParent !== null).map(e => { const br = e.getBoundingClientRect(); return { text: (e.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 28), w: Math.round(br.width), h: Math.round(br.height), right: Math.round(br.right) }; });
      return {
        rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }, vw: window.innerWidth, vh: window.innerHeight,
        bodyClientWidth: body.clientWidth, bodyScrollWidth: body.scrollWidth, bodyClientHeight: body.clientHeight, bodyScrollHeight: body.scrollHeight,
        inputFontSizes: [...new Set(inputs.map(e => getComputedStyle(e).fontSize))], buttonHeights: buttons.map(b => b.h), buttons,
        overflows: over.slice(0, 8), modalOpenClass: document.documentElement.classList.contains('modal-open'), bodyOverflow: bs.overflow, htmlOverflow: html.overflow,
        currentSummary: m.textContent.includes('Thiruvananthapuram'), modalScrollable: body.scrollHeight > body.clientHeight
      };
    })()`);
    check(W + 'px: location modal fits viewport, no horizontal spill', modal.rect.left >= -0.5 && modal.rect.right <= W + 0.6 && modal.rect.top >= -0.5 && modal.rect.bottom <= H + 0.5 && modal.overflows.length === 0 && modal.bodyScrollWidth <= modal.bodyClientWidth + 1, modal);
    check(W + 'px: location modal scrolls internally when content is tall', modal.bodyScrollHeight <= modal.bodyClientHeight || (modal.modalScrollable && modal.bodyOverflow !== 'visible'), modal);
    check(W + 'px: modal shown with stored current location summary', modal.currentSummary, modal.currentSummary);
    check(W + 'px: modal locks background scroll', modal.modalOpenClass && modal.bodyOverflow === 'hidden' && modal.htmlOverflow === 'hidden', { cls: modal.modalOpenClass, body: modal.bodyOverflow, html: modal.htmlOverflow });
    if (W <= 640) check(W + 'px: location inputs are 16px+', modal.inputFontSizes.every(f => parseFloat(f) >= 16), modal.inputFontSizes);
    console.log('  modal: ' + Math.round(modal.rect.width) + 'x' + Math.round(modal.rect.height) + ' at ' + Math.round(modal.rect.left) + ',' + Math.round(modal.rect.top) + ', body ' + modal.bodyClientWidth + '/' + modal.bodyScrollWidth + ' scrollH ' + modal.bodyScrollHeight + '/' + modal.bodyClientHeight + ', input font ' + modal.inputFontSizes.join(',') + ', buttons ' + modal.buttons.map(b => b.text + ':' + b.w + 'x' + b.h).join(' | '));
    await screenshot(page, 'w' + W + '-modal.png');
    // close modal
    await page.evaluate(`(async () => { const d = ${D}; d.locationOpen = false; await new Promise(r => setTimeout(r, 280)); window.scrollTo(0, 0); })()`);
    await sleep(200);
    const unlocked = await page.evaluate(`(() => ({ cls: document.documentElement.classList.contains('modal-open'), body: getComputedStyle(document.body).overflow, scrollWidth: document.documentElement.scrollWidth, vw: window.innerWidth }))()`);
    check(W + 'px: closing modal restores scrolling and no overflow', !unlocked.cls && unlocked.body !== 'hidden' && unlocked.scrollWidth <= W + 0.5, unlocked);
  }

  console.log('\nRuntime errors: ' + (page.errors.length ? '\n' + page.errors.join('\n') : 'none'));
  if (page.errors.length) failures += page.errors.length;
  console.log('\n===== MOBILE AUDIT: ' + (failures === 0 ? 'ALL CHECKS PASSED' : failures + ' FAILURE(S)') + ' =====');
  console.log('Screenshots in: ' + OUT);
  page.ws.close();
  try { chrome.kill(); } catch (e) {}
  setTimeout(() => process.exit(failures ? 1 : 0), 400);
})().catch((e) => { console.error('AUDIT HARNESS ERROR', e); try { chrome.kill(); } catch (_) {} setTimeout(() => process.exit(2), 400); });
