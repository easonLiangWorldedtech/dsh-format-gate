/** Plugin configuration schema, defaults, live references, and scope merging. @module dsh-format-gate/config */

import z from '@deepseek-ai/schemastery'
import type { Severity } from './types.ts'

/** Severity a rule can be configured to. */
export type RuleSeverity = Severity | 'off'

/** One config-declared format. */
export interface FormatSpecConfig {
  /** Adapter id, reported as language. */
  id: string
  /** Claimed extensions, lowercase without the dot. */
  extensions: string[]
  /** Prettier parser name; defaults to the id. */
  parser?: string
  /** Generic gate rules; defaults to parse plus trailing newline. */
  gateRules?: ('parse' | 'trailing-newline')[]
}

/** Formatter settings. */
export interface FormatConfig {
  enabled: boolean
  printWidth: number
  tabWidth: number
  plugins: unknown[]
  /** Glob patterns skipped by post-write auto-formatting (pre-execute gating still runs). */
  exclude: string[]
}

/** How one gated tool carries its target path and the text it would write. */
export interface GateToolMapping {
  /** Tool name as the registry reports it. */
  name: string
  /** Whether the call writes a file, replaces a substring, or carries inline source. */
  kind?: 'write' | 'edit' | 'virtual'
  /** Argument holding the inline source for a virtual tool; defaults to `code`. */
  arg?: string
  /** Prettier parser for a virtual tool; defaults to `typescript`. */
  parser?: string
  /** Argument holding the target path; defaults to `file_path`, then `path`. */
  path?: string
  /** Argument holding the full text for a write tool. */
  content?: string
  /** Argument holding the replaced text for an edit tool. */
  old?: string
  /** Argument holding the replacement text for an edit tool. */
  new?: string
}

/** One gated tool: its name, or an explicit argument mapping. */
export type GateToolSpec = string | GateToolMapping

/** How post-execute formatting scopes partial `edit` calls. */
export type FormatOnEditMode = 'range' | 'file' | 'off'

/** When post-execute formatting runs relative to the active turn. */
export type FormatTiming = 'on-write' | 'on-turn-end'

/** Short-TTL temp cache settings for rejected large write payloads. */
export interface DraftBackupConfig {
  /** Cache rejected write payloads so models can patch via `format_gate` instead of regenerating. */
  enabled: boolean
  /** Time-to-live in milliseconds before the cached draft is deleted (default 300000 = 5m). */
  ttlMs: number
  /** Minimum UTF-8 byte size of a rejected write payload to cache (default 1500). */
  minBytes: number
}

/** Gate listener settings. */
export interface GateConfig {
  /** Run the tools/pre-execute gate. */
  onToolCalls: boolean
  /** Run the formatter after a successful write/edit (no agent action). */
  formatOnWrite: boolean
  /** Formatting scope for partial edit calls (`range`, `file`, or `off`). */
  formatOnEdit: FormatOnEditMode
  /** When automatic formatting runs (`on-write` immediately, or `on-turn-end` on turn-stopping). */
  formatTiming: FormatTiming
  /** Short-TTL temp backup for rejected large `write` calls. */
  draftBackup: DraftBackupConfig
  /** Tools the listeners inspect; `write` and `edit` are understood by default. */
  tools: GateToolSpec[]
  /** Decisions when findings are present. */
  on: { error: 'deny' | 'ask'; warn: 'ignore' | 'ask' }
}

/** Scope default configs keyed by preset, mode, and workspace. */
export interface ScopesConfig {
  presets: { name: string; config?: PartialConfig }[]
  modes: { mode: 'plan' | 'execute'; config?: PartialConfig }[]
  workspaces: { root: string; config?: PartialConfig }[]
}

/** Complete plugin config after defaults are applied. */
export interface RootConfig {
  enabled: boolean
  toolName: string
  maxFileBytes: number
  rules: Record<string, RuleSeverity>
  formats: FormatSpecConfig[]
  format: FormatConfig
  gate: GateConfig
  scopes: ScopesConfig
}

/** Override fields a preset, mode, or workspace scope may carry. */
export interface PartialConfig {
  enabled?: boolean
  toolName?: string
  maxFileBytes?: number
  rules?: Record<string, RuleSeverity>
  formats?: FormatSpecConfig[]
  format?: Partial<FormatConfig>
  gate?: Partial<Omit<GateConfig, 'on' | 'draftBackup'>> & {
    on?: Partial<GateConfig['on']>
    draftBackup?: Partial<DraftBackupConfig>
  }
  scopes?: Partial<ScopesConfig>
}

/** Live reference to one volatile config field. */
export interface ConfigRef<T> {
  /**
   * @returns the current field value.
   */
  get(): T
}

/** A tuning field: the loader supplies a live reference, programmatic mounts supply the value. */
export type FieldRef<T> = T | ConfigRef<T>

/** Config as the plugin applies it: mount-time fields are values, tuning fields accept either form. */
export interface AppliedConfig {
  enabled: boolean
  toolName: string
  formats: FieldRef<FormatSpecConfig[]>
  maxFileBytes: FieldRef<number>
  rules: FieldRef<Record<string, RuleSeverity>>
  format: FieldRef<FormatConfig>
  gate: FieldRef<GateConfig>
  scopes: FieldRef<ScopesConfig>
}

/**
 * Read a tuning field whether it arrived as a value or a live reference.
 * @param field - the field value.
 * @returns the current value.
 */
export function fieldValue<T>(field: FieldRef<T>): T {
  const candidate = field as { get?: unknown }
  return typeof candidate.get === 'function' ? (field as ConfigRef<T>).get() : (field as T)
}

const severity = z.union([z.const('off'), z.const('warn'), z.const('error')])

/** Loader schema for the plugin config; volatile fields feed the Web settings form. */
export const Config = z.object({
  enabled: z.boolean().default(true).description('Master switch. Changing it remounts the plugin.'),
  toolName: z.string().default('format_gate').description('Model-facing tool name. Changing it remounts the plugin.'),
  maxFileBytes: z.number().default(1048576).volatile().description('Largest file the tool inspects.'),
  rules: z
    .dict(severity)
    .default({})
    .volatile()
    .description('Severity per rule id; unlisted ids use the catalog default.'),
  formats: z
    .array(
      z.object({
        id: z.string().required(),
        extensions: z.array(z.string()).required(),
        parser: z.string(),
        gateRules: z.array(z.union([z.const('parse'), z.const('trailing-newline')])),
      }),
    )
    .default([])
    .volatile()
    .description('Custom formats formatted by prettier parsers; adapters refresh on the next call.'),
  format: z
    .object({
      enabled: z.boolean().default(true),
      printWidth: z.number().default(80),
      tabWidth: z.number().default(2),
      plugins: z.array(z.any()).default([]),
      exclude: z.array(z.string()).default([]),
    })
    .default({})
    .volatile()
    .description('Formatter settings, exclude globs, and loaded prettier plugins.'),
  gate: z
    .object({
      onToolCalls: z.boolean().default(false),
      formatOnWrite: z.boolean().default(true),
      formatOnEdit: z.union([z.const('range'), z.const('file'), z.const('off')]).default('range'),
      formatTiming: z.union([z.const('on-write'), z.const('on-turn-end')]).default('on-write'),
      draftBackup: z
        .object({
          enabled: z.boolean().default(true),
          ttlMs: z.number().default(300000),
          minBytes: z.number().default(1500),
        })
        .default({}),
      tools: z
        .array(
          z.union([
            z.string(),
            z.object({
              name: z.string().required(),
              kind: z.union([z.const('write'), z.const('edit'), z.const('virtual')]),
              arg: z.string(),
              parser: z.string(),
              path: z.string(),
              content: z.string(),
              old: z.string(),
              new: z.string(),
            }),
          ]),
        )
        .default(['write', 'edit']),
      on: z
        .object({
          error: z.union([z.const('deny'), z.const('ask')]).default('deny'),
          warn: z.union([z.const('ignore'), z.const('ask')]).default('ignore'),
        })
        .default({}),
    })
    .default({})
    .volatile()
    .description('Tool-call gate and post-write format listeners.'),
  scopes: z
    .object({
      presets: z.array(z.object({ name: z.string().required(), config: z.any() })).default([]),
      modes: z
        .array(
          z.object({
            mode: z.union([z.const('plan'), z.const('execute')]).required(),
            config: z.any(),
          }),
        )
        .default([]),
      workspaces: z.array(z.object({ root: z.string().required(), config: z.any() })).default([]),
    })
    .default({})
    .volatile()
    .description('Default config overrides per preset, session mode, and workspace root.'),
})

/** Defaults applied when config omits fields. */
export const DEFAULT_CONFIG: RootConfig = {
  enabled: true,
  toolName: 'format_gate',
  maxFileBytes: 1048576,
  rules: {},
  formats: [],
  format: { enabled: true, printWidth: 80, tabWidth: 2, plugins: [], exclude: [] },
  gate: {
    onToolCalls: false,
    formatOnWrite: true,
    formatOnEdit: 'range',
    formatTiming: 'on-write',
    draftBackup: { enabled: true, ttlMs: 300000, minBytes: 1500 },
    tools: ['write', 'edit'],
    on: { error: 'deny', warn: 'ignore' },
  },
  scopes: { presets: [], modes: [], workspaces: [] },
}

/**
 * Merge partial configs over the defaults; later overrides win.
 * @param base - resolved defaults.
 * @param overrides - partial configs in precedence order.
 * @returns the effective config.
 */
export function mergeConfigs(base: RootConfig, overrides: readonly PartialConfig[]): RootConfig {
  const result: RootConfig = {
    ...base,
    rules: { ...base.rules },
    formats: [...base.formats],
    format: { ...base.format, plugins: [...base.format.plugins], exclude: [...base.format.exclude] },
    gate: {
      ...base.gate,
      draftBackup: { ...base.gate.draftBackup },
      tools: base.gate.tools.map((entry) => (typeof entry === 'string' ? entry : { ...entry })),
      on: { ...base.gate.on },
    },
    scopes: base.scopes,
  }
  for (const override of overrides) {
    if (override.enabled !== undefined) result.enabled = override.enabled
    if (override.toolName !== undefined) result.toolName = override.toolName
    if (override.maxFileBytes !== undefined) result.maxFileBytes = override.maxFileBytes
    if (override.rules !== undefined) result.rules = { ...result.rules, ...override.rules }
    if (override.formats !== undefined) result.formats = [...override.formats]
    if (override.format !== undefined)
      result.format = {
        ...result.format,
        ...override.format,
        ...(override.format.exclude !== undefined ? { exclude: [...override.format.exclude] } : {}),
      }
    if (override.gate !== undefined)
      result.gate = {
        ...result.gate,
        ...override.gate,
        draftBackup: { ...result.gate.draftBackup, ...(override.gate.draftBackup ?? {}) },
        on: { ...result.gate.on, ...(override.gate.on ?? {}) },
      }
    if (override.scopes !== undefined) {
      result.scopes = {
        presets: override.scopes.presets ?? [],
        modes: override.scopes.modes ?? [],
        workspaces: override.scopes.workspaces ?? [],
      }
    }
  }
  return result
}

/**
 * Fill defaults and validate a deployment or programmatic config.
 * @param input - validated loader config or a programmatic partial.
 * @returns the complete config.
 */
export function resolveConfig(input: PartialConfig | undefined): RootConfig {
  return mergeConfigs(DEFAULT_CONFIG, [input ?? {}])
}

/**
 * Wrap a plain config in live references, for programmatic mounts and tests.
 * @param root - plain config.
 * @returns the applied config.
 */
export function toAppliedConfig(root: RootConfig): AppliedConfig {
  return {
    enabled: root.enabled,
    toolName: root.toolName,
    formats: { get: () => root.formats },
    maxFileBytes: { get: () => root.maxFileBytes },
    rules: { get: () => root.rules },
    format: { get: () => root.format },
    gate: { get: () => root.gate },
    scopes: { get: () => root.scopes },
  }
}

/**
 * Read every live field into one plain config snapshot.
 * @param applied - applied config.
 * @returns the plain config.
 */
export function snapshotConfig(applied: AppliedConfig): RootConfig {
  return {
    enabled: applied.enabled,
    toolName: applied.toolName,
    maxFileBytes: fieldValue(applied.maxFileBytes),
    rules: fieldValue(applied.rules),
    formats: fieldValue(applied.formats),
    format: fieldValue(applied.format),
    gate: fieldValue(applied.gate),
    scopes: fieldValue(applied.scopes),
  }
}
