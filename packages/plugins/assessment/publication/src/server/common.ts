import { Cache, Clock, type Duration, Effect, Exit, Option } from 'effect'
import { Audit } from '@qualy/audit-contract/effect'
import { authTerms } from '@qualy/auth-contract/terms'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { type Orm, withDatabase } from '@qualy/plugin-database/server'
import {
  AssessmentConfigurationAccess,
  AssessmentRoundHistory,
} from '@qualy/plugin-assessment/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { TenantSettings } from '@qualy/settings-contract/effect'
import { centsOf } from '../amounts.ts'
import { PublicationNotFound } from '../errors.ts'
import { MANAGE } from '../permissions.ts'
import { mainGroups } from '../paper.ts'
import { type Sheet, sheetOf } from '../sheet.ts'
import { type Decided, type Standing, standingsOf } from '../standing.ts'
import { publicationOf, type PublicationRow, publicationsOf, sheetRowsOf } from './db.ts'
import { sideAt } from './sides.ts'

// What every part of this service stands on.

/** as many publications as are held side by side in the process at a time */
const HELD = 8
/** and for how long, though none of them ever changes */
const SHEET_STANDS = '30 minutes'
/** how long the round is taken to be what it was when somebody last looked */
const NOW_STANDS = '20 seconds'

/** what was read stands for a while; what could not be read is asked for again */
const standsFor =
  (time: Duration.Input) =>
  <A, E>(exit: Exit.Exit<A, E>) =>
    Exit.isSuccess(exit) ? time : 0

export const servicesOf = Effect.gen(function* () {
  const provided = yield* withDatabase
  const access = yield* AssessmentConfigurationAccess
  const history = yield* AssessmentRoundHistory
  const audit = yield* Audit
  // what the institution calls a person's number: the settings plugin's to say
  const terms = yield* Effect.serviceOption(TenantSettings)
  const numberWord = (tenantId: string, locale: SupportedLocale) =>
    Option.isSome(terms)
      ? terms.value.resolveTerm(tenantId, authTerms.businessNumber, locale)
      : Effect.succeed(authTerms.businessNumber.id)

  /** a query that fails is a fault of ours, and nothing a caller could act on */
  const withDb = <A, E>(effect: Effect.Effect<A, E, Orm>) =>
    provided(effect).pipe(
      Effect.catchIf(
        (error): error is E & { _tag: 'QueryFailed' } =>
          (error as { _tag?: string } | null)?._tag === 'QueryFailed',
        (error) => Effect.die(error),
      ),
    ) as Effect.Effect<A, Exclude<E, { _tag: 'QueryFailed' }>>

  /** whoever publishes a round administers it, and may publish it as well */
  const requireRound = (tenantId: string, batchId: string, as: Principal) =>
    access.requireManage(tenantId, batchId, as, [MANAGE])

  /** the same for a publication already found, whose round is there by its key */
  const requirePublisher = (tenantId: string, batchId: string, as: Principal) =>
    requireRound(tenantId, batchId, as).pipe(
      Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (gone) => Effect.die(gone)),
    )

  const roundOf = (tenantId: string, batchId: string) =>
    history
      .round(tenantId, batchId)
      .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (gone) => Effect.die(gone)))

  const find = Effect.fnUntraced(function* (tenantId: string, id: string) {
    const publication = yield* withDb(publicationOf(tenantId, id))
    return publication ?? (yield* new PublicationNotFound())
  })

  /**
   * Everybody of a publication side by side. A making of it never changes, so
   * once it was put together it stands for everybody who asks - who are all
   * of them, the moment it opens - until it is made again.
   */
  const sheets = yield* Cache.makeWith(
    (key: string) => {
      const [tenantId, id, hash] = key.split(' ') as [string, string, string]
      return withDb(sheetRowsOf(tenantId, id, hash)).pipe(
        Effect.map((found): Sheet | null => {
          if (found === null) return null
          const groups = mainGroups(found.groups)
          return sheetOf(
            found.rows.map(({ amount, groups: came, ...person }) => ({
              ...person,
              total: centsOf(amount),
              parts: groups.map((group) => centsOf(came[group.id] ?? '0.00')),
              groups: Object.fromEntries(
                Object.entries(came).map(([id, final]) => [id, centsOf(final)]),
              ),
            })),
          )
        }),
      )
    },
    { capacity: HELD, timeToLive: standsFor(SHEET_STANDS) },
  )
  const sheetFor = Effect.fn('Publications.sheet')(function* (
    tenantId: string,
    { id, contentHash }: Pick<PublicationRow, 'id' | 'contentHash'>,
  ) {
    const made = (hash: string) => Cache.get(sheets, [tenantId, id, hash].join(' '))
    const sheet = yield* made(contentHash)
    if (sheet !== null) return sheet
    // it was made again between being found and its people being read
    const { contentHash: since } = yield* find(tenantId, id)
    return (yield* made(since)) ?? (yield* new PublicationNotFound())
  })

  /**
   * The round as it is now, side by side. Reading all of it takes a while,
   * and whoever turns the pages of a comparison is not to wait for each.
   */
  const rounds = yield* Cache.makeWith(
    Effect.fnUntraced(function* (key: string) {
      const [tenantId, batchId] = key.split(' ') as [string, string]
      const moment = yield* history.moment(tenantId, batchId, null).pipe(
        Effect.catchTags({
          ASSESSMENT_BATCH_NOT_FOUND: Effect.die,
          // it was taken back to being written: there is nothing now to compare with
          ASSESSMENT_MOMENT_REFUSED: () => Effect.succeed(null),
        }),
      )
      if (moment === null) return null
      const round = yield* history.read(tenantId, batchId, moment.position)
      return { at: moment.at, round, side: sideAt(round) }
    }),
    { capacity: 4, timeToLive: standsFor(NOW_STANDS) },
  )
  const roundNow = (tenantId: string, batchId: string) =>
    Cache.get(rounds, `${tenantId} ${batchId}`)

  /**
   * The same asked by whoever goes on to write, inside their transaction. The
   * round is held until it ends, and one round's publications are written
   * under that alone: each is judged beside the others.
   */
  const holdRound = (tenantId: string, batchId: string, as: Principal) =>
    access.holdManaged(tenantId, batchId, as, [MANAGE])

  /** a publication as it is once nobody else can be writing it, by who may */
  const holdPublication = Effect.fnUntraced(function* (
    tenantId: string,
    id: string,
    as: Principal,
  ) {
    const { batchId } = yield* find(tenantId, id)
    yield* holdRound(tenantId, batchId, as).pipe(
      Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (gone) => Effect.die(gone)),
    )
    return yield* find(tenantId, id)
  })

  /**
   * Where the publications of a round stand this moment. `as` puts one of
   * them differently from how it is stored, to ask what would become of it.
   */
  const standings = Effect.fnUntraced(function* (tenantId: string, batchId: string, as?: Decided) {
    const round = yield* roundOf(tenantId, batchId)
    const publications = yield* withDb(publicationsOf(tenantId, batchId))
    const now = yield* Clock.currentTimeMillis
    const standing = standingsOf(
      as === undefined ? publications : publications.map((one) => (one.id === as.id ? as : one)),
      round.stages,
      now,
    )
    return {
      round,
      publications,
      now,
      of: (id: string): Standing => standing.get(id)!,
    }
  })

  return {
    withDb,
    history,
    audit,
    numberWord,
    requireRound,
    requirePublisher,
    holdRound,
    holdPublication,
    find,
    standings,
    sheetFor,
    roundNow,
  }
})

/** the last publication people could see before this one is, or will be, on show */
export const previousOf = (
  publications: readonly PublicationRow[],
  of: (id: string) => Standing,
  id: string,
): PublicationRow | undefined => {
  const opens = of(id).opensAt ?? Infinity
  return publications
    .map((one) => ({ one, at: of(one.id) }))
    .filter(
      ({ one, at }) =>
        one.id !== id &&
        (at.state === 'open' || at.state === 'ended') &&
        at.opensAt !== null &&
        at.opensAt < opens,
    )
    .sort((a, b) => b.at.opensAt! - a.at.opensAt!)
    .at(0)?.one
}

export type Services = Effect.Success<typeof servicesOf>
