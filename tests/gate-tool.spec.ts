import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

function workspace(): string {
  const directory = mkdtempSync(join(tmpdir(), 'format-gate-tool-'))
  created.push(directory)
  return directory
}

afterEach(() => {
  while (created.length > 0) {
    const directory = created.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

function fakeContext(): Context {
  const context = {
    on: () => () => undefined,
    get: () => undefined,
  }
  return context as unknown as Context
}

function execution(): ToolRunContext {
  const context = {
    callId: 'call-1',
    rootCallId: 'call-1',
    name: 'format_gate',
    arguments: {},
    signal: new AbortController().signal,
    token: Symbol('test'),
  }
  return context as unknown as ToolRunContext
}

function build(config = {}) {
  const runtime = createRuntime(fakeContext(), resolveConfig(config))
  return { runtime, tool: buildGateTool(runtime) }
}

async function run(
  tool: ReturnType<typeof build>['tool'],
  args: { paths: string[]; format?: boolean; rules?: string[] },
) {
  return (await tool.execute(args, execution())) as GateReport
}

describe('format_gate', () => {
  it('carries a code window around each reported finding', async () => {
    const directory = workspace()
    const file = join(directory, 'broken.ts')
    writeFileSync(file, 'export const probe = { a: 1 c: 3 }\n')
    const { tool } = build()
    const report = await run(tool, { paths: [file] })
    const finding = report.files[0]?.findings.find((entry) => entry.severity === 'error')
    expect(finding?.line).toBe(1)
    expect(report.files[0]?.excerpt?.[0]).toMatchObject({ start: 1, line: 1 })
    expect(report.files[0]?.excerpt?.[0]?.lines.join('\n')).toContain('a: 1 c: 3')
    expect(JSON.stringify(report.files[0])).not.toContain('excerpt')
  })

  it('reports a clean markdown file', async () => {
    const directory = workspace()
    const file = join(directory, 'a.md')
    writeFileSync(file, '# Title\n\nBody.\n')
    const { tool } = build()
    const report = await run(tool, { paths: [file] })
    expect(report.ok).toBe(true)
    expect(report.files[0].status).toBe('ok')
    expect(report.files[0].language).toBe('markdown')
    expect(report.files[0].findings).toEqual([])
    expect(report.files[0].formatted).toBe(false)
  })

  it('reports missing and unsupported files without throwing', async () => {
    const directory = workspace()
    const missing = join(directory, 'missing.md')
    const unsupported = join(directory, 'a.txt')
    writeFileSync(unsupported, 'plain\n')
    const { tool } = build()
    const report = await run(tool, { paths: [missing, unsupported] })
    expect(report.ok).toBe(false)
    expect(report.files.map((file) => file.status)).toEqual(['missing', 'unsupported-format'])
  })

  it('auto-formats a supported file when format is true', async () => {
    const directory = workspace()
    const file = join(directory, 'a.md')
    writeFileSync(file, '# Title\n\n* item   \n')
    const { tool } = build()
    const report = await run(tool, { paths: [file], format: true })
    expect(report.files[0].formatted).toBe(true)
    expect(report.files[0].changed).toBe(true)
    expect(readFileSync(file, 'utf8')).toBe('# Title\n\n- item\n')
  })

  it('reports formatter-unsupported for a gate-only adapter', async () => {
    const directory = workspace()
    const file = join(directory, 'a.txt')
    writeFileSync(file, 'plain\n')
    const { runtime, tool } = build()
    runtime.registry.registerAdapter({ id: 'plain', match: { extensions: ['txt'] }, gate: () => [] })
    const report = await run(tool, { paths: [file], format: true })
    expect(report.files[0].language).toBe('plain')
    expect(report.files[0].findings.map((finding) => finding.rule)).toContain('formatter-unsupported')
    expect(report.files[0].formatted).toBe(false)
  })

  it('reports formatting-disabled when the formatter master switch is off', async () => {
    const directory = workspace()
    const file = join(directory, 'a.yaml')
    writeFileSync(file, 'a: 1\n')
    const { tool } = build({ format: { enabled: false } })
    const report = await run(tool, { paths: [file], format: true })
    expect(report.files[0].findings.map((finding) => finding.rule)).toContain('formatting-disabled')
  })

  it('contains a formatter failure as a finding instead of throwing', async () => {
    const directory = workspace()
    const file = join(directory, 'broken.yaml')
    writeFileSync(file, 'a: [1, 2\n')
    const { tool } = build()
    const report = await run(tool, { paths: [file], format: true })
    expect(report.files[0].findings.map((finding) => finding.rule)).toContain('format-failed')
    expect(report.files[0].formatted).toBe(false)
  })

  it('filters findings to requested rules', async () => {
    const directory = workspace()
    const file = join(directory, 'a.md')
    writeFileSync(file, '# a\r\n')
    const { tool } = build()
    const all = await run(tool, { paths: [file] })
    expect(all.files[0].findings.map((finding) => finding.rule)).toContain('md-crlf')
    const filtered = await run(tool, { paths: [file], rules: ['md-heading-jump'] })
    expect(filtered.files[0].findings).toEqual([])
  })

  it('applies configured severities and scoped overrides', async () => {
    const directory = workspace()
    mkdirSync(join(directory, '.git'), { recursive: true })
    const file = join(directory, 'a.md')
    writeFileSync(file, '# a\r\n')
    const { tool } = build({ scopes: { workspaces: [{ root: directory, config: { rules: { 'md-crlf': 'warn' } } }] } })
    const report = await run(tool, { paths: [file] })
    const finding = report.files[0].findings.find((entry) => entry.rule === 'md-crlf')
    expect(finding?.severity).toBe('warn')
  })
})
