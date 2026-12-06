import { describe, expect, it } from 'vitest'
import { cleanMessage } from '../src/text.ts'

describe('cleanMessage', () => {
  it('drops ANSI colour sequences', () => {
    expect(cleanMessage('\u001B[31mparse failed\u001B[0m')).toBe('parse failed')
  })

  it('keeps the first non-empty line of a code frame', () => {
    const raw = ["',' expected. (1:28)", '> 1 | export const data = { a: 1 b: 2 }', '    |                            ^'].join('\n')
    expect(cleanMessage(raw)).toBe("',' expected. (1:28)")
  })

  it('truncates a very long line', () => {
    const cleaned = cleanMessage('x'.repeat(300))
    expect(cleaned.length).toBe(200)
    expect(cleaned.endsWith('...')).toBe(true)
  })
})
