import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { type BatchAuthority, STATISTICS } from '../batch/authority.ts'
import { oneBatch } from '../batch/db.ts'
import { BatchNotFound } from '../errors.ts'
import type { MemberScope } from '../roster/table-db.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import type { Quota } from './figures.ts'
import { under } from './places.ts'
import type { Whose } from './reviews-db.ts'
import { makeSources, type Sources, type SourcesDeps } from './sources.ts'
import type { Sheet } from './sheet.ts'
import { tallyOf } from './tally.ts'

// What somebody asks for when they ask for statistics: whose they may be told
// of, which of those they chose, and how many of them get a place.

/** which people, and as of when, as an address says it */
export interface Asked {
  /** a copy of the round somebody keeps; the round as it stands where none is named */
  readonly source?: string | undefined
  /** only the people at these units and below them */
  readonly unitIds?: readonly string[] | undefined
}

/** how many get a place, as an address says it: a share of the people in per cent, or so many */
export interface AskedQuota {
  readonly share?: string | undefined
  readonly places?: string | undefined
}

/** what is asked about before anybody says */
export const SHARE = 20
export const NEAR = 50

/** read loosely, as every setting of a page is: what cannot be read is as if nobody had said it */
export const quotaOf = ({ share, places }: AskedQuota): Quota => {
  const many = Number(places)
  if (places !== undefined && Number.isInteger(many) && many >= 1)
    return { by: 'places', places: many }
  const part = Number(share)
  return {
    by: 'share',
    share: share !== undefined && part > 0 && part <= 100 ? part : SHARE,
  }
}

const NOBODY: Sheet = { groups: [], items: [], people: [], given: [] }

export interface StatisticsDeps
  extends Pick<ServiceContext, 'withDb'>, Pick<SourcesDeps, 'standingsOf'> {
  readonly authority: Pick<BatchAuthority, 'rosterReadingOf'>
}

export const makeStatisticsAsking = ({ authority, standingsOf, ...deps }: StatisticsDeps) => {
  const withDb = <A, E, R>(effect: Effect.Effect<A, E, R>) => dieQuery(deps.withDb(effect))
  const sources: Sources = makeSources({ withDb, standingsOf })

  /** the round, for whoever may be told its figures at all, and of whom */
  const readerOf = Effect.fnUntraced(function* (tenantId: string, batchId: string, as: Principal) {
    const batch = yield* withDb(oneBatch(tenantId, batchId))
    if (batch === null) return yield* new BatchNotFound()
    const reach = yield* authority.rosterReadingOf(tenantId, batchId, as, [STATISTICS])
    return { batch, scope: { tenantId, batchId, reach } satisfies MemberScope }
  })

  /** what is read of, and everybody's points of those chosen */
  const readOf = Effect.fnUntraced(function* (scope: MemberScope, { source, unitIds = [] }: Asked) {
    const read = yield* sources.read(scope, source)
    const about = under(read.located, unitIds)
    const tally = tallyOf(read.sheet ?? NOBODY, about)
    const chosen = [...read.located.at.keys()].filter(about)
    return {
      ...read,
      tally,
      /** how many they are, whether or not anybody can say their points */
      people: chosen.length,
      whose: { people: chosen } satisfies Whose,
    }
  })

  return { withDb, sources, readerOf, readOf }
}

export type StatisticsAsking = ReturnType<typeof makeStatisticsAsking>
