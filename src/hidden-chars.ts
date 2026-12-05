/** Hidden-character scan applied to every adapter. @module dsh-format-gate/hidden-chars */

import { FindingCollector } from './rules.ts'
import type { Finding, GateOptions } from './types.ts'

const ZERO_WIDTH: readonly (readonly [number, number])[] = [
  [0x200b, 0x200f],
  [0x2060, 0x2064],
]
const BIDI: readonly (readonly [number, number])[] = [
  [0x202a, 0x202e],
  [0x2066, 0x2069],
]
const NON_BREAKING_SPACES = new Set([0x00a0, 0x2007, 0x202f])

/**
 * Test a codepoint against inclusive ranges.
 * @param code - codepoint.
 * @param ranges - inclusive ranges.
 * @returns whether the codepoint falls inside any range.
 */
function inRanges(code: number, ranges: readonly (readonly [number, number])[]): boolean {
  return ranges.some(([low, high]) => code >= low && code <= high)
}

/**
 * Render a codepoint as its U+ form.
 * @param code - codepoint.
 * @returns the `U+XXXX` label.
 */
function codepoint(code: number): string {
  return `U+${code.toString(16).toUpperCase().padStart(4, '0')}`
}

/**
 * Scan for BOM, zero-width, bidi, control, and non-breaking-space characters.
 * @param source - source text.
 * @param options - gate options.
 * @returns findings in source order.
 */
export function hiddenCharFindings(source: string, options: GateOptions): Finding[] {
  const collector = new FindingCollector(options)
  const lines = source.split('\n')
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const lineNumber = index + 1
    for (let column = 0; column < line.length; column++) {
      const code = line.codePointAt(column) ?? 0
      const position = { line: lineNumber, column: column + 1 }
      if (code === 0xfeff) {
        if (lineNumber === 1 && column === 0) collector.add('hidden-bom', 'U+FEFF byte-order mark', position)
        else collector.add('hidden-zero-width', 'U+FEFF zero-width no-break space', position)
        continue
      }
      if (code === 0x00ad) {
        collector.add('hidden-zero-width', 'U+00AD soft hyphen', position)
        continue
      }
      if (inRanges(code, ZERO_WIDTH)) {
        collector.add('hidden-zero-width', `${codepoint(code)} zero-width character`, position)
        continue
      }
      if (inRanges(code, BIDI)) {
        collector.add('hidden-bidi', `${codepoint(code)} bidi control`, position)
        continue
      }
      if (NON_BREAKING_SPACES.has(code)) {
        collector.add('hidden-nbsp', `${codepoint(code)} non-breaking space`, position)
        continue
      }
      if ((code < 0x20 && code !== 0x09 && code !== 0x0d) || (code >= 0x7f && code <= 0x9f)) {
        collector.add('hidden-controls', `${codepoint(code)} control character`, position)
      }
    }
  }
  return collector.result().findings
}
