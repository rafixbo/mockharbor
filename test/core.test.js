'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { renderTemplate, renderValue } = require('../src/template');
const { matchPath, matchCondition, matchConditions } = require('../src/matcher');
const { importOpenApi } = require('../src/openapi');
const { toHar, toPostman } = require('../src/exporters');
const { createToken, verifyToken, roleCan } = require('../src/auth');
const { runAssertions } = require('../src/assertions');
const { createDefaultState, Store } = require('../src/store');

const ctx = { params: { id: '42' }, query: { q: 'hi' }, headers: { 'x-tenant': 'acme' }, body: { user: { name: 'Rafi' }, total: 9 } };

test('template param', () => assert.equal(renderTemplate('u{{param.id}}', ctx), 'u42'));
test('template params alias', () => assert.equal(renderTemplate('{{params.id}}', ctx), '42'));
test('template query', () => assert.equal(renderTemplate('{{query.q}}', ctx), 'hi'));
test('template header case-insensitive', () => assert.equal(renderTemplate('{{header.X-Tenant}}', ctx), 'acme'));
test('template body nested', () => assert.equal(renderTemplate('{{body.user.name}}', ctx), 'Rafi'));
test('template body number', () => assert.equal(renderTemplate('{{body.total}}', ctx), '9'));
test('template unknown empty', () => assert.equal(renderTemplate('[{{body.nope}}]', ctx), '[]'));
test('template uuid shape', () => assert.match(renderTemplate('{{uuid}}', ctx), /^[0-9a-f-]{36}$/));
test('template random numeric', () => assert.match(renderTemplate('{{random}}', ctx), /^\d+$/));
test('template now iso', () => assert.match(renderTemplate('{{now}}', ctx), /^\d{4}-\d{2}-\d{2}T/));
test('template timestamp numeric', () => assert.match(renderTemplate('{{timestamp}}', ctx), /^\d{10,}$/));
test('renderValue deep object', () => assert.deepEqual(renderValue({ a: '{{param.id}}', b: [1, '{{query.q}}'] }, ctx), { a: '42', b: [1, 'hi'] }));
test('renderValue keeps numbers', () => assert.deepEqual(renderValue({ n: 3 }, ctx), { n: 3 }));

test('matchPath exact', () => assert.deepEqual(matchPath('/users', '/users'), {}));
test('matchPath param', () => assert.deepEqual(matchPath('/users/:id', '/users/7'), { id: '7' }));
test('matchPath multi param', () => assert.deepEqual(matchPath('/a/:x/b/:y', '/a/1/b/2'), { x: '1', y: '2' }));
test('matchPath wildcard', () => assert.deepEqual(matchPath('/files/*', '/files/a/b.txt'), { '*': 'a/b.txt' }));
test('matchPath mismatch null', () => assert.equal(matchPath('/users/:id', '/posts/7'), null));
test('matchPath length mismatch', () => assert.equal(matchPath('/users/:id', '/users'), null));
test('matchPath trailing slash', () => assert.deepEqual(matchPath('/users/', '/users'), {}));
test('matchPath decodes uri', () => assert.deepEqual(matchPath('/u/:name', '/u/a%20b'), { name: 'a b' }));

const req = { query: { mode: 'fast', n: '5' }, headers: { 'x-key': 'abc' }, body: { total: 120, tag: 'vip-customer' } };
test('cond eq query', () => assert.equal(matchCondition({ source: 'query', key: 'mode', operator: 'eq', value: 'fast' }, req), true));
test('cond neq', () => assert.equal(matchCondition({ source: 'query', key: 'mode', operator: 'neq', value: 'slow' }, req), true));
test('cond contains body', () => assert.equal(matchCondition({ source: 'body', key: 'tag', operator: 'contains', value: 'vip' }, req), true));
test('cond exists header', () => assert.equal(matchCondition({ source: 'header', key: 'X-Key', operator: 'exists' }, req), true));
test('cond gt body', () => assert.equal(matchCondition({ source: 'body', key: 'total', operator: 'gt', value: 100 }, req), true));
test('cond lt false', () => assert.equal(matchCondition({ source: 'body', key: 'total', operator: 'lt', value: 100 }, req), false));
test('cond missing eq false', () => assert.equal(matchCondition({ source: 'query', key: 'zz', operator: 'eq', value: 'x' }, req), false));
test('matchConditions all', () => assert.equal(matchConditions([{ source: 'query', key: 'mode', operator: 'eq', value: 'fast' }, { source: 'body', key: 'total', operator: 'gt', value: 10 }], req), true));
test('matchConditions empty true', () => assert.equal(matchConditions([], req), true));

const spec = { openapi: '3.0.0', info: { title: 'Shop', version: '1' }, paths: {
  '/users/{id}': { get: { operationId: 'getUser', responses: { '200': { description: 'ok', content: { 'application/json': { example: { id: 1, name: 'A' } } } } } } },
  '/orders': { post: { summary: 'Create order', responses: { '201': { description: 'made', content: { 'application/json': { schema: { type: 'object', properties: { id: { type: 'integer' }, ok: { type: 'boolean' }, items: { type: 'array', items: { type: 'string' } } } } } } } } } },
} };
test('openapi imports routes', () => assert.equal(importOpenApi(spec).length, 2));
test('openapi converts path params', () => assert.equal(importOpenApi(spec)[0].path, '/users/:id'));
test('openapi uses example body', () => assert.match(JSON.stringify(importOpenApi(spec)[0].body), /"name":"A"|"name": "A"/));
test('openapi status from response', () => assert.equal(importOpenApi(spec)[1].status, 201));
test('openapi schema example types', () => { const b = importOpenApi(spec)[1].body; const o = typeof b === 'string' ? JSON.parse(b) : b; assert.equal(typeof o.id, 'number'); assert.equal(typeof o.ok, 'boolean'); assert.ok(Array.isArray(o.items)); });
test('openapi invalid throws', () => assert.throws(() => importOpenApi({})));
test('openapi method uppercase', () => assert.equal(importOpenApi(spec)[1].method, 'POST'));

test('har export shape', () => { const h = toHar([{ id: '1', at: new Date().toISOString(), method: 'GET', path: '/users/1', query: {}, headers: {}, body: null, status: 200 }]); assert.equal(h.log.version, '1.2'); assert.equal(h.log.entries.length, 1); assert.equal(h.log.entries[0].response.status, 200); });
test('har empty', () => assert.equal(toHar([]).log.entries.length, 0));
test('postman export shape', () => { const p = toPostman([{ name: 'Get user', method: 'GET', path: '/users/:id' }], 'Shop'); assert.match(p.info.schema, /postman/); assert.equal(p.item.length, 1); assert.match(JSON.stringify(p.item[0]), /baseUrl/); });

test('token create+verify', () => { const { record, token } = createToken('ci', 'editor'); assert.match(token, /^mh_/); assert.equal(verifyToken([record], token).name, 'ci'); });
test('token wrong rejected', () => { const { record } = createToken('ci', 'viewer'); assert.equal(verifyToken([record], 'mh_wrong'), null); });
test('token hash not plaintext', () => { const { record, token } = createToken('ci', 'admin'); assert.notEqual(record.hash, token); assert.ok(!JSON.stringify(record).includes(token)); });
test('roleCan viewer read only', () => { assert.equal(roleCan('viewer', 'viewer'), true); assert.equal(roleCan('viewer', 'editor'), false); });
test('roleCan admin all', () => { assert.equal(roleCan('admin', 'editor'), true); assert.equal(roleCan('admin', 'admin'), true); });
test('roleCan editor not admin', () => assert.equal(roleCan('editor', 'admin'), false));

test('assertions pass with fake fetch', async () => {
  const fetchFn = async () => ({ status: 200, text: async () => JSON.stringify({ ok: true, id: 5 }) });
  const r = await runAssertions([{ name: 'health', method: 'GET', path: '/x', expectStatus: 200, expectJson: { path: 'id', value: 5 } }], { baseUrl: 'http://t', fetchFn });
  assert.equal(r.passed, 1); assert.equal(r.failed, 0);
});
test('assertions fail status', async () => {
  const fetchFn = async () => ({ status: 500, text: async () => 'err' });
  const r = await runAssertions([{ name: 'x', path: '/x', expectStatus: 200 }], { baseUrl: 'http://t', fetchFn });
  assert.equal(r.failed, 1); assert.ok(r.results[0].failures.length > 0);
});
test('assertions body contains', async () => {
  const fetchFn = async () => ({ status: 200, text: async () => 'hello harbor' });
  const r = await runAssertions([{ name: 'x', path: '/x', expectBodyContains: 'harbor' }], { baseUrl: 'http://t', fetchFn });
  assert.equal(r.passed, 1);
});
test('assertions network error captured', async () => {
  const fetchFn = async () => { throw new Error('down'); };
  const r = await runAssertions([{ name: 'x', path: '/x', expectStatus: 200 }], { baseUrl: 'http://t', fetchFn });
  assert.equal(r.failed, 1);
});

test('default state seeded has routes+collection', () => { const s = createDefaultState(true); assert.ok(s.routes.length >= 5); assert.ok(s.collections.length >= 1); assert.ok(s.projects.length >= 1); });
test('default state unseeded empty routes', () => assert.equal(createDefaultState(false).routes.length, 0));
test('store audit appends', () => { const st = new Store(null, true); st.addAudit('test.action', 'detail'); assert.equal(st.state.audit[st.state.audit.length - 1].action, 'test.action'); });
test('store reset reseeds', () => { const st = new Store(null, false); st.reset(true); assert.ok(st.state.routes.length >= 5); });
