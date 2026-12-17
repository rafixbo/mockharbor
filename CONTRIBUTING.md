# Contributing to MockHarbor

Thanks for helping make API sandboxing simpler. MockHarbor is a small,
zero-dependency Node.js project, and contributions of every size are welcome:
bug reports, documentation fixes, new recipes, and code.

## Ground rules

- **English only** in code, comments, docs, commit messages, and UI strings.
- **Zero runtime dependencies.** Please do not add packages to run the server,
  CLI, or dashboard. Node.js >= 20 standard library only. Dev-only tooling
  needs a strong justification in the pull request.
- **Original work only.** Do not copy code, text, or artwork from other
  projects. MockHarbor is MIT-licensed; your contribution will be too.
- **Keep the two URL spaces separate.** `/mock/*` is the fake backend under
  test; `/api/*` is the admin surface. Changes should not blur that line.
- **Fail closed on auth.** If an admin token or role check cannot be verified,
  deny the request rather than allowing it.

## Getting set up

```bash
git clone https://github.com/rafixbo/mockharbor.git
cd mockharbor
node --version   # must be >= 20
node src/cli.js serve --port 4340
```

Open http://localhost:4340 for the dashboard. No install step is required.

## Running tests

```bash
npm test
```

Tests use Node's built-in test runner. Please add or update tests for any
behaviour change — especially route matching, template rendering, condition
evaluation, fault injection, and assertion logic, where regressions are easy
to introduce and hard to notice.

## Making changes

1. Fork the repository and create a branch from `main`.
2. Make one logical change per pull request. Small, reviewable diffs merge
   faster than sweeping rewrites.
3. Match the existing style: plain modern JavaScript, small modules under
   `src/`, no build step for the dashboard in `public/`.
4. Update the docs when behaviour changes: `README.md`, `docs/API.md`,
   `docs/USER-GUIDE.md`, and `CHANGELOG.md` (under *Unreleased*) as relevant.
5. Run the full test suite and a quick manual smoke test:
   start the server, create a route, call it under `/mock/*`, and check
   `GET /api/health`.

## Reporting bugs

Open an issue with:

- MockHarbor version (or commit), Node version, and OS.
- How you ran it (Docker, `node src/cli.js serve`, hosted demo).
- The route/collection/scenario configuration involved, with secrets removed.
- The exact request you sent and the response you got, versus what you
  expected.
- Journal entries or logs if they help, again with tokens and personal data
  removed.

## Suggesting features

Open an issue describing the testing problem first and the proposed feature
second. MockHarbor deliberately stays a single-node sandbox; requests that
require clustering, a hosted cloud, or load-testing scale are out of scope
(see the honest limits in the README), but there is plenty of room inside
that boundary.

## Security issues

Do not open a public issue for a vulnerability. Follow [SECURITY.md](SECURITY.md).

## Code of conduct

Be kind, be specific, and assume good faith. Critique code and ideas, not
people. Maintainers may close issues or pull requests that are abusive,
spammy, or unrelated to the project.
