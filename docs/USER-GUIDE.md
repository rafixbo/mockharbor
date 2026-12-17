# MockHarbor — User Guide

Practical recipes for the things people actually test. Every recipe assumes
MockHarbor is running locally:

```bash
docker run --rm -p 4340:4340 -v mockharbor-data:/data ghcr.io/rafixbo/mockharbor:latest
# or: node src/cli.js serve --port 4340
```

Dashboard: http://localhost:4340 · Mocks: http://localhost:4340/mock/ ·
Admin API: http://localhost:4340/api/

You can do everything below from the dashboard; the `curl` forms are shown
because they copy-paste into scripts and CI. If you set
`MOCKHARBOR_ADMIN_TOKEN`, add `-H "authorization: Bearer $MOCKHARBOR_ADMIN_TOKEN"`
to admin calls.

## Recipe 1 — Mock a REST API

Goal: your frontend needs `GET /users/:id` and `POST /users` before the real
backend exists.

```bash
# A dynamic read with template variables
curl -s -X POST http://localhost:4340/api/routes \
  -H 'content-type: application/json' \
  -d '{
    "method": "GET",
    "path": "/users/:id",
    "status": 200,
    "headers": { "x-request-id": "{{uuid}}" },
    "body": {
      "id": "{{param.id}}",
      "name": "Ada Lovelace",
      "plan": "{{query.plan}}",
      "servedAt": "{{now}}"
    }
  }'

curl -s "http://localhost:4340/mock/users/42?plan=pro"

# Echo back what the client sent
curl -s -X POST http://localhost:4340/api/routes \
  -H 'content-type: application/json' \
  -d '{
    "method": "POST",
    "path": "/users",
    "status": 201,
    "body": { "id": "{{random}}", "email": "{{body.email}}", "created": true }
  }'

curl -s -X POST http://localhost:4340/mock/users \
  -H 'content-type: application/json' \
  -d '{"email":"ada@example.com"}'
```

Template variables available anywhere in status-adjacent fields, headers, and
body: `{{param.x}}`, `{{query.x}}`, `{{header.x}}`, `{{body.x}}`,
`{{random}}`, `{{uuid}}`, `{{now}}`. Wildcards work too: a route path of
`/files/*` matches everything under `/files/`.

## Recipe 2 — Conditional errors

Goal: most users succeed, but one specific case must fail so you can test the
error UI.

```bash
# Specific failure first (higher priority via condition)
curl -s -X POST http://localhost:4340/api/routes \
  -H 'content-type: application/json' \
  -d '{
    "method": "GET",
    "path": "/users/:id",
    "status": 404,
    "conditions": [{ "source": "param", "key": "id", "op": "eq", "value": "13" }],
    "body": { "error": "user_not_found", "id": "{{param.id}}" }
  }'

curl -s http://localhost:4340/mock/users/13   # 404
curl -s http://localhost:4340/mock/users/42   # 200 from Recipe 1
```

Conditions can read `query`, `header`, `body`, and `param` values, with
operators such as `eq`, `neq`, `contains`, `exists`, `gt`, and `lt` (full
list in [API.md](API.md)). A common pattern is an error triggered by a header
your test sets, e.g. `x-force-error: true`, so production-shaped traffic
stays on the happy path.

## Recipe 3 — Scenario sequences for retry testing

Goal: prove your client retries twice and then succeeds — deterministically,
every run.

```bash
curl -s -X POST http://localhost:4340/api/scenarios \
  -H 'content-type: application/json' \
  -d '{
    "name": "flaky-payments",
    "method": "POST",
    "path": "/payments",
    "steps": [
      { "status": 502, "body": { "error": "bad_gateway" } },
      { "status": 502, "body": { "error": "bad_gateway" } },
      { "status": 200, "body": { "id": "{{uuid}}", "state": "paid" } }
    ],
    "onExhausted": "repeat-last"
  }'

# Call it three times: 502, 502, 200. Then reset and repeat.
curl -s -X POST http://localhost:4340/mock/payments -d '{}'
curl -s -X POST http://localhost:4340/api/scenarios/<id>/reset
```

Use scenarios for polling flows too (`pending`, `pending`, `done`) and for
token-refresh tests (`401` once, then `200` after the client refreshes).

## Recipe 4 — Stateful CRUD collections

Goal: a tiny fake database your app can create, list, update, and delete.

```bash
curl -s -X POST http://localhost:4340/api/collections \
  -H 'content-type: application/json' \
  -d '{
    "name": "todos",
    "basePath": "/todos",
    "records": [
      { "id": 1, "title": "Write tests", "done": false },
      { "id": 2, "title": "Ship it", "done": true }
    ]
  }'

curl -s http://localhost:4340/mock/todos
curl -s -X POST http://localhost:4340/mock/todos \
  -H 'content-type: application/json' -d '{"title":"New task","done":false}'
curl -s http://localhost:4340/mock/todos/3
curl -s -X PUT http://localhost:4340/mock/todos/3 \
  -H 'content-type: application/json' -d '{"title":"New task","done":true}'
curl -s -X DELETE http://localhost:4340/mock/todos/3
```

State persists in the JSON store across restarts (with the Docker volume or a
stable `MOCKHARBOR_DATA` directory), and backup/restore moves it between
machines.

## Recipe 5 — Webhook capture and forwarding

Goal: develop a webhook handler against real-shaped events without exposing
your laptop to the internet prematurely — or while a provider sends test
events to a shared sandbox.

```bash
# Create a capture endpoint named "stripe"
curl -s -X POST http://localhost:4340/api/webhooks \
  -H 'content-type: application/json' \
  -d '{ "name": "stripe", "forwardTo": "http://localhost:3000/webhooks/stripe" }'

# Senders post to:
#   POST http://localhost:4340/api/webhooks/stripe
# Inspect what arrived:
curl -s http://localhost:4340/api/journal

# Replay a captured event after fixing your handler:
curl -s -X POST http://localhost:4340/api/journal/<entry-id>/replay
```

Without `forwardTo`, events are only captured for inspection. With it, each
event is also forwarded to your local handler, and the journal records both
the capture and the forwarding outcome. Replay is the key loop: capture once,
fix the handler, replay until green — no need to ask the provider to resend.

## Recipe 6 — GraphQL mocking by operation name

Goal: your client sends GraphQL operations; you want canned data per
operation without running a GraphQL server.

```bash
curl -s -X POST http://localhost:4340/api/routes \
  -H 'content-type: application/json' \
  -d '{
    "method": "POST",
    "path": "/graphql",
    "graphql": {
      "GetViewer": { "data": { "viewer": { "id": "1", "name": "Ada" } } },
      "ListProjects": { "data": { "projects": [] } }
    }
  }'

curl -s -X POST http://localhost:4340/mock/graphql \
  -H 'content-type: application/json' \
  -d '{"operationName":"GetViewer","query":"query GetViewer { viewer { id name } }"}'
```

Unknown operation names return a GraphQL-shaped error so missing mocks fail
loudly instead of silently returning empty data.

## Recipe 7 — SSE mock streams

Goal: test a live-updates UI without a real event source.

```bash
curl -s -X POST http://localhost:4340/api/routes \
  -H 'content-type: application/json' \
  -d '{
    "method": "GET",
    "path": "/events",
    "sse": {
      "intervalMs": 1000,
      "events": [
        { "event": "tick", "data": { "n": 1 } },
        { "event": "tick", "data": { "n": 2 } },
        { "event": "done", "data": { "ok": true } }
      ]
    }
  }'

curl -N http://localhost:4340/mock/events
```

Point your `EventSource` at `http://localhost:4340/mock/events` and verify
reconnect and rendering behaviour against a known sequence.

## Recipe 8 — Fault injection, auth, and rate limits

Goal: make the sandbox misbehave the way production eventually will.

```bash
curl -s -X POST http://localhost:4340/api/routes \
  -H 'content-type: application/json' \
  -d '{
    "method": "GET",
    "path": "/reports/:id",
    "status": 200,
    "body": { "id": "{{param.id}}", "rows": [] },
    "faults": { "latencyMs": 800, "jitterMs": 400, "errorRate": 0.2, "dropRate": 0.05 },
    "auth": { "type": "bearer", "token": "test-token" },
    "rateLimit": { "limit": 5, "windowMs": 60000 }
  }'

curl -s http://localhost:4340/mock/reports/9                                  # 401
curl -s -H 'authorization: Bearer test-token' http://localhost:4340/mock/reports/9
```

Auth simulation also supports API keys (`auth.type: "api-key"`, configurable
header) and basic auth (`auth.type: "basic"`). Rate-limit simulation returns
`429` with `Retry-After` once the budget is spent. Combine faults with
scenarios when you need *deterministic* failure rather than probabilistic
failure.

## Recipe 9 — Contract assertions in CI

Goal: fail the build if your code stops sending the requests the real API
expects.

```bash
# Declare expectations
curl -s -X POST http://localhost:4340/api/assertions \
  -H 'content-type: application/json' \
  -d '{
    "name": "checkout sends idempotency key",
    "expect": {
      "method": "POST",
      "path": "/payments",
      "headers": { "idempotency-key": { "op": "exists" } },
      "body": { "currency": { "op": "eq", "value": "USD" } }
    },
    "minCount": 1
  }'

# After your test run, evaluate against the journal.
# Exit code is non-zero if any assertion fails.
mockharbor assert --url http://localhost:4340
```

A typical CI shape: start MockHarbor (Docker or Node) with a seed file, run
the app test-suite against `/mock/*`, then run `mockharbor assert`. Export
the journal as HAR (`mockharbor export --format har --out journal.har`) and
attach it to the CI run for debugging failures.

## Recipe 10 — Import an OpenAPI 3 document

Goal: start from a spec instead of a blank page.

```bash
mockharbor import openapi ./openapi.yaml
# or via the API:
curl -s -X POST http://localhost:4340/api/import/openapi \
  -H 'content-type: application/json' \
  -d '{ "url": "https://example.com/openapi.json" }'

mockharbor routes list
```

Imported operations become routes with example/schema-shaped responses, ready
to refine with conditions, faults, and scenarios. Treat the import as a
starting point: verify shapes against the real provider, because a mock is
only as honest as the contract it was built from.

## Projects, backup, and sharing

- Group related routes, collections, and scenarios into a **project** per app
  or per evaluation, and export/import it as JSON to share with teammates.
- `GET /api/backup` snapshots everything; `POST /api/restore` loads a
  snapshot. Backups can contain captured headers and bodies — scrub before
  sharing.
- Export routes as a **Postman collection** for teammates who live in
  Postman, and the journal as **HAR** for browser-devtools-style inspection.

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `404` from `/mock/...` | No route matched method + path, or conditions excluded every candidate. | Check `mockharbor routes list`; read the 404 body, which names the unmatched path; relax conditions. |
| Admin call returns `401` | `MOCKHARBOR_ADMIN_TOKEN` is set and the header is missing/wrong. | Send `authorization: Bearer <token>`; check the CLI environment. |
| Mock returns `401` unexpectedly | Auth simulation is enabled on the route. | Send the configured bearer/API key/basic credentials, or edit the route. |
| Intermittent `500`/hangs | Fault injection (`errorRate`, `dropRate`, latency) is configured. | Inspect the route's `faults`; disable while debugging other things. |
| State reset after restart | Data directory is ephemeral (no Docker volume / temp dir). | Mount a volume or set `MOCKHARBOR_DATA` to a stable path. |
| Demo behaves differently | Hosted demo is browser-only simulation. | Run Docker/Node for real HTTP mocks and webhook capture. |
