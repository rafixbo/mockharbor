'use strict';

const crypto = require('node:crypto');

function id(prefix) {
  const base = crypto.randomBytes(8).toString('hex');
  return prefix ? `${prefix}_${base}` : base;
}

function nowIso() {
  return new Date().toISOString();
}

function clone(value) {
  if (value === undefined) return undefined;
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      // Fall through to JSON cloning for non-cloneable values.
    }
  }
  return JSON.parse(JSON.stringify(value));
}

function getPath(obj, dotPath) {
  if (obj === null || obj === undefined) return undefined;
  if (!dotPath) return obj;
  const parts = String(dotPath).split('.').filter((part) => part.length > 0);
  let current = obj;
  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    current = current[part];
  }
  return current;
}

function sha256(str) {
  return crypto.createHash('sha256').update(String(str), 'utf8').digest('hex');
}

module.exports = { id, nowIso, clone, getPath, sha256 };
