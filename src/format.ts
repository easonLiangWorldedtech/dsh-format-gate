/** Prettier formatting entry point. @module dsh-format-gate/format */

import { format as prettierFormat, resolveConfig } from 'prettier'
import type { Options, Plugin } from 'prettier'
import type { FormatOptions } from './types.ts'

/**
 * Read the nearest prettier config for a file, so a repository style wins over the plugin defaults.
 * @param path - absolute file path.
 * @returns the config options, or undefined when the file has none.
 */
export async function resolveFormatOverrides(path: string): Promise<Record<string, unknown> | undefined> {
  const config = await resolveConfig(path)
  return config === null ? undefined : (config as Record<string, unknown>)
}

/**
 * Format one source with a prettier parser.
 * @param source - source text.
 * @param parser - prettier parser name.
 * @param options - width settings.
 * @param plugins - loaded prettier plugins.
 * @returns the formatted source with LF line endings.
 */
export async function formatWithPrettier(
  source: string,
  parser: string,
  options: FormatOptions,
  plugins: readonly unknown[],
): Promise<string> {
  const prettierOptions: Options = {
    parser,
    printWidth: options.printWidth,
    tabWidth: options.tabWidth,
    ...(options.overrides ?? {}),
    ...options.overrides?.endOfLine === undefined ? { endOfLine: 'lf' } : {},
    ...(options.rangeStart !== undefined && options.rangeEnd !== undefined
      ? { rangeStart: options.rangeStart, rangeEnd: options.rangeEnd }
      : {}),
    plugins: plugins as Plugin[],
  }
  return await prettierFormat(source, prettierOptions)
}
