import { Clock, Effect } from 'effect'
import type { ScoringRuntimeCatalog } from '@qualy/plugin-assessment/plugin'
import type {
  BatchNotFound,
  MomentRefused,
  ScoringUnavailable,
} from '@qualy/plugin-assessment/errors'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { type Audience, audienceOver, defaultAudience } from '../audience.ts'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import {
  type Difference,
  differencesOf,
  freeze,
  type FrozenRound,
  heldOf,
  isWhole,
  sameFrame,
} from '../content.ts'
import {
  PublicationChanged,
  PublicationNotFound,
  PublicationRefused,
  PublicationUnscored,
} from '../errors.ts'
import { frameOf } from '../paper.ts'
import { type Timing, timingRefusal, timingSaid } from '../standing.ts'
import type { Services } from './common.ts'
import {
  wholeAccountsOf,
  insertAccounts,
  insertEvent,
  insertPublication,
  type PublicationContentRow,
  replaceContent,
  setConfirmed,
} from './db.ts'

// Taking the copy, and holding it against the record it was taken from.
//
// Everything is worked out before anything is written: reading a round takes
// a while, and a transaction held open over it would keep people waiting who
// have nothing to do with it. What it was worked out from cannot move
// meanwhile, since a moment that has passed is not written into any more.

/** how many people a refusal names; it says how many there are */
const MOST_NAMED = 50

export interface Checked {
  /** whether what is kept is still what was taken */
  readonly intact: boolean
  /** whether the questions and groups it was scored by are the ones on record */
  readonly frame: boolean
  readonly differences: readonly Difference[]
}

export interface Making {
  /** a copy of the round as of a moment, or as of now, as a draft */
  readonly make: (
    tenantId: string,
    batchId: string,
    input: {
      readonly name: string
      readonly asOf: number | null
      /** another publication of the round, whose settings it begins with */
      readonly like: string | null
    },
    as: Principal,
  ) => Effect.Effect<
    string,
    | BatchNotFound
    | PublicationNotFound
    | AccessDenied
    | MomentRefused
    | PublicationRefused
    | PublicationUnscored
    | ScoringUnavailable,
    ScoringRuntimeCatalog
  >
  /** another copy in the place of a draft's, as of the same moment or another */
  readonly remake: (
    tenantId: string,
    id: string,
    input: { readonly asOf: number | null; readonly contentHash: string },
    as: Principal,
  ) => Effect.Effect<
    void,
    | PublicationNotFound
    | AccessDenied
    | MomentRefused
    | PublicationRefused
    | PublicationChanged
    | PublicationUnscored
    | ScoringUnavailable,
    ScoringRuntimeCatalog
  >
  /** works the whole of it out again from the record of the round */
  readonly check: (
    tenantId: string,
    id: string,
    as: Principal,
  ) => Effect.Effect<
    Checked,
    PublicationNotFound | AccessDenied | ScoringUnavailable,
    ScoringRuntimeCatalog
  >
  /**
   * Lets it be seen, from the time decided. Said about the copy and the
   * decisions the person had before them, and only once the copy has come out
   * of the record of the round a second time.
   */
  readonly confirm: (
    tenantId: string,
    id: string,
    seen: { readonly contentHash: string; readonly revision: number },
    as: Principal,
  ) => Effect.Effect<
    void,
    | PublicationNotFound
    | AccessDenied
    | PublicationRefused
    | PublicationChanged
    | ScoringUnavailable,
    ScoringRuntimeCatalog
  >
}

export const makingOf = ({
  withDb,
  history,
  requireRound,
  requirePublisher,
  holdRound,
  holdPublication,
  find,
  standings,
}: Services): Making => {
  const take = Effect.fnUntraced(function* (
    tenantId: string,
    batchId: string,
    asOf: number | null,
  ) {
    const { at, position } = yield* history.moment(tenantId, batchId, asOf)
    const round = yield* history.read(tenantId, batchId, position)
    if (round.people.length === 0)
      return yield* new PublicationRefused({ reason: 'nobody-in-round' })
    const taken = freeze(round)
    if ('unscored' in taken) {
      return yield* new PublicationUnscored({
        total: taken.unscored.length,
        people: taken.unscored.slice(0, MOST_NAMED),
      })
    }
    return { asOf: at, position, ...taken }
  })

  const recheck = Effect.fnUntraced(function* (
    tenantId: string,
    publication: PublicationContentRow,
  ) {
    const published = yield* withDb(wholeAccountsOf(tenantId, publication.id))
    const again = yield* history.read(tenantId, publication.batchId, publication.position)
    const { round, contentHash } = publication
    return {
      intact: isWhole({ round, accounts: published, hash: contentHash }),
      frame: sameFrame(round, again),
      differences: differencesOf(published, heldOf(again)),
    }
  })

  /** an archived round has said all it will */
  const requireRunning = Effect.fnUntraced(function* (tenantId: string, batchId: string) {
    const round = yield* history.round(tenantId, batchId)
    if (round.status === 'archived')
      return yield* new PublicationRefused({ reason: 'round-archived' })
    return round
  })

  return {
    make: Effect.fn('Publications.make')(function* (tenantId, batchId, { name, asOf, like }, as) {
      yield* requireRound(tenantId, batchId, as)
      yield* requireRunning(tenantId, batchId)
      const model = like === null ? null : yield* find(tenantId, like)
      if (model !== null && model.batchId !== batchId) return yield* new PublicationNotFound()
      const content = yield* take(tenantId, batchId, asOf)
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            yield* holdRound(tenantId, batchId, as)
            // it may have been closed while the copy was being taken
            yield* requireRunning(tenantId, batchId)
            const id = yield* insertPublication(tenantId, batchId, {
              name,
              content,
              audience:
                model === null
                  ? defaultAudience(content.round)
                  : carriedOver(model.audience, model.round, content.round),
              madeBy: as.userId,
            })
            yield* insertAccounts(tenantId, id, content.accounts)
            yield* insertEvent(tenantId, id, {
              kind: 'made',
              actorId: as.userId,
              details: madeOf(content),
            })
            return id
          }),
        ),
      )
    }),

    remake: Effect.fn('Publications.remake')(function* (tenantId, id, { asOf, contentHash }, as) {
      const before = yield* find(tenantId, id)
      yield* requirePublisher(tenantId, before.batchId, as)
      if (before.confirmedAt !== null) return yield* new PublicationRefused({ reason: 'confirmed' })
      const running = requireRunning(tenantId, before.batchId).pipe(
        Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (gone) => Effect.die(gone)),
      )
      yield* running
      const content = yield* take(tenantId, before.batchId, asOf).pipe(
        Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (gone) => Effect.die(gone)),
      )
      yield* withDb(
        transaction(
          Effect.gen(function* () {
            const current = yield* holdPublication(tenantId, id, as)
            yield* running
            if (current.confirmedAt !== null) {
              return yield* new PublicationRefused({ reason: 'confirmed' })
            }
            if (current.contentHash !== contentHash) return yield* new PublicationChanged()
            yield* replaceContent(tenantId, id, {
              content,
              audience: carriedOver(current.audience, current.round, content.round),
              madeBy: as.userId,
            })
            yield* insertAccounts(tenantId, id, content.accounts)
            yield* insertEvent(tenantId, id, {
              kind: 'remade',
              actorId: as.userId,
              details: madeOf(content),
            })
          }),
        ),
      )
    }),

    check: Effect.fn('Publications.check')(function* (tenantId, id, as) {
      const publication = yield* find(tenantId, id)
      yield* requirePublisher(tenantId, publication.batchId, as)
      const checked = yield* recheck(tenantId, publication)
      yield* withDb(
        transaction(
          Effect.andThen(
            holdPublication(tenantId, id, as),
            insertEvent(tenantId, id, {
              kind: 'checked',
              actorId: as.userId,
              details: { ...checked, differences: checked.differences.length },
            }),
          ),
        ),
      )
      return checked
    }),

    confirm: Effect.fn('Publications.confirm')(function* (tenantId, id, seen, as) {
      /** what has to hold when somebody asks, and still when it is written */
      const confirmable = Effect.fnUntraced(function* (publication: PublicationContentRow) {
        if (publication.confirmedAt !== null) {
          return yield* new PublicationRefused({ reason: 'confirmed' })
        }
        if (
          publication.contentHash !== seen.contentHash ||
          publication.revision !== seen.revision
        ) {
          return yield* new PublicationChanged()
        }
        const { round, now } = yield* standings(tenantId, publication.batchId)
        if (round.status === 'archived') {
          return yield* new PublicationRefused({ reason: 'round-archived' })
        }
        const reason = timingRefusal(publication.timing, round.stages, now)
        if (reason !== null) return yield* new PublicationRefused({ reason })
      })
      const publication = yield* find(tenantId, id)
      yield* requirePublisher(tenantId, publication.batchId, as)
      yield* confirmable(publication)
      const checked = yield* recheck(tenantId, publication)
      if (!checked.intact || !checked.frame || checked.differences.length > 0) {
        return yield* new PublicationRefused({ reason: 'does-not-check' })
      }
      yield* withDb(
        transaction(
          Effect.gen(function* () {
            const current = yield* holdPublication(tenantId, id, as)
            yield* confirmable(current)
            const now = yield* Clock.currentTimeMillis
            const timing: Timing =
              current.timing.kind === 'times'
                ? { ...current.timing, opensAt: current.timing.opensAt ?? now }
                : current.timing
            yield* setConfirmed(tenantId, id, { at: now, by: as.userId, timing })
            yield* insertEvent(tenantId, id, {
              kind: 'confirmed',
              actorId: as.userId,
              details: {
                contentHash: current.contentHash,
                people: current.people,
                audience: current.audience,
                timing: timingSaid(timing),
              },
            })
          }),
        ),
      )
    }),
  }
}

const madeOf = (content: {
  readonly asOf: number
  readonly position: string
  readonly hash: string
  readonly accounts: readonly unknown[]
}) => ({
  asOf: new Date(content.asOf).toISOString(),
  position: content.position,
  contentHash: content.hash,
  people: content.accounts.length,
})

/** what was decided about one copy, over the next: never touched, it starts afresh */
const carriedOver = (audience: Audience, before: FrozenRound, after: FrozenRound): Audience =>
  hashCanonicalJson(inOneOrder(audience)) === hashCanonicalJson(inOneOrder(defaultAudience(before)))
    ? defaultAudience(after)
    : audienceOver(audience, frameOf(after))

/** which questions are shown is a set, whatever order they were ticked in */
const inOneOrder = (audience: Audience) => ({ ...audience, items: audience.items.toSorted() })
