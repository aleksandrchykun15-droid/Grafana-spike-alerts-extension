# Grafana Site Watch

A Chrome extension that watches Creatio sites on the **Site info** dashboard
(grafana.creatio.com, `KFiZ_LDWz`) and shows a desktop notification when something goes wrong.
Clicking the notification opens the relevant chart ("View panel") for that site, ±30 minutes
around the event.

## Install

**Recommended: Chrome Web Store** (no developer mode, Chrome installs updates by itself):
open the store link, click **Add to Chrome**. _(Link: added here after the first store review.)_

**From source** (development; updates through `tools/`):

1. Download the code: **Code → Download ZIP** on
   https://github.com/aleksandrchykun15-droid/Grafana-spike-alerts-extension and unzip it somewhere
   permanent, e.g. `C:\Tools\grafana-site-watch` (Chrome loads the extension from that folder).
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select that folder (the one that contains `manifest.json`).
4. Enable updates (once, no admin rights needed; after step 3):
   ```powershell
   powershell -ExecutionPolicy Bypass -File C:\Tools\grafana-site-watch\tools\install-updater.ps1
   ```
   Add `-AutoHourly` to also install updates automatically every hour.
5. Pin the extension icon to the toolbar (puzzle icon → pin).
6. Open **Settings** (from the popup, or right-click the icon → Options) and add your sites.
   Changes are saved automatically.
7. Stay signed in to grafana.creatio.com in the same Chrome profile.

**Pause / Resume** in the popup stops and restarts all checks and alerts (the badge shows `off`).

## Updates

When a newer version is pushed to GitHub, the popup shows **"Version X is available — Update"**
(and one desktop notification per version). Clicking **Update** downloads it into the extension
folder and the extension restarts itself on the new version; settings and the site list are kept.

How it works: a Chrome extension cannot write its own files, so `tools/install-updater.ps1`
registers a Chrome *native messaging host* for the current user
(`HKCU\Software\Google\Chrome\NativeMessagingHosts\grafana_site_watch.updater` →
`%LOCALAPPDATA%\GrafanaSiteWatch\grafana_site_watch.updater.json`). Only this extension's ID may
call it. The host (`tools/native-host.cmd` → `native-host.ps1`) runs `tools/update.ps1`, which
compares the local `manifest.json` version with the one on GitHub (`main`) and, on Update,
downloads the branch and copies the files (manifest last). The extension checks every 6 hours and
whenever the popup is opened (cached 10 minutes).

- Log: `%LOCALAPPDATA%\GrafanaSiteWatch\update.log`
- Update from the command line: `powershell -ExecutionPolicy Bypass -File tools\update.ps1`
- Automatic hourly updates: run `install-updater.ps1 -AutoHourly` (scheduled task `GrafanaSiteWatch-Update`)
- Turn everything off: `install-updater.ps1 -Uninstall`
- If the popup says updates are not set up although you ran the installer, run it again with
  `-ExtensionId <ID shown in the popup>` (the ID is normally worked out from the folder path).
- A folder that is a git clone is never overwritten (use `git pull` there).

Publishing a new version: change the code, bump `version` in `manifest.json`, push to `main`.

## Which sites are checked

- The list in Settings, one per line: a Site info URL **or just a site name** (`crm-example`).
  Web/SQL/Redis hosts, RecycleTime etc. are resolved by the same SQL queries the dashboard uses
  (refreshed hourly; configurable).
- Optionally (off by default), the site of every open Site info tab as well.

You don't need to keep tabs open. Grafana rejects POST requests that don't come from its own
origin, so the extension runs its requests inside its own pinned background tab
`grafana.creatio.com/robots.txt`. Leave it open (if you close it, it is reopened on the next run;
if it shows an error page, e.g. after a VPN drop, it is reloaded automatically).

## Rules (defaults)

| Rule | Panel | Fires when |
|---|---|---|
| Site down | Health Check (70) | 2 points in a row = 0; separately — no data for > 10 min |
| App pool restart | Site memory (3) | AppPool memory drops ≥ 40 % (from ≥ 300 MB), except ±20 min around RecycleTime |
| SQL blocking | processes blocked (142) | ≥ 1 in the last 15 min or in the latest point |
| Site app pool CPU | Site CPU (2) | average ≥ 80 % over 6 min |
| Site app pool memory | Site memory (3) | ≥ 8 GB (off by default) |
| Web server CPU | 28 | average ≥ 85 % over 6 min |
| Web server memory | 139 | average ≥ 90 % over 6 min |
| SQL server CPU | 29 | average ≥ 85 % over 6 min |
| SQL server memory | 29 | average ≥ 99 % (SQL Server normally sits at 94–97 %) |
| SQL disk latency | 45 | average ≥ 50 ms over 6 min |
| SQL disk queue | 89 | average ≥ 10 over 6 min |
| SQL disk queue peak | 89 | max ≥ 100 over 6 min |
| Redis memory | 144 | ≥ 80 % |

All thresholds, windows and on/off switches are on the Settings page.

- An ongoing problem is repeated at most every 30 min; when it clears you get "✅ … recovered".
- Server metrics (web/SQL/Redis) raise one alert per server, even if several listed sites share it.
- Expired Grafana session → a separate notification with a link to the login page.
- Icon badge: number of active problems (red), or `!` (orange) when a check failed.

## Load

One run per site: ~11 `/api/ds/query` requests for the last hour (in parallel), plus ~20 variable
SQL queries once an hour. With a 1-minute interval and 10–20 sites this is fine; for a longer list,
raise the interval.

## Files

- `background.js` — polling loop, runner tab, notifications, de-duplication.
- `fetcher.js` — `fetchPanels` (runs inside the Grafana tab): dashboard variables and panel queries.
- `detect.js` — the rules.
- `config.js` — default settings.
- `tools/` — updater for unpacked installs (native messaging host, optional scheduled task).
- `scripts/build-store.py`, `store/`, `.github/workflows/publish-store.yml` — Chrome Web Store package, listing texts and automatic publishing (see `store/PUBLISHING.md`).
- `PRIVACY.md` — privacy policy (linked from the store listing).
- `popup.*`, `options.*` — UI.
