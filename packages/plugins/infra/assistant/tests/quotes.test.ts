import { describe, expect, it } from 'vitest'
import { alongPart } from '../src/server/log.ts'
import { quoting as quotingIn } from '../src/server/quotes.ts'
import { Prompt } from 'effect/ai'
import { compileAbilities } from '../src/capability.ts'
import { abilityIn } from '../src/testkit.ts'
import { roomTools } from './support/rooms.ts'
import { answers, asks, calls, written, writes } from './support/rows.ts'

// What counts as a person's own words, and what is handed on of them.

const RULES = `（一）会议室预订

普通会议提前一天预订；"重要会议"
可提前三天，每次不超过 1.5 小时。

| 会议室 | 座位 |
| 二楼小会议室 | 8 |
| 三楼大会议室 | 40 |`

/** the words alone, where nothing was looked up and nothing went along */
const quoting = (rows: Parameters<typeof quotingIn>[0]) => {
  const find = quotingIn(rows, { tools: new Map() })
  return (...asked: Parameters<typeof find>) => find(...asked)?.text
}

describe('quoting somebody', () => {
  const find = quoting(written({ says: asks(RULES) }))

  it('gives their passage and not the model’s spelling of it', () => {
    expect(find('普通会议提前一天预订')).toBe('普通会议提前一天预订')
    // joined where the page had broken it, with marks of another kind
    expect(find('“重要会议”可提前三天')).toBe('"重要会议"\n可提前三天')
    expect(find('每次不超过１．５小时。')).toBe('每次不超过 1.5 小时。')
  })

  it('gives the rows of a table with the bars around them', () => {
    const rows = '| 二楼小会议室 | 8 |\n| 三楼大会议室 | 40 |'
    expect(find(rows)).toBe(rows)
    expect(find('二楼小会议室 8\n三楼大会议室 40')).toBe(rows)
    // as far as the cells go that were quoted
    expect(find('二楼小会议室')).toBe('| 二楼小会议室')
    expect(find('8 | 三楼大会议室')).toBe('8 |\n| 三楼大会议室')
  })

  it('takes along the marks it was quoted with, and no others', () => {
    expect(find('（一）会议室预订')).toBe('（一）会议室预订')
    expect(find('一）会议室')).toBe('一）会议室')
    expect(find('提前一天预订；')).toBe('提前一天预订；')
    expect(find('提前一天预订。')).toBe('提前一天预订；')
    expect(find('提前一天预订')).toBe('提前一天预订')
  })

  it('finds nothing that is not there', () => {
    expect(find('提前两天预订')).toBeUndefined()
    // each of them is there, but not as one passage
    expect(find('普通会议可提前三天')).toBeUndefined()
    expect(find('……')).toBeUndefined()
    expect(find('')).toBeUndefined()
  })
})

describe('whose words they are', () => {
  it('counts what was typed, answered and attached', () => {
    const file = { name: '制度.txt', text: '走廊的会议角不用预订。' }
    const find = quoting(
      written(
        {
          says: Prompt.fromMessages([
            Prompt.makeMessage('user', {
              content: [
                Prompt.makePart('text', { text: '按附件来' }),
                alongPart({ files: [file] }),
              ],
            }),
          ]),
          artifact: { text: '按附件来', attachments: [file.name] },
        },
        { says: calls('ask_user', { question: '午休时间算吗？' }) },
        { says: answers('ask_user', { choice: '不算', note: '十二点到一点半不开放' }) },
      ),
    )
    expect(find('按附件来')).toBe('按附件来')
    expect(find('会议角不用预订')).toBe('会议角不用预订')
    expect(find('十二点到一点半不开放')).toBe('十二点到一点半不开放')
    // a choice was worded by whoever asked: it is settled, and no passage of theirs
    expect(find('不算')).toBeUndefined()
    expect(find('不算', { picked: true })).toBe('不算')
    expect(find('午休时间算吗', { picked: true })).toBeUndefined()
    expect(find('制度.txt')).toBeUndefined()
  })

  it('does not count what a model wrote or a tool found', () => {
    const find = quoting(
      written(
        { says: asks('订一间') },
        { says: writes('最多提前三天。') },
        { says: calls('search_rooms', { query: '提前三天' }) },
        { says: answers('search_rooms', { rooms: [{ id: 'r-1', name: '提前三天' }] }) },
      ),
    )
    expect(find('提前三天')).toBeUndefined()
    expect(find('订一间')).toBe('订一间')
  })

  it('says what a passage stands in, where that is not the person’s own message', () => {
    const catalog = compileAbilities([abilityIn(roomTools)])
    const clause = { type: 'office', id: 'o-1', name: '办公区' }
    const files = [
      { name: '制度.txt', text: '走廊的会议角不用预订。' },
      { name: '《公约》第二条', text: '八点以后请保持安静。' },
    ]
    const find = quotingIn(
      written(
        {
          says: Prompt.fromMessages([
            Prompt.makeMessage('user', {
              content: [Prompt.makePart('text', { text: '按这些来' }), alongPart({ files })],
            }),
          ]),
          artifact: {
            text: '按这些来',
            attachments: [
              '制度.txt',
              {
                name: '第二条',
                cite: '《公约》第二条',
                icon: 'scroll-text',
                from: 'rooms/rules',
                id: 'rule-2',
                object: clause,
              },
            ],
          },
        },
        { says: calls('read_booking', { id: 'b-1' }) },
        {
          says: answers('read_booking', {
            id: 'b-1',
            room: '二楼小会议室',
            time: '周三上午十点',
            revision: 1,
            guests: ['甲', '乙'],
          }),
        },
      ),
      catalog,
    )
    expect(find('按这些来')).toEqual({ text: '按这些来' })
    expect(find('会议角不用预订')).toEqual({
      text: '会议角不用预订',
      of: { name: '制度.txt' },
    })
    expect(find('请保持安静')).toEqual({
      text: '请保持安静',
      of: {
        name: '第二条',
        material: { from: 'rooms/rules', id: 'rule-2' },
        object: clause,
      },
    })
    // a tool that says its reader can look something up found it, and no model wrote it
    expect(find('周三上午十点')).toEqual({
      text: '周三上午十点',
      of: {
        name: '二楼小会议室的预订',
        object: { type: 'booking', id: 'b-1', name: '二楼小会议室' },
      },
    })
  })
})
