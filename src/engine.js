'use strict';

const { id, nowIso, clone, getPath } = require('./util');
const { renderTemplate, renderValue } = require('./template');
const { matchPath, matchConditions } = require('./matcher');

const JOURNAL_CAP = 500;

function headerValue(headers, name) {
  if (!headers || typeof headers !== 'object') return undefined;
  const wanted = String(name).toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === wanted) return headers[key];
  }
  return undefined;
}

function parseMaybeJson(body) {
  if (typeof body !== 'string') return body;
  const trimmed = body.trim();
  if (!trimmed) return {};
  try {
    return JSON.parse(trimmed);
  } catch {
    return body;
  }
}

class Engine {
  constructor(store, options) {
    const opts = options || {};
    this.store = store;
    this.rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
    this.fetchFn = typeof opts.fetchFn === 'function' ? opts.fetchFn : globalThis.fetch;
    this.rateBuckets = new Map();
  }

  get state() {
    return this.store.state;
  }

  journal(req, status, routeId) {
    const entry = {
      id: id('journal'),
      at: nowIso(),
      method: req.method,
      path: req.path,
      query: clone(req.query || {}),
      headers: clone(req.headers || {}),
      body: clone(req.body === undefined ? null : req.body),
      status,
      routeId: routeId || null,
      ip: req.ip || null,
    };
    if (!Array.isArray(this.state.journal)) this.state.journal = [];
    this.state.journal.push(entry);
    if (this.state.journal.length > JOURNAL_CAP) {
      this.state.journal.splice(0, this.state.journal.length - JOURNAL_CAP);
    }
    return entry;
  }

  respond(req, result) {
    const out = Object.assign(
      {
        status: 200,
        headers: {},
        body: '',
        delayMs: 0,
        drop: false,
        routeId: null,
        kind: 'http',
        sseEvents: null,
      },
      result || {}
    );
    if (out.body !== null && typeof out.body === 'object') {
      out.body = JSON.stringify(out.body);
      if (!headerValue(out.headers, 'content-type')) {
        out.headers['content-type'] = 'application/json';
      }
    }
    if (out.body === null || out.body === undefined) out.body = '';
    out.body = String(out.body);
    this.journal(req, out.status, out.routeId);
    return out;
  }

  async handle(input) {
    const raw = input || {};
    const req = {
      method: String(raw.method || 'GET').toUpperCase(),
      path: normalizePath(raw.path),
      query: raw.query || {},
      headers: raw.headers || {},
      body: raw.body === undefined ? {} : raw.body,
      ip: raw.ip || null,
      projectId: raw.projectId || null,
    };

    const hookMatch = matchPath('/hook/:name', req.path);
    if (hookMatch) return this.handleHook(req, hookMatch.name);

    const collectionMatch = matchCollectionPath(req.path);
    if (collectionMatch) return this.handleCollection(req, collectionMatch);

    if (req.method === 'POST' && req.path === '/graphql') {
      const graphql = this.handleGraphql(req);
      if (graphql) return graphql;
    }

    const routeMatch = this.findRoute(req);
    if (routeMatch) {
      return this.processRoute(req, routeMatch.route, routeMatch.params);
    }

    return this.respond(req, {
      status: 404,
      headers: { 'content-type': 'application/json' },
      body: {
        error: 'no mock route matched',
        method: req.method,
        path: req.path,
        hint: `Create an enabled ${req.method} route for ${req.path} in MockHarbor, or check the method and path.`,
      },
    });
  }

  handleHook(req, name) {
    if (!Array.isArray(this.state.webhookEndpoints)) this.state.webhookEndpoints = [];
    if (!Array.isArray(this.state.captures)) this.state.captures = [];

    let endpoint = this.state.webhookEndpoints.find(
      (item) => item && (item.name === name || item.id === name)
    );
    if (!endpoint) {
      endpoint = {
        id: id('hook'),
        projectId: req.projectId || 'default',
        name,
        forwardTo: [],
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      this.state.webhookEndpoints.push(endpoint);
    }

    const capture = {
      id: id('capture'),
      endpoint: name,
      endpointId: endpoint.id,
      method: req.method,
      headers: clone(req.headers || {}),
      body: clone(req.body === undefined ? null : req.body),
      query: clone(req.query || {}),
      at: nowIso(),
    };
    this.state.captures.push(capture);
    if (this.state.captures.length > JOURNAL_CAP) {
      this.state.captures.splice(0, this.state.captures.length - JOURNAL_CAP);
    }

    const forwardTo = Array.isArray(endpoint.forwardTo) ? endpoint.forwardTo : [];
    for (const url of forwardTo) {
      this.forwardCapture(url, req);
    }

    return this.respond(req, {
      status: 200,
      kind: 'hook',
      headers: { 'content-type': 'application/json' },
      body: { ok: true, captureId: capture.id, endpoint: name },
    });
  }

  forwardCapture(url, req) {
    if (!url || typeof this.fetchFn !== 'function') return;
    const headers = {};
    for (const [key, value] of Object.entries(req.headers || {})) {
      const lower = key.toLowerCase();
      if (lower === 'host' || lower === 'content-length' || lower === 'connection') continue;
      headers[key] = value;
    }
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const body = hasBody
      ? typeof req.body === 'string'
        ? req.body
        : JSON.stringify(req.body === undefined ? {} : req.body)
      : undefined;
    try {
      const pending = this.fetchFn(url, { method: req.method, headers, body });
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    } catch {
      // Forwarding is fire-and-forget; capture already succeeded.
    }
  }

  handleCollection(req, match) {
    const collections = Array.isArray(this.state.collections) ? this.state.collections : [];
    const collection = collections.find(
      (item) =>
        item &&
        (item.name === match.name || item.id === match.name) &&
        (!req.projectId || !item.projectId || item.projectId === req.projectId)
    );
    if (!collection) {
      return this.respond(req, {
        status: 404,
        kind: 'collection',
        headers: { 'content-type': 'application/json' },
        body: { error: 'collection not found', collection: match.name },
      });
    }
    if (!Array.isArray(collection.items)) collection.items = [];
    const items = collection.items;
    const json = { 'content-type': 'application/json' };

    if (match.itemId === null) {
      if (req.method === 'GET') {
        let list = items.slice();
        for (const [key, value] of Object.entries(req.query || {})) {
          if (key === '_limit' || key === '_offset' || key === '_sort') continue;
          list = list.filter((item) => String(getPath(item, key)) === String(value));
        }
        const total = list.length;
        const sort = req.query && req.query._sort ? String(req.query._sort) : null;
        if (sort) {
          const descending = sort.startsWith('-');
          const field = descending ? sort.slice(1) : sort;
          list.sort((a, b) => {
            const left = getPath(a, field);
            const right = getPath(b, field);
            let cmp;
            if (typeof left === 'number' && typeof right === 'number') cmp = left - right;
            else cmp = String(left).localeCompare(String(right));
            return descending ? -cmp : cmp;
          });
        }
        const offset = Math.max(0, parseInt(req.query && req.query._offset, 10) || 0);
        const limitRaw = parseInt(req.query && req.query._limit, 10);
        if (offset > 0) list = list.slice(offset);
        if (!Number.isNaN(limitRaw) && limitRaw >= 0) list = list.slice(0, limitRaw);
        return this.respond(req, {
          status: 200,
          kind: 'collection',
          headers: Object.assign({}, json, { 'x-total-count': String(total) }),
          body: clone(list),
        });
      }
      if (req.method === 'POST') {
        const parsed = parseMaybeJson(req.body);
        const item =
          parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
            ? clone(parsed)
            : { value: parsed };
        if (item.id === undefined || item.id === null || item.id === '') {
          item.id = nextItemId(items);
        }
        items.push(item);
        collection.updatedAt = nowIso();
        return this.respond(req, {
          status: 201,
          kind: 'collection',
          headers: json,
          body: clone(item),
        });
      }
      return this.methodNotAllowed(req, 'collection');
    }

    const index = items.findIndex(
      (item) => item && String(item.id) === String(match.itemId)
    );
    if (index === -1) {
      return this.respond(req, {
        status: 404,
        kind: 'collection',
        headers: json,
        body: { error: 'item not found', collection: match.name, id: match.itemId },
      });
    }

    if (req.method === 'GET') {
      return this.respond(req, {
        status: 200,
        kind: 'collection',
        headers: json,
        body: clone(items[index]),
      });
    }
    if (req.method === 'PUT') {
      const parsed = parseMaybeJson(req.body);
      const replacement =
        parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
          ? clone(parsed)
          : { value: parsed };
      replacement.id = items[index].id;
      items[index] = replacement;
      collection.updatedAt = nowIso();
      return this.respond(req, {
        status: 200,
        kind: 'collection',
        headers: json,
        body: clone(replacement),
      });
    }
    if (req.method === 'PATCH') {
      const parsed = parseMaybeJson(req.body);
      const patch =
        parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      items[index] = Object.assign({}, items[index], clone(patch), { id: items[index].id });
      collection.updatedAt = nowIso();
      return this.respond(req, {
        status: 200,
        kind: 'collection',
        headers: json,
        body: clone(items[index]),
      });
    }
    if (req.method === 'DELETE') {
      items.splice(index, 1);
      collection.updatedAt = nowIso();
      return this.respond(req, {
        status: 200,
        kind: 'collection',
        headers: json,
        body: { deleted: true, id: match.itemId },
      });
    }
    return this.methodNotAllowed(req, 'collection');
  }

  methodNotAllowed(req, kind) {
    return this.respond(req, {
      status: 405,
      kind: kind || 'http',
      headers: { 'content-type': 'application/json' },
      body: { error: 'method not allowed', method: req.method, path: req.path },
    });
  }

  handleGraphql(req) {
    const parsed = parseMaybeJson(req.body);
    const operationName =
      parsed !== null && typeof parsed === 'object' ? parsed.operationName : undefined;
    const routes = (Array.isArray(this.state.routes) ? this.state.routes : []).filter(
      (route) =>
        route &&
        route.enabled !== false &&
        route.kind === 'graphql' &&
        (!req.projectId || !route.projectId || route.projectId === req.projectId)
    );
    let route = null;
    if (operationName) {
      route = routes.find((item) => item.operationName === operationName) || null;
    }
    if (!route) {
      route =
        routes.find((item) => !item.operationName && normalizePath(item.path) === '/graphql') ||
        null;
    }
    if (!route && !operationName) {
      route = routes.find((item) => normalizePath(item.path) === '/graphql') || null;
    }
    if (!route) return null;
    const effectiveReq = Object.assign({}, req, { body: parsed });
    return this.processRoute(effectiveReq, route, {});
  }

  findRoute(req) {
    const routes = Array.isArray(this.state.routes) ? this.state.routes : [];
    for (const route of routes) {
      if (!route || route.enabled === false) continue;
      const kind = route.kind || 'http';
      if (kind !== 'http' && kind !== 'sse') continue;
      if (req.projectId && route.projectId && route.projectId !== req.projectId) continue;
      const method = String(route.method || 'ANY').toUpperCase();
      if (method !== 'ANY' && method !== '*' && method !== req.method) continue;
      const params = matchPath(route.path || '/', req.path);
      if (!params) continue;
      if (!matchConditions(route.conditions, req)) continue;
      return { route, params };
    }
    return null;
  }

  processRoute(req, route, params) {
    route.hits = (Number(route.hits) || 0) + 1;
    const kind = route.kind || 'http';
    const ctx = {
      params: params || {},
      query: req.query || {},
      headers: req.headers || {},
      body: parseMaybeJson(req.body),
    };

    const authFailure = checkRouteAuth(route, req);
    if (authFailure) {
      return this.respond(req, {
        status: 401,
        kind,
        routeId: route.id,
        headers: {
          'content-type': 'application/json',
          'www-authenticate': authFailure,
        },
        body: { error: 'unauthorized' },
      });
    }

    const retryAfter = this.checkRateLimit(route, req);
    if (retryAfter !== null) {
      return this.respond(req, {
        status: 429,
        kind,
        routeId: route.id,
        headers: {
          'content-type': 'application/json',
          'retry-after': String(retryAfter),
        },
        body: { error: 'rate limit exceeded', retryAfter },
      });
    }

    const errorRate = Number(route.errorRate) || 0;
    if (errorRate > 0 && this.rng() < errorRate) {
      return this.respond(req, {
        status: Number(route.errorStatus) || 500,
        kind,
        routeId: route.id,
        delayMs: this.computeDelay(route),
        headers: { 'content-type': 'application/json' },
        body: { error: 'injected fault' },
      });
    }

    const dropRate = Number(route.dropRate) || 0;
    if (dropRate > 0 && this.rng() < dropRate) {
      return this.respond(req, {
        status: 0,
        kind,
        routeId: route.id,
        delayMs: this.computeDelay(route),
        headers: {},
        body: '',
        drop: true,
      });
    }

    const delayMs = this.computeDelay(route);

    if (kind === 'sse') {
      const events = Array.isArray(route.events) ? route.events : [];
      const sseEvents = events.map((event) => {
        const item = event || {};
        let data = item.data === undefined ? '' : item.data;
        if (data !== null && typeof data === 'object') {
          data = JSON.stringify(renderValue(data, ctx));
        } else {
          data = renderTemplate(String(data), ctx);
        }
        return {
          event: item.event ? renderTemplate(String(item.event), ctx) : 'message',
          data,
          delayMs: Math.max(0, Number(item.delayMs) || 0),
        };
      });
      return this.respond(req, {
        status: Number(route.status) || 200,
        kind: 'sse',
        routeId: route.id,
        delayMs,
        headers: Object.assign({}, renderHeaders(route.headers, ctx), {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        }),
        body: '',
        sseEvents,
      });
    }

    let chosen = null;
    const conditional = Array.isArray(route.conditionalResponses)
      ? route.conditionalResponses
      : [];
    for (const candidate of conditional) {
      if (candidate && matchConditions(candidate.conditions, req)) {
        chosen = candidate;
        break;
      }
    }

    if (!chosen && Array.isArray(route.responses) && route.responses.length > 0) {
      if (!this.state.counters || typeof this.state.counters !== 'object') {
        this.state.counters = {};
      }
      const n = Number(this.state.counters[route.id]) || 0;
      this.state.counters[route.id] = n + 1;
      chosen = route.responses[Math.min(n, route.responses.length - 1)];
    }

    const source = chosen || route;
    const status = Number(source.status) || Number(route.status) || 200;
    const headers = renderHeaders(source.headers || route.headers, ctx);
    const rawBody = source.body === undefined ? route.body : source.body;
    let body;
    if (rawBody !== null && typeof rawBody === 'object') {
      body = JSON.stringify(renderValue(rawBody, ctx));
    } else {
      body = renderTemplate(rawBody === undefined || rawBody === null ? '' : String(rawBody), ctx);
    }
    if (!headerValue(headers, 'content-type') && body) {
      headers['content-type'] = looksLikeJson(body) ? 'application/json' : 'text/plain; charset=utf-8';
    }

    return this.respond(req, {
      status,
      kind,
      routeId: route.id,
      delayMs,
      headers,
      body,
    });
  }

  computeDelay(route) {
    const latency = Math.max(0, Number(route.latencyMs ?? route.delayMs) || 0);
    const jitter = Math.max(0, Number(route.jitterMs ?? route.jitter) || 0);
    if (jitter > 0) return Math.round(latency + jitter * this.rng());
    return Math.round(latency);
  }

  checkRateLimit(route, req) {
    const limit = route.rateLimit;
    if (!limit || typeof limit !== 'object') return null;
    const max = Number(limit.max);
    const windowMs = Number(limit.windowMs);
    if (!max || max <= 0 || !windowMs || windowMs <= 0) return null;
    const key = `${route.id}|${req.ip || 'unknown'}`;
    const now = Date.now();
    const bucket = (this.rateBuckets.get(key) || []).filter((at) => now - at < windowMs);
    if (bucket.length >= max) {
      this.rateBuckets.set(key, bucket);
      const oldest = bucket[0] || now;
      return Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    }
    bucket.push(now);
    this.rateBuckets.set(key, bucket);
    return null;
  }
}

function normalizePath(path) {
  let value = String(path || '/').split('?')[0];
  if (!value.startsWith('/')) value = `/${value}`;
  if (value.length > 1 && value.endsWith('/')) value = value.replace(/\/+$/, '') || '/';
  return value;
}

function matchCollectionPath(path) {
  const parts = String(path || '').split('/').filter((part) => part.length > 0);
  if (parts[0] !== 'collections' || parts.length < 2 || parts.length > 3) return null;
  const decode = (value) => {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  };
  return {
    name: decode(parts[1]),
    itemId: parts.length === 3 ? decode(parts[2]) : null,
  };
}

function nextItemId(items) {
  let max = 0;
  let allNumeric = items.length > 0;
  for (const item of items) {
    const numeric = Number(item && item.id);
    if (Number.isNaN(numeric)) allNumeric = false;
    else if (numeric > max) max = numeric;
  }
  if (allNumeric || items.length === 0) return max + 1;
  return id('item');
}

function checkRouteAuth(route, req) {
  const auth = route.auth;
  if (!auth || typeof auth !== 'object') return null;
  const mode = String(auth.mode || 'none').toLowerCase();
  if (mode === 'none' || mode === '') return null;

  if (mode === 'bearer') {
    const header = headerValue(req.headers, 'authorization') || '';
    const expected = auth.token || auth.key || '';
    if (expected && header === `Bearer ${expected}`) return null;
    return 'Bearer';
  }
  if (mode === 'api-key' || mode === 'apikey') {
    const headerName = auth.header || 'x-api-key';
    const expected = auth.key || auth.token || '';
    if (expected && headerValue(req.headers, headerName) === expected) return null;
    return 'ApiKey';
  }
  if (mode === 'basic') {
    const header = headerValue(req.headers, 'authorization') || '';
    if (header.startsWith('Basic ')) {
      const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
      const splitAt = decoded.indexOf(':');
      const username = splitAt === -1 ? decoded : decoded.slice(0, splitAt);
      const credential = splitAt === -1 ? '' : decoded.slice(splitAt + 1);
      if (username === (auth.username || '') && credential === (auth.password || '')) {
        return null;
      }
    }
    return 'Basic realm="MockHarbor"';
  }
  return null;
}

function renderHeaders(headers, ctx) {
  const out = {};
  if (!headers || typeof headers !== 'object') return out;
  for (const [key, value] of Object.entries(headers)) {
    out[key] = renderTemplate(String(value), ctx);
  }
  return out;
}

function looksLikeJson(body) {
  const trimmed = String(body).trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return false;
  try {
    JSON.parse(trimmed);
    return true;
  } catch {
    return false;
  }
}

module.exports = { Engine };
