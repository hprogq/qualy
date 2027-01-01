import { describe, expect, it } from 'vitest'
import { foundIn, leafOfPage, partsOf, partsOfText } from '../src/server/files/book.ts'

// A file as something to read in: where it is cut, and how words are found.

const piece = (text: string, more: object = {}) => ({ part: 1, at: 1, text, ...more })

describe('a file without pages', () => {
  it('is cut where the file has a seam, and where a part is full', () => {
    const long = `${'字'.repeat(900)}\n`.repeat(3)
    const { leaves, outline } = partsOf([
      piece('第一章 总则', { level: 1 }),
      piece(long),
      piece(long),
      piece('工作表二', { part: 2, level: 2 }),
      piece('', {
        part: 2,
        rows: [
          ['姓名', '得 分'],
          ['林知远', '90'],
        ],
      }),
    ])
    expect(leaves.length).toBeGreaterThan(2)
    for (const { text } of leaves) expect(Buffer.byteLength(text)).toBeLessThan(9_000)
    // nothing of it is lost on the way
    expect(
      leaves
        .map(({ text }) => text)
        .join('')
        .match(/字/gu),
    ).toHaveLength(5_400)
    const last = leaves.at(-1)!
    expect(last.text).toBe('## 工作表二\n姓名 | 得 分\n林知远 | 90')
    expect(outline).toEqual([
      { at: 1, title: '第一章 总则' },
      { at: last.at, title: '工作表二' },
    ])
  })

  it('says where there is a picture to look at', () => {
    const { leaves, pictures } = partsOf([piece('盖章页', { picture: 'AAAA' })])
    expect(leaves).toEqual([{ at: 1, text: '盖章页\n[picture]', toLookAt: true }])
    expect(pictures.get(1)).toEqual(['AAAA'])
  })

  it('cuts a text without a single line break as well', () => {
    const { leaves } = partsOfText('字'.repeat(10_000))
    expect(leaves.length).toBeGreaterThan(3)
    expect(leaves.map(({ text }) => text).join('')).toHaveLength(10_000)
  })
})

describe('a page', () => {
  const page = { number: 3, width: 1, height: 1, figures: [], picture: null }
  const line = (text: string, cells?: string[]) => ({
    text,
    place: [0, 0, 1, 1] as const,
    ...(cells ? { cells } : {}),
  })

  it('has its rows as rows, and no words where those it has are not what stands there', () => {
    expect(
      leafOfPage({ ...page, lines: [line('标题'), line('a b', ['a', 'b'])], wordless: null }),
    ).toEqual({ at: 3, text: '标题\na | b', toLookAt: false })
    expect(leafOfPage({ ...page, lines: [line('x#!')], wordless: 'odd' })).toEqual({
      at: 3,
      text: '',
      toLookAt: true,
    })
  })
})

describe('a search', () => {
  const leaves = ['会议室每小时计 0.5 次', '投 影仪\n借用', '投影仪与会议室'].map((text, at) => ({
    at: at + 1,
    text,
    toLookAt: false,
  }))

  const pages = (...wordings: readonly string[]) =>
    foundIn(leaves, wordings, 9).found.map(({ at }) => at)

  it('finds the leaves that have all of the words, however they are spaced or broken', () => {
    expect(pages('投影')).toEqual([2, 3])
    expect(pages('会议 投影')).toEqual([3])
    expect(foundIn(leaves, ['０.５'], 9).found).toEqual([
      { at: 1, around: '会议室每小时计 0.5 次' },
    ])
    expect(pages('  ')).toEqual([])
  })

  it('tries several wordings at once, and says which of them are nowhere', () => {
    expect(pages('借用', '每小时')).toEqual([1, 2])
    expect(foundIn(leaves, ['租借', '借用', '外借'], 9).nowhere).toEqual(['租借', '外借'])
  })

  it('says how much more there is than it tells', () => {
    const { found, more } = foundIn(leaves, ['会议室', '投影'], 1)
    expect([found.map(({ at }) => at), more]).toEqual([[1], 2])
  })
})
