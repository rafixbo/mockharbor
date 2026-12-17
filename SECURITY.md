# Security Policy

## Supported versions

MockHarbor is a young project. Security fixes are applied to the latest
release on the `main` branch and published as a new release. Older releases
do not receive backported fixes; please upgrade before reporting an issue
that may already be fixed.

| Version | Supported |
| --- | --- |
| Latest release | Yes |
| Older releases | No |

## Reporting a vulnerability

Please **do not open a public GitHub issue** for a security vulnerability.

Instead, report it privately through GitHub's private vulnerability reporting
for this repository (Security tab → "Report a vulnerability"), or contact the
maintainer through the profile at https://github.com/rafixbo.

Include, as far as you can:

- A description of the issue and its impact.
- Steps to reproduce, ideally with a minimal route/configuration example.
- The MockHarbor version or commit, Node version, and how it was deployed
  (Docker, direct Node, behind a proxy).
- Any suggested fix.

You can expect an acknowledgement within a few days. Please give the
maintainer a reasonable window to ship a fix before disclosing publicly.
Reporters who wish to be credited will be named in the release notes.

## Scope and threat model

MockHarbor is a **development and testing sandbox**, not a production API
gateway. Keep that boundary in mind:

- The **admin API** (`/api/*`) can reconfigure every mock, read the request
  journal, and export backups. Anyone who can reach it without credentials
  effectively controls the sandbox. Set `MOCKHARBOR_ADMIN_TOKEN`, bind to
  `127.0.0.1` for local-only use, and put shared deployments behind your own
  authenticated reverse proxy or VPN.
- The **mock surface** (`/mock/*`) is meant to be called by the app under
  test. Auth simulation on mock routes (bearer, API key, basic) exists to
  test client behaviour; it is not a security boundary for real data.
- **Webhook capture** endpoints receive whatever senders post to them.
  Payloads are stored in the journal/store on disk. Do not point real
  production webhooks containing secrets or personal data at a shared
  sandbox.
- **Backups and exports** (JSON, HAR, Postman) can contain captured headers
  and bodies, including tokens your app under test sent. Treat export files
  as sensitive and scrub them before sharing.
- MockHarbor has **zero runtime dependencies**, which keeps the supply-chain
  surface small, but the Node.js runtime and your host still need normal
  patching.

Out of scope: denial of service against a sandbox you exposed publicly
without rate limiting, issues that require already having admin access, and
the in-browser demo mode (which holds data only in the visitor's browser).

## Hardening checklist for shared deployments

1. Set a long, random `MOCKHARBOR_ADMIN_TOKEN`.
2. Use API tokens with the least role needed (viewer < editor < admin).
3. Terminate TLS at a reverse proxy; do not expose plain HTTP beyond a
   trusted network.
4. Back up the data directory, and restrict filesystem access to it.
5. Review the audit log (`GET /api/audit`) after configuration changes.
