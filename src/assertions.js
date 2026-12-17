'use strict';

const { getPath } = require('./util');

function joinUrl(baseUrl, path) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  const suffix = String(path || '/');
  if (!base) return suffix;
  return suffix.startsWith('/') ? `${base}${suffix}` : `${base}/${suffix}`;
}

function deepEqual(left, right) {
  if (left === right) return true;
  if (
    left === null ||
    right === null ||
    left === undefined ||
    right === undefined ||
    typeof left !== 'object' ||
    typeof right !== 'object'
  ) {
    if (
      left !== null &&
      right !== null &&
      left !== undefined &&
      right !== undefined &&
      typeof left !== 'object' &&
      typeof right !== 'object'
    ) {
      return String(left) === String(right);
    }
    return false;
  }
  return JSON.stringify(left) === JSON.stringify(right);
}

async function runOne(check, baseUrl, fetchFn) {
  const item = check || {};
  const name = item.name || `${String(item.method || 'GET').toUpperCase()} ${item.path || item.url || '/'}`;
  const failures = [];
  const started = Date.now();
  let status = 0;
  let text = '';

  try {
    const url = item.url || joinUrl(baseUrl, item.path || '/');
    const method = String(item.method || 'GET').toUpperCase();
    const headers = Object.assign({}, item.headers || {});
    let body;
    if (item.body !== undefined && method !== 'GET' && method !== 'HEAD') {
      if (typeof item.body === 'string') {
        body = item.body;
      } else {
        body = JSON.stringify(item.body);
        const hasContentType = Object.keys(headers).some(
          (key) => key.toLowerCase() === 'content-type'
        );
        if (!hasContentType) headers['content-type'] = 'application/json';
      }
    }

    const response = await fetchFn(url, { method, headers, body });
    status = Number(response && response.status) || 0;
    if (response && typeof response.text === 'function') {
      text = await response.text();
    } else if (response && typeof response.body === 'string') {
      text = response.body;
    } else if (response && response.body !== undefined) {
      text = JSON.stringify(response.body);
    }
  } catch (error) {
    failures.push(`request failed: ${error && error.message ? error.message : String(error)}`);
  }

  const ms = Date.now() - started;

  if (item.expectStatus !== undefined && status !== Number(item.expectStatus)) {
    failures.push(`expected status ${item.expectStatus}, got ${status || 'no response'}`);
  }

  if (item.expectBodyContains !== undefined) {
    const needles = Array.isArray(item.expectBodyContains)
      ? item.expectBodyContains
      : [item.expectBodyContains];
    for (const needle of needles) {
      if (!text.includes(String(needle))) {
        failures.push(`expected body to contain ${JSON.stringify(String(needle))}`);
      }
    }
  }

  if (item.expectJson !== undefined) {
    const expectation = item.expectJson || {};
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      failures.push('expected a JSON body, but the response was not valid JSON');
    }
    if (parsed !== undefined) {
      if (expectation.path !== undefined) {
        const expected = expectation.value !== undefined ? expectation.value : expectation.equals;
        const actual = getPath(parsed, expectation.path);
        if (!deepEqual(actual, expected)) {
          failures.push(
            `expected json ${expectation.path} to equal ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
          );
        }
      } else {
        for (const [path, expected] of Object.entries(expectation)) {
          const actual = getPath(parsed, path);
          if (!deepEqual(actual, expected)) {
            failures.push(
              `expected json ${path} to equal ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
            );
          }
        }
      }
    }
  }

  if (item.maxMs !== undefined && ms > Number(item.maxMs)) {
    failures.push(`expected response within ${item.maxMs}ms, took ${ms}ms`);
  }

  return { name, ok: failures.length === 0, status, ms, failures };
}

async function runAssertions(checks, options) {
  const opts = options || {};
  const baseUrl = opts.baseUrl || '';
  const fetchFn = typeof opts.fetchFn === 'function' ? opts.fetchFn : globalThis.fetch;
  const list = Array.isArray(checks) ? checks : [];
  const results = [];
  for (const check of list) {
    results.push(await runOne(check, baseUrl, fetchFn));
  }
  const passed = results.filter((result) => result.ok).length;
  return {
    passed,
    failed: results.length - passed,
    total: results.length,
    results,
  };
}

module.exports = { runAssertions };
