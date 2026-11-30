# Chrome Web Store listing — text to paste

## Store listing tab

**Name** (from manifest): Grafana Site Watch

**Summary** (from manifest, max 132 chars):
Alerts on Creatio site problems from the Grafana Site info dashboard: downtime, restarts, CPU/memory/disk spikes, SQL blocking.

**Description:**

```
Grafana Site Watch is an internal tool for Creatio support engineers. It watches the Creatio
Grafana "Site info" dashboard (grafana.creatio.com) for the sites you list and shows a desktop
notification when something goes wrong. Clicking the notification opens the relevant chart for that
site around the time of the event.

It alerts on:
• site down (health check) or no fresh data
• app pool restart outside the planned recycle time
• high CPU or memory on the app pool, web server or SQL server
• SQL disk latency and disk queue spikes
• Redis memory
• blocked SQL processes

Features:
• Add sites by name or by dashboard URL; web, SQL and Redis hosts are resolved automatically
• Thresholds, time windows and on/off switches for every rule
• One alert per shared server instead of one per site
• Repeated alerts are limited, and you get a "recovered" message when a problem clears
• Pause / Resume

Requirements: access to grafana.creatio.com (Creatio employees) and a signed-in Grafana session
in the same Chrome profile.

The extension only talks to grafana.creatio.com, stores its settings in your browser, and sends
no data anywhere else.
```

**Category:** Developer Tools (or Workflow & Planning)
**Language:** English
**Store icon:** `icons/icon128.png`
**Screenshot:** `store/assets/screenshot-1280x800.png`
**Small promo tile:** `store/assets/promo-440x280.png`
**Homepage / support URL:** https://github.com/aleksandrchykun15-droid/Grafana-spike-alerts-extension

## Privacy practices tab

**Single purpose:**
Monitor the Creatio Grafana "Site info" dashboard for the sites the user lists and notify the user
about site problems (downtime, restarts, resource spikes, SQL blocking).

**Permission justifications:**

| Permission | Justification |
|---|---|
| `alarms` | Runs the dashboard check every N minutes (the user sets the interval). |
| `notifications` | Shows a desktop notification for each detected problem. Clicking it opens the chart. |
| `storage` | Saves the user's site list, alert settings and current alert state locally. |
| `scripting` | Grafana only accepts query requests from its own origin, so the extension runs its read-only dashboard queries inside a grafana.creatio.com tab. Scripts are injected only into grafana.creatio.com pages. |
| Host `https://grafana.creatio.com/*` | The only site the extension works with: it reads the Site info dashboard and its data through Grafana's API, using the user's existing session. |

**Are you using remote code?** No, I am not using remote code.

**Data usage:** tick nothing. The extension does not collect or transmit user data: everything it
reads stays in the browser, and requests go only to grafana.creatio.com.
Tick the three certifications (no selling, no unrelated use, no creditworthiness use).

**Privacy policy URL:**
https://github.com/aleksandrchykun15-droid/Grafana-spike-alerts-extension/blob/main/PRIVACY.md

## Distribution tab

**Visibility:** Unlisted (only people with the link can find and install it).
**Regions:** All regions.
