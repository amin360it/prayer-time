const { spawn } = require('child_process');
const { CHROME, APP_URL: URL_APP, profileDir, stopChrome } = require('../lib/paths');
const PORT = 9352;
const profile = profileDir('measure-days');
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
  await page.evaluate(`(async () => { const d = ${D}; d.applyLocation({ name: 'Thiruvananthapuram', region: 'Kerala', country: 'India', lat: 8.5241, lng: 76.9366, timezone: 'Asia/Kolkata', source: 'search' }); d.notice=''; d.settings.showSeconds = true; d.recalculate(); d.tab = '30days'; await document.fonts.ready; await new Promise(r => setTimeout(r, 300)); })()`);
  const variants = [
    ['current', ''],
    ['B .8rem pad.45', `.times-days td { font-size:.8rem !important; } .times-days td, .times-days th { padding-left:.45rem !important; padding-right:.45rem !important; }`],
    ['C .78rem pad.42 ls-.02', `.times-days td { font-size:.78rem !important; letter-spacing:-.02em; } .times-days td, .times-days th { padding-left:.42rem !important; padding-right:.42rem !important; }`],
    ['D .74rem pad.4', `.times-days td { font-size:.74rem !important; letter-spacing:-.01em; } .times-days td, .times-days th { padding-left:.4rem !important; padding-right:.4rem !important; }`],
    ['E .72rem pad.35', `.times-days td { font-size:.72rem !important; } .times-days td, .times-days th { padding-left:.35rem !important; padding-right:.35rem !important; }`],
    ['F .76rem pad.4 date compact', `.times-days td { font-size:.76rem !important; letter-spacing:-.015em; } .times-days td, .times-days th { padding-left:.4rem !important; padding-right:.4rem !important; } .times-days td:first-child { font-size:.78rem !important; } .times-days td:first-child .rounded-full { display:none !important; }`]
  ];
  for (const W of [1024, 1200, 1280]) {
    await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: 900, deviceScaleFactor: 1, mobile: false, screenWidth: W, screenHeight: 900 });
    await sleep(250);
    for (const [name, css] of variants) {
      const out = await page.evaluate(`(async () => {
        const style = document.getElementById('probe-days') || document.createElement('style'); style.id = 'probe-days'; style.textContent = ${JSON.stringify(css)}; document.head.appendChild(style);
        await new Promise(r => setTimeout(r, 90));
        const table = document.querySelector('.times-days'); const wrap = table.parentElement;
        const row = table.querySelector('tbody tr'); const cells = [...row.querySelectorAll('td')];
        const ths = [...table.querySelectorAll('thead th')];
        return { tableW: Math.round(table.getBoundingClientRect().width), scrollW: wrap.scrollWidth, clientW: wrap.clientWidth, cols: cells.map(c => Math.round(c.getBoundingClientRect().width) + '/' + c.scrollWidth), ths: ths.map(c => Math.round(c.getBoundingClientRect().width)), font: getComputedStyle(cells[1]).fontSize, dateFont: getComputedStyle(cells[0]).fontSize };
      })()`);
      console.log(W, name.padEnd(28), 'table=' + out.tableW, 'wrapSW=' + out.scrollW, 'wrapCW=' + out.clientW, out.scrollW <= out.clientW ? 'FITS' : 'scroll+' + (out.scrollW - out.clientW), 'font=' + out.font, 'cols=' + out.cols.join(','));
    }
  }
  page.ws.close(); try { stopChrome(chrome); } catch (e) {}
  setTimeout(() => process.exit(0), 300);
})().catch(e => { console.error(e); try { stopChrome(chrome); } catch (_) {} setTimeout(() => process.exit(1), 300); });
