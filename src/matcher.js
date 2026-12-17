'use strict';

const { getPath } = require('./util');

function segments(path) {
  const clean = String(path || '/').split('?')[0];
  return clean.split('/').filter((part) => part.length > 0);
}

function matchPath(pattern, path) {
  const patternParts = segments(pattern);
  const pathParts = segments(path);
  const params = {};

  for (let i = 0; i < patternParts.length; i += 1) {
    const expected = patternParts[i];
    if (expected === '*') {
      params['*'] = pathParts.slice(i).map(decodeSafe).join('/');
      return params;
    }
    if (i >= pathParts.length) return null;
    const actual = decodeSafe(pathParts[i]);
    if (expected.startsWith(':')) {
      const name = expected.slice(1);
      if (!name) return null;
      params[name] = actual;
    } else if (expected !== actual) {
      return null;
    }
  }

  if (pathParts.length !== patternParts.length) return null;
  return params;
}

function decodeSafe(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function conditionActual(cond, req) {
  const request = req || {};
  const key = cond.key;
  switch (cond.source) {
    case 'query':
      return getPath(request.query || {}, key);
    case 'header': {
      const headers = request.headers || {};
      const wanted = String(key || '').toLowerCase();
      for (const name of Object.keys(headers)) {
        if (name.toLowerCase() === wanted) return headers[name];
      }
      return undefined;
    }
    case 'body':
      if (request.body === null || typeof request.body !== 'object') return undefined;
      return getPath(request.body, key);
    default:
      return undefined;
  }
}

function looseEqual(actual, expected) {
  if (actual === expected) return true;
  if (actual === null || actual === undefined || expected === null || expected === undefined) {
    return false;
  }
  if (typeof actual === 'object' || typeof expected === 'object') {
    return JSON.stringify(actual) === JSON.stringify(expected);
  }
  return String(actual) === String(expected);
}

function matchCondition(cond, req) {
  if (!cond || typeof cond !== 'object') return false;
  const actual = conditionActual(cond, req);
  const expected = cond.value;

  switch (cond.operator || 'eq') {
    case 'eq':
      return looseEqual(actual, expected);
    case 'neq':
      return !looseEqual(actual, expected);
    case 'contains':
      if (Array.isArray(actual)) return actual.some((item) => looseEqual(item, expected));
      if (actual === null || actual === undefined) return false;
      return String(actual).includes(String(expected));
    case 'exists': {
      const exists = actual !== undefined && actual !== null;
      if (expected === undefined) return exists;
      return exists === Boolean(expected);
    }
    case 'gt': {
      const left = Number(actual);
      const right = Number(expected);
      if (!Number.isNaN(left) && !Number.isNaN(right)) return left > right;
      return String(actual) > String(expected);
    }
    case 'lt': {
      const left = Number(actual);
      const right = Number(expected);
      if (!Number.isNaN(left) && !Number.isNaN(right)) return left < right;
      return String(actual) < String(expected);
    }
    default:
      return false;
  }
}

function matchConditions(conds, req) {
  if (!Array.isArray(conds) || conds.length === 0) return true;
  return conds.every((cond) => matchCondition(cond, req));
}

module.exports = { matchPath, matchCondition, matchConditions };
