import { Effect } from 'effect'
import { beforeAll, describe, expect, it } from 'vitest'
import { postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { sql } from 'kysely'
import { usedSince } from '../src/server/use.ts'
import {
  PEOPLE,
  ROOMS,
  begin,
  call,
  calls,
  cardsIn,
  note,
  run,
  script,
  writes,
} from './support/engine.ts'
import { installWords } from './support/rooms.ts'

// What use of the assistant comes to in numbers, for whoever administers it.

beforeAll(installWords)

const ZONE = 'Asia/Shanghai'
const rooms = [
  { room: '二楼小会议室', time: '周一' },
  { room: '三楼大会议室', time: '周二' },
  { room: '走廊会议角', time: '周三' },
]

describe.runIf(postgresAvailable)('what the assistant was used for', () => {
  it('counts what somebody asked for once, by the abilities that answered and what they did', async () => {
    const provider = script(
      // only talk
      writes('您好。'),
      // looks twice in one answer, and books: two of three, with news to go on with
      calls(call('search_rooms', { query: '' })),
      calls(call('search_rooms', { query: '大' })),
      calls(call('book_rooms', { rooms, note, remaining: '再订一间' })),
      writes('会订三间。'),
      // the turn that goes on with it
      calls(call('search_rooms', { query: '' })),
      writes('没有别的空房间了。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, press, settled } = yield* begin()
        const tenant = (yield* runSql(sql`select tenant_id from assistant_conversations limit 1`))
          .rows[0] as { tenant_id: string }
        const used = (since: Date) => usedSince({ tenantId: tenant.tenant_id, since, zone: ZONE })
        const day = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(new Date())
        yield* say('你好')
        const [card] = cardsIn(yield* say('订三间会议室', { ability: ROOMS }))
        yield* press(card!.change, 'once', [2])
        yield* settled
        const turns = yield* runSql(
          sql`select abilities from assistant_turns order by created_at, id`,
        )
        expect(turns.rows).toEqual([[], [ROOMS], [ROOMS]].map((abilities) => ({ abilities })))
        const told = yield* used(new Date(Date.now() - 86_400_000))
        // three turns, and twice that somebody asked for something
        expect(told).toMatchObject({ days: [{ day, count: 2 }], people: 1 })
        expect(told.abilities).toEqual([
          {
            code: ROOMS,
            days: [{ day, count: 1 }],
            people: 1,
            operations: [{ id: expect.stringMatching(`^${ROOMS}\\.`), count: 2 }],
          },
        ])
        expect(told.abilities.some(({ code }) => code === PEOPLE)).toBe(false)
        // nothing of what was before the day it is asked from
        expect(yield* used(new Date(Date.now() + 1000))).toEqual({
          days: [],
          people: 0,
          abilities: [],
        })
      }),
    )
  })
})
