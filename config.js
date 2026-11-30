// Shared settings. Loaded by background.js (importScripts), popup.html and options.html.

const GRAFANA_ORIGIN = 'https://grafana.creatio.com';
const DASHBOARD_UID = 'KFiZ_LDWz'; // "Site info" (Cloud Team)
const REPO_URL = 'https://github.com/aleksandrchykun15-droid/Grafana-spike-alerts-extension';

// Rule types:
//   health    - Health check panel: site down (value 0) / no fresh data
//   restart   - AppPool memory drops sharply outside the planned recycle time
//   blocked   - SQL blocked processes (sparse Zabbix data, so last value counts too)
//   threshold - generic: agg(avg|max|last) of matching series over `minutes` >= value
//               value/unit are in display units; raw = value * scale
// scope 'server' = the metric belongs to a shared server, so one alert per server, not per site.
// Optional: sites added once to the user's list on install/reload (see applyPreset in background.js).
// Leave empty for a clean install.
const PRESET_ID = '';
const PRESET_TARGETS = ``;

const DEFAULT_SETTINGS = {
  targets: '',             // one per line: a Site info URL or just a site name (crm-example)
  watchOpenTabs: false,    // also watch the site of any open "Site info" tab
  varsCacheMin: 60,        // re-resolve dashboard variables (hosts etc.) this often
  intervalMin: 1,          // how often to poll, minutes
  cooldownMin: 30,         // repeat a still-active alert no more often than this
  lookbackMin: 15,         // window in which a restart / blocked processes count as "fresh"
  notifyRecovery: true,    // send "recovered" when a problem goes away
  requireInteraction: true,// keep the notification on screen until clicked/closed
  rules: {
    health:      { type: 'health',    on: true,  panel: 70,  label: 'Site down', downPoints: 2, staleMin: 10 },
    restart:     { type: 'restart',   on: true,  panel: 3,   label: 'App pool restart', dropPct: 40, minBeforeMB: 300, recycleWindowMin: 20 },
    blocked:     { type: 'blocked',   on: true,  panel: 142, label: 'SQL blocking', threshold: 1 },
    siteCpu:     { type: 'threshold', on: true,  panel: 2,   label: 'Site app pool CPU',      match: 'usage',  agg: 'avg',  minutes: 6, value: 80,  unit: '%',  scale: 1 },
    siteMem:     { type: 'threshold', on: false, panel: 3,   label: 'Site app pool memory',   match: 'usage',  agg: 'last', minutes: 6, value: 8,   unit: ' GB', scale: 1073741824 },
    webCpu:      { type: 'threshold', on: true,  panel: 28,  label: 'Web server CPU',     match: 'CPU',    agg: 'avg',  minutes: 6, value: 85,  unit: '%',  scale: 1, scope: 'server' },
    webMem:      { type: 'threshold', on: true,  panel: 139, label: 'Web server memory',  match: '',       agg: 'avg',  minutes: 6, value: 90,  unit: '%',  scale: 1, scope: 'server' },
    sqlCpu:      { type: 'threshold', on: true,  panel: 29,  label: 'SQL server CPU',     match: 'CPU',    agg: 'avg',  minutes: 6, value: 85,  unit: '%',  scale: 1, scope: 'server' },
    sqlMem:      { type: 'threshold', on: true,  panel: 29,  label: 'SQL server memory',  match: 'Memory', agg: 'avg',  minutes: 6, value: 99,  unit: '%',  scale: 1, scope: 'server' },
    diskLatency: { type: 'threshold', on: true,  panel: 45,  label: 'SQL disk latency',  match: '',       agg: 'avg',  minutes: 6, value: 50,  unit: ' ms', scale: 0.001, scope: 'server' },
    diskQueue:   { type: 'threshold', on: true,  panel: 89,  label: 'SQL disk queue',   match: '',       agg: 'avg',  minutes: 6, value: 10,  unit: '',   scale: 1, scope: 'server' },
    diskQueuePeak: { type: 'threshold', on: true, panel: 89, label: 'SQL disk queue peak', match: '',     agg: 'max',  minutes: 6, value: 100, unit: '',   scale: 1, scope: 'server' },
    redisMem:    { type: 'threshold', on: true,  panel: 144, label: 'Redis memory',        match: '',       agg: 'last', minutes: 6, value: 80,  unit: '%',  scale: 1, scope: 'server' }
  }
};

function mergeDeep(base, over) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return over === undefined ? base : over;
  const out = {};
  for (const k of Object.keys(base)) out[k] = mergeDeep(base[k], over ? over[k] : undefined);
  return out;
}

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  const s = mergeDeep(DEFAULT_SETTINGS, settings || {});
  // Names, units and rule kinds always come from the code, not from saved settings.
  for (const [id, r] of Object.entries(s.rules))
    for (const k of ['type', 'label', 'unit', 'scale', 'scope']) r[k] = DEFAULT_SETTINGS.rules[id][k];
  return s;
}
