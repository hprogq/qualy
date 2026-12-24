import { likeContains, pageWindow } from '@qualy/api-kit/schema'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import { Db, type ScopedKysely } from '@qualy/plugin-database/plugin'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { Effect } from 'effect'
import { type Expression, type ExpressionBuilder, type Kysely, sql, type SqlBool } from 'kysely'
import type { Audience } from '../audience.ts'
import type { FrozenAccount, FrozenRound } from '../content.ts'
import { entities } from '../db/entities.ts'
import type { Decided, Timing } from '../standing.ts'

// The publications and the accounts in them; auth's people are read for the
// names of whoever decided something, and nothing else of anybody's is.
//
// Instants cross this boundary as epoch milliseconds. A publication's moment
// is a whole second, so nothing is lost on the way.

const closure = [...orgEntities, ...authEntities, ...entities] as const
const db = Db.scope(closure)

/** the tables as kysely knows them */
type Tables = ScopedKysely<typeof closure> extends Kysely<infer All> ? All : never

const instant = (ms: number) => sql<Date>`to_timestamp(${ms} / 1000.0)`
const instantOrNull = (ms: number | null) => (ms === null ? null : instant(ms))
const jsonb = <T>(value: T) => sql<T>`${JSON.stringify(value)}::jsonb`
const ms = <At extends Date | null>(at: Expression<At>) =>
  sql<At extends null ? number | null : number>`(extract(epoch from ${at}) * 1000)::float8`

/** what the round of one publication is asked for by, and nothing of its content */
export interface PublicationRow extends Decided {
  readonly batchId: string
  readonly name: string
  readonly asOf: number
  readonly people: number
  readonly audience: Audience
}

export interface PublicationContentRow extends PublicationRow {
  readonly notes: string
  readonly revision: number
  readonly position: string
  readonly contentHash: string
  readonly round: FrozenRound
  readonly madeAt: number
  readonly madeBy: string
  readonly confirmedBy: string | null
  readonly endReason: string | null
}

const DECIDED = ['id', 'batchId', 'name', 'people', 'audience', 'stageId'] as const
/** when it is of, and when it was decided it opens, closes and was ended */
const decidedTimes = (eb: ExpressionBuilder<Tables, 'AssessmentPublication'>) => [
  ms(eb.ref('asOf')).as('asOfMs'),
  ms(eb.ref('opensAt')).as('opensMs'),
  ms(eb.ref('closesAt')).as('closesMs'),
  ms(eb.ref('confirmedAt')).as('confirmedMs'),
  ms(eb.ref('endedAt')).as('endedMs'),
]

const decidedOf = (row: {
  id: string
  batchId: string
  name: string
  people: number
  audience: Audience
  stageId: string | null
  asOfMs: number
  opensMs: number | null
  closesMs: number | null
  confirmedMs: number | null
  endedMs: number | null
}): PublicationRow => ({
  id: row.id,
  batchId: row.batchId,
  name: row.name,
  people: row.people,
  audience: row.audience,
  asOf: Math.round(row.asOfMs),
  confirmedAt: row.confirmedMs,
  endedAt: row.endedMs,
  timing:
    row.stageId === null
      ? { kind: 'times', opensAt: row.opensMs, closesAt: row.closesMs }
      : { kind: 'stage', stageId: row.stageId },
})

/** every publication of a round, the newest first; one is judged beside the others */
export const publicationsOf = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentPublication')
        .select(DECIDED)
        .select(decidedTimes)
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .orderBy('createdAt', 'desc')
        .orderBy('id', 'desc')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map(decidedOf)))

export const publicationOf = (tenantId: string, id: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentPublication')
        .select(DECIDED)
        .select(decidedTimes)
        .select(['notes', 'revision', 'contentHash', 'round', 'madeBy', 'confirmedBy', 'endReason'])
        .select((eb) => [
          sql<string>`position::text`.as('positionText'),
          ms(eb.ref('madeAt')).as('madeMs'),
        ])
        .where('tenantId', '=', tenantId)
        .where('id', '=', id)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row): PublicationContentRow | null =>
        row === undefined
          ? null
          : {
              ...decidedOf(row),
              notes: row.notes,
              revision: row.revision,
              contentHash: row.contentHash,
              round: row.round,
              madeBy: row.madeBy,
              confirmedBy: row.confirmedBy,
              endReason: row.endReason,
              position: row.positionText,
              madeAt: row.madeMs,
            },
      ),
    )

interface Content {
  readonly asOf: number
  readonly position: string
  readonly round: FrozenRound
  readonly hash: string
}

const contentOf = (content: Content, madeBy: string) => ({
  asOf: instant(content.asOf),
  position: sql<never>`${content.position}::bigint`,
  round: jsonb(content.round),
  people: content.round.figures.people,
  contentHash: content.hash,
  madeAt: sql<Date>`clock_timestamp()`,
  madeBy,
})

export const insertPublication = (
  tenantId: string,
  batchId: string,
  input: {
    readonly name: string
    readonly content: Content
    readonly audience: Audience
    readonly madeBy: string
  },
) =>
  db
    .query((k) =>
      k
        .insertInto('AssessmentPublication')
        .values({
          tenantId,
          batchId,
          name: input.name,
          audience: jsonb(input.audience),
          ...contentOf(input.content, input.madeBy),
        })
        .returning('id')
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => row.id))

/** another making of a draft; what was decided about it is carried over */
export const replaceContent = (
  tenantId: string,
  id: string,
  input: { readonly content: Content; readonly audience: Audience; readonly madeBy: string },
) =>
  Effect.andThen(
    db.query((k) =>
      k
        .deleteFrom('AssessmentPublicationAccount')
        .where('tenantId', '=', tenantId)
        .where('publicationId', '=', id)
        .execute(),
    ),
    db.query((k) =>
      k
        .updateTable('AssessmentPublication')
        .set({
          ...contentOf(input.content, input.madeBy),
          audience: jsonb(input.audience),
          updatedAt: sql`now()`,
        })
        .where('tenantId', '=', tenantId)
        .where('id', '=', id)
        .execute(),
    ),
  )

/** how many accounts go into one statement */
const CHUNK = 250

export const insertAccounts = (
  tenantId: string,
  publicationId: string,
  accounts: readonly FrozenAccount[],
) =>
  Effect.forEach(
    Array.from({ length: Math.ceil(accounts.length / CHUNK) }, (_, at) =>
      accounts.slice(at * CHUNK, (at + 1) * CHUNK),
    ),
    (chunk) =>
      db.query((k) =>
        k
          .insertInto('AssessmentPublicationAccount')
          .values(
            chunk.map((one) => ({
              ...one,
              tenantId,
              publicationId,
              units: jsonb(one.units),
              groups: jsonb(one.groups),
              items: jsonb(one.items),
              account: jsonb(one.account),
              claims: jsonb(one.claims),
            })),
          )
          .execute(),
      ),
    { discard: true },
  )

export const changeDecisions = (
  tenantId: string,
  id: string,
  change: {
    readonly name?: string
    readonly notes?: string
    readonly audience?: Audience
    readonly timing?: Timing
  },
) =>
  db.query((k) =>
    k
      .updateTable('AssessmentPublication')
      .set({
        ...(change.name === undefined ? {} : { name: change.name }),
        ...(change.notes === undefined ? {} : { notes: change.notes }),
        ...(change.audience === undefined ? {} : { audience: jsonb(change.audience) }),
        ...(change.timing === undefined ? {} : timingColumns(change.timing)),
        revision: sql`revision + 1`,
        updatedAt: sql`now()`,
      })
      .where('tenantId', '=', tenantId)
      .where('id', '=', id)
      .execute(),
  )

const timingColumns = (timing: Timing) =>
  timing.kind === 'stage'
    ? { stageId: timing.stageId, opensAt: null, closesAt: null }
    : {
        stageId: null,
        opensAt: instantOrNull(timing.opensAt),
        closesAt: instantOrNull(timing.closesAt),
      }

export const setConfirmed = (
  tenantId: string,
  id: string,
  confirmed: { readonly at: number; readonly by: string; readonly timing: Timing } | null,
) =>
  db.query((k) =>
    k
      .updateTable('AssessmentPublication')
      .set({
        confirmedAt: confirmed === null ? null : instant(confirmed.at),
        confirmedBy: confirmed?.by ?? null,
        ...(confirmed === null ? {} : timingColumns(confirmed.timing)),
        updatedAt: sql`now()`,
      })
      .where('tenantId', '=', tenantId)
      .where('id', '=', id)
      .execute(),
  )

export const setEnded = (
  tenantId: string,
  id: string,
  ended: { readonly at: number; readonly by: string; readonly reason: string },
) =>
  db.query((k) =>
    k
      .updateTable('AssessmentPublication')
      .set({
        endedAt: instant(ended.at),
        endedBy: ended.by,
        endReason: ended.reason,
        updatedAt: sql`now()`,
      })
      .where('tenantId', '=', tenantId)
      .where('id', '=', id)
      .execute(),
  )

export const deletePublication = (tenantId: string, id: string) =>
  db.query((k) =>
    k
      .deleteFrom('AssessmentPublication')
      .where('tenantId', '=', tenantId)
      .where('id', '=', id)
      .execute(),
  )

/** everything an account was taken with; its total is read apart, as the text it is */
const WHOLE = [
  'participantId',
  'userId',
  'displayName',
  'businessNo',
  'units',
  'groups',
  'items',
  'account',
  'claims',
  'factsHash',
  'contentHash',
] as const

/** every account of a publication whole, by participant, as it was taken */
export const wholeAccountsOf = (tenantId: string, publicationId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentPublicationAccount')
        .select(WHOLE)
        .select(sql<string>`total::text`.as('amount'))
        .where('tenantId', '=', tenantId)
        .where('publicationId', '=', publicationId)
        .orderBy('participantId')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map(({ amount, ...row }): FrozenAccount => ({ ...row, total: amount })),
      ),
    )

/** what somebody came to in a publication; null where they are not in it */
export const totalOf = (tenantId: string, publicationId: string, userId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentPublicationAccount')
        .select(sql<string>`total::text`.as('amount'))
        .where('tenantId', '=', tenantId)
        .where('publicationId', '=', publicationId)
        .where('userId', '=', userId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row?.amount ?? null))

/** the unit of this kind somebody stands in, their own or one above it */
const unitOfKind = (typeId: string, said: 'id' | 'name' = 'id') =>
  sql<string | null>`(select u.value->>${said} from jsonb_array_elements(units) u
    where u.value->>'typeId' = ${typeId} limit 1)`

/** whether that unit is this one, as people are counted and shown together */
const sameUnit = ({ typeId, id }: { readonly typeId: string; readonly id: string }) =>
  sql<SqlBool>`${unitOfKind(typeId)} = ${id}`

/** what somebody came to in a group, nothing where it was not one of theirs */
const cameTo = (groupId: string) => sql`coalesce((groups->>${groupId})::numeric, 0)`

/** whether they stand in a unit, or under it */
const inUnit = (unitId: string) => sql<SqlBool>`units @> ${JSON.stringify([{ id: unitId }])}::jsonb`

export interface AccountRow {
  readonly id: string
  readonly participantId: string
  readonly userId: string
  readonly displayName: string
  readonly businessNo: string | null
  readonly units: FrozenAccount['units']
  readonly total: string
  readonly groups: FrozenAccount['groups']
  readonly items: FrozenAccount['items']
  /** null for somebody outside every unit ranks are counted within */
  readonly place: number | null
  readonly of: number
  /** somebody else of the same unit goes by the same name */
  readonly namesake: boolean
}

/**
 * Everybody in a publication with their place in it. Counted over all of it
 * and narrowed afterwards, so a place is the same on every page and under
 * every search. Those who are equal in the total, and in every group named
 * to break it, share one.
 */
const ranked =
  (tenantId: string, publicationId: string, audience: Pick<Audience, 'rankWithin' | 'ties'>) =>
  (k: Pick<ScopedKysely<typeof closure>, 'selectFrom'>) => {
    const unit =
      audience.rankWithin === null ? sql<string | null>`'round'` : unitOfKind(audience.rankWithin)
    const order = sql.join([sql`total desc`, ...audience.ties.map((id) => sql`${cameTo(id)} desc`)])
    return k
      .selectFrom('AssessmentPublicationAccount')
      .select([
        'id',
        'participantId',
        'userId',
        'displayName',
        'businessNo',
        'units',
        'groups',
        'items',
        sql<string>`total::text`.as('amount'),
        sql<number | null>`case when ${unit} is not null
          then (rank() over (partition by ${unit} order by ${order}))::int end`.as('place'),
        sql<number>`(count(*) over (partition by ${unit}))::int`.as('of'),
        sql<boolean>`count(*) over (partition by display_name, units->0->>'id') > 1`.as('namesake'),
        // a list by place keeps those who are counted together, together
        (audience.rankWithin === null
          ? sql<string | null>`null`
          : unitOfKind(audience.rankWithin, 'name')
        ).as('ranking'),
      ])
      .where('tenantId', '=', tenantId)
      .where('publicationId', '=', publicationId)
  }

const rowOf = ({ amount, ...row }: Omit<AccountRow, 'total'> & { amount: string }): AccountRow => ({
  ...row,
  total: amount,
})

export interface AccountsFilter {
  /** a name, or the unit somebody stands in */
  readonly q?: string
  /** whether it looks at people's numbers too, which only their administrator reads */
  readonly numbers?: boolean
  /** a unit they stand in or under */
  readonly unitId?: string
  /** only those who share this unit with somebody, being of its kind */
  readonly within?: { readonly typeId: string; readonly id: string }
  /** only this person: whoever has no unit to share sees nobody else */
  readonly only?: string
  readonly sort: 'rank' | 'name'
  readonly page: number
  readonly limit: number
}

export const accountsPage = (
  tenantId: string,
  publicationId: string,
  audience: Pick<Audience, 'rankWithin' | 'ties'>,
  filter: AccountsFilter,
) =>
  Effect.gen(function* () {
    const matching: Expression<SqlBool>[] = []
    if (filter.q !== undefined && filter.q !== '') {
      const like = likeContains(filter.q)
      matching.push(
        filter.numbers === true
          ? sql`(display_name ilike ${like} or units->0->>'name' ilike ${like} or business_no ilike ${like})`
          : sql`(display_name ilike ${like} or units->0->>'name' ilike ${like})`,
      )
    }
    if (filter.unitId !== undefined) matching.push(inUnit(filter.unitId))
    if (filter.within !== undefined) matching.push(sameUnit(filter.within))
    if (filter.only !== undefined) matching.push(sql`participant_id = ${filter.only}::uuid`)
    const total = yield* db.query((k) => {
      let query = k
        .selectFrom('AssessmentPublicationAccount')
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('tenantId', '=', tenantId)
        .where('publicationId', '=', publicationId)
      for (const one of matching) query = query.where(one)
      return query.executeTakeFirstOrThrow()
    })
    const count = Number(total.count)
    const { page, offset } = pageWindow(filter.page, filter.limit, count)
    const rows = yield* db.query((k) => {
      let query = k
        .with('placed', ranked(tenantId, publicationId, audience))
        .selectFrom('placed')
        .selectAll()
      for (const one of matching) query = query.where(one)
      if (filter.sort === 'rank') {
        query = query
          .orderBy('placed.ranking', (order) => order.asc().nullsLast())
          .orderBy('placed.place', (order) => order.asc().nullsLast())
      }
      return query
        .orderBy(sql`units->0->>'name'`)
        .orderBy('placed.displayName')
        .orderBy('placed.id')
        .limit(filter.limit)
        .offset(offset)
        .execute()
    })
    return {
      items: rows.map((row) => rowOf(row as never)),
      total: count,
      page,
      pageSize: filter.limit,
    }
  })

/** an account as it was taken, with the place it takes among the others */
export interface AccountWhole extends FrozenAccount {
  readonly id: string
  readonly place: number | null
  readonly of: number
}

/**
 * One person of a publication, whole, by who they are in the round or who
 * they sign in as.
 *
 * Their place is one more than how many came to more, by the comparison the
 * list is ordered by. Counted for this one person: the moment a publication
 * opens everybody asks, and ordering everybody for each of them would not do.
 */
export const accountOf = (
  tenantId: string,
  publicationId: string,
  audience: Pick<Audience, 'rankWithin' | 'ties'>,
  who: { readonly participantId: string } | { readonly userId: string },
) =>
  Effect.gen(function* () {
    const row = yield* db.query((k) => {
      const query = k
        .selectFrom('AssessmentPublicationAccount')
        .select([...WHOLE, 'id', sql<string>`total::text`.as('amount')])
        .where('tenantId', '=', tenantId)
        .where('publicationId', '=', publicationId)
      return (
        'participantId' in who
          ? query.where('participantId', '=', who.participantId)
          : query.where('userId', '=', who.userId)
      ).executeTakeFirst()
    })
    if (row === undefined) return null
    const { amount, ...person } = row
    const { rankWithin, ties } = audience
    const unit =
      rankWithin === null ? null : person.units.find(({ typeId }) => typeId === rankWithin)
    const whole = { ...person, total: amount }
    if (unit === undefined) return { ...whole, place: null, of: 0 } satisfies AccountWhole
    const others = sql.join([sql`total`, ...ties.map(cameTo)])
    const theirs = sql.join([
      sql`${amount}::numeric`,
      ...ties.map((id) => sql`${person.groups[id] ?? '0'}::numeric`),
    ])
    const { place, of } = yield* db.query((k) => {
      const query = k
        .selectFrom('AssessmentPublicationAccount')
        .select([
          sql<number>`(1 + count(*) filter (where (${others}) > (${theirs})))::int`.as('place'),
          sql<number>`count(*)::int`.as('of'),
        ])
        .where('tenantId', '=', tenantId)
        .where('publicationId', '=', publicationId)
      return (
        rankWithin === null || unit === null
          ? query
          : query.where(sameUnit({ typeId: rankWithin, id: unit.id }))
      ).executeTakeFirstOrThrow()
    })
    return { ...whole, place, of } satisfies AccountWhole
  })

/** the units people of a publication stand in, with how many of them */
export const unitsOf = (tenantId: string, publicationId: string) =>
  db.query((k) =>
    k
      .selectFrom('AssessmentPublicationAccount')
      .innerJoin(
        sql<{
          unit: { id: string; typeId: string; name: string }
        }>`jsonb_array_elements(units)`.as<'step'>(sql`step(unit)`),
        (join) => join.onTrue(),
      )
      .select([
        sql<string>`step.unit->>'id'`.as('unitId'),
        sql<string>`step.unit->>'typeId'`.as('typeId'),
        sql<string>`step.unit->>'name'`.as('unitName'),
        sql<number>`count(*)::int`.as('people'),
      ])
      .where('tenantId', '=', tenantId)
      .where('publicationId', '=', publicationId)
      .groupBy([sql`1`, sql`2`, sql`3`])
      .orderBy(sql`3`)
      .orderBy(sql`1`)
      .execute(),
  )

export const insertEvent = (
  tenantId: string,
  publicationId: string,
  event: {
    readonly kind: 'made' | 'remade' | 'changed' | 'checked' | 'confirmed' | 'withdrawn' | 'ended'
    readonly actorId: string
    readonly details?: Record<string, unknown>
  },
) =>
  db.query((k) =>
    k
      .insertInto('AssessmentPublicationEvent')
      .values({
        tenantId,
        publicationId,
        kind: event.kind,
        actorId: event.actorId,
        details: jsonb(event.details ?? {}),
        occurredAt: sql`clock_timestamp()`,
      })
      .execute(),
  )

export const eventsPage = (
  tenantId: string,
  publicationId: string,
  page: { readonly before?: { readonly at: string; readonly id: string }; readonly limit: number },
) =>
  db.query((k) => {
    let query = k
      .selectFrom('AssessmentPublicationEvent as e')
      .leftJoin('User as u', (join) =>
        join.onRef('u.tenantId', '=', 'e.tenantId').onRef('u.id', '=', 'e.actorId'),
      )
      .select(['e.id', 'e.kind', 'e.details', 'u.displayName as actorName'])
      .select(
        sql<string>`to_char(e.occurred_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as(
          'at',
        ),
      )
      .where('e.tenantId', '=', tenantId)
      .where('e.publicationId', '=', publicationId)
    if (page.before !== undefined) {
      const { at, id } = page.before
      query = query.where(sql<SqlBool>`(e.occurred_at, e.id) < (${at}::timestamptz, ${id}::uuid)`)
    }
    return query.orderBy('e.occurredAt', 'desc').orderBy('e.id', 'desc').limit(page.limit).execute()
  })

/** what these people are called now, for whoever is named as having done something */
export const namesOf = (tenantId: string, userIds: readonly string[]) =>
  userIds.length === 0
    ? Effect.succeed(new Map<string, string>())
    : db
        .query((k) =>
          k
            .selectFrom('User')
            .select(['id', 'displayName'])
            .where('tenantId', '=', tenantId)
            .where('id', 'in', [...userIds])
            .execute(),
        )
        .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.id, row.displayName]))))
