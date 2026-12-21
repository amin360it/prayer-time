/* =========================================================================
   Salah Times â€” prayer times, Qibla & every calculation method
   Calculation engine: Adhan.js 4.4.3 (astronomical algorithms, Jean Meeus)
   ========================================================================= */
const STORAGE_KEYS = { settings: 'salah.settings.v1', location: 'salah.location.v1' };

const METHODS = [
  // ---- Major, widely used conventions ----
  { id: 'Karachi', group: 'major', label: 'University of Islamic Sciences, Karachi', region: 'Pakistan Â· India Â· Bangladesh', rule: '18Â° / 18Â°',
    note: 'Widely used across South Asia. 18Â° twilight for both Fajr and Isha.' },
  { id: 'MuslimWorldLeague', group: 'major', label: 'Muslim World League', region: 'Europe Â· Far East Â· Americas', rule: '18Â° / 17Â°',
    note: 'Standard 18Â° Fajr and 17Â° Isha angles, used across Europe and much of the world.' },
  { id: 'Egyptian', group: 'major', label: 'Egyptian General Authority of Survey', region: 'Egypt Â· Africa', rule: '19.5Â° / 17.5Â°',
    note: '19.5Â° Fajr and 17.5Â° Isha, set by the Egyptian General Authority of Survey.' },
  { id: 'NorthAmerica', group: 'major', label: 'Islamic Society of North America', region: 'United States Â· Canada', rule: '15Â° / 15Â°',
    note: 'ISNA convention using 15Â° for both Fajr and Isha.' },
  { id: 'UmmAlQura', group: 'major', label: 'Umm al-Qura, Makkah', region: 'Saudi Arabia', rule: '18.5Â° / 90 min',
    note: '18.5Â° Fajr; Isha is fixed 90 minutes after Maghrib (add 30 min during Ramadan).' },
  { id: 'Dubai', group: 'major', label: 'Dubai (UAE)', region: 'United Arab Emirates', rule: '18.2Â° / 18.2Â°',
    note: '18.2Â° angles with built-in minute offsets used in the UAE.' },
  { id: 'Kuwait', group: 'major', label: 'Kuwait', region: 'Kuwait', rule: '18Â° / 17.5Â°',
    note: '18Â° Fajr and 17.5Â° Isha.' },
  { id: 'Qatar', group: 'major', label: 'Qatar', region: 'Qatar', rule: '18Â° / 90 min',
    note: '18Â° Fajr; Isha 90 minutes after Maghrib.' },
  { id: 'Singapore', group: 'major', label: 'Singapore (MUIS)', region: 'Singapore Â· Malaysia Â· Indonesia', rule: '20Â° / 18Â°',
    note: 'MUIS convention: 20Â° Fajr and 18Â° Isha, rounded up to the next minute.' },
  { id: 'Turkey', group: 'major', label: 'Diyanet (Turkey)', region: 'TÃ¼rkiye', rule: '18Â° / 17Â°',
    note: 'Approximation of the Turkish Diyanet method with built-in offsets.' },
  { id: 'Tehran', group: 'major', label: 'Institute of Geophysics, University of Tehran', region: 'Iran', rule: '17.7Â° / 14Â° Â· Maghrib 4.5Â°',
    note: '17.7Â° Fajr and 14Â° Isha; Maghrib when the sun is 4.5Â° below the horizon.' },
  { id: 'MoonsightingCommittee', group: 'major', label: 'Moonsighting Committee', region: 'North America Â· UK', rule: '18Â° / 18Â° seasonal',
    note: 'Seasonal twilight adjustment developed by Khalid Shaukat. Recommended for North America and the UK.' },
  { id: 'ShiaIthnaAshari', group: 'major', kind: 'preset', fajr: 16, isha: 14, maghribAngle: 4,
    label: 'Shia Ithna Ashari, Leva Research Institute, Qum', region: 'Iran Â· Iraq Â· Lebanon Â· India', rule: '16Â° / 14Â° Â· Maghrib 4Â°',
    note: 'Jafari convention: 16Â° Fajr, 14Â° Isha, and Maghrib when the sun is 4Â° below the horizon.' },

  // ---- Regional presets (computed from common published angles) ----
  { id: 'JAKIM', group: 'regional', kind: 'preset', fajr: 20, isha: 18, label: 'JAKIM (Malaysia)', region: 'Malaysia', rule: '20Â° / 18Â°',
    note: 'Malaysian Islamic Development Department convention: 20Â° Fajr, 18Â° Isha.' },
  { id: 'Kemenag', group: 'regional', kind: 'preset', fajr: 20, isha: 18, label: 'Kemenag (Indonesia)', region: 'Indonesia', rule: '20Â° / 18Â°',
    note: 'Indonesian Ministry of Religious Affairs convention: 20Â° Fajr, 18Â° Isha.' },
  { id: 'Gulf', group: 'regional', kind: 'preset', fajr: 19.5, ishaInterval: 90, label: 'Gulf Region', region: 'Gulf states', rule: '19.5Â° / 90 min',
    note: 'Gulf states convention: 19.5Â° Fajr, Isha 90 minutes after Maghrib.' },
  { id: 'Tunisia', group: 'regional', kind: 'preset', fajr: 18, isha: 18, label: 'Tunisia', region: 'Tunisia', rule: '18Â° / 18Â°',
    note: 'Tunisian convention using 18Â° for both Fajr and Isha.' },
  { id: 'Algeria', group: 'regional', kind: 'preset', fajr: 18, isha: 17, label: 'Algeria', region: 'Algeria', rule: '18Â° / 17Â°',
    note: 'Algerian convention: 18Â° Fajr, 17Â° Isha.' },
  { id: 'Morocco', group: 'regional', kind: 'preset', fajr: 19, isha: 17, label: 'Morocco', region: 'Morocco', rule: '19Â° / 17Â°',
    note: 'Moroccan convention: 19Â° Fajr, 17Â° Isha.' },
  { id: 'Jordan', group: 'regional', kind: 'preset', fajr: 18, isha: 18, label: 'Jordan', region: 'Jordan', rule: '18Â° / 18Â°',
    note: 'Jordanian convention using 18Â° for both Fajr and Isha.' },
  { id: 'France', group: 'regional', kind: 'preset', fajr: 12, isha: 12, label: 'France (UOIF)', region: 'France', rule: '12Â° / 12Â°',
    note: 'Union des Organisations Islamiques de France: 12Â° for both Fajr and Isha.' },
  { id: 'Russia', group: 'regional', kind: 'preset', fajr: 16, isha: 15, label: 'Russia', region: 'Russia', rule: '16Â° / 15Â°',
    note: 'Russian convention: 16Â° Fajr, 15Â° Isha.' },
  { id: 'Portugal', group: 'regional', kind: 'preset', fajr: 18, isha: 17, label: 'Portugal', region: 'Portugal', rule: '18Â° / 17Â°',
    note: 'Portuguese convention: 18Â° Fajr, 17Â° Isha.' },

  // ---- Custom ----
  { id: 'Custom', group: 'custom', kind: 'custom', label: 'Custom angles', region: 'Anywhere', rule: 'Your angles',
    note: 'Enter your own Fajr and Isha twilight angles. Sunrise, Dhuhr, Asr and Maghrib follow standard astronomy.' }
];

const PRAYER_ORDER = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];

const PRAYER_META = {
  fajr:    { name: 'Fajr',    arabic: 'Ø§Ù„ÙØ¬Ø±',   icon: 'fajr' },
  sunrise: { name: 'Sunrise', arabic: 'Ø§Ù„Ø´Ø±ÙˆÙ‚',  icon: 'sunrise' },
  dhuhr:   { name: 'Dhuhr',   arabic: 'Ø§Ù„Ø¸Ù‡Ø±',   icon: 'dhuhr' },
  asr:     { name: 'Asr',     arabic: 'Ø§Ù„Ø¹ØµØ±',   icon: 'asr' },
  maghrib: { name: 'Maghrib', arabic: 'Ø§Ù„Ù…ØºØ±Ø¨',  icon: 'maghrib' },
  isha:    { name: 'Isha',    arabic: 'Ø§Ù„Ø¹Ø´Ø§Ø¡',  icon: 'isha' }
};

const DEFAULT_SETTINGS = {
  method: 'MuslimWorldLeague',
  madhab: 'shafi',
  highLatitudeRule: 'auto',
  shafaq: 'general',
  hour12: true,
  showSeconds: false,
  adjustments: { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 },
  customFajr: 18,
  customIsha: 17
};

const DEFAULT_LOCATION = {
  name: 'Makkah', region: 'Makkah Province', country: 'Saudi Arabia',
  lat: 21.4225, lng: 39.8262, timezone: 'Asia/Riyadh', source: 'default'
};

const COUNTRY_DEFAULT_METHODS = {
  'saudi arabia': 'UmmAlQura', 'united arab emirates': 'Dubai', 'kuwait': 'Kuwait', 'qatar': 'Qatar',
  'bahrain': 'UmmAlQura', 'oman': 'UmmAlQura', 'yemen': 'UmmAlQura',
  'pakistan': 'Karachi', 'india': 'Karachi', 'bangladesh': 'Karachi', 'afghanistan': 'Karachi',
  'sri lanka': 'Karachi', 'nepal': 'Karachi', 'maldives': 'Karachi', 'bhutan': 'Karachi',
  'iran': 'Tehran', 'iraq': 'ShiaIthnaAshari', 'lebanon': 'ShiaIthnaAshari',
  'turkey': 'Turkey', 'tÃ¼rkiye': 'Turkey', 'singapore': 'Singapore', 'malaysia': 'JAKIM', 'indonesia': 'Kemenag',
  'egypt': 'Egyptian', 'algeria': 'Algeria', 'tunisia': 'Tunisia', 'morocco': 'Morocco', 'jordan': 'Jordan',
  'libya': 'Egyptian', 'sudan': 'Egyptian', 'syria': 'Egyptian', 'palestine': 'UmmAlQura',
  'united states': 'NorthAmerica', 'united states of america': 'NorthAmerica', 'canada': 'NorthAmerica', 'mexico': 'NorthAmerica',
  'united kingdom': 'MoonsightingCommittee', 'ireland': 'MoonsightingCommittee', 'france': 'France',
  'russia': 'Russia', 'portugal': 'Portugal'
};

const ICONS = {
  locate: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.32a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.68 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.68h.08A1.7 1.7 0 0 0 10.11 3.12V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.08a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.03Z"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>',
  fajr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"/><path d="M18.5 3v2M20.5 4h-2"/></svg>',
  sunrise: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18h18"/><path d="M6.5 14a5.5 5.5 0 0 1 11 0"/><path d="M12 4v4m0-4-2 2m2-2 2 2"/><path d="m4.5 8.5 2 2M19.5 8.5l-2 2"/><path d="M2 22h20"/></svg>',
  dhuhr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  asr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="9" r="3.5"/><path d="M10 2v2M3.5 9h2M5 4.5l1.4 1.4M15 4.5l-1.4 1.4"/><path d="M17.5 16.5a4 4 0 0 0-7.6-1.5 3 3 0 0 0-2.4 5h9a2.8 2.8 0 0 0 1-3.5Z"/></svg>',
  maghrib: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18h18"/><path d="M6.5 14a5.5 5.5 0 0 1 11 0"/><path d="M12 8V4m0 4-2-2m2 2 2-2"/><path d="m4.5 8.5 2 2M19.5 8.5l-2 2"/><path d="M2 22h20"/></svg>',
  isha: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5Z"/><path d="M17.5 3.5v2M19.5 4.5h-2"/><path d="M19.5 8.5h.01"/></svg>',
  imsak: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  duha: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="11" r="4"/><path d="M12 2v2M4.5 5l1.4 1.4M19.5 5l-1.4 1.4M2 11h2M20 11h2"/><path d="M7 19h10M4 22h16"/></svg>',
  midnight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5Z"/><path d="M16.5 5.5v2M18.5 6.5h-2"/></svg>',
  lastThird: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14.5A8 8 0 1 1 8.5 4 6.5 6.5 0 0 0 19 14.5Z"/><path d="M17 4v2M19 6v2M15 2v2"/><path d="M18 10h.01M13 5h.01"/></svg>'
};

/* ------------------------------ helpers ------------------------------ */
function pad2(n) { return String(n).padStart(2, '0'); }
function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }
function clampNum(v, fallback, min, max) { const n = Number(v); return isFinite(n) && v !== '' && v !== null ? clamp(n, min, max) : fallback; }
function isValidDate(d) { return d instanceof Date && !isNaN(d.getTime()); }
function deviceTimeZone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (_) { return 'UTC'; } }

function cloneSettings(s) {
  return { ...s, adjustments: { ...DEFAULT_SETTINGS.adjustments, ...(s && s.adjustments ? s.adjustments : {}) } };
}

function sanitizeSettings(raw) {
  const s = cloneSettings(DEFAULT_SETTINGS);
  if (!raw || typeof raw !== 'object') return s;
  if (METHODS.some(m => m.id === raw.method)) s.method = raw.method;
  if (raw.madhab === 'hanafi' || raw.madhab === 'shafi') s.madhab = raw.madhab;
  if (['auto', 'middle', 'seventh', 'twilight'].includes(raw.highLatitudeRule)) s.highLatitudeRule = raw.highLatitudeRule;
  if (['general', 'ahmer', 'abyad'].includes(raw.shafaq)) s.shafaq = raw.shafaq;
  s.hour12 = raw.hour12 !== false;
  s.showSeconds = raw.showSeconds === true;
  for (const k of Object.keys(s.adjustments)) {
    s.adjustments[k] = clampNum(raw.adjustments && raw.adjustments[k], 0, -60, 60);
  }
  s.customFajr = clampNum(raw.customFajr, 18, 0, 30);
  s.customIsha = clampNum(raw.customIsha, 17, 0, 30);
  return s;
}

function countryDefaultMethod(country) {
  if (!country) return null;
  return COUNTRY_DEFAULT_METHODS[String(country).trim().toLowerCase()] || null;
}

function zonedParts(date, timeZone) {
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23'
    });
    const out = {};
    for (const p of fmt.formatToParts(date)) if (p.type !== 'literal') out[p.type] = p.value;
    return { year: +out.year, month: +out.month, day: +out.day, hour: +out.hour, minute: +out.minute, second: +out.second };
  } catch (_) {
    return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate(), hour: date.getHours(), minute: date.getMinutes(), second: date.getSeconds() };
  }
}

function addDaysToParts(parts, n) {
  const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + n, 12));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

function makeLocalNoon(parts) {
  // Adhan reads only the local calendar date (year, month, day) of the Date it is given.
  return new Date(parts.year, parts.month - 1, parts.day, 12, 0, 0, 0);
}

function formatCalendar(parts, opts) {
  const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12));
  return new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'UTC' }).format(d);
}

function hijriInfo(date, timeZone) {
  try {
    const fmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { timeZone, day: 'numeric', month: 'long', year: 'numeric' });
    const parts = fmt.formatToParts(date);
    const get = (t) => { const f = parts.find(p => p.type === t); return f ? f.value : ''; };
    const monthName = get('month');
    let ramadan = /ramadan/i.test(monthName);
    if (!ramadan) {
      try {
        const m = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { timeZone, month: 'numeric' }).format(date);
        ramadan = parseInt(m, 10) === 9;
      } catch (_) {}
    }
    return { text: (get('day') + ' ' + monthName + ' ' + get('year') + ' AH').trim(), ramadan };
  } catch (_) { return { text: '', ramadan: false }; }
}

function offsetLabel(date, timeZone) {
  for (const name of ['longOffset', 'shortOffset']) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: name }).formatToParts(date);
      const v = parts.find(p => p.type === 'timeZoneName');
      if (v && v.value) return v.value === 'GMT' ? 'GMT+00:00' : v.value;
    } catch (_) {}
  }
  return 'GMT';
}

async function fetchWithTimeout(url, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
  } finally { clearTimeout(t); }
}

function getBrowserPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject({ code: 0 }); return; }
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 12000, maximumAge: 300000 });
  });
}

async function resolveTimezone(lat, lng) {
  try {
    const r = await fetchWithTimeout('https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(lat) + '&longitude=' + encodeURIComponent(lng) + '&timezone=auto&forecast_days=1', 7000);
    if (r.ok) {
      const j = await r.json();
      if (j && typeof j.timezone === 'string') {
        try { new Intl.DateTimeFormat('en-US', { timeZone: j.timezone }); return j.timezone; } catch (_) {}
      }
    }
  } catch (_) {}
  return deviceTimeZone();
}

function cardinal(deg) {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

/* ------------------------------ component ------------------------------ */
function prayerApp() {
  return {
    /* UI state */
    booting: true, fatal: '', error: '', notice: '', toast: '',
    settingsOpen: false, locationOpen: false, tab: 'today',
    locating: false, searching: false, searched: false, searchError: '',
    searchQuery: '', searchResults: [], searchToken: 0,
    manualLat: null, manualLng: null, manualLoading: false,
    approximate: false, compassSupported: false, compassEnabled: false, heading: 0,
    methodCustomized: false, userChoseLocation: false,

    /* clock, location, calculation state */
    now: new Date(),
    location: { ...DEFAULT_LOCATION },
    settings: cloneSettings(DEFAULT_SETTINGS),
    dayKey: '', todayParts: null, coords: null,
    dayTimes: null, tomorrowTimes: null, yesterdayTimes: null, sunnah: null,
    events: [], yesterdayIsha: null, extras: [],
    comparison: [], variance: { fajr: 0, isha: 0 },
    thirtyDays: [], thirtyDayLabel: '',
    qibla: 0, timer: null, toastTimer: null, _onOrient: null,

    /* ---------------- getters ---------------- */
    get methods() { return METHODS; },
    get majorMethods() { return METHODS.filter(m => m.group === 'major'); },
    get regionalMethods() { return METHODS.filter(m => m.group === 'regional'); },
    get customMethods() { return METHODS.filter(m => m.group === 'custom'); },
    get methodInfo() { return METHODS.find(m => m.id === this.settings.method) || METHODS[0]; },
    get methodSummary() {
      if (this.settings.method === 'Custom') return 'Fajr ' + this.settings.customFajr + 'Â° Â· Isha ' + this.settings.customIsha + 'Â°';
      return this.methodInfo.rule;
    },
    get adjustmentFields() {
      return PRAYER_ORDER.map(k => ({ key: k, name: PRAYER_META[k].name }));
    },

    get eventsAll() { return this.events || []; },
    get nextEvent() {
      const now = this.now.getTime();
      const list = this.events || [];
      for (const e of list) if (isValidDate(e.date) && e.date.getTime() > now) return e;
      return null;
    },
    get previousEvent() {
      const now = this.now.getTime();
      let prev = null;
      if (this.yesterdayIsha && isValidDate(this.yesterdayIsha.date) && this.yesterdayIsha.date.getTime() <= now) prev = this.yesterdayIsha;
      for (const e of (this.events || [])) {
        if (isValidDate(e.date) && e.date.getTime() <= now) prev = e;
      }
      return prev;
    },
    get nextPrayer() {
      const e = this.nextEvent;
      if (!e) return { key: 'fajr', name: 'Fajr', arabic: PRAYER_META.fajr.arabic, tomorrow: false, time: 'â€”', inText: '' };
      return {
        key: e.key,
        name: PRAYER_META[e.key].name,
        arabic: PRAYER_META[e.key].arabic,
        tomorrow: !!e.tomorrow,
        time: this.formatTime(e.date),
        inText: this.humanUntil(e.date)
      };
    },
    get previousPrayer() {
      const e = this.previousEvent;
      return { key: e ? e.key : 'isha', name: e ? PRAYER_META[e.key].name : 'Isha' };
    },
    get progress() {
      const p = this.previousEvent, n = this.nextEvent;
      if (!p || !n || !isValidDate(p.date) || !isValidDate(n.date)) return 0;
      const span = n.date.getTime() - p.date.getTime();
      if (span <= 0) return 0;
      return clamp(((this.now.getTime() - p.date.getTime()) / span) * 100, 0, 100);
    },
    get countdown() {
      const n = this.nextEvent;
      if (!n) return 'â€”';
      const total = Math.max(0, Math.floor((n.date.getTime() - this.now.getTime()) / 1000));
      const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
      return pad2(h) + ':' + pad2(m) + ':' + pad2(s);
    },
    get prayerCards() {
      if (!this.dayTimes) return [];
      const now = this.now.getTime();
      const next = this.nextEvent;
      const current = this.previousEvent;
      const currentIsToday = current && this.dayTimes[current.key] && current.date && this.dayTimes[current.key].getTime() === current.date.getTime();
      return PRAYER_ORDER.map(key => {
        const date = this.dayTimes[key];
        const valid = isValidDate(date);
        const passed = valid && date.getTime() <= now;
        const isNext = !!(next && next.key === key && !next.tomorrow);
        const isCurrent = !!(currentIsToday && current.key === key);
        return {
          key, name: PRAYER_META[key].name, arabic: PRAYER_META[key].arabic, icon: PRAYER_META[key].icon,
          date, time: this.formatTime(date), passed, isNext, isCurrent
        };
      });
    },

    get clock() { return this.fmt(this.now, true); },
    get timezoneLabel() {
      const tz = this.location.timezone || 'UTC';
      return tz.split('/').pop().replace(/_/g, ' ') + ' Â· ' + this.utcOffsetLabel;
    },
    get utcOffsetLabel() { return offsetLabel(this.now, this.location.timezone || 'UTC'); },
    get coordsLabel() {
      return Number(this.location.lat).toFixed(4) + 'Â°, ' + Number(this.location.lng).toFixed(4) + 'Â°';
    },
    get gregorian() {
      try {
        return new Intl.DateTimeFormat('en-US', { timeZone: this.location.timezone, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(this.now);
      } catch (_) { return ''; }
    },
    get gregorianShort() {
      try {
        return new Intl.DateTimeFormat('en-US', { timeZone: this.location.timezone, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(this.now);
      } catch (_) { return ''; }
    },
    get hijri() { return hijriInfo(this.now, this.location.timezone || 'UTC').text; },
    get isRamadan() { return hijriInfo(this.now, this.location.timezone || 'UTC').ramadan; },
    get dayLength() {
      if (!this.dayTimes || !isValidDate(this.dayTimes.sunrise) || !isValidDate(this.dayTimes.sunset)) return 'â€”';
      const mins = Math.round((this.dayTimes.sunset.getTime() - this.dayTimes.sunrise.getTime()) / 60000);
      if (!isFinite(mins) || mins <= 0) return 'â€”';
      return Math.floor(mins / 60) + 'h ' + pad2(mins % 60) + 'm';
    },
    get qiblaLabel() { return Math.round(this.qibla) + 'Â°'; },
    get qiblaText() { return Number(this.qibla).toFixed(1) + 'Â°'; },
    get qiblaCardinal() { return cardinal(this.qibla); },
    get dialStyle() { return 'transform: rotate(' + (-this.heading) + 'deg)'; },
    get needleStyle() { return 'transform: rotate(' + (this.qibla - this.heading) + 'deg)'; },
    get labelStyle() { return 'transform: translate(-50%,-50%) rotate(' + this.heading + 'deg)'; },

    /* ---------------- formatting helpers ---------------- */
    icon(name) { return ICONS[name] || ''; },
    fmt(date, seconds) {
      if (!isValidDate(date)) return 'â€”';
      try {
        const opts = {
          timeZone: this.location.timezone || 'UTC',
          hour: 'numeric', minute: '2-digit',
          hourCycle: this.settings.hour12 ? 'h12' : 'h23'
        };
        if (seconds) opts.second = '2-digit';
        return new Intl.DateTimeFormat('en-US', opts).format(date);
      } catch (_) {
        try { return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(date); } catch (__) { return 'â€”'; }
      }
    },
    formatTime(date) { return this.fmt(date, this.settings.showSeconds === true); },
    timeShort(date) { return this.fmt(date, false); },
    humanUntil(date) {
      if (!isValidDate(date)) return '';
      let mins = Math.round((date.getTime() - this.now.getTime()) / 60000);
      if (mins <= 0) return 'almost now';
      mins = Math.max(1, mins);
      const h = Math.floor(mins / 60), m = mins % 60;
      if (h > 0 && m > 0) return 'in ' + h + 'h ' + m + 'm';
      if (h > 0) return 'in ' + h + 'h';
      return 'in ' + m + 'm';
    },

    /* ---------------- lifecycle ---------------- */
    async init() {
      this.now = new Date();
      this.loadSettings();
      const savedLoc = this.loadLocation();
      if (typeof window.adhan === 'undefined' || !window.adhan || !window.adhan.PrayerTimes) {
        this.fatal = 'The prayer-time engine could not load. Check your internet connection, then reload the page.';
        this.booting = false;
        return;
      }
      this.compassSupported = typeof window.DeviceOrientationEvent !== 'undefined';
      if (savedLoc) {
        this.location = savedLoc;
        this.approximate = savedLoc.source === 'ip';
      }
      this.recalculate();
      this.booting = false;
      this.startClock();
      if (!savedLoc) this.autoLocate();
    },
    startClock() {
      this.stopClock();
      this.timer = setInterval(() => {
        this.now = new Date();
        if (this.location && this.location.timezone) {
          const p = zonedParts(this.now, this.location.timezone);
          if ((p.year + '-' + p.month + '-' + p.day) !== this.dayKey) this.recalculate();
        }
      }, 1000);
    },
    stopClock() { if (this.timer) { clearInterval(this.timer); this.timer = null; } },
    destroy() {
      this.stopClock();
      if (this.toastTimer) clearTimeout(this.toastTimer);
      if (this._onOrient) {
        window.removeEventListener('deviceorientationabsolute', this._onOrient, true);
        window.removeEventListener('deviceorientation', this._onOrient, true);
      }
    },

    /* ---------------- calculation ---------------- */
    buildParams(methodId, coords) {
      const meta = METHODS.find(m => m.id === methodId) || METHODS[0];
      let params;
      if (meta.kind === 'preset' || meta.kind === 'custom') {
        params = adhan.CalculationMethod.Other();
        if (meta.kind === 'custom') {
          params.fajrAngle = clampNum(this.settings.customFajr, 18, 0, 30);
          params.ishaAngle = clampNum(this.settings.customIsha, 17, 0, 30);
        } else {
          params.fajrAngle = meta.fajr || 0;
          if (meta.ishaInterval) params.ishaInterval = meta.ishaInterval;
          else params.ishaAngle = meta.isha || 0;
          if (meta.maghribAngle) params.maghribAngle = meta.maghribAngle;
        }
      } else {
        params = adhan.CalculationMethod[meta.id]();
      }
      params.madhab = this.settings.madhab === 'hanafi' ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
      const rules = {
        middle: adhan.HighLatitudeRule.MiddleOfTheNight,
        seventh: adhan.HighLatitudeRule.SeventhOfTheNight,
        twilight: adhan.HighLatitudeRule.TwilightAngle
      };
      params.highLatitudeRule = this.settings.highLatitudeRule === 'auto'
        ? adhan.HighLatitudeRule.recommended(coords)
        : (rules[this.settings.highLatitudeRule] || rules.middle);
      params.polarCircleResolution = adhan.PolarCircleResolution.AqrabBalad;
      params.shafaq = this.settings.shafaq || 'general';
      const adj = {};
      for (const k of PRAYER_ORDER) adj[k] = clampNum(this.settings.adjustments[k], 0, -60, 60);
      params.adjustments = adj;
      return params;
    },

    recalculate() {
      if (typeof window.adhan === 'undefined' || !window.adhan || !window.adhan.PrayerTimes) return;
      try {
        const tz = this.location.timezone || deviceTimeZone();
        const parts = zonedParts(this.now, tz);
        this.todayParts = parts;
        this.dayKey = parts.year + '-' + parts.month + '-' + parts.day;
        const coords = new adhan.Coordinates(Number(this.location.lat), Number(this.location.lng));
        this.coords = coords;
        const params = this.buildParams(this.settings.method, coords);
        this.dayTimes = new adhan.PrayerTimes(coords, makeLocalNoon(parts), params);
        this.tomorrowTimes = new adhan.PrayerTimes(coords, makeLocalNoon(addDaysToParts(parts, 1)), params);
        this.yesterdayTimes = new adhan.PrayerTimes(coords, makeLocalNoon(addDaysToParts(parts, -1)), params);

        const events = [];
        for (const k of PRAYER_ORDER) {
          if (isValidDate(this.dayTimes[k])) events.push({ key: k, date: this.dayTimes[k] });
        }
        if (isValidDate(this.tomorrowTimes.fajr)) events.push({ key: 'fajr', date: this.tomorrowTimes.fajr, tomorrow: true });
        this.events = events;
        this.yesterdayIsha = isValidDate(this.yesterdayTimes.isha) ? { key: 'isha', date: this.yesterdayTimes.isha, yesterday: true } : null;

        try { this.sunnah = new adhan.SunnahTimes(this.dayTimes); } catch (_) { this.sunnah = null; }
        this.qibla = adhan.Qibla(coords);

        this.buildExtras();
        this.buildComparison(parts, coords);
        this.buildThirtyDays(parts, coords);
      } catch (err) {
        console.error(err);
        this.error = 'Could not calculate prayer times for this location. Try another city or reset your preferences.';
      }
    },

    buildExtras() {
      const t = this.dayTimes;
      if (!t) { this.extras = []; return; }
      const imsak = isValidDate(t.fajr) ? new Date(t.fajr.getTime() - 10 * 60000) : null;
      const duha = isValidDate(t.sunrise) ? new Date(t.sunrise.getTime() + 15 * 60000) : null;
      const midnight = this.sunnah && isValidDate(this.sunnah.middleOfTheNight) ? this.sunnah.middleOfTheNight : null;
      const lastThird = this.sunnah && isValidDate(this.sunnah.lastThirdOfTheNight) ? this.sunnah.lastThirdOfTheNight : null;
      this.extras = [
        { key: 'imsak', name: 'Imsak (approx.)', icon: 'imsak', time: this.formatTime(imsak) },
        { key: 'duha', name: 'Duha', icon: 'duha', time: this.formatTime(duha) },
        { key: 'midnight', name: 'Islamic midnight', icon: 'midnight', time: this.formatTime(midnight) },
        { key: 'lastThird', name: 'Last third of night', icon: 'lastThird', time: this.formatTime(lastThird) }
      ];
    },

    buildComparison(parts, coords) {
      const today = makeLocalNoon(parts);
      const selected = this.settings.method;
      const rows = [];
      for (const m of METHODS) {
        const raw = {};
        const times = {};
        try {
          const pt = new adhan.PrayerTimes(coords, today, this.buildParams(m.id, coords));
          for (const k of PRAYER_ORDER) {
            raw[k] = pt[k];
            times[k] = this.formatTime(pt[k]);
          }
        } catch (_) {
          for (const k of PRAYER_ORDER) times[k] = 'â€”';
        }
        rows.push({ id: m.id, label: m.label, region: m.region, rule: m.rule, selected: m.id === selected, raw, times });
      }
      this.comparison = rows;
      const span = (key) => {
        const vals = rows.map(r => r.raw[key]).filter(isValidDate).map(d => d.getTime());
        if (vals.length < 2) return 0;
        return Math.round((Math.max.apply(null, vals) - Math.min.apply(null, vals)) / 60000);
      };
      this.variance = { fajr: span('fajr'), isha: span('isha') };
    },

    buildThirtyDays(parts, coords) {
      const params = this.buildParams(this.settings.method, coords);
      const rows = [];
      let lastParts = parts;
      for (let i = 0; i < 30; i++) {
        const p = addDaysToParts(parts, i);
        lastParts = p;
        const row = {
          key: p.year + '-' + p.month + '-' + p.day,
          day: formatCalendar(p, { month: 'short', day: 'numeric' }),
          weekday: formatCalendar(p, { weekday: 'short' }),
          today: i === 0,
          fajr: 'â€”', sunrise: 'â€”', dhuhr: 'â€”', asr: 'â€”', maghrib: 'â€”', isha: 'â€”'
        };
        try {
          const pt = new adhan.PrayerTimes(coords, makeLocalNoon(p), params);
          for (const k of PRAYER_ORDER) row[k] = this.formatTime(pt[k]);
        } catch (_) {}
        rows.push(row);
      }
      this.thirtyDays = rows;
      this.thirtyDayLabel = formatCalendar(parts, { month: 'short', day: 'numeric', year: 'numeric' }) + ' â€“ ' + formatCalendar(lastParts, { month: 'short', day: 'numeric', year: 'numeric' });
    },

    /* ---------------- preferences ---------------- */
    loadSettings() {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.settings);
        if (!raw) return;
        const j = JSON.parse(raw);
        this.settings = sanitizeSettings(j);
        this.methodCustomized = !!(j && j.methodCustomized === true);
      } catch (_) {}
    },
    persistSettings() {
      try {
        localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(Object.assign({}, sanitizeSettings(this.settings), { methodCustomized: this.methodCustomized })));
      } catch (_) {}
    },
    onSettingsChange() {
      this.persistSettings();
      this.recalculate();
    },
    setMethod(id) {
      if (!METHODS.some(m => m.id === id)) return;
      this.settings.method = id;
      this.methodCustomized = true;
      this.onSettingsChange();
    },
    setMadhab(v) {
      this.settings.madhab = v === 'hanafi' ? 'hanafi' : 'shafi';
      this.onSettingsChange();
    },
    setHour12(v) {
      this.settings.hour12 = v === true;
      this.onSettingsChange();
    },
    toggleSeconds() {
      this.settings.showSeconds = !this.settings.showSeconds;
      this.onSettingsChange();
    },
    resetPreferences() {
      const def = countryDefaultMethod(this.location.country);
      this.settings = cloneSettings(DEFAULT_SETTINGS);
      this.settings.method = def || 'MuslimWorldLeague';
      this.methodCustomized = false;
      this.error = '';
      this.onSettingsChange();
      this.showToast('Preferences reset Â· ' + this.methodInfo.label);
    },

    /* ---------------- location ---------------- */
    openLocation() {
      this.locationOpen = true;
      this.searchError = '';
      this.searchQuery = '';
      this.searchResults = [];
      this.searched = false;
      this.searching = false;
      this.searchToken++;
    },
    loadLocation() {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.location);
        if (!raw) return null;
        const j = JSON.parse(raw);
        if (!j || !isFinite(Number(j.lat)) || !isFinite(Number(j.lng)) || typeof j.timezone !== 'string') return null;
        const lat = Number(j.lat), lng = Number(j.lng);
        if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
        try { new Intl.DateTimeFormat('en-US', { timeZone: j.timezone }); } catch (_) { return null; }
        return {
          name: String(j.name || 'My location'), region: String(j.region || ''), country: String(j.country || ''),
          lat, lng, timezone: j.timezone, source: String(j.source || 'saved')
        };
      } catch (_) { return null; }
    },
    persistLocation() {
      try { localStorage.setItem(STORAGE_KEYS.location, JSON.stringify(this.location)); } catch (_) {}
    },
    applyLocation(loc, opts) {
      opts = opts || {};
      const lat = Number(loc.lat), lng = Number(loc.lng);
      if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return;
      const tz = loc.timezone || deviceTimeZone();
      this.location = {
        name: loc.name || 'My location', region: loc.region || '', country: loc.country || '',
        lat, lng, timezone: tz, source: loc.source || 'search'
      };
      this.approximate = this.location.source === 'ip';
      if (!opts.silent) {
        this.userChoseLocation = true;
        this.notice = '';
        this.error = '';
      }
      if (!opts.keepMethod && !this.methodCustomized) {
        const def = countryDefaultMethod(this.location.country);
        if (def && def !== this.settings.method) this.settings.method = def;
      }
      this.persistSettings();
      this.persistLocation();
      this.recalculate();
    },
    async autoLocate() {
      const ip = await this.ipLocate();
      if (!ip) {
        if (!this.userChoseLocation) {
          this.notice = 'We could not detect your location automatically. Showing Makkah â€” press the crosshair or search for your city.';
        }
        return;
      }
      if (this.userChoseLocation) return;
      this.applyLocation(ip, { silent: true });
      this.notice = 'Showing an approximate location: ' + ip.name + '. Press the crosshair for your precise position.';
    },
    async locateMe() {
      if (this.locating) return;
      this.locating = true;
      this.error = '';
      try {
        const pos = await getBrowserPosition();
        const loc = await this.reverseGeocode(pos.coords.latitude, pos.coords.longitude);
        this.applyLocation(loc);
        this.locationOpen = false;
        this.showToast('Location set to ' + loc.name);
      } catch (err) {
        let fallback = null;
        try { fallback = await this.ipLocate(); } catch (_) {}
        if (fallback) {
          this.applyLocation(fallback);
          this.locationOpen = false;
          const msg = err && err.code === 1
            ? 'Location permission was denied â€” using an approximate location instead.'
            : 'Precise location is unavailable â€” using an approximate location instead.';
          this.showToast(msg);
        } else {
          this.error = 'Could not access your location. Allow location permission in your browser or search for your city instead.';
        }
      } finally {
        this.locating = false;
      }
    },
    async reverseGeocode(lat, lng) {
      let name = 'My location', region = '', country = '';
      try {
        const r = await fetchWithTimeout('https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=' + lat + '&longitude=' + lng + '&localityLanguage=en', 7000);
        if (r.ok) {
          const j = await r.json();
          name = j.city || j.locality || j.principalSubdivision || 'My location';
          region = j.principalSubdivision || '';
          country = j.countryName || '';
        }
      } catch (_) {}
      const timezone = await resolveTimezone(lat, lng);
      return { name, region, country, lat, lng, timezone, source: 'gps' };
    },
    async ipLocate() {
      try {
        const r = await fetchWithTimeout('https://ipwho.is/', 7000);
        if (r.ok) {
          const j = await r.json();
          if (j && j.success !== false && isFinite(Number(j.latitude)) && isFinite(Number(j.longitude))) {
            return {
              name: j.city || j.region || 'Approximate location', region: j.region || '', country: j.country || '',
              lat: Number(j.latitude), lng: Number(j.longitude),
              timezone: (j.timezone && j.timezone.id) || deviceTimeZone(), source: 'ip'
            };
          }
        }
      } catch (_) {}
      try {
        const r = await fetchWithTimeout('https://ipapi.co/json/', 7000);
        if (r.ok) {
          const j = await r.json();
          if (j && isFinite(Number(j.latitude)) && isFinite(Number(j.longitude))) {
            return {
              name: j.city || j.region || 'Approximate location', region: j.region || '', country: j.country_name || '',
              lat: Number(j.latitude), lng: Number(j.longitude), timezone: j.timezone || deviceTimeZone(), source: 'ip'
            };
          }
        }
      } catch (_) {}
      return null;
    },
    async searchCities() {
      const q = (this.searchQuery || '').trim();
      this.searchError = '';
      if (q.length < 2) { this.searchResults = []; this.searched = false; this.searching = false; return; }
      this.searching = true;
      const token = ++this.searchToken;
      try {
        const r = await fetchWithTimeout('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(q) + '&count=8&language=en&format=json', 8000);
        if (!r.ok) throw new Error('search failed');
        const j = await r.json();
        if (token !== this.searchToken) return;
        const seen = new Set();
        const list = [];
        for (const x of (j.results || [])) {
          const key = String(x.id);
          if (seen.has(key)) continue;
          seen.add(key);
          const region = x.admin1 || '', country = x.country || '';
          const parts = [];
          if (region && region !== x.name) parts.push(region);
          if (country && country !== x.name) parts.push(country);
          list.push({
            key, name: x.name, region, country, lat: x.latitude, lng: x.longitude,
            timezone: x.timezone || deviceTimeZone(), sub: parts.join(', ') || 'Location'
          });
        }
        this.searchResults = list;
        this.searched = true;
      } catch (_) {
        if (token !== this.searchToken) return;
        this.searchResults = [];
        this.searchError = 'City search is unavailable right now. Check your connection or enter coordinates manually.';
      } finally {
        if (token === this.searchToken) this.searching = false;
      }
    },
    chooseCity(city) {
      this.applyLocation({ name: city.name, region: city.region, country: city.country, lat: city.lat, lng: city.lng, timezone: city.timezone, source: 'search' });
      this.locationOpen = false;
      this.showToast('Location set to ' + city.name);
    },
    async applyManual() {
      const lat = Number(this.manualLat), lng = Number(this.manualLng);
      if (this.manualLat === null || this.manualLng === null || this.manualLat === '' || this.manualLng === '' || !isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        this.searchError = 'Enter a latitude between -90 and 90 and a longitude between -180 and 180.';
        return;
      }
      this.manualLoading = true;
      this.searchError = '';
      try {
        const timezone = await resolveTimezone(lat, lng);
        this.applyLocation({ name: 'Custom location', region: lat.toFixed(2) + 'Â°, ' + lng.toFixed(2) + 'Â°', country: '', lat, lng, timezone, source: 'manual' });
        this.locationOpen = false;
        this.showToast('Location updated');
      } finally {
        this.manualLoading = false;
      }
    },

    /* ---------------- live compass ---------------- */
    enableCompass() {
      const attach = () => {
        this._onOrient = (e) => {
          let h = null;
          if (typeof e.webkitCompassHeading === 'number' && isFinite(e.webkitCompassHeading)) h = e.webkitCompassHeading;
          else if (e.absolute && typeof e.alpha === 'number' && isFinite(e.alpha)) h = (360 - e.alpha) % 360;
          if (h !== null) this.heading = ((h % 360) + 360) % 360;
        };
        window.addEventListener('deviceorientationabsolute', this._onOrient, true);
        window.addEventListener('deviceorientation', this._onOrient, true);
        this.compassEnabled = true;
      };
      if (this.compassEnabled) return;
      if (typeof window.DeviceOrientationEvent === 'undefined') {
        this.showToast('A compass is not available on this device.');
        return;
      }
      if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
        window.DeviceOrientationEvent.requestPermission().then(state => {
          if (state === 'granted') attach();
          else this.showToast('Compass permission was not granted.');
        }).catch(() => this.showToast('Compass is not available on this device.'));
      } else {
        attach();
      }
    },

    /* ---------------- small UI helpers ---------------- */
    showToast(msg) {
      this.toast = msg;
      if (this.toastTimer) clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => { this.toast = ''; }, 3400);
    }
  };
}

