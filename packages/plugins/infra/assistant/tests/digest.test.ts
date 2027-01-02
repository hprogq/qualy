import { beforeAll, describe, expect, it } from 'vitest'
import { Prompt } from 'effect/ai'
import { compileAbilities } from '../src/capability.ts'
import { cutAt, digestIn, type Digest } from '../src/server/digest.ts'
import { opening, silent } from '../src/server/log.ts'
import { transcript, type Standing } from '../src/server/transcript.ts'
import { blank } from '../src/server/work.ts'
import { abilityIn } from '../src/testkit.ts'
import { answers, asks, calls, kept, written, writes, type Row } from './support/rows.ts'
import { installWords, roomTools } from './support/rooms.ts'

// The earlier part of a long conversation, told in notes (src/server/digest.ts).

beforeAll(installWords)

const ROOMS = 'rooms.booking'
const catalog = compileAbilities([abilityIn(roomTools)])
const digested = (over: Partial<Digest> = {}): Row => ({
  says: silent,
  artifact: { digest: { upTo: 5, notes: '二楼小会议室可坐 10 人', uses: [ROOMS], ...over } },
})
const read = (at: number) => [
  { says: calls('read_booking', { id: `b-${String(at)}` }) },
  { says: answers('read_booking', { id: `b-${String(at)}`, room: '长'.repeat(12_000) }) },
]

describe('where a conversation is cut', () => {
  const cut = (...rows: readonly Row[]) => cutAt(written(...rows))

  it('keeps the last of it whole, and no result without its call', () => {
    // 36 KB each: one more than the last would be too much
    const rows = [{ says: asks('都看看') }, ...read(1), ...read(2), ...read(3)]
    expect(cut(...rows)).toBe(5)
    // something the platform said after it does not stand for it
    expect(cut(...rows, { says: opening(9, ROOMS).prompt })).toBe(5)
  })

  it('keeps as many short messages as fit', () => {
    const short = Array.from({ length: 6 }, (_, at) => ({ says: asks(`第 ${String(at)} 句`) }))
    expect(cut({ says: asks('长'.repeat(20_000)) }, { says: writes('好的。') }, ...short)).toBe(1)
  })

  it('leaves alone what cannot be made shorter', () => {
    expect(cut({ says: asks('长'.repeat(200_000)) })).toBeUndefined()
    expect(cut()).toBeUndefined()
    // what is not worth it: a little before a lot that has to stay
    expect(cut({ says: asks('一') }, { says: asks('长'.repeat(200_000)) })).toBeUndefined()
    // all there was before is in the notes already
    expect(cut({ says: asks('一') }, digested({ upTo: 1 }), { says: asks('二') })).toBeUndefined()
  })

  it('goes on from the last notes', () => {
    const rows = written(
      { says: asks('都看看') },
      ...read(1),
      digested({ upTo: 3, notes: '旧' }),
      ...read(2),
      ...read(3),
      digested({ upTo: 6, notes: '新' }),
    )
    expect(digestIn(rows)).toMatchObject({ upTo: 6, notes: '新' })
  })
})

describe('what is sent in place of it', () => {
  const rows = written(
    { says: asks('安排周会，机密事项不要写') },
    { says: opening(2, ROOMS).prompt },
    { says: calls('read_booking', { id: 'b-1' }) },
    { says: answers('read_booking', { id: 'b-1', room: '二楼小会议室' }) },
    {
      says: answers('move_booking', { status: 'pending', change: 5 }),
      artifact: kept(),
      status: 'pending',
    },
    digested(),
    { says: asks('继续') },
  )
  const work = { ...blank, decisions: [{ statement: '哪一间？', evidence: '二楼的' }] }
  const send = (standing: Standing) => {
    const made = transcript({
      rows,
      work,
      catalog,
      abilities: [],
      pages: [],
      help: [],
      withheld: [],
      standing: new Map([[ROOMS, standing]]),
      declined: new Set(),
      locale: 'zh-CN',
    })
    const words = made.prompt.content.slice(2).map((message) => JSON.stringify(message.content))
    return { ...made, notes: words[0]!, rest: words.slice(1).join('\n') }
  }

  it('is the notes, with what people decided, what waits, and the words it began with', () => {
    const { notes, rest, includes, names } = (() => {
      const made = send({ usable: true, allowed: true })
      return { ...made, names: made.tools.map(({ name }) => name) }
    })()
    for (const word of ['可坐 10 人', '安排周会', '二楼的', '\\"change\\":5'])
      expect(notes).toContain(word)
    // what it read is gone, and the last message stands as it was
    expect(rest).not.toContain('read_booking')
    expect(rest).toContain('继续')
    // an ability that was opened stays open, and its guide is there again
    expect(names).toContain('read_booking')
    expect(rest).toContain('open_ability')
    expect(rest).toContain('guide')
    expect(includes).toEqual([{ code: ROOMS, allowed: true }])
  })

  it('tells nothing of an ability that may not be used any more', () => {
    for (const standing of [
      { usable: false, allowed: true },
      { usable: true, allowed: false },
    ]) {
      const { notes, includes } = send(standing)
      expect(notes).not.toContain('可坐 10 人')
      expect(notes).not.toContain('\\"change\\":5')
      expect(notes).toContain('安排周会')
      expect(includes.some(({ allowed }) => allowed)).toBe(false)
    }
  })

  it('is one message, whatever is written in it', () => {
    const { prompt } = send({ usable: true, allowed: true })
    expect(Prompt.isPrompt(prompt)).toBe(true)
    expect(prompt.content.filter(({ role }) => role === 'user')).toHaveLength(3)
  })
})
