const { spawn } = require('child_process');
const path = require('path'); const os = require('os');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9346; const URL_APP = 'file:///C:/Users/user/repo/prayer-time/index.html';
const profile = path.join(os.tmpdir(), 'salah-probe-' + Date.now());
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const D = `Alpine.$data(document.querySelector('[x-data]'))`;
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--window-size=1280,1000', 'about:blank'], { stdio: 'ignore' });
async function connect(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const p = new Map();
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && p.has(m.id)) { const q = p.get(m.id); p.delete(m.id); m.error ? q.reject(new Error(JSON.stringify(m.error))) : q.resolve(m.result); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const mid = ++id; p.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params })); });
  const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result.value; };
  await send('Runtime.enable'); await send('Page.enable'); return { send, evaluate, ws };
}
(async () => {
  for (let i = 0; i < 100; i++) { try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); if (r.ok) break; } catch (e) {} await sleep(200); }
  const t = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(URL_APP), { method: 'PUT' })).json();
  const page = await connect(t);
  for (let i = 0; i < 150; i++) { try { const ok = await page.evaluate(`(() => { const el = document.querySelector('[x-data]'); if (!el || !window.Alpine || !window.adhan) return false; const d = Alpine.$data(el); return !!d && !d.booting && !!d.dayTimes; })()`); if (ok) break; } catch (e) {} await sleep(150); }
  await page.evaluate(`(async () => { const d = ${D}; d.applyLocation({ name: 'Thiruvananthapuram', region: 'Kerala', country: 'India', lat: 8.5241, lng: 76.9366, timezone: 'Asia/Kolkata', source: 'search' }); d.settings.showSeconds = true; d.recalculate(); await document.fonts.ready; })()`);
  await sleep(300);
  const widths = [320, 340, 360, 375, 390, 414, 430, 480, 540, 640, 700, 768, 900, 1024, 1100, 1180, 1280, 1440, 1600, 1920];
  console.log('width | mobile | cols | cardInner | maxNeed(noSec) | maxNeed(sec) | timeFont(noSec/sec) | nameW max | timeW max | extrasCols | extraInner/need(sec)');
  for (const W of widths) {
    const mobile = W < 1024;
    await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: 900, deviceScaleFactor: 1, mobile, screenWidth: W, screenHeight: 900 });
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 5 });
    await sleep(280);
    const out = await page.evaluate(`(() => {
      const d = ${D};
      const style = document.createElement('style'); style.id = 'probe-style'; style.textContent = '.prayer-time{white-space:nowrap !important}'; document.head.appendChild(style);
      const probe = (showSec) => {
        if (d.settings.showSeconds !== showSec) { d.settings.showSeconds = showSec; d.recalculate(); }
        const cards = [...document.querySelectorAll('.prayer-card')];
        const rows = cards.map(c => {
          const cs = getComputedStyle(c); const inner = c.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
          const name = c.querySelector('p.truncate'); const time = c.querySelector('.prayer-time');
          return { inner, name: name.scrollWidth, time: time.scrollWidth, timeFont: parseFloat(getComputedStyle(time).fontSize), need: name.scrollWidth + 8 + time.scrollWidth, nameText: name.textContent, timeText: time.textContent };
        });
        return { inner: rows[0].inner, maxNeed: Math.max(...rows.map(r => r.need)), maxName: Math.max(...rows.map(r => r.name)), maxTime: Math.max(...rows.map(r => r.time)), timeFont: rows[0].timeFont, cols: getComputedStyle(cards[0].parentElement).gridTemplateColumns.split(' ').length, rows };
      };
      const no = probe(false); const sec = probe(true);
      const exts = [...document.querySelectorAll('.extra-card')]; const ecs = getComputedStyle(exts[0]); const einner = exts[0].clientWidth - parseFloat(ecs.paddingLeft) - parseFloat(ecs.paddingRight);
      const eRows = exts.map(c => { const kids = [...c.children]; const textCol = kids[kids.length - 1]; const t = textCol.querySelectorAll('p')[1]; const icon = kids[0]; const avail = textCol.clientWidth; return { avail, timeW: t.scrollWidth, need: t.scrollWidth, timeH: Math.round(t.getBoundingClientRect().height), text: t.textContent }; });
      return { no, sec, extraCols: getComputedStyle(exts[0].parentElement).gridTemplateColumns.split(' ').length, einner, eMaxNeed: Math.max(...eRows.map(r => r.timeW)), eMinAvail: Math.min(...eRows.map(r => r.avail)), eTimeH: eRows[0].timeH };
    })()`);
    console.log(W + ' | ' + mobile + ' | ' + out.no.cols + ' | ' + out.no.inner + ' | ' + out.no.maxNeed + ' (n' + out.no.maxName + '+t' + out.no.maxTime + ' f' + out.no.timeFont + ') | ' + out.sec.maxNeed + ' (n' + out.sec.maxName + '+t' + out.sec.maxTime + ' f' + out.sec.timeFont + ') | ' + out.extraCols + ' | ' + out.eMinAvail + '/' + out.eMaxNeed + ' h' + out.eTimeH);
  }
  page.ws.close(); try { chrome.kill(); } catch (e) {}
  setTimeout(() => process.exit(0), 300);
})().catch(e => { console.error(e); try { chrome.kill(); } catch (_) {} setTimeout(() => process.exit(1), 300); });
