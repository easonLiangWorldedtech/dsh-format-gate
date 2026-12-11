import { describe, expect, it } from 'vitest'
import { checkBatch, checkPowerShell, checkShell, shellAdapter } from '../src/shell.ts'

const options = { severities: {}, maxFindings: 20 }

describe('shell scanners', () => {
  it('finds an unterminated double quote', () => {
    expect(checkShell(['echo "hello'].join('\n')).map((issue) => issue.message)).toContain('unterminated double quote')
  })

  it('finds an unterminated heredoc and backtick', () => {
    const heredoc = checkShell(['cat <<EOF', 'body'].join('\n'))
    expect(heredoc.some((issue) => issue.message.includes('unterminated heredoc'))).toBe(true)
    expect(checkShell(['echo `date'].join('\n')).some((issue) => issue.message.includes('backtick'))).toBe(true)
  })

  it('accepts a clean script', () => {
    expect(checkShell(['set -eu', 'echo "ok"'].join('\n'))).toEqual([])
  })

  it('finds PowerShell quote and brace problems', () => {
    expect(
      checkPowerShell(['Write-Host "oops'].join('\n')).some((issue) => issue.message.includes('unterminated')),
    ).toBe(true)
    expect(
      checkPowerShell(['if ($true) {', '  Write-Host ok'].join('\n')).some((issue) =>
        issue.message.includes('unclosed'),
      ),
    ).toBe(true)
    expect(checkPowerShell(['Write-Host ok'].join('\n'))).toEqual([])
  })

  it('finds a batch parenthesis block that never closes', () => {
    const issues = checkBatch(['if exist x (', '  echo yes'].join('\n'))
    expect(issues.some((issue) => issue.message.includes('unclosed parenthesis'))).toBe(true)
  })

  it('gates files with the shell rule ids', async () => {
    const findings = await shellAdapter('sh').gate(['echo "x'].join('\n'), options)
    expect(findings.map((finding) => finding.rule)).toContain('sh-parse')
    expect(findings.map((finding) => finding.rule)).toContain('sh-trailing-newline')
  })
})
describe('scanner false positives', () => {
  it('accepts a single quote inside a double-quoted shell string', () => {
    expect(checkShell('echo "don\'t"\n')).toEqual([])
  })

  it('accepts a heredoc marker inside shell quotes', () => {
    expect(checkShell('echo "a <<EOF"\n')).toEqual([])
    expect(checkShell("echo 'a <<EOF'\n")).toEqual([])
  })

  it('accepts a PowerShell here-string after an assignment', () => {
    expect(checkPowerShell('$s = @"\nline\n"@\n')).toEqual([])
  })

  it('accepts a PowerShell string that spans lines', () => {
    expect(checkPowerShell("$s = 'line1\nline2'\n")).toEqual([])
  })

  it('closes a one-line PowerShell block comment', () => {
    expect(checkPowerShell('<# one line #>\n)')).toHaveLength(1)
  })
})
describe('scanner regressions', () => {
  it('counts a backtick inside double quotes', () => {
    expect(checkShell('echo "`date"\n').length).toBeGreaterThan(0)
  })

  it('counts brackets before a here-string opening', () => {
    expect(checkPowerShell('if ($x) { $s = @"\nline\n"@\n}\n')).toEqual([])
  })

  it('does not read a here-string marker from a comment', () => {
    expect(checkPowerShell('$s = 1 # note @"\n')).toEqual([])
  })
})
