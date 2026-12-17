# MockHarbor — Architecture

MockHarbor is a single zero-dependency Node.js (>= 20) process. This document
describes how it is organised, how a request flows through it, how state is
stored, and where its scaling and security boundaries are.

## Design principles

1. **Zero runtime dependencies.** HTTP, routing, templating, storage, crypto,
   and tests all use the Node standard library. There is no `node_modules`
   to audit or break.
2. **Two URL spaces.** `/mock/*` is the fake backend under test. `/api/*` is
   the admin surface. They never share handlers, so a mock route can never
   shadow an admin endpoint.
3. **One store, three interfaces.** The PWA dashboard, the admin API, and the
   CLI all operate on the same state; the CLI and dashboard are clients of
   the admin API (the dashboard also has a browser-only demo mode).
4. **Inspectable state.** Persistence is JSON on disk. A human can read it,
   diff it, back it up with `cp`, and restore it by putting the file back.
5. **Fail closed.** Auth and role checks deny on uncertainty. A malformed
   configuration produces an explicit error, not a silently permissive mock.

## Module map

```text
src/
  util.js        Small shared helpers: ids, time, JSON responses, errors.
  template.js    {{param.x}} / {{query.x}} / {{header.x}} / {{body.x}} /
                 {{random}} / {{uuid}} / {{now}} rendering.
  matcher.js     Route path matching: :params, wildcards, priority ordering.
  store.js       JSON persistence: load, save, backup, restore, seed files.
  engine.js      Mock request handling: conditions, scenarios, collections,
                 fault injection, auth/rate-limit simulation, SSE, GraphQL.
  openapi.js     OpenAPI 3 import: document -> routes and collections.
  assertions.js  Contract assertion definitions and evaluation/reporting.
  exporters.js   HAR export (journal), Postman export (routes), JSON export.
  auth.js        Admin tokens, roles (viewer/editor/admin), audit entries.
  server.js      HTTP server: routing between /mock/*, /api/*, webhook
                 capture, and static dashboard files; CORS/preflight.
  cli.js         `mockharbor` command line: serve, routes, import, assert,
                 export. A thin client over the admin API.
public/
  PWA dashboard: static HTML/CSS/JS, installable, with an in-browser demo
  mode that simulates the admin API locally when no server is present
  (for example on GitHub Pages).
```

Each module is deliberately small and single-purpose. `engine.js` is the only
module that decides what a mock response is; `server.js` only routes and
serialises; `store.js` is the only module that touches the data directory.
That separation keeps the security-sensitive paths (auth, persistence) easy
to review.

## Request flow

```mermaid
flowchart TD
    A[Client app / browser / agent] --> B{URL space}
    B -->|/mock/*| C[engine.js]
    B -->|/api/*| D[Admin API handlers]
    B -->|webhook capture| E[Capture + journal]
    B -->|static| F[PWA dashboard]
    C --> G[matcher.js: find route]
    G --> H{Conditions match?}
    H -->|yes| I[Scenario / collection / template]
    H -->|no| J[Next candidate or 404 mock]
    I --> K[Fault injection: latency, jitter, error rate, drop]
    K --> L[Auth + rate-limit simulation]
    L --> M[Response to client]
    C --> N[Request journal entry]
    D --> O[auth.js: token + role check]
    O --> P[store.js: JSON persistence]
    D --> Q[Audit log entry]
    E --> R{Forwarding rule?}
    R -->|yes| S[Forward to local handler]
    R -->|no| T[Stored for inspection]
```

In words, for a mock request:

1. `server.js` strips the `/mock` prefix and hands method, path, query,
   headers, and body to `engine.js`.
2. `matcher.js` finds candidate routes for the method whose path pattern
   matches, extracting `:params` and wildcard segments, ordered by priority
   (exact segments beat params, params beat wildcards).
3. Conditions on each candidate are evaluated against query, headers, and
   body. The first fully matching route wins; if none match, MockHarbor
   returns a descriptive 404 mock response naming the unmatched path.
4. The winning route produces a response from one of: a static/template body,
   the next step of a scenario sequence, a stateful collection operation, a
   GraphQL operation-name lookup, or an SSE stream definition.
5. Fault injection is applied (delay, jitter, probabilistic error, dropped
   connection), along with auth simulation and rate-limit simulation.
6. The request and its outcome are appended to the journal, which powers
   inspection, replay, assertions, and HAR export.

Admin requests follow a shorter path: authenticate (token + role), validate,
mutate the store, append an audit entry, persist, respond.

## Data model

The store is a set of JSON documents in the data directory
(`MOCKHARBOR_DATA`, default `./data`, `/data` in Docker):

| Entity | Key fields | Notes |
| --- | --- | --- |
| Project | `id`, `name`, `description`, `createdAt` | Groups routes/collections/scenarios; import/export as JSON. |
| Route | `id`, `projectId`, `method`, `path`, `status`, `headers`, `body`, `conditions[]`, `faults`, `auth`, `rateLimit`, `priority`, `enabled` | The core mock definition; see docs/API.md for the full schema. |
| Collection | `id`, `projectId`, `name`, `basePath`, `records[]`, `idField` | Stateful CRUD; records are plain JSON objects. |
| Scenario | `id`, `projectId`, `name`, `steps[]`, `cursor`, `onExhausted` | Ordered responses; cursor advances per matching request; resettable. |
| Journal entry | `id`, `at`, `method`, `path`, `query`, `headers`, `body`, `matchedRouteId`, `status`, `durationMs`, `source` | `source` distinguishes mock calls from webhook captures. |
| Webhook | `id`, `name`, `path`, `forwardTo`, `enabled` | Capture endpoint plus optional forwarding target. |
| Assertion | `id`, `name`, `expect` (method/path/headers/body), `minCount`, `maxCount` | Evaluated against the journal. |
| Token | `id`, `name`, `role`, `createdAt`, `lastUsedAt` | Secret value is shown once at creation; only a hash is stored. |
| Audit entry | `id`, `at`, `actor`, `action`, `target`, `detail` | Append-only record of admin mutations. |

Identifiers are generated with the standard library crypto module. Timestamps
are ISO 8601 UTC. Unknown fields in imported JSON are preserved where safe so
exports round-trip across versions.

## Auth and roles

- If `MOCKHARBOR_ADMIN_TOKEN` is set, every `/api/*` request must present it
  (or a token created through the API). If it is unset, the admin API is open
  — acceptable only on localhost; the server logs a warning at startup.
- API tokens carry one of three roles:
  - **viewer** — read routes, journal, audit, and exports.
  - **editor** — viewer plus create/update routes, collections, scenarios,
    webhooks, and assertions.
  - **admin** — editor plus token management, backup/restore, and project
    deletion.
- Mock-route auth simulation (bearer / API key / basic) is unrelated to admin
  auth: it exists to make the *client under test* behave correctly, and its
  expected values are part of the route configuration.
- Token secrets are stored hashed. The plaintext is returned exactly once, at
  creation.

## Persistence

- State loads from the data directory at startup; a seed file
  (`MOCKHARBOR_SEED`) is applied only when the store is empty, which makes
  CI fixtures reproducible.
- Mutations persist by writing the JSON store atomically (write to a
  temporary file, then rename), so a crash mid-write cannot corrupt the
  previous good state.
- `GET /api/backup` returns a single JSON snapshot of everything;
  `POST /api/restore` replaces state from such a snapshot after validation.
- The journal is bounded: old entries are pruned so a long-running sandbox
  does not grow without limit. Export HAR before pruning if you need history.

## Scaling limits

MockHarbor is intentionally single-node:

- One process, one JSON store, in-memory indexes rebuilt at startup.
- Comfortable for a team sandbox, a classroom, a CI job, or an agent
  evaluation harness. Not designed for production traffic, multi-region
  deployment, or high-availability requirements.
- Horizontal scaling by running multiple independent sandboxes (per project,
  per CI job, per student) is the supported pattern. Shared state between
  instances is out of scope.
- Large payloads and very long journals increase memory and disk use; keep
  mock bodies representative, not archival.

## Security notes

- Bind to `127.0.0.1` (`HOST`) for personal use; set
  `MOCKHARBOR_ADMIN_TOKEN` and terminate TLS at a reverse proxy for shared
  use. See [SECURITY.md](../SECURITY.md).
- Webhook capture stores whatever senders post, including headers. Do not
  point production webhooks with secrets at a shared sandbox, and scrub HAR /
  Postman / JSON exports before sharing them.
- Forwarding rules send captured payloads to a configured target; only
  editors/admins can create them, and every change is audit-logged.
- Template rendering is interpolation, not code execution: there is no
  `eval`, no arbitrary JavaScript in templates, and no shelling out. Route
  configuration cannot execute code on the host.
- CORS is permissive by design on `/mock/*` (that is the point of a browser
  sandbox) and should not be mistaken for a production CORS policy.
