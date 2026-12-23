import { describe, expect, it } from 'vitest'
import {
  changed,
  changesIn,
  continues,
  digestOf,
  grantFor,
  statusFor,
  supersededBy,
  untold,
} from '../src/server/changes.ts'
import { answers, change, kept, written } from './support/rows.ts'

const submitted = answers('move_booking', { status: 'pending' })
interface Row {
  readonly status: string
  readonly turn?: string
  readonly told?: number
  readonly artifact?: Record<string, unknown>
}
const rows = (...all: readonly Row[]) =>
  written(
    ...all.map(({ status, turn = 'turn-1', told, artifact }) =>
      told === undefined
        ? { says: submitted, status, turn, artifact: artifact ?? kept() }
        : { says: submitted, turn, artifact: { told } },
    ),
  )

describe('a change that waits for somebody', () => {
  it('is what they see of it, in whatever order it is stored', () => {
    const seen = { object: change().object, card: { from: '周四', to: '周五' }, detail: { a: 1 } }
    const digest = digestOf(seen)
    expect(digestOf({ ...seen, card: { to: '周五', from: '周四' } })).toBe(digest)
    expect(digestOf({ ...seen, card: { from: '周四', to: '周六' } })).not.toBe(digest)
    expect(digestOf({ ...seen, detail: { a: 2 } })).not.toBe(digest)
    expect(digestOf({ ...seen, object: { ...seen.object, version: '2' } })).not.toBe(digest)
  })

  it('is numbered by its place, and read back as it was stored', () => {
    const [first, second] = changesIn(rows({ status: 'pending' }, { status: 'done' }))
    expect([first?.number, second?.number]).toEqual([1, 2])
    expect(first).toMatchObject({ ability: 'rooms.booking', conditions: 'today', ...change() })
    expect(changed(first!, { result: { id: 'b-1' } })).toEqual({
      ...kept(),
      change: { ...change(), result: { id: 'b-1' } },
    })
    // a message of an earlier release, or one that holds something else, is none
    expect(changesIn(rows({ status: 'applied' }))).toEqual([])
    expect(
      changesIn(written({ says: submitted, status: 'pending', artifact: { change: 'x' } })),
    ).toEqual([])
  })

  it('makes way for a later one for the same thing', () => {
    const waiting = changesIn(
      rows(
        { status: 'pending' },
        { status: 'done' },
        { status: 'pending', artifact: kept({ operation: 'rooms.booking.release' }) },
        { status: 'pending', artifact: kept({ object: { ...change().object, id: 'b-2' } }) },
      ),
    )
    expect(supersededBy(waiting, change()).map(({ number }) => number)).toEqual([1])
    // what does not exist yet cannot be told from another of its kind
    const made = { ...change(), object: { type: 'booking', name: '二楼小会议室' } }
    expect(supersededBy(waiting, made)).toEqual([])
  })
})

describe('letting it go on for a conversation', () => {
  const given = (grant: { scope: 'object' | 'operation'; revokedAt?: string }) =>
    changesIn(rows({ status: 'done', artifact: kept({ grant }) }))
  const wanted = { ...change(), conditions: 'today' }
  const other = { ...wanted, object: { ...wanted.object, id: 'b-2' } }

  it('covers what was chosen and no more', () => {
    expect(grantFor(given({ scope: 'object' }), wanted)?.number).toBe(1)
    expect(grantFor(given({ scope: 'object' }), other)).toBeUndefined()
    expect(grantFor(given({ scope: 'operation' }), other)?.number).toBe(1)
    expect(
      grantFor(given({ scope: 'operation' }), { ...wanted, operation: 'rooms.booking.book' }),
    ).toBeUndefined()
  })

  it('ends when it is taken back or the terms are others', () => {
    expect(grantFor(given({ scope: 'operation', revokedAt: 'now' }), wanted)).toBeUndefined()
    expect(
      grantFor(given({ scope: 'operation' }), { ...wanted, conditions: 'tomorrow' }),
    ).toBeUndefined()
  })
})

describe('what became of it', () => {
  it('is said once, and not where the model did it itself', () => {
    const numbers = (all: readonly Row[]) => untold(rows(...all)).map((c) => c.number)
    expect(
      numbers([
        { status: 'pending' },
        { status: 'done' },
        { status: 'declined' },
        { status: 'withdrawn' },
        { status: 'replaced' },
        { status: 'expired' },
        { status: '', told: 2 },
      ]),
    ).toEqual([3, 6])
  })

  it('carries the result where there is one and the reason where there is not', () => {
    const of = (status: string, over: Parameters<typeof kept>[0]) =>
      statusFor(changesIn(rows({ status, artifact: kept(over) }))[0]!)
    expect(of('done', { result: { id: 'b-1' } })).toEqual({
      change: 1,
      status: 'done',
      result: { id: 'b-1' },
    })
    expect(of('failed', { reason: { code: 'taken', details: null } })).toEqual({
      change: 1,
      status: 'failed',
      reason: { error: 'taken', details: null },
    })
    expect(of('declined', {})).toEqual({ change: 1, status: 'declined' })
  })

  // `+`: the person asked for more than this change
  const left = (status: string, more: Omit<Row, 'status'> = {}): Row => ({
    status: status.replace('+', ''),
    ...(status.endsWith('+') ? { artifact: kept({ remaining: '再通知大家' }) } : {}),
    ...more,
  })
  it.each([
    ['all of it done and nothing left', ['done', 'done'], false],
    ['done, with more to do', ['done+', 'done'], true],
    ['one still waiting', ['done+', 'pending'], false],
    ['all of it turned down', ['declined+', 'declined'], false],
    ['some of it turned down', ['done+', 'declined'], true],
    ['the one turned down that more was to follow', ['done', 'declined+'], false],
    ['one that failed', ['failed'], true],
    ['one that had moved', ['moved'], true],
    ['one taken back', ['withdrawn+'], false],
    ['one that expired', ['expired+'], false],
  ])('sets the assistant going again or not: %s', (_, statuses, goes) => {
    expect(continues(rows(...statuses.map((status) => left(status))), 'turn-1')).toBe(goes)
  })

  it('sets it going for this turn’s news alone', () => {
    // done under a grant and told, and then the other card was turned down
    const mixed = rows(left('done+'), left('declined'), { status: '', told: 1 })
    expect(continues(mixed, 'turn-1')).toBe(false)
    const turns = rows(left('done+', { turn: 'turn-2' }), left('pending'))
    expect(continues(turns, 'turn-2')).toBe(true)
    expect(continues(turns, 'turn-1')).toBe(false)
  })
})
