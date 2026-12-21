const { spawn } = require('child_process');
const fs = require('fs'); const path = require('path');
const { CHROME, APP_URL: URL_APP, SCREENSHOTS, profileDir } = require('../lib/paths');
const PORT = 9349;
const OUT = path.join(SCREENSHOTS, 'cards'); fs.mkdirSync(OUT, { recursive: true });
const profile = profileDir('cards');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const D = `Alpine.$data(document.querySelector('[x-data]'))`;
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--window-size=1280,1000', 'about:blank'], { stdio: 'ignore' });
async function connect(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const p = new Map();
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && p.has(m.id)) { const q = p.get(m.id); p.delete(m.id); m.error ? q.reject(new Error(JSON.stringify(m.error))) : q.resolve(m.result); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const mid = ++id; p.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params })); setTimeout(() => { if (p.has(mid)) { p.delete(mid); reject(new Error('CDP timeout: ' + method)); } }, 15000); });
  const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 700)); return r.result.value; };
  await send('Runtime.enable'); await send('Page.enable'); return { send, evaluate, ws };
}
(async () => {
  console.log('launching...');
  for (let i = 0; i < 100; i++) { try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); if (r.ok) break; } catch (e) {} await sleep(200); }
  console.log('chrome up');
  const t = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(URL_APP), { method: 'PUT' })).json();
  console.log('target', !!t.webSocketDebuggerUrl);
  const page = await connect(t);
  console.log('ws connected');
  for (let i = 0; i < 160; i++) { try { const ok = await page.evaluate(`(() => { const el = document.querySelector('[x-data]'); if (!el || !window.Alpine || !window.adhan) return false; const d = Alpine.$data(el); return !!d && !d.booting && !!d.dayTimes; })()`); if (ok) break; } catch (e) {} await sleep(150); }
  console.log('ready');
  await page.evaluate(`(async () => { const d = ${D}; d.applyLocation({ name: 'Thiruvananthapuram', region: 'Kerala', country: 'India', lat: 8.5241, lng: 76.9366, timezone: 'Asia/Kolkata', source: 'search' }); d.notice=''; d.error=''; d.storageWarning=false; await document.fonts.ready; })()`);
  console.log('location set');
  const cases = [
    [320, 740, true, false], [320, 740, true, true], [340, 740, true, true], [360, 740, true, true], [390, 844, true, false], [390, 844, true, true],
    [400, 844, true, true], [430, 844, true, true], [768, 900, true, true], [1280, 900, false, true], [1280, 900, false, false]
  ];
  for (const [W, H, mobile, sec] of cases) {
    console.log('case', W, sec);
    await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile, screenWidth: W, screenHeight: H });
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 5 });
    await sleep(220);
    console.log('eval scroll');
    const clip = await page.evaluate(`(async () => {
      const d = ${D};
      document.documentElement.style.scrollBehavior = 'auto';
      d.settings.showSeconds = ${sec}; d.recalculate(); d.tab = 'today'; d.settingsOpen = false; d.locationOpen = false;
      await new Promise(r => setTimeout(r, 160));
      const sec = document.querySelector('.prayer-card').closest('section');
      const top = sec.getBoundingClientRect().top + window.scrollY;
      window.scrollTo(0, Math.max(0, top - 78));
      await new Promise(r => setTimeout(r, 160));
      return { top, scrollY: window.scrollY, rectTop: sec.getBoundingClientRect().top, vh: window.innerHeight, vw: window.innerWidth };
    })()`);
    console.log('scrolled', JSON.stringify(clip));
    const r = await page.send('Page.captureScreenshot', { format: 'png' });
    const name = 'cards-' + W + (sec ? '-sec' : '-nosec') + '.png';
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
    console.log('saved', name);
  }
  page.ws.close(); try { chrome.kill(); } catch (e) {}
  setTimeout(() => process.exit(0), 300);
})().catch(e => { console.error(e); try { chrome.kill(); } catch (_) {} setTimeout(() => process.exit(1), 300); });
