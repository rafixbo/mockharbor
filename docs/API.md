# MockHarbor — API Reference

MockHarbor exposes two URL spaces on one port (default `4340`):

- **Mock surface:** `/mock/*` — the fake backend your app under test calls.
- **Admin API:** `/api/*` — configuration, journal, webhooks, assertions,
  projects, tokens, audit, and backup. Used by the dashboard and the CLI.

Base URL in examples: `http://localhost:4340`. All admin request/response
bodies are JSON unless noted. If `MOCKHARBOR_ADMIN_TOKEN` is set (or API
tokens exist), admin calls require `authorization: Bearer <token>` and a
sufficient role (viewer < editor < admin).

## Mock URL scheme

```text
http://localhost:4340/mock/<your-route-path>
```

- A route configured with path `/users/:id` is served at
  `GET /mock/users/42`.
- Collections configured with `basePath: /todos` serve REST operations at
  `/mock/todos` and `/mock/todos/:id`.
- GraphQL mocks are ordinary routes (commonly `POST /mock/graphql`) whose
  response is selected by the request's `operationName`.
- SSE mocks are routes that respond with `text/event-stream`.
- Unmatched mock requests return `404` with a JSON body describing the
  method and path that did not match, and are still recorded in the journal.
- CORS headers are included on mock responses and `OPTIONS` preflight is
  answered automatically, so browser apps can call mocks cross-origin.

## Admin API endpoints

### Health

| Method | Endpoint | Role | Description |
| --- | --- | --- | --- |
| GET | `/api/health` | public | Liveness and identity. Returns `{ "ok": true, "service": "mockharbor", "version": "…", "uptimeMs": … }`. |

### Routes

| Method | Endpoint | Role | Description |
| --- | --- | --- | --- |
| GET | `/api/routes` | viewer | List routes. Supports `?projectId=` filtering. |
| POST | `/api/routes` | editor | Create a route (schema below). Returns `201` with the stored route. |
| GET | `/api/routes/:id` | viewer | Fetch one route. |
| PUT | `/api/routes/:id` | editor | Replace a route. |
| PATCH | `/api/routes/:id` | editor | Partially update a route (e.g. toggle `enabled`). |
| DELETE | `/api/routes/:id` | editor | Delete a route. |

### Collections

| Method | Endpoint | Role | Description |
| --- | --- | --- | --- |
| GET | `/api/collections` | viewer | List collections. |
| POST | `/api/collections` | editor | Create a collection with `name`, `basePath`, optional seed `records`. |
| GET | `/api/collections/:id` | viewer | Fetch a collection including current records. |
| PUT | `/api/collections/:id` | editor | Replace collection configuration/records. |
| DELETE | `/api/collections/:id` | editor | Delete a collection and its mock endpoints. |
| POST | `/api/collections/:id/reset` | editor | Restore records to the original seed. |

Collection mock behaviour: `GET basePath` lists records, `POST basePath`
creates (assigning an id if absent), `GET basePath/:id` reads,
`PUT/PATCH basePath/:id` updates, `DELETE basePath/:id` removes.

### Scenarios

| Method | Endpoint | Role | Description |
| --- | --- | --- | --- |
| GET | `/api/scenarios` | viewer | List scenarios with current cursor positions. |
| POST | `/api/scenarios` | editor | Create a scenario: `name`, `method`, `path`, ordered `steps[]`, `onExhausted` (`repeat-last`, `cycle`, or `error`). |
| GET | `/api/scenarios/:id` | viewer | Fetch one scenario. |
| PUT | `/api/scenarios/:id` | editor | Replace a scenario (resets its cursor). |
| DELETE | `/api/scenarios/:id` | editor | Delete a scenario. |
| POST | `/api/scenarios/:id/reset` | editor | Reset the cursor to the first step. |

### Journal

| Method | Endpoint | Role | Description |
| --- | --- | --- | --- |
| GET | `/api/journal` | viewer | List journal entries, newest first. Supports `?method=`, `?path=`, `?source=mock\|webhook`, `?limit=`. |
| GET | `/api/journal/:id` | viewer | Fetch one entry (request, matched route, status, duration). |
| POST | `/api/journal/:id/replay` | editor | Replay the captured request. Optional body: `{ "target": "http://localhost:3000/hook" }` to replay elsewhere; defaults to the original mock/webhook target. |
| DELETE | `/api/journal` | editor | Clear the journal (useful before an assertion run). |

### Webhooks

| Method | Endpoint | Role | Description |
| --- | --- | --- | --- |
| GET | `/api/webhooks` | viewer | List capture endpoints. |
| POST | `/api/webhooks` | editor | Create a capture endpoint: `{ "name": "stripe", "forwardTo": "http://localhost:3000/hook" }` (`forwardTo` optional). |
| GET | `/api/webhooks/:id` | viewer | Fetch one capture endpoint. |
| PUT | `/api/webhooks/:id` | editor | Update name/forwarding/enabled. |
| DELETE | `/api/webhooks/:id` | editor | Delete a capture endpoint. |
| POST | `/api/webhooks/:name` | public* | **Capture endpoint.** Senders post events here; the payload is journaled and forwarded if configured. *Public by design so providers can reach it; treat the name as unguessable for shared deployments. |
| POST | `/api/webhooks/:id/forward` | editor | Set or clear the forwarding target: `{ "forwardTo": "…" }` or `{ "forwardTo": null }`. |

### Assertions

| Method | Endpoint | Role | Description |
| --- | --- | --- | --- |
| GET | `/api/assertions` | viewer | List contract assertions. |
| POST | `/api/assertions` | editor | Create an assertion (schema below). |
| GET | `/api/assertions/:id` | viewer | Fetch one assertion. |
| PUT | `/api/assertions/:id` | editor | Replace an assertion. |
| DELETE | `/api/assertions/:id` | editor | Delete an assertion. |
| POST | `/api/assertions/run` | viewer | Evaluate all assertions against the journal. Returns per-assertion pass/fail, match counts, and an overall `ok`. The CLI `mockharbor assert` wraps this and sets the exit code. |

### Import and export

| Method | Endpoint | Role | Description |
| --- | --- | --- | --- |
| POST | `/api/import/openapi` | editor | Import an OpenAPI 3 document. Body: `{ "document": {…} }` or `{ "url": "https://…" }`. Creates routes (and collections where the spec implies them); returns a summary of what was created. |
| GET | `/api/export?format=json` | viewer | Export routes/projects as MockHarbor JSON. |
| GET | `/api/export?format=postman` | viewer | Export routes as a Postman collection. |
| GET | `/api/export?format=har` | viewer | Export the journal as HAR. |

### Projects

| Method | Endpoint | Role | Description |
| --- | --- | --- | --- |
| GET | `/api/projects` | viewer | List projects. |
| POST | `/api/projects` | editor | Create a project: `{ "name": "…", "description": "…" }`. |
| GET | `/api/projects/:id` | viewer | Fetch a project with counts of its routes/collections/scenarios. |
| PUT | `/api/projects/:id` | editor | Rename/redescribe a project. |
| DELETE | `/api/projects/:id` | admin | Delete a project and its contents. |
| GET | `/api/projects/:id/export` | viewer | Export one project (routes, collections, scenarios, assertions) as JSON. |
| POST | `/api/projects/import` | editor | Import a previously exported project JSON. |

### Tokens, audit, backup

| Method | Endpoint | Role | Description |
| --- | --- | --- | --- |
| GET | `/api/tokens` | admin | List API tokens (metadata only; secrets are never returned). |
| POST | `/api/tokens` | admin | Create a token: `{ "name": "ci", "role": "editor" }`. The secret is returned **once** in the `201` response. |
| DELETE | `/api/tokens/:id` | admin | Revoke a token. |
| GET | `/api/audit` | viewer | Audit log of admin mutations, newest first. |
| GET | `/api/backup` | admin | Download a full JSON snapshot of the store. |
| POST | `/api/restore` | admin | Replace the store from a backup snapshot (validated before applying). |

## Route object schema

```json
{
  "id": "route_…",
  "projectId": "project_…",
  "method": "GET",
  "path": "/users/:id",
  "status": 200,
  "headers": { "content-type": "application/json", "x-request-id": "{{uuid}}" },
  "body": { "id": "{{param.id}}", "name": "Ada Lovelace" },
  "conditions": [
    { "source": "query", "key": "plan", "op": "eq", "value": "pro" }
  ],
  "faults": { "latencyMs": 0, "jitterMs": 0, "errorRate": 0, "dropRate": 0 },
  "auth": { "type": "none" },
  "rateLimit": { "limit": 0, "windowMs": 60000 },
  "graphql": null,
  "sse": null,
  "priority": 0,
  "enabled": true
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `method` | string | HTTP method, or `ANY` to match all methods. |
| `path` | string | Starts with `/`. Segments may be static, `:param`, or a trailing `*` wildcard. |
| `status` | number | Response status code (100–599). |
| `headers` | object | Response headers; values support templates. |
| `body` | any JSON / string | Response body; strings and string values support templates. Non-JSON string bodies are sent as-is. |
| `conditions` | array | All conditions must match for the route to be selected. |
| `faults.latencyMs` | number | Fixed delay before responding. |
| `faults.jitterMs` | number | Additional random delay up to this many ms. |
| `faults.errorRate` | number 0–1 | Probability of returning a simulated `500` instead. |
| `faults.dropRate` | number 0–1 | Probability of dropping the connection without a response. |
| `auth.type` | `none` \| `bearer` \| `api-key` \| `basic` | Auth simulation for the client under test. |
| `auth.token` / `auth.key` / `auth.header` / `auth.username` / `auth.password` | string | Expected credential material, per type. `header` defaults to `x-api-key`. |
| `rateLimit.limit` | number | Max requests per window; `0` disables. Excess returns `429` + `Retry-After`. |
| `rateLimit.windowMs` | number | Rate-limit window length in milliseconds. |
| `graphql` | object or null | Map of operation name → response body. When set, the request body's `operationName` selects the response. |
| `sse` | object or null | `{ "intervalMs": 1000, "events": [{ "event": "tick", "data": {…} }] }` for `text/event-stream` responses. |
| `priority` | number | Higher wins when several routes match; ties break toward more specific paths. |
| `enabled` | boolean | Disabled routes never match. |

## Template variables

Templates use `{{…}}` and are interpolation only — no code execution.

| Variable | Meaning | Example |
| --- | --- | --- |
| `{{param.x}}` | Path parameter `x` from the matched route pattern. | `/users/:id` → `{{param.id}}` |
| `{{query.x}}` | Query-string value `x`. | `?plan=pro` → `{{query.plan}}` |
| `{{header.x}}` | Request header `x` (case-insensitive). | `{{header.x-request-id}}` |
| `{{body.x}}` | Field `x` of the JSON request body (dot paths allowed). | `{{body.user.email}}` |
| `{{random}}` | A random number. | `"id": "{{random}}"` |
| `{{uuid}}` | A fresh UUID. | `"requestId": "{{uuid}}"` |
| `{{now}}` | Current time as ISO 8601 UTC. | `"servedAt": "{{now}}"` |

Missing values render as an empty string rather than failing the response, so
a template never takes a mock down.

## Condition operators

A condition is `{ "source": "query|header|body|param", "key": "…", "op": "…",
"value": … }`. All conditions on a route must pass.

| Operator | Meaning |
| --- | --- |
| `eq` | Equal (string comparison after coercion). |
| `neq` | Not equal. |
| `contains` | Substring / array membership. |
| `startsWith` | String prefix. |
| `endsWith` | String suffix. |
| `exists` | Key is present (value ignored). |
| `notExists` | Key is absent. |
| `gt` / `gte` | Numeric greater than / greater than or equal. |
| `lt` / `lte` | Numeric less than / less than or equal. |
| `matches` | Regular-expression match against the string value. |

Assertion expectations reuse the same operators for header and body fields:

```json
{
  "name": "checkout sends idempotency key",
  "expect": {
    "method": "POST",
    "path": "/payments",
    "headers": { "idempotency-key": { "op": "exists" } },
    "body": { "currency": { "op": "eq", "value": "USD" } }
  },
  "minCount": 1,
  "maxCount": null
}
```

## Errors

Admin API errors are JSON with a stable shape:

```json
{ "error": { "code": "not_found", "message": "Route not found" } }
```

Common codes: `bad_request` (400), `unauthorized` (401), `forbidden` (403),
`not_found` (404), `conflict` (409), `internal` (500). Mock-surface errors
are whatever the route configures — that is the point of the tool — except
unmatched paths (`404` with a descriptive body) and simulated faults.
