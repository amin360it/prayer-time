const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = path.join(os.tmpdir(), 'salah-cdp-profile-' + Date.now());
const port = 9333;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + port,
  '--user-data-dir=' + profile, '--window-size=1440,1100', 'about:blank'
], { stdio: 'ignore' });

async function main() {
  let version = null;
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch('http://127.0.0.1:' + port + '/json/version'); if (r.ok) { version = await r.json(); break; } } catch (e) {}
    await sleep(250);
  }
  if (!version) throw new Error('Chrome did not start');
  const targetRes = await fetch('http://127.0.0.1:' + port + '/json/new?' + encodeURIComponent('file:///C:/Users/user/repo/prayer-time/index.html'), { method: 'PUT' });
  const target = await targetRes.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const events = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      events.push('EXCEPTION: ' + JSON.stringify(msg.params.exceptionDetails).slice(0, 700));
    } else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
      events.push('CONSOLE ' + msg.params.type + ': ' + msg.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 300));
    } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      events.push('LOG error: ' + msg.params.entry.text.slice(0, 300));
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id; pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(res.exceptionDetails).slice(0, 700));
    return res.result.value;
  };
  const shot = async (name) => {
    const res = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(os.tmpdir(), name), Buffer.from(res.data, 'base64'));
  };
  const data = `Alpine.$data(document.querySelector('[x-data]'))`;

  await sleep(6500);
  const summary = await evaluate(`(() => { const d = ${data}; return {
    booting: d.booting, fatal: d.fatal, error: d.error, notice: d.notice,
    location: d.location, method: d.settings.method, hour12: d.settings.hour12,
    next: d.nextPrayer, countdown: d.countdown, progress: Math.round(d.progress),
    cards: d.prayerCards.map(p => p.name + ' ' + p.time + (p.isNext ? ' [NEXT]' : p.isCurrent ? ' [NOW]' : '')),
    extras: d.extras.map(e => e.name + ': ' + e.time),
    comparisonCount: d.comparison.length, thirtyCount: d.thirtyDays.length,
    variance: d.variance, qibla: d.qibla, qiblaCardinal: d.qiblaCardinal,
    dayLength: d.dayLength, hijri: d.hijri, clock: d.clock, utc: d.utcOffsetLabel
  }; })()`);
  console.log('INITIAL', JSON.stringify(summary, null, 1));

  // ---- 30 days tab
  await evaluate(`document.querySelector('#today-heading').scrollIntoView({block:'start'})`);
  await sleep(300);
  await evaluate(`[...document.querySelectorAll('button[role="tab"]')].find(b => b.textContent.trim() === '30 days').click()`);
  await sleep(600);
  const days = await evaluate(`(() => { const d = ${data}; return { tab: d.tab, shown: d.thirtyDays.filter(r => r.fajr !== '—').length, first: d.thirtyDays[0], last: d.thirtyDays[29], label: d.thirtyDayLabel }; })()`);
  console.log('THIRTY_DAYS', JSON.stringify(days));
  await shot('salah-30days.png');

  // ---- Settings drawer
  await evaluate(`window.scrollTo(0,0)`);
  await sleep(300);
  await evaluate(`document.querySelector('button[title="Settings"]').click()`);
  await sleep(700);
  await shot('salah-settings.png');
  const drawer = await evaluate(`(() => { const d = ${data}; return { open: d.settingsOpen, major: d.majorMethods.length, regional: d.regionalMethods.length, custom: d.customMethods.length }; })()`);
  console.log('DRAWER', JSON.stringify(drawer));

  // Hanafi -> Asr changes
  const asrBefore = await evaluate(`(${data}).prayerCards.find(p => p.key === 'asr').time`);
  await evaluate(`[...document.querySelectorAll('.radio-row')].find(b => b.textContent.includes('Hanafi Juristic')).click()`);
  await sleep(500);
  const hanafi = await evaluate(`(() => { const d = ${data}; return { madhab: d.settings.madhab, asr: d.prayerCards.find(p => p.key === 'asr').time, method: d.settings.method }; })()`);
  console.log('HANAFI', JSON.stringify({ asrBefore, ...hanafi }));

  // Method selection via click
  await evaluate(`[...document.querySelectorAll('.radio-row')].find(b => b.textContent.includes('Moonsighting Committee')).click()`);
  await sleep(700);
  const method = await evaluate(`(() => { const d = ${data}; return { method: d.settings.method, methodCustomized: d.methodCustomized, isha: d.prayerCards.find(p => p.key === 'isha').time, selectedRows: d.comparison.filter(r => r.selected).map(r => r.id), stored: JSON.parse(localStorage.getItem('salah.settings.v1')).method }; })()`);
  console.log('METHOD', JSON.stringify(method));
  await shot('salah-settings-selected.png');

  // Reset preferences -> country default (Bangladesh -> Karachi if IP loc is Dhaka)
  await evaluate(`[...document.querySelectorAll('.drawer button')].find(b => b.textContent.trim() === 'Reset preferences').click()`);
  await sleep(700);
  const reset = await evaluate(`(() => { const d = ${data}; return { method: d.settings.method, madhab: d.settings.madhab, methodCustomized: d.methodCustomized, toast: d.toast, country: d.location.country }; })()`);
  console.log('RESET', JSON.stringify(reset));

  // Close drawer
  await evaluate(`document.querySelector('.drawer button[aria-label="Close settings"]').click()`);
  await sleep(500);

  // ---- Location modal: search + choose
  await evaluate(`document.querySelector('.location-chip').click()`);
  await sleep(500);
  await evaluate(`(() => { const d = ${data}; d.searchQuery = 'London'; return d.searchCities(); })()`);
  await sleep(2200);
  const results = await evaluate(`(() => { const d = ${data}; return { searching: d.searching, count: d.searchResults.length, first3: d.searchResults.slice(0,3).map(c => c.name + ' / ' + c.sub + ' / ' + c.timezone), error: d.searchError }; })()`);
  console.log('SEARCH', JSON.stringify(results));
  await shot('salah-location.png');

  if (results.count > 0) {
    await evaluate(`document.querySelector('.result-btn').click()`);
    await sleep(1200);
    const chosen = await evaluate(`(() => { const d = ${data}; return { open: d.locationOpen, location: d.location, method: d.settings.method, approximate: d.approximate, toast: d.toast, cards: d.prayerCards.map(p => p.name + ' ' + p.time), storedLocation: JSON.parse(localStorage.getItem('salah.location.v1')) }; })()`);
    console.log('CHOSEN', JSON.stringify(chosen));
    await evaluate(`window.scrollTo(0,0)`);
    await sleep(400);
    await shot('salah-london.png');
  }

  // ---- high latitude + 24h + custom checks through state and UI re-render
  const hl = await evaluate(`(() => { const d = ${data}; d.setHour12(false); d.setMethod('Custom'); d.settings.customFajr = 15; d.settings.customIsha = 15; d.onSettingsChange(); return { hour12: d.settings.hour12, fajr: d.prayerCards.find(p => p.key === 'fajr').time, fmt: d.formatTime(d.dayTimes.fajr), method: d.settings.method, custom: d.methodSummary }; })()`);
  console.log('CUSTOM_24H', JSON.stringify(hl));
  await sleep(500);

  // ---- Manual coordinates
  await evaluate(`(() => { const d = ${data}; d.openLocation(); d.manualLat = 21.4225; d.manualLng = 39.8262; return d.applyManual(); })()`);
  await sleep(2500);
  const manual = await evaluate(`(() => { const d = ${data}; return { name: d.location.name, tz: d.location.timezone, methodKept: d.settings.method, fajr: d.prayerCards.find(p => p.key === 'fajr') ? d.prayerCards.find(p => p.key === 'fajr').time : null, error: d.error, searchError: d.searchError }; })()`);
  console.log('MANUAL', JSON.stringify(manual));

  console.log('EVENTS', events.length ? JSON.stringify(events, null, 1) : 'none');
  ws.close();
}

main().catch(e => { console.error('TEST ERROR', e); process.exitCode = 1; }).finally(() => { try { chrome.kill(); } catch (e) {} setTimeout(() => process.exit(process.exitCode || 0), 500); });
