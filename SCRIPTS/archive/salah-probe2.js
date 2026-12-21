const { spawn } = require('child_process');
const { CHROME, APP_URL: URL_APP, profileDir } = require('../lib/paths');
const PORT = 9347;
const profile = profileDir('probe2');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const D = `Alpine.$data(document.querySelector('[x-data]'))`;
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--window-size=1280,1000', 'about:blank'], { stdio: 'ignore' });
async function connect(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const p = new Map();
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && p.has(m.id)) { const q = p.get(m.id); p.delete(m.id); m.error ? q.reject(new Error(JSON.stringify(m.error))) : q.resolve(m.result); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const mid = ++id; p.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params })); });
  const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 700)); return r.result.value; };
  await send('Runtime.enable'); await send('Page.enable'); return { send, evaluate, ws };
}
(async () => {
  for (let i = 0; i < 100; i++) { try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); if (r.ok) break; } catch (e) {} await sleep(200); }
  const t = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(URL_APP), { method: 'PUT' })).json();
  const page = await connect(t);
  for (let i = 0; i < 150; i++) { try { const ok = await page.evaluate(`(() => { const el = document.querySelector('[x-data]'); if (!el || !window.Alpine || !window.adhan) return false; const d = Alpine.$data(el); return !!d && !d.booting && !!d.dayTimes; })()`); if (ok) break; } catch (e) {} await sleep(150); }
  await page.evaluate(`(async () => { const d = ${D}; d.applyLocation({ name: 'Thiruvananthapuram', region: 'Kerala', country: 'India', lat: 8.5241, lng: 76.9366, timezone: 'Asia/Kolkata', source: 'search' }); d.tab = 'today'; await document.fonts.ready; })()`);
  const widths = [300, 320, 340, 360, 375, 380, 381, 390, 400, 410, 414, 420, 430, 480, 540, 600, 639, 640, 700, 768, 900, 1024, 1100, 1180, 1279, 1280, 1366, 1440, 1600, 1920];
  console.log('width | sec | cols | cardW | inner | needMax | nameMax | timeMax | timeFont | nameFont | extrasCols | extraTextAvail | extraNeed | ovf');
  for (const W of widths) {
    for (const sec of [false, true]) {
      await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: 900, deviceScaleFactor: 1, mobile: W < 1024, screenWidth: W, screenHeight: 900 });
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: W < 1024, maxTouchPoints: 5 });
      await sleep(160);
      const out = await page.evaluate(`(async () => {
        const d = ${D};
        d.settings.showSeconds = ${sec}; d.tab = 'today';
        await new Promise(r => setTimeout(r, 100));
        const style = document.getElementById('probe-nowrap') || document.createElement('style');
        style.id = 'probe-nowrap'; style.textContent = '.prayer-time{white-space:nowrap !important}'; document.head.appendChild(style);
        const cards = [...document.querySelectorAll('.prayer-card')];
        const rows = cards.map(c => {
          const cs = getComputedStyle(c); const r = c.getBoundingClientRect();
          const inner = r.width - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
          const name = c.querySelector('p.truncate'); const time = c.querySelector('.prayer-time');
          const nameW = (() => { const old = name.style.cssText; name.style.width = 'max-content'; name.style.flex = 'none'; const w = name.getBoundingClientRect().width; name.style.cssText = old; return w; })();
          const timeCS = getComputedStyle(time);
          return { name: name.textContent, time: time.textContent, inner, nameW, timeW: time.getBoundingClientRect().width, need: nameW + 8 + time.getBoundingClientRect().width, timeFont: parseFloat(timeCS.fontSize), nameFont: parseFloat(getComputedStyle(name).fontSize), text: time.textContent };
        });
        const exts = [...document.querySelectorAll('.extra-card')];
        const eRows = exts.map(c => { const t = c.querySelectorAll('p')[1]; const n = c.querySelectorAll('p')[0]; const col = t.parentElement; return { avail: col.clientWidth, timeW: t.scrollWidth, need: Math.max(t.scrollWidth, n.scrollWidth), timeH: t.getBoundingClientRect().height, timeFont: parseFloat(getComputedStyle(t).fontSize), name: n.textContent }; });
        const colW = getComputedStyle(cards[0].parentElement).gridTemplateColumns;
        return { cols: colW.split(' ').length, cardW: cards[0].getBoundingClientRect().width, inner: rows[0].inner, needMax: Math.max(...rows.map(r => r.need)), nameMax: Math.max(...rows.map(r => r.nameW)), timeMax: Math.max(...rows.map(r => r.timeW)), timeFont: rows[0].timeFont, nameFont: rows[0].nameFont, rows, extraCols: getComputedStyle(exts[0].parentElement).gridTemplateColumns.split(' ').length, eAvail: Math.min(...eRows.map(e => e.avail)), eNeed: Math.max(...eRows.map(e => e.need)), eRows };
      })()`);
      const bad = out.rows.filter(r => r.need > r.inner + 0.2).map(r => r.name + ':' + Math.ceil(r.need - r.inner));
      console.log([W, sec ? 'S' : '-', out.cols, Math.round(out.cardW * 10) / 10, Math.round(out.inner * 10) / 10, Math.round(out.needMax * 10) / 10, Math.round(out.nameMax * 10) / 10, Math.round(out.timeMax * 10) / 10, out.timeFont, out.nameFont, out.extraCols, out.eAvail, out.eNeed, bad.join(',') || 'ok'].join(' | '));
    }
  }
  page.ws.close(); try { chrome.kill(); } catch (e) {}
  setTimeout(() => process.exit(0), 300);
})().catch(e => { console.error(e); try { chrome.kill(); } catch (_) {} setTimeout(() => process.exit(1), 300); });
