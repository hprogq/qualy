import { Effect } from 'effect'
import { pageNumber, pageSize } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import { ENDED_SHOWN } from '../../standing/rounds.ts'
import { Assessment } from '../index.ts'
import { handlersOf } from './handler.ts'
import { roundDto } from './wire.ts'

/** how many rows a page of the table holds */
const TABLE_ROWS = 20

export const roundHandlers = handlersOf({
  frontRounds: Effect.fn('assessment.frontRounds.handler')(function* ({ query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const { running, drafts, ended, capabilities } = yield* assessment.frontRounds(
      principal.tenantId,
      query.q,
      principal,
    )
    return {
      running: { ...running, items: running.items.map(roundDto) },
      drafts: { ...drafts, items: drafts.items.map(roundDto) },
      ended: { ...ended, items: ended.items.map(roundDto) },
      capabilities,
    }
  }),

  listEndedRounds: Effect.fn('assessment.listEndedRounds.handler')(function* ({ query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const { q, cursor, limit } = query
    const page = yield* assessment.listEndedRounds(
      principal.tenantId,
      { q, cursor, limit: pageSize(limit, ENDED_SHOWN) },
      principal,
    )
    return { ...page, items: page.items.map(roundDto) }
  }),

  listRounds: Effect.fn('assessment.listRounds.handler')(function* ({ query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const { q, status, sort, page, limit } = query
    const found = yield* assessment.listRounds(
      principal.tenantId,
      { q, status, sort, page: pageNumber(page), limit: pageSize(limit, TABLE_ROWS) },
      principal,
    )
    return { ...found, items: found.items.map(roundDto) }
  }),
})
