import { describe, expect, it } from 'vitest'
import { summarizeFormatDiff } from '../src/diff.ts'
import { isExcludedPath } from '../src/exclude.ts'

describe('summarizeFormatDiff', () => {
  it('includes line count delta and numbered hunks for small diffs', () => {
    const before = 'const a = { x: 1, y: 2 }\n'
    const after = 'const a = {\n  x: 1,\n  y: 2,\n};\n'
    const notice = summarizeFormatDiff('src/a.ts', 'typescript', before, after)
    expect(notice).toContain('format-gate normalised src/a.ts with the typescript formatter (1 -> 4 lines, +3).')
    expect(notice).toContain('@@ -1,1 +1,4 @@')
    expect(notice).toContain('+ 2:   x: 1,')
  })

  it('reports unchanged line count when only inline formatting changed', () => {
    const before = 'const x={a:1}\n'
    const after = 'const x = { a: 1 };\n'
    const notice = summarizeFormatDiff('src/b.ts', 'typescript', before, after)
    expect(notice).toContain('(1 lines, line count unchanged)')
    expect(notice).toContain('+ 1: const x = { a: 1 };')
  })

  it('collapses large diffs into a re-read warning', () => {
    const before = Array.from({ length: 30 }, (_, i) => `const v${i}=${i}`).join('\n') + '\n'
    const after = Array.from({ length: 30 }, (_, i) => `const v${i} = ${i};`).join('\n') + '\n'
    const notice = summarizeFormatDiff('src/big.ts', 'typescript', before, after, 10)
    expect(notice).toContain('Changed 60 lines (affecting lines 1-30).')
    expect(notice).toContain('re-read src/big.ts before subsequent edits or anchor generation.')
    expect(notice).not.toContain('@@')
  })
})

describe('isExcludedPath', () => {
  it('matches workspace-relative globs, nested patterns, and basenames', () => {
    const root = 'C:/repo'
    expect(isExcludedPath('anchors/index.md', 'C:/repo/anchors/index.md', root, ['anchors/**'])).toBe(true)
    expect(isExcludedPath('docs/foo.anchor.md', 'C:/repo/docs/foo.anchor.md', root, ['*.anchor.md'])).toBe(true)
    expect(isExcludedPath('src/app.ts', 'C:/repo/src/app.ts', root, ['anchors/**', '*.anchor.md'])).toBe(false)
  })
})
