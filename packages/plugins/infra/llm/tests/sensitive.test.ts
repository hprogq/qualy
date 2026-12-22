import { describe, expect, it } from 'vitest'
import { sensitiveIn } from '../src/server/sensitive.ts'

// The number is the example printed in GB 11643; the keys have the form their
// issuers give them and open nothing.
const NUMBER = '11010519491231002X'
const key = (head: string, length: number) => head + 'Ab3dEf6h'.repeat(8).slice(0, length)

describe('what is stopped before it is sent to a model', () => {
  it.each([
    ['as it is printed', NUMBER],
    ['in a sentence', `我的证件号码是${NUMBER}，请核对`],
    ['in groups', '110105 19491231 002X'],
    ['with hyphens and a small letter', '110105-19491231-002x'],
    ['in full-width digits', '１１０１０５１９４９１２３１００２Ｘ'],
    ['next to letters', `ID${NUMBER}.`],
  ])('finds an identity number %s', (_, text) => {
    expect(sensitiveIn(text)).toEqual([{ kind: 'identity', excerpt: '1101…002X' }])
  })

  it.each([
    ['a wrong check digit', '110105194912310021'],
    ['a day that does not exist', '110105194902310021'],
    ['a region that does not exist', '990105194912310029'],
    ['more digits around it', `7${NUMBER.slice(0, 17)}0`],
    ['a decimal', `0.${NUMBER.slice(0, 17)}2`],
    ['an order number', '202612231234567890'],
    ['a phone number', '13800138000'],
    ['a person', '张三，计划财务部，2024 年 3 月入职'],
    [
      'an address of a page',
      'https://qualy.example.test/items/019b2f4e-7a11-7c3e-9a53-1f0b6f2f8d10',
    ],
    ['a class name', 'sk-loading-spinner-container-wrapper'],
    ['a word with a mark in it', 'task-2026-12-23-weekly-report-for-the-board'],
  ])('leaves %s alone', (_, text) => {
    expect(sensitiveIn(text)).toEqual([])
  })

  it.each([
    key('sk-', 32),
    key('sk-proj-', 48),
    'AKIA' + 'ABCD1234EFGH5678',
    key('LTAI', 20),
    key('AKID', 32),
    key('AIza', 35),
    key('ghp_', 36),
    key('xoxb-', 24),
    ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', key('', 43)].join('.'),
  ])('finds the key %s', (secret) => {
    const [found, ...more] = sensitiveIn(`put ${secret} into the settings`)
    expect(more).toEqual([])
    expect(found).toEqual({ kind: 'secret', excerpt: secret.slice(0, 7) + '…' })
  })

  it('names each once, in the order they stand, without giving any of them away', () => {
    const secret = key('sk-', 32)
    const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIB\n-----END RSA PRIVATE KEY-----'
    const found = sensitiveIn([secret, NUMBER, pem, NUMBER, secret].join('\n'))
    expect(found).toEqual([
      { kind: 'secret', excerpt: 'sk-Ab3d…' },
      { kind: 'identity', excerpt: '1101…002X' },
      { kind: 'secret', excerpt: 'PRIVATE KEY…' },
    ])
  })

  it('reads the longest input a message may carry without delay', () => {
    const started = performance.now()
    for (const unit of ['sk-', 'eyJ', '1', 'sk-a1', '-----BEGIN RSA ', '110105 '])
      expect(sensitiveIn(unit.repeat(Math.ceil(700_000 / unit.length)))).toEqual([])
    expect(performance.now() - started).toBeLessThan(5_000)
  })
})
