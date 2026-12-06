import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import { resolveConfig } from '../src/config.ts'
import { buildGateTool } from '../src/gate-tool.ts'
import { createRuntime } from '../src/runtime.ts'
import type { GateReport } from '../src/types.ts'

const created: string[] = []
afterEach(() => {
  while (created.length > 0) {
    const directory = created.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})
function workspace(): string {
  const directory = mkdtempSync(join(tmpdir(), 'format-gate-range-'))
  created.push(directory)
  return directory
}
function ctx(): Context {
  return { on: () => () => undefined, get: () => undefined } as unknown as Context
}
async function gated(content: string, name: string): Promise<GateReport> {
  const directory = workspace()
  const file = join(directory, name)
  writeFileSync(file, content)
  const runtime = createRuntime(ctx(), resolveConfig({}))
  const tool = buildGateTool(runtime)
  const exec = { callId: 'call-1', rootCallId: 'call-1', name: 'format_gate', arguments: {}, signal: new AbortController().signal, token: Symbol('t') } as unknown as ToolRunContext
  return (await tool.execute({ paths: [file] }, exec)) as GateReport
}
function slice(report: GateReport, rule: string): string {
  const file = report.files[0]!
  const finding = file.findings.find((entry) => entry.rule === rule)!
  const window = (file.excerpt ?? []).find((entry) => entry.line === finding.line)!
  expect(window).toBeDefined()
  const offset = finding.line! - window.start
  const source = window.lines[offset]!
  const column = (window.column ?? 1) - 1
  return source.slice(column, column + (window.length ?? 1))
}

describe('excerpt ranges point at the offending text', () => {
  it('points at the offending character of a parse error', async () => {
    const report = await gated('export const probe = {\n  a: 1 c: 3,\n}\n', 'broken.ts')
    expect(slice(report, 'js-parse')).toBe('c')
  })
  it('points at the trailing spaces of markdown', async () => {
    const report = await gated('# t\n\nline with trailing   \n', 'notes.md')
    expect(slice(report, 'md-trailing-whitespace')).toBe('   ')
  })
  it('keeps the range correct after CJK text', async () => {
    const report = await gated('# 標題\n\n中文行尾空白   \n', 'cjk.md')
    expect(slice(report, 'md-trailing-whitespace')).toBe('   ')
  })
  it('points at a tab indentation column', async () => {
    const report = await gated('a:\n\tb: 1\n', 'tabs.yaml')
    expect(slice(report, 'yaml-tab-indent')).toBe('\t')
  })
})
