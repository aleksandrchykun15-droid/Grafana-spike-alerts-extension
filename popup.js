const $ = s => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const time = ms => ms ? new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';

async function render() {
  const { sites = {}, lastCycle, paused } = await chrome.storage.local.get(['sites', 'lastCycle', 'paused']);
  $('#pause').textContent = paused ? 'Resume' : 'Pause';
  $('#pause').title = paused ? 'Start checking sites again' : 'Stop checking and alerting until resumed';
  $('#pausedBar').hidden = !paused;
  const box = $('#sites');
  box.textContent = '';
  const list = Object.values(sites).sort((a, b) => b.problems.length - a.problems.length || a.site.localeCompare(b.site));
  if (!list.length) {
    box.append(el('div', 'empty', 'No sites yet. Add them in Settings (a dashboard URL or just a site name) or open a Site info tab.'));
  }
  for (const s of list) {
    const d = el('div', 'site');
    const name = el('div', 'name', s.site);
    if (s.source === 'tab') name.append(el('span', 'tag', 'from an open tab'));
    name.title = 'Open dashboard';
    name.onclick = () => chrome.tabs.create({ url: s.link || s.url });
    d.append(name);
    const status = s.problems.length ? `${s.problems.length} problem${s.problems.length > 1 ? 's' : ''}` : s.error ? 'check failed' : 'all good';
    const meta = el('div', 'meta');
    meta.append(el('span', s.problems.length ? '' : s.error ? 'err' : 'ok', status), ` · checked ${time(s.lastCheck)}`);
    d.append(meta);
    if (s.error) d.append(el('div', 'meta err', s.error));
    for (const p of s.problems) {
      const row = el('div', 'p');
      const a = el('a', null, p.title);
      a.href = p.link;
      a.onclick = e => { e.preventDefault(); chrome.tabs.create({ url: p.link }); };
      row.append(a, el('div', 'msg', p.message));
      d.append(row);
    }
    box.append(d);
  }
  $('#last').textContent = 'v' + chrome.runtime.getManifest().version + ' · last run: ' + time(lastCycle);
}

$('#run').onclick = async () => {
  $('#run').disabled = true; $('#run').textContent = 'Checking…';
  await chrome.runtime.sendMessage({ type: 'runNow' });
  $('#run').disabled = false; $('#run').textContent = 'Check now';
  render();
};
// ---- updates ----
function showUpdate(info) {
  const bar = $('#updateBar'), txt = $('#updText'), btn = $('#updBtn');
  bar.hidden = true; btn.hidden = true; bar.className = 'upd';
  if (!info) return;
  const id = chrome.runtime.id;
  if (info.status === 'available') {
    txt.textContent = `Version ${info.remote} is available (you have ${info.local || chrome.runtime.getManifest().version}).`;
    btn.hidden = false; btn.disabled = false; btn.textContent = 'Update';
  } else if (info.status === 'updated') {
    txt.textContent = `Updated to ${info.remote}. Restarting the extension…`;
  } else if (info.status === 'git') {
    txt.textContent = `Version ${info.remote} is on GitHub. This folder is a git copy: run git pull there.`;
  } else if (info.status === 'no-host') {
    bar.className = 'upd err';
    txt.textContent = `One-click updates are not set up. In the extension folder run: powershell -ExecutionPolicy Bypass -File tools\\install-updater.ps1 (extension ID ${id}).`;
  } else if (info.status === 'error') {
    bar.className = 'upd err';
    txt.textContent = 'Update check failed: ' + (info.message || 'unknown error');
  } else return;
  bar.hidden = false;
}
$('#updBtn').onclick = async () => {
  $('#updBtn').disabled = true; $('#updBtn').textContent = 'Updating…';
  showUpdate(await chrome.runtime.sendMessage({ type: 'doUpdate' }));
};
(async () => {
  const { updateInfo } = await chrome.storage.local.get('updateInfo');
  if (updateInfo && updateInfo.loaded === chrome.runtime.getManifest().version) showUpdate(updateInfo);
  showUpdate(await chrome.runtime.sendMessage({ type: 'checkUpdate', maxAgeMs: 10 * 60000 }));
})();

$('#pause').onclick = async () => {
  const { paused } = await chrome.storage.local.get('paused');
  await chrome.storage.local.set({ paused: !paused });
  render();
};
$('#test').onclick = () => chrome.runtime.sendMessage({ type: 'test' });

// Store installs (Chrome adds update_url to their manifest): ask Chrome to fetch a newer version
// now instead of waiting for its periodic check, and restart into it.
if (chrome.runtime.getManifest().update_url && chrome.runtime.requestUpdateCheck) {
  const a = $('#storeUpd');
  a.hidden = false;
  a.onclick = async () => {
    a.textContent = 'Checking…';
    try {
      const r = await chrome.runtime.requestUpdateCheck();
      const status = typeof r === 'string' ? r : r && r.status;
      if (status === 'update_available') {
        a.textContent = 'Updating to ' + ((r && r.version) || 'new version') + '…';
        setTimeout(() => chrome.runtime.reload(), 1500);
      } else if (status === 'throttled') {
        a.textContent = 'Checked recently, try later';
      } else {
        a.textContent = 'Up to date';
      }
    } catch (e) {
      a.textContent = 'Update check failed';
    }
  };
}
$('#opts').onclick = () => chrome.runtime.openOptionsPage();
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && (c.sites || c.paused)) render(); });
render();
