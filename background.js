importScripts('config.js', 'fetcher.js', 'detect.js');

const ALARM = 'gsw-poll';
const RUNNER_URL = GRAFANA_ORIGIN + '/robots.txt'; // tiny same-origin page to run requests from
let running = null;

async function ensureAlarm() {
  const s = await getSettings();
  await chrome.alarms.clear(ALARM);
  chrome.alarms.create(ALARM, { periodInMinutes: Math.max(0.5, Number(s.intervalMin) || 1), delayInMinutes: 0.1 });
}

// Append preset sites that are not in the list yet, once per PRESET_ID.
async function applyPreset() {
  const { settings = {}, presetApplied } = await chrome.storage.local.get(['settings', 'presetApplied']);
  if (!PRESET_ID || !PRESET_TARGETS.trim() || presetApplied === PRESET_ID) return;
  const siteOf = line => {
    const url = targetUrl(line.replace(/#.*$/, ''));
    try { return url && (varsFromUrl(url).sitename || [])[0]; } catch (e) { return null; }
  };
  const current = String(settings.targets || '');
  const have = new Set(current.split(/\r?\n/).map(siteOf).filter(Boolean));
  const add = PRESET_TARGETS.split('\n').filter(l => { const s = siteOf(l); return !s || !have.has(s); });
  const merged = (current.trim() ? current.replace(/\s+$/, '') + '\n' : '') + add.join('\n');
  await chrome.storage.local.set({ settings: Object.assign({}, settings, { targets: merged }), presetApplied: PRESET_ID });
}

// 0.2.0: "watch open tabs" used to be on by default and alerted on any site whose dashboard
// happened to be open. Switch it off once for existing installs; the user can turn it back on.
async function migrate() {
  const { settings, migratedTo } = await chrome.storage.local.get(['settings', 'migratedTo']);
  if (migratedTo >= 2) return;
  if (settings) await chrome.storage.local.set({ settings: Object.assign({}, settings, { watchOpenTabs: false }) });
  await chrome.storage.local.set({ migratedTo: 2 });
}

chrome.runtime.onInstalled.addListener(() => migrate().then(applyPreset).then(ensureAlarm).then(updateBadge).then(announceUpdate));
chrome.runtime.onStartup.addListener(() => ensureAlarm().then(updateBadge));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.settings) {
    const o = changes.settings.oldValue || {}, n = changes.settings.newValue || {};
    if (o.targets !== n.targets) chrome.storage.local.remove('varsCache');
    if (o.intervalMin !== n.intervalMin) ensureAlarm();
  }
  if (changes.paused) {
    updateBadge();
    if (!changes.paused.newValue) runCycle();
  }
});
chrome.alarms.onAlarm.addListener(a => {
  if (a.name === ALARM) reloadIfUpdatedOnDisk().then(() => runCycle()).then(() => checkForUpdate(6 * 3600000));
});

// ---------- auto-update ----------
// tools/update.ps1 (run by Windows Task Scheduler) copies new versions from GitHub into this
// folder. An unpacked extension serves its files straight from disk, so when the manifest on disk
// is newer than the one Chrome loaded, reload to pick up the new code. This only reads the
// extension's own folder: no network access.
function versionNewer(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++)
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}
async function reloadIfUpdatedOnDisk() {
  try {
    const r = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' });
    const disk = (await r.json()).version;
    const loaded = chrome.runtime.getManifest().version;
    if (versionNewer(disk, loaded)) {
      await chrome.storage.local.set({ updatedFrom: loaded });
      chrome.runtime.reload();
      await new Promise(() => {}); // the worker is being replaced
    }
  } catch (e) { /* manifest mid-copy or unreadable: try next cycle */ }
}

// ---------- Update button ----------
// The extension can't write its own files, so the work is done by tools/update.ps1 through a
// native messaging host that tools/install-updater.ps1 registers for the current user.
const NATIVE_HOST = 'grafana_site_watch.updater';

// Store builds have no nativeMessaging permission: Chrome itself installs updates there.
const UPDATES_BY_CHROME = typeof chrome.runtime.sendNativeMessage !== 'function';

function nativeCall(cmd) {
  if (UPDATES_BY_CHROME) return Promise.resolve({ status: 'managed', message: 'updated by Chrome Web Store' });
  return new Promise(resolve => {
    try {
      chrome.runtime.sendNativeMessage(NATIVE_HOST, { cmd }, resp => {
        const err = chrome.runtime.lastError;
        if (err) resolve({ status: 'no-host', message: err.message });
        else resolve(resp || { status: 'error', message: 'empty answer from the updater' });
      });
    } catch (e) { resolve({ status: 'no-host', message: e.message }); }
  });
}

// Ask GitHub (through the host) whether a newer version exists; cached for maxAgeMs.
async function checkForUpdate(maxAgeMs) {
  if (UPDATES_BY_CHROME) return { status: 'managed' };
  const { updateInfo, updateNotified } = await chrome.storage.local.get(['updateInfo', 'updateNotified']);
  const loaded = chrome.runtime.getManifest().version;
  if (updateInfo && updateInfo.loaded === loaded && Date.now() - updateInfo.at < maxAgeMs) return updateInfo;
  const r = await nativeCall('check');
  const info = Object.assign({}, r, { at: Date.now(), loaded });
  if (info.status === 'available' && !versionNewer(info.remote, loaded)) info.status = 'up-to-date';
  await chrome.storage.local.set({ updateInfo: info });
  if (info.status === 'available' && updateNotified !== info.remote) {
    await chrome.storage.local.set({ updateNotified: info.remote });
    await notify('Grafana Site Watch: update available', `Version ${info.remote} is out (you have ${loaded}). Open the extension and click Update.`, REPO_URL + '/commits/main');
  }
  return info;
}

async function doUpdate() {
  const loaded = chrome.runtime.getManifest().version;
  const r = await nativeCall('update');
  await chrome.storage.local.set({ updateInfo: Object.assign({}, r, { at: 0, loaded }) });
  if (r.status === 'updated') {
    await chrome.storage.local.set({ updatedFrom: loaded });
    setTimeout(() => chrome.runtime.reload(), 300); // let the popup get the answer first
  }
  return r;
}

async function announceUpdate() {
  const { updatedFrom } = await chrome.storage.local.get('updatedFrom');
  if (!updatedFrom) return;
  await chrome.storage.local.remove('updatedFrom');
  const v = chrome.runtime.getManifest().version;
  if (v !== updatedFrom) await notify('Grafana Site Watch updated', `Version ${updatedFrom} → ${v}.`, REPO_URL + '/commits/main');
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg && msg.type === 'runNow') { runCycle(true).then(() => reply({ ok: true })); return true; }
  if (msg && msg.type === 'checkUpdate') { checkForUpdate(msg.maxAgeMs || 0).then(reply); return true; }
  if (msg && msg.type === 'doUpdate') { doUpdate().then(reply); return true; }
  if (msg && msg.type === 'test') {
    notify('Grafana Site Watch: test', 'This is how alerts will look. Click to open the dashboard.',
      `${GRAFANA_ORIGIN}/d/${DASHBOARD_UID}`).then(() => reply({ ok: true }));
    return true;
  }
});

// ---------- notifications ----------

async function notify(title, message, link) {
  const s = await getSettings();
  const id = 'gsw-' + crypto.randomUUID();
  const { links = {} } = await chrome.storage.session.get('links');
  links[id] = link;
  await chrome.storage.session.set({ links });
  await chrome.notifications.create(id, {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: title.slice(0, 120),
    message: message.slice(0, 250),
    contextMessage: link ? 'Click to open the chart' : '',
    priority: 2,
    requireInteraction: !!s.requireInteraction
  });
}

chrome.notifications.onClicked.addListener(async id => {
  const { links = {} } = await chrome.storage.session.get('links');
  const link = links[id];
  chrome.notifications.clear(id);
  if (!link) return;
  const tab = await chrome.tabs.create({ url: link });
  chrome.windows.update(tab.windowId, { focused: true });
});

chrome.notifications.onClosed.addListener(async id => {
  const { links = {} } = await chrome.storage.session.get('links');
  if (links[id]) { delete links[id]; chrome.storage.session.set({ links }); }
});

// ---------- runner tab ----------
// Grafana rejects POSTs whose Origin isn't Grafana itself, so queries are executed inside a
// grafana.creatio.com tab: one small pinned background tab (robots.txt) owned by the extension.
// The user's own dashboard tabs are never used, so the runner can be reloaded freely.

// Returns { tab } when the runner can take requests, or { error } (and starts a reload) when not.
async function getRunnerTab() {
  let t = null;
  const { runnerTabId } = await chrome.storage.session.get('runnerTabId');
  if (runnerTabId) {
    try {
      t = await chrome.tabs.get(runnerTabId);
      if (!t.url || !t.url.startsWith(RUNNER_URL)) t = null;
    } catch (e) { t = null; }
  }
  if (!t) [t] = await chrome.tabs.query({ url: RUNNER_URL + '*' });
  if (!t) return { tab: await createRunnerTab() };
  await chrome.storage.session.set({ runnerTabId: t.id });
  if (t.discarded || t.status !== 'complete') {
    // 'unloaded' = a tab restored after a Chrome restart that is never loaded until clicked;
    // 'loading' can also hang (network hiccup). Reload in those cases instead of waiting forever.
    const { runnerWaitSince } = await chrome.storage.session.get('runnerWaitSince');
    const now = Date.now();
    if (!runnerWaitSince) await chrome.storage.session.set({ runnerWaitSince: now });
    const stuck = runnerWaitSince && now - runnerWaitSince > 60000;
    if (t.discarded || t.status === 'unloaded' || stuck) {
      chrome.tabs.reload(t.id).catch(() => {});
      await chrome.storage.session.set({ runnerWaitSince: now });
    }
    return { error: 'Grafana tab is loading, will retry' };
  }
  await chrome.storage.session.remove('runnerWaitSince');
  // A tab that failed to load (VPN down, network error) shows Chrome's error page under the
  // Grafana URL and rejects scripts. Reload it and try again next cycle.
  try {
    await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => location.origin });
  } catch (e) {
    chrome.tabs.reload(t.id).catch(() => {});
    return { error: 'Grafana is not reachable (VPN / network?): reloading its tab, will retry' };
  }
  return { tab: t };
}

async function createRunnerTab() {
  const t = await chrome.tabs.create({ url: RUNNER_URL, active: false, pinned: true });
  chrome.tabs.update(t.id, { autoDiscardable: false }).catch(() => {});
  await chrome.storage.session.set({ runnerTabId: t.id });
  await new Promise(resolve => {
    const done = (id, info) => { if (id === t.id && info.status === 'complete') { chrome.tabs.onUpdated.removeListener(done); resolve(); } };
    chrome.tabs.onUpdated.addListener(done);
    setTimeout(() => { chrome.tabs.onUpdated.removeListener(done); resolve(); }, 20000);
  });
  return chrome.tabs.get(t.id);
}

// ---------- polling cycle ----------

// force: run even while paused (the popup's "Check now").
function runCycle(force) {
  if (!running) running = (async () => {
    const { paused } = await chrome.storage.local.get('paused');
    if (paused && !force) return;
    await doCycle();
  })().catch(e => console.error('cycle failed', e)).finally(() => { running = null; });
  return running;
}

async function updateBadge() {
  const { paused, sites = {} } = await chrome.storage.local.get(['paused', 'sites']);
  if (paused) {
    await chrome.action.setBadgeText({ text: 'off' });
    await chrome.action.setBadgeBackgroundColor({ color: '#80868b' });
    return;
  }
  const problems = Object.values(sites).reduce((n, s) => n + s.problems.length, 0);
  const errors = Object.values(sites).some(s => s.error);
  await chrome.action.setBadgeText({ text: problems ? String(problems) : errors ? '!' : '' });
  await chrome.action.setBadgeBackgroundColor({ color: problems ? '#d93025' : '#f29900' });
}

async function collectTargets(settings) {
  const list = [];
  for (const line of String(settings.targets || '').split(/\r?\n/)) {
    const url = targetUrl(line.replace(/#.*$/, ''));
    if (url) list.push({ url, source: 'list' });
  }
  if (settings.watchOpenTabs) {
    const tabs = await chrome.tabs.query({ url: `${GRAFANA_ORIGIN}/d/${DASHBOARD_UID}/*` });
    for (const t of tabs) list.push({ url: t.url, source: 'tab', tabId: t.id });
  }
  // One entry per site; a URL from the list wins over an open tab.
  const bySite = new Map();
  for (const t of list) {
    let site;
    try { site = (varsFromUrl(t.url).sitename || [])[0]; } catch (e) { continue; }
    if (site && !bySite.has(site)) bySite.set(site, t);
  }
  return bySite;
}

async function doCycle() {
  const settings = await getSettings();
  const now = Date.now();
  const cooldown = settings.cooldownMin * 60000;
  const targets = await collectTargets(settings);

  const store = await chrome.storage.local.get(['alertState', 'seenEvents', 'varsCache']);
  const state = store.alertState || {};
  const seen = store.seenEvents || {};
  const varsCache = store.varsCache || {};
  const sites = {};
  const live = new Set();
  let authLost = false;

  const runnerRes = targets.size ? await getRunnerTab() : {};
  const runner = runnerRes.tab || null;

  for (const [site, target] of targets) {
    const info = { site, url: target.url, source: target.source, tabId: target.tabId || null, lastCheck: now, problems: [], error: null };
    sites[site] = info;
    if (!runner) { info.error = runnerRes.error || 'Grafana tab is loading, will retry'; info.keepState = true; continue; }

    const vars = varsFromUrl(target.url);
    const cached = varsCache[target.url];
    const known = cached && now - cached.at < settings.varsCacheMin * 60000 ? cached.vars : null;

    let res;
    try {
      const [inj] = await chrome.scripting.executeScript({
        target: { tabId: runner.id },
        func: fetchPanels,
        args: [DASHBOARD_UID, rulePanels(settings), vars, known, now - 60 * 60000, now]
      });
      res = inj && inj.result;
    } catch (e) {
      info.error = 'request failed: ' + e.message;
      info.keepState = true;
      await chrome.storage.session.remove('runnerTabId');
      continue;
    }
    if (!res) { info.error = 'empty response'; info.keepState = true; continue; }
    if (res.auth) { authLost = true; info.error = 'Grafana session expired — sign in again'; info.keepState = true; continue; }
    if (res.error) { info.error = res.error; info.keepState = true; continue; }
    if (!known) varsCache[target.url] = { vars: res.vars, at: now };
    const allVars = res.vars;
    info.link = panelLink(target.url, allVars, 0, now - 3 * 3600000, now).replace(/&viewPanel=panel-0$/, '');

    const panelErrors = Object.entries(res.panels).filter(([, p]) => p.error).map(([id, p]) => `panel ${id}: ${p.error}`);
    if (panelErrors.length) info.error = panelErrors.join('; ');

    for (const f of detectAll(res, settings, { now, site, vars: allVars })) {
      const k = f.scope + '|' + f.key;
      live.add(k);
      if (f.kind === 'state' && !f.active && !(state[k] && state[k].active)) continue;
      const from = f.at - 30 * 60000;
      const to = Math.max(now, f.at + 30 * 60000);
      const link = panelLink(target.url, allVars, f.panelId, from, to);

      if (f.kind === 'event') {
        if (!seen[k]) { seen[k] = now; await notify(f.title, f.message, link); }
        if (f.at >= now - settings.lookbackMin * 60000) info.problems.push({ title: f.title, message: f.message, link, at: f.at });
        continue;
      }

      const prev = state[k];
      if (f.active) {
        info.problems.push({ title: f.title, message: f.message, link, at: f.at });
        if (!prev || !prev.active || now - prev.notified >= cooldown) {
          await notify(f.title, f.message, link);
          state[k] = { active: true, site, since: prev && prev.active ? prev.since : now, notified: now };
        } else state[k].site = site;
      } else if (prev && prev.active) {
        if (settings.notifyRecovery) await notify('✅ ' + f.title + ' — recovered', f.message, link);
        delete state[k];
      }
    }
  }

  // Forget alerts nobody reported this cycle (site removed, rule switched off), but keep those
  // of sites that just failed to load, so a flaky fetch does not produce "recovered" + re-alert.
  for (const k of Object.keys(state)) {
    if (k.startsWith('__') || live.has(k)) continue;
    const owner = state[k].site;
    if (!(owner && sites[owner] && sites[owner].keepState)) delete state[k];
  }
  for (const k of Object.keys(seen)) if (now - seen[k] > 24 * 3600000) delete seen[k];
  for (const k of Object.keys(varsCache)) if (now - varsCache[k].at > 24 * 3600000) delete varsCache[k];

  if (authLost) {
    const prev = state.__auth;
    if (!prev || now - prev.notified >= cooldown) {
      await notify('Grafana Site Watch: session expired', 'Click and sign in to Grafana — checks are paused until then.', GRAFANA_ORIGIN + '/login');
      state.__auth = { notified: now };
    }
  } else delete state.__auth;

  await chrome.storage.local.set({ alertState: state, seenEvents: seen, varsCache, sites, lastCycle: now });

  await updateBadge();
}

// Store installs: apply a downloaded update right away (Chrome otherwise waits until the worker is idle).
chrome.runtime.onUpdateAvailable.addListener(() => chrome.runtime.reload());
