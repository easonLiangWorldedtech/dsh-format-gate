# Contributing

Thanks for helping. This page covers the local loop and what a pull request must pass.

## Setup

```sh
npm ci
npm run build
npm test
```

`npm test` runs the gates first (visual, style, build freshness, docs) and then the suite; a red gate is part of the failure.

## What a change needs

- A behaviour change updates its test and `SPEC.md` / `SPEC.zh.md` when the contract moves.
- A UI change regenerates `docs/assets` with `npm run preview:update` and keeps `npm run style:check` green.
- Documentation changes keep the English/Chinese pair aligned; `npm run docs:check` compares headings, fences, and tables.
- Release notes ship as `docs/releases/v<version>.md` plus the mirrored `v<version>.zh.md`.

## Pull requests

1. Fork and branch from `main`.
2. Keep the change focused; unrelated cleanups belong in another pull request.
3. Make sure `npm run build && npm test && npm run e2e:card` passes locally.
4. Open the pull request with the template; CI runs on Ubuntu and Windows.

`main` is protected: merges need a pull request and green `check (ubuntu-latest)` and `check (windows-latest)` checks. Only maintainers can merge; anyone can open an issue or a pull request.

## Reporting bugs

Open an issue with the report template, or use the security policy for vulnerabilities.
