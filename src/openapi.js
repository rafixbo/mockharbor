'use strict';

const { id, nowIso } = require('./util');

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];

function resolveRef(schema, spec, seen) {
  if (!schema || typeof schema !== 'object') return schema;
  if (typeof schema.$ref !== 'string') return schema;
  const ref = schema.$ref;
  if (!ref.startsWith('#/')) return {};
  if (seen && seen.has(ref)) return {};
  const nextSeen = new Set(seen || []);
  nextSeen.add(ref);
  let current = spec;
  for (const part of ref.slice(2).split('/')) {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    if (current === null || typeof current !== 'object') return {};
    current = current[key];
  }
  return resolveRef(current || {}, spec, nextSeen);
}

function schemaExample(schema, spec, seen) {
  const resolved = resolveRef(schema, spec || {}, seen);
  if (!resolved || typeof resolved !== 'object') return null;
  if (resolved.example !== undefined) return resolved.example;
  if (resolved.default !== undefined) return resolved.default;
  if (Array.isArray(resolved.enum) && resolved.enum.length > 0) return resolved.enum[0];

  if (Array.isArray(resolved.allOf) && resolved.allOf.length > 0) {
    const merged = {};
    for (const part of resolved.allOf) {
      const value = schemaExample(part, spec, seen);
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        Object.assign(merged, value);
      }
    }
    return merged;
  }
  if (Array.isArray(resolved.oneOf) && resolved.oneOf.length > 0) {
    return schemaExample(resolved.oneOf[0], spec, seen);
  }
  if (Array.isArray(resolved.anyOf) && resolved.anyOf.length > 0) {
    return schemaExample(resolved.anyOf[0], spec, seen);
  }

  let type = resolved.type;
  if (Array.isArray(type)) type = type.find((item) => item !== 'null') || type[0];
  if (!type && resolved.properties) type = 'object';
  if (!type && resolved.items) type = 'array';

  switch (type) {
    case 'object': {
      const out = {};
      const properties = resolved.properties || {};
      for (const [key, propertySchema] of Object.entries(properties)) {
        out[key] = schemaExample(propertySchema, spec, seen);
      }
      return out;
    }
    case 'array':
      return [schemaExample(resolved.items || {}, spec, seen)];
    case 'string':
      if (resolved.format === 'date-time') return new Date().toISOString();
      if (resolved.format === 'date') return new Date().toISOString().slice(0, 10);
      if (resolved.format === 'email') return 'user@example.com';
      if (resolved.format === 'uuid') return '00000000-0000-4000-8000-000000000000';
      if (resolved.format === 'uri' || resolved.format === 'url') return 'https://example.com';
      return 'string';
    case 'number':
      return 1.5;
    case 'integer':
      return 1;
    case 'boolean':
      return true;
    case 'null':
      return null;
    default:
      return {};
  }
}

function responseExample(response, spec) {
  if (!response || typeof response !== 'object') return undefined;
  const resolved = resolveRef(response, spec, new Set());
  const content = resolved.content || {};
  const media =
    content['application/json'] ||
    Object.values(content).find(
      (item) => item && typeof item === 'object' && (item.example !== undefined || item.schema)
    );
  if (!media) return undefined;
  if (media.example !== undefined) return media.example;
  if (media.examples && typeof media.examples === 'object') {
    const first = Object.values(media.examples)[0];
    if (first && first.value !== undefined) return first.value;
  }
  if (media.schema) return schemaExample(media.schema, spec, new Set());
  return undefined;
}

function importOpenApi(spec, projectId) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw new Error('invalid OpenAPI spec: expected an object with a paths field');
  }
  if (!spec.paths || typeof spec.paths !== 'object' || Array.isArray(spec.paths)) {
    throw new Error('invalid OpenAPI spec: missing paths object');
  }

  const routes = [];
  const at = nowIso();

  for (const [rawPath, pathItem] of Object.entries(spec.paths)) {
    if (!pathItem || typeof pathItem !== 'object') continue;
    const convertedPath = String(rawPath).replace(/\{([^}/]+)\}/g, ':$1');
    const pathWithSlash = convertedPath.startsWith('/') ? convertedPath : `/${convertedPath}`;

    for (const method of METHODS) {
      const operation = pathItem[method];
      if (!operation || typeof operation !== 'object') continue;

      const responses =
        operation.responses && typeof operation.responses === 'object'
          ? operation.responses
          : {};
      const successKeys = Object.keys(responses)
        .filter((key) => /^2\d\d$/.test(key))
        .sort();
      const statusKey = successKeys[0] || null;
      const status = statusKey ? parseInt(statusKey, 10) : 200;
      const example = statusKey ? responseExample(responses[statusKey], spec) : undefined;
      const body =
        example === undefined
          ? { ok: true }
          : example !== null && typeof example === 'object'
            ? JSON.parse(JSON.stringify(example))
            : example;

      routes.push({
        id: id('route'),
        projectId: projectId || 'default',
        name:
          operation.operationId ||
          operation.summary ||
          `${method.toUpperCase()} ${pathWithSlash}`,
        description: operation.description || operation.summary || '',
        kind: 'http',
        method: method.toUpperCase(),
        path: pathWithSlash,
        enabled: true,
        status,
        headers: { 'content-type': 'application/json' },
        body,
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
      });
    }
  }

  return routes;
}

module.exports = { importOpenApi, schemaExample };
