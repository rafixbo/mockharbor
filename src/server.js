'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { Store, normalizeState } = require('./store');
const { Engine } = require('./engine');
const { importOpenApi } = require('./openapi');
const { runAssertions } = require('./assertions');
const { toHar, toPostman } = require('./exporters');
const { createToken, verifyToken, roleCan } = require('./auth');
const { id, nowIso, clone } = require('./util');

const VERSION = '1.0.0';
const BODY_LIMIT = 2 * 1024 * 1024;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

function corsHeaders(req) {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS',
    'access-control-allow-headers':
      (req && req.headers && req.headers['access-control-request-headers']) ||
      'Content-Type, Authorization, X-Api-Key, X-Project-Id',
    'access-control-max-age': '86400',
  };
}

function sendJson(req, res, status, payload, extraHeaders) {
  const body = JSON.stringify(payload === undefined ? null : payload);
  res.writeHead(
    status,
    Object.assign(
      { 'content-type': 'application/json; charset=utf-8' },
      corsHeaders(req),
      extraHeaders || {}
    )
  );
  res.end(req && req.method === 'HEAD' ? undefined : body);
  return status;
}

function queryObject(searchParams) {
  const query = {};
  for (const [key, value] of searchParams.entries()) {
    if (Object.prototype.hasOwnProperty.call(query, key)) {
      if (Array.isArray(query[key])) query[key].push(value);
      else query[key] = [query[key], value];
    } else {
      query[key] = value;
    }
  }
  return query;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > BODY_LIMIT) {
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        const error = new Error('request body too large');
        error.status = 413;
        reject(error);
        return;
      }
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

function parseRequestBody(req, text) {
  if (!text) return {};
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (contentType.includes('application/json') || contentType.includes('+json')) {
    try {
      return JSON.parse(text);
    } catch {
      const error = new Error('invalid JSON body');
      error.status = 400;
      throw error;
    }
  }
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return text;
    }
  }
  return text;
}

function normalizeRoute(input, existing) {
  const source = Object.assign({}, existing || {}, input || {});
  const at = nowIso();
  const routePath = String(source.path || '/');
  return Object.assign({}, source, {
    id: source.id || id('route'),
    projectId: source.projectId || 'default',
    name: source.name || 'Untitled route',
    kind: source.kind || 'http',
    method: String(source.method || 'GET').toUpperCase(),
    path: routePath.startsWith('/') ? routePath : `/${routePath}`,
    enabled: source.enabled !== false,
    status: Number(source.status) || 200,
    headers:
      source.headers && typeof source.headers === 'object' && !Array.isArray(source.headers)
        ? source.headers
        : { 'content-type': 'application/json' },
    body:
      source.body === undefined || source.body === null
        ? ''
        : typeof source.body === 'string'
          ? source.body
          : JSON.stringify(source.body),
    conditions: Array.isArray(source.conditions) ? source.conditions : [],
    conditionalResponses: Array.isArray(source.conditionalResponses)
      ? source.conditionalResponses
      : [],
    responses: Array.isArray(source.responses) ? source.responses : [],
    latencyMs: Number(source.latencyMs) || 0,
    jitterMs: Number(source.jitterMs ?? source.jitter) || 0,
    errorRate: Number(source.errorRate) || 0,
    errorStatus: Number(source.errorStatus) || 500,
    dropRate: Number(source.dropRate) || 0,
    auth:
      source.auth && typeof source.auth === 'object' ? source.auth : { mode: 'none' },
    rateLimit:
      source.rateLimit && typeof source.rateLimit === 'object' ? source.rateLimit : null,
    hits: Number(source.hits) || 0,
    createdAt: source.createdAt || at,
    updatedAt: at,
  });
}

function sanitizeToken(record) {
  return {
    id: record.id,
    name: record.name,
    role: record.role,
    createdAt: record.createdAt,
    lastUsedAt: record.lastUsedAt || null,
  };
}

function createServer(options) {
  const opts = options || {};
  const store =
    opts.store ||
    (opts.engine && opts.engine.store) ||
    new Store(null, process.env.MOCKHARBOR_SEED === '1');
  const engine = opts.engine || new Engine(store);

  const server = http.createServer((req, res) => {
    handleRequest(req, res, store, engine).catch((error) => {
      if (!res.headersSent && !res.destroyed) {
        sendJson(req, res, error.status || 500, {
          error: error.status ? error.message : 'internal server error',
        });
      } else if (!res.destroyed) {
        res.destroy();
      }
    });
  });

  server.mockharbor = { store, engine };
  return server;
}

async function handleRequest(req, res, store, engine) {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const pathname = url.pathname;
  const query = queryObject(url.searchParams);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders(req));
    res.end();
    return;
  }

  if (pathname === '/mock' || pathname.startsWith('/mock/')) {
    await handleMock(req, res, store, engine, pathname, query);
    return;
  }

  if (pathname === '/api' || pathname.startsWith('/api/')) {
    await handleApi(req, res, store, engine, pathname, query);
    return;
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    serveStatic(req, res, pathname);
    return;
  }

  sendJson(req, res, 404, { error: 'not found', path: pathname });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function handleMock(req, res, store, engine, pathname, query) {
  const text = await readBody(req);
  const body = parseRequestBody(req, text);
  const mockPath = pathname === '/mock' ? '/' : pathname.slice('/mock'.length);
  const projectId =
    req.headers['x-project-id'] || query._project || query.projectId || null;

  const result = await engine.handle({
    method: req.method,
    path: mockPath,
    query,
    headers: req.headers,
    body,
    ip: req.socket && req.socket.remoteAddress,
    projectId,
  });

  try {
    store.save();
  } catch {
    // Journal persistence must never break a mock response.
  }

  if (result.delayMs > 0) await sleep(result.delayMs);
  if (res.destroyed || res.writableEnded) return;

  if (result.drop) {
    req.socket.destroy();
    return;
  }

  const headers = Object.assign({}, result.headers || {}, corsHeaders(req));

  if (result.sseEvents) {
    res.writeHead(result.status || 200, headers);
    for (const event of result.sseEvents) {
      if (event.delayMs > 0) await sleep(event.delayMs);
      if (res.destroyed || res.writableEnded) return;
      if (event.event) res.write(`event: ${event.event}\n`);
      const data = String(event.data === undefined ? '' : event.data);
      for (const line of data.split('\n')) {
        res.write(`data: ${line}\n`);
      }
      res.write('\n');
    }
    res.end();
    return;
  }

  res.writeHead(result.status || 200, headers);
  res.end(req.method === 'HEAD' ? undefined : result.body || '');
}

function requiredRole(method, pathname) {
  if (
    pathname === '/api/tokens' ||
    pathname.startsWith('/api/tokens/') ||
    pathname === '/api/backup' ||
    pathname === '/api/restore' ||
    pathname === '/api/reset'
  ) {
    return 'admin';
  }
  if (method === 'GET' || method === 'HEAD') return 'viewer';
  return 'editor';
}

function authorize(req, store, pathname) {
  if (pathname === '/api/health') return { ok: true, role: 'admin' };
  const adminToken = process.env.MOCKHARBOR_ADMIN_TOKEN || '';
  const tokens = Array.isArray(store.state.tokens) ? store.state.tokens : [];
  if (!adminToken && tokens.length === 0) return { ok: true, role: 'admin' };

  const header = String(req.headers.authorization || '');
  const presented = header.startsWith('Bearer ') ? header.slice(7) : '';
  let role = null;
  if (adminToken && presented === adminToken) {
    role = 'admin';
  } else if (presented) {
    const record = verifyToken(tokens, presented);
    if (record) role = record.role;
  }
  if (!role) return { ok: false, status: 401, error: 'unauthorized' };
  if (!roleCan(role, requiredRole(req.method, pathname))) {
    return { ok: false, status: 403, error: 'forbidden' };
  }
  return { ok: true, role };
}

async function handleApi(req, res, store, engine, pathname, query) {
  const auth = authorize(req, store, pathname);
  if (!auth.ok) {
    sendJson(req, res, auth.status, { error: auth.error });
    return;
  }

  let body = {};
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const text = await readBody(req);
    body = parseRequestBody(req, text);
    if (body === null || typeof body !== 'object') body = { value: body };
  }

  const state = store.state;
  const parts = pathname.split('/').filter((part) => part.length > 0);
  const resource = parts[1] || '';
  const resourceId = parts[2] ? decodeURIComponent(parts[2]) : null;
  const method = req.method;
  let status = 200;
  let payload;

  const notFound = (what) => {
    status = 404;
    payload = { error: `${what} not found` };
  };

  if (resource === 'health' && method === 'GET') {
    payload = {
      ok: true,
      service: 'mockharbor',
      version: VERSION,
      routes: state.routes.length,
      collections: state.collections.length,
      journal: state.journal.length,
    };
  } else if (resource === 'stats' && method === 'GET') {
    const routesByMethod = {};
    let totalHits = 0;
    for (const route of state.routes) {
      const key = String(route.method || 'GET').toUpperCase();
      routesByMethod[key] = (routesByMethod[key] || 0) + 1;
      totalHits += Number(route.hits) || 0;
    }
    payload = {
      ok: true,
      projects: state.projects.length,
      routes: state.routes.length,
      enabledRoutes: state.routes.filter((route) => route.enabled !== false).length,
      collections: state.collections.length,
      collectionItems: state.collections.reduce(
        (sum, collection) => sum + (Array.isArray(collection.items) ? collection.items.length : 0),
        0
      ),
      webhooks: state.webhookEndpoints.length,
      captures: state.captures.length,
      journal: state.journal.length,
      tokens: state.tokens.length,
      totalHits,
      routesByMethod,
    };
  } else if (resource === 'projects') {
    payload = crudResource({
      method,
      resourceId,
      list: state.projects,
      body,
      create: (input) => ({
        id: input.id || id('project'),
        name: input.name || 'Untitled project',
        description: input.description || '',
        createdAt: nowIso(),
        updatedAt: nowIso(),
      }),
      label: 'project',
      setStatus: (value) => {
        status = value;
      },
    });
  } else if (resource === 'routes') {
    if (method === 'GET' && !resourceId) {
      let routes = state.routes;
      if (query.projectId) {
        routes = routes.filter((route) => route.projectId === query.projectId);
      }
      payload = clone(routes);
    } else {
      payload = crudResource({
        method,
        resourceId,
        list: state.routes,
        body,
        create: (input) => normalizeRoute(input),
        update: (existing, input) => normalizeRoute(input, existing),
        label: 'route',
        setStatus: (value) => {
          status = value;
        },
      });
    }
  } else if (resource === 'collections') {
    payload = crudResource({
      method,
      resourceId,
      list: state.collections,
      body,
      match: (item, wanted) => item.id === wanted || item.name === wanted,
      create: (input) => ({
        id: input.id || id('col'),
        projectId: input.projectId || 'default',
        name: input.name || 'untitled',
        description: input.description || '',
        items: Array.isArray(input.items) ? input.items : [],
        createdAt: nowIso(),
        updatedAt: nowIso(),
      }),
      update: (existing, input) =>
        Object.assign({}, existing, input, {
          id: existing.id,
          items: Array.isArray(input.items) ? input.items : existing.items,
          updatedAt: nowIso(),
        }),
      label: 'collection',
      setStatus: (value) => {
        status = value;
      },
    });
  } else if (resource === 'webhooks' || resource === 'webhookEndpoints') {
    payload = crudResource({
      method,
      resourceId,
      list: state.webhookEndpoints,
      body,
      match: (item, wanted) => item.id === wanted || item.name === wanted,
      create: (input) => ({
        id: input.id || id('hook'),
        projectId: input.projectId || 'default',
        name: input.name || 'untitled',
        description: input.description || '',
        forwardTo: Array.isArray(input.forwardTo) ? input.forwardTo : [],
        createdAt: nowIso(),
        updatedAt: nowIso(),
      }),
      update: (existing, input) =>
        Object.assign({}, existing, input, { id: existing.id, updatedAt: nowIso() }),
      label: 'webhook endpoint',
      setStatus: (value) => {
        status = value;
      },
    });
  } else if (resource === 'captures' && method === 'GET') {
    payload = clone(state.captures);
  } else if (resource === 'captures' && method === 'DELETE' && !resourceId) {
    state.captures = [];
    payload = { ok: true, cleared: true };
  } else if (resource === 'journal' && method === 'GET' && !resourceId) {
    payload = clone(state.journal);
  } else if (resource === 'journal' && method === 'DELETE' && !resourceId) {
    state.journal = [];
    payload = { ok: true, cleared: true };
  } else if (
    resource === 'journal' &&
    method === 'POST' &&
    resourceId &&
    parts[3] === 'replay'
  ) {
    const entry = state.journal.find((item) => item.id === resourceId);
    if (!entry) {
      notFound('journal entry');
    } else if (!body.target && !body.url) {
      status = 400;
      payload = { error: 'target is required' };
    } else {
      payload = await replayEntry(entry, body);
      if (payload && payload.error && !payload.status) status = 502;
    }
  } else if (resource === 'audit' && method === 'GET') {
    payload = clone(state.audit);
  } else if (resource === 'import' && resourceId === 'openapi' && method === 'POST') {
    const spec = body.spec || (body.paths ? body : null);
    if (!spec) {
      status = 400;
      payload = { error: 'spec is required' };
    } else {
      try {
        const imported = importOpenApi(spec, body.projectId || 'default');
        state.routes.push(...imported);
        status = 201;
        payload = { ok: true, imported: imported.length, routes: clone(imported) };
      } catch (error) {
        status = 400;
        payload = { error: error.message };
      }
    }
  } else if (resource === 'import' && resourceId === 'project' && method === 'POST') {
    const data = body.data || body;
    if (!data || typeof data !== 'object') {
      status = 400;
      payload = { error: 'data is required' };
    } else {
      if (Array.isArray(data.projects)) state.projects = clone(data.projects);
      if (Array.isArray(data.routes)) {
        state.routes = data.routes.map((route) => normalizeRoute(route));
      }
      if (Array.isArray(data.collections)) state.collections = clone(data.collections);
      if (Array.isArray(data.webhookEndpoints)) {
        state.webhookEndpoints = clone(data.webhookEndpoints);
      }
      if (state.projects.length === 0) {
        state.projects = normalizeState({}, false).projects;
      }
      payload = {
        ok: true,
        projects: state.projects.length,
        routes: state.routes.length,
        collections: state.collections.length,
      };
    }
  } else if (resource === 'export' && method === 'GET') {
    const format = String(query.format || 'project').toLowerCase();
    if (format === 'postman') {
      payload = toPostman(state.routes, query.name || 'MockHarbor');
    } else if (format === 'har') {
      payload = toHar(state.journal);
    } else if (format === 'project') {
      payload = {
        projects: clone(state.projects),
        routes: clone(state.routes),
        collections: clone(state.collections),
        webhookEndpoints: clone(state.webhookEndpoints),
      };
    } else {
      status = 400;
      payload = { error: 'unknown export format', format };
    }
  } else if (resource === 'assert' && method === 'POST') {
    const checks = Array.isArray(body.checks) ? body.checks : [];
    const port = (req.socket && req.socket.localPort) || Number(process.env.PORT) || 4340;
    const baseUrl = body.baseUrl || `http://127.0.0.1:${port}/mock`;
    payload = await runAssertions(checks, { baseUrl });
  } else if (resource === 'tokens' && method === 'GET') {
    payload = state.tokens.map(sanitizeToken);
  } else if (resource === 'tokens' && method === 'POST') {
    const { record, token } = createToken(body.name, body.role || 'viewer');
    state.tokens.push(record);
    status = 201;
    payload = Object.assign({}, sanitizeToken(record), {
      token,
      record: sanitizeToken(record),
    });
  } else if (resource === 'tokens' && method === 'DELETE' && resourceId) {
    const index = state.tokens.findIndex((item) => item.id === resourceId);
    if (index === -1) notFound('token');
    else {
      state.tokens.splice(index, 1);
      payload = { ok: true, deleted: true, id: resourceId };
    }
  } else if (resource === 'backup' && (method === 'POST' || method === 'GET')) {
    payload = clone(state);
  } else if (resource === 'restore' && method === 'POST') {
    const incoming = body.state || body;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      status = 400;
      payload = { error: 'state is required' };
    } else {
      store.state = normalizeState(clone(incoming), false);
      payload = {
        ok: true,
        routes: store.state.routes.length,
        collections: store.state.collections.length,
      };
    }
  } else if (resource === 'reset' && method === 'POST') {
    store.reset(Boolean(body.seed));
    payload = {
      ok: true,
      seed: Boolean(body.seed),
      routes: store.state.routes.length,
      collections: store.state.collections.length,
    };
  } else {
    notFound('api route');
  }

  if (method !== 'GET' && method !== 'HEAD' && status < 400) {
    store.addAudit(`${method} ${pathname}`, { role: auth.role, status });
    try {
      store.save();
    } catch {
      // The mutation already happened in memory; report it honestly via audit.
    }
  }

  sendJson(req, res, status, payload);
}

function crudResource(config) {
  const { method, resourceId, list, body, create, update, label, setStatus } = config;
  const match =
    config.match || ((item, wanted) => item && String(item.id) === String(wanted));

  if (method === 'GET' && !resourceId) return clone(list);

  if (method === 'POST' && !resourceId) {
    const created = create(body || {});
    list.push(created);
    setStatus(201);
    return clone(created);
  }

  const index = resourceId ? list.findIndex((item) => match(item, resourceId)) : -1;
  if (index === -1) {
    setStatus(404);
    return { error: `${label} not found` };
  }

  if (method === 'GET') return clone(list[index]);

  if (method === 'PUT' || method === 'PATCH') {
    const merged = update
      ? update(list[index], body || {})
      : Object.assign({}, list[index], body || {}, {
          id: list[index].id,
          updatedAt: nowIso(),
        });
    list[index] = merged;
    return clone(merged);
  }

  if (method === 'DELETE') {
    const removed = list.splice(index, 1)[0];
    return { ok: true, deleted: true, id: removed.id };
  }

  setStatus(405);
  return { error: 'method not allowed' };
}

async function replayEntry(entry, body) {
  const target = String(body.url || `${String(body.target).replace(/\/+$/, '')}${entry.path}`);
  const headers = {};
  for (const [key, value] of Object.entries(entry.headers || {})) {
    const lower = key.toLowerCase();
    if (lower === 'host' || lower === 'content-length' || lower === 'connection') continue;
    headers[key] = value;
  }
  const method = String(entry.method || 'GET').toUpperCase();
  const hasBody =
    method !== 'GET' &&
    method !== 'HEAD' &&
    entry.body !== null &&
    entry.body !== undefined &&
    !(typeof entry.body === 'object' && Object.keys(entry.body).length === 0);
  try {
    const response = await fetch(target, {
      method,
      headers,
      body: hasBody
        ? typeof entry.body === 'string'
          ? entry.body
          : JSON.stringify(entry.body)
        : undefined,
    });
    const text = await response.text();
    return {
      ok: response.status < 400,
      status: response.status,
      target,
      body: text.slice(0, 2000),
    };
  } catch (error) {
    return { ok: false, error: `replay failed: ${error.message}`, target };
  }
}

function serveStatic(req, res, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    decoded = pathname;
  }
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const candidate = path.resolve(PUBLIC_DIR, relative);
  const insidePublic =
    candidate === PUBLIC_DIR || candidate.startsWith(`${PUBLIC_DIR}${path.sep}`);

  if (insidePublic && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    sendFile(req, res, candidate);
    return;
  }

  const indexFile = path.join(PUBLIC_DIR, 'index.html');
  if (fs.existsSync(indexFile)) {
    sendFile(req, res, indexFile);
    return;
  }

  sendJson(req, res, 404, { error: 'not found', path: pathname });
}

function sendFile(req, res, file) {
  const type = MIME_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const data = fs.readFileSync(file);
  res.writeHead(
    200,
    Object.assign(
      { 'content-type': type, 'content-length': data.length },
      corsHeaders(req)
    )
  );
  res.end(req.method === 'HEAD' ? undefined : data);
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 4340;
  const host = process.env.HOST || '0.0.0.0';
  const dataFile =
    process.env.MOCKHARBOR_DATA || path.join(process.cwd(), 'data', 'mockharbor.json');
  const seed = process.env.MOCKHARBOR_SEED === '1' || process.env.MOCKHARBOR_SEED === 'true';
  const store = new Store(dataFile, seed);
  const server = createServer({ store });
  server.listen(port, host, () => {
    console.log(`MockHarbor listening on http://${host}:${port}`);
    console.log(`Mock base URL: http://127.0.0.1:${port}/mock`);
  });
}

module.exports = { createServer };
