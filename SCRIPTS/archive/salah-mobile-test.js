const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = path.join(os.tmpdir(), 'salah-cdp-mobile-' + Date.now());
const port = 9334;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--window-size=1200,900', 'about:blank'], { stdio: 'ignore' });

async function main() {
  for (let i = 0; i < 60; i++) { try { const r = await fetch('http://127.0.0.1:' + port + '/json/version'); if (r.ok) break; } catch (e) {} await sleep(250); }
  const t = await (await fetch('http://127.0.0.1:' + port + '/json/new?' + encodeURIComponent('file:///C:/Users/user/repo/prayer-time/index.html'), { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const errors = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(m.params.exceptionDetails).slice(0, 400));
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const mid = ++id; pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params })); });
  const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result.value; };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(6500);
  const info = await evalJs(`(() => { const d = Alpine.$data(document.querySelector('[x-data]')); const el = document.scrollingElement; return { innerWidth: window.innerWidth, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, booting: d.booting, method: d.settings.method, loc: d.location.name, next: d.nextPrayer.name + ' ' + d.nextPrayer.time, docHeight: el.scrollHeight, wide: [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > window.innerWidth + 1 && getComputedStyle(e).position !== 'fixed').slice(0, 8).map(e => (e.tagName + '.' + (e.className && e.className.baseVal === undefined ? String(e.className).slice(0, 60) : '')).trim() + '@' + Math.round(e.getBoundingClientRect().right)) }; })()`);
  console.log(JSON.stringify(info, null, 1));
  const lm = await send('Page.getLayoutMetrics');
  const h = Math.min(Math.ceil(lm.cssContentSize.height), 3600);
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 390, height: h, scale: 1 } });
  fs.writeFileSync(path.join(os.tmpdir(), 'salah-mobile-cdp.png'), Buffer.from(shot.data, 'base64'));
  // open drawer on mobile
  await evalJs(`document.querySelector('button[title="Settings"]').click()`);
  await sleep(700);
  const s2 = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(os.tmpdir(), 'salah-mobile-settings.png'), Buffer.from(s2.data, 'base64'));
  console.log('ERRORS', errors.length ? errors : 'none');
  ws.close();
}
main().catch(e => { console.error('ERR', e); process.exitCode = 1; }).finally(() => { try { chrome.kill(); } catch (e) {} setTimeout(() => process.exit(process.exitCode || 0), 400); });
