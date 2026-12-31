# dsh-format-gate — specification

English | [中文](SPEC.zh.md)

This document is the contract for the `dsh-format-gate` DSH bundle. The model-facing tool schema in [spec/tool.schema.json](spec/tool.schema.json) is generated from the registered definition; everything else here is normative prose. When this file and the code disagree, this file is the bug report target.

## Identity

| Item              | Value                                                                             |
| ----------------- | --------------------------------------------------------------------------------- |
| Package           | `dsh-format-gate`                                                                 |
| Bundle row id     | `format-gate`                                                                     |
| Plugin name       | `format-gate`                                                                     |
| Injected services | `tools` (plus optional `workingDirectory`, `agentPresets` read through `ctx.get`) |
| Provided service  | `ctx.formatGate` (`FormatGateRegistry`)                                           |
| Tool name         | `format_gate` (overridable with `toolName`)                                       |
| Runner            | Prettier (formatting) and the `yaml` package (YAML gating)                        |

The plugin registers the service, the tool, and up to two listeners inside one fiber; disposal unwinds all of them.

## Tool `format_gate`

Parameters:

| Parameter            | Type       | Required | Meaning                                                                      |
| -------------------- | ---------- | -------- | ---------------------------------------------------------------------------- |
| `paths`              | `string[]` | yes      | Files to gate. Relative paths resolve against the session working directory. |
| `format`             | `boolean`  | no       | Auto-format each file whose adapter has a formatter. Default `false`.        |
| `rules`              | `string[]` | no       | Restrict findings to these rule ids.                                         |
| `maxFindingsPerFile` | `number`   | no       | Findings kept per file. Default `20`.                                        |

Canonical output:

```json
{
  "ok": true,
  "truncated": false,
  "summary": { "files": 1, "errors": 0, "warnings": 1 },
  "files": [
    {
      "path": "C:\\docs\\a.md",
      "language": "markdown",
      "status": "ok",
      "findings": [
        {
          "rule": "md-crlf",
          "severity": "warn",
          "line": 1,
          "column": 1,
          "message": "CRLF line endings"
        }
      ],
      "formatted": false,
      "changed": false
    }
  ]
}
```

- `language` is the resolving adapter id (`markdown`, `yaml`, or a configured/programmatic id).
- `status` is one of `ok`, `missing`, `unreadable`, `too-large`, `unsupported-format`.
- `formatted` is true when the adapter formatter ran; `changed` is true when the rewritten content differs from the file.
- `ok` is true when no error-severity finding was reported.
- `truncated` is true when any finding list hit `maxFindingsPerFile`.

Missing, unreadable, oversized, and unsupported files become findings and statuses; the call never throws for them. Expected failures use `HarnessError` codes raised by the registry.

## Gate rule catalog

| Rule                     | Default | Meaning                                                           |
| ------------------------ | ------- | ----------------------------------------------------------------- |
| `yaml-parse`             | error   | YAML syntax or evaluation error, with line and column when known. |
| `yaml-duplicate-key`     | error   | Duplicate mapping key inside one mapping.                         |
| `yaml-tab-indent`        | warn    | Tab used for indentation outside block-scalar content.            |
| `yaml-trailing-newline`  | warn    | File does not end with a newline.                                 |
| `md-unclosed-fence`      | error   | A fenced code block never closes.                                 |
| `md-heading-jump`        | warn    | Heading depth increases by more than one.                         |
| `md-crlf`                | warn    | File contains CRLF line endings.                                  |
| `md-trailing-whitespace` | warn    | Trailing spaces or tabs, except a two-space hard break.           |
| `hidden-bom`             | warn    | Leading U+FEFF byte-order mark.                                   |
| `hidden-zero-width`      | error   | U+200B–U+200F, U+2060–U+2064, U+00AD, or a mid-document U+FEFF.   |
| `hidden-bidi`            | warn    | U+202A–U+202E or U+2066–U+2069 bidi controls.                     |
| `hidden-controls`        | error   | C0/C1 control characters except tab, CR, and LF.                  |
| `hidden-nbsp`            | warn    | U+00A0, U+2007, or U+202F non-breaking spaces.                    |
| `parse`                  | error   | Generic adapter: source does not parse with its prettier parser.  |
| `trailing-newline`       | warn    | Generic adapter: file does not end with a newline.                |

Status rules that can also be configured: `file-missing`, `file-unreadable`, `file-too-large`, `unsupported-format`, `formatter-unsupported`, `formatting-disabled`, `format-write-failed`.

Every rule accepts `off`, `warn`, or `error` from `rules`, including through scope overrides. All `*-trailing-newline` rules (shell and custom formats included) default to `warn`; set one to `error` to make a missing final newline deny the call. Hidden-character rules are language-independent and run after every adapter gate, including programmatic adapters.

Hidden-character findings carry the codepoint in the message, for example `U+200B zero-width character`.

## Format adapters

```ts
interface FormatAdapter {
  readonly id: string
  readonly match: {
    readonly extensions: readonly string[]
    readonly globs?: readonly string[]
  }
  gate(source: string, options: GateOptions): Finding[] | Promise<Finding[]>
  format?(source: string, options: FormatOptions): string | Promise<string>
  readonly prettierPlugin?: { readonly parsers: Record<string, unknown> }
}
```

- The registry (`ctx.formatGate`) resolves the adapter claiming a path's extension; the longest extension wins and duplicate claims fail at registration.
- Built-in adapters: `markdown` (`.md`, `.markdown`), `yaml` (`.yaml`, `.yml`), `javascript` (`.js`, `.mjs`, `.cjs`, `.jsx`, prettier `babel`), `typescript` (`.ts`, `.mts`, `.cts`, `.tsx`, prettier `typescript`), `json` (`.json`, `.webmanifest`, prettier `json`), `jsonc` (`.jsonc`, prettier `jsonc`), `css` (`.css`), `scss` (`.scss`), `less` (`.less`), `html` (`.html`, `.htm`), `shell` (`.sh`, `.bash`, `.zsh`), `powershell` (`.ps1`, `.psm1`, `.psd1`), and `batch` (`.cmd`, `.bat`). Each reports `<prefix>-parse` and `<prefix>-trailing-newline`, where the prefix is `js`, `json`, `css`, `html`, `sh`, `ps`, or `cmd`. The shell adapters are gate-only and hand-written: they check unterminated quotes, heredocs, here-strings, backtick substitutions, and bracket or parenthesis balance.
- Config-declared adapters (`formats`): `id`, `extensions`, optional `parser` (defaults to `id`), optional `gateRules` (defaults to `parse` and `trailing-newline`). Their formatter is the named prettier parser. The settings page does not edit `formats` while the editor is hidden; declare them in the profile patch.
- Programmatic adapters: `ctx.formatGate.registerAdapter(adapter)` from another plugin; the returned disposer removes the adapter. A programmatic adapter without `format` is gate-only.
- Custom prettier parsers load through `format.plugins` (a cordis.yml `!!js(import('prettier-plugin-x'))` expression is supported) or an adapter's `prettierPlugin`.
- Custom adapter gate findings are re-mapped through the configured severities, so a rule id can be turned off from config.

## Auto-format

Two independent paths:

1. **Agent-invoked:** `format_gate` with `format: true` rewrites every file whose adapter has a formatter. A gate-only adapter reports `formatter-unsupported`; `format.enabled: false` reports `formatting-disabled`. Both are warnings and leave the file untouched.
2. **Post-write (no agent action):** with `gate.formatOnWrite: true`, after a successful `write`/`edit` call in `gate.tools`, the plugin formats the committed file on disk and attaches an `additionalContexts` note with line-count delta plus a compact numbered diff (or a re-read warning when more than 25 lines changed) so the model can track line shifts and snippets. Partial `edit` calls follow `gate.formatOnEdit` (`range` by default, `file`, or `off`), `gate.formatTiming: 'on-turn-end'` defers formatting until `agent/turn-stopping` to eliminate mid-turn drift, and `format.exclude` globs skip auto-formatting while keeping pre-execute gating active. A failed write-back reports in that note and keeps the original tool result.

The formatter delegates to the rest of the `tools/post-execute` waterfall before formatting, keeps a delegated `block` decision unchanged, merges its own notice with delegated additional contexts, skips virtual mappings and `str_replace_editor` view calls, and refuses targets above `maxFileBytes`. Write-back uses a per-call temporary name and preserves the file mode.

Both the pre-execute gate and the post-write formatter resolve the configuration from the call's own path, so a workspace entry can enable, disable, or extend `gate.tools` for that file. A workspace may add a plain tool name or a virtual tool; tools that carry `old_string` and `new_string` are recognised even when the tool is not named `edit`.

Inline gates and the shell scanners are best-effort static checks: a scanner failure allows the call instead of failing the pipeline, and quoted shell text is not treated as syntax.

Formatting resolves the nearest prettier config (`.prettierrc`) for the file and applies it over the configured width settings, so a repository keeps its own style; `endOfLine` defaults to `lf` only when the repository config does not set it. Rewrites are tmp-file plus rename in the same directory; a rename failure is reported, never silently ignored.

## Tool-call gate

With `gate.onToolCalls: true`, `tools/pre-execute` gates the payload of every tool listed in `gate.tools`:

- `write`: gates its `content` argument.
- `edit`: gates the file after simulating the unique `old_string` → `new_string` replacement; a missing file or absent `old_string` skips the gate.
- Other plain names: the target path is `file_path`, `path`, `filePath`, or `target_file`, and the text is `content`, `file_text`, or `text`. This covers MCP `write_file` tools and `str_replace_editor` create; `str_replace_editor` `str_replace` uses `old_str`/`new_str`.
- Object mappings declare their own argument names (`name`, `kind`, `path`, `content`, `old`, `new`).
- `kind: virtual` gates inline source instead of a file: `arg` names the argument (default `code`) and `parser` names the prettier parser (default `typescript`). This covers `run_code` and other tools that execute source text, so a syntax error is denied before the program runs:

```yaml
- id: format-gate
  config:
    gate:
      tools:
        - write
        - edit
        - name: run_code
          kind: virtual
          arg: code
          parser: typescript
        - name: pwsh
          kind: virtual
          arg: command
          parser: ps
        - name: bash
          kind: virtual
          arg: command
          parser: sh
```

- Non-claimed extensions are skipped.

Error findings deny the call, or ask when `gate.on.error: 'ask'`; warning findings ask only when `gate.on.warn: 'ask'`. The reason lists up to ten findings with their rule ids and lines. When a `write` payload of at least `gate.draftBackup.minBytes` (default `1500`) is denied and its filename is not sensitive (`.env`, `*secret*`, `*.key`, `*.pem`, SSH keys), the plugin caches the draft in OS temp storage (`0600`) for `gate.draftBackup.ttlMs` (default `300000`, 5 minutes) and returns a `draft_id`; the model can patch only the offending lines via `format_gate({ draft_id, edits })` instead of regenerating the full file.

The pre-execute decision cannot rewrite arguments (the logged-input contract), so the tool-call path never formats; formatting on write is the post-write path.

## Scope resolution

Effective config = defaults merged with the preset, mode, and workspace overrides, in that order (later wins):

```ts
effectiveConfig = defaults < preset < mode < workspace
```

- `preset`: the session's agent preset name from `ctx.agentPresets.presetForSession(session)`; absent service means the preset axis is inert.
- `mode`: `plan` or `execute`, tracked from the `plan/mode` session event per session; unknown sessions resolve to `execute`.
- `workspace`: the longest configured `scopes.workspaces[].root` containing the file's git root (or its directory when no `.git` is found).

Resolution runs per tool call and per listener decision, so a mode change applies without remounting.

## Configuration

```yaml
enabled: true # master switch; changing it remounts the plugin
toolName: format_gate # changing it remounts the plugin
maxFileBytes: 1048576 # volatile
rules: { <ruleId>: off | warn | error }
formats:
  - { id: toml, extensions: [toml], parser: toml, gateRules: [parse, trailing-newline] }
format:
  enabled: true # auto-format master switch
  printWidth: 80
  tabWidth: 2
  plugins: [] # prettier plugins, usually !!js(import(...))
  exclude: [] # glob patterns skipped by post-write auto-formatting
gate:
  onToolCalls: false # mount the pre-execute gate
  formatOnWrite: true # mount the post-write formatter (default)
  formatOnEdit: range # range | file | off
  formatTiming: on-write # on-write | on-turn-end
  draftBackup: { enabled: true, ttlMs: 300000, minBytes: 1500 }
  tools: [write, edit]
  on: { error: deny, warn: ignore }
scopes:
  presets: [{ name: creator, config: { gate: { formatOnWrite: true } } }]
  modes: [{ mode: plan, config: { gate: { onToolCalls: false } } }]
  workspaces: [{ root: C:/work/site, config: { rules: { md-crlf: error } } }]
```

Only the root fields are validated by the loader schema; scope `config` objects are merged field by field, so unknown keys are ignored. A misspelled root field is rejected by the schema.

### Settings form

`maxFileBytes`, `rules`, `format`, `gate`, and `scopes` are declared `.volatile()`, so the Web settings page renders a `format-gate` form for them and every save is read on the next tool call or listener decision without remounting. `enabled`, `toolName`, and `formats` stay mount-time fields: change them in the profile patch (HMR remounts the plugin).

## Turn summary card

A client definition (`kind: 'formatGate'`) matches `turn/start`, every `tool/result`, and every `tool/ptc-dispatch` whose metadata carries `gate: 'format-gate'`; a PTC dispatch inherits the turn of its recorded parent call, folds the files per path for that turn, and publishes turn-scoped data. The plugin registers one `conversation.chat.turnTail` entry, so the chat renders a compact summary under the closing assistant reply of that turn; a turn without format activity renders nothing. The summary derives from persisted results only, starts no new session event, and the registration is skipped when the chat service is absent.

## Web card

The package declares `dsh.client` (`platform: 'web'`) and exports `./client`. The browser half registers a keyed `tool.call.toolview` entry for the `format_gate` wire name, so a Web row replaces the generic fallback.

Card data comes from two places: the call arguments (`paths` before a result exists) and the persisted `presentationMeta`, which carries `ok` plus, per file, `path`, `language`, `status`, `errors`, `warnings`, `formatted`, `changed`, and up to 20 findings (`rule`, `severity`, `line`, `message`). Missing or malformed metadata falls back to the rendered result text.

The bundle is built as a client-module factory: `window.__ModuleLoader__.load({ id: 'dsh-format-gate', factory: (require) => … })`. The factory runs at materialization, reaches React through the shell-seeded `require`, and exports `name`, `inject`, and `apply`; the build fails when either half of that contract is missing.

## No shell

The tool, the gate, and the post-write formatter run in process: `node:fs` (the tool honors `exec.signal`) plus Prettier and the `yaml` package. No `ctx.shell`, `ctx.subprocess`, or child process is used. Callers do not need a shell to lint or format a file.

## Failure behavior

| Situation                                   | Result                                                                                |
| ------------------------------------------- | ------------------------------------------------------------------------------------- |
| File missing / unreadable                   | `missing` / `unreadable` status with an error finding; call continues                 |
| File above `maxFileBytes`                   | `too-large` status with a warning finding; content not read                           |
| No adapter for the extension                | `unsupported-format` status with a warning finding                                    |
| Adapter has no formatter and `format: true` | `formatter-unsupported` warning; file untouched                                       |
| `format.enabled: false` and `format: true`  | `formatting-disabled` warning; file untouched                                         |
| Adapter gate throws                         | `gate-failed` error finding; the call continues                                       |
| Adapter formatter throws                    | `format-failed` error finding with the formatter message; file untouched              |
| Rewrite fails                               | `format-write-failed` error finding; `ok: false`                                      |
| Post-write rewrite fails                    | Original tool result kept; notice explains the failed write-back                      |
| Duplicate extension claim                   | Registration throws (`registerAdapter`) or the plugin fails to load (built-in/config) |

## Compatibility

`engines.dsh: ">=0.2.2-0 <0.4.0"`; peers `@deepseek-ai/cordis >=4.0.0 <5.0.0`, `@deepseek-ai/dsh-tools >=0.2.2-0 <0.4.0`, `@deepseek-ai/dsh-llm >=0.2.2-0 <0.4.0`.
