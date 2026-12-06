/**
 * Style gate: the browser half may only use DSH design tokens for colour and fonts.
 *
 * Fails when `src/client.ts` references a `--dsw-*` name missing from the committed token snapshot
 * (`scripts/dsh-tokens.json`, refreshed by `npm run tokens:sync`), when a colour literal is not a
 * `var(--dsw-…, fallback)` fallback, or when a font stack bypasses the type tokens.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const snapshot = JSON.parse(readFileSync(join(root, 'scripts', 'dsh-tokens.json'), 'utf8'))
const known = new Set(Object.keys(snapshot.tokens))
const sources = ['src/client.ts', 'src/client-turn.ts'].map((name) => readFileSync(join(root, name), 'utf8'))
const source = sources.join('\n')

function lineOf(index) {
  return source.slice(0, index).split('\n').length
}

function enclosedByTokenFallback(index) {
  let depth = 0
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const char = source[cursor]
    if (char === ')') depth += 1
    else if (char === '(') {
      if (depth === 0) return /^var\(--dsw-[a-z0-9-]+,\s*$/.test(source.slice(Math.max(0, cursor - 3), index))
      depth -= 1
    }
  }
  return false
}

const problems = []
for (const match of source.matchAll(/var\((--dsw-[a-z0-9-]+)/g)) {
  if (!known.has(match[1])) problems.push(lineOf(match.index) + ': unknown token ' + match[1])
}
for (const match of source.matchAll(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g)) {
  if (!enclosedByTokenFallback(match.index)) problems.push(lineOf(match.index) + ': literal colour ' + match[0] + ' is not a token fallback')
}
for (const match of source.matchAll(/fontFamily:\s*'([^']*)'/g)) {
  if (!match[1].startsWith('var(--dsw-')) problems.push(lineOf(match.index) + ': font stack bypasses the type tokens: ' + match[1])
}

if (problems.length > 0) {
  console.error('style gate failed:')
  for (const problem of problems) console.error('  ' + problem)
  process.exitCode = 1
} else {
  console.log('style gate: ' + known.size + ' tokens known, client styles are token-only')
}
