const adhan = require('../lib/adhan.umd.min.js');
const PRAYERS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];

function paramsFor(method) {
  if (method === 'shia') {
    const p = adhan.CalculationMethod.Other();
    p.fajrAngle = 16; p.ishaAngle = 14; p.maghribAngle = 4;
    return p;
  }
  if (method === 'tehran') return adhan.CalculationMethod.Tehran();
  if (method === 'umm') return adhan.CalculationMethod.UmmAlQura();
  if (method === 'mwl') return adhan.CalculationMethod.MuslimWorldLeague();
  if (method === 'karachi') return adhan.CalculationMethod.Karachi();
  if (method === 'isna') return adhan.CalculationMethod.NorthAmerica();
  if (method === 'egypt') return adhan.CalculationMethod.Egyptian();
  if (method === 'moonsight') return adhan.CalculationMethod.MoonsightingCommittee();
  if (method === 'singapore') return adhan.CalculationMethod.Singapore();
  if (method === 'turkey') return adhan.CalculationMethod.Turkey();
  throw new Error('unknown ' + method);
}

const fmt = (d, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
const fmtS = (d, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(d);
const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

const cases = [
  // label, lat, lng, tz, isoDate, adhanMethod, madhab, aladhanMethod, aladhanLatLng
  ['Dhaka 20 Dec Karachi', 23.8103, 90.4125, 'Asia/Dhaka', '2026-12-20', 'karachi', 'shafi', 1],
  ['Makkah 20 Dec UmmAlQura', 21.4225, 39.8262, 'Asia/Riyadh', '2026-12-20', 'umm', 'shafi', 4],
  ['London 21 Jun MWL', 51.5074, -0.1278, 'Europe/London', '2026-06-21', 'mwl', 'shafi', 3],
  ['London 21 Jun Moonsighting', 51.5074, -0.1278, 'Europe/London', '2026-06-21', 'moonsight', 'shafi', 3],
  ['London 20 Dec Moonsighting', 51.5074, -0.1278, 'Europe/London', '2026-12-20', 'moonsight', 'shafi', 3],
  ['New York 21 Jun ISNA', 40.7128, -74.006, 'America/New_York', '2026-06-21', 'isna', 'shafi', 2],
  ['Cairo 20 Dec Egyptian', 30.0444, 31.2357, 'Africa/Cairo', '2026-12-20', 'egypt', 'shafi', 5],
  ['Tehran 20 Dec Tehran', 35.6892, 51.389, 'Asia/Tehran', '2026-12-20', 'tehran', 'shafi', 7],
  ['Qum 20 Dec Shia Ithna Ashari', 34.64, 50.876, 'Asia/Tehran', '2026-12-20', 'shia', 'shafi', 0],
  ['Karachi 20 Dec Hanafi Asr', 24.8607, 67.0011, 'Asia/Karachi', '2026-12-20', 'karachi', 'hanafi', 1],
  ['Singapore 20 Dec MUIS', 1.3521, 103.8198, 'Asia/Singapore', '2026-12-20', 'singapore', 'shafi', 11],
  ['Istanbul 20 Dec Turkey', 41.0082, 28.9784, 'Europe/Istanbul', '2026-12-20', 'turkey', 'shafi', 13],
  ['Tromso 21 Jun MWL high-lat', 69.6492, 18.9553, 'Europe/Oslo', '2026-06-21', 'mwl', 'shafi', 3],
  ['Sydney 20 Dec MWL (DST)', -33.8688, 151.2093, 'Australia/Sydney', '2026-12-20', 'mwl', 'shafi', 3],
  ['Auckland 20 Dec MWL (DST)', -36.8485, 174.7633, 'Pacific/Auckland', '2026-12-20', 'mwl', 'shafi', 3],
  ['Tokyo 20 Dec MWL', 35.6762, 139.6503, 'Asia/Tokyo', '2026-12-20', 'mwl', 'shafi', 3],
];

async function aladhan(lat, lng, iso, method) {
  const [y, m, d] = iso.split('-');
  const url = `https://api.aladhan.com/v1/timings/${d}-${m}-${y}?latitude=${lat}&longitude=${lng}&method=${method}`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(25000) });
    if (!r.ok) return { error: 'HTTP ' + r.status };
    const j = await r.json();
    return { t: j.data.timings, tz: j.data.meta.timezone };
  } catch (e) { return { error: String(e.message || e) }; }
}

(async () => {
  for (const [label, lat, lng, tz, iso, method, madhab, aMethod] of cases) {
    const [y, m, d] = iso.split('-').map(Number);
    const date = new Date(y, m - 1, d, 12);
    const coords = new adhan.Coordinates(lat, lng);
    const p = paramsFor(method);
    p.madhab = madhab === 'hanafi' ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
    p.highLatitudeRule = adhan.HighLatitudeRule.recommended(coords);
    p.polarCircleResolution = adhan.PolarCircleResolution.AqrabBalad;
    let pt;
    try { pt = new adhan.PrayerTimes(coords, date, p); } catch (e) { console.log(label, 'CALC ERROR', e.message); continue; }
    const ours = {};
    for (const k of PRAYERS) ours[k] = pt[k] instanceof Date && !isNaN(pt[k]) ? fmt(pt[k], tz) : 'INVALID';
    const oursS = fmtS(pt.dhuhr, tz);
    let ref = '-';
    if (aMethod !== null) {
      const a = await aladhan(lat, lng, iso, aMethod);
      if (a.error) ref = 'aladhan err ' + a.error;
      else {
        const KEY = { fajr: 'Fajr', sunrise: 'Sunrise', dhuhr: 'Dhuhr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha' };
        const diffs = PRAYERS.map(k => { const ov = toMin(ours[k]); const rv = toMin(String(a.t[KEY[k]]).slice(0, 5)); const d = ov - rv; return k + ':' + (d === 0 ? '0' : (d > 0 ? '+' : '') + d); });
        ref = diffs.join(' ') + ' | refTz=' + a.tz;
      }
    }
    console.log(`\n${label} [${method}/${madhab}] -> ours ${PRAYERS.map(k => k + ' ' + ours[k]).join(', ')} (dhuhr sec=${oursS})`);
    console.log('  diff vs aladhan(min): ' + ref);
  }
})();
