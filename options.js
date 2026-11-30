const GENERAL = [
  ['watchOpenTabs', 'Also watch sites of open Site info tabs'],
  ['varsCacheMin', 'Re-resolve site hosts every, min'],
  ['intervalMin', 'Poll interval, min'],
  ['cooldownMin', 'Repeat an ongoing alert at most every, min'],
  ['lookbackMin', 'Recent-event window, min'],
  ['notifyRecovery', 'Notify on recovery'],
  ['requireInteraction', 'Keep notifications until dismissed']
];
const FIELD_NAMES = {
  panel: 'Panel ID', downPoints: 'Zero points in a row', staleMin: 'No data for longer than, min',
  dropPct: 'Memory drop, %', minBeforeMB: 'Memory before drop at least, MB', recycleWindowMin: '± min around RecycleTime',
  threshold: 'Threshold', match: 'Series name matches (regex)', agg: 'Aggregate', minutes: 'Window, min', value: 'Threshold', unit: 'Unit', scale: 'Scale'
};
const HIDDEN = new Set(['type', 'label', 'scope', 'on', 'unit', 'scale']);

let current;

// Every change is saved on its own (shortly after typing stops), so nothing is lost by
// closing the page without pressing a button.
let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  status('Saving…');
  saveTimer = setTimeout(save, 500);
}
async function save() {
  clearTimeout(saveTimer); saveTimer = null;
  await chrome.storage.local.set({ settings: current });
  status('All changes saved');
}
function status(t) { document.getElementById('saved').textContent = t; }

function input(value, onChange) {
  const set = v => { onChange(v); scheduleSave(); };
  if (typeof value === 'boolean') {
    const i = document.createElement('input'); i.type = 'checkbox'; i.checked = value;
    i.onchange = () => set(i.checked); return i;
  }
  const i = document.createElement('input');
  i.type = typeof value === 'number' ? 'number' : 'text';
  if (i.type === 'number') i.step = 'any';
  i.value = value;
  i.oninput = () => set(i.type === 'number' ? Number(i.value) : i.value);
  return i;
}

function field(title, ctl) {
  const l = document.createElement('label'); l.append(title, ctl); return l;
}

function render() {
  const ta = document.getElementById('targets');
  ta.value = current.targets;
  ta.oninput = () => { current.targets = ta.value; scheduleSave(); };
  const g = document.getElementById('general'); g.textContent = '';
  for (const [k, t] of GENERAL) g.append(field(t, input(current[k], v => current[k] = v)));

  const box = document.getElementById('rules'); box.textContent = '';
  for (const [id, r] of Object.entries(current.rules)) {
    const d = document.createElement('div'); d.className = 'rule' + (r.on ? '' : ' off');
    const h = document.createElement('header');
    const on = input(r.on, v => { r.on = v; d.className = 'rule' + (v ? '' : ' off'); });
    const name = document.createElement('b'); name.textContent = r.label;
    const sm = document.createElement('small');
    sm.textContent = `panel ${r.panel}${r.scope === 'server' ? ' · server' : ''}${r.unit ? ' · unit: ' + r.unit.trim() : ''}`;
    h.append(on, name, sm);
    const grid = document.createElement('div'); grid.className = 'grid';
    for (const [k, v] of Object.entries(r)) {
      if (HIDDEN.has(k)) continue;
      let ctl;
      if (k === 'agg') {
        ctl = document.createElement('select');
        for (const [val, t] of [['avg', 'average'], ['max', 'maximum'], ['last', 'last value']]) {
          const o = document.createElement('option'); o.value = val; o.textContent = t; o.selected = v === val; ctl.append(o);
        }
        ctl.onchange = () => { r.agg = ctl.value; scheduleSave(); };
      } else ctl = input(v, nv => r[k] = nv);
      grid.append(field(FIELD_NAMES[k] || k, ctl));
    }
    d.append(h, grid);
    box.append(d);
  }
}

async function load() { current = await getSettings(); render(); }

document.getElementById('reset').onclick = async () => {
  // Keep the site list: reset only rules and general options.
  if (!confirm('Reset rules and general options to defaults? Your site list is kept.')) return;
  const targets = current.targets;
  current = mergeDeep(DEFAULT_SETTINGS, {});
  current.targets = targets;
  render(); await save(); status('Defaults restored (site list kept)');
};
window.addEventListener('beforeunload', e => { if (saveTimer) { save(); e.preventDefault(); } });
load();
