/**
 * Build the combined GitHub release body for one tag, Chinese first then English.
 *
 * Usage: `node scripts/release-body.mjs v0.16.0` writes `tmp/release-notes/v0.16.0.md`.
 * With no argument it writes every pair.
 */

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const releases = join(root, 'docs', 'releases')
const out = join(root, 'tmp', 'release-notes')
mkdirSync(out, { recursive: true })

const clean = (text) => text
  .split('\n')
  .filter((line) => !/^\[English\]|^English \|/.test(line.trim()))
  .join('\n')
  .replace(/\n{3,}/g, '\n\n')
  .trim()

const dropTitle = (text) => {
  const rows = text.split('\n')
  const index = rows.findIndex((line) => line.trim().length > 0)
  if (index >= 0 && rows[index].startsWith('## dsh-format-gate')) rows.splice(index, 1)
  return rows.join('\n').replace(/^\n+/, '').trim()
}

const tags = process.argv.slice(2)
const selected = tags.length > 0
  ? tags
  : readdirSync(releases).filter((name) => /^v\d+\.\d+\.\d+\.md$/.test(name)).map((name) => name.replace(/\.md$/, ''))

for (const tag of selected) {
  const chinese = clean(readFileSync(join(releases, tag + '.zh.md'), 'utf8'))
  const english = dropTitle(clean(readFileSync(join(releases, tag + '.md'), 'utf8')))
  const target = join(out, tag + '.md')
  writeFileSync(target, chinese + '\n\n---\n\n' + english + '\n')
  console.log('wrote ' + target)
}
