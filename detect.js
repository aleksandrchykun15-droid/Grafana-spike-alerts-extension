// Detectors: pure functions over the data fetchPanels returned.
// Each finding:
//   { key, scope, kind: 'state'|'event', active, panelId, at, title, message }
// key is unique within its scope; scope is the site, or 'srv:<panel title>' for shared servers.
// 'state' findings are reported every cycle (active true/false) so recovery can be detected.
// 'event' findings are reported once per occurrence (key contains the event time).

const GB = 1024 ** 3, MB = 1024 ** 2;

function fmtGB(v) { return (v / GB).toFixed(2) + ' GB'; }
function fmtTime(ms) { return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
function fmtNum(v) { return Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2); }
function nn(points) { return points.filter(p => p[1] !== null && p[1] !== undefined && !Number.isNaN(p[1])); }
function hostOf(name) {
  // "ms12-p002-web01: AppPool crm-example memory usage" -> "ms12-p002-web01"
  const m = /^([A-Za-z0-9-]+\d[A-Za-z0-9-]*):?\s/.exec(name);
  return m ? m[1] : null;
}

// Minutes between t (ms) and a daily UTC "HH:MM", wrapped around midnight.
function minutesFromDailyUtc(t, hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
  if (!m) return Infinity;
  const target = +m[1] * 60 + +m[2];
  const d = new Date(t);
  const cur = d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60;
  const diff = Math.abs(cur - target);
  return Math.min(diff, 1440 - diff);
}

const AGG_NAME = { avg: 'avg', max: 'max', last: 'now' };

function detectAll(data, settings, ctx) {
  const { now, site, vars } = ctx;
  const out = [];
  const lookFrom = now - settings.lookbackMin * 60000;

  for (const [ruleId, R] of Object.entries(settings.rules)) {
    if (!R.on) continue;
    const panel = (data.panels && data.panels[R.panel]) || { series: [] };
    const series = panel.series || [];
    const base = { panelId: R.panel, scope: site };

    if (R.type === 'health') {
      for (const s of series) {
        const pts = nn(s.points);
        const last = pts[pts.length - 1];
        const stale = !last || last[0] < now - R.staleMin * 60000;
        out.push(Object.assign({}, base, {
          key: ruleId + '-stale|' + s.name, kind: 'state', active: stale, at: now,
          title: `${site}: no Health check data`,
          message: `${s.name}: last point ${last ? fmtTime(last[0]) : '—'}`
        }));
        const tail = pts.slice(-R.downPoints);
        const down = !stale && tail.length >= R.downPoints && tail.every(p => p[1] === 0);
        out.push(Object.assign({}, base, {
          key: ruleId + '-down|' + s.name, kind: 'state', active: down, at: down ? tail[0][0] : now,
          title: `${site}: ${R.label}`,
          message: down ? `${s.name} = 0 since ${fmtTime(tail[0][0])}` : `${s.name} = ${last ? last[1] : '—'}`
        }));
      }
    }

    else if (R.type === 'restart') {
      const recycle = vars.RecycleTime && vars.RecycleTime[0];
      for (const s of series) {
        if (!/usage/i.test(s.name)) continue;
        const pts = nn(s.points);
        for (let i = 1; i < pts.length; i++) {
          const [t, cur] = pts[i], prev = pts[i - 1][1];
          if (t < lookFrom) continue;
          if (prev < R.minBeforeMB * MB) continue;
          if (cur > prev * (1 - R.dropPct / 100)) continue;
          if (minutesFromDailyUtc(t, recycle) <= R.recycleWindowMin) continue; // planned recycle
          out.push(Object.assign({}, base, {
            key: ruleId + '|' + s.name + '|' + t, kind: 'event', active: true, at: t,
            title: `${site}: ${R.label}${hostOf(s.name) ? ' on ' + hostOf(s.name) : ''}`,
            message: `AppPool memory ${fmtGB(prev)} → ${fmtGB(cur)} at ${fmtTime(t)}`
          }));
        }
      }
    }

    else if (R.type === 'blocked') {
      // Zabbix keeps sparse points here: count the last known value as well as the window peak.
      for (const s of series) {
        const pts = nn(s.points);
        const last = pts[pts.length - 1];
        const recent = pts.filter(p => p[0] >= lookFrom);
        const peak = recent.reduce((m, p) => Math.max(m, p[1]), last ? last[1] : 0);
        const active = peak >= R.threshold;
        const first = recent.find(p => p[1] >= R.threshold) || last;
        const srv = s.host || hostOf(s.name) || (vars.sqlhost && vars.sqlhost[0]) || panel.title;
        out.push(Object.assign({}, base, {
          scope: 'srv:' + srv,
          key: ruleId + '|' + s.name, kind: 'state', active, at: active && first ? first[0] : now,
          title: `${R.label}: ${srv}`,
          message: `${s.name}: up to ${peak} (last ${last ? last[1] : '—'} at ${last ? fmtTime(last[0]) : '—'}). Site ${site}`
        }));
      }
    }

    else if (R.type === 'threshold') {
      const re = R.match ? new RegExp(R.match, 'i') : null;
      for (const s of series) {
        if (re && !re.test(s.name)) continue;
        if (/limit/i.test(s.name)) continue;
        // Shared servers are keyed by host, so two sites on different servers never share an alert.
        const srv = s.host || hostOf(s.name) || panel.title;
        const scope = R.scope === 'server' ? 'srv:' + srv : site;
        const pts = nn(s.points);
        const win = R.agg === 'last' ? pts.slice(-1) : pts.filter(p => p[0] >= now - R.minutes * 60000);
        if (!win.length || (R.agg === 'avg' && win.length < 2)) {
          out.push(Object.assign({}, base, { key: ruleId + '|' + s.name, kind: 'state', active: false, at: now,
            scope, title: '', message: '' }));
          continue;
        }
        const vals = win.map(p => p[1]);
        const raw = R.agg === 'max' ? Math.max(...vals) : R.agg === 'last' ? vals[vals.length - 1]
          : vals.reduce((a, b) => a + b, 0) / vals.length;
        const disp = raw / (R.scale || 1);
        const active = disp >= R.value;
        const where = R.scope === 'server' ? srv : (s.host || hostOf(s.name) || site);
        out.push(Object.assign({}, base, {
          scope,
          key: ruleId + '|' + s.name, kind: 'state', active, at: active ? win[0][0] : now,
          title: `${R.label}: ${where}`,
          message: `${s.name}: ${AGG_NAME[R.agg] || R.agg} ${fmtNum(disp)}${R.unit}` +
            (R.agg === 'last' ? '' : ` over ${R.minutes} min`) + ` (threshold ${R.value}${R.unit}). Site ${site}`
        }));
      }
    }
  }
  return out;
}

function rulePanels(settings) {
  const ids = new Set();
  for (const r of Object.values(settings.rules)) if (r.on) ids.add(Number(r.panel));
  return [...ids];
}
