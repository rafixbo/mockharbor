'use strict';

const crypto = require('node:crypto');
const { id, nowIso, sha256 } = require('./util');

const ROLE_RANK = { viewer: 1, editor: 2, admin: 3 };

function createToken(name, role) {
  const safeRole = ROLE_RANK[role] ? role : 'viewer';
  const token = `mh_${crypto.randomBytes(24).toString('hex')}`;
  const record = {
    id: id('tok'),
    name: name || 'Untitled token',
    role: safeRole,
    hash: sha256(token),
    createdAt: nowIso(),
    lastUsedAt: null,
  };
  return { record, token };
}

function verifyToken(tokens, plaintext) {
  if (!Array.isArray(tokens) || !plaintext) return null;
  const candidate = Buffer.from(sha256(plaintext), 'utf8');
  for (const record of tokens) {
    if (!record || !record.hash) continue;
    const stored = Buffer.from(String(record.hash), 'utf8');
    if (stored.length !== candidate.length) continue;
    if (crypto.timingSafeEqual(stored, candidate)) {
      record.lastUsedAt = nowIso();
      return record;
    }
  }
  return null;
}

function roleCan(role, level) {
  const have = ROLE_RANK[role] || 0;
  const need = ROLE_RANK[level] || 0;
  if (!have || !need) return false;
  return have >= need;
}

module.exports = { createToken, verifyToken, roleCan };
