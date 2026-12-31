/** Short-TTL temp cache for rejected large writes so models can patch instead of regenerating. @module dsh-format-gate/drafts */

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

/** Stored metadata for one cached rejected-write draft. */
export interface DraftRecord {
  readonly id: string
  readonly targetPath: string
  readonly resolvedPath: string
  readonly tempPath: string
  expiresAt: number
  timer: ReturnType<typeof setTimeout>
}

/** Snapshot returned when reading a live draft. */
export interface DraftSnapshot {
  readonly id: string
  readonly targetPath: string
  readonly resolvedPath: string
  readonly content: string
  readonly expiresAt: number
}

/** Options controlling whether and how long a rejected write is cached. */
export interface DraftSaveOptions {
  readonly ttlMs: number
  readonly minBytes: number
}

/** Per-runtime short-TTL draft store. */
export interface DraftStore {
  save(
    targetPath: string,
    resolvedPath: string,
    content: string,
    options: DraftSaveOptions,
  ): Promise<{ readonly id: string; readonly expiresAt: number } | undefined>
  get(id: string): Promise<DraftSnapshot | undefined>
  update(id: string, content: string, ttlMs: number): Promise<boolean>
  delete(id: string): Promise<void>
  clearForTarget(resolvedPath: string): Promise<void>
  dispose(): Promise<void>
}

const SENSITIVE_NAME_PATTERNS: readonly RegExp[] = [
  /^\.env(?:\.|$)/i,
  /(?:^|[._-])(?:secret|secrets|credential|credentials|token|password|passwd|private)(?:[._-]|$)/i,
  /\.(?:pem|key|p12|pfx|jks|kdbx)$/i,
  /^id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?$/i,
]

/**
 * Return true when a path looks like a secret/key file that should never be written to temp storage.
 * @param targetPath - raw tool argument path.
 * @param resolvedPath - absolute path on disk.
 * @returns true when caching must be skipped.
 */
export function isSensitivePath(targetPath: string, resolvedPath: string): boolean {
  const names = [basename(targetPath), basename(resolvedPath)]
  return names.some((name) => SENSITIVE_NAME_PATTERNS.some((pattern) => pattern.test(name)))
}

/**
 * Format a millisecond TTL as a compact human label (e.g. `5m`, `30s`).
 * @param ttlMs - TTL in milliseconds.
 * @returns short duration string.
 */
export function formatTtlLabel(ttlMs: number): string {
  if (ttlMs >= 60_000 && ttlMs % 60_000 === 0) return `${ttlMs / 60_000}m`
  if (ttlMs >= 1000) return `${Math.max(1, Math.round(ttlMs / 1000))}s`
  return `${Math.max(1, ttlMs)}ms`
}

/**
 * Create a short-TTL temp draft store backed by an OS temp subdirectory.
 * @param rootDir - optional override directory for tests.
 * @returns the draft store handle.
 */
export function createDraftStore(rootDir = join(tmpdir(), 'dsh-format-gate-drafts')): DraftStore {
  const records = new Map<string, DraftRecord>()
  const byTarget = new Map<string, string>()

  const removeRecord = async (record: DraftRecord): Promise<void> => {
    clearTimeout(record.timer)
    if (records.get(record.id) === record) records.delete(record.id)
    if (byTarget.get(record.resolvedPath) === record.id) byTarget.delete(record.resolvedPath)
    await rm(record.tempPath, { force: true }).catch(() => undefined)
  }

  const scheduleExpiry = (record: DraftRecord, ttlMs: number): void => {
    clearTimeout(record.timer)
    const bounded = Math.max(100, ttlMs)
    record.expiresAt = Date.now() + bounded
    record.timer = setTimeout(() => {
      void removeRecord(record)
    }, bounded)
    record.timer.unref?.()
  }

  return {
    async save(targetPath, resolvedPath, content, options) {
      if (options.ttlMs <= 0) return undefined
      if (Buffer.byteLength(content, 'utf8') < options.minBytes) return undefined
      if (isSensitivePath(targetPath, resolvedPath)) return undefined

      const priorId = byTarget.get(resolvedPath)
      if (priorId !== undefined) {
        const prior = records.get(priorId)
        if (prior !== undefined) await removeRecord(prior)
      }

      const id = `d_${randomBytes(4).toString('hex')}`
      const tempPath = join(rootDir, `${id}.draft`)
      try {
        await mkdir(rootDir, { recursive: true, mode: 0o700 })
        await writeFile(tempPath, content, { encoding: 'utf8', mode: 0o600 })
      } catch {
        return undefined
      }

      const record: DraftRecord = {
        id,
        targetPath,
        resolvedPath,
        tempPath,
        expiresAt: 0,
        timer: setTimeout(() => undefined, 0),
      }
      scheduleExpiry(record, options.ttlMs)
      records.set(id, record)
      byTarget.set(resolvedPath, id)
      return { id, expiresAt: record.expiresAt }
    },

    async get(id) {
      const record = records.get(id)
      if (record === undefined) return undefined
      if (Date.now() >= record.expiresAt) {
        await removeRecord(record)
        return undefined
      }
      try {
        const content = await readFile(record.tempPath, 'utf8')
        return {
          id: record.id,
          targetPath: record.targetPath,
          resolvedPath: record.resolvedPath,
          content,
          expiresAt: record.expiresAt,
        }
      } catch {
        await removeRecord(record)
        return undefined
      }
    },

    async update(id, content, ttlMs) {
      const record = records.get(id)
      if (record === undefined) return false
      if (Date.now() >= record.expiresAt) {
        await removeRecord(record)
        return false
      }
      try {
        await writeFile(record.tempPath, content, { encoding: 'utf8', mode: 0o600 })
        scheduleExpiry(record, ttlMs)
        return true
      } catch {
        return false
      }
    },

    async delete(id) {
      const record = records.get(id)
      if (record !== undefined) await removeRecord(record)
    },

    async clearForTarget(resolvedPath) {
      const id = byTarget.get(resolvedPath)
      if (id === undefined) return
      const record = records.get(id)
      if (record !== undefined) await removeRecord(record)
    },

    async dispose() {
      const all = [...records.values()]
      await Promise.all(all.map((record) => removeRecord(record)))
    },
  }
}
