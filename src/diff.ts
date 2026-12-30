/** Compact diff summary for post-format notices so models track line shifts. @module dsh-format-gate/diff */

const DEFAULT_MAX_CHANGED_LINES = 25
const MAX_LINE_CHARS = 160
const MAX_DP_CELLS = 250_000

interface Hunk {
  oldStart: number
  oldCount: number
  newStart: number
  newCount: number
  lines: string[]
}

/**
 * Split text into editor lines, dropping the sentinel empty string after a trailing LF.
 * @param text - source text.
 * @returns array of lines without line terminators.
 */
function splitLines(text: string): string[] {
  if (text.length === 0) return []
  const raw = text.replace(/\r\n/g, '\n').split('\n')
  if (raw.length > 0 && raw[raw.length - 1] === '') raw.pop()
  return raw
}

/**
 * Truncate one diff line so a minified line cannot flood the model context.
 * @param line - line text.
 * @returns line clipped to {@link MAX_LINE_CHARS}.
 */
function clipLine(line: string): string {
  return line.length <= MAX_LINE_CHARS ? line : line.slice(0, MAX_LINE_CHARS - 1) + '…'
}

/**
 * Compute minimal edit ops for a bounded middle slice using LCS DP.
 * @param a - before slice.
 * @param b - after slice.
 * @returns sequence of keep/del/add operations.
 */
function lcsDiff(a: readonly string[], b: readonly string[]): ({ op: 'eq' | 'del' | 'add'; text: string })[] {
  const n = a.length
  const m = b.length
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i -= 1) {
    const row = dp[i]!
    const next = dp[i + 1]!
    const ai = a[i]!
    for (let j = m - 1; j >= 0; j -= 1) {
      row[j] = ai === b[j] ? next[j + 1]! + 1 : Math.max(next[j]!, row[j + 1]!)
    }
  }
  const ops: { op: 'eq' | 'del' | 'add'; text: string }[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ op: 'eq', text: a[i]! })
      i += 1
      j += 1
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      ops.push({ op: 'del', text: a[i]! })
      i += 1
    } else {
      ops.push({ op: 'add', text: b[j]! })
      j += 1
    }
  }
  while (i < n) ops.push({ op: 'del', text: a[i++]! })
  while (j < m) ops.push({ op: 'add', text: b[j++]! })
  return ops
}

/**
 * Group edit operations into compact hunks with 1-based line numbers.
 * @param before - before lines.
 * @param after - after lines.
 * @returns changed hunks and total changed line count.
 */
function computeHunks(before: readonly string[], after: readonly string[]): {
  hunks: Hunk[]
  changedLines: number
  firstNewLine: number
  lastNewLine: number
} {
  let prefix = 0
  const minLen = Math.min(before.length, after.length)
  while (prefix < minLen && before[prefix] === after[prefix]) prefix += 1

  let suffix = 0
  while (
    suffix < minLen - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1
  }

  const midA = before.slice(prefix, before.length - suffix)
  const midB = after.slice(prefix, after.length - suffix)
  if (midA.length === 0 && midB.length === 0) {
    return { hunks: [], changedLines: 0, firstNewLine: 1, lastNewLine: Math.max(1, after.length) }
  }

  // Large middle diffs skip quadratic DP and report the bounding span directly.
  if (midA.length * midB.length > MAX_DP_CELLS) {
    const firstNewLine = prefix + 1
    const lastNewLine = Math.max(firstNewLine, prefix + midB.length)
    return {
      hunks: [
        {
          oldStart: prefix + 1,
          oldCount: midA.length,
          newStart: firstNewLine,
          newCount: midB.length,
          lines: [],
        },
      ],
      changedLines: midA.length + midB.length,
      firstNewLine,
      lastNewLine,
    }
  }

  const ops = lcsDiff(midA, midB)
  const hunks: Hunk[] = []
  let oldLine = prefix + 1
  let newLine = prefix + 1
  let current: Hunk | undefined
  let changedLines = 0
  let firstNewLine = Number.POSITIVE_INFINITY
  let lastNewLine = 0

  for (const item of ops) {
    if (item.op === 'eq') {
      if (current !== undefined) {
        hunks.push(current)
        current = undefined
      }
      oldLine += 1
      newLine += 1
      continue
    }
    if (current === undefined) {
      current = { oldStart: oldLine, oldCount: 0, newStart: newLine, newCount: 0, lines: [] }
    }
    changedLines += 1
    if (item.op === 'del') {
      current.oldCount += 1
      current.lines.push(`- ${clipLine(item.text)}`)
      firstNewLine = Math.min(firstNewLine, newLine)
      lastNewLine = Math.max(lastNewLine, newLine)
      oldLine += 1
    } else {
      current.newCount += 1
      current.lines.push(`+ ${newLine}: ${clipLine(item.text)}`)
      firstNewLine = Math.min(firstNewLine, newLine)
      lastNewLine = Math.max(lastNewLine, newLine)
      newLine += 1
    }
  }
  if (current !== undefined) hunks.push(current)
  if (!Number.isFinite(firstNewLine)) firstNewLine = 1
  if (lastNewLine < firstNewLine) lastNewLine = firstNewLine
  return { hunks, changedLines, firstNewLine, lastNewLine }
}

/**
 * Render a model-facing post-format notice with line-count delta and either a compact diff
 * or a re-read warning when the formatter reflowed too many lines.
 * @param filePath - model-visible path.
 * @param adapterId - formatter adapter id.
 * @param before - pre-format text.
 * @param after - post-format text.
 * @param maxChangedLines - threshold above which hunks collapse into a re-read warning.
 * @returns notice text for `additionalContexts`.
 */
export function summarizeFormatDiff(
  filePath: string,
  adapterId: string,
  before: string,
  after: string,
  maxChangedLines = DEFAULT_MAX_CHANGED_LINES,
): string {
  const beforeLines = splitLines(before)
  const afterLines = splitLines(after)
  const delta = afterLines.length - beforeLines.length
  const lineSummary =
    delta === 0
      ? `${afterLines.length} lines, line count unchanged`
      : `${beforeLines.length} -> ${afterLines.length} lines, ${delta > 0 ? '+' : ''}${delta}`
  const header = `format-gate normalised ${filePath} with the ${adapterId} formatter (${lineSummary}).`

  const { hunks, changedLines, firstNewLine, lastNewLine } = computeHunks(beforeLines, afterLines)
  if (changedLines === 0) return header

  if (changedLines <= maxChangedLines && hunks.every((hunk) => hunk.lines.length > 0)) {
    const rendered = hunks.map(
      (hunk) => `@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@\n${hunk.lines.join('\n')}`,
    )
    return `${header}\n${rendered.join('\n')}`
  }

  return (
    `${header}\n` +
    `Changed ${changedLines} lines (affecting lines ${firstNewLine}-${lastNewLine}). ` +
    `Line numbers and snippets shifted; re-read ${filePath} before subsequent edits or anchor generation.`
  )
}
