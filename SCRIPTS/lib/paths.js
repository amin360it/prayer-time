/*
 * Shared paths + constants for the prayer-time verification scripts.
 *
 * Every script derives its paths from this file, so the project can be moved
 * as a whole without editing individual scripts:
 *
 *   prayer-time/
 *     index.html                 <- APP (file:// URL is APP_URL)
 *     SCRIPTS/
 *       lib/paths.js             <- this file
 *       lib/adhan.umd.min.js     <- ADHAN (Node reference build)
 *       output/screenshots/...   <- SCREENSHOTS (generated PNGs)
 *       output/logs/...          <- LOGS (runner logs)
 *       .profiles/               <- ephemeral Chrome --user-data-dir folders (auto-cleaned on exit)
 *
 * Chrome path can be overridden with the CHROME_PATH environment variable.
 * Requires Node 22+ (global fetch + WebSocket for CDP).
 */
'use strict';

const fs = require('fs');
const path = require('path');

const SCRIPTS = path.resolve(__dirname, '..');          // .../prayer-time/SCRIPTS
const ROOT = path.resolve(SCRIPTS, '..');               // .../prayer-time
const APP = path.join(ROOT, 'index.html');
const APP_URL = 'file:///' + APP.replace(/\\/g, '/');   // file:///C:/.../index.html
const ADHAN = path.join(SCRIPTS, 'lib', 'adhan.umd.min.js');
const OUTPUT = path.join(SCRIPTS, 'output');
const LOGS = path.join(OUTPUT, 'logs');
const SCREENSHOTS = path.join(OUTPUT, 'screenshots');
const PROFILES = path.join(SCRIPTS, '.profiles');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const createdProfiles = new Set();

function profileDir(tag) {
  ensureDir(PROFILES);
  const dir = path.join(PROFILES, tag + '-' + Date.now());
  createdProfiles.add(dir);
  return dir;
}

/*
 * Remove ephemeral Chrome profiles when a browser script exits. Only the
 * directories created by this process are removed, so parallel scripts never
 * delete each other's live profiles; the shared .profiles folder is removed
 * once it is empty.
 */
function cleanupProfiles() {
  for (const dir of createdProfiles) {
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 30, retryDelay: 200 }); } catch (_) {}
  }
  createdProfiles.clear();
  try { if (fs.existsSync(PROFILES) && fs.readdirSync(PROFILES).length === 0) fs.rmdirSync(PROFILES); } catch (_) {}
}
process.on('exit', cleanupProfiles);

/* Kill a headless Chrome process tree so no child keeps files in PROFILES locked. */
function stopChrome(chrome) {
  try {
    if (process.platform === 'win32' && chrome && chrome.pid) {
      require('child_process').spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } else if (chrome) {
      chrome.kill('SIGKILL');
    }
  } catch (_) { try { chrome.kill(); } catch (_) {} }
}

module.exports = {
  SCRIPTS, ROOT, APP, APP_URL, ADHAN, OUTPUT, LOGS, SCREENSHOTS, PROFILES, CHROME,
  ensureDir, profileDir, cleanupProfiles, stopChrome,
};
