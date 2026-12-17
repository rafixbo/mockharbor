'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Store } = require('../src/store');
const { Engine } = require('../src/engine');

function setup(routes = [], opts = {}) {
  const store = new Store(null, false);
  store.state.routes = routes;
  store.state.collections = [{ id: 'c1', name: 'products', projectId: 'default', items: [
    { id: '1', name: 'Keyboard', price: 50, cat: 'gear' },
    { id: '2', name: 'Mouse', price: 25, cat: 'gear' },
    { id: '3', name: 'Notebook', price: 5, cat: 'paper' },
  ] }];
  return { store, engine: new Engine(store, opts) };
}
const route = (over = {}) => ({ id: 'r1', projectId: 'default', name: 'r', method: 'GET', path: '/users/:id', status: 200, headers: { 'content-type': 'application/json' }, body: { id: '{{param.id}}', q: '{{query.q}}' }, enabled: true, hits: 0, kind: 'http', ...over });
const req = (over = {}) => ({ method: 'GET', path: '/users/7', query: {}, headers: {}, body: null, ip: '127.0.0.1', ...over });

test('engine templated route', async () => { const { engine } = setup([route()]); const r = await engine.handle(req({ query: { q: 'x' } })); assert.equal(r.status, 200); assert.deepEqual(JSON.parse(r.body), { id: '7', q: 'x' }); });
test('engine 404 no match', async () => { const { engine } = setup([route()]); const r = await engine.handle(req({ path: '/nope' })); assert.equal(r.status, 404); assert.match(r.body, /no mock/); });
test('engine method mismatch 404', async () => { const { engine } = setup([route()]); assert.equal((await engine.handle(req({ method: 'POST' }))).status, 404); });
test('engine ANY method', async () => { const { engine } = setup([route({ method: 'ANY' })]); assert.equal((await engine.handle(req({ method: 'DELETE' }))).status, 200); });
test('engine disabled route skipped', async () => { const { engine } = setup([route({ enabled: false })]); assert.equal((await engine.handle(req())).status, 404); });
test('engine custom status+headers', async () => { const { engine } = setup([route({ status: 201, headers: { 'x-a': 'b' } })]); const r = await engine.handle(req()); assert.equal(r.status, 201); assert.equal(r.headers['x-a'], 'b'); });
test('engine string body template', async () => { const { engine } = setup([route({ body: 'user {{param.id}}' })]); assert.equal((await engine.handle(req())).body, 'user 7'); });
test('engine hits increment + journal', async () => { const { store, engine } = setup([route()]); await engine.handle(req()); assert.equal(store.state.routes[0].hits, 1); assert.equal(store.state.journal.length, 1); assert.equal(store.state.journal[0].status, 200); });
test('engine conditional response match', async () => { const { engine } = setup([route({ method: 'POST', path: '/orders', body: { ok: true }, conditionalResponses: [{ conditions: [{ source: 'body', key: 'total', operator: 'gt', value: 100 }], status: 402, body: { error: 'too big' } }] })]); const r = await engine.handle(req({ method: 'POST', path: '/orders', body: { total: 500 } })); assert.equal(r.status, 402); });
test('engine conditional fallthrough', async () => { const { engine } = setup([route({ method: 'POST', path: '/orders', body: { ok: true }, conditionalResponses: [{ conditions: [{ source: 'body', key: 'total', operator: 'gt', value: 100 }], status: 402, body: {} }] })]); const r = await engine.handle(req({ method: 'POST', path: '/orders', body: { total: 5 } })); assert.equal(r.status, 200); });
test('engine route conditions gate', async () => { const { engine } = setup([route({ conditions: [{ source: 'query', key: 'mode', operator: 'eq', value: 'fast' }] })]); assert.equal((await engine.handle(req())).status, 404); assert.equal((await engine.handle(req({ query: { mode: 'fast' } }))).status, 200); });
test('engine scenario sequence', async () => { const { engine } = setup([route({ path: '/flaky', responses: [{ status: 500, body: { e: 1 } }, { status: 500, body: { e: 2 } }, { status: 200, body: { ok: true } }] })]); const a = await engine.handle(req({ path: '/flaky' })); const b = await engine.handle(req({ path: '/flaky' })); const c = await engine.handle(req({ path: '/flaky' })); const d = await engine.handle(req({ path: '/flaky' })); assert.deepEqual([a.status, b.status, c.status, d.status], [500, 500, 200, 200]); });
test('engine latency reported', async () => { const { engine } = setup([route({ latencyMs: 300, jitterMs: 0 })]); assert.equal((await engine.handle(req())).delayMs, 300); });
test('engine jitter within range', async () => { const { engine } = setup([route({ latencyMs: 100, jitterMs: 50 })], { rng: () => 1 }); const d = (await engine.handle(req())).delayMs; assert.ok(d >= 100 && d <= 150); });
test('engine errorRate 1 always errors', async () => { const { engine } = setup([route({ errorRate: 1, errorStatus: 503 })], { rng: () => 0 }); assert.equal((await engine.handle(req())).status, 503); });
test('engine errorRate 0 never errors', async () => { const { engine } = setup([route({ errorRate: 0 })], { rng: () => 0 }); assert.equal((await engine.handle(req())).status, 200); });
test('engine dropRate drop flag', async () => { const { engine } = setup([route({ dropRate: 1 })], { rng: () => 0 }); assert.equal((await engine.handle(req())).drop, true); });
test('engine bearer auth reject', async () => { const { engine } = setup([route({ auth: { mode: 'bearer', token: 'sekret' } })]); assert.equal((await engine.handle(req())).status, 401); });
test('engine bearer auth accept', async () => { const { engine } = setup([route({ auth: { mode: 'bearer', token: 'sekret' } })]); assert.equal((await engine.handle(req({ headers: { authorization: 'Bearer sekret' } }))).status, 200); });
test('engine api-key auth', async () => { const { engine } = setup([route({ auth: { mode: 'api-key', key: 'k1', header: 'x-api-key' } })]); assert.equal((await engine.handle(req({ headers: { 'x-api-key': 'k1' } }))).status, 200); assert.equal((await engine.handle(req({ headers: { 'x-api-key': 'no' } }))).status, 401); });
test('engine basic auth', async () => { const { engine } = setup([route({ auth: { mode: 'basic', username: 'u', password: 'p' } })]); const h = { authorization: 'Basic ' + Buffer.from('u:p').toString('base64') }; assert.equal((await engine.handle(req({ headers: h }))).status, 200); });
test('engine rate limit 429', async () => { const { engine } = setup([route({ rateLimit: { max: 2, windowMs: 60000 } })]); await engine.handle(req()); await engine.handle(req()); assert.equal((await engine.handle(req())).status, 429); });
test('engine graphql by operation', async () => { const { engine } = setup([route({ kind: 'graphql', method: 'POST', path: '/graphql', operationName: 'GetUser', body: { data: { user: { id: '{{body.variables.id}}' } } } })]); const r = await engine.handle(req({ method: 'POST', path: '/graphql', body: { operationName: 'GetUser', variables: { id: '9' } } })); assert.equal(r.status, 200); assert.match(r.body, /"9"/); });
test('engine sse events', async () => { const { engine } = setup([route({ kind: 'sse', path: '/events', events: [{ event: 'tick', data: { n: 1 } }, { event: 'tick', data: { n: 2 } }] })]); const r = await engine.handle(req({ path: '/events' })); assert.equal(r.status, 200); assert.equal(r.sseEvents.length, 2); });
test('engine wildcard route', async () => { const { engine } = setup([route({ path: '/files/*', body: { p: '{{param.*}}' } })]); const r = await engine.handle(req({ path: '/files/a/b' })); assert.match(r.body, /a\/b/); });

test('collection list', async () => { const { engine } = setup(); const r = await engine.handle(req({ path: '/collections/products' })); assert.equal(JSON.parse(r.body).length, 3); });
test('collection filter', async () => { const { engine } = setup(); const r = await engine.handle(req({ path: '/collections/products', query: { cat: 'gear' } })); assert.equal(JSON.parse(r.body).length, 2); });
test('collection limit+sort', async () => { const { engine } = setup(); const r = await engine.handle(req({ path: '/collections/products', query: { _sort: '-price', _limit: '1' } })); assert.equal(JSON.parse(r.body)[0].name, 'Keyboard'); });
test('collection get one + 404', async () => { const { engine } = setup(); assert.equal((await engine.handle(req({ path: '/collections/products/2' }))).status, 200); assert.equal((await engine.handle(req({ path: '/collections/products/99' }))).status, 404); });
test('collection create assigns id', async () => { const { engine } = setup(); const r = await engine.handle(req({ method: 'POST', path: '/collections/products', body: { name: 'Desk' } })); assert.equal(r.status, 201); assert.ok(JSON.parse(r.body).id); });
test('collection patch merges', async () => { const { engine } = setup(); const r = await engine.handle(req({ method: 'PATCH', path: '/collections/products/1', body: { price: 45 } })); const o = JSON.parse(r.body); assert.equal(o.price, 45); assert.equal(o.name, 'Keyboard'); });
test('collection put replaces', async () => { const { engine } = setup(); const r = await engine.handle(req({ method: 'PUT', path: '/collections/products/1', body: { name: 'New' } })); assert.equal(JSON.parse(r.body).name, 'New'); });
test('collection delete', async () => { const { engine } = setup(); await engine.handle(req({ method: 'DELETE', path: '/collections/products/1' })); assert.equal((await engine.handle(req({ path: '/collections/products/1' }))).status, 404); });
test('collection unknown 404', async () => { const { engine } = setup(); assert.equal((await engine.handle(req({ path: '/collections/nope' }))).status, 404); });

test('webhook capture stored', async () => { const { store, engine } = setup(); const r = await engine.handle(req({ method: 'POST', path: '/hook/payments', body: { event: 'paid' } })); assert.equal(r.status, 200); assert.equal(store.state.captures.length, 1); assert.equal(store.state.captures[0].endpoint, 'payments'); });
test('webhook forwarding called', async () => { const calls = []; const { store, engine } = setup([], { fetchFn: async (url) => { calls.push(url); return { status: 200 }; } }); store.state.webhookEndpoints = [{ id: 'w1', name: 'payments', forwardTo: ['http://example.test/hook'] }]; await engine.handle(req({ method: 'POST', path: '/hook/payments', body: {} })); await new Promise((r) => setImmediate(r)); assert.deepEqual(calls, ['http://example.test/hook']); });
test('journal capped entries have ids', async () => { const { store, engine } = setup([route()]); await engine.handle(req()); assert.ok(store.state.journal[0].id); assert.ok(store.state.journal[0].at); });
