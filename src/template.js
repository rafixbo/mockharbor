'use strict';

const crypto = require('node:crypto');
const { getPath } = require('./util');

function stringifyValue(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function headerLookup(headers, key) {
  if (!headers || typeof headers !== 'object') return undefined;
  const wanted = String(key).toLowerCase();
  for (const name of Object.keys(headers)) {
    if (name.toLowerCase() === wanted) return headers[name];
  }
  return undefined;
}

function resolveVariable(expr, ctx) {
  const name = expr.trim();
  if (!name) return '';

  if (name === 'random') return String(Math.floor(Math.random() * 1000000));
  if (name === 'uuid') return crypto.randomUUID();
  if (name === 'now') return new Date().toISOString();
  if (name === 'timestamp') return String(Date.now());
  if (name === 'body') return stringifyValue(ctx.body);

  const dot = name.indexOf('.');
  if (dot === -1) return '';

  const scope = name.slice(0, dot);
  const rest = name.slice(dot + 1);
  if (!rest) return '';

  switch (scope) {
    case 'param':
    case 'params':
      return stringifyValue(getPath(ctx.params || {}, rest));
    case 'query':
      return stringifyValue(getPath(ctx.query || {}, rest));
    case 'header':
    case 'headers':
      return stringifyValue(headerLookup(ctx.headers || {}, rest));
    case 'body':
      if (ctx.body === null || typeof ctx.body !== 'object') return '';
      return stringifyValue(getPath(ctx.body, rest));
    default:
      return '';
  }
}

function renderTemplate(str, ctx) {
  const context = ctx || {};
  return String(str === null || str === undefined ? '' : str).replace(
    /\{\{\s*([^{}]+?)\s*\}\}/g,
    (_match, expr) => resolveVariable(expr, context)
  );
}

function renderValue(value, ctx) {
  if (typeof value === 'string') return renderTemplate(value, ctx || {});
  if (Array.isArray(value)) return value.map((item) => renderValue(item, ctx || {}));
  if (value !== null && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = renderValue(item, ctx || {});
    }
    return out;
  }
  return value;
}

module.exports = { renderTemplate, renderValue };
