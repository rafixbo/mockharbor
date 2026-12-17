# MockHarbor — Research and Rationale

This document explains why MockHarbor exists, what the surrounding landscape
looks like, and where the project deliberately does and does not compete.
Competitor star counts below were verified with the GitHub API (`gh api`) on
**2026-12-17** and are quoted exactly as returned that day; they will drift
over time and should be re-verified before being cited elsewhere.

## The logic

### Problem

Applications integrate with things their authors do not control: payment
providers, messaging platforms, identity services, internal APIs owned by
another team, and — increasingly — tools called by AI agents. The failures
that hurt users live at those boundaries: timeouts, partial outages, duplicate
webhooks, expired tokens, rate limits, malformed payloads, and slow responses
that only appear under real network conditions.

Testing boundary behaviour against real systems is a poor default. Real
sandboxes from providers are often incomplete, rate-limited, shared with
strangers, or unable to produce the failure you need on demand. Production
systems must never be the test fixture. So teams improvise: a static JSON
server for happy paths, a hand-rolled stub for errors, a tunnel plus a
request-bin for webhooks, and tribal knowledge for the rest. The result is
several config formats, several runtimes, and mocks that quietly rot.

### User

The primary user is a developer (or small team) who needs a believable,
controllable fake backend **today**, on a laptop or in CI, without creating
an account or adopting a platform. Secondary users: QA engineers running
contract checks in CI, instructors who need a classroom-safe API, and
AI-agent builders who need deterministic tool environments for evaluation.

### Why now

- **Webhook-heavy integrations.** Payments, chat platforms, CI systems, and
  SaaS products push events to your code. Developing a handler needs a stable
  place for events to land, inspection of what actually arrived, and replay
  while iterating.
- **Contract testing in CI.** Mocks that only respond are half the job; teams
  also want to assert what their code *sent* and fail the build when the
  contract drifts.
- **AI-agent era.** Agents call APIs autonomously and must be evaluated
  against repeatable scenarios, including failures. A deterministic sandbox
  with scenarios, fault injection, and a journal turns "the agent seemed to
  work" into a reproducible test.
- **Local-first / self-hosted devtools.** Developers increasingly prefer tools
  that run locally, work offline, keep data on their own machine, and do not
  require a subscription to test their own code.

### Trend signals — honesty note

The four signals above are qualitative observations about how development
work is changing. In this research run, Reddit, Hacker News, and Product Hunt
were **not directly verified** as sources, so this document does not quote
posts, vote counts, launch rankings, or discussion numbers from them. The
only quantitative evidence cited here is the GitHub star data below, verified
via `gh api` on 2026-12-17. Treat the trend section as reasoning, not as
measured market data.

## Competitor landscape

Star counts verified via `gh api`, 2026-12-17.

| Project | Repository | Stars (2026-12-17) | What it does well | Gap MockHarbor targets |
| --- | --- | ---: | --- | --- |
| Hoppscotch | hoppscotch/hoppscotch | 81132 | Polished API client for sending and inspecting requests; huge community; great for manual exploration. | It is a client, not a programmable mock server: no stateful collections, scenarios, fault injection, or webhook sandbox as a self-hosted service. |
| JSON Server | typicode/json-server | 75751 | Instant REST API from a JSON file; beloved for prototypes and tutorials; near-zero learning curve. | Happy-path CRUD focus. Limited conditions, fault injection, assertions, webhook capture, auth/rate-limit simulation, and admin roles. |
| MSW | mswjs/msw | 18390 | Network-level request interception in browser/Node tests; excellent developer experience inside a test suite. | Lives inside the app/test process rather than as a shared standalone server; not a webhook receiver, team sandbox, or language-agnostic endpoint for mobile/other clients. |
| Mockoon | mockoon/mockoon | 8515 | Friendly desktop app for designing mock APIs with templating and latency; strong local UX. | Desktop-first workflow; a headless, scriptable, CI-and-server-first sandbox with assertions, journal replay, and webhook forwarding is a different centre of gravity. |
| WireMock | wiremock/wiremock | 7472 | Mature, powerful stubbing and verification, especially in JVM ecosystems; rich matching and fault options. | JVM-centric weight and configuration style; heavier to adopt for a quick Node/CI sandbox, and not aimed at a zero-dependency single-process tool with a PWA. |
| Mirage JS | miragejs/miragejs | 5522 | In-browser fake server with models/factories; great for frontend development and tests. | Browser-embedded and JavaScript-app specific; not a shared network service for webhooks, mobile apps, agents, or other languages. |
| Prism | stoplightio/prism | 5090 | Mock and validation server generated from OpenAPI documents; strong spec fidelity. | Spec-first by design: excellent when a complete OpenAPI document exists, less suited to ad-hoc routes, stateful collections, scenarios, and webhook capture without a spec. |

### Reading the table

The landscape splits into three camps: **clients** (Hoppscotch), **in-process
interceptors** (MSW, Mirage JS), and **standalone mock servers** (JSON Server,
Mockoon, WireMock, Prism). Each camp is strong at its centre. The recurring
gap is a single, self-hosted, language-agnostic sandbox that combines:

1. dynamic routes with templates and conditions,
2. stateful collections *and* scripted failure (scenarios, fault injection),
3. webhook capture with forwarding and replay,
4. contract assertions usable as a CI gate,
5. OpenAPI import without being spec-only,
6. a dashboard, an admin API, and a CLI over the same state,
7. zero-dependency operation that a student or a CI job can start in seconds.

That combination — not any single feature — is MockHarbor's reason to exist.
None of the projects above is "bad"; several are excellent and far more mature.
MockHarbor aims at the seam between them.

## Why MockHarbor

- **One process, zero dependencies.** Node.js >= 20 standard library only.
  `docker run` or `node src/cli.js serve` and the sandbox is up on port 4340.
- **Failure is a first-class feature.** Latency, jitter, error rates, dropped
  connections, rate limits, auth failures, and ordered scenarios are
  configuration, not code you write per test.
- **Both directions of traffic.** Outbound calls from your app hit `/mock/*`;
  inbound webhooks land in capture endpoints; the journal records both, with
  replay and HAR/Postman export.
- **Assertions close the loop.** Declaring expected requests and running
  `mockharbor assert` in CI turns a mock into a contract check.
- **Scriptable everywhere.** Dashboard, admin API, and CLI operate on the same
  store, so a human can click and a pipeline can automate without divergence.
- **Honest scope.** Single-node JSON storage, no clustering claims, no
  load-testing claims, and a clearly labelled browser-only demo mode.

## Target users, concretely

| User | Typical job | MockHarbor surface they live in |
| --- | --- | --- |
| Frontend / mobile developer | Build screens against a backend that does not exist yet, including error and empty states. | Dashboard, collections, conditions |
| Backend / platform engineer | Test webhook handlers, retries, idempotency, and provider outages. | Webhook capture, scenarios, fault injection, journal replay |
| QA / CI owner | Fail the build when a client sends the wrong contract. | CLI `assert`, seed files, Docker in CI |
| AI-agent builder | Evaluate tool-calling against deterministic success/failure scenarios. | Scenarios, journal, projects per evaluation |
| Student / teacher / hackathon team | Learn or demo APIs without accounts or cloud setup. | Demo mode, quick start, collections |

## Non-goals

- **Not a production API gateway.** No traffic management, billing, or
  multi-tenant hosting guarantees.
- **Not a load or performance tester.** Fault injection is for correctness,
  not capacity evidence.
- **Not a clustered platform.** Single-node JSON store by design; scale by
  running separate sandboxes, not by sharding one.
- **Not an API client.** MockHarbor serves and records traffic; sending
  exploratory requests is what clients like Hoppscotch are for (the built-in
  try-it panel covers quick checks only).
- **Not a spec authoring tool.** OpenAPI import consumes documents; it does
  not try to replace API design tools.
- **No hosted cloud.** Self-hosted and local-first is the point. The public
  demo is a browser-only simulation, clearly labelled as such.
