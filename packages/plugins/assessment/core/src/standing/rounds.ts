import { Clock, Effect } from 'effect'
import { encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { type BadRequest, cursorUnusable, pageWindow } from '@qualy/api-kit/schema'
import type { Principal } from '@qualy/rbac-contract'
import { type BatchAuthority, runsRounds } from '../batch/authority.ts'
import type { BatchCards } from '../batch/cards.ts'
import { type ListedRound, roundsVisibleTo } from '../batch/listing-db.ts'
import { unreadByBatchOf } from '../entry/attention-db.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import { byCall, inOrderOf, type Placed, roundOrderOf } from './list-order.ts'
import type { Owed, Waiting } from './waiting.ts'

// The page of every round somebody is in, works on or runs: the one to go
// into now, the others under way, and those that are over.
//
// What a round is called and how many people are in it are columns; where it
// stands is told by its plan and the clock, and what waits in it by who asks.
// The order is made of the last two, so all of the rounds somebody may see are
// listed lightly first, and only what is shown is looked into further.

/** so many of those under way are told at once; the table has all of them */
export const RUNNING_SHOWN = 50
export const DRAFTS_SHOWN = 20
/** and so many of those that are over, before the next are asked for */
export const ENDED_SHOWN = 20

/** a round, where it stands, and what waits in it for whoever asks */
export type RoundAtHand = Placed & Pick<ListedRound, 'timezone'>

/** so many of them, and how many there are */
export interface RoundsShown {
  readonly items: readonly RoundAtHand[]
  readonly total: number
}

export interface EndedRounds {
  readonly items: readonly RoundAtHand[]
  readonly nextCursor: string | null
}

export interface FrontRounds {
  /** those that have been started and not ended, the one to go into first in front */
  readonly running: RoundsShown
  /** those still being set up, for whoever may see them */
  readonly drafts: RoundsShown
  /** those that are over, the last to end first */
  readonly ended: EndedRounds & { readonly total: number }
  readonly capabilities: { readonly create: boolean }
}

export interface RoundsAsked {
  readonly q?: string | undefined
  readonly status?: ListedRound['status'] | undefined
  readonly sort?: string | undefined
  readonly page: number
  readonly limit: number
}

export interface RoundsPage extends RoundsShown {
  readonly page: number
  readonly pageSize: number
  /** how many of each kind the search leaves, whatever is filtered */
  readonly statusCounts: Record<ListedRound['status'], number>
  readonly capabilities: { readonly create: boolean }
}

export interface RoundMethods {
  readonly frontRounds: (
    tenantId: string,
    q: string | undefined,
    as: Principal,
  ) => Effect.Effect<FrontRounds>
  readonly listEndedRounds: (
    tenantId: string,
    asked: {
      readonly q?: string | undefined
      readonly cursor?: string | undefined
      readonly limit: number
    },
    as: Principal,
  ) => Effect.Effect<EndedRounds, BadRequest>
  /** what only whoever runs the round can mend; null for anybody else, and once it is over */
  readonly getOwed: (tenantId: string, batchId: string, as: Principal) => Effect.Effect<Owed | null>
  readonly listRounds: (
    tenantId: string,
    asked: RoundsAsked,
    as: Principal,
  ) => Effect.Effect<RoundsPage>
}

type Found = ListedRound & { readonly unread: number }

/** the last to end first, in a total order a page can be taken up again in */
const lastEnded = (one: Found, other: Found) =>
  (other.endedAt ?? 0) - (one.endedAt ?? 0) || (one.id < other.id ? 1 : one.id > other.id ? -1 : 0)

export const makeRoundMethods = (
  { withDb }: ServiceContext,
  { viewerOf }: Pick<BatchAuthority, 'viewerOf'>,
  { batchesWithStanding }: BatchCards,
  { tasksIn, owedOf }: Waiting,
): RoundMethods => {
  const found = Effect.fnUntraced(function* (
    tenantId: string,
    q: string | undefined,
    as: Principal,
  ) {
    const viewer = yield* viewerOf(as)
    const words = (q ?? '').split(/\s+/).filter((word) => word !== '')
    const [rounds, unread] = yield* Effect.all(
      [
        dieQuery(withDb(roundsVisibleTo(tenantId, viewer, words))),
        dieQuery(withDb(unreadByBatchOf({ tenantId, userId: as.userId }))),
      ],
      { concurrency: 'unbounded' },
    )
    return {
      rounds: rounds.map((round): Found => ({ ...round, unread: unread.get(round.id) ?? 0 })),
      capabilities: { create: runsRounds(viewer.held) },
    }
  })

  /** where these rounds stand, with what waits in each of them told where it is known */
  const placed = (
    tenantId: string,
    rounds: readonly Found[],
    now: number,
    tasks: ReadonlyMap<string, number> = new Map(),
  ) =>
    Effect.map(batchesWithStanding(tenantId, rounds, now), (standing) =>
      standing.map((round) => ({ ...round, tasks: tasks.get(round.id) ?? 0 })),
    )

  const getOwed: RoundMethods['getOwed'] = Effect.fn('Assessment.getOwed')(
    function* (tenantId, batchId, as) {
      const { rounds } = yield* found(tenantId, undefined, as)
      const round = rounds.find(({ id }) => id === batchId)
      if (!round?.manageable || round.status === 'archived') return null
      return yield* owedOf(tenantId, batchId)
    },
  )

  const endedFrom = Effect.fnUntraced(function* (
    tenantId: string,
    ended: readonly Found[],
    from: number,
    limit: number,
    fingerprint: string,
    now: number,
  ) {
    const rows = ended.slice(from, from + limit)
    const last = rows.at(-1)
    return {
      items: yield* placed(tenantId, rows, now),
      nextCursor:
        last === undefined || from + limit >= ended.length
          ? null
          : encodeQueryCursor(fingerprint, [String(last.endedAt ?? 0), last.id]),
    } satisfies EndedRounds
  })

  const overIn = (rounds: readonly Found[]) =>
    rounds.filter(({ status }) => status === 'archived').toSorted(lastEnded)

  const fingerprintOf = (as: Principal, q: string | undefined) =>
    `ended-rounds:${as.userId}:${q ?? ''}`

  return {
    getOwed,
    frontRounds: Effect.fn('Assessment.frontRounds')(function* (tenantId, q, as) {
      const now = yield* Clock.currentTimeMillis
      const { rounds, capabilities } = yield* found(tenantId, q, as)
      const open = rounds.filter(({ status }) => status !== 'archived')
      const over = overIn(rounds)
      const [tasks, ended] = yield* Effect.all(
        [
          tasksIn(tenantId, as, open),
          endedFrom(tenantId, over, 0, ENDED_SHOWN, fingerprintOf(as, q), now),
        ],
        { concurrency: 'unbounded' },
      )
      const standing = (yield* placed(tenantId, open, now, tasks)).toSorted(byCall)
      const running = standing.filter(({ status }) => status === 'active')
      const drafts = standing.filter(({ status }) => status === 'draft')
      return {
        running: { items: running.slice(0, RUNNING_SHOWN), total: running.length },
        drafts: { items: drafts.slice(0, DRAFTS_SHOWN), total: drafts.length },
        ended: { ...ended, total: over.length },
        capabilities,
      }
    }),

    listEndedRounds: Effect.fn('Assessment.listEndedRounds')(function* (
      tenantId,
      { q, cursor, limit },
      as,
    ) {
      const fingerprint = fingerprintOf(as, q)
      const after = readQueryCursor(cursor, fingerprint, ['text', 'uuid'])
      if (after === null) return yield* cursorUnusable()
      const now = yield* Clock.currentTimeMillis
      const { rounds } = yield* found(tenantId, q, as)
      const over = overIn(rounds)
      // after where the last page ended, whether or not that round is still there
      const from =
        after === undefined
          ? 0
          : over.findIndex(
              ({ endedAt, id }) =>
                (endedAt ?? 0) < Number(after[0]) ||
                ((endedAt ?? 0) === Number(after[0]) && id < after[1]!),
            )
      return yield* endedFrom(
        tenantId,
        over,
        from === -1 ? over.length : from,
        limit,
        fingerprint,
        now,
      )
    }),

    listRounds: Effect.fn('Assessment.listRounds')(function* (tenantId, asked, as) {
      const now = yield* Clock.currentTimeMillis
      const { rounds, capabilities } = yield* found(tenantId, asked.q, as)
      const statusCounts = { draft: 0, active: 0, archived: 0 }
      for (const { status } of rounds) statusCounts[status] += 1
      const kept = rounds.filter(
        ({ status }) => asked.status === undefined || status === asked.status,
      )
      const order = roundOrderOf(asked.sort)
      // what waits in a round is asked of all of them only where the order is made of it
      const all = order.column === 'tasks' ? yield* tasksIn(tenantId, as, kept) : undefined
      const sorted = (yield* placed(tenantId, kept, now, all)).toSorted(inOrderOf(order))
      const window = pageWindow(asked.page, asked.limit, sorted.length)
      const shown = sorted.slice(window.offset, window.offset + asked.limit)
      const tasks = all ?? (yield* tasksIn(tenantId, as, shown))
      return {
        getOwed,
        items: shown.map((round) => ({ ...round, tasks: tasks.get(round.id) ?? 0 })),
        total: sorted.length,
        page: window.page,
        pageSize: asked.limit,
        statusCounts,
        capabilities,
      }
    }),
  }
}
