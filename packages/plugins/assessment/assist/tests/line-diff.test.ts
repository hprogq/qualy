import { describe, expect, it } from 'vitest'
import { DIFF_MOST_LINES, lineDiff } from '../src/client/line-diff.ts'

describe('two sources compared line by line', () => {
  it('keeps what both have and marks what changed', () => {
    expect(lineDiff('a\nb\nc\n', 'a\nB\nc\nd\n')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'removed', text: 'b' },
      { kind: 'added', text: 'B' },
      { kind: 'same', text: 'c' },
      { kind: 'added', text: 'd' },
    ])
  })

  it('says nothing changed when nothing did', () => {
    expect(lineDiff('x\ny', 'x\ny\n')).toEqual([
      { kind: 'same', text: 'x' },
      { kind: 'same', text: 'y' },
    ])
  })

  it('gives up on texts too long to compare at a glance', () => {
    expect(lineDiff('a\n'.repeat(DIFF_MOST_LINES + 1), 'a')).toBeNull()
  })
})
