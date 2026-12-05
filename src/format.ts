/** Prettier formatting entry point. @module dsh-format-gate/format */

import { format as prettierFormat } from 'prettier'
import type { Options, Plugin } from 'prettier'
import type { FormatOptions } from './types.ts'

/**
 * Format one source with a prettier parser.
 * @param source - source text.
 * @param parser - prettier parser name.
 * @param options - width settings.
 * @param plugins - loaded prettier plugins.
 * @returns the formatted source with LF line endings.
 */
export async function formatWithPrettier(source: string, parser: string, options: FormatOptions, plugins: readonly unknown[]): Promise<string> {
  const prettierOptions: Options = {
    parser,
    printWidth: options.printWidth,
    tabWidth: options.tabWidth,
    endOfLine: 'lf',
    plugins: plugins as Plugin[],
  }
  return await prettierFormat(source, prettierOptions)
}

