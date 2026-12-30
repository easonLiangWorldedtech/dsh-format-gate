# dsh-format-gate

English | [中文](README.zh.md)

[![CI](https://github.com/easonLiangWorldedtech/dsh-format-gate/actions/workflows/ci.yml/badge.svg)](https://github.com/easonLiangWorldedtech/dsh-format-gate/actions/workflows/ci.yml)

A DSH bundle plugin that gates and auto-formats Markdown, YAML, and any configured format, including hidden-character checks. The model runs gate and format through the `format_gate` tool; no shell command is needed.

## Screenshots

### Runtime cards

<table>
  <tr><th></th><th>Light</th><th>Dark</th></tr>
  <tr>
    <td>Blocked: 1 error, 1 warning</td>
    <td><img src="docs/assets/preview-runtime-blocked-light-v10.png" width="360" alt="Blocked: 1 error, 1 warning, light"></td>
    <td><img src="docs/assets/preview-runtime-blocked-dark-v10.png" width="360" alt="Blocked: 1 error, 1 warning, dark"></td>
  </tr>
  <tr>
    <td>Warning only: 0 errors, 1 warning</td>
    <td><img src="docs/assets/preview-runtime-warn-light-v10.png" width="360" alt="Warning only: 0 errors, 1 warning, light"></td>
    <td><img src="docs/assets/preview-runtime-warn-dark-v10.png" width="360" alt="Warning only: 0 errors, 1 warning, dark"></td>
  </tr>
  <tr>
    <td>All clean</td>
    <td><img src="docs/assets/preview-runtime-ok-light-v10.png" width="360" alt="All clean, light"></td>
    <td><img src="docs/assets/preview-runtime-ok-dark-v10.png" width="360" alt="All clean, dark"></td>
  </tr>
</table>

### Turn summary cards

<table>
  <tr><th></th><th>Light</th><th>Dark</th></tr>
  <tr>
    <td>Blocked: 1 error, 1 warning</td>
    <td><img src="docs/assets/preview-summary-blocked-light-v10.png" width="360" alt="Blocked: 1 error, 1 warning, light"></td>
    <td><img src="docs/assets/preview-summary-blocked-dark-v10.png" width="360" alt="Blocked: 1 error, 1 warning, dark"></td>
  </tr>
  <tr>
    <td>Warning only: 0 errors, 1 warning</td>
    <td><img src="docs/assets/preview-summary-warn-light-v10.png" width="360" alt="Warning only: 0 errors, 1 warning, light"></td>
    <td><img src="docs/assets/preview-summary-warn-dark-v10.png" width="360" alt="Warning only: 0 errors, 1 warning, dark"></td>
  </tr>
  <tr>
    <td>All clean</td>
    <td><img src="docs/assets/preview-summary-ok-light-v10.png" width="360" alt="All clean, light"></td>
    <td><img src="docs/assets/preview-summary-ok-dark-v10.png" width="360" alt="All clean, dark"></td>
  </tr>
</table>

## What it gives you

- **`format_gate` tool** — gate files and optionally rewrite them with Prettier in process.
- **Hidden-character checks** — BOM, zero-width, bidi, control, and non-breaking-space characters.
- **Tool-call gate** — optionally denies `write`/`edit` calls, plus any tool you list in `gate.tools` (MCP `write_file`, `str_replace_editor`, `run_code` through `kind: virtual`, or an explicit argument mapping), whose payload would fail the rules. Inline source is parsed before it runs, so a syntax error never reaches execution.
- **Post-write formatting** — optionally formats the committed file after a successful `write`/`edit`, with no agent action.
- **Extensible formats** — declare custom formats in the profile patch (`formats`) or register adapters from other plugins; built-ins are Markdown, YAML, JavaScript, TypeScript, JSON, JSONC, CSS, SCSS, Less, HTML, shell (`.sh`, `.bash`, `.zsh`), PowerShell (`.ps1`, `.psm1`, `.psd1`), and batch (`.cmd`, `.bat`).
- **Turn summary card** — after a turn that used `format_gate`, a compact card under the final reply lists the files, error and warning counts, and the rewritten files; each row expands to its findings with a highlighted code line, hovering shows the full list, and clicking a path opens the file.
- **Configurable toggles** — runtime defaults plus per-preset, per-mode (`plan`/`execute`), and per-workspace overrides.

## DSH compatibility

The plugin targets the 0.2 and 0.3 lines: `engines.dsh` is `>=0.2.2-0 <0.4.0`. It is tested against the oldest supported release, the 0.2 alpha line, and the current 0.3 release candidate:

- `0.2.2-rc.5`: source type-checks and the bundle builds; the tool registry still exposes `schemas()`.
- `0.2.3-alpha.4`: full test suite, build, e2e capture, and a real tool-registration boot with the 0.2.3 service set (`systemPrompt`, session data, projection, native registry).
- `0.3.0-rc.4`: the full test suite, build, e2e capture, and the tool-registration boot pass with Cordis 4.2.0 and Schemastery 3.20.0; `ConversationNodeDefinition`, `TurnTailOwnerProps`, `presentationMeta`, and the `conversation.chat.turnTail` slot are unchanged.

The plugin only uses the stable surfaces of that range: `ctx.tools.register`, `defineTool` with `parameters` and `output.schema`, `tools/pre-execute` and `tools/post-execute` waterfalls, the `tool.call.toolview`, `settings.section`, and `plugins.row.config` slots, the `conversation.chat.turnTail` slot with `ConversationNodeDefinition`, and the `window.__ModuleLoader__.load({ id, factory })` client contract. Tests detect the tool-registry projection difference (`schemas()` versus `get()`) so one suite covers both versions.

A new DSH minor may change those surfaces. When it does, the fix is a new release; the plugin does not silently fall back across a breaking change.
## Install

```sh
dsh plugin --profile <name> add dsh-format-gate
dsh --profile <name> --dump-config   # shows the "# == dsh-format-gate" layer
```

From a checkout instead of the registry, run `dsh plugin --profile <name> add <path-to-this-checkout>` or `dsh plugin --profile <name> add git+https://github.com/easonLiangWorldedtech/dsh-format-gate`.

The bundle inserts the `format-gate` row. It requires the DSH tools service and reads `workingDirectory` / `agentPresets` when present.

## Configure

```yaml
- id: format-gate
  config:
    format:
      exclude: ['**/*.anchor.md']
    gate:
      onToolCalls: true
      formatOnWrite: true
      formatOnEdit: range # range | file | off
      formatTiming: on-write # on-write | on-turn-end
      on: { error: deny, warn: ask }
    rules:
      md-crlf: error
      md-trailing-whitespace: off
```

Full configuration, rule catalog, adapter contract, and scope precedence: [SPEC.md](SPEC.md). The model-facing schema lives in [spec/tool.schema.json](spec/tool.schema.json) and is regenerated with `npm run gen-spec` after a build.

## Custom formats

Config-declared formats (`formats` in the profile patch) reuse Prettier parsers; the settings editor for them is hidden until it validates parsers and extensions:

```yaml
- id: format-gate
  config:
    formats:
      - { id: toml, extensions: [toml], parser: toml }
    format:
      plugins: [!!js(import('prettier-plugin-toml')) ]
```

Other plugins can register fully custom adapters:

```js
export function apply(ctx) {
  ctx.effect(() =>
    ctx.formatGate.registerAdapter({
      id: 'ini',
      match: { extensions: ['ini'] },
      gate: (source) =>
        source.includes('\u200b')
          ? [
              {
                rule: 'ini-hidden',
                severity: 'error',
                message: 'hidden character',
              },
            ]
          : [],
      // omit format to stay gate-only
    }),
  )
}
```

## Scope defaults

```yaml
- id: format-gate
  config:
    scopes:
      presets: [{ name: creator, config: { gate: { formatOnWrite: true } } }]
      modes: [{ mode: plan, config: { gate: { onToolCalls: false } } }]
      workspaces: [{ root: C:/work/site, config: { rules: { md-crlf: error } } }]
```

Precedence: defaults < preset < mode < workspace.

## Settings form

`maxFileBytes`, `rules`, `formats`, `format`, `gate`, and `scopes` are volatile config fields. The browser half registers a `settings.section` page titled **Format gate** in the sidebar Settings panel, plus the `plugins.row.config` entry `dsh-format-gate#format-gate` for the Plugins page row.

The page is a stack of cards: Files, Formatting, Tool-call gate, Rules (one selector per rule, grouped by Markdown, YAML, JavaScript / TypeScript, JSON, CSS, HTML, Shell, Hidden characters, Custom formats, with `default` / `off` / `warn` / `error`), and Advanced for the `scopes` overrides. The custom format editor is hidden until it validates parsers and extensions; config-level `formats` still works. See [ROADMAP.md](ROADMAP.md). Checkboxes and selects write immediately; numbers and JSON fields write on blur. Every save applies to the next tool call without remounting the plugin. `enabled`, `toolName`, and `formats` are mount-time fields: edit them in the profile patch, and HMR remounts the plugin.

Shell adapters are gate-only: they check quotes, heredocs, here-strings, and bracket or parenthesis balance, and report `sh-parse`, `ps-parse`, or `cmd-parse`, so no formatter runs for them.

## Web card

The bundle ships a browser half (`dsh.client`, `./client` export) that replaces the generic tool row with a `format gate` card: a pass/fail badge whose colour also drives the card border (green pass, red blocked, muted while running), per-file status chips, error and warning counts coloured when non-zero, green `formatted, changed` marks, and the first findings of each file. The card reads the persisted `presentationMeta` (per-file status, counts, and up to 20 findings per file) and falls back to the rendered result text when a call predates the metadata.

The settings card and the tool card consume only DSH design tokens (`--dsw-alias-*`, `--dsw-radius-*`, `--dsw-font-*`), so a theme or UI plugin that repaints DSH repaints this plugin too. `npm run style:check` fails on any literal colour, unknown token, or font stack that bypasses `--dsw-font-*`, and `npm run visual` (run by `pretest`) fails when the committed previews in `docs/assets` no longer match the components; `npm run preview:update` regenerates them, including PNG screenshots when Edge or Chrome is installed.

Rebuild it with `npm run build`: tsc emits the types, then esbuild bundles `src/client.ts` and wraps it in the client-module factory (`window.__ModuleLoader__.load({ id, factory })`); React comes from the shell through `require`. The build fails when the wrapper does not register the package id or the factory does not export `apply`.

## Development

```sh
npm install
npm run build        # tsc -> lib/
npm test             # vitest
npm run typecheck
npm run gen-spec     # regenerate spec/tool.schema.json (after build)
npm run visual       # compare the README previews with docs/assets
npm run preview:update  # rewrite docs/assets HTML and PNG screenshots
npm run style:check  # reject colours and fonts outside the DSH design tokens
npm run tokens:sync  # refresh scripts/dsh-tokens.json from a DSH checkout
npm run docs:check   # verify the English/Chinese doc pairs stay aligned
npm run preview:live  # capture the real GUI card from a running page (needs --url)
npm run e2e:card     # gate fixtures end to end and capture the rendered card
```

## CI

GitHub Actions runs `npm ci`, `npm run build`, `npm test` (the four gates plus the suite), and `npm run typecheck` on Ubuntu and Windows for every push to `main` and every pull request. `Publish` runs `npm publish --provenance` when a release is published, reading `NPM_TOKEN`.

## Contributing

Issues and pull requests are welcome from anyone: fork the repository, open a pull request, and let CI (the four gates, 78 tests, and the e2e card capture) finish. `main` is protected: a merge needs a pull request plus a green `check (ubuntu-latest)` and `check (windows-latest)`, force pushes and deletions are blocked, and only collaborators with write access can merge.

## License

MIT
