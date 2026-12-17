/* MockHarbor dashboard + in-browser demo engine.
   Server mode talks to /api/* and /mock/*; demo mode (GitHub Pages or no
   reachable server) simulates everything locally with localStorage state. */
(function () {
  'use strict';

  var DEMO_KEY = 'mockharbor-demo-v1';
  var THEME_KEY = 'mockharbor-theme';
  var METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

  var state = {
    mode: 'demo', /* 'demo' | 'server' */
    view: 'dashboard',
    routes: [], collections: [], webhooks: [], captures: [],
    journal: [], audit: [], stats: null, tokens: null,
    routeQuery: '', routeMethod: 'ALL',
    selectedCollectionId: null,
    tryPrefill: null, tryResult: null,
    assertResult: null, assertText: '',
    loading: true, loadError: ''
  };
  var db = null; /* demo database, persisted to localStorage */

  /* ---------- small utilities ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function uid(prefix) {
    return (prefix || 'id') + '-' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }
  function nowIso() { return new Date().toISOString(); }
  function fmtTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
  function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function clone(v) { return JSON.parse(JSON.stringify(v == null ? null : v)); }
  function pretty(value) {
    if (value == null) return '';
    if (typeof value === 'string') {
      var trimmed = value.trim();
      if (trimmed.charAt(0) === '{' || trimmed.charAt(0) === '[') {
        try { return JSON.stringify(JSON.parse(trimmed), null, 2); } catch (e) { return value; }
      }
      return value;
    }
    try { return JSON.stringify(value, null, 2); } catch (e) { return String(value); }
  }
  function bodyToString(body) {
    if (body == null) return '';
    return typeof body === 'string' ? body : JSON.stringify(body);
  }
  function parseMaybeJson(text) {
    if (typeof text !== 'string') return text;
    var t = text.trim();
    if (!t) return '';
    if (t.charAt(0) === '{' || t.charAt(0) === '[') {
      try { return JSON.parse(t); } catch (e) { return text; }
    }
    return text;
  }
  function headersToObject(headers) {
    var out = {};
    if (!headers) return out;
    if (Array.isArray(headers)) {
      headers.forEach(function (h) {
        if (h && h.name) out[String(h.name).toLowerCase()] = h.value;
        else if (h && h.key) out[String(h.key).toLowerCase()] = h.value;
      });
      return out;
    }
    Object.keys(headers).forEach(function (k) { out[k.toLowerCase()] = headers[k]; });
    return out;
  }
  function methodBadge(method) {
    var m = String(method || 'GET').toUpperCase();
    var cls = METHODS.indexOf(m) !== -1 && m !== 'HEAD' && m !== 'OPTIONS' ? m.toLowerCase() : 'other';
    return '<span class="badge badge-' + cls + '">' + esc(m) + '</span>';
  }
  function statusSpan(status) {
    var s = Number(status) || 0;
    var cls = s >= 500 ? 'status-5xx' : s >= 400 ? 'status-4xx' : s >= 300 ? 'status-3xx' : 'status-2xx';
    return '<span class="status ' + cls + '">' + esc(s || '—') + '</span>';
  }
  function toast(message, kind) {
    var root = $('#toast-root');
    if (!root) return;
    var el = document.createElement('div');
    el.className = 'toast' + (kind ? ' is-' + kind : '');
    el.textContent = message;
    root.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 4200);
  }
  function icon(name) {
    var paths = {
      play: '<path d="M7 4l13 8-13 8z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
      edit: '<path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17zM13.5 6.5l3 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
      trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
      copy: '<rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5 15V6a2 2 0 0 1 2-2h9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
      plus: '<path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
      x: '<path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
      refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.6M20 3v5h-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
      shield: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 12l2 2 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
      bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
      anchor: '<circle cx="12" cy="5" r="2.4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.4V21M7 10h10M5 15a7 7 0 0 0 14 0M5 15l-1.8 2.4M5 15l2.6 1.4M19 15l1.8 2.4M19 15l-2.6 1.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
      book: '<path d="M5 3h13v18H5zM9 8h6M9 12h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
      check: '<path d="M4 12.5l5 5L20 6.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
      wave: '<path d="M2 12q2.5-3 5 0t5 0 5 0 5 0M2 17q2.5-3 5 0t5 0 5 0 5 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'
    };
    return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (paths[name] || paths.anchor) + '</svg>';
  }
  function emptyState(title, text, actionHtml) {
    return '<div class="state-card">' + icon('anchor') + '<h3>' + esc(title) + '</h3><p>' + esc(text) + '</p>' +
      (actionHtml || '') + '</div>';
  }
  function download(filename, content, type) {
    var blob = new Blob([content], { type: type || 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 800);
  }
  function copyText(text, label) {
    function done() { toast((label || 'Copied') + ' to clipboard.', 'ok'); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { toast('Copy failed — select the text manually.', 'error'); });
    } else {
      var ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('Copy failed — select the text manually.', 'error'); }
      document.body.removeChild(ta);
    }
  }

  /* ---------- demo seed ---------- */
  function seedDb() {
    var t = Date.now();
    function ago(min) { return new Date(t - min * 60000).toISOString(); }
    return {
      version: 1,
      routes: [
        {
          id: 'route-user', name: 'Get user by id', method: 'GET', path: '/users/:id', status: 200,
          headers: { 'content-type': 'application/json', 'x-mockharbor': 'demo' },
          body: '{\n  "id": "{{param.id}}",\n  "name": "Ada Lovelace",\n  "role": "{{query.role}}",\n  "requestId": "{{uuid}}",\n  "servedAt": "{{now}}"\n}',
          conditions: [], conditionalResponses: [], responses: [],
          latencyMs: 40, jitterMs: 30, errorRate: 0, auth: { mode: 'none' }, rateLimit: null,
          enabled: true, hits: 12, kind: 'rest'
        },
        {
          id: 'route-order', name: 'Create order (conditional)', method: 'POST', path: '/orders', status: 201,
          headers: { 'content-type': 'application/json' },
          body: '{\n  "orderId": "{{uuid}}",\n  "item": "{{body.item}}",\n  "total": {{body.total}},\n  "tier": "standard",\n  "etaDays": 4\n}',
          conditions: [],
          conditionalResponses: [
            {
              conditions: [{ field: 'body.total', operator: '>=', value: 100 }],
              status: 201, headers: { 'content-type': 'application/json', 'x-tier': 'priority' },
              body: '{\n  "orderId": "{{uuid}}",\n  "item": "{{body.item}}",\n  "total": {{body.total}},\n  "tier": "priority",\n  "etaDays": 1,\n  "perk": "free express shipping"\n}'
            },
            {
              conditions: [{ field: 'body.total', operator: '<=', value: 0 }],
              status: 422, headers: { 'content-type': 'application/json' },
              body: '{\n  "error": "total must be greater than zero",\n  "field": "total"\n}'
            }
          ],
          responses: [], latencyMs: 60, jitterMs: 40, errorRate: 0,
          auth: { mode: 'none' }, rateLimit: null, enabled: true, hits: 7, kind: 'rest'
        },
        {
          id: 'route-flaky', name: 'Flaky upstream (scenario)', method: 'GET', path: '/flaky', status: 200,
          headers: { 'content-type': 'application/json' },
          body: '{"ok": true}',
          conditions: [], conditionalResponses: [],
          responses: [
            { status: 503, headers: { 'content-type': 'application/json', 'retry-after': '1' }, body: '{"error":"upstream unavailable","attempt":1}' },
            { status: 503, headers: { 'content-type': 'application/json', 'retry-after': '1' }, body: '{"error":"upstream unavailable","attempt":2}' },
            { status: 200, headers: { 'content-type': 'application/json' }, body: '{"ok":true,"recovered":true,"requestId":"{{uuid}}"}' }
          ],
          latencyMs: 80, jitterMs: 60, errorRate: 0, auth: { mode: 'none' }, rateLimit: null,
          enabled: true, hits: 3, kind: 'rest'
        },
        {
          id: 'route-slow', name: 'Slow report', method: 'GET', path: '/reports/summary', status: 200,
          headers: { 'content-type': 'application/json' },
          body: '{\n  "report": "weekly-summary",\n  "rows": 12840,\n  "generatedAt": "{{now}}",\n  "note": "Simulated 2.4s latency; the demo caps the real wait at 1.2s."\n}',
          conditions: [], conditionalResponses: [], responses: [],
          latencyMs: 2400, jitterMs: 300, errorRate: 0, auth: { mode: 'none' }, rateLimit: null,
          enabled: true, hits: 2, kind: 'rest'
        },
        {
          id: 'route-graphql', name: 'GraphQL GetUser', method: 'POST', path: '/graphql', status: 200,
          headers: { 'content-type': 'application/json' },
          body: '{\n  "data": {\n    "user": {\n      "id": "{{body.variables.id}}",\n      "name": "Grace Hopper",\n      "harbor": "MockHarbor"\n    }\n  }\n}',
          conditions: [], conditionalResponses: [], responses: [],
          latencyMs: 50, jitterMs: 25, errorRate: 0, auth: { mode: 'none' }, rateLimit: null,
          enabled: true, hits: 5, kind: 'graphql', operationName: 'GetUser'
        },
        {
          id: 'route-events', name: 'Live events (SSE)', method: 'GET', path: '/events', status: 200,
          headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' },
          body: '',
          conditions: [], conditionalResponses: [], responses: [],
          latencyMs: 20, jitterMs: 0, errorRate: 0, auth: { mode: 'none' }, rateLimit: null,
          enabled: true, hits: 1, kind: 'sse',
          events: [
            { event: 'connected', data: '{"harbor":"mockharbor","status":"open"}' },
            { event: 'ship.docked', data: '{"ship":"ss-mock","berth":4}' },
            { event: 'heartbeat', data: '{"at":"{{now}}"}' }
          ]
        },
        {
          id: 'route-secret', name: 'Protected profile (bearer)', method: 'GET', path: '/me', status: 200,
          headers: { 'content-type': 'application/json' },
          body: '{\n  "id": "me",\n  "name": "Demo Captain",\n  "plan": "self-hosted"\n}',
          conditions: [], conditionalResponses: [], responses: [],
          latencyMs: 30, jitterMs: 20, errorRate: 0,
          auth: { mode: 'bearer', token: 'demo-token' }, rateLimit: null,
          enabled: true, hits: 0, kind: 'rest'
        }
      ],
      collections: [
        {
          id: 'col-products', name: 'products',
          items: [
            { id: 1, name: 'Harbor Mug', price: 14, stock: 42, tags: ['ceramic', 'blue'] },
            { id: 2, name: 'Anchor Hoodie', price: 48, stock: 17, tags: ['cotton'] },
            { id: 3, name: 'Lighthouse Lamp', price: 79, stock: 8, tags: ['desk', 'warm-light'] },
            { id: 4, name: 'Tide Notebook', price: 9, stock: 120, tags: ['paper', 'a5'] }
          ]
        }
      ],
      webhooks: [
        { id: 'wh-orders', name: 'Order events', path: '/hooks/orders', createdAt: ago(180) }
      ],
      captures: [
        {
          id: 'cap-1', endpoint: '/hooks/orders', method: 'POST', at: ago(42),
          headers: { 'content-type': 'application/json', 'x-event': 'order.created' },
          query: {}, body: '{"event":"order.created","orderId":"ord_1042","total":129.5}'
        },
        {
          id: 'cap-2', endpoint: '/hooks/orders', method: 'POST', at: ago(25),
          headers: { 'content-type': 'application/json', 'x-event': 'order.paid' },
          query: {}, body: '{"event":"order.paid","orderId":"ord_1042","method":"card"}'
        },
        {
          id: 'cap-3', endpoint: '/hooks/orders', method: 'POST', at: ago(6),
          headers: { 'content-type': 'application/json', 'x-event': 'order.shipped' },
          query: { source: 'demo' }, body: '{"event":"order.shipped","orderId":"ord_1042","carrier":"harbor-post"}'
        }
      ],
      journal: [
        { id: 'j-1', at: ago(38), method: 'GET', path: '/users/42', query: { role: 'admin' }, headers: { accept: 'application/json' }, body: '', status: 200, routeId: 'route-user' },
        { id: 'j-2', at: ago(31), method: 'POST', path: '/orders', query: {}, headers: { 'content-type': 'application/json' }, body: '{"item":"Harbor Mug","total":129}', status: 201, routeId: 'route-order' },
        { id: 'j-3', at: ago(19), method: 'GET', path: '/flaky', query: {}, headers: { accept: 'application/json' }, body: '', status: 503, routeId: 'route-flaky' },
        { id: 'j-4', at: ago(11), method: 'POST', path: '/graphql', query: {}, headers: { 'content-type': 'application/json' }, body: '{"operationName":"GetUser","variables":{"id":"7"}}', status: 200, routeId: 'route-graphql' },
        { id: 'j-5', at: ago(4), method: 'GET', path: '/collections/products', query: {}, headers: { accept: 'application/json' }, body: '', status: 200, routeId: null }
      ],
      audit: [
        { id: 'a-1', at: ago(180), action: 'demo.seeded', detail: 'Demo workspace created in your browser.' },
        { id: 'a-2', at: ago(42), action: 'webhook.captured', detail: 'POST /hooks/orders captured.' },
        { id: 'a-3', at: ago(11), action: 'route.hit', detail: 'POST /graphql matched GraphQL GetUser.' }
      ]
    };
  }
  function loadDemoDb() {
    try {
      var raw = localStorage.getItem(DEMO_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.routes)) return parsed;
      }
    } catch (e) { /* fall through to seed */ }
    var fresh = seedDb();
    try { localStorage.setItem(DEMO_KEY, JSON.stringify(fresh)); } catch (e) { /* in-memory only */ }
    return fresh;
  }
  function saveDemoDb() {
    if (state.mode !== 'demo' || !db) return;
    try { localStorage.setItem(DEMO_KEY, JSON.stringify(db)); } catch (e) { /* storage full/blocked */ }
  }
  function syncStateFromDb() {
    state.routes = db.routes || [];
    state.collections = db.collections || [];
    state.webhooks = db.webhooks || [];
    state.captures = db.captures || [];
    state.journal = db.journal || [];
    state.audit = db.audit || [];
  }
  function audit(action, detail) {
    if (state.mode !== 'demo' || !db) return;
    db.audit.unshift({ id: uid('a'), at: nowIso(), action: action, detail: detail });
    db.audit = db.audit.slice(0, 100);
    state.audit = db.audit;
  }

  /* ---------- demo engine ---------- */
  function matchPath(pattern, path) {
    var pParts = String(pattern || '').split('/').filter(Boolean);
    var aParts = String(path || '').split('/').filter(Boolean);
    var params = {};
    for (var i = 0; i < pParts.length; i++) {
      var p = pParts[i];
      if (p === '*') { params['*'] = aParts.slice(i).join('/'); return params; }
      if (i >= aParts.length) return null;
      if (p.charAt(0) === ':') params[p.slice(1)] = decodeURIComponent(aParts[i]);
      else if (p !== aParts[i]) return null;
    }
    return aParts.length === pParts.length ? params : null;
  }
  function dig(obj, dotted) {
    if (!dotted) return undefined;
    var cur = obj;
    var parts = String(dotted).split('.');
    for (var i = 0; i < parts.length; i++) {
      if (cur == null || typeof cur !== 'object') return undefined;
      cur = cur[parts[i]];
    }
    return cur;
  }
  function evalCondition(cond, ctx) {
    if (!cond || typeof cond !== 'object') return false;
    var field = cond.field || cond.path || cond.key || '';
    var root = field.split('.')[0];
    var rest = field.split('.').slice(1).join('.');
    var actual;
    if (root === 'body') actual = dig(ctx.body, rest);
    else if (root === 'query') actual = dig(ctx.query, rest);
    else if (root === 'param' || root === 'params') actual = dig(ctx.params, rest);
    else if (root === 'header' || root === 'headers') actual = ctx.headers[String(rest).toLowerCase()];
    else actual = dig(ctx.body, field);
    var op = cond.operator || cond.op || (cond.equals !== undefined ? '==' : '==');
    var expected = cond.value !== undefined ? cond.value : cond.equals;
    switch (op) {
      case '==': case '=': case 'eq': case 'equals': return String(actual) === String(expected);
      case '!=': case 'ne': return String(actual) !== String(expected);
      case '>': case 'gt': return Number(actual) > Number(expected);
      case '>=': case 'gte': return Number(actual) >= Number(expected);
      case '<': case 'lt': return Number(actual) < Number(expected);
      case '<=': case 'lte': return Number(actual) <= Number(expected);
      case 'contains': return String(actual == null ? '' : actual).indexOf(String(expected)) !== -1;
      case 'exists': return actual !== undefined && actual !== null && actual !== '';
      case 'notExists': return actual === undefined || actual === null || actual === '';
      default: return false;
    }
  }
  function conditionsMatch(conditions, ctx) {
    if (!conditions) return false;
    var list = Array.isArray(conditions) ? conditions : [conditions];
    if (!list.length) return false;
    return list.every(function (c) { return evalCondition(c, ctx); });
  }
  function makeUuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }
  function renderTemplate(text, ctx) {
    return String(text == null ? '' : text).replace(/\{\{\s*([^}]+?)\s*\}\}/g, function (whole, expr) {
      var e = expr.trim();
      if (e === 'uuid') return makeUuid();
      if (e === 'now') return nowIso();
      if (e === 'timestamp') return String(Date.now());
      if (e === 'random') return String(Math.floor(Math.random() * 100000));
      if (e.indexOf('random.') === 0) {
        var max = parseInt(e.slice(7), 10);
        return String(Math.floor(Math.random() * (isNaN(max) ? 100 : max)));
      }
      var root = e.split('.')[0];
      var rest = e.split('.').slice(1).join('.');
      var value;
      if (root === 'param' || root === 'params') value = dig(ctx.params, rest);
      else if (root === 'query') value = dig(ctx.query, rest);
      else if (root === 'body') value = dig(ctx.body, rest);
      else if (root === 'header' || root === 'headers') value = ctx.headers[rest.toLowerCase()];
      else value = undefined;
      if (value === undefined || value === null) return '';
      return typeof value === 'object' ? JSON.stringify(value) : String(value);
    });
  }
  function renderHeaders(headers, ctx) {
    var out = {};
    var obj = headersToObject(headers);
    Object.keys(obj).forEach(function (k) { out[k] = renderTemplate(obj[k], ctx); });
    return out;
  }
  function authFailure(route, headers) {
    var auth = route.auth;
    if (!auth) return null;
    var mode = typeof auth === 'string' ? auth : (auth.mode || auth.type || 'none');
    mode = String(mode).toLowerCase();
    if (mode === 'none' || mode === '' || mode === 'off') return null;
    var token = typeof auth === 'object' ? (auth.token || auth.value || auth.key || '') : '';
    if (mode === 'bearer') {
      var given = String(headers.authorization || '');
      if (token && given !== 'Bearer ' + token) return 'Expected header Authorization: Bearer ' + token;
      if (!token && given.indexOf('Bearer ') !== 0) return 'Expected a Bearer token in the Authorization header.';
      return null;
    }
    if (mode === 'apikey' || mode === 'api-key' || mode === 'api_key') {
      var key = headers['x-api-key'] || '';
      if (token && key !== token) return 'Expected header x-api-key: ' + token;
      if (!token && !key) return 'Expected an x-api-key header.';
      return null;
    }
    if (mode === 'basic') {
      if (String(headers.authorization || '').indexOf('Basic ') !== 0) return 'Expected Basic authentication.';
      return null;
    }
    return null;
  }
  function simulateCollection(req) {
    var m = /^\/collections\/([^/]+)(?:\/([^/]+))?\/?$/.exec(req.path);
    if (!m) return null;
    var name = decodeURIComponent(m[1]);
    var itemId = m[2] ? decodeURIComponent(m[2]) : null;
    var col = null;
    db.collections.forEach(function (c) { if (c.name === name || c.id === name) col = c; });
    if (!col) return { status: 404, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'collection not found', collection: name }), routeId: null };
    var items = col.items || (col.items = []);
    function findItem() {
      for (var i = 0; i < items.length; i++) if (String(items[i].id) === String(itemId)) return i;
      return -1;
    }
    if (req.method === 'GET' && !itemId) {
      return { status: 200, headers: { 'content-type': 'application/json', 'x-total-count': String(items.length) }, body: JSON.stringify(items, null, 2), routeId: null };
    }
    if (req.method === 'GET' && itemId) {
      var gi = findItem();
      if (gi === -1) return { status: 404, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'item not found', id: itemId }), routeId: null };
      return { status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(items[gi], null, 2), routeId: null };
    }
    if (req.method === 'POST' && !itemId) {
      var created = isPlainObject(req.bodyObj) ? clone(req.bodyObj) : { value: req.bodyObj };
      if (created.id === undefined) created.id = items.reduce(function (mx, it) { return Math.max(mx, Number(it.id) || 0); }, 0) + 1;
      items.push(created);
      return { status: 201, headers: { 'content-type': 'application/json' }, body: JSON.stringify(created, null, 2), routeId: null };
    }
    if ((req.method === 'PUT' || req.method === 'PATCH') && itemId) {
      var ui = findItem();
      if (ui === -1) return { status: 404, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'item not found', id: itemId }), routeId: null };
      var patch = isPlainObject(req.bodyObj) ? clone(req.bodyObj) : {};
      items[ui] = req.method === 'PUT' ? Object.assign({}, patch, { id: items[ui].id }) : Object.assign({}, items[ui], patch);
      return { status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(items[ui], null, 2), routeId: null };
    }
    if (req.method === 'DELETE' && itemId) {
      var di = findItem();
      if (di === -1) return { status: 404, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'item not found', id: itemId }), routeId: null };
      items.splice(di, 1);
      return { status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ deleted: true, id: itemId }), routeId: null };
    }
    return { status: 405, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'method not allowed for collection' }), routeId: null };
  }
  /* Simulate one request against the demo engine. req: {method,path,query,headers,body(string)} */
  function simulate(req) {
    var started = performance.now();
    var method = String(req.method || 'GET').toUpperCase();
    var path = req.path || '/';
    if (path.charAt(0) !== '/') path = '/' + path;
    var query = req.query || {};
    var headers = headersToObject(req.headers);
    var bodyObj = parseMaybeJson(req.body || '');
    var normalized = { method: method, path: path, query: query, headers: headers, body: req.body || '', bodyObj: bodyObj };

    var result = simulateCollection(normalized);
    var simulatedMs = 12 + Math.floor(Math.random() * 20);
    var route = null;

    if (!result) {
      var matchedParams = null;
      for (var i = 0; i < db.routes.length; i++) {
        var candidate = db.routes[i];
        if (candidate.enabled === false) continue;
        if (String(candidate.method || 'GET').toUpperCase() !== method) continue;
        var params = matchPath(candidate.path, path);
        if (params) { route = candidate; matchedParams = params; break; }
      }
      if (!route) {
        result = {
          status: 404, headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            error: 'no mock route matched', method: method, path: path,
            hint: 'Create a route for ' + method + ' ' + path + ', or try /users/42, /orders, /flaky, /collections/products.'
          }, null, 2),
          routeId: null
        };
      } else {
        var ctx = { params: matchedParams || {}, query: query, body: isPlainObject(bodyObj) || Array.isArray(bodyObj) ? bodyObj : {}, headers: headers };
        simulatedMs = Math.max(0, (Number(route.latencyMs) || 0) + Math.floor(Math.random() * (Number(route.jitterMs) || 0)));
        var authError = authFailure(route, headers);
        if (authError) {
          result = {
            status: 401,
            headers: { 'content-type': 'application/json', 'www-authenticate': 'Bearer realm="mockharbor"' },
            body: JSON.stringify({ error: 'unauthorized', detail: authError }, null, 2),
            routeId: route.id
          };
        } else if (route.kind === 'graphql' && route.operationName && isPlainObject(bodyObj) &&
                   bodyObj.operationName && bodyObj.operationName !== route.operationName) {
          result = {
            status: 400, headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ errors: [{ message: 'Unknown operation "' + bodyObj.operationName + '". This mock serves "' + route.operationName + '".' }] }, null, 2),
            routeId: route.id
          };
        } else if ((Number(route.errorRate) || 0) > 0 && Math.random() * 100 < Number(route.errorRate)) {
          result = {
            status: Number(route.errorStatus) || 500,
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ error: 'simulated failure', errorRate: Number(route.errorRate), route: route.name || route.path }, null, 2),
            routeId: route.id
          };
        } else {
          var chosen = null;
          var conditional = route.conditionalResponses || [];
          for (var c = 0; c < conditional.length; c++) {
            if (conditionsMatch(conditional[c].conditions || conditional[c].condition, ctx)) { chosen = conditional[c]; break; }
          }
          if (!chosen && Array.isArray(route.responses) && route.responses.length) {
            chosen = route.responses[(Number(route.hits) || 0) % route.responses.length];
          }
          if (route.kind === 'sse' && !chosen) {
            var events = route.events && route.events.length ? route.events : [{ event: 'message', data: '{"ok":true}' }];
            var sseBody = events.map(function (ev) {
              var data = typeof ev === 'string' ? ev : (ev.data != null ? bodyToString(ev.data) : JSON.stringify(ev));
              var name = typeof ev === 'object' && ev.event ? ev.event : 'message';
              return 'event: ' + name + '\ndata: ' + renderTemplate(data, ctx) + '\n';
            }).join('\n');
            result = {
              status: Number(route.status) || 200,
              headers: Object.assign({ 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }, renderHeaders(route.headers, ctx)),
              body: sseBody, routeId: route.id
            };
          } else {
            var source = chosen || route;
            if (chosen && Number(chosen.latencyMs)) simulatedMs = Number(chosen.latencyMs);
            result = {
              status: Number(source.status) || 200,
              headers: Object.assign({ 'content-type': 'application/json' }, renderHeaders(source.headers || route.headers, ctx)),
              body: renderTemplate(bodyToString(source.body != null ? source.body : route.body), ctx),
              routeId: route.id
            };
          }
        }
        route.hits = (Number(route.hits) || 0) + 1;
      }
    }

    var waitMs = Math.min(simulatedMs, 1200);
    return new Promise(function (resolve) {
      setTimeout(function () {
        db.journal.unshift({
          id: uid('j'), at: nowIso(), method: method, path: path, query: query,
          headers: headers, body: req.body || '', status: result.status, routeId: result.routeId || null
        });
        db.journal = db.journal.slice(0, 200);
        syncStateFromDb();
        saveDemoDb();
        resolve({
          status: result.status, headers: result.headers, body: result.body,
          ms: Math.round(performance.now() - started), simulatedMs: simulatedMs,
          routeId: result.routeId || null, routeName: route ? (route.name || route.path) : null
        });
      }, waitMs);
    });
  }

  /* ---------- server API ---------- */
  function fetchJson(path, options) {
    options = options || {};
    var init = { method: options.method || 'GET', headers: { accept: 'application/json' } };
    if (options.body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
    }
    return fetch(path, init).then(function (res) {
      return res.text().then(function (text) {
        var data = parseMaybeJson(text);
        if (!res.ok) {
          var msg = isPlainObject(data) && (data.error || data.message) ? (data.error || data.message) : ('HTTP ' + res.status);
          throw new Error(msg);
        }
        return data;
      });
    });
  }
  function asList(data, keys) {
    if (Array.isArray(data)) return data;
    if (isPlainObject(data)) {
      for (var i = 0; i < keys.length; i++) if (Array.isArray(data[keys[i]])) return data[keys[i]];
      var names = Object.keys(data);
      for (var j = 0; j < names.length; j++) if (Array.isArray(data[names[j]])) return data[names[j]];
    }
    return [];
  }
  function loadServerData() {
    function soft(promise, fallback) { return promise.catch(function () { return fallback; }); }
    return Promise.all([
      soft(fetchJson('/api/routes'), []),
      soft(fetchJson('/api/collections'), []),
      soft(fetchJson('/api/webhooks'), []),
      soft(fetchJson('/api/captures'), []),
      soft(fetchJson('/api/journal'), []),
      soft(fetchJson('/api/audit'), []),
      soft(fetchJson('/api/stats'), null)
    ]).then(function (r) {
      state.routes = asList(r[0], ['routes', 'items', 'data']);
      state.collections = asList(r[1], ['collections', 'items', 'data']);
      state.webhooks = asList(r[2], ['webhooks', 'endpoints', 'items', 'data']);
      state.captures = asList(r[3], ['captures', 'items', 'data']);
      state.journal = asList(r[4], ['journal', 'entries', 'items', 'data']);
      state.audit = asList(r[5], ['audit', 'entries', 'items', 'data']);
      state.stats = isPlainObject(r[6]) ? r[6] : null;
    });
  }
  function refreshData() {
    if (state.mode === 'demo') { syncStateFromDb(); saveDemoDb(); return Promise.resolve(); }
    return loadServerData();
  }

  /* CRUD abstraction shared by demo + server */
  function saveRoute(route, isNew) {
    if (state.mode === 'demo') {
      if (isNew) db.routes.unshift(route);
      else db.routes = db.routes.map(function (r) { return r.id === route.id ? route : r; });
      audit(isNew ? 'route.created' : 'route.updated', route.method + ' ' + route.path);
      syncStateFromDb(); saveDemoDb();
      return Promise.resolve(route);
    }
    return fetchJson(isNew ? '/api/routes' : '/api/routes/' + encodeURIComponent(route.id), {
      method: isNew ? 'POST' : 'PUT', body: route
    }).then(refreshData);
  }
  function deleteRoute(id) {
    if (state.mode === 'demo') {
      db.routes = db.routes.filter(function (r) { return r.id !== id; });
      audit('route.deleted', id); syncStateFromDb(); saveDemoDb();
      return Promise.resolve();
    }
    return fetchJson('/api/routes/' + encodeURIComponent(id), { method: 'DELETE' }).then(refreshData);
  }
  function saveCollection(col, isNew) {
    if (state.mode === 'demo') {
      if (isNew) db.collections.unshift(col);
      else db.collections = db.collections.map(function (c) { return c.id === col.id ? col : c; });
      audit(isNew ? 'collection.created' : 'collection.updated', col.name);
      syncStateFromDb(); saveDemoDb();
      return Promise.resolve(col);
    }
    return fetchJson(isNew ? '/api/collections' : '/api/collections/' + encodeURIComponent(col.id), {
      method: isNew ? 'POST' : 'PUT', body: col
    }).then(refreshData);
  }
  function deleteCollection(id) {
    if (state.mode === 'demo') {
      db.collections = db.collections.filter(function (c) { return c.id !== id; });
      audit('collection.deleted', id); syncStateFromDb(); saveDemoDb();
      return Promise.resolve();
    }
    return fetchJson('/api/collections/' + encodeURIComponent(id), { method: 'DELETE' }).then(refreshData);
  }

  /* ---------- shell ---------- */
  var VIEW_META = {
    dashboard: ['Dashboard', 'Your mock harbor at a glance.'],
    routes: ['Routes', 'Mock endpoints with templating, conditions, scenarios and failure simulation.'],
    tryit: ['Try it', 'Send a request to a mock route and inspect the response.'],
    collections: ['Collections', 'Stateful REST collections your mocks can read and write.'],
    journal: ['Journal', 'Every request that reached the harbor, newest first.'],
    webhooks: ['Webhooks', 'Capture incoming webhooks and inspect their payloads.'],
    assertions: ['Assertions', 'Contract checks you can run against your mocks.'],
    importexport: ['Import / Export', 'Bring OpenAPI in; take your harbor anywhere.'],
    settings: ['Settings', 'Theme, tokens, activity and demo data.']
  };
  function mockBase() {
    return state.mode === 'server' ? (window.location.origin + '/mock') : '(demo engine)';
  }
  function updateShell() {
    var badge = $('#mode-badge');
    var label = $('#mode-label');
    var pill = $('#topbar-mode');
    if (state.mode === 'demo') {
      badge.className = 'mode-badge is-demo';
      label.textContent = 'Live demo — data stays in your browser';
      pill.className = 'pill is-demo';
      pill.textContent = 'Live demo';
    } else {
      badge.className = 'mode-badge is-server';
      label.textContent = 'Connected to server';
      pill.className = 'pill is-server';
      pill.textContent = 'Connected to server';
    }
    $('#footer-base').textContent = state.mode === 'server' ? 'mock base: ' + mockBase() : 'demo mode: no server, nothing leaves this browser';
    $('#count-routes').textContent = state.routes.length || '';
    $('#count-collections').textContent = state.collections.length || '';
    $('#count-journal').textContent = state.journal.length || '';
    $('#count-captures').textContent = state.captures.length || '';
    var meta = VIEW_META[state.view] || VIEW_META.dashboard;
    $('#view-title').textContent = meta[0];
    $('#view-subtitle').textContent = meta[1];
    $all('.nav-item').forEach(function (btn) {
      var active = btn.getAttribute('data-view') === state.view;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
    });
    var theme = document.documentElement.getAttribute('data-theme');
    $('#theme-label').textContent = theme === 'light' ? 'Dark theme' : 'Light theme';
  }
  function render() {
    updateShell();
    var boot = $('#boot-state');
    if (boot) boot.remove();
    var view = $('#view');
    var renderers = {
      dashboard: renderDashboard, routes: renderRoutes, tryit: renderTryIt,
      collections: renderCollections, journal: renderJournal, webhooks: renderWebhooks,
      assertions: renderAssertions, importexport: renderImportExport, settings: renderSettings
    };
    view.innerHTML = '<div class="view-enter">' + (renderers[state.view] || renderDashboard)() + '</div>';
    var binders = {
      dashboard: bindDashboard, routes: bindRoutes, tryit: bindTryIt,
      collections: bindCollections, journal: bindJournal, webhooks: bindWebhooks,
      assertions: bindAssertions, importexport: bindImportExport, settings: bindSettings
    };
    (binders[state.view] || function () {})();
    $all('[data-copy]', view).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var target = document.getElementById(btn.getAttribute('data-copy'));
        if (target) copyText(target.textContent, 'Snippet');
      });
    });
  }
  function go(view) {
    state.view = view;
    render();
    var main = $('#main');
    if (main && window.innerWidth <= 860) main.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function openModal(html, label) {
    closeModal();
    var root = $('#modal-root');
    root.innerHTML = '<div class="modal-backdrop" data-close><div class="modal" role="dialog" aria-modal="true" aria-label="' +
      esc(label || 'Dialog') + '">' + html + '</div></div>';
    var backdrop = $('.modal-backdrop', root);
    backdrop.addEventListener('mousedown', function (ev) { if (ev.target === backdrop) closeModal(); });
    $all('[data-close-btn]', root).forEach(function (btn) { btn.addEventListener('click', closeModal); });
    var first = $('input, select, textarea, button', root);
    if (first) first.focus();
    document.addEventListener('keydown', modalKeys);
    return root;
  }
  function modalKeys(ev) { if (ev.key === 'Escape') closeModal(); }
  function closeModal() {
    var root = $('#modal-root');
    if (root) root.innerHTML = '';
    document.removeEventListener('keydown', modalKeys);
  }
  function confirmModal(title, text, confirmLabel) {
    return new Promise(function (resolve) {
      var root = openModal(
        '<div class="modal-head"><div><h2>' + esc(title) + '</h2><p>' + esc(text) + '</p></div></div>' +
        '<div class="modal-actions"><button type="button" class="btn" data-close-btn>Cancel</button>' +
        '<button type="button" class="btn btn-danger" id="confirm-yes">' + esc(confirmLabel || 'Delete') + '</button></div>',
        title
      );
      $('#confirm-yes', root).addEventListener('click', function () { closeModal(); resolve(true); });
      $all('[data-close-btn]', root).forEach(function (b) {
        b.addEventListener('click', function () { resolve(false); });
      });
    });
  }
  function journalRow(entry) {
    return '<div class="list-row">' + methodBadge(entry.method) +
      '<div class="grow truncate"><span class="mono">' + esc(entry.path) + '</span>' +
      '<span class="sub faint small" style="display:block">' + esc(fmtTime(entry.at)) + '</span></div>' +
      statusSpan(entry.status) + '</div>';
  }
  function routeName(route) { return route.name || (route.method + ' ' + route.path); }
  function prefillTry(method, path, body, headers) {
    state.tryPrefill = { method: method, path: path, body: body || '', headers: headers || '' };
    state.tryResult = null;
    go('tryit');
  }
  function sampleBodyFor(route) {
    if (route.kind === 'graphql') {
      return JSON.stringify({ operationName: route.operationName || 'GetUser', query: 'query ' + (route.operationName || 'GetUser') + ' { user { id name } }', variables: { id: '7' } }, null, 2);
    }
    if (String(route.method).toUpperCase() === 'POST' && route.path === '/orders') {
      return JSON.stringify({ item: 'Harbor Mug', total: 129 }, null, 2);
    }
    if (['POST', 'PUT', 'PATCH'].indexOf(String(route.method).toUpperCase()) !== -1) return '{\n  "example": true\n}';
    return '';
  }
  function concretePath(route) {
    return String(route.path || '/').replace(/:([A-Za-z0-9_]+)/g, function (m, name) {
      return name === 'id' ? '42' : 'demo';
    }).replace(/\*$/, 'demo');
  }

  /* ---------- Dashboard ---------- */
  function renderDashboard() {
    var totalHits = state.routes.reduce(function (sum, r) { return sum + (Number(r.hits) || 0); }, 0);
    var enabled = state.routes.filter(function (r) { return r.enabled !== false; }).length;
    var items = state.collections.reduce(function (sum, c) { return sum + ((c.items || []).length); }, 0);
    if (state.stats && state.mode === 'server') {
      if (typeof state.stats.totalHits === 'number') totalHits = state.stats.totalHits;
      if (typeof state.stats.requests === 'number') totalHits = state.stats.requests;
    }
    var base = state.mode === 'server' ? window.location.origin + '/mock' : 'https://your-harbor.example/mock';
    var curl = 'curl ' + base + '/users/42?role=admin\n\n' +
      'curl -X POST ' + base + '/orders \\\n  -H "content-type: application/json" \\\n  -d \'{"item":"Harbor Mug","total":129}\'';
    var recent = state.journal.slice(0, 6);
    var features = [
      ['bolt', 'Templated responses', 'Echo params, query and body with {{param.id}}, {{body.total}}, {{uuid}} and {{now}} — mocks that answer like the real thing.'],
      ['refresh', 'Scenarios & failures', 'Sequence 503, 503, 200 to test retries; add latency, jitter and error rates to rehearse slow and flaky upstreams.'],
      ['anchor', 'Webhook capture', 'Point any sender at a capture endpoint and inspect headers, query and payload — no tunnel, no third party.'],
      ['book', 'Journal everything', 'Every request is journaled with status and payload, ready to replay from the Try-it console.'],
      ['shield', 'Auth simulation', 'Require bearer, API-key or basic auth per route so client auth handling gets tested before production does it.'],
      ['check', 'Contract assertions', 'Pin status and body expectations as checks and run them against your mocks in one click.']
    ];
    return '' +
      '<div class="hero"><h2>Mock the API. Capture the webhook. Keep the data.</h2>' +
      '<p>MockHarbor is a self-hosted sandbox for REST, GraphQL and SSE mocks with conditions, scenarios, latency and failure simulation — plus webhook capture, a request journal and contract assertions. ' +
      (state.mode === 'demo'
        ? 'You are in the live demo: everything below runs in your browser and persists locally. Try a route, break it, reset it.'
        : 'You are connected to your server; mocks are served under <span class="mono">/mock</span>.') +
      '</p><div class="hero-actions">' +
      '<button type="button" class="btn btn-primary" id="dash-try">' + icon('play') + 'Try a mock request</button>' +
      '<button type="button" class="btn" id="dash-new">' + icon('plus') + 'Create a route</button>' +
      '<button type="button" class="btn btn-ghost" id="dash-import">Import OpenAPI</button>' +
      '</div></div>' +
      '<div class="grid grid-stats" role="list" aria-label="Harbor statistics">' +
      statCard('Mock routes', state.routes.length, enabled + ' enabled') +
      statCard('Total hits', totalHits, state.journal.length + ' journaled requests') +
      statCard('Collections', state.collections.length, items + ' items stored') +
      statCard('Webhook captures', state.captures.length, state.webhooks.length + ' capture endpoints') +
      '</div>' +
      '<div class="grid grid-2" style="margin-top:16px">' +
      '<div class="card"><div class="card-head"><div><h2>Recent requests</h2><p>Latest journal entries.</p></div>' +
      '<button type="button" class="btn btn-sm btn-ghost" data-goto="journal">Open journal</button></div>' +
      (recent.length ? '<div class="list">' + recent.map(journalRow).join('') + '</div>'
        : '<p class="muted">No requests yet. Send one from Try it and it will land here.</p>') +
      '</div>' +
      '<div class="card"><div class="card-head"><div><h2>Quick start</h2><p>' +
      (state.mode === 'demo' ? 'On a self-hosted server these hit /mock; in this demo use Try it.' : 'Your mocks answer under /mock on this origin.') +
      '</p></div></div>' +
      '<div class="code-wrap"><pre class="code" id="curl-snippet">' + esc(curl) + '</pre>' +
      '<button type="button" class="btn copy-btn" data-copy="curl-snippet">Copy</button></div>' +
      '<div class="chip-row" style="margin-top:14px">' +
      state.routes.slice(0, 6).map(function (r) {
        return '<button type="button" class="chip" data-quick-try="' + esc(r.id) + '" aria-label="Try ' + esc(routeName(r)) + '">' +
          esc(String(r.method || 'GET').toUpperCase() + ' ' + r.path) + '</button>';
      }).join('') + '</div></div></div>' +
      '<h2 class="section-title">What the harbor does</h2>' +
      '<div class="grid grid-3">' + features.map(function (f) {
        return '<div class="card feature">' + icon(f[0]) + '<h3>' + esc(f[1]) + '</h3><p>' + esc(f[2]) + '</p></div>';
      }).join('') + '</div>';
  }
  function statCard(label, value, sub) {
    return '<div class="card stat" role="listitem"><div class="stat-label">' + esc(label) + '</div>' +
      '<div class="stat-value">' + esc(value) + '</div><div class="stat-sub">' + esc(sub) + '</div></div>';
  }
  function bindDashboard() {
    var tryBtn = $('#dash-try');
    if (tryBtn) tryBtn.addEventListener('click', function () { prefillTry('GET', '/users/42?role=admin'); });
    var newBtn = $('#dash-new');
    if (newBtn) newBtn.addEventListener('click', function () { openRouteEditor(null); });
    var imp = $('#dash-import');
    if (imp) imp.addEventListener('click', function () { go('importexport'); });
    $all('[data-goto]').forEach(function (b) { b.addEventListener('click', function () { go(b.getAttribute('data-goto')); }); });
    $all('[data-quick-try]').forEach(function (b) {
      b.addEventListener('click', function () {
        var route = state.routes.filter(function (r) { return r.id === b.getAttribute('data-quick-try'); })[0];
        if (route) prefillTry(route.method, concretePath(route), sampleBodyFor(route));
      });
    });
  }

  /* ---------- Routes ---------- */
  function filteredRoutes() {
    var q = state.routeQuery.trim().toLowerCase();
    return state.routes.filter(function (r) {
      if (state.routeMethod !== 'ALL' && String(r.method || '').toUpperCase() !== state.routeMethod) return false;
      if (!q) return true;
      return (String(r.name || '') + ' ' + String(r.path || '') + ' ' + String(r.kind || '')).toLowerCase().indexOf(q) !== -1;
    });
  }
  function routeBadges(route) {
    var out = '';
    if (route.kind && route.kind !== 'rest') out += ' <span class="badge badge-kind">' + esc(route.kind) + (route.operationName ? ': ' + esc(route.operationName) : '') + '</span>';
    if (Array.isArray(route.responses) && route.responses.length) out += ' <span class="badge badge-kind">scenario ×' + route.responses.length + '</span>';
    if (Array.isArray(route.conditionalResponses) && route.conditionalResponses.length) out += ' <span class="badge badge-kind">conditional</span>';
    if (Number(route.latencyMs) > 0) out += ' <span class="badge badge-kind">' + esc(route.latencyMs) + 'ms</span>';
    if (Number(route.errorRate) > 0) out += ' <span class="badge badge-kind">' + esc(route.errorRate) + '% errors</span>';
    var authMode = route.auth && (route.auth.mode || route.auth.type);
    if (authMode && authMode !== 'none') out += ' <span class="badge badge-kind">auth: ' + esc(authMode) + '</span>';
    return out;
  }
  function renderRoutes() {
    var rows = filteredRoutes();
    var head = '<div class="toolbar">' +
      '<label class="field grow">Search routes<input type="search" id="route-search" placeholder="Name, path or kind…" value="' + esc(state.routeQuery) + '" aria-label="Search routes"></label>' +
      '<label class="field">Method<select id="route-method" aria-label="Filter by method">' +
      ['ALL'].concat(METHODS).map(function (m) {
        return '<option value="' + m + '"' + (state.routeMethod === m ? ' selected' : '') + '>' + (m === 'ALL' ? 'All methods' : m) + '</option>';
      }).join('') + '</select></label>' +
      '<button type="button" class="btn btn-primary" id="route-new">' + icon('plus') + 'New route</button></div>';
    if (!state.routes.length) {
      return head + emptyState('No routes in this harbor yet',
        'Create your first mock route, or import an OpenAPI document to generate routes from a spec.',
        '<div style="display:flex;gap:12px;flex-wrap:wrap;justify-content:center"><button type="button" class="btn btn-primary" id="route-new-empty">Create a route</button>' +
        '<button type="button" class="btn" id="route-import-empty">Import OpenAPI</button></div>');
    }
    if (!rows.length) return head + emptyState('No routes match', 'Try a different search or method filter.');
    return head + '<div class="table-wrap"><table aria-label="Mock routes"><thead><tr>' +
      '<th scope="col">Route</th><th scope="col">Status</th><th scope="col">Hits</th><th scope="col">State</th><th scope="col"><span class="faint">Actions</span></th>' +
      '</tr></thead><tbody>' + rows.map(function (r) {
        return '<tr><td>' + methodBadge(r.method) + ' <span class="mono">' + esc(r.path) + '</span>' +
          '<span class="sub">' + esc(routeName(r)) + routeBadges(r) + '</span></td>' +
          '<td>' + statusSpan(r.status || 200) + '</td>' +
          '<td class="mono">' + esc(Number(r.hits) || 0) + '</td>' +
          '<td><span class="dot ' + (r.enabled === false ? 'off' : 'on') + '" aria-hidden="true"></span> ' + (r.enabled === false ? 'Disabled' : 'Enabled') + '</td>' +
          '<td><div class="row-actions">' +
          '<button type="button" class="icon-btn" data-route-try="' + esc(r.id) + '" aria-label="Try ' + esc(routeName(r)) + '" title="Try it">' + icon('play') + '</button>' +
          '<button type="button" class="icon-btn" data-route-edit="' + esc(r.id) + '" aria-label="Edit ' + esc(routeName(r)) + '" title="Edit">' + icon('edit') + '</button>' +
          '<button type="button" class="icon-btn" data-route-dupe="' + esc(r.id) + '" aria-label="Duplicate ' + esc(routeName(r)) + '" title="Duplicate">' + icon('copy') + '</button>' +
          '<button type="button" class="icon-btn is-danger" data-route-del="' + esc(r.id) + '" aria-label="Delete ' + esc(routeName(r)) + '" title="Delete">' + icon('trash') + '</button>' +
          '</div></td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="faint small" style="margin-top:12px">Paths support <span class="mono">:param</span> segments and a trailing <span class="mono">*</span> wildcard. ' +
      (state.mode === 'server' ? 'Mocks answer at <span class="mono">' + esc(mockBase()) + '/&lt;path&gt;</span>.' : 'In demo mode the in-browser engine answers these routes.') + '</p>';
  }
  function bindRoutes() {
    var search = $('#route-search');
    if (search) search.addEventListener('input', function () {
      state.routeQuery = search.value;
      var pos = search.selectionStart;
      render();
      var again = $('#route-search');
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) { /* noop */ } }
    });
    var method = $('#route-method');
    if (method) method.addEventListener('change', function () { state.routeMethod = method.value; render(); });
    ['route-new', 'route-new-empty'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.addEventListener('click', function () { openRouteEditor(null); });
    });
    var imp = $('#route-import-empty');
    if (imp) imp.addEventListener('click', function () { go('importexport'); });
    function byId(id) { return state.routes.filter(function (r) { return r.id === id; })[0]; }
    $all('[data-route-try]').forEach(function (b) {
      b.addEventListener('click', function () {
        var r = byId(b.getAttribute('data-route-try'));
        if (r) prefillTry(r.method, concretePath(r), sampleBodyFor(r));
      });
    });
    $all('[data-route-edit]').forEach(function (b) {
      b.addEventListener('click', function () { openRouteEditor(byId(b.getAttribute('data-route-edit'))); });
    });
    $all('[data-route-dupe]').forEach(function (b) {
      b.addEventListener('click', function () {
        var r = byId(b.getAttribute('data-route-dupe'));
        if (!r) return;
        var copy = clone(r);
        copy.id = uid('route');
        copy.name = routeName(r) + ' copy';
        copy.hits = 0;
        saveRoute(copy, true).then(function () { toast('Route duplicated.', 'ok'); render(); })
          .catch(function (e) { toast('Duplicate failed: ' + e.message, 'error'); });
      });
    });
    $all('[data-route-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        var r = byId(b.getAttribute('data-route-del'));
        confirmModal('Delete route?', 'Delete ' + (r ? routeName(r) : 'this route') + '? This cannot be undone.', 'Delete route')
          .then(function (yes) {
            if (!yes) return;
            return deleteRoute(b.getAttribute('data-route-del')).then(function () { toast('Route deleted.', 'ok'); render(); });
          })
          .catch(function (e) { toast('Delete failed: ' + e.message, 'error'); });
      });
    });
  }
  function openRouteEditor(route) {
    var isNew = !route;
    var r = route || {
      id: uid('route'), name: '', method: 'GET', path: '/example/:id', status: 200,
      headers: { 'content-type': 'application/json' },
      body: '{\n  "id": "{{param.id}}",\n  "ok": true\n}',
      conditions: [], conditionalResponses: [], responses: [],
      latencyMs: 0, jitterMs: 0, errorRate: 0, auth: { mode: 'none' }, enabled: true, hits: 0, kind: 'rest'
    };
    var authMode = (r.auth && (r.auth.mode || r.auth.type)) || 'none';
    var authToken = (r.auth && r.auth.token) || '';
    var root = openModal(
      '<div class="modal-head"><div><h2>' + (isNew ? 'New mock route' : 'Edit route') + '</h2>' +
      '<p>Templates: <span class="mono">{{param.x}} {{query.x}} {{body.x}} {{uuid}} {{random}} {{now}}</span></p></div>' +
      '<button type="button" class="icon-btn" data-close-btn aria-label="Close">' + icon('x') + '</button></div>' +
      '<form id="route-form" novalidate><div class="form-grid">' +
      '<label class="field">Name<input id="rf-name" value="' + esc(r.name || '') + '" placeholder="Get user by id"></label>' +
      '<label class="field">Kind<select id="rf-kind">' +
      ['rest', 'graphql', 'sse'].map(function (k) { return '<option value="' + k + '"' + (r.kind === k ? ' selected' : '') + '>' + k.toUpperCase() + '</option>'; }).join('') +
      '</select></label>' +
      '<label class="field">Method<select id="rf-method">' +
      METHODS.map(function (m) { return '<option value="' + m + '"' + (String(r.method).toUpperCase() === m ? ' selected' : '') + '>' + m + '</option>'; }).join('') +
      '</select></label>' +
      '<label class="field">Path<input id="rf-path" class="mono" value="' + esc(r.path || '/') + '" placeholder="/users/:id" required></label>' +
      '<label class="field">Status<input id="rf-status" type="number" min="100" max="599" value="' + esc(r.status || 200) + '"></label>' +
      '<label class="field">GraphQL operation (optional)<input id="rf-operation" class="mono" value="' + esc(r.operationName || '') + '" placeholder="GetUser"></label>' +
      '<label class="field full">Response headers (JSON)<textarea id="rf-headers" rows="3" spellcheck="false">' + esc(pretty(r.headers || {})) + '</textarea></label>' +
      '<label class="field full">Response body<span class="hint">JSON or text. Template variables are rendered per request.</span>' +
      '<textarea id="rf-body" rows="7" spellcheck="false">' + esc(bodyToString(r.body)) + '</textarea></label>' +
      '<label class="field full">Conditional responses (JSON array)<span class="hint">Each item: {"conditions":[{"field":"body.total","operator":">=","value":100}],"status":201,"body":"…"}. First match wins.</span>' +
      '<textarea id="rf-conditional" rows="4" spellcheck="false">' + esc(pretty(r.conditionalResponses || [])) + '</textarea></label>' +
      '<label class="field full">Scenario responses (JSON array)<span class="hint">Served in sequence, cycling: [{"status":503,"body":"…"},{"status":200,"body":"…"}].</span>' +
      '<textarea id="rf-responses" rows="4" spellcheck="false">' + esc(pretty(r.responses || [])) + '</textarea></label>' +
      '<label class="field">Latency (ms)<input id="rf-latency" type="number" min="0" max="60000" value="' + esc(Number(r.latencyMs) || 0) + '"></label>' +
      '<label class="field">Jitter (ms)<input id="rf-jitter" type="number" min="0" max="60000" value="' + esc(Number(r.jitterMs) || 0) + '"></label>' +
      '<label class="field">Error rate (%)<input id="rf-error" type="number" min="0" max="100" value="' + esc(Number(r.errorRate) || 0) + '"></label>' +
      '<label class="field">Auth mode<select id="rf-auth">' +
      [['none', 'None'], ['bearer', 'Bearer token'], ['apikey', 'API key header'], ['basic', 'Basic']].map(function (o) {
        return '<option value="' + o[0] + '"' + (authMode === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></label>' +
      '<label class="field">Auth token / key<span class="hint">Leave empty to accept any credential of that type.</span>' +
      '<input id="rf-auth-token" class="mono" value="' + esc(authToken) + '" placeholder="demo-token" autocomplete="off"></label>' +
      '<label class="check"><input type="checkbox" id="rf-enabled"' + (r.enabled === false ? '' : ' checked') + '> Enabled</label>' +
      '</div><p class="alert alert-error" id="rf-error-msg" hidden></p>' +
      '<div class="modal-actions"><button type="button" class="btn" data-close-btn>Cancel</button>' +
      '<button type="submit" class="btn btn-primary">' + (isNew ? 'Create route' : 'Save route') + '</button></div></form>',
      isNew ? 'New mock route' : 'Edit route'
    );
    $all('[data-close-btn]', root).forEach(function (b) { b.addEventListener('click', closeModal); });
    $('#route-form', root).addEventListener('submit', function (ev) {
      ev.preventDefault();
      var errBox = $('#rf-error-msg', root);
      function fail(msg) { errBox.hidden = false; errBox.textContent = msg; }
      function jsonField(id, label, fallback) {
        var raw = $(id, root).value.trim();
        if (!raw) return fallback;
        try { return JSON.parse(raw); } catch (e) { throw new Error(label + ' is not valid JSON: ' + e.message); }
      }
      var path = $('#rf-path', root).value.trim();
      if (!path) return fail('Path is required, for example /users/:id.');
      if (path.charAt(0) !== '/') path = '/' + path;
      var saved;
      try {
        saved = Object.assign({}, r, {
          name: $('#rf-name', root).value.trim(),
          kind: $('#rf-kind', root).value,
          method: $('#rf-method', root).value,
          path: path,
          status: Math.min(599, Math.max(100, parseInt($('#rf-status', root).value, 10) || 200)),
          operationName: $('#rf-operation', root).value.trim() || undefined,
          headers: jsonField('#rf-headers', 'Headers', {}),
          body: $('#rf-body', root).value,
          conditionalResponses: jsonField('#rf-conditional', 'Conditional responses', []),
          responses: jsonField('#rf-responses', 'Scenario responses', []),
          conditions: r.conditions || [],
          latencyMs: Math.max(0, parseInt($('#rf-latency', root).value, 10) || 0),
          jitterMs: Math.max(0, parseInt($('#rf-jitter', root).value, 10) || 0),
          errorRate: Math.min(100, Math.max(0, parseFloat($('#rf-error', root).value) || 0)),
          auth: { mode: $('#rf-auth', root).value, token: $('#rf-auth-token', root).value.trim() },
          enabled: $('#rf-enabled', root).checked
        });
      } catch (e) { return fail(e.message); }
      if (saved.kind === 'sse' && !saved.events) {
        saved.events = [{ event: 'message', data: bodyToString(saved.body) || '{"ok":true}' }];
      }
      saveRoute(saved, isNew).then(function () {
        closeModal();
        toast(isNew ? 'Route created.' : 'Route saved.', 'ok');
        if (state.view !== 'routes') go('routes'); else render();
      }).catch(function (e) { fail('Save failed: ' + e.message); });
    });
  }

  /* ---------- Try it ---------- */
  function splitPathQuery(raw) {
    var text = String(raw || '/').trim() || '/';
    var qIndex = text.indexOf('?');
    var path = qIndex === -1 ? text : text.slice(0, qIndex);
    var query = {};
    if (qIndex !== -1) {
      new URLSearchParams(text.slice(qIndex + 1)).forEach(function (v, k) { query[k] = v; });
    }
    if (path.charAt(0) !== '/') path = '/' + path;
    return { path: path, query: query };
  }
  function renderTryIt() {
    var p = state.tryPrefill || { method: 'GET', path: '/users/42?role=admin', body: '', headers: '' };
    var result = state.tryResult;
    var examples = [
      ['GET', '/users/42?role=admin', ''],
      ['POST', '/orders', '{\n  "item": "Harbor Mug",\n  "total": 129\n}'],
      ['GET', '/flaky', ''],
      ['GET', '/reports/summary', ''],
      ['POST', '/graphql', '{\n  "operationName": "GetUser",\n  "variables": { "id": "7" }\n}'],
      ['GET', '/events', ''],
      ['GET', '/collections/products', ''],
      ['GET', '/me', '']
    ];
    return '<div class="grid grid-2"><div class="card">' +
      '<div class="card-head"><div><h2>Request</h2><p>' +
      (state.mode === 'demo' ? 'Answered by the in-browser demo engine. Simulated latency is shown; the real wait is capped at 1.2s.'
        : 'Sent to <span class="mono">' + esc(mockBase()) + '</span> on this server.') + '</p></div></div>' +
      '<form id="try-form"><div class="form-grid">' +
      '<label class="field">Method<select id="try-method">' +
      METHODS.map(function (m) { return '<option value="' + m + '"' + (p.method === m ? ' selected' : '') + '>' + m + '</option>'; }).join('') + '</select></label>' +
      '<label class="field">Path + query<input id="try-path" class="mono" value="' + esc(p.path) + '" placeholder="/users/42?role=admin" required></label>' +
      '<label class="field full">Headers (JSON)<textarea id="try-headers" rows="3" spellcheck="false" placeholder="{&quot;authorization&quot;: &quot;Bearer demo-token&quot;}">' + esc(p.headers || '') + '</textarea></label>' +
      '<label class="field full">Body<textarea id="try-body" rows="6" spellcheck="false" placeholder="{&quot;item&quot;: &quot;Harbor Mug&quot;, &quot;total&quot;: 129}">' + esc(p.body || '') + '</textarea></label>' +
      '</div><p class="alert alert-error" id="try-error" hidden></p>' +
      '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:16px">' +
      '<button type="submit" class="btn btn-primary" id="try-send">' + icon('play') + 'Send request</button>' +
      '<button type="button" class="btn btn-ghost" id="try-curl">Copy as curl</button></div></form>' +
      '<h3 style="margin:22px 0 10px">Examples</h3><div class="chip-row">' +
      examples.map(function (ex, i) {
        return '<button type="button" class="chip" data-example="' + i + '">' + esc(ex[0] + ' ' + ex[1]) + '</button>';
      }).join('') + '</div>' +
      '<p class="faint small" style="margin-top:14px">Tip: <span class="mono">GET /me</span> needs header <span class="mono">authorization: Bearer demo-token</span>. ' +
      'Send <span class="mono">GET /flaky</span> three times to watch the scenario recover.</p></div>' +
      '<div class="card" aria-live="polite"><div class="card-head"><div><h2>Response</h2><p>Status, headers and body from the mock.</p></div></div>' +
      (result ? renderTryResult(result)
        : '<div class="state-card" style="padding:36px 20px">' + icon('wave') + '<h3>No response yet</h3><p>Send a request and the mock answer will appear here with timing.</p></div>') +
      '</div></div>';
  }
  function renderTryResult(result) {
    if (result.error) return '<p class="alert alert-error"><strong>Request failed.</strong>&nbsp;' + esc(result.error) + '</p>';
    return '<div class="result-meta">' + statusSpan(result.status) +
      '<span><strong>' + esc(result.ms) + ' ms</strong> elapsed</span>' +
      (result.simulatedMs != null && result.simulatedMs !== result.ms
        ? '<span>simulated latency <strong>' + esc(result.simulatedMs) + ' ms</strong></span>' : '') +
      (result.routeName ? '<span>route: ' + esc(result.routeName) + '</span>' : '') + '</div>' +
      '<h3 class="small faint" style="margin:0 0 8px">HEADERS</h3>' +
      '<pre class="code" style="max-height:180px">' + esc(pretty(result.headers || {})) + '</pre>' +
      '<h3 class="small faint" style="margin:16px 0 8px">BODY</h3>' +
      '<div class="code-wrap"><pre class="code" id="try-response-body">' + esc(pretty(result.body)) + '</pre>' +
      '<button type="button" class="btn copy-btn" data-copy="try-response-body">Copy</button></div>';
  }
  function bindTryIt() {
    var examples = [
      ['GET', '/users/42?role=admin', '', ''],
      ['POST', '/orders', '{\n  "item": "Harbor Mug",\n  "total": 129\n}', ''],
      ['GET', '/flaky', '', ''],
      ['GET', '/reports/summary', '', ''],
      ['POST', '/graphql', '{\n  "operationName": "GetUser",\n  "variables": { "id": "7" }\n}', ''],
      ['GET', '/events', '', ''],
      ['GET', '/collections/products', '', ''],
      ['GET', '/me', '', '{\n  "authorization": "Bearer demo-token"\n}']
    ];
    $all('[data-example]').forEach(function (b) {
      b.addEventListener('click', function () {
        var ex = examples[Number(b.getAttribute('data-example'))];
        $('#try-method').value = ex[0];
        $('#try-path').value = ex[1];
        $('#try-body').value = ex[2];
        $('#try-headers').value = ex[3];
        $('#try-send').focus();
      });
    });
    function readForm() {
      var headersRaw = $('#try-headers').value.trim();
      var headers = {};
      if (headersRaw) {
        try { headers = JSON.parse(headersRaw); }
        catch (e) { throw new Error('Headers are not valid JSON: ' + e.message); }
      }
      var split = splitPathQuery($('#try-path').value);
      return {
        method: $('#try-method').value, path: split.path, query: split.query,
        rawPath: $('#try-path').value.trim(), headers: headers, body: $('#try-body').value
      };
    }
    var curlBtn = $('#try-curl');
    if (curlBtn) curlBtn.addEventListener('click', function () {
      try {
        var req = readForm();
        var base = state.mode === 'server' ? mockBase() : 'https://your-harbor.example/mock';
        var lines = ['curl -X ' + req.method + ' "' + base + req.rawPath + '"'];
        Object.keys(req.headers).forEach(function (k) { lines.push('  -H "' + k + ': ' + req.headers[k] + '"'); });
        if (req.body.trim()) lines.push("  -d '" + req.body.replace(/'/g, "'\\''") + "'");
        copyText(lines.join(' \\\n'), 'curl command');
      } catch (e) { toast(e.message, 'error'); }
    });
    var form = $('#try-form');
    if (!form) return;
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var errBox = $('#try-error');
      var sendBtn = $('#try-send');
      var req;
      try { req = readForm(); } catch (e) { errBox.hidden = false; errBox.textContent = e.message; return; }
      errBox.hidden = true;
      sendBtn.disabled = true;
      sendBtn.textContent = 'Sending…';
      state.tryPrefill = { method: req.method, path: req.rawPath, body: req.body, headers: $('#try-headers').value };
      var promise;
      if (state.mode === 'demo') {
        promise = simulate(req);
      } else {
        var started = performance.now();
        var qs = new URLSearchParams(req.query).toString();
        var init = { method: req.method, headers: req.headers };
        if (req.body && ['GET', 'HEAD'].indexOf(req.method) === -1) init.body = req.body;
        promise = fetch('/mock' + req.path + (qs ? '?' + qs : ''), init).then(function (res) {
          return res.text().then(function (text) {
            var headers = {};
            res.headers.forEach(function (v, k) { headers[k] = v; });
            return { status: res.status, headers: headers, body: text, ms: Math.round(performance.now() - started), simulatedMs: null };
          });
        }).then(function (result) {
          return refreshData().then(function () { return result; });
        });
      }
      promise.then(function (result) {
        state.tryResult = result;
        render();
      }).catch(function (e) {
        state.tryResult = { error: e.message };
        render();
      });
    });
  }

  /* ---------- Collections ---------- */
  function selectedCollection() {
    var found = state.collections.filter(function (c) { return c.id === state.selectedCollectionId; })[0];
    return found || state.collections[0] || null;
  }
  function renderCollections() {
    var head = '<div class="toolbar"><div class="grow"><p class="muted" style="margin:0">Collections behave like a tiny REST API: list, get, create, update and delete items through the mock base.</p></div>' +
      '<button type="button" class="btn btn-primary" id="col-new">' + icon('plus') + 'New collection</button></div>';
    if (!state.collections.length) {
      return head + emptyState('No collections yet', 'Create a collection to mock stateful CRUD, for example a products catalog your frontend can page through.',
        '<button type="button" class="btn btn-primary" id="col-new-empty">Create a collection</button>');
    }
    var col = selectedCollection();
    var items = col.items || [];
    var keys = [];
    items.forEach(function (item) {
      if (isPlainObject(item)) Object.keys(item).forEach(function (k) { if (keys.indexOf(k) === -1) keys.push(k); });
    });
    keys = keys.slice(0, 5);
    var base = '/collections/' + encodeURIComponent(col.name);
    var hints = [
      ['GET', base, 'List items'], ['GET', base + '/1', 'Get one item'],
      ['POST', base, 'Create item'], ['PUT', base + '/1', 'Replace item'],
      ['PATCH', base + '/1', 'Update item'], ['DELETE', base + '/1', 'Delete item']
    ];
    return head + '<div class="grid" style="grid-template-columns:260px minmax(0,1fr);align-items:start" id="col-layout">' +
      '<div class="card" style="padding:12px"><div class="list">' +
      state.collections.map(function (c) {
        return '<button type="button" class="nav-item' + (c.id === col.id ? ' is-active' : '') + '" data-col-select="' + esc(c.id) + '">' +
          '<span class="mono">' + esc(c.name) + '</span><span class="nav-count">' + esc((c.items || []).length) + '</span></button>';
      }).join('') + '</div></div>' +
      '<div class="grid"><div class="card"><div class="card-head"><div><h2 class="mono">' + esc(col.name) + '</h2>' +
      '<p>' + esc(items.length) + ' item' + (items.length === 1 ? '' : 's') + ' · mock base path <span class="mono">' + esc(base) + '</span></p></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button type="button" class="btn btn-sm" id="col-try-list">' + icon('play') + 'Try list</button>' +
      '<button type="button" class="btn btn-sm btn-primary" id="col-add-item">' + icon('plus') + 'Add item</button>' +
      '<button type="button" class="btn btn-sm btn-danger" id="col-delete">Delete collection</button></div></div>' +
      (items.length
        ? '<div class="table-wrap"><table aria-label="Collection items"><thead><tr>' +
          keys.map(function (k) { return '<th scope="col">' + esc(k) + '</th>'; }).join('') +
          '<th scope="col">Actions</th></tr></thead><tbody>' +
          items.map(function (item, idx) {
            return '<tr>' + keys.map(function (k) {
              var v = item[k];
              return '<td class="mono small">' + esc(typeof v === 'object' ? JSON.stringify(v) : (v == null ? '—' : v)) + '</td>';
            }).join('') + '<td><div class="row-actions">' +
              '<button type="button" class="icon-btn" data-item-edit="' + idx + '" aria-label="Edit item ' + esc(item.id != null ? item.id : idx + 1) + '">' + icon('edit') + '</button>' +
              '<button type="button" class="icon-btn is-danger" data-item-del="' + idx + '" aria-label="Delete item ' + esc(item.id != null ? item.id : idx + 1) + '">' + icon('trash') + '</button>' +
              '</div></td></tr>';
          }).join('') + '</tbody></table></div>'
        : '<p class="muted">This collection is empty. Add an item, or POST one through Try it.</p>') +
      '</div>' +
      '<div class="card"><div class="card-head"><div><h3>REST endpoints</h3><p>' +
      (state.mode === 'server' ? 'Served under ' + esc(mockBase()) + '.' : 'Answered by the demo engine.') + '</p></div></div>' +
      hints.map(function (h) {
        return '<div class="endpoint-hint">' + methodBadge(h[0]) + '<span class="mono grow" style="flex:1">' + esc(h[1]) + '</span><span class="faint">' + esc(h[2]) + '</span></div>';
      }).join('') + '</div></div></div>' +
      '<style>@media (max-width:860px){#col-layout{grid-template-columns:1fr!important}}</style>';
  }
  function bindCollections() {
    ['col-new', 'col-new-empty'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.addEventListener('click', function () {
        var root = openModal(
          '<div class="modal-head"><div><h2>New collection</h2><p>Lowercase names make clean URLs, for example <span class="mono">products</span>.</p></div>' +
          '<button type="button" class="icon-btn" data-close-btn aria-label="Close">' + icon('x') + '</button></div>' +
          '<form id="col-form"><label class="field">Name<input id="col-name" class="mono" placeholder="products" required></label>' +
          '<div class="modal-actions"><button type="button" class="btn" data-close-btn>Cancel</button>' +
          '<button type="submit" class="btn btn-primary">Create collection</button></div></form>', 'New collection');
        $all('[data-close-btn]', root).forEach(function (x) { x.addEventListener('click', closeModal); });
        $('#col-form', root).addEventListener('submit', function (ev) {
          ev.preventDefault();
          var name = $('#col-name', root).value.trim().replace(/\s+/g, '-').toLowerCase();
          if (!name) return;
          var col = { id: uid('col'), name: name, items: [] };
          saveCollection(col, true).then(function () {
            state.selectedCollectionId = col.id;
            closeModal(); toast('Collection created.', 'ok'); render();
          }).catch(function (e) { toast('Create failed: ' + e.message, 'error'); });
        });
      });
    });
    $all('[data-col-select]').forEach(function (b) {
      b.addEventListener('click', function () { state.selectedCollectionId = b.getAttribute('data-col-select'); render(); });
    });
    var col = selectedCollection();
    if (!col) return;
    var tryList = $('#col-try-list');
    if (tryList) tryList.addEventListener('click', function () { prefillTry('GET', '/collections/' + encodeURIComponent(col.name)); });
    var del = $('#col-delete');
    if (del) del.addEventListener('click', function () {
      confirmModal('Delete collection?', 'Delete "' + col.name + '" and all its items?', 'Delete collection').then(function (yes) {
        if (!yes) return;
        return deleteCollection(col.id).then(function () {
          state.selectedCollectionId = null; toast('Collection deleted.', 'ok'); render();
        });
      }).catch(function (e) { toast('Delete failed: ' + e.message, 'error'); });
    });
    function openItemEditor(index) {
      var isNew = index === null;
      var item = isNew ? { name: 'New item', price: 0 } : (col.items || [])[index];
      var root = openModal(
        '<div class="modal-head"><div><h2>' + (isNew ? 'Add item' : 'Edit item') + '</h2><p>Item JSON for <span class="mono">' + esc(col.name) + '</span>.</p></div>' +
        '<button type="button" class="icon-btn" data-close-btn aria-label="Close">' + icon('x') + '</button></div>' +
        '<form id="item-form"><label class="field">Item (JSON)<textarea id="item-json" rows="9" spellcheck="false">' + esc(pretty(item)) + '</textarea></label>' +
        '<p class="alert alert-error" id="item-error" hidden></p>' +
        '<div class="modal-actions"><button type="button" class="btn" data-close-btn>Cancel</button>' +
        '<button type="submit" class="btn btn-primary">' + (isNew ? 'Add item' : 'Save item') + '</button></div></form>',
        isNew ? 'Add item' : 'Edit item');
      $all('[data-close-btn]', root).forEach(function (x) { x.addEventListener('click', closeModal); });
      $('#item-form', root).addEventListener('submit', function (ev) {
        ev.preventDefault();
        var parsed;
        try { parsed = JSON.parse($('#item-json', root).value); }
        catch (e) {
          var box = $('#item-error', root);
          box.hidden = false; box.textContent = 'Item is not valid JSON: ' + e.message;
          return;
        }
        if (!isPlainObject(parsed)) {
          var box2 = $('#item-error', root);
          box2.hidden = false; box2.textContent = 'Item must be a JSON object.';
          return;
        }
        var updated = clone(col);
        updated.items = updated.items || [];
        if (isNew) {
          if (parsed.id === undefined) {
            parsed.id = updated.items.reduce(function (mx, it) { return Math.max(mx, Number(it.id) || 0); }, 0) + 1;
          }
          updated.items.push(parsed);
        } else {
          updated.items[index] = parsed;
        }
        saveCollection(updated, false).then(function () {
          closeModal(); toast(isNew ? 'Item added.' : 'Item saved.', 'ok'); render();
        }).catch(function (e) { toast('Save failed: ' + e.message, 'error'); });
      });
    }
    var add = $('#col-add-item');
    if (add) add.addEventListener('click', function () { openItemEditor(null); });
    $all('[data-item-edit]').forEach(function (b) {
      b.addEventListener('click', function () { openItemEditor(Number(b.getAttribute('data-item-edit'))); });
    });
    $all('[data-item-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        var idx = Number(b.getAttribute('data-item-del'));
        var item = (col.items || [])[idx];
        confirmModal('Delete item?', 'Delete item ' + (item && item.id != null ? item.id : idx + 1) + ' from ' + col.name + '?', 'Delete item')
          .then(function (yes) {
            if (!yes) return;
            var updated = clone(col);
            updated.items.splice(idx, 1);
            return saveCollection(updated, false).then(function () { toast('Item deleted.', 'ok'); render(); });
          }).catch(function (e) { toast('Delete failed: ' + e.message, 'error'); });
      });
    });
  }

  /* ---------- Journal ---------- */
  function renderJournal() {
    var head = '<div class="toolbar"><div class="grow"><p class="muted" style="margin:0">' +
      esc(state.journal.length) + ' recorded request' + (state.journal.length === 1 ? '' : 's') +
      '. Expand an entry for headers and body, or replay it in Try it.</p></div>' +
      '<button type="button" class="btn" id="journal-refresh">' + icon('refresh') + 'Refresh</button>' +
      '<button type="button" class="btn btn-danger" id="journal-clear">Clear journal</button></div>';
    if (!state.journal.length) {
      return head + emptyState('The journal is empty', 'Send a request from Try it (or point your app at the mock base) and it will be recorded here.',
        '<button type="button" class="btn btn-primary" id="journal-try">Open Try it</button>');
    }
    return head + state.journal.map(function (entry, idx) {
      var queryText = entry.query && Object.keys(entry.query).length
        ? '?' + new URLSearchParams(entry.query).toString() : '';
      return '<details class="detail"><summary>' + methodBadge(entry.method) +
        '<span class="mono truncate" style="flex:1;min-width:140px">' + esc(entry.path) + esc(queryText) + '</span>' +
        '<span class="faint small nowrap">' + esc(fmtTime(entry.at)) + '</span>' + statusSpan(entry.status) + '</summary>' +
        '<div class="detail-body"><dl class="kv">' +
        '<dt>Route</dt><dd class="mono">' + esc(entry.routeId || '— (collection or unmatched)') + '</dd>' +
        '<dt>Time</dt><dd>' + esc(entry.at || '—') + '</dd></dl>' +
        '<div><h3 class="small faint" style="margin:0 0 8px">HEADERS</h3><pre class="code" style="max-height:160px">' + esc(pretty(entry.headers || {})) + '</pre></div>' +
        '<div><h3 class="small faint" style="margin:0 0 8px">BODY</h3><pre class="code" style="max-height:220px">' + esc(pretty(entry.body || '') || '(empty)') + '</pre></div>' +
        '<div><button type="button" class="btn btn-sm" data-replay="' + idx + '">' + icon('refresh') + 'Replay in Try it</button>' +
        ' <span class="faint small">Replay prefills Try it with this method, path, headers and body — nothing is sent until you press Send.</span></div>' +
        '</div></details>';
    }).join('');
  }
  function bindJournal() {
    var refresh = $('#journal-refresh');
    if (refresh) refresh.addEventListener('click', function () {
      refreshData().then(render).catch(function (e) { toast('Refresh failed: ' + e.message, 'error'); });
    });
    var tryBtn = $('#journal-try');
    if (tryBtn) tryBtn.addEventListener('click', function () { go('tryit'); });
    var clear = $('#journal-clear');
    if (clear) clear.addEventListener('click', function () {
      confirmModal('Clear journal?', 'Remove all recorded requests? Routes and collections are untouched.', 'Clear journal')
        .then(function (yes) {
          if (!yes) return;
          if (state.mode === 'demo') {
            db.journal = []; audit('journal.cleared', 'Journal cleared from the dashboard.');
            syncStateFromDb(); saveDemoDb(); toast('Journal cleared.', 'ok'); render();
            return;
          }
          return fetchJson('/api/journal', { method: 'DELETE' }).then(refreshData).then(function () {
            toast('Journal cleared.', 'ok'); render();
          });
        }).catch(function (e) { toast('Clear failed: ' + e.message, 'error'); });
    });
    $all('[data-replay]').forEach(function (b) {
      b.addEventListener('click', function () {
        var entry = state.journal[Number(b.getAttribute('data-replay'))];
        if (!entry) return;
        var qs = entry.query && Object.keys(entry.query).length ? '?' + new URLSearchParams(entry.query).toString() : '';
        prefillTry(entry.method, entry.path + qs, bodyToString(entry.body), pretty(entry.headers || {}));
      });
    });
  }

  /* ---------- Webhooks ---------- */
  function renderWebhooks() {
    var head = '<div class="toolbar"><div class="grow"><p class="muted" style="margin:0">Capture endpoints record whatever a sender POSTs — headers, query and body — so you can inspect real payloads.</p></div>' +
      (state.mode === 'demo' ? '<button type="button" class="btn" id="wh-simulate">' + icon('bolt') + 'Simulate capture</button>' : '') +
      '<button type="button" class="btn btn-primary" id="wh-new">' + icon('plus') + 'New endpoint</button></div>';
    var endpoints = state.webhooks.length
      ? '<div class="grid grid-2" style="margin-bottom:16px">' + state.webhooks.map(function (w) {
          var count = state.captures.filter(function (c) { return c.endpoint === w.path; }).length;
          return '<div class="card"><div class="card-head"><div><h3>' + esc(w.name || w.path) + '</h3>' +
            '<p class="mono">' + esc((state.mode === 'server' ? window.location.origin : '') + (w.path || '')) + '</p></div>' +
            '<span class="pill">' + esc(count) + ' captures</span></div>' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            '<button type="button" class="btn btn-sm" data-wh-copy="' + esc(w.path || '') + '">Copy path</button>' +
            '<button type="button" class="btn btn-sm btn-danger" data-wh-del="' + esc(w.id) + '">Delete</button></div></div>';
        }).join('') + '</div>'
      : emptyState('No capture endpoints', 'Create an endpoint, then point a webhook sender at its path.');
    var captures = state.captures.length
      ? '<h2 class="section-title">Captures</h2>' + state.captures.map(function (cap) {
          return '<details class="detail"><summary>' + methodBadge(cap.method || 'POST') +
            '<span class="mono truncate" style="flex:1;min-width:140px">' + esc(cap.endpoint || '') + '</span>' +
            '<span class="faint small nowrap">' + esc(fmtTime(cap.at)) + '</span></summary>' +
            '<div class="detail-body">' +
            '<div><h3 class="small faint" style="margin:0 0 8px">HEADERS</h3><pre class="code" style="max-height:160px">' + esc(pretty(cap.headers || {})) + '</pre></div>' +
            (cap.query && Object.keys(cap.query).length
              ? '<div><h3 class="small faint" style="margin:0 0 8px">QUERY</h3><pre class="code" style="max-height:120px">' + esc(pretty(cap.query)) + '</pre></div>' : '') +
            '<div><h3 class="small faint" style="margin:0 0 8px">BODY</h3><pre class="code" style="max-height:260px">' + esc(pretty(cap.body || '') || '(empty)') + '</pre></div>' +
            '</div></details>';
        }).join('') +
        (state.mode === 'demo' ? '<button type="button" class="btn btn-danger" id="wh-clear-captures">Clear captures</button>' : '')
      : '<h2 class="section-title">Captures</h2>' + emptyState('Nothing captured yet',
          state.mode === 'demo' ? 'Use Simulate capture to drop a realistic payload into the inbox.' : 'POST to a capture endpoint and the payload will appear here.');
    return head + endpoints + captures;
  }
  function bindWebhooks() {
    var newBtn = $('#wh-new');
    if (newBtn) newBtn.addEventListener('click', function () {
      var root = openModal(
        '<div class="modal-head"><div><h2>New capture endpoint</h2><p>Senders POST to this path; MockHarbor records everything.</p></div>' +
        '<button type="button" class="icon-btn" data-close-btn aria-label="Close">' + icon('x') + '</button></div>' +
        '<form id="wh-form"><div class="form-grid">' +
        '<label class="field">Name<input id="wh-name" placeholder="Order events"></label>' +
        '<label class="field">Path<input id="wh-path" class="mono" placeholder="/hooks/orders" required></label></div>' +
        '<div class="modal-actions"><button type="button" class="btn" data-close-btn>Cancel</button>' +
        '<button type="submit" class="btn btn-primary">Create endpoint</button></div></form>', 'New capture endpoint');
      $all('[data-close-btn]', root).forEach(function (x) { x.addEventListener('click', closeModal); });
      $('#wh-form', root).addEventListener('submit', function (ev) {
        ev.preventDefault();
        var path = $('#wh-path', root).value.trim();
        if (!path) return;
        if (path.charAt(0) !== '/') path = '/' + path;
        var endpoint = { id: uid('wh'), name: $('#wh-name', root).value.trim() || path, path: path, createdAt: nowIso() };
        var done = function () { closeModal(); toast('Capture endpoint created.', 'ok'); render(); };
        if (state.mode === 'demo') {
          db.webhooks.unshift(endpoint);
          audit('webhook.endpoint.created', path);
          syncStateFromDb(); saveDemoDb(); done();
        } else {
          fetchJson('/api/webhooks', { method: 'POST', body: endpoint }).then(refreshData).then(done)
            .catch(function (e) { toast('Create failed: ' + e.message, 'error'); });
        }
      });
    });
    var sim = $('#wh-simulate');
    if (sim) sim.addEventListener('click', function () {
      var endpoint = state.webhooks[0] ? state.webhooks[0].path : '/hooks/orders';
      var samples = [
        { event: 'order.created', orderId: 'ord_' + Math.floor(1000 + Math.random() * 9000), total: Math.round(Math.random() * 20000) / 100 },
        { event: 'payment.succeeded', paymentId: 'pay_' + Math.floor(1000 + Math.random() * 9000), amount: Math.round(Math.random() * 50000) / 100, currency: 'USD' },
        { event: 'user.signed_up', userId: 'usr_' + Math.floor(1000 + Math.random() * 9000), plan: 'self-hosted' },
        { event: 'ship.docked', ship: 'ss-mock', berth: 1 + Math.floor(Math.random() * 9) }
      ];
      var sample = samples[Math.floor(Math.random() * samples.length)];
      db.captures.unshift({
        id: uid('cap'), endpoint: endpoint, method: 'POST', at: nowIso(),
        headers: { 'content-type': 'application/json', 'x-event': sample.event, 'x-mockharbor-simulated': 'true' },
        query: {}, body: JSON.stringify(sample)
      });
      audit('webhook.captured', 'Simulated ' + sample.event + ' to ' + endpoint);
      syncStateFromDb(); saveDemoDb();
      toast('Simulated ' + sample.event + ' capture.', 'ok');
      render();
    });
    $all('[data-wh-copy]').forEach(function (b) {
      b.addEventListener('click', function () {
        var path = b.getAttribute('data-wh-copy');
        copyText(state.mode === 'server' ? window.location.origin + path : path, 'Endpoint path');
      });
    });
    $all('[data-wh-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        confirmModal('Delete endpoint?', 'Captures already recorded stay in the inbox.', 'Delete endpoint').then(function (yes) {
          if (!yes) return;
          var id = b.getAttribute('data-wh-del');
          if (state.mode === 'demo') {
            db.webhooks = db.webhooks.filter(function (w) { return w.id !== id; });
            syncStateFromDb(); saveDemoDb(); toast('Endpoint deleted.', 'ok'); render();
            return;
          }
          return fetchJson('/api/webhooks/' + encodeURIComponent(id), { method: 'DELETE' }).then(refreshData).then(function () {
            toast('Endpoint deleted.', 'ok'); render();
          });
        }).catch(function (e) { toast('Delete failed: ' + e.message, 'error'); });
      });
    });
    var clearCaps = $('#wh-clear-captures');
    if (clearCaps) clearCaps.addEventListener('click', function () {
      confirmModal('Clear captures?', 'Remove all captured webhook payloads?', 'Clear captures').then(function (yes) {
        if (!yes) return;
        db.captures = []; syncStateFromDb(); saveDemoDb();
        toast('Captures cleared.', 'ok'); render();
      });
    });
  }

  /* ---------- Assertions ---------- */
  var DEFAULT_CHECKS = [
    { name: 'User template echoes id', method: 'GET', path: '/users/42?role=admin', expectStatus: 200, expectBodyContains: '"id": "42"' },
    { name: 'Priority order tier', method: 'POST', path: '/orders', body: { item: 'Harbor Mug', total: 129 }, expectStatus: 201, expectBodyContains: 'priority' },
    { name: 'Invalid order rejected', method: 'POST', path: '/orders', body: { item: 'Harbor Mug', total: 0 }, expectStatus: 422 },
    { name: 'Products collection lists items', method: 'GET', path: '/collections/products', expectStatus: 200, expectBodyContains: 'Harbor Mug' },
    { name: 'Protected route needs auth', method: 'GET', path: '/me', expectStatus: 401 },
    { name: 'Unknown route is 404', method: 'GET', path: '/no-such-route', expectStatus: 404 }
  ];
  function renderAssertions() {
    if (!state.assertText) state.assertText = JSON.stringify(DEFAULT_CHECKS, null, 2);
    var result = state.assertResult;
    var report = '';
    if (result && result.error) {
      report = '<p class="alert alert-error"><strong>Run failed.</strong>&nbsp;' + esc(result.error) + '</p>';
    } else if (result && result.rows) {
      var passed = result.rows.filter(function (r) { return r.pass; }).length;
      report = '<p class="alert ' + (passed === result.rows.length ? 'alert-ok' : 'alert-warn') + '">' +
        '<strong>' + passed + ' / ' + result.rows.length + ' checks passed</strong>' +
        (passed === result.rows.length ? ' — the harbor contract holds.' : ' — see failures below.') + '</p>' +
        '<div class="table-wrap"><table aria-label="Assertion results"><thead><tr><th scope="col">Result</th><th scope="col">Check</th><th scope="col">Expected</th><th scope="col">Actual</th><th scope="col">Detail</th></tr></thead><tbody>' +
        result.rows.map(function (r) {
          return '<tr><td class="' + (r.pass ? 'pass' : 'fail') + '">' + (r.pass ? 'PASS' : 'FAIL') + '</td>' +
            '<td>' + esc(r.name) + '<span class="sub mono">' + esc(r.method + ' ' + r.path) + '</span></td>' +
            '<td class="mono">' + esc(r.expected) + '</td><td>' + statusSpan(r.actualStatus) + '</td>' +
            '<td class="small muted">' + esc(r.detail || '') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    } else if (result && result.raw !== undefined) {
      report = '<pre class="code">' + esc(pretty(result.raw)) + '</pre>';
    }
    return '<div class="grid grid-2" style="align-items:start"><div class="card">' +
      '<div class="card-head"><div><h2>Checks</h2><p>Each check: name, method, path, optional body/headers, expectStatus, expectBodyContains.</p></div></div>' +
      '<label class="field">Checks (JSON array)<textarea id="assert-text" rows="18" spellcheck="false">' + esc(state.assertText) + '</textarea></label>' +
      '<p class="alert alert-error" id="assert-error" hidden></p>' +
      '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:16px">' +
      '<button type="button" class="btn btn-primary" id="assert-run">' + icon('check') + 'Run assertions</button>' +
      '<button type="button" class="btn btn-ghost" id="assert-reset">Restore examples</button></div>' +
      '<p class="faint small" style="margin-top:14px">' +
      (state.mode === 'demo' ? 'Runs against the in-browser demo engine; each check is journaled like a real request.'
        : 'Runs on the server via POST /api/assert.') + '</p></div>' +
      '<div class="card"><div class="card-head"><div><h2>Report</h2><p>Pass / fail per check.</p></div></div>' +
      (report || '<div class="state-card" style="padding:36px 20px">' + icon('shield') + '<h3>Not run yet</h3><p>Run the checks to verify your mocks still honor the contract.</p></div>') +
      '</div></div>';
  }
  function bindAssertions() {
    var reset = $('#assert-reset');
    if (reset) reset.addEventListener('click', function () {
      state.assertText = JSON.stringify(DEFAULT_CHECKS, null, 2);
      state.assertResult = null;
      render();
    });
    var run = $('#assert-run');
    if (!run) return;
    run.addEventListener('click', function () {
      var errBox = $('#assert-error');
      state.assertText = $('#assert-text').value;
      var checks;
      try {
        checks = JSON.parse(state.assertText);
        if (!Array.isArray(checks)) throw new Error('Checks must be a JSON array.');
      } catch (e) {
        errBox.hidden = false;
        errBox.textContent = 'Checks are not valid: ' + e.message;
        return;
      }
      errBox.hidden = true;
      run.disabled = true;
      run.textContent = 'Running…';
      if (state.mode === 'server') {
        fetchJson('/api/assert', { method: 'POST', body: { checks: checks } })
          .then(function (data) {
            var rows = asList(data, ['results', 'checks', 'data']);
            if (rows.length && rows[0] && (rows[0].pass !== undefined || rows[0].passed !== undefined)) {
              state.assertResult = {
                rows: rows.map(function (r, i) {
                  var check = checks[i] || {};
                  return {
                    name: r.name || check.name || ('Check ' + (i + 1)),
                    method: check.method || 'GET', path: check.path || '/',
                    pass: !!(r.pass !== undefined ? r.pass : r.passed),
                    expected: String(check.expectStatus || check.status || 200),
                    actualStatus: r.actualStatus || r.status || 0,
                    detail: r.detail || r.message || ''
                  };
                })
              };
            } else {
              state.assertResult = { raw: data };
            }
            return refreshData();
          })
          .then(render)
          .catch(function (e) { state.assertResult = { error: e.message }; render(); });
        return;
      }
      var rows = [];
      var chain = Promise.resolve();
      checks.forEach(function (check) {
        chain = chain.then(function () {
          var split = splitPathQuery(check.path || '/');
          return simulate({
            method: check.method || 'GET', path: split.path, query: split.query,
            headers: check.headers || {},
            body: check.body == null ? '' : bodyToString(check.body)
          }).then(function (res) {
            var expectStatus = Number(check.expectStatus || check.status || 200);
            var contains = check.expectBodyContains || check.bodyContains || '';
            var statusOk = res.status === expectStatus;
            var bodyOk = !contains || res.body.indexOf(String(contains)) !== -1;
            rows.push({
              name: check.name || (check.method + ' ' + check.path),
              method: String(check.method || 'GET').toUpperCase(), path: check.path || '/',
              pass: statusOk && bodyOk,
              expected: String(expectStatus) + (contains ? ' + contains "' + contains + '"' : ''),
              actualStatus: res.status,
              detail: statusOk
                ? (bodyOk ? 'Status and body match.' : 'Body does not contain "' + contains + '".')
                : 'Expected status ' + expectStatus + ', got ' + res.status + '.'
            });
          });
        });
      });
      chain.then(function () {
        state.assertResult = { rows: rows };
        audit('assertions.run', rows.filter(function (r) { return r.pass; }).length + '/' + rows.length + ' passed.');
        saveDemoDb();
        render();
      }).catch(function (e) {
        state.assertResult = { error: e.message };
        render();
      });
    });
  }

  /* ---------- Import / Export ---------- */
  function openApiToRoutes(spec) {
    var routes = [];
    var paths = (spec && spec.paths) || {};
    Object.keys(paths).forEach(function (path) {
      var ops = paths[path] || {};
      Object.keys(ops).forEach(function (method) {
        if (METHODS.indexOf(method.toUpperCase()) === -1) return;
        var op = ops[method] || {};
        var responses = op.responses || {};
        var statusKey = Object.keys(responses).filter(function (k) { return /^2/.test(k); })[0] ||
          Object.keys(responses)[0] || '200';
        var response = responses[statusKey] || {};
        var example = null;
        try {
          var content = response.content || {};
          var json = content['application/json'] || content[Object.keys(content)[0]] || {};
          example = json.example !== undefined ? json.example
            : (json.examples && json.examples[Object.keys(json.examples)[0]] || {}).value;
        } catch (e) { example = null; }
        var mockPath = path.replace(/\{([^}]+)\}/g, ':$1');
        routes.push({
          id: uid('route'),
          name: op.summary || op.operationId || (method.toUpperCase() + ' ' + path),
          method: method.toUpperCase(), path: mockPath,
          status: parseInt(statusKey, 10) || 200,
          headers: { 'content-type': 'application/json' },
          body: example !== undefined && example !== null
            ? JSON.stringify(example, null, 2)
            : JSON.stringify({ ok: true, operation: op.operationId || null, path: mockPath }, null, 2),
          conditions: [], conditionalResponses: [], responses: [],
          latencyMs: 0, jitterMs: 0, errorRate: 0, auth: { mode: 'none' },
          enabled: true, hits: 0, kind: 'rest'
        });
      });
    });
    return routes;
  }
  function projectExport() {
    return {
      name: 'mockharbor-project', version: 1, exportedAt: nowIso(),
      routes: state.routes, collections: state.collections,
      webhooks: state.webhooks, captures: state.captures, journal: state.journal
    };
  }
  function postmanExport() {
    var base = state.mode === 'server' ? mockBase() : '{{mockharborBase}}';
    return {
      info: {
        name: 'MockHarbor mocks',
        schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
        description: 'Generated by MockHarbor. Set mockharborBase to your mock base URL.'
      },
      variable: [{ key: 'mockharborBase', value: base }],
      item: state.routes.map(function (r) {
        return {
          name: routeName(r),
          request: {
            method: String(r.method || 'GET').toUpperCase(),
            header: [{ key: 'content-type', value: 'application/json' }],
            url: { raw: base + concretePath(r), host: [base], path: concretePath(r).split('/').filter(Boolean) },
            body: ['POST', 'PUT', 'PATCH'].indexOf(String(r.method).toUpperCase()) !== -1
              ? { mode: 'raw', raw: sampleBodyFor(r) || '{}' } : undefined
          },
          response: [{ name: 'Mock response', code: Number(r.status) || 200, body: bodyToString(r.body) }]
        };
      })
    };
  }
  function harExport() {
    return {
      log: {
        version: '1.2',
        creator: { name: 'MockHarbor', version: '1.0' },
        entries: state.journal.map(function (entry) {
          var qs = entry.query && Object.keys(entry.query).length
            ? '?' + new URLSearchParams(entry.query).toString() : '';
          return {
            startedDateTime: entry.at || nowIso(), time: 0,
            request: {
              method: entry.method, url: (state.mode === 'server' ? mockBase() : 'https://your-harbor.example/mock') + entry.path + qs,
              httpVersion: 'HTTP/1.1',
              headers: Object.keys(entry.headers || {}).map(function (k) { return { name: k, value: String(entry.headers[k]) }; }),
              queryString: Object.keys(entry.query || {}).map(function (k) { return { name: k, value: String(entry.query[k]) }; }),
              postData: entry.body ? { mimeType: 'application/json', text: bodyToString(entry.body) } : undefined
            },
            response: {
              status: Number(entry.status) || 0, statusText: '', httpVersion: 'HTTP/1.1',
              headers: [], content: { size: 0, mimeType: 'application/json', text: '' }
            },
            cache: {}, timings: { send: 0, wait: 0, receive: 0 }
          };
        })
      }
    };
  }
  function renderImportExport() {
    return '<div class="grid grid-2" style="align-items:start">' +
      '<div class="card"><div class="card-head"><div><h2>Import OpenAPI</h2>' +
      '<p>Paste an OpenAPI 3 JSON document; each operation becomes a mock route' +
      (state.mode === 'demo' ? ' in this browser.' : ' on the server.') + '</p></div></div>' +
      '<label class="field">OpenAPI JSON<textarea id="openapi-text" rows="12" spellcheck="false" placeholder="{&quot;openapi&quot;: &quot;3.0.0&quot;, &quot;paths&quot;: {&quot;/pets&quot;: {&quot;get&quot;: {&quot;summary&quot;: &quot;List pets&quot;, &quot;responses&quot;: {&quot;200&quot;: {&quot;description&quot;: &quot;OK&quot;}}}}}}"></textarea></label>' +
      '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:14px">' +
      '<button type="button" class="btn btn-primary" id="openapi-import">Import routes</button>' +
      '<button type="button" class="btn btn-ghost" id="openapi-sample">Load sample spec</button></div>' +
      '<h3 style="margin:24px 0 8px">Import project JSON</h3>' +
      '<label class="field">Project export<textarea id="project-text" rows="6" spellcheck="false" placeholder="Paste a MockHarbor project export…"></textarea></label>' +
      '<button type="button" class="btn" id="project-import" style="margin-top:12px">Import project</button></div>' +
      '<div class="card"><div class="card-head"><div><h2>Export</h2><p>Take your harbor anywhere — no lock-in, plain JSON.</p></div></div>' +
      '<div class="grid">' +
      exportRow('Project JSON', 'Routes, collections, webhooks, captures and journal. Re-import it here or on another harbor.', 'project') +
      exportRow('Postman collection', 'Every route as a Postman request with its mock response saved as an example.', 'postman') +
      exportRow('HAR journal', 'The request journal as an HTTP Archive for devtools and HAR viewers.', 'har') +
      '</div>' +
      '<p class="faint small" style="margin-top:16px">' +
      (state.mode === 'demo' ? 'Exports are generated locally from demo data.'
        : 'Exports are fetched from GET /api/export on your server.') + '</p></div></div>';
  }
  function exportRow(title, text, format) {
    return '<div style="display:flex;gap:16px;align-items:center;justify-content:space-between;border:1px solid var(--border-soft);border-radius:12px;padding:16px">' +
      '<div><h3 style="margin:0 0 4px">' + esc(title) + '</h3><p class="muted small" style="margin:0">' + esc(text) + '</p></div>' +
      '<button type="button" class="btn" data-export="' + format + '">Download</button></div>';
  }
  function bindImportExport() {
    var sample = $('#openapi-sample');
    if (sample) sample.addEventListener('click', function () {
      $('#openapi-text').value = JSON.stringify({
        openapi: '3.0.0', info: { title: 'Pet Harbor', version: '1.0.0' },
        paths: {
          '/pets': {
            get: { summary: 'List pets', operationId: 'listPets', responses: { 200: { description: 'OK', content: { 'application/json': { example: [{ id: 1, name: 'Miso' }] } } } } },
            post: { summary: 'Create pet', operationId: 'createPet', responses: { 201: { description: 'Created', content: { 'application/json': { example: { id: 2, name: 'Nori' } } } } } }
          },
          '/pets/{petId}': {
            get: { summary: 'Get pet', operationId: 'getPet', responses: { 200: { description: 'OK', content: { 'application/json': { example: { id: 1, name: 'Miso' } } } } } }
          }
        }
      }, null, 2);
    });
    var importBtn = $('#openapi-import');
    if (importBtn) importBtn.addEventListener('click', function () {
      var spec;
      try { spec = JSON.parse($('#openapi-text').value); }
      catch (e) { toast('OpenAPI document is not valid JSON: ' + e.message, 'error'); return; }
      if (state.mode === 'server') {
        fetchJson('/api/import/openapi', { method: 'POST', body: spec })
          .then(refreshData)
          .then(function () { toast('OpenAPI imported on the server.', 'ok'); go('routes'); })
          .catch(function (e) { toast('Import failed: ' + e.message, 'error'); });
        return;
      }
      var routes = openApiToRoutes(spec);
      if (!routes.length) { toast('No operations found under paths in that document.', 'error'); return; }
      db.routes = routes.concat(db.routes);
      audit('openapi.imported', routes.length + ' routes imported.');
      syncStateFromDb(); saveDemoDb();
      toast('Imported ' + routes.length + ' route' + (routes.length === 1 ? '' : 's') + ' from OpenAPI.', 'ok');
      go('routes');
    });
    var projectBtn = $('#project-import');
    if (projectBtn) projectBtn.addEventListener('click', function () {
      var project;
      try { project = JSON.parse($('#project-text').value); }
      catch (e) { toast('Project JSON is not valid: ' + e.message, 'error'); return; }
      if (state.mode === 'server') {
        toast('On a server, import projects through the API or restore the export file; OpenAPI import above works here.', 'error');
        return;
      }
      if (!Array.isArray(project.routes)) { toast('That does not look like a MockHarbor project export (no routes array).', 'error'); return; }
      confirmModal('Import project?', 'Replace demo routes, collections, webhooks, captures and journal with this project?', 'Import project')
        .then(function (yes) {
          if (!yes) return;
          db = {
            version: 1,
            routes: project.routes || [], collections: project.collections || [],
            webhooks: project.webhooks || [], captures: project.captures || [],
            journal: project.journal || [], audit: db.audit || []
          };
          audit('project.imported', db.routes.length + ' routes imported.');
          syncStateFromDb(); saveDemoDb();
          toast('Project imported.', 'ok');
          go('dashboard');
        });
    });
    $all('[data-export]').forEach(function (b) {
      b.addEventListener('click', function () {
        var format = b.getAttribute('data-export');
        if (state.mode === 'server') {
          fetch('/api/export?format=' + encodeURIComponent(format))
            .then(function (res) {
              if (!res.ok) throw new Error('HTTP ' + res.status);
              return res.text();
            })
            .then(function (text) {
              download('mockharbor-' + format + '.json', text);
              toast('Export downloaded.', 'ok');
            })
            .catch(function (e) { toast('Export failed: ' + e.message, 'error'); });
          return;
        }
        if (format === 'postman') download('mockharbor-postman.json', JSON.stringify(postmanExport(), null, 2));
        else if (format === 'har') download('mockharbor-journal.har', JSON.stringify(harExport(), null, 2));
        else download('mockharbor-project.json', JSON.stringify(projectExport(), null, 2));
        toast('Export downloaded.', 'ok');
      });
    });
  }

  /* ---------- Settings ---------- */
  function renderSettings() {
    var theme = document.documentElement.getAttribute('data-theme');
    var auditRows = state.audit.slice(0, 20);
    var tokensHtml = '';
    if (state.mode === 'server') {
      tokensHtml = '<div class="card"><div class="card-head"><div><h2>API tokens</h2>' +
        '<p>Tokens guard the management API (<span class="mono">/api/tokens</span>). Mock traffic under <span class="mono">/mock</span> stays open for your clients.</p></div></div>' +
        '<div id="tokens-area"><p class="muted">Load tokens from the server to list or create one.</p></div>' +
        '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:12px">' +
        '<button type="button" class="btn" id="tokens-load">Load tokens</button>' +
        '<button type="button" class="btn btn-primary" id="tokens-create">Create token</button></div></div>';
    } else {
      tokensHtml = '<div class="card"><div class="card-head"><div><h2>API tokens</h2></div></div>' +
        '<p class="muted">Demo mode has no server and needs no token. On a self-hosted MockHarbor, management API tokens are created here and sent as a bearer token; keep them secret and rotate any that leak.</p></div>';
    }
    return '<div class="grid grid-2" style="align-items:start">' +
      '<div class="grid">' +
      '<div class="card"><div class="card-head"><div><h2>Appearance</h2><p>Dark is the harbor default; your choice is remembered on this device.</p></div></div>' +
      '<div style="display:flex;gap:12px;flex-wrap:wrap" role="group" aria-label="Theme">' +
      '<button type="button" class="btn' + (theme === 'dark' ? ' btn-primary' : '') + '" data-theme-set="dark">Dark</button>' +
      '<button type="button" class="btn' + (theme === 'light' ? ' btn-primary' : '') + '" data-theme-set="light">Light</button></div></div>' +
      '<div class="card"><div class="card-head"><div><h2>Mode</h2></div></div>' +
      (state.mode === 'demo'
        ? '<p class="muted"><strong style="color:var(--text)">Live demo — data stays in your browser.</strong> Routes, collections, captures and journal persist in localStorage on this device only. Nothing is uploaded.</p>' +
          '<button type="button" class="btn btn-danger" id="demo-reset">Reset demo data</button>'
        : '<p class="muted"><strong style="color:var(--text)">Connected to server.</strong> Mocks are served at <span class="mono">' + esc(mockBase()) + '</span>; management data comes from <span class="mono">/api</span>.</p>') +
      '</div>' +
      '<div class="card"><div class="card-head"><div><h2>About &amp; privacy</h2></div></div>' +
      '<p class="muted">MockHarbor is self-hosted API mocking and webhook capture. There is no account and no telemetry in this dashboard: in demo mode everything stays in your browser; on your server, data stays on your server. Export early, export often — your harbor is plain JSON.</p></div>' +
      '</div><div class="grid">' + tokensHtml +
      '<div class="card"><div class="card-head"><div><h2>' + (state.mode === 'server' ? 'Audit log' : 'Demo activity') + '</h2>' +
      '<p>Most recent management events.</p></div></div>' +
      (auditRows.length
        ? '<div class="list">' + auditRows.map(function (a) {
            return '<div class="list-row"><div class="grow"><span class="mono small">' + esc(a.action || a.type || 'event') + '</span>' +
              '<span class="sub faint small" style="display:block">' + esc(a.detail || a.message || '') + '</span></div>' +
              '<span class="faint small nowrap">' + esc(fmtTime(a.at || a.createdAt)) + '</span></div>';
          }).join('') + '</div>'
        : '<p class="muted">No activity recorded yet.</p>') +
      '</div></div></div>';
  }
  function bindSettings() {
    $all('[data-theme-set]').forEach(function (b) {
      b.addEventListener('click', function () { setTheme(b.getAttribute('data-theme-set')); render(); });
    });
    var reset = $('#demo-reset');
    if (reset) reset.addEventListener('click', function () {
      confirmModal('Reset demo data?', 'Restore the seeded routes, products collection, captures and journal? Your demo changes will be lost.', 'Reset demo')
        .then(function (yes) {
          if (!yes) return;
          db = seedDb();
          try { localStorage.setItem(DEMO_KEY, JSON.stringify(db)); } catch (e) { /* in-memory */ }
          state.selectedCollectionId = null;
          state.tryResult = null;
          state.assertResult = null;
          syncStateFromDb();
          toast('Demo data reset to the seeded harbor.', 'ok');
          go('dashboard');
        });
    });
    var loadTokens = $('#tokens-load');
    if (loadTokens) loadTokens.addEventListener('click', function () {
      fetchJson('/api/tokens').then(function (data) {
        var tokens = asList(data, ['tokens', 'items', 'data']);
        var area = $('#tokens-area');
        area.innerHTML = tokens.length
          ? '<div class="list">' + tokens.map(function (t) {
              return '<div class="list-row"><div class="grow"><span class="mono small">' + esc(t.name || t.id || 'token') + '</span>' +
                '<span class="sub faint small" style="display:block">' + esc(t.createdAt ? 'Created ' + fmtTime(t.createdAt) : '') + '</span></div></div>';
            }).join('') + '</div>'
          : '<p class="muted">No tokens yet. Create one to guard the management API.</p>';
      }).catch(function (e) { toast('Could not load tokens: ' + e.message, 'error'); });
    });
    var createToken = $('#tokens-create');
    if (createToken) createToken.addEventListener('click', function () {
      fetchJson('/api/tokens', { method: 'POST', body: { name: 'dashboard-' + new Date().toISOString().slice(0, 10) } })
        .then(function (data) {
          var area = $('#tokens-area');
          var token = isPlainObject(data) ? (data.token || data.value || '') : '';
          area.innerHTML = '<p class="alert alert-warn"><strong>Copy this token now</strong> — it may not be shown again.</p>' +
            '<pre class="code" id="new-token">' + esc(token || pretty(data)) + '</pre>';
          toast('Token created.', 'ok');
        })
        .catch(function (e) { toast('Token creation failed: ' + e.message, 'error'); });
    });
  }

  /* ---------- theme + init ---------- */
  function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch (e) { /* storage unavailable */ }
    updateShell();
  }
  function detectMode() {
    var host = window.location.hostname || '';
    if (host === 'github.io' || host.slice(-10) === '.github.io') {
      return Promise.resolve('demo');
    }
    if (window.location.protocol === 'file:') return Promise.resolve('demo');
    var controller = window.AbortController ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 2500) : null;
    return fetch('/api/health', controller ? { signal: controller.signal } : {})
      .then(function (res) {
        if (timer) clearTimeout(timer);
        return res.ok ? 'server' : 'demo';
      })
      .catch(function () {
        if (timer) clearTimeout(timer);
        return 'demo';
      });
  }
  function init() {
    $all('.nav-item').forEach(function (btn) {
      btn.addEventListener('click', function () { go(btn.getAttribute('data-view')); });
    });
    $('#theme-toggle').addEventListener('click', function () {
      var current = document.documentElement.getAttribute('data-theme');
      setTheme(current === 'light' ? 'dark' : 'light');
      if (state.view === 'settings') render();
    });
    $('#quick-new-route').addEventListener('click', function () { openRouteEditor(null); });
    if ('serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(function () { /* offline shell is optional */ });
    }
    detectMode().then(function (mode) {
      state.mode = mode;
      if (mode === 'demo') {
        db = loadDemoDb();
        syncStateFromDb();
        state.loading = false;
        render();
        return null;
      }
      return loadServerData().then(function () {
        state.loading = false;
        render();
      }).catch(function () {
        /* Health answered but data failed: fall back to a working demo. */
        state.mode = 'demo';
        db = loadDemoDb();
        syncStateFromDb();
        state.loading = false;
        render();
        toast('Server data could not be loaded — switched to the live demo.', 'error');
      });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
