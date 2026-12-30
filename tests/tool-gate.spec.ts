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
    const decision = (await listener!(call('write', 'C:/tmp/a.md', { content: '```ts\n' }), () =>
      Promise.resolve({ kind: 'allow' } as PreToolDecision),
    )) as PreToolDecision
    expect(decision.kind).toBe('deny')
  })

  it('asks when configured and allows a clean payload', async () => {
    const { listeners } = harness({ gate: { onToolCalls: true, on: { error: 'ask' } } })
    const listener = listeners.get('tools/pre-execute')!
    const dirty = (await listener(call('write', 'a.md', { content: '```ts\n' }))) as PreToolDecision
    expect(dirty.kind).toBe('ask')
    const clean = (await listener(call('write', 'a.md', { content: '# ok\n' }), () =>
      Promise.resolve({ kind: 'allow' } as PreToolDecision),
    )) as PreToolDecision
    expect(clean.kind).toBe('allow')
  })

  it('allows a file without a final newline under the default warning', async () => {
    const { listeners } = harness({ gate: { onToolCalls: true } })
    const listener = listeners.get('tools/pre-execute')!
    const decision = (await listener(
      call('write', 'C:/tmp/a.ps1', { content: 'Write-Output 1' }),
      () => Promise.resolve({ kind: 'allow' } as PreToolDecision),
    )) as PreToolDecision
    expect(decision.kind).toBe('allow')
  })

  it('still denies a missing final newline when configured as an error', async () => {
    const { listeners } = harness({
      rules: { 'ps-trailing-newline': 'error' },
      gate: { onToolCalls: true },
    })
    const listener = listeners.get('tools/pre-execute')!
    const decision = (await listener(
      call('write', 'C:/tmp/a.ps1', { content: 'Write-Output 1' }),
      () => Promise.resolve({ kind: 'allow' } as PreToolDecision),
    )) as PreToolDecision
    expect(decision.kind).toBe('deny')
  })

  it('gates an edit by simulating the replacement', async () => {
    const directory = workspace()
    const file = join(directory, 'a.md')
    writeFileSync(file, '# ok\n')
    const { listeners } = harness({ gate: { onToolCalls: true } })
    const listener = listeners.get('tools/pre-execute')!
    const decision = (await listener(call('edit', file, { old_string: '# ok', new_string: '```' }))) as PreToolDecision
    expect(decision.kind).toBe('deny')
  })

  it('skips unmatched tools and payloads', async () => {
    const { listeners } = harness({ gate: { onToolCalls: true } })
    const listener = listeners.get('tools/pre-execute')!
    const allow = () => Promise.resolve({ kind: 'allow' } as PreToolDecision)
    expect(((await listener(call('bash', 'a.md', { content: '```' }), allow)) as PreToolDecision).kind).toBe('allow')
    expect(((await listener(call('write', 'a.txt', { content: '```' }), allow)) as PreToolDecision).kind).toBe('allow')
  })
})

describe('post-execute formatting', () => {
  const other = { content: [{ type: 'text', text: 'other plugin' }], source: { kind: 'notice' } }

  it('delegates to the next listener and appends its own notice', async () => {
    const directory = workspace()
    const file = join(directory, 'a.md')
    writeFileSync(file, '# Title\n\nline with trailing   \n')
    const { listeners } = harness({ gate: { formatOnWrite: true } })
    const listener = listeners.get('tools/post-execute')!
    const delegated: PostToolDecision = { kind: 'accept', additionalContexts: [other as never] }
    const decision = (await listener(call('write', file, { content: 'x' }), result(), () => Promise.resolve(delegated))) as PostToolDecision
    expect(decision.kind).toBe('accept')
    expect(decision.additionalContexts?.length).toBe(2)
    expect(readFileSync(file, 'utf8')).not.toContain('trailing   ')
  })

  it('skips a read-only str_replace_editor call', async () => {
    const directory = workspace()
    const file = join(directory, 'b.md')
    const original = '# Title\n\nline with trailing   \n'
    writeFileSync(file, original)
    const { listeners } = harness({ gate: { formatOnWrite: true, tools: ['write', 'edit', 'str_replace_editor'] } })
    const listener = listeners.get('tools/post-execute')!
    const delegated: PostToolDecision = { kind: 'accept' }
    const execution = call('str_replace_editor', file, { command: 'view' })
    const decision = (await listener(execution, result(), () => Promise.resolve(delegated))) as PostToolDecision
    expect(decision).toBe(delegated)
    expect(readFileSync(file, 'utf8')).toBe(original)
  })
})
describe('workspace scopes', () => {
  it('lets a workspace enable the tool-call gate', async () => {
    const directory = workspace()
    const file = join(directory, 'bad.md')
    const { listeners } = harness({
      gate: { onToolCalls: false },
      scopes: { workspaces: [{ root: directory, config: { gate: { onToolCalls: true } } }] },
    })
    const listener = listeners.get('tools/pre-execute')!
    const decision = (await listener(call('write', file, { content: '```ts\n' }))) as PreToolDecision
    expect(decision.kind).toBe('deny')
  })
})

describe('virtual gating switches', () => {
  it('leaves a virtual tool allowed while the gate is off', async () => {
    const { listeners } = harness({
      gate: { onToolCalls: false, tools: [{ name: 'run_code', kind: 'virtual', arg: 'code', parser: 'typescript' }] },
    })
    const listener = listeners.get('tools/pre-execute')!
    const execution = {
      callId: 'c',
      rootCallId: 'c',
      name: 'run_code',
      arguments: { code: 'const a = ;' },
      signal: new AbortController().signal,
      token: Symbol('t'),
    } as unknown as ToolExecution
    const decision = (await listener(execution, () => Promise.resolve({ kind: 'allow' } as PreToolDecision))) as PreToolDecision
    expect(decision.kind).toBe('allow')
  })
})

describe('gated tool mappings', () => {
  it('gates an MCP-style write_file call', async () => {
    const { listeners } = harness({
      gate: { onToolCalls: true, tools: ['write', 'edit', 'mcp__filesystem__write_file'] },
    })
    const listener = listeners.get('tools/pre-execute')!
    const execution = {
      callId: 'c',
      rootCallId: 'c',
      name: 'mcp__filesystem__write_file',
      arguments: { path: 'a.md', content: '```ts\n' },
      signal: new AbortController().signal,
      token: Symbol('t'),
    } as unknown as ToolExecution
    const decision = (await listener(execution, () =>
      Promise.resolve({ kind: 'allow' } as PreToolDecision),
    )) as PreToolDecision
    expect(decision.kind).toBe('deny')
  })

  it('gates str_replace_editor create calls', async () => {
    const { listeners } = harness({ gate: { onToolCalls: true, tools: ['write', 'edit', 'str_replace_editor'] } })
    const listener = listeners.get('tools/pre-execute')!
    const execution = {
      callId: 'c',
      rootCallId: 'c',
      name: 'str_replace_editor',
      arguments: { command: 'create', path: 'b.md', file_text: '```ts\n' },
      signal: new AbortController().signal,
      token: Symbol('t'),
    } as unknown as ToolExecution
    const decision = (await listener(execution, () =>
      Promise.resolve({ kind: 'allow' } as PreToolDecision),
    )) as PreToolDecision
    expect(decision.kind).toBe('deny')
  })

  it('gates inline run_code source as TypeScript', async () => {
    const { listeners } = harness({
      gate: {
        onToolCalls: true,
        tools: ['write', { name: 'run_code', kind: 'virtual', arg: 'code', parser: 'typescript' }],
      },
    })
    const listener = listeners.get('tools/pre-execute')!
    const allow = () => Promise.resolve({ kind: 'allow' } as PreToolDecision)
    const broken = {
      callId: 'c',
      rootCallId: 'c',
      name: 'run_code',
      arguments: { code: 'const m = { a: 1 m }' },
      signal: new AbortController().signal,
      token: Symbol('t'),
    } as unknown as ToolExecution
    expect(((await listener(broken, allow)) as PreToolDecision).kind).toBe('deny')
    const clean = {
      callId: 'c',
      rootCallId: 'c',
      name: 'run_code',
      arguments: { code: 'const m = { a: 1 }\n' },
      signal: new AbortController().signal,
      token: Symbol('t'),
    } as unknown as ToolExecution
    expect(((await listener(clean, allow)) as PreToolDecision).kind).toBe('allow')
  })
  it('gates inline PowerShell commands', async () => {
    const { listeners } = harness({
      gate: { onToolCalls: true, tools: ['write', { name: 'pwsh', kind: 'virtual', arg: 'command', parser: 'ps' }] },
    })
    const listener = listeners.get('tools/pre-execute')!
    const allow = () => Promise.resolve({ kind: 'allow' } as PreToolDecision)
    const broken = {
      callId: 'c',
      rootCallId: 'c',
      name: 'pwsh',
      arguments: { command: 'Write-Host "oops' },
      signal: new AbortController().signal,
      token: Symbol('t'),
    } as unknown as ToolExecution
    expect(((await listener(broken, allow)) as PreToolDecision).kind).toBe('deny')
    const clean = {
      callId: 'c',
      rootCallId: 'c',
      name: 'pwsh',
      arguments: { command: 'Write-Host ok' },
      signal: new AbortController().signal,
      token: Symbol('t'),
    } as unknown as ToolExecution
    expect(((await listener(clean, allow)) as PreToolDecision).kind).toBe('allow')
  })
  it('reads a declared argument mapping', async () => {
    const { listeners } = harness({
      gate: {
        onToolCalls: true,
        tools: ['write', { name: 'custom_writer', kind: 'write', path: 'target', content: 'body' }],
      },
    })
    const listener = listeners.get('tools/pre-execute')!
    const execution = {
      callId: 'c',
      rootCallId: 'c',
      name: 'custom_writer',
      arguments: { target: 'c.md', body: '```ts\n' },
      signal: new AbortController().signal,
      token: Symbol('t'),
    } as unknown as ToolExecution
    const decision = (await listener(execution, () =>
      Promise.resolve({ kind: 'allow' } as PreToolDecision),
    )) as PreToolDecision
    expect(decision.kind).toBe('deny')
  })
})
describe('post-execute formatter', () => {
  it('formats the committed file and reports the normalisation', async () => {
    const directory = workspace()
    const file = join(directory, 'a.md')
    writeFileSync(file, '# Title\n\n* item   \n')
    const { listeners } = harness({ gate: { formatOnWrite: true } })
    const listener = listeners.get('tools/post-execute')!
    const decision = (await listener(call('write', file, { content: '' }), result(), () =>
      Promise.resolve({ kind: 'accept' } as PostToolDecision),
    )) as PostToolDecision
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
    const decision = (await listener(call('write', file, { content: '' }), result(), () =>
      Promise.resolve({ kind: 'accept' } as PostToolDecision),
    )) as PostToolDecision
    expect(readFileSync(file, 'utf8')).toBe('# Title\n\n* item   \n')
    expect(JSON.stringify(decision)).not.toContain('normalised')
  })

  it('includes line count and compact diff hunks in the post-format notice', async () => {
    const directory = workspace()
    const file = join(directory, 'a.ts')
    writeFileSync(file, 'const a={x:1}\n')
    const { listeners } = harness({ gate: { formatOnWrite: true } })
    const listener = listeners.get('tools/post-execute')!
    const decision = (await listener(call('write', file, { content: 'const a={x:1}\n' }), result(), () =>
      Promise.resolve({ kind: 'accept' } as PostToolDecision),
    )) as PostToolDecision
    const serialized = JSON.stringify(decision)
    expect(serialized).toContain('line count unchanged')
    expect(serialized).toContain('+ 1: const a = { x: 1 };')
  })

  it('formats only the edited range on edit when formatOnEdit is range (default)', async () => {
    const directory = workspace()
    const file = join(directory, 'range.ts')
    writeFileSync(file, 'const untouched={a:1}\n\nconst edited={b:2}\n\nconst alsoUntouched={c:3}\n')
    const { listeners } = harness({ gate: { formatOnWrite: true, formatOnEdit: 'range' } })
    const listener = listeners.get('tools/post-execute')!
    await listener(
      call('edit', file, { old_string: 'const edited={b:1}', new_string: 'const edited={b:2}' }),
      result(),
      () => Promise.resolve({ kind: 'accept' } as PostToolDecision),
    )
    const after = readFileSync(file, 'utf8')
    expect(after).toContain('const untouched={a:1}')
    expect(after).toContain('const edited = { b: 2 };')
    expect(after).toContain('const alsoUntouched={c:3}')
  })

  it('skips formatting on edit when formatOnEdit is off', async () => {
    const directory = workspace()
    const file = join(directory, 'off.ts')
    const original = 'const x={a:1}\n'
    writeFileSync(file, original)
    const { listeners } = harness({ gate: { formatOnWrite: true, formatOnEdit: 'off' } })
    const listener = listeners.get('tools/post-execute')!
    const delegated: PostToolDecision = { kind: 'accept' }
    const decision = (await listener(
      call('edit', file, { old_string: 'const x={a:0}', new_string: 'const x={a:1}' }),
      result(),
      () => Promise.resolve(delegated),
    )) as PostToolDecision
    expect(decision).toBe(delegated)
    expect(readFileSync(file, 'utf8')).toBe(original)
  })

  it('defers formatting until agent/turn-stopping when formatTiming is on-turn-end', async () => {
    const directory = workspace()
    const file = join(directory, 'deferred.ts')
    writeFileSync(file, 'const x={a:1}\n')
    const { listeners } = harness({ gate: { formatOnWrite: true, formatTiming: 'on-turn-end' } })
    const post = listeners.get('tools/post-execute')!
    const stopping = listeners.get('agent/turn-stopping')!
    expect(stopping).toBeDefined()

    const exec = { ...call('write', file, { content: 'const x={a:1}\n' }), agent: { session: { id: 'sess-1' } } } as unknown as ToolExecution
    const delegated: PostToolDecision = { kind: 'accept' }
    const decision = (await post(exec, result(), () => Promise.resolve(delegated))) as PostToolDecision
    expect(decision).toBe(delegated)
    // Mid-turn: file stays unformatted so line numbers and snippets do not drift.
    expect(readFileSync(file, 'utf8')).toBe('const x={a:1}\n')

    // Turn end: queued file is formatted atomically.
    await (stopping as unknown as (payload: { agent: { session: { id: string } }; turn: number }) => Promise<void>)({
      agent: { session: { id: 'sess-1' } },
      turn: 1,
    })
    expect(readFileSync(file, 'utf8')).toBe('const x = { a: 1 };\n')
  })

  it('skips post-execute formatting for format.exclude matches while pre-execute still gates', async () => {
    const directory = workspace()
    const file = join(directory, 'notes.anchor.md')
    const original = '# Title\n\n* item   \n'
    writeFileSync(file, original)
    const { listeners } = harness({
      gate: { onToolCalls: true, formatOnWrite: true },
      format: { exclude: ['*.anchor.md'] },
    })
    const pre = listeners.get('tools/pre-execute')!
    const post = listeners.get('tools/post-execute')!

    const bad = (await pre(call('write', file, { content: '```ts\n' }), () =>
      Promise.resolve({ kind: 'allow' } as PreToolDecision),
    )) as PreToolDecision
    expect(bad.kind).toBe('deny')

    const delegated: PostToolDecision = { kind: 'accept' }
    const decision = (await post(call('write', file, { content: original }), result(), () =>
      Promise.resolve(delegated),
    )) as PostToolDecision
    expect(decision).toBe(delegated)
    expect(readFileSync(file, 'utf8')).toBe(original)
  })
})
