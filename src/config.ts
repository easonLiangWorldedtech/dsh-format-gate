/** Plugin configuration schema, defaults, and scope merging. @module dsh-format-gate/config */

import z from '@deepseek-ai/schemastery'
import type { Severity } from './types.ts'

/** Severity a rule can be configured to. */
export type RuleSeverity = Severity | 'off'

/** One config-declared format. */
export interface FormatSpecConfig {
  /** Adapter id, reported as `language`. */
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
}

/** Gate listener settings. */
export interface GateConfig {
  /** Mount the `tools/pre-execute` gate listener. */
  onToolCalls: boolean
  /** Run the formatter after a successful write/edit (no agent action). */
  formatOnWrite: boolean
  /** Tool names the listeners inspect. */
  tools: string[]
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
  extensions: string[]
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
  extensions?: string[]
  maxFileBytes?: number
  rules?: Record<string, RuleSeverity>
  formats?: FormatSpecConfig[]
  format?: Partial<FormatConfig>
  gate?: Partial<Omit<GateConfig, 'on'>> & { on?: Partial<GateConfig['on']> }
  scopes?: Partial<ScopesConfig>
}

const severity = z.union([z.const('off'), z.const('warn'), z.const('error')])

/** Loader schema for the plugin config; defaults match {@link DEFAULT_CONFIG}. */
export const Config = z.object({
  enabled: z.boolean().default(true).description('Master switch for the tool, gate listener, and format-on-write listener.'),
  toolName: z.string().default('format_gate').description('Model-facing tool name.'),
  extensions: z.array(z.string()).default(['md', 'markdown', 'yaml', 'yml']).description('Extensions the built-in adapters claim.'),
  maxFileBytes: z.number().default(1048576).description('Largest file the tool inspects.'),
  rules: z.dict(severity).default({}).description('Severity per rule id; unlisted ids use the catalog default.'),
  formats: z.array(z.object({
    id: z.string().required(),
    extensions: z.array(z.string()).required(),
    parser: z.string(),
    gateRules: z.array(z.union([z.const('parse'), z.const('trailing-newline')])),
  })).default([]).description('Custom formats formatted by prettier parsers.'),
  format: z.object({
    enabled: z.boolean().default(true),
    printWidth: z.number().default(80),
    tabWidth: z.number().default(2),
    plugins: z.array(z.any()).default([]),
  }).default({}).description('Formatter settings and loaded prettier plugins.'),
  gate: z.object({
    onToolCalls: z.boolean().default(false),
    formatOnWrite: z.boolean().default(false),
    tools: z.array(z.string()).default(['write', 'edit']),
    on: z.object({
      error: z.union([z.const('deny'), z.const('ask')]).default('deny'),
      warn: z.union([z.const('ignore'), z.const('ask')]).default('ignore'),
    }).default({}),
  }).default({}).description('Tool-call gate and post-write format listeners.'),
  scopes: z.object({
    presets: z.array(z.object({ name: z.string().required(), config: z.any() })).default([]),
    modes: z.array(z.object({ mode: z.union([z.const('plan'), z.const('execute')]).required(), config: z.any() })).default([]),
    workspaces: z.array(z.object({ root: z.string().required(), config: z.any() })).default([]),
  }).default({}).description('Default config overrides per preset, session mode, and workspace root.'),
})

/** Defaults applied when config omits fields. */
export const DEFAULT_CONFIG: RootConfig = {
  enabled: true,
  toolName: 'format_gate',
  extensions: ['md', 'markdown', 'yaml', 'yml'],
  maxFileBytes: 1048576,
  rules: {},
  formats: [],
  format: { enabled: true, printWidth: 80, tabWidth: 2, plugins: [] },
  gate: { onToolCalls: false, formatOnWrite: false, tools: ['write', 'edit'], on: { error: 'deny', warn: 'ignore' } },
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
    format: { ...base.format, plugins: [...base.format.plugins] },
    gate: { ...base.gate, tools: [...base.gate.tools], on: { ...base.gate.on } },
    scopes: base.scopes,
  }
  for (const override of overrides) {
    if (override.enabled !== undefined) result.enabled = override.enabled
    if (override.toolName !== undefined) result.toolName = override.toolName
    if (override.extensions !== undefined) result.extensions = [...override.extensions]
    if (override.maxFileBytes !== undefined) result.maxFileBytes = override.maxFileBytes
    if (override.rules !== undefined) result.rules = { ...result.rules, ...override.rules }
    if (override.formats !== undefined) result.formats = [...override.formats]
    if (override.format !== undefined) result.format = { ...result.format, ...override.format }
    if (override.gate !== undefined) result.gate = { ...result.gate, ...override.gate, on: { ...result.gate.on, ...(override.gate.on ?? {}) } }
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

