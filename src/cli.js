#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { Store } = require('./store');
const { createServer } = require('./server');
const { importOpenApi } = require('./openapi');
const { runAssertions } = require('./assertions');
const { toHar, toPostman } = require('./exporters');
const { id, nowIso } = require('./util');

const USAGE = `MockHarbor - a local mock API harbor

Usage:
  mockharbor serve [--port N] [--host HOST] [--seed]
  mockharbor seed
  mockharbor routes list
  mockharbor routes add --method GET --path /x --status 200 --body '{}' [--name NAME]
  mockharbor import openapi <file>
  mockharbor assert <file.json> [--base URL]
  mockharbor export postman|har [--out file]
  mockharbor --help

Environment:
  PORT                  Port to listen on (default 4340)
  HOST                  Host to bind (default 0.0.0.0)
  MOCKHARBOR_DATA       Data file (default ./data/mockharbor.json)
  MOCKHARBOR_SEED=1     Seed sample data on first run
  MOCKHARBOR_ADMIN_TOKEN  Optional admin token for the API
`;

function dataFile() {
  return (
    process.env.MOCKHARBOR_DATA || path.join(process.cwd(), 'data', 'mockharbor.json')
  );
}

function parseFlags(args) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else if (i + 1 < args.length && !args[i + 1].startsWith('--')) {
        flags[arg.slice(2)] = args[i + 1];
        i += 1;
      } else {
        flags[arg.slice(2)] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { flags, positional };
}

function loadStore(seed) {
  return new Store(dataFile(), Boolean(seed));
}

async function main(argv) {
  const args = argv.slice(2);
  const command = args[0];

  if (!command || command === '--help' || command === '-h' || command === 'help') {
    console.log(USAGE);
    return;
  }

  if (command === 'serve') {
    const { flags } = parseFlags(args.slice(1));
    const port = Number(flags.port || process.env.PORT) || 4340;
    const host = String(flags.host || process.env.HOST || '0.0.0.0');
    const seed = Boolean(flags.seed) || process.env.MOCKHARBOR_SEED === '1';
    const store = loadStore(seed);
    const server = createServer({ store });
    await new Promise((resolve) => {
      server.listen(port, host, () => {
        console.log(`MockHarbor listening on http://${host}:${port}`);
        console.log(`Mock base URL: http://127.0.0.1:${port}/mock`);
        resolve();
      });
    });
    return;
  }

  if (command === 'seed') {
    const store = loadStore(false);
    store.reset(true);
    console.log(
      `Seeded MockHarbor data at ${dataFile()}: ${store.state.routes.length} routes, ` +
        `${store.state.collections.length} collections, ` +
        `${store.state.webhookEndpoints.length} webhook endpoints.`
    );
    return;
  }

  if (command === 'routes') {
    const sub = args[1];
    const store = loadStore(false);
    if (sub === 'list') {
      if (store.state.routes.length === 0) {
        console.log('No routes yet. Run "mockharbor seed" or add one with "mockharbor routes add".');
        return;
      }
      for (const route of store.state.routes) {
        const state = route.enabled === false ? 'disabled' : 'enabled';
        console.log(
          `${String(route.method || 'GET').padEnd(6)} ${String(route.path || '/').padEnd(24)} ` +
            `-> ${route.status || 200}  [${route.kind || 'http'}] ${route.name || ''} (${route.id}, ${state})`
        );
      }
      return;
    }
    if (sub === 'add') {
      const { flags } = parseFlags(args.slice(2));
      const routePath = String(flags.path || '/');
      const route = {
        id: id('route'),
        projectId: String(flags.project || 'default'),
        name: String(flags.name || 'Untitled route'),
        kind: String(flags.kind || 'http'),
        method: String(flags.method || 'GET').toUpperCase(),
        path: routePath.startsWith('/') ? routePath : `/${routePath}`,
        enabled: true,
        status: Number(flags.status) || 200,
        headers: { 'content-type': 'application/json' },
        body: flags.body === undefined ? '{}' : String(flags.body),
        conditions: [],
        conditionalResponses: [],
        responses: [],
        latencyMs: Number(flags.latency) || 0,
        jitterMs: 0,
        errorRate: 0,
        errorStatus: 500,
        dropRate: 0,
        auth: { mode: 'none' },
        rateLimit: null,
        hits: 0,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      store.state.routes.push(route);
      store.addAudit('cli routes add', { routeId: route.id });
      store.save();
      console.log(`Added route ${route.method} ${route.path} (${route.id})`);
      return;
    }
    console.error('Usage: mockharbor routes list | mockharbor routes add --method GET --path /x');
    process.exitCode = 1;
    return;
  }

  if (command === 'import') {
    if (args[1] !== 'openapi' || !args[2]) {
      console.error('Usage: mockharbor import openapi <file>');
      process.exitCode = 1;
      return;
    }
    const spec = JSON.parse(fs.readFileSync(args[2], 'utf8'));
    const routes = importOpenApi(spec, 'default');
    const store = loadStore(false);
    store.state.routes.push(...routes);
    store.addAudit('cli import openapi', { imported: routes.length, file: args[2] });
    store.save();
    console.log(`Imported ${routes.length} routes from ${args[2]}`);
    return;
  }

  if (command === 'assert') {
    const { flags, positional } = parseFlags(args.slice(1));
    const file = positional[0];
    if (!file) {
      console.error('Usage: mockharbor assert <file.json> [--base URL]');
      process.exitCode = 1;
      return;
    }
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const checks = Array.isArray(parsed) ? parsed : parsed.checks || [];
    const baseUrl =
      String(flags.base || parsed.baseUrl || '') ||
      `http://127.0.0.1:${Number(process.env.PORT) || 4340}/mock`;
    const report = await runAssertions(checks, { baseUrl });
    for (const result of report.results) {
      if (result.ok) {
        console.log(`PASS ${result.name} (${result.status}, ${result.ms}ms)`);
      } else {
        console.log(`FAIL ${result.name} (${result.status || 'no response'}, ${result.ms}ms)`);
        for (const failure of result.failures) console.log(`  - ${failure}`);
      }
    }
    console.log(`${report.passed}/${report.total} assertions passed`);
    if (report.failed > 0) process.exitCode = 1;
    return;
  }

  if (command === 'export') {
    const { flags, positional } = parseFlags(args.slice(1));
    const format = String(positional[0] || '').toLowerCase();
    const store = loadStore(false);
    let payload;
    if (format === 'postman') payload = toPostman(store.state.routes, 'MockHarbor');
    else if (format === 'har') payload = toHar(store.state.journal);
    else {
      console.error('Usage: mockharbor export postman|har [--out file]');
      process.exitCode = 1;
      return;
    }
    const text = `${JSON.stringify(payload, null, 2)}\n`;
    if (flags.out) {
      fs.writeFileSync(String(flags.out), text, 'utf8');
      console.log(`Wrote ${format} export to ${flags.out}`);
    } else {
      process.stdout.write(text);
    }
    return;
  }

  console.error(`Unknown command: ${command}`);
  console.error(USAGE);
  process.exitCode = 1;
}

if (require.main === module) {
  main(process.argv).catch((error) => {
    console.error(`mockharbor: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { main };
