# `SCRIPTS/archive/` — historical scripts and snapshots

This folder is an archive of earlier development iterations, kept only for history/reference.
Nothing here is loaded by `index.html`, `build.bat`, the active test suites, the audit or the build
tools. Files may contain stale paths (e.g. hard-coded `C:/Users/user/repo/prayer-time/index.html`),
pre-i18n/pre-onboarding UI expectations, old component structure or obsolete counts — **do not
treat them as source of truth**.

For current tooling use `../tools/`, `../tests/`, `../audit/` and `../probes/` instead. See
`../README.md` for the active map.

## Contents

| File | What it was |
| --- | --- |
| `salah-app-check.js` | Extracted snapshot of the app's inline Alpine component JavaScript from an earlier pre-i18n build (kept for diff/reference while refactoring). |
| `salah-dom.html` | Saved DOM snapshot of the older app page (~217 KB, pre-3-tabs design). |
| `salah-fixed.html` | Older standalone HTML snapshot (~102 KB) before the current `index.html` + lowercase assets layout. |
| `salah-cdp-test.js` | Early CDP smoke harness using a temporary Chrome profile (predecessor of `../tests/salah-test-a.js`). |
| `salah-mobile-test.js` | Early small mobile-viewport test script. |
| `salah-mobile-audit.js` | First-generation responsive audit (predecessor of `../audit/salah-mobile-audit2.js`; lacks the current tabs/hero/RTL checks). |
| `salah-probe.js` | Early probe with hard-coded app path and old card/tab markup. |
| `salah-probe2.js` | Follow-up probe from an intermediate layout iteration. |
| `salah-shots-cards.js` | Old screenshot/measurement script for card layouts. |

If a historical behavior is needed again, port the relevant check into the active tools/tests and
add it to the current docs rather than reviving these scripts in place. Deleting archived files
should be a deliberate decision (they are tracked in git history regardless).
