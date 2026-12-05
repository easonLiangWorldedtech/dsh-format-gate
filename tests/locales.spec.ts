import { describe, expect, it } from 'vitest'
import { DICTIONARIES, en, RULE_LABELS, zh, zhHK } from '../src/locales.ts'

describe('dictionaries', () => {
  it('keeps every locale on the English key set', () => {
    const keys = Object.keys(en).sort()
    expect(Object.keys(zh).sort()).toEqual(keys)
    expect(Object.keys(zhHK).sort()).toEqual(keys)
    expect(Object.keys(DICTIONARIES).sort()).toEqual(['en', 'zh', 'zh-HK'])
  })

  it('translates the user-visible labels', () => {
    expect(zh.title).toBe('格式门禁')
    expect(zhHK.title).toBe('格式閘門')
    expect(zh.title).not.toBe(en.title)
  })

  it('maps every catalog rule to a dictionary key', () => {
    for (const key of Object.values(RULE_LABELS)) {
      expect(key in en).toBe(true)
    }
  })
})
