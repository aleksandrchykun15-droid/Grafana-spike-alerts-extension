// fetchPanels runs INSIDE a grafana.creatio.com tab (chrome.scripting.executeScript), so requests
// go out same-origin with the user's Grafana session and pass Grafana's CSRF origin check.
// It must stay self-contained: no references to anything outside the function.
//
// vars: { name: [values] } from the target URL (may contain only sitename).
// knownVars: previously resolved vars for this target (cache), or null to resolve again.
// Returns { title, vars, panels: { [id]: { title, series: [{ name, points: [[ms, v], ...] }], error } } }
// or { auth: true } when the session is gone, or { error: '...' }.

async function fetchPanels(uid, panelIds, vars, knownVars, fromMs, toMs) {
  const reEscape = s => s.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
  const VAR_RE = /\$\{(\w+)(?::\w+)?\}|\[\[(\w+)\]\]|\$(\w+)/g;

  // Grafana's session token must be rotated every few minutes; its own UI does it on a 401 by
  // calling /api/user/auth-tokens/rotate. The runner tab has no Grafana UI, so do the same here,
  // otherwise a still-valid login looks "expired".
  let rotation = null;
  const rotate = () => rotation || (rotation = fetch('/api/user/auth-tokens/rotate', { method: 'POST', credentials: 'same-origin' })
    .then(r => r.ok, () => false));

  async function getJson(url, init, retried) {
    let r;
    try { r = await fetch(url, Object.assign({ credentials: 'same-origin' }, init)); }
    catch (e) { return { error: 'network: ' + e.message }; }
    if (r.status === 401) {
      if (!retried && await rotate()) return getJson(url, init, true);
      return { auth: true };
    }
    const ct = r.headers.get('content-type') || '';
    if (!ct.includes('json')) return r.redirected ? { auth: true } : { error: url + ' -> ' + r.status + ' (not json)' };
    const body = await r.json();
    if (!r.ok && !body.results) return { error: url + ' -> ' + r.status + ' ' + (body.message || '') };
    return { body };
  }
  const dsQuery = (queries) => getJson('/api/ds/query', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ queries, from: String(fromMs), to: String(toMs) })
  });

  const d = await getJson('/api/dashboards/uid/' + encodeURIComponent(uid));
  if (!d.body) return d;
  const dash = d.body.dashboard;

  // ---- resolve template variables ----
  // URL values win. Missing ones (and "All") come from the variable's own SQL query, the way the
  // dashboard does it on load; e.g. $webhost=All is only this site's web servers, while '.*'
  // would ask Zabbix for the whole group (HTTP 500). Zabbix-backed variables can't be resolved
  // server-side, so they fall back to the value saved in the dashboard.
  let V;
  if (knownVars) V = Object.assign({}, knownVars, vars);
  else {
    V = Object.assign({}, vars);
    for (const v of (dash.templating && dash.templating.list) || []) {
      const given = V[v.name];
      const wantAll = given && given.length === 1 && given[0] === '$__all';
      if (given && !wantAll) continue;
      const raw = typeof v.query === 'string' ? v.query : v.query && (v.query.rawSql || v.query.query);
      const sqlDs = v.type === 'query' && raw && v.datasource && /sql|postgres/i.test(v.datasource.type || '');
      if (sqlDs) {
        let unresolved = false;
        const sql = raw.replace(VAR_RE, (m, a, b, c) => {
          const n = a || b || c;
          if (!V[n] || V[n][0] === '$__all') { if (n !== '__all') unresolved = true; return m; }
          return V[n].join(',');
        });
        if (!unresolved) {
          const r = await dsQuery([{ refId: 'A', datasource: v.datasource, rawSql: sql, format: 'table' }]);
          if (r.auth) return { auth: true };
          let opts = [];
          for (const f of ((r.body && r.body.results && r.body.results.A && r.body.results.A.frames) || []))
            for (const x of (f.data.values[0] || [])) if (x !== null && x !== '') opts.push(String(x).trim());
          if (v.regex) { try { const re = new RegExp(v.regex.replace(/^\/|\/[a-z]*$/g, '')); opts = opts.filter(o => re.test(o)); } catch (e) {} }
          opts = [...new Set(opts)];
          if (opts.length) {
            const cur = v.current && v.current.value;
            const curAll = cur === '$__all' || (Array.isArray(cur) && cur[0] === '$__all');
            V[v.name] = wantAll || (v.includeAll && curAll) ? opts : [opts[0]];
            continue;
          }
        }
      }
      if (wantAll) continue; // keep $__all, interpolated as '.*'
      const cur = v.current && v.current.value;
      if (cur !== undefined && cur !== null && cur !== '') V[v.name] = Array.isArray(cur) ? cur.map(String) : [String(cur)];
    }
  }

  function interpolate(str) {
    if (typeof str !== 'string' || !str.includes('$') && !str.includes('[[')) return str;
    const isRegex = /^\/.*\/[a-z]*$/.test(str);
    return str.replace(VAR_RE, (m, a, b, c) => {
      const vals = V[a || b || c];
      if (!vals) return m;
      if (vals.length === 1 && vals[0] === '$__all') return isRegex ? '.*' : '/.*/';
      if (vals.length > 1) {
        const alt = '(' + vals.map(reEscape).join('|') + ')';
        return isRegex ? alt : '/^' + alt + '$/';
      }
      return isRegex ? reEscape(vals[0]) : vals[0];
    });
  }
  const deep = o => Array.isArray(o) ? o.map(deep)
    : (o && typeof o === 'object') ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, deep(v)]))
    : interpolate(o);

  // ---- query panels (in parallel) ----
  const all = [];
  (function walk(ps) { (ps || []).forEach(p => { all.push(p); walk(p.panels); }); })(dash.panels);

  const out = { title: dash.title, vars: V, panels: {} };
  let authLost = false;
  await Promise.all(panelIds.map(async id => {
    const p = all.find(x => x.id === id);
    if (!p) { out.panels[id] = { error: 'panel ' + id + ' not found' }; return; }
    const panelDs = p.datasource && typeof p.datasource === 'object' ? p.datasource : null;
    const queries = (p.targets || []).filter(t => !t.hide).map(t => Object.assign(deep(t), {
      datasource: (t.datasource && typeof t.datasource === 'object' && !String(t.datasource.uid).startsWith('$')) ? t.datasource : panelDs,
      intervalMs: 60000,
      maxDataPoints: 1000
    }));
    const q = await dsQuery(queries);
    if (q.auth) { authLost = true; return; }
    if (!q.body) { out.panels[id] = { title: interpolate(p.title), series: [], error: q.error }; return; }

    const series = [], errors = [];
    for (const res of Object.values(q.body.results || {})) {
      if (res.error) errors.push(res.error);
      for (const f of res.frames || []) {
        const fields = f.schema.fields;
        const ti = fields.findIndex(x => x.type === 'time');
        if (ti < 0) continue;
        const times = f.data.values[ti];
        fields.forEach((fld, i) => {
          if (i === ti || fld.type !== 'number') return;
          const name = (fld.config && (fld.config.displayNameFromDS || fld.config.displayName)) || fld.name || f.schema.name || 'value';
          const vals = f.data.values[i];
          const host = fld.labels && fld.labels.host ? String(fld.labels.host) : null;
          series.push({ name: String(name).replace(/\s+/g, ' ').trim(), host, points: times.map((t, k) => [t, vals[k]]) });
        });
      }
    }
    out.panels[id] = { title: interpolate(p.title), series, error: errors.length ? errors.join('; ') : undefined };
  }));
  return authLost ? { auth: true } : out;
}

// Parse var-* params from a dashboard URL into { name: [values] }.
function varsFromUrl(url) {
  const u = new URL(url);
  const vars = {};
  u.searchParams.forEach((v, k) => {
    if (k.startsWith('var-')) (vars[k.slice(4)] = vars[k.slice(4)] || []).push(v);
  });
  return vars;
}

// A line from the settings list -> dashboard URL. Accepts a full URL or just a site name.
function targetUrl(line) {
  const s = line.trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  return `${GRAFANA_ORIGIN}/d/${DASHBOARD_UID}/site-info?orgId=1&var-sitename=${encodeURIComponent(s)}`;
}

// Link to one panel for this site around a moment in time. Vars the target URL did not carry
// are filled from the resolved ones, so the link opens with the right hosts selected.
function panelLink(baseUrl, resolvedVars, panelId, fromMs, toMs) {
  const u = new URL(baseUrl);
  ['viewPanel', 'editPanel', 'refresh', 'from', 'to'].forEach(k => u.searchParams.delete(k));
  const given = varsFromUrl(baseUrl);
  for (const [n, vals] of Object.entries(resolvedVars || {})) {
    if (given[n]) continue;
    vals.forEach(v => u.searchParams.append('var-' + n, v));
  }
  u.searchParams.set('from', String(Math.round(fromMs)));
  u.searchParams.set('to', String(Math.round(toMs)));
  u.searchParams.set('viewPanel', 'panel-' + panelId);
  return u.toString();
}
