'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { id, nowIso } = require('./util');

function baseRoute(fields) {
  const at = nowIso();
  return Object.assign(
    {
      id: id('route'),
      projectId: 'default',
      name: 'Untitled route',
      kind: 'http',
      method: 'GET',
      path: '/',
      enabled: true,
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: '{}',
      conditions: [],
      conditionalResponses: [],
      responses: [],
      latencyMs: 0,
      jitterMs: 0,
      errorRate: 0,
      errorStatus: 500,
      dropRate: 0,
      auth: { mode: 'none' },
      rateLimit: null,
      hits: 0,
      createdAt: at,
      updatedAt: at,
    },
    fields || {}
  );
}

function seededRoutes() {
  return [
    baseRoute({
      id: 'route_get_user',
      name: 'Get user by id',
      method: 'GET',
      path: '/users/:id',
      status: 200,
      body: JSON.stringify({
        id: '{{param.id}}',
        name: 'Ada Lovelace',
        email: 'ada@example.com',
        role: 'admin',
        requestId: '{{uuid}}',
        fetchedAt: '{{now}}',
      }),
    }),
    baseRoute({
      id: 'route_create_order',
      name: 'Create order',
      method: 'POST',
      path: '/orders',
      status: 201,
      body: JSON.stringify({
        ok: true,
        orderId: 'ord_{{random}}',
        item: '{{body.item}}',
        quantity: '{{body.quantity}}',
        status: 'created',
      }),
      conditionalResponses: [
        {
          conditions: [{ source: 'body', key: 'total', operator: 'gt', value: 1000 }],
          status: 402,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            error: 'payment required',
            message: 'Orders over 1000 need prepayment approval.',
            total: '{{body.total}}',
          }),
        },
        {
          conditions: [{ source: 'query', key: 'dryRun', operator: 'eq', value: 'true' }],
          status: 200,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ok: true, dryRun: true, item: '{{body.item}}' }),
        },
      ],
    }),
    baseRoute({
      id: 'route_flaky',
      name: 'Flaky endpoint (scenario sequence)',
      method: 'GET',
      path: '/flaky',
      status: 200,
      body: JSON.stringify({ ok: true, attempt: 'recovered' }),
      responses: [
        {
          status: 500,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ error: 'upstream unavailable', attempt: 1 }),
        },
        {
          status: 500,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ error: 'upstream unavailable', attempt: 2 }),
        },
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ok: true, attempt: 3, message: 'recovered' }),
        },
      ],
    }),
    baseRoute({
      id: 'route_slow',
      name: 'Slow endpoint (latency)',
      method: 'GET',
      path: '/slow',
      status: 200,
      latencyMs: 800,
      jitterMs: 200,
      body: JSON.stringify({ ok: true, slow: true, respondedAt: '{{now}}' }),
    }),
    baseRoute({
      id: 'route_graphql_get_user',
      name: 'GraphQL GetUser',
      kind: 'graphql',
      method: 'POST',
      path: '/graphql',
      operationName: 'GetUser',
      status: 200,
      body: JSON.stringify({
        data: {
          user: {
            id: '{{body.variables.id}}',
            name: 'Ada Lovelace',
            email: 'ada@example.com',
          },
        },
      }),
    }),
    baseRoute({
      id: 'route_events',
      name: 'Server-sent events stream',
      kind: 'sse',
      method: 'GET',
      path: '/events',
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: '',
      events: [
        { event: 'connected', data: '{"message":"connected to MockHarbor"}', delayMs: 0 },
        { event: 'tick', data: '{"tick":1,"at":"{{now}}"}', delayMs: 250 },
        { event: 'tick', data: '{"tick":2,"at":"{{now}}"}', delayMs: 250 },
        { event: 'done', data: '{"message":"stream complete"}', delayMs: 250 },
      ],
    }),
  ];
}

function createDefaultState(seed) {
  const at = nowIso();
  const state = {
    projects: [
      {
        id: 'default',
        name: 'Default project',
        description: 'The default MockHarbor project.',
        createdAt: at,
        updatedAt: at,
      },
    ],
    routes: [],
    collections: [],
    webhookEndpoints: [],
    captures: [],
    journal: [],
    tokens: [],
    audit: [],
    assertions: [],
    counters: {},
  };

  if (seed) {
    state.routes = seededRoutes();
    state.collections = [
      {
        id: 'col_products',
        projectId: 'default',
        name: 'products',
        description: 'Sample product catalogue.',
        items: [
          { id: 1, name: 'Harbor Mug', category: 'kitchen', price: 12 },
          { id: 2, name: 'Anchor Notebook', category: 'stationery', price: 8 },
          { id: 3, name: 'Lighthouse Lamp', category: 'home', price: 49 },
          { id: 4, name: 'Sailcloth Tote', category: 'bags', price: 24 },
        ],
        createdAt: at,
        updatedAt: at,
      },
    ];
    state.webhookEndpoints = [
      {
        id: 'hook_payments',
        projectId: 'default',
        name: 'payments',
        description: 'Captures payment provider webhooks.',
        forwardTo: [],
        createdAt: at,
        updatedAt: at,
      },
    ];
  }

  return state;
}

function normalizeState(raw, seed) {
  const fallback = createDefaultState(false);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createDefaultState(seed);
  }
  const state = Object.assign({}, fallback, raw);
  for (const key of [
    'projects',
    'routes',
    'collections',
    'webhookEndpoints',
    'captures',
    'journal',
    'tokens',
    'audit',
    'assertions',
  ]) {
    if (!Array.isArray(state[key])) state[key] = [];
  }
  if (!state.counters || typeof state.counters !== 'object' || Array.isArray(state.counters)) {
    state.counters = {};
  }
  if (state.projects.length === 0) state.projects = fallback.projects;
  return state;
}

class Store {
  constructor(file, seed) {
    this.file = file || null;
    this.seed = Boolean(seed);
    this.state = createDefaultState(this.seed);
    this.load();
  }

  load() {
    if (!this.file) return this.state;
    try {
      if (fs.existsSync(this.file)) {
        const raw = fs.readFileSync(this.file, 'utf8');
        if (raw.trim()) {
          this.state = normalizeState(JSON.parse(raw), this.seed);
          return this.state;
        }
      }
    } catch {
      // A corrupt data file should not stop the harbor from opening:
      // fall back to a fresh state (seeded when requested).
      this.state = createDefaultState(this.seed);
      return this.state;
    }
    this.state = createDefaultState(this.seed);
    this.save();
    return this.state;
  }

  save() {
    if (!this.file) return false;
    const dir = path.dirname(path.resolve(this.file));
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, `${JSON.stringify(this.state, null, 2)}\n`, 'utf8');
    fs.renameSync(tmp, this.file);
    return true;
  }

  addAudit(action, detail) {
    const entry = {
      id: id('audit'),
      at: nowIso(),
      action: String(action || 'unknown'),
      detail: detail === undefined ? null : detail,
    };
    if (!Array.isArray(this.state.audit)) this.state.audit = [];
    this.state.audit.push(entry);
    if (this.state.audit.length > 500) {
      this.state.audit.splice(0, this.state.audit.length - 500);
    }
    return entry;
  }

  reset(seed) {
    this.state = createDefaultState(Boolean(seed));
    this.save();
    return this.state;
  }
}

module.exports = { Store, createDefaultState, normalizeState };
