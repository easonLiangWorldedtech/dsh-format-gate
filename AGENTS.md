# AGENTS.md

English | [中文](AGENTS.zh.md)

Working agreement for agents editing this repository. The plugin contract lives in [SPEC.md](SPEC.md); this file covers how to change the code safely.

## Commands

```sh
npm ci                 # install the lockfile exactly
npm run build          # tsc -> lib/, then the client bundle
npm test               # pretest gates, then vitest
npm run typecheck      # host and test programs

npm run visual         # previews in docs/assets must match the components
npm run preview:update # regenerate previews and PNG screenshots
npm run style:check    # colours and fonts must come from DSH tokens
npm run build:fresh    # lib/ must be newer than src/
npm run docs:check     # English/Chinese pairs must stay aligned
```

`pretest` runs `visual`, `style:check`, `build:fresh`, and `docs:check` before the suite, so `npm test` fails when any gate is red.

## Code map

| Path                  | Role                                                                       |
| --------------------- | -------------------------------------------------------------------------- |
| `src/index.ts`        | Plugin entry: `name`, `inject`, `Config`, `apply`.                         |
| `src/config.ts`       | Schemastery schema, defaults, live `fieldValue` reads, snapshots.          |
| `src/runtime.ts`      | Adapter registry, mode/preset tracking, scope resolution, adapter sync.    |
| `src/rules.ts`        | Markdown/YAML rules, `FindingCollector`, generic prettier gate.            |
| `src/shell.ts`        | Hand-written shell, PowerShell, and batch scanners.                        |
| `src/hidden-chars.ts` | BOM, zero-width, bidi, control, and non-breaking-space checks.             |
| `src/gate-tool.ts`    | The `format_gate` tool: resolution, gating, formatting, status findings.   |
| `src/tool-gate.ts`    | `tools/pre-execute` gate and `tools/post-execute` formatter.               |
| `src/catalog.ts`      | Rule ids, groups, labels, defaults shared with the Web form.               |
| `src/client.ts`       | Browser half: tool card, settings page, slot registrations, locale wiring. |
| `src/locales.ts`      | `en`, `zh`, and `zh-HK` copy for the client.                               |

## Rules

1. **No shell, no subprocess.** Gating and formatting run in process through `node:fs`, Prettier, and the `yaml` package; the shell scanners are hand-written.
2. **Token-only styling.** The client may use only `--dsw-` tokens with fallbacks; `npm run style:check` rejects literal colours, unknown tokens, and font stacks that bypass `--dsw-font-*`.
3. **Bilingual docs.** `README`, `SPEC`, `ROADMAP`, and `AGENTS` keep a `.zh.md` pair with the same headings, fences, and tables; `npm run docs:check` enforces it.
4. **Build before you claim green.** `lib/` is served from disk, so a stale build shows an old UI; `npm run build:fresh` fails when `src/` is newer.
5. **Registrations are effects.** Slot, tool, and listener contributions go through `ctx.effect` or the registration disposer so disposal unwinds them.
6. **Prettier config is resolved per file.** Formatting reads the nearest `.prettierrc`; do not hardcode repository style in the plugin.
7. **Volatile fields apply live.** `maxFileBytes`, `rules`, `formats`, `format`, `gate`, and `scopes` are editable without remounting; `enabled` and `toolName` are mount-time.
8. **Release flow.** Bump `version`, add `docs/releases/v<version>.md` and the mirrored `v<version>.zh.md` (same headings and bullets), run `npm run build && npm test`, commit, push, then `npm run release:body v<version>` and `gh release create v<version> --notes-file tmp/release-notes/v<version>.md` (Chinese first, then English).

## Definition of done

- `npm run build` and `npm test` pass locally after the final edit.
- A behaviour change updates its test and the SPEC when the contract moves.
- A UI change regenerates `docs/assets` with `npm run preview:update` and keeps the token gate green.
- Release notes exist for the version you tag.
