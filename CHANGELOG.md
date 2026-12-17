# Changelog

All notable changes to MockHarbor are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Planned

- WebSocket mock channels alongside SSE streams.
- Record-and-replay proxy mode.
- Signed webhook simulation (HMAC).
- Seeded randomness for reproducible template output.

## [1.0.0] - 2026-12-17

### Added

- Dynamic mock routes under `/mock/*` with `:params` and wildcards.
- Response templates: `{{param.x}}`, `{{query.x}}`, `{{header.x}}`, `{{body.x}}`,
  `{{random}}`, `{{uuid}}`, and `{{now}}`.
- Conditional responses based on query, header, and body matching.
- Stateful CRUD collections with seeded records.
- Scenario sequences for retry and polling tests.
- Fault injection: latency, jitter, error rate, and dropped connections.
- OpenAPI 3 import to generate routes from a specification.
- Request journal with inspection and replay.
- Webhook capture endpoints with forwarding rules.
- Contract assertions with a CI-friendly CLI exit code.
- HAR export for journal entries and Postman export for routes.
- CORS and automatic preflight handling.
- Auth simulation: bearer token, API key, and basic auth.
- Rate-limit simulation with `429` and `Retry-After`.
- Server-sent events (SSE) mock streams.
- GraphQL mocking keyed by operation name.
- Projects with JSON import/export.
- Admin API tokens with viewer/editor/admin roles.
- Audit log for admin changes.
- Backup and restore of the full JSON store.
- CLI: `serve`, `routes list/add`, `import openapi`, `assert`, and `export`.
- Docker image published to `ghcr.io/rafixbo/mockharbor`.
- PWA dashboard with an in-browser demo mode for the hosted demo.
- Zero runtime dependencies; requires Node.js >= 20; default port 4340.
