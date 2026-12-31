import { describe, expect, it } from 'vitest'
import { readableBlocks } from '../src/lib/unfinished-markdown.ts'

// A text as it is there after every letter of it. Whatever is still open must
// not stand on the screen as the strokes it is written with, and what was
// readable once must not be taken back.

const WHOLE = [
  '**结论**：三个级别的分值一致。',
  '',
  '1. 国家级第一名 3 分',
  '2. 省部级第一名 `2` 分',
  '',
  '   从第二名起每名递减 0.2 分',
  '',
  '| 级别 | 第一名 |',
  '| --- | --- |',
  '| 国家级 | 3 |',
  '| 市级 | 1 |',
  '',
  '```text',
  'min(due, most)',
  '```',
  '',
  '详见[第五条](https://example.test/5)。',
].join('\n')

describe('a text that is still being written', () => {
  it('is itself once all of it is there', () => {
    expect(readableBlocks(`${WHOLE}\n`)).toEqual([
      '**结论**：三个级别的分值一致。',
      '1. 国家级第一名 3 分\n2. 省部级第一名 `2` 分\n\n   从第二名起每名递减 0.2 分',
      '| 级别 | 第一名 |\n| --- | --- |\n| 国家级 | 3 |\n| 市级 | 1 |',
      '```text\nmin(due, most)\n```',
      '详见[第五条](https://example.test/5)。',
    ])
  })

  it('closes what has only been opened, and leaves out what cannot be read by halves', () => {
    const now = (text: string) => readableBlocks(text).at(-1) ?? ''
    expect(now('**结')).toBe('**结**')
    expect(now('分值为 **')).toBe('分值为 ')
    expect(now('计 `2')).toBe('计 `2`')
    expect(now('~~旧的')).toBe('~~旧的~~')
    // a point without a word, a heading without one
    expect(now('说明：\n\n- ')).toBe('说明：')
    expect(now('说明：\n\n##')).toBe('说明：')
    // a table is one from the line under its head on, and row by row
    expect(now('说明：\n\n| 级别 | 第一')).toBe('说明：')
    expect(now('说明：\n\n| 级别 | 第一名 |\n| --- |')).toBe('说明：')
    expect(now('| 级别 | 第一名 |\n| --- | --- |\n| 国家')).toBe('| 级别 | 第一名 |\n| --- | --- |')
    // also right under the sentence that leads to it
    expect(readableBlocks('分值如下：\n| 级别 | 第一名 |\n| --- |')).toEqual(['分值如下：'])
    expect(readableBlocks('分值如下：\n| 级别 | 第一名 |\n| --- | --- |\n')).toEqual([
      '分值如下：',
      '| 级别 | 第一名 |\n| --- | --- |',
    ])
    // a link is its words until it is known where it leads
    expect(now('详见[第五')).toBe('详见第五')
    expect(now('详见[第五条](https://exam')).toBe('详见第五条')
  })

  it('never takes back a block that was finished, at any letter', () => {
    let before: readonly string[] = []
    for (let at = 1; at <= WHOLE.length; at++) {
      const blocks = readableBlocks(WHOLE.slice(0, at))
      const finished = before.slice(0, -1)
      expect(blocks.slice(0, finished.length)).toEqual(finished)
      // no stroke that is waiting for its pair is left standing at the end
      const last = blocks.at(-1) ?? ''
      expect(last.split('**').length % 2, last).toBe(1)
      before = blocks
    }
  })
})
