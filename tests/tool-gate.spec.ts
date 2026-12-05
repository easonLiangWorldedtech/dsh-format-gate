import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { PostDecisionLike, PreDecisionLike } from './helpers.ts'
import type { PostToolDecision, PreToolDecision, ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import { resolveConfig } from '../src/config.ts'
import { createRuntime } from '../src/runtime.ts'
import { mountToolGate } from '../src/tool-gate.ts'

type Listener = (exec: ToolExecution, ...rest: unknown[]) => Promise<unknown>

const created: string[] = []

function workspace(): string {
  const directory = mkdtempSync(join(tmpdir(), 'format-gate-listener-'))
  created.push(directory)
  return directory
}

afterEach(() => {
  while (created.length > 0) {
    const directory = created.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

function harness(config = {}) {
  const listeners = new Map<string, Listener>()
  const context = {
    on: (name: string, listener: Listener) => {
      listeners.set(name, listener)
      return () => undefined
    },
    get: () => undefined,
  }
  const ctx = context as unknown as Context
  const runtime = createRuntime(ctx, resolveConfig(config))
  mountToolGate(ctx, runtime)
  return { listeners, runtime }
}

function call(name: string, filePath: string, extra: Record<string, unknown>): ToolExecution {
  const execution = {
    callId: 'call-1',
    rootCallId: 'call-1',
    name,
    arguments: { file_path: filePath, ...extra },
    signal: new AbortController().signal,
    token: Symbol('test'),
  }
  return execution as unknown as ToolExecution
}

function result(overrides: Partial<ToolExecutionResult> = {}): Readonly<ToolExecutionResult> {
  return { isError: false, value: {}, content: [], ...overrides } as Readonly<ToolExecutionResult>
}

describe('pre-execute gate', () => {
  it('denies a write whose markdown would not parse', async () => {
    const { listeners } = harness({ gate: { onToolCalls: true } })
    const listener = listeners.get('tools/pre-execute')
    expect(listener).toBeDefined()
    const decision = await listener!(call('write', 'C:/tmp/a.md', { content: '```ts\n' }), () => Promise.resolve({ kind: 'allow' } as PreToolDecision)) as PreToolDecision
    expect(decision.kind).toBe('deny')
  })

  it('asks when configured and allows a clean payload', async () => {
    const { listeners } = harness({ gate: { onToolCalls: true, on: { error: 'ask' } } })
    const listener = listeners.get('tools/pre-execute')!
    const dirty = await listener(call('write', 'a.md', { content: '```ts\n' })) as PreToolDecision
    expect(dirty.kind).toBe('ask')
    const clean = await listener(call('write', 'a.md', { content: '# ok\n' }), () => Promise.resolve({ kind: 'allow' } as PreToolDecision)) as PreToolDecision
    expect(clean.kind).toBe('allow')
  })

  it('gates an edit by simulating the replacement', async () => {
    const directory = workspace()
    const file = join(directory, 'a.md')
    writeFileSync(file, '# ok\n')
    const { listeners } = harness({ gate: { onToolCalls: true } })
    const listener = listeners.get('tools/pre-execute')!
    const decision = await listener(call('edit', file, { old_string: '# ok', new_string: '```' })) as PreToolDecision
    expect(decision.kind).toBe('deny')
  })

  it('skips unmatched tools and payloads', async () => {
    const { listeners } = harness({ gate: { onToolCalls: true } })
    const listener = listeners.get('tools/pre-execute')!
    const allow = () => Promise.resolve({ kind: 'allow' } as PreToolDecision)
    expect((await listener(call('bash', 'a.md', { content: '```' }), allow) as PreToolDecision).kind).toBe('allow')
    expect((await listener(call('write', 'a.txt', { content: '```' }), allow) as PreToolDecision).kind).toBe('allow')
  })
})

describe('post-execute formatter', () => {
  it('formats the committed file and reports the normalisation', async () => {
    const directory = workspace()
    const file = join(directory, 'a.md')
    writeFileSync(file, '# Title\n\n* item   \n')
    const { listeners } = harness({ gate: { formatOnWrite: true } })
    const listener = listeners.get('tools/post-execute')!
    const decision = await listener(call('write', file, { content: '' }), result(), () => Promise.resolve({ kind: 'accept' } as PostToolDecision)) as PostToolDecision
    expect(decision.kind).toBe('accept')
    expect(readFileSync(file, 'utf8')).toBe('# Title\n\n- item\n')
    expect(JSON.stringify(decision)).toContain('normalised')
  })

  it('leaves the file untouched when formatting is disabled', async () => {
    const directory = workspace()
    const file = join(directory, 'a.md')
    writeFileSync(file, '# Title\n\n* item   \n')
    const { listeners } = harness({ gate: { formatOnWrite: true }, format: { enabled: false } })
    const listener = listeners.get('tools/post-execute')!
    const decision = await listener(call('write', file, { content: '' }), result(), () => Promise.resolve({ kind: 'accept' } as PostToolDecision)) as PostToolDecision
    expect(readFileSync(file, 'utf8')).toBe('# Title\n\n* item   \n')
    expect(JSON.stringify(decision)).not.toContain('normalised')
  })
})

