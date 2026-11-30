# Grafana Site Watch — privacy policy

Last updated: 2026-11-30

Grafana Site Watch is a Chrome extension for Creatio support engineers. It checks the Creatio
Grafana dashboard (grafana.creatio.com) for the sites the user lists and shows desktop
notifications when a site has a problem.

**What it accesses.** Only `https://grafana.creatio.com`, using the user's existing Grafana
session in the browser. It reads the "Site info" dashboard and runs the same read-only queries the
dashboard runs when it is opened. It never changes anything in Grafana.

**What it stores.** The site list, the alert settings and the current alert state, in
`chrome.storage` inside the user's own browser profile. It does not store passwords, tokens or
cookies.

**What it sends.** Nothing. The extension has no server and no analytics or telemetry, and it does
not send any data to the developer or to any third party. Requests go only to grafana.creatio.com.

**Remote code.** None. All code is in the extension package.

Questions: open an issue at https://github.com/aleksandrchykun15-droid/Grafana-spike-alerts-extension/issues
