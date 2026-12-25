import { Clock, Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import { PublicationDeleted } from '../actions.ts'
import { type Audience, audienceFits } from '../audience.ts'
import { PublicationChanged, type PublicationNotFound, PublicationRefused } from '../errors.ts'
import { frameOf } from '../paper.ts'
import { type Standing, type Timing, timingRefusal, timingSaid } from '../standing.ts'
import type { Services } from './common.ts'
import {
  changeDecisions,
  deletePublication,
  insertEvent,
  type PublicationContentRow,
  setConfirmed,
  setEnded,
} from './db.ts'

// What an administrator decides about a publication and may decide again:
// its name and notes, what is shown of whom, when it closes. None of it
// touches the copy, and every decision is kept with what it was before.

export interface Change {
  readonly name?: string | undefined
  readonly notes?: string | undefined
  readonly audience?: Audience | undefined
  readonly timing?: Timing | undefined
}

type Refused = PublicationNotFound | AccessDenied | PublicationRefused

export interface Deciding {
  readonly change: (
    tenantId: string,
    id: string,
    revision: number,
    change: Change,
    as: Principal,
  ) => Effect.Effect<void, Refused | PublicationChanged>
  /** makes it a draft again, which it can be for as long as nobody has seen it */
  readonly withdraw: (tenantId: string, id: string, as: Principal) => Effect.Effect<void, Refused>
  /** ends one that is open before its time, saying why to everybody who could see it */
  readonly end: (
    tenantId: string,
    id: string,
    reason: string,
    as: Principal,
  ) => Effect.Effect<void, Refused>
  readonly remove: (tenantId: string, id: string, as: Principal) => Effect.Effect<void, Refused>
}

export const decidingOf = ({ withDb, audit, holdPublication, standings }: Services): Deciding => {
  /** one publication, held while something is decided about it */
  const holding = <A, E>(
    tenantId: string,
    id: string,
    as: Principal,
    decide: (publication: PublicationContentRow) => Effect.Effect<A, E>,
  ) => withDb(transaction(Effect.flatMap(holdPublication(tenantId, id, as), decide)))

  /**
   * The timing it gets when somebody asks for one. A draft and one that is
   * waiting can be given any; one that is open keeps the time it opened at and
   * may close at another; one that has ended has ended.
   */
  const timingOf = Effect.fnUntraced(function* (
    tenantId: string,
    publication: PublicationContentRow,
    wanted: Timing,
  ) {
    const { round, now, of } = yield* standings(tenantId, publication.batchId)
    const { state, opensAt } = of(publication.id)
    if (state === 'ended') return yield* new PublicationRefused({ reason: 'ended' })
    let timing = wanted
    if (state === 'open') {
      if (wanted.kind === 'stage') {
        return isSame(wanted, publication.timing)
          ? wanted
          : yield* new PublicationRefused({ reason: 'opened' })
      }
      timing = { ...wanted, opensAt }
    } else if (state === 'scheduled' && wanted.kind === 'times') {
      timing = { ...wanted, opensAt: wanted.opensAt ?? now }
    }
    const reason = timingRefusal(timing, round.stages, now)
    if (reason !== null) return yield* new PublicationRefused({ reason })
    return timing
  })

  return {
    change: Effect.fn('Publications.change')((tenantId, id, revision, wanted, as) =>
      holding(tenantId, id, as, (publication) =>
        Effect.gen(function* () {
          if (publication.revision !== revision) return yield* new PublicationChanged()
          if (
            wanted.audience !== undefined &&
            !audienceFits(wanted.audience, frameOf(publication.round))
          ) {
            return yield* new PublicationRefused({ reason: 'audience-unknown' })
          }
          const decided: Change = {
            ...wanted,
            ...(wanted.timing === undefined
              ? {}
              : { timing: yield* timingOf(tenantId, publication, wanted.timing) }),
          }
          const changes = Object.fromEntries(
            KEYS.flatMap((key) =>
              decided[key] === undefined || isSame(decided[key], publication[key])
                ? []
                : [[key, { from: said(publication[key]), to: said(decided[key]) }]],
            ),
          )
          if (Object.keys(changes).length === 0) return
          yield* withDb(changeDecisions(tenantId, id, decided))
          yield* withDb(
            insertEvent(tenantId, id, { kind: 'changed', actorId: as.userId, details: changes }),
          )
        }),
      ),
    ),

    withdraw: Effect.fn('Publications.withdraw')((tenantId, id, as) =>
      holding(tenantId, id, as, (publication) =>
        Effect.gen(function* () {
          const { state } = yield* standingOf(tenantId, publication)
          if (state === 'draft') return
          if (state !== 'scheduled') return yield* new PublicationRefused({ reason: 'opened' })
          yield* withDb(setConfirmed(tenantId, id, null))
          yield* withDb(insertEvent(tenantId, id, { kind: 'withdrawn', actorId: as.userId }))
        }),
      ),
    ),

    end: Effect.fn('Publications.end')((tenantId, id, reason, as) =>
      holding(tenantId, id, as, (publication) =>
        Effect.gen(function* () {
          const { state } = yield* standingOf(tenantId, publication)
          if (state === 'ended') return yield* new PublicationRefused({ reason: 'ended' })
          if (state !== 'open') return yield* new PublicationRefused({ reason: 'not-open' })
          const at = yield* Clock.currentTimeMillis
          yield* withDb(setEnded(tenantId, id, { at, by: as.userId, reason }))
          yield* withDb(
            insertEvent(tenantId, id, { kind: 'ended', actorId: as.userId, details: { reason } }),
          )
        }),
      ),
    ),

    remove: Effect.fn('Publications.remove')((tenantId, id, as) =>
      holding(tenantId, id, as, (publication) =>
        Effect.gen(function* () {
          if (publication.confirmedAt !== null) {
            return yield* new PublicationRefused({ reason: 'confirmed' })
          }
          yield* withDb(deletePublication(tenantId, id))
          yield* audit.record(PublicationDeleted, {
            tenantId,
            actor: { kind: 'user', userId: as.userId },
            target: { id },
            details: {
              batchId: publication.batchId,
              name: publication.name,
              asOf: new Date(publication.asOf).toISOString(),
            },
          })
        }),
      ),
    ),
  }

  function standingOf(
    tenantId: string,
    publication: PublicationContentRow,
  ): Effect.Effect<Standing> {
    return Effect.map(standings(tenantId, publication.batchId), ({ of }) => of(publication.id))
  }
}

const KEYS = ['name', 'notes', 'audience', 'timing'] as const

type Decision = Change[(typeof KEYS)[number]]

const isSame = (a: Decision, b: Decision) =>
  hashCanonicalJson(said(a)) === hashCanonicalJson(said(b))

/** a decision as it is written down */
const said = (value: Decision) =>
  typeof value === 'object' && 'kind' in value ? timingSaid(value) : value
