<p align="center">
  <img src="assets/banner.svg" alt="MockHarbor banner" width="100%">
</p>

<p align="center">
  <a href="https://github.com/rafixbo/mockharbor/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/rafixbo/mockharbor/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/rafixbo/mockharbor/actions/workflows/pages.yml"><img alt="Pages" src="https://github.com/rafixbo/mockharbor/actions/workflows/pages.yml/badge.svg"></a>
  <a href="https://github.com/rafixbo/mockharbor/releases"><img alt="Release" src="https://img.shields.io/github/v/release/rafixbo/mockharbor?include_prereleases&sort=semver"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-teal.svg"></a>
  <img alt="Node >= 20" src="https://img.shields.io/badge/node-%3E%3D20-339933.svg">
</p>

# MockHarbor

**A self-hosted API mocking and webhook sandbox you can run anywhere Node runs — no dependencies, no account, no cloud.**

MockHarbor gives frontend, mobile, backend, and AI-agent developers a deterministic fake backend in seconds: dynamic mock routes with templates and conditions, stateful CRUD collections, fault injection, webhook capture, request journaling, contract assertions, and OpenAPI import — all behind a clean PWA dashboard, a small admin API, and a CLI.

- **Live demo:** https://rafixbo.github.io/mockharbor/
- **Repository:** https://github.com/rafixbo/mockharbor
- **Docker image:** `ghcr.io/rafixbo/mockharbor`
- **Default port:** `4340` · **Mock base:** `/mock/*` · **Admin API:** `/api/*`

> The hosted demo runs the dashboard in **in-browser demo mode**: your data lives only in that browser tab's storage and no server is contacted. Run the Docker image or the Node server for the real, shared, persistent sandbox.

## Why MockHarbor exists

### The problem

Modern apps rarely fail because of their own code alone. They fail at the seams: a payment provider that is down, a webhook that arrives twice, a slow endpoint that times out only on a bad network, an auth token that expired mid-flow, a third-party API that returns a shape nobody tested. Reproducing those seams against a real backend is slow, flaky, sometimes impossible, and occasionally expensive.

Teams usually stitch together several tools to cope: a JSON file server for happy paths, a hand-written stub server for errors, a tunnel for webhooks, a spreadsheet of test payloads, and hope. Each tool has its own config format, its own runtime, and its own way of drifting out of date.

### Who it is for

- **Frontend and mobile developers** who need a believable backend before the real one exists — or while it is broken.
- **Backend and platform engineers** testing retries, idempotency, webhook handlers, and failure modes without touching production.
- **QA and contract-testing workflows** that need deterministic responses in CI, with assertions that fail the build when a consumer sends the wrong thing.
- **AI-agent builders** who need a safe, repeatable sandbox where an agent can call tools, receive controlled failures, and be evaluated against the same scenario every run.
- **Teachers, students, and hackathon teams** who want one small binary-like tool instead of a platform signup.

### Why now

Three shifts make a local-first sandbox more valuable than it used to be. First, integrations are increasingly webhook-heavy: payments, messaging, CI, and SaaS products all push events at your code, and you need somewhere safe for those events to land. Second, contract testing has moved into CI, so mocks need assertions, not just responses. Third, AI agents now call APIs autonomously; evaluating them demands deterministic environments where latency, errors, and state can be replayed exactly. MockHarbor is built for that combination: self-hosted, scriptable, and boring to operate.

## Screenshots

The images below are **UI demo renders** (original SVG renders of the dashboard design), not photographs of a running deployment. Open the [live demo](https://rafixbo.github.io/mockharbor/) to click through the real interface.

| Dashboard | Routes |
| --- | --- |
| ![Dashboard UI demo render](assets/screenshot-dashboard.svg) | ![Routes UI demo render](assets/screenshot-routes.svg) |

| Try it |
| --- |
| ![Try-it UI demo render](assets/screenshot-tryit.svg) |

## Features

| # | Feature | What it does |
| --- | --- | --- |
| 1 | Dynamic mock routes | Match paths with `:params` and wildcards, per method, with priority ordering. |
| 2 | Response templates | Interpolate `{{param.x}}`, `{{query.x}}`, `{{header.x}}`, `{{body.x}}`, `{{random}}`, `{{uuid}}`, and `{{now}}` into status, headers, and body. |
| 3 | Conditional responses | Return different responses when query, header, or body conditions match — e.g. an error only for a specific user. |
| 4 | Stateful CRUD collections | Turn a route group into a tiny REST collection with create, read, update, delete, and seeded records. |
| 5 | Scenario sequences | Script ordered responses (fail, fail, succeed) to test retries and polling. |
| 6 | Fault injection | Add latency, jitter, error rates, and dropped connections per route. |
| 7 | OpenAPI 3 import | Generate mock routes from an OpenAPI 3 document instead of typing them by hand. |
| 8 | Request journal + replay | Inspect every request the mock received and replay it against the same or another target. |
| 9 | Webhook capture + forwarding | Receive webhooks at a stable URL, inspect payloads, and forward them to your local handler. |
| 10 | Contract assertions | Declare expected requests (method, path, headers, body fields) and get a pass/fail report for CI. |
| 11 | HAR + Postman export | Export journal entries as HAR, and routes as a Postman collection. |
| 12 | CORS + preflight | Sensible CORS headers and automatic `OPTIONS` handling so browser apps just work. |
| 13 | Auth simulation | Require bearer tokens, API keys, or basic auth on mock routes and return realistic 401/403 responses. |
| 14 | Rate-limit simulation | Emit `429` responses with `Retry-After` after a configurable budget. |
| 15 | SSE mock streams | Stream server-sent events from a mock route to test live-update UIs. |
| 16 | GraphQL mocking | Mock GraphQL responses keyed by operation name. |
| 17 | Projects + import/export | Group routes, collections, and scenarios into projects; move them as JSON. |
| 18 | API tokens + roles | Protect the admin API with tokens and viewer/editor/admin roles. |
| 19 | Audit log | See who changed what in the admin API, and when. |
| 20 | Backup / restore | Snapshot the whole store to one JSON file and restore it anywhere. |
| 21 | CLI | `mockharbor serve`, `routes list/add`, `import openapi`, `assert`, and `export` for scripts and CI. |
| 22 | Docker + PWA | One container, or an installable PWA dashboard with an in-browser demo mode. |
| 23 | Zero dependencies | Pure Node.js >= 20 standard library. Nothing to audit in `node_modules`, because there is none. |

## Quick start

### Option A — Docker (recommended)

```bash
docker run --rm -p 4340:4340 \
  -v mockharbor-data:/data \
  ghcr.io/rafixbo/mockharbor:latest
```

Open http://localhost:4340 for the dashboard. Mock endpoints live under http://localhost:4340/mock/.

### Option B — Node directly

MockHarbor has zero runtime dependencies, so a checkout is runnable as-is:

```bash
git clone https://github.com/rafixbo/mockharbor.git
cd mockharbor
node src/cli.js serve --port 4340
```

Or, if the package is installed/linked, use the CLI entry point:

```bash
mockharbor serve --port 4340
```

### Option C — Just look at it

Open https://rafixbo.github.io/mockharbor/ and use the in-browser demo mode. Nothing is installed and nothing leaves your browser, but mocks are simulated in-page rather than served over HTTP.

## Your first mock in 60 seconds

Start the server (any option above), then create a route through the admin API:

```bash
# 1. Create a dynamic mock route
curl -s -X POST http://localhost:4340/api/routes \
  -H 'content-type: application/json' \
  -d '{
    "method": "GET",
    "path": "/users/:id",
    "status": 200,
    "body": {
      "id": "{{param.id}}",
      "name": "Ada Lovelace",
      "requestId": "{{uuid}}",
      "servedAt": "{{now}}"
    }
  }'

# 2. Call the mock
curl -s http://localhost:4340/mock/users/42
# {"id":"42","name":"Ada Lovelace","requestId":"…","servedAt":"…"}

# 3. See what arrived
curl -s http://localhost:4340/api/journal

# 4. Check the server is healthy
curl -s http://localhost:4340/api/health
# {"ok":true,"service":"mockharbor", …}
```

That is the whole loop: define behaviour in `/api/*`, exercise it under `/mock/*`, inspect it in the journal. Everything else — conditions, scenarios, faults, webhooks, assertions — is a variation on those three steps. See the [User Guide](docs/USER-GUIDE.md) for recipes and the [API reference](docs/API.md) for the full surface.

## CLI reference

| Command | Description |
| --- | --- |
| `mockharbor serve [--port 4340] [--host 0.0.0.0] [--data <dir>]` | Start the server and dashboard. |
| `mockharbor routes list [--url <base>]` | List configured mock routes. |
| `mockharbor routes add --method GET --path /users/:id --status 200 --body '{"ok":true}'` | Create a route from the terminal. |
| `mockharbor import openapi <file-or-url>` | Import an OpenAPI 3 document as mock routes. |
| `mockharbor assert [--url <base>] [--file <assertions.json>]` | Run contract assertions; exits non-zero on failure (CI-friendly). |
| `mockharbor export [--format har\|postman\|json] [--out <file>]` | Export the journal (HAR) or routes (Postman/JSON). |
| `mockharbor --help` | Show usage. |
| `mockharbor --version` | Print the version. |

The CLI talks to a running server over the admin API (default `http://localhost:4340`), so the same commands work against a local process, a Docker container, or a shared team sandbox. Set `MOCKHARBOR_ADMIN_TOKEN` when the server requires a token.

## API summary

Two URL spaces, kept strictly separate:

- **`/mock/*`** — the fake backend your app under test calls. Anything you configure as a route is served here.
- **`/api/*`** — the admin API you (and the dashboard and CLI) use to configure routes, read the journal, capture webhooks, run assertions, and manage projects, tokens, and backups.

| Area | Example endpoints |
| --- | --- |
| Health | `GET /api/health` |
| Routes | `GET/POST /api/routes`, `GET/PUT/DELETE /api/routes/:id` |
| Collections | `GET/POST /api/collections`, `GET/PUT/DELETE /api/collections/:id` |
| Scenarios | `GET/POST /api/scenarios`, `POST /api/scenarios/:id/reset` |
| Journal | `GET /api/journal`, `POST /api/journal/:id/replay`, `DELETE /api/journal` |
| Webhooks | `POST /api/webhooks/:name` (capture), `GET /api/webhooks`, forwarding rules under `/api/webhooks/:id/forward` |
| Assertions | `GET/POST /api/assertions`, `POST /api/assertions/run` |
| Import/export | `POST /api/import/openapi`, `GET /api/export?format=har\|postman\|json` |
| Projects | `GET/POST /api/projects`, `GET /api/projects/:id/export`, `POST /api/projects/import` |
| Tokens & roles | `GET/POST /api/tokens`, `DELETE /api/tokens/:id` |
| Audit & backup | `GET /api/audit`, `GET /api/backup`, `POST /api/restore` |

Full details, the route object schema, template variables, and condition operators are in [docs/API.md](docs/API.md).

## Configuration

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4340` | Port the server listens on. |
| `HOST` | `0.0.0.0` | Interface to bind. Use `127.0.0.1` to keep a sandbox private to your machine. |
| `MOCKHARBOR_DATA` | `./data` (or `/data` in Docker) | Directory holding the JSON store, journal, and backups. |
| `MOCKHARBOR_SEED` | _(unset)_ | Path to a seed JSON file loaded on first start (routes/projects to pre-create). |
| `MOCKHARBOR_ADMIN_TOKEN` | _(unset)_ | If set, admin API calls must present this token. Strongly recommended for any non-local deployment. |

Example:

```bash
PORT=4340 HOST=127.0.0.1 MOCKHARBOR_DATA=./data \
MOCKHARBOR_ADMIN_TOKEN=change-me \
node src/cli.js serve
```

## Architecture

MockHarbor is a single zero-dependency Node.js process. A small router splits traffic between the mock engine (`/mock/*`), the admin API (`/api/*`), webhook capture, and the static PWA dashboard. State lives in a JSON store on disk — deliberately simple, inspectable, and easy to back up. The CLI is a thin client over the admin API, so anything the dashboard can do, a script can do too.

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the module map, request flow, data model, and scaling limits, and [docs/RESEARCH.md](docs/RESEARCH.md) for the competitor landscape and design rationale.

## Honest limits

MockHarbor is a sandbox, not a platform. Know the edges before you depend on it:

- **Single-node JSON store.** State is kept in JSON files on one machine. That makes backup trivial and operations boring, but there is no clustering, no replication, and no high-availability story. Run one instance per team/project, not a fleet.
- **Not a load tester.** Fault injection simulates latency and errors for correctness testing. MockHarbor is not built to generate or absorb production-scale load, and throughput numbers from it should not be quoted as capacity evidence.
- **Demo mode is browser-only.** The GitHub Pages demo simulates the dashboard in your browser. It cannot receive real HTTP calls from your app, capture real webhooks, or share state between people.
- **Mocks are only as honest as you make them.** A green test against MockHarbor proves your code handles the behaviour you configured — not that the real provider behaves that way. Keep assertions and imported OpenAPI documents close to the real contract.
- **Protect the admin API.** Anyone who can reach `/api/*` without a token can reconfigure your sandbox. Set `MOCKHARBOR_ADMIN_TOKEN`, bind to localhost, or put it behind your own auth proxy for shared deployments.

## Roadmap

- WebSocket mock channels alongside SSE streams.
- Record-and-replay proxy mode: capture real traffic once, replay it deterministically offline.
- Richer template helpers (dates, arithmetic, seeded randomness for reproducible runs).
- Scenario visual editor with branching on request content.
- Signed webhook simulation (HMAC signatures like real providers send).
- Importers for additional formats and exporters for more test frameworks.

Roadmap items are intentions, not promises; issues and pull requests that move them forward are welcome.

## FAQ

**Do I need an account or an API key?**
No. MockHarbor is self-hosted and account-free. The only token involved is the optional admin token you set yourself.

**Why zero dependencies?**
A sandbox tool should be trivial to run in CI, on a laptop, or on a small VPS, and easy to audit. Node's standard library covers HTTP, files, crypto, and testing, so MockHarbor uses only that.

**Can my whole team share one instance?**
Yes — run it on a shared host or in Docker, set `MOCKHARBOR_ADMIN_TOKEN`, and use projects plus viewer/editor/admin roles to separate work. Remember the single-node limit above.

**How is this different from a JSON file server?**
Collections cover the "fake REST API from data" case, but MockHarbor also does conditions, scenarios, fault injection, webhook capture, journaling/replay, assertions, GraphQL and SSE mocks, and OpenAPI import — the failure-and-integration half of testing, not just the happy path.

**Can I use it in CI?**
Yes. Start the server (or the Docker image), seed routes from a file or the CLI, run your tests against `/mock/*`, then run `mockharbor assert` to verify the requests your code actually made. A non-zero exit fails the job.

**Does the demo store my data on a server?**
No. Demo mode runs entirely in your browser. Refreshing with cleared storage resets it.

**What Node version do I need?**
Node.js >= 20.

## Contributing and security

- Contributions: see [CONTRIBUTING.md](CONTRIBUTING.md).
- Security reports: see [SECURITY.md](SECURITY.md). Please do not open public issues for vulnerabilities.
- Changes: see [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE) © 2026 rafixbo. Use it, fork it, ship it — attribution appreciated, permission already granted.
