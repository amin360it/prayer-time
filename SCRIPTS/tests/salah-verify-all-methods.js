const adhan = require('../lib/adhan.umd.min.js');
const PRAYERS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
const ALADHAN_KEY = { fajr: 'Fajr', sunrise: 'Sunrise', dhuhr: 'Dhuhr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha' };

// mirror app METHODS (kind preset ones built with Other())
const M = {
  Karachi: 1, MuslimWorldLeague: 3, Egyptian: 5, NorthAmerica: 2, UmmAlQura: 4, Dubai: 16, Kuwait: 9, Qatar: 10,
  Singapore: 11, Turkey: 13, Tehran: 7, MoonsightingCommittee: 15, ShiaIthnaAshari: 0,
  JAKIM: 17, Kemenag: 20, Gulf: 8, Tunisia: 18, Algeria: 19, Morocco: 21, Jordan: 23, France: 12, Russia: 14, Portugal: 22
};
const PRESETS = {
  ShiaIthnaAshari: { fajr: 16, isha: 14, maghribAngle: 4 },
  JAKIM: { fajr: 20, isha: 18 }, Kemenag: { fajr: 20, isha: 18 }, Gulf: { fajr: 19.5, ishaInterval: 90 },
  Tunisia: { fajr: 18, isha: 18 }, Algeria: { fajr: 18, isha: 17 }, Morocco: { fajr: 19, isha: 17 },
  Jordan: { fajr: 18, isha: 18 }, France: { fajr: 12, isha: 12 }, Russia: { fajr: 16, isha: 15 }, Portugal: { fajr: 18, isha: 17 }
};
function buildParams(id, coords) {
  const p = PRESETS[id] ? adhan.CalculationMethod.Other() : adhan.CalculationMethod[id]();
  if (PRESETS[id]) {
    const m = PRESETS[id];
    p.fajrAngle = m.fajr;
    if (m.ishaInterval) p.ishaInterval = m.ishaInterval; else p.ishaAngle = m.isha;
    if (m.maghribAngle) p.maghribAngle = m.maghribAngle;
  }
  p.madhab = adhan.Madhab.Shafi;
  p.highLatitudeRule = adhan.HighLatitudeRule.recommended(coords);
  p.polarCircleResolution = adhan.PolarCircleResolution.AqrabBalad;
  p.shafaq = 'general';
  return p;
}
const fmt = (d, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

async function aladhan(lat, lng, iso, method) {
  const [y, m, d] = iso.split('-');
  const url = `https://api.aladhan.com/v1/timings/${d}-${m}-${y}?latitude=${lat}&longitude=${lng}&method=${method}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return (await r.json()).data.timings;
}

(async () => {
  const places = [
    ['Dhaka', 23.8103, 90.4125, 'Asia/Dhaka', '2026-12-20'],
    ['London', 51.5074, -0.1278, 'Europe/London', '2026-12-20'],
  ];
  for (const [place, lat, lng, tz, iso] of places) {
    console.log('\n=== ' + place + ' ' + iso + ' ===');
    const [y, m, d] = iso.split('-').map(Number);
    const coords = new adhan.Coordinates(lat, lng);
    for (const id of Object.keys(M)) {
      const pt = new adhan.PrayerTimes(coords, new Date(y, m - 1, d, 12), buildParams(id, coords));
      const ours = {}; for (const k of PRAYERS) ours[k] = fmt(pt[k], tz);
      try {
        const t = await aladhan(lat, lng, iso, M[id]);
        const diffs = PRAYERS.map(k => toMin(ours[k]) - toMin(String(t[ALADHAN_KEY[k]]).slice(0, 5)));
        const max = Math.max(...diffs.map(Math.abs));
        console.log((max <= 1 ? 'OK  ' : 'DIFF') + ' ' + id.padEnd(22) + ' max=' + max + ' [' + diffs.join(',') + ']');
      } catch (e) { console.log('ERR  ' + id + ' ' + e.message); }
    }
  }
})();
