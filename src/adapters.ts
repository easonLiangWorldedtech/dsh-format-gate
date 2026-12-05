/** Built-in Markdown/YAML adapters and config-declared adapters. @module dsh-format-gate/adapters */

import type { FormatSpecConfig } from './config.ts'

/**
 * Build an adapter whose gate parses with prettier and reports the script rule ids.
 * @param id - adapter id reported as `language`.
 * @param extensions - lowercase extensions without the dot.
 * @param parser - prettier parser name.
 * @returns the synthesized adapter.
 */
export function scriptAdapter(id: string, extensions: readonly string[], parser: string): FormatAdapter {
  return prettierAdapter(id, extensions, parser, 'js')
}

/**
 * Build an adapter that parses and formats with a prettier parser under its own rule prefix.
 * @param id - adapter id reported as `language`.
 * @param extensions - lowercase extensions without the dot.
 * @param parser - prettier parser name.
 * @param prefix - rule id prefix, producing `<prefix>-parse` and `<prefix>-trailing-newline`.
 * @returns the synthesized adapter.
 */
export function prettierAdapter(
  id: string,
  extensions: readonly string[],
  parser: string,
  prefix: string,
): FormatAdapter {
  const ids = { parse: prefix + '-parse', newline: prefix + '-trailing-newline' }
  return {
    id,
    match: { extensions },
    gate: (source, options) => genericGate(source, options, parser, ['parse', 'trailing-newline'], [], ids),
    format: (source, options) => formatWithPrettier(source, parser, options, []),
  }
}

/**
 * @returns the built-in JSON adapter.
 */
export function jsonAdapter(): FormatAdapter {
  return prettierAdapter('json', ['json', 'webmanifest'], 'json', 'json')
}

/**
 * @returns the built-in JSON-with-comments adapter.
 */
export function jsoncAdapter(): FormatAdapter {
  return prettierAdapter('jsonc', ['jsonc'], 'jsonc', 'json')
}

/**
 * @returns the built-in CSS adapter.
 */
export function cssAdapter(): FormatAdapter {
  return prettierAdapter('css', ['css'], 'css', 'css')
}

/**
 * @returns the built-in SCSS adapter, which shares the CSS rules.
 */
export function scssAdapter(): FormatAdapter {
  return prettierAdapter('scss', ['scss'], 'scss', 'css')
}

/**
 * @returns the built-in Less adapter, which shares the CSS rules.
 */
export function lessAdapter(): FormatAdapter {
  return prettierAdapter('less', ['less'], 'less', 'css')
}

/**
 * @returns the built-in HTML adapter.
 */
export function htmlAdapter(): FormatAdapter {
  return prettierAdapter('html', ['html', 'htm'], 'html', 'html')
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
