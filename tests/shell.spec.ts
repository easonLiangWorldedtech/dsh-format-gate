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
