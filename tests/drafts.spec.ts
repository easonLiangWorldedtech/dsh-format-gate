import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { PostToolDecision, PreToolDecision, ToolExecution, ToolExecutionResult, ToolRunContext } from '@deepseek-ai/dsh-tools'
import { resolveConfig } from '../src/config.ts'
import { createDraftStore, isSensitivePath } from '../src/drafts.ts'
import { buildGateTool } from '../src/gate-tool.ts'
import { createRuntime } from '../src/runtime.ts'
import { mountToolGate } from '../src/tool-gate.ts'
import type { GateReport } from '../src/types.ts'

type Listener = (exec: ToolExecution, ...rest: unknown[]) => Promise<unknown>

const created: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  created.push(dir)
  return dir
}

afterEach(() => {
  while (created.length > 0) {
    const dir = created.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

describe('createDraftStore', () => {
  it('skips small payloads and sensitive filenames', async () => {
    const storeDir = makeTempDir('format-gate-draft-store-')
    const store = createDraftStore(storeDir)
    const big = 'x'.repeat(2000)

    expect(await store.save('small.md', join(storeDir, 'small.md'), 'short', { ttlMs: 60_000, minBytes: 1500 })).toBeUndefined()
    expect(await store.save('.env.local', join(storeDir, '.env.local'), big, { ttlMs: 60_000, minBytes: 100 })).toBeUndefined()
    expect(await store.save('api.secret.yaml', join(storeDir, 'api.secret.yaml'), big, { ttlMs: 60_000, minBytes: 100 })).toBeUndefined()
    expect(isSensitivePath('id_ed25519', '/home/user/.ssh/id_ed25519')).toBe(true)
    expect(isSensitivePath('README.md', '/repo/README.md')).toBe(false)

    await store.dispose()
  })

  it('expires cached drafts after TTL and removes the temp file', async () => {
    const storeDir = makeTempDir('format-gate-draft-ttl-')
    const store = createDraftStore(storeDir)
    const saved = await store.save('big.md', join(storeDir, 'big.md'), 'a'.repeat(2000), { ttlMs: 120, minBytes: 100 })
    expect(saved).toBeDefined()
    const tempFile = join(storeDir, `${saved!.id}.draft`)
    expect(existsSync(tempFile)).toBe(true)
    expect((await store.get(saved!.id))?.content.length).toBe(2000)

    await new Promise((resolve) => setTimeout(resolve, 180))
    expect(await store.get(saved!.id)).toBeUndefined()
    expect(existsSync(tempFile)).toBe(false)
    await store.dispose()
  })
})

describe('rejected-write draft patch workflow', () => {
  function setup(config = {}) {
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
    const tool = buildGateTool(runtime)
    mountToolGate(ctx, runtime)
    return { listeners, runtime, tool }
  }

  function runCtx(): ToolRunContext {
    return {
      callId: 'c-1',
      rootCallId: 'c-1',
      name: 'format_gate',
      arguments: {},
      signal: new AbortController().signal,
      token: Symbol('test'),
    } as unknown as ToolRunContext
  }

  it('caches a denied large write and commits it after a targeted draft_id patch', async () => {
    const dir = makeTempDir('format-gate-draft-e2e-')
    const file = join(dir, 'guide.md')
    const body = Array.from({ length: 60 }, (_, i) => `- item ${i + 1} with enough prose to cross the byte threshold`).join('\n')
    const broken = `# Guide\n\n${body}\n\n\`\`\`ts\nconst x = 1\n`

    const { listeners, runtime, tool } = setup({ gate: { onToolCalls: true, formatOnWrite: true } })
    const pre = listeners.get('tools/pre-execute')!
    const decision = (await pre(
      {
        callId: 'w-1',
        rootCallId: 'w-1',
        name: 'write',
        arguments: { file_path: file, content: broken },
        signal: new AbortController().signal,
        token: Symbol('t'),
      } as unknown as ToolExecution,
      () => Promise.resolve({ kind: 'allow' } as PreToolDecision),
    )) as PreToolDecision

    expect(decision.kind).toBe('deny')
    const match = decision.kind === 'deny' ? decision.reason.match(/draft_id: (d_[0-9a-f]+)/) : null
    expect(match).not.toBeNull()
    const draftId = match![1]!

    // Patch only the unclosed fence without regenerating the 60-line file.
    const report = (await tool.execute(
      {
        draft_id: draftId,
        edits: [{ old_string: 'const x = 1\n', new_string: 'const x = 1\n```\n' }],
      },
      runCtx(),
    )) as GateReport

    expect(report.ok).toBe(true)
    expect(report.files[0]?.changed).toBe(true)
    expect(report.files[0]?.formatted).toBe(true)
    expect(existsSync(file)).toBe(true)
    expect(readFileSync(file, 'utf8')).toContain('const x = 1;\n```')

    // Draft is deleted once committed.
    const expired = (await tool.execute({ draft_id: draftId, edits: [] }, runCtx())) as GateReport
    expect(expired.ok).toBe(false)
    expect(expired.files[0]?.findings[0]?.rule).toBe('draft-expired')
    await runtime.drafts.dispose()
  })

  it('clears a cached draft once a normal write succeeds for the same target', async () => {
    const dir = makeTempDir('format-gate-draft-clear-')
    const file = join(dir, 'doc.md')
    const broken = `# Doc\n\n${'word '.repeat(400)}\n\n\`\`\`ts\n`

    const { listeners, runtime } = setup({ gate: { onToolCalls: true, formatOnWrite: true } })
    const pre = listeners.get('tools/pre-execute')!
    const post = listeners.get('tools/post-execute')!
    const denied = (await pre(
      {
        callId: 'w-2',
        rootCallId: 'w-2',
        name: 'write',
        arguments: { file_path: file, content: broken },
        signal: new AbortController().signal,
        token: Symbol('t'),
      } as unknown as ToolExecution,
      () => Promise.resolve({ kind: 'allow' } as PreToolDecision),
    )) as PreToolDecision
    const draftId = denied.kind === 'deny' ? denied.reason.match(/draft_id: (d_[0-9a-f]+)/)?.[1] : undefined
    expect(draftId).toBeDefined()

    await post(
      {
        callId: 'w-3',
        rootCallId: 'w-3',
        name: 'write',
        arguments: { file_path: file, content: '# Fixed\n' },
        signal: new AbortController().signal,
        token: Symbol('t'),
      } as unknown as ToolExecution,
      { isError: false, value: {}, content: [] } as Readonly<ToolExecutionResult>,
      () => Promise.resolve({ kind: 'accept' } as PostToolDecision),
    )

    expect(await runtime.drafts.get(draftId!)).toBeUndefined()
    await runtime.drafts.dispose()
  })
})
