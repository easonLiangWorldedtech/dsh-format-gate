# Roadmap

English | [中文](ROADMAP.zh.md)

Planned work that is not shipped yet. Each item names the shipped state it changes and the acceptance check.

## Custom formats editor

Status: **hidden**. The settings page no longer renders the custom format card; config-level `formats` in the profile patch still builds adapters through the runtime sync.

Why it is hidden:

- The editor accepts any parser name, so a typo (or a parser that needs a prettier plugin) only fails on the next call, as a `parse` finding or `format-failed` report.
- Duplicate extensions are rejected by the registry at runtime instead of at edit time.
- There is no way to check a declared format against a sample file before saving.

Re-enable when:

1. Parser names are validated against the parsers prettier reports, including `format.plugins`.
2. Extension conflicts with built-ins and between entries are rejected before the write.
3. The card offers a check action that gates one sample path with the declared format and shows the findings.
4. Tests cover an invalid parser, a duplicate extension, and a successful round trip.

## Shared plugin distribution

Status: repository only. Not published to npm.

- Publish `dsh-format-gate` with `repository`, `homepage`, and `keywords` filled in.
- Confirm the `engines.dsh` range against the stable DSH release before the first publish.
- Add a Plugin Market index entry (format 1 JSON) and validate it with `@deepseek-ai/dsh-plugin-market-index`.
