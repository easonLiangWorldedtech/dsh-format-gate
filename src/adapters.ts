/** Built-in Markdown/YAML adapters and config-declared adapters. @module dsh-format-gate/adapters */

import type { FormatSpecConfig } from './config.ts'

/** Rule ids a script adapter reports, so JS/TS findings do not collide with custom formats. */
const SCRIPT_RULE_IDS = { parse: 'js-parse', newline: 'js-trailing-newline' }

/**
 * Build an adapter whose gate parses with prettier and reports the script rule ids.
 * @param id - adapter id reported as `language`.
 * @param extensions - lowercase extensions without the dot.
 * @param parser - prettier parser name.
 * @returns the synthesized adapter.
 */
export function scriptAdapter(id: string, extensions: readonly string[], parser: string): FormatAdapter {
  return {
    id,
    match: { extensions },
    gate: (source, options) => genericGate(source, options, parser, ['parse', 'trailing-newline'], [], SCRIPT_RULE_IDS),
    format: (source, options) => formatWithPrettier(source, parser, options, []),
  }
}

/**
 * @returns the built-in JavaScript adapter.
 */
export function javascriptAdapter(): FormatAdapter {
  return scriptAdapter('javascript', ['js', 'mjs', 'cjs', 'jsx'], 'babel')
}

/**
 * @returns the built-in TypeScript adapter.
 */
export function typescriptAdapter(): FormatAdapter {
  return scriptAdapter('typescript', ['ts', 'mts', 'cts', 'tsx'], 'typescript')
}
import { formatWithPrettier } from './format.ts'
import { genericGate, markdownGate, yamlGate } from './rules.ts'
import type { FormatAdapter } from './types.ts'

/**
 * @returns the built-in Markdown adapter.
 */
export function markdownAdapter(): FormatAdapter {
  return {
    id: 'markdown',
    match: { extensions: ['md', 'markdown'] },
    gate: (source, options) => markdownGate(source, options),
    format: (source, options) => formatWithPrettier(source, 'markdown', options, []),
  }
}

/**
 * @returns the built-in YAML adapter.
 */
export function yamlAdapter(): FormatAdapter {
  return {
    id: 'yaml',
    match: { extensions: ['yaml', 'yml'] },
    gate: (source, options) => yamlGate(source, options),
    format: (source, options) => formatWithPrettier(source, 'yaml', options, []),
  }
}

/**
 * Build an adapter declared in Config.formats.
 * @param spec - the format declaration.
 * @param plugins - loaded prettier plugins.
 * @returns the synthesized adapter.
 */
export function configAdapter(spec: FormatSpecConfig, plugins: readonly unknown[]): FormatAdapter {
  const parser = spec.parser ?? spec.id
  const rules = spec.gateRules ?? ['parse', 'trailing-newline']
  return {
    id: spec.id,
    match: { extensions: spec.extensions },
    gate: (source, options) => genericGate(source, options, parser, rules, plugins),
    format: (source, options) => formatWithPrettier(source, parser, options, plugins),
  }
}

