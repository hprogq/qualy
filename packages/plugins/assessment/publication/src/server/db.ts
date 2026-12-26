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
  /** which making of it this is */
  readonly contentHash: string
}

export interface PublicationContentRow extends PublicationRow {
  readonly notes: string
  readonly revision: number
  readonly position: string
  readonly round: FrozenRound
  readonly madeAt: number
  readonly madeBy: string
  readonly confirmedBy: string | null
  readonly endReason: string | null
}

const DECIDED = ['id', 'batchId', 'name', 'people', 'audience', 'stageId', 'contentHash'] as const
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
  contentHash: string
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
  contentHash: row.contentHash,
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
        .select(['notes', 'revision', 'round', 'madeBy', 'confirmedBy', 'endReason'])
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

/**
 * Everybody of one making of a publication as far as putting them beside one
 * another needs, with the groups it is told by. Nobody where it was made
 * again meanwhile: the hash names the making.
 */
export const sheetRowsOf = (tenantId: string, publicationId: string, contentHash: string) =>
  Effect.gen(function* () {
    const made = yield* db.query((k) =>
      k
        .selectFrom('AssessmentPublication')
        .select(sql<FrozenRound['groups']>`round->'groups'`.as('groups'))
        .where('tenantId', '=', tenantId)
        .where('id', '=', publicationId)
        .where('contentHash', '=', contentHash)
        .executeTakeFirst(),
    )
    if (made === undefined) return null
    const rows = yield* db.query((k) =>
      k
        .selectFrom('AssessmentPublicationAccount as a')
        .innerJoin('AssessmentPublication as p', (join) =>
          join.onRef('p.tenantId', '=', 'a.tenantId').onRef('p.id', '=', 'a.publicationId'),
        )
        .select([
          'a.id',
          'a.participantId',
          'a.userId',
          'a.displayName as name',
          'a.businessNo as number',
          'a.units',
          'a.groups',
        ])
        .select(sql<string>`a.total::text`.as('amount'))
        .where('a.tenantId', '=', tenantId)
        .where('a.publicationId', '=', publicationId)
        .where('p.contentHash', '=', contentHash)
        .execute(),
    )
    return rows.length === 0 ? null : { groups: made.groups, rows }
  })

/** the publications of a round somebody confirmed, each with the moment it is of */
export const confirmedCopies = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentPublication')
        .select(['id', 'name', 'contentHash'])
        .select((eb) => [
          ms(eb.ref('asOf')).as('asOfMs'),
          sql<string>`position::text`.as('positionText'),
        ])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('confirmedAt', 'is not', null)
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map(({ asOfMs, positionText, ...row }) => ({
          ...row,
          asOf: Math.round(asOfMs),
          position: positionText,
        })),
      ),
    )

/**
 * How one of them adds up, and what each question came to for everybody in
 * it: as much of a copy as its statistics are told from.
 */
export const copyOf = (tenantId: string, batchId: string, id: string) =>
  Effect.gen(function* () {
    const made = yield* db.query((k) =>
      k
        .selectFrom('AssessmentPublication')
        .select([
          sql<FrozenRound['groups']>`round->'groups'`.as('groups'),
          sql<FrozenRound['items']>`round->'items'`.as('items'),
          sql<FrozenRound['unitTypes']>`round->'unitTypes'`.as('unitTypes'),
        ])
        .where('tenantId', '=', tenantId)
        .where('batchId', '=', batchId)
        .where('id', '=', id)
        .where('confirmedAt', 'is not', null)
        .executeTakeFirst(),
    )
    if (made === undefined) return null
    const people = yield* db.query((k) =>
      k
        .selectFrom('AssessmentPublicationAccount')
        .select(['participantId', 'units', 'items'])
        .where('tenantId', '=', tenantId)
        .where('publicationId', '=', id)
        .execute(),
    )
    return { ...made, people }
  })

/** one person of a publication, whole, as it was taken */
export interface AccountWhole extends FrozenAccount {
  readonly id: string
}

/** by who they are in the round, or who they sign in as */
export const accountOf = (
  tenantId: string,
  publicationId: string,
  who: { readonly participantId: string } | { readonly userId: string },
) =>
  db
    .query((k) => {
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
    .pipe(
      Effect.map((row): AccountWhole | null => {
        if (row === undefined) return null
        const { amount, ...person } = row
        return { ...person, total: amount }
      }),
    )

/** what these rows of a publication came to, question by question */
export const itemAmountsOf = (tenantId: string, publicationId: string, ids: readonly string[]) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentPublicationAccount')
        .select(['id', 'items'])
        .where('tenantId', '=', tenantId)
        .where('publicationId', '=', publicationId)
        .where('id', '=', sql<string>`any(${[...ids]}::uuid[])`)
        .execute(),
    )
    .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.id, row.items]))))

/** every claim of these rows of a publication, as it was taken */
export const claimsOf = (tenantId: string, publicationId: string, ids: readonly string[]) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentPublicationAccount')
        .select(['id', 'claims'])
        .where('tenantId', '=', tenantId)
        .where('publicationId', '=', publicationId)
        .where('id', '=', sql<string>`any(${[...ids]}::uuid[])`)
        .execute(),
    )
    .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.id, row.claims]))))

/** the publications of a round somebody is in, and what they came to in each */
export const totalsOf = (tenantId: string, batchId: string, userId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentPublicationAccount as a')
        .innerJoin('AssessmentPublication as p', (join) =>
          join.onRef('p.tenantId', '=', 'a.tenantId').onRef('p.id', '=', 'a.publicationId'),
        )
        .select(['a.publicationId', sql<string>`a.total::text`.as('amount')])
        .where('a.tenantId', '=', tenantId)
        .where('a.userId', '=', userId)
        .where('p.batchId', '=', batchId)
        .execute(),
    )
    .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.publicationId, row.amount]))))

/** claims of a publication that count for nothing because nobody had decided them */
export const UNDECIDED = ['in_review', 'needs_revision', 'draft'] as const

/** one of them, in order of how near it was to being decided */
export interface Uncounted {
  readonly participantId: string
  readonly entryId: string
  readonly itemId: string
  readonly status: (typeof UNDECIDED)[number]
  readonly revisionId: string | null
}

export const uncountedPage = (
  tenantId: string,
  publicationId: string,
  window: { readonly offset: number; readonly limit: number },
) =>
  db
    .query((k) =>
      sql<Uncounted>`
        select a.participant_id as "participantId", c.claim->>'entryId' as "entryId",
               c.claim->>'itemId' as "itemId", c.claim->>'status' as status,
               c.claim->>'revisionId' as "revisionId"
          from assessment_publication_accounts a
         cross join lateral jsonb_array_elements(a.claims) as c (claim)
         where a.tenant_id = ${tenantId} and a.publication_id = ${publicationId}
           and c.claim->>'status' = any(${[...UNDECIDED]}::text[])
         order by array_position(${[...UNDECIDED]}::text[], c.claim->>'status'),
                  a.units->0->>'name', a.display_name, 1, 2
         offset ${window.offset} limit ${window.limit}`.execute(k),
    )
    .pipe(Effect.map(({ rows }) => rows))

/** when each person who has seen it saw it first, by who they are in the round */
export const viewsOf = (tenantId: string, publicationId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentPublicationView')
        .select(['participantId', ms(sql<Date>`seen_at`).as('at')])
        .where('tenantId', '=', tenantId)
        .where('publicationId', '=', publicationId)
        .execute(),
    )
    .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.participantId, row.at]))))

export const viewOf = (tenantId: string, publicationId: string, participantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentPublicationView')
        .select(ms(sql<Date>`seen_at`).as('at'))
        .where('tenantId', '=', tenantId)
        .where('publicationId', '=', publicationId)
        .where('participantId', '=', participantId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row?.at ?? null))

/** somebody has their result before them; when they already had, that stands */
export const noteView = (tenantId: string, publicationId: string, participantId: string) =>
  db.query((k) =>
    k
      .insertInto('AssessmentPublicationView')
      .values({ tenantId, publicationId, participantId, seenAt: sql`clock_timestamp()` } as never)
      .onConflict((conflict) =>
        conflict.columns(['tenantId', 'publicationId', 'participantId']).doNothing(),
      )
      .execute(),
  )

/** the publications of a round somebody has seen */
export const seenBy = (tenantId: string, batchId: string, userId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentPublicationView as v')
        .innerJoin('AssessmentPublicationAccount as a', (join) =>
          join
            .onRef('a.tenantId', '=', 'v.tenantId')
            .onRef('a.publicationId', '=', 'v.publicationId')
            .onRef('a.participantId', '=', 'v.participantId'),
        )
        .innerJoin('AssessmentPublication as p', (join) =>
          join.onRef('p.tenantId', '=', 'v.tenantId').onRef('p.id', '=', 'v.publicationId'),
        )
        .select(['v.publicationId', ms(sql<Date>`v.seen_at`).as('at')])
        .where('v.tenantId', '=', tenantId)
        .where('p.batchId', '=', batchId)
        .where('a.userId', '=', userId)
        .execute(),
    )
    .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.publicationId, row.at]))))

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

/** the last time it was held against the record of the round, by itself or as it was confirmed */
export const lastCheckOf = (tenantId: string, publicationId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssessmentPublicationEvent')
        .select(['kind', 'details', ms(sql<Date>`occurred_at`).as('at')])
        .where('tenantId', '=', tenantId)
        .where('publicationId', '=', publicationId)
        // one that was made again since is another copy, and was held against nothing yet
        .where('kind', 'in', ['checked', 'confirmed', 'made', 'remade'])
        .orderBy('occurredAt', 'desc')
        .orderBy('id', 'desc')
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) => {
        if (row === undefined || row.kind === 'made' || row.kind === 'remade') return null
        const { intact, frame, differences } = row.details as {
          intact?: boolean
          frame?: boolean
          differences?: number
        }
        return {
          at: row.at,
          // it is confirmed only once it has come out again as it is
          fine:
            row.kind === 'confirmed' || (intact === true && frame === true && differences === 0),
        }
      }),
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
