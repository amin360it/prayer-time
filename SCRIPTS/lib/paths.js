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
 *       .profiles/               <- ephemeral Chrome --user-data-dir folders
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

function profileDir(tag) {
  ensureDir(PROFILES);
  return path.join(PROFILES, tag + '-' + Date.now());
}

module.exports = {
  SCRIPTS, ROOT, APP, APP_URL, ADHAN, OUTPUT, LOGS, SCREENSHOTS, PROFILES, CHROME,
  ensureDir, profileDir,
};
