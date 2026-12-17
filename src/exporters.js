'use strict';

function headerList(headers) {
  if (!headers || typeof headers !== 'object') return [];
  return Object.entries(headers).map(([name, value]) => ({
    name,
    value: String(value),
  }));
}

function queryList(query) {
  if (!query || typeof query !== 'object') return [];
  return Object.entries(query).map(([name, value]) => ({
    name,
    value: String(value),
  }));
}

function bodyText(body) {
  if (body === null || body === undefined) return '';
  if (typeof body === 'string') return body;
  return JSON.stringify(body);
}

function toHar(journal) {
  const entries = (Array.isArray(journal) ? journal : []).map((entry) => {
    const item = entry || {};
    const text = bodyText(item.body);
    const request = {
      method: String(item.method || 'GET').toUpperCase(),
      url: String(item.path || '/'),
      httpVersion: 'HTTP/1.1',
      cookies: [],
      headers: headerList(item.headers),
      queryString: queryList(item.query),
      headersSize: -1,
      bodySize: text ? Buffer.byteLength(text) : 0,
    };
    if (text) {
      request.postData = { mimeType: 'application/json', text };
    }
    return {
      startedDateTime: item.at || new Date().toISOString(),
      time: 0,
      request,
      response: {
        status: Number(item.status) || 0,
        statusText: '',
        httpVersion: 'HTTP/1.1',
        cookies: [],
        headers: [],
        content: { size: 0, mimeType: 'application/json', text: '' },
        redirectURL: '',
        headersSize: -1,
        bodySize: 0,
      },
      cache: {},
      timings: { send: 0, wait: 0, receive: 0 },
    };
  });

  return {
    log: {
      version: '1.2',
      creator: { name: 'MockHarbor', version: '1.0.0' },
      entries,
    },
  };
}

function toPostman(routes, name) {
  const items = (Array.isArray(routes) ? routes : []).map((route) => {
    const item = route || {};
    const path = String(item.path || '/').startsWith('/')
      ? String(item.path || '/')
      : `/${item.path}`;
    const segments = path.split('/').filter((part) => part.length > 0);
    const variables = segments
      .filter((segment) => segment.startsWith(':'))
      .map((segment) => ({ key: segment.slice(1), value: '' }));

    const request = {
      method: String(item.method || 'GET').toUpperCase(),
      header: headerList(item.headers).map((header) => ({
        key: header.name,
        value: header.value,
      })),
      url: {
        raw: `{{baseUrl}}${path}`,
        host: ['{{baseUrl}}'],
        path: segments,
      },
    };
    if (variables.length > 0) request.url.variable = variables;

    const rawBody = bodyText(item.body);
    if (rawBody && request.method !== 'GET' && request.method !== 'HEAD') {
      request.body = {
        mode: 'raw',
        raw: rawBody,
        options: { raw: { language: 'json' } },
      };
    }

    return {
      name: item.name || `${request.method} ${path}`,
      request,
      response: [],
    };
  });

  return {
    info: {
      name: name || 'MockHarbor',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    variable: [{ key: 'baseUrl', value: 'http://127.0.0.1:4340/mock' }],
    item: items,
  };
}

module.exports = { toHar, toPostman };
