import { Effect } from 'effect'
import { sql } from 'kysely'
import { Db } from '@qualy/plugin-database/plugin'
import { entities } from '../db/entities.ts'
import type { Drafts, Dropped, EditionState, PageLine, Seen } from './shapes.ts'

// The tables of the library, as queries. Who may see or change what is the
// caller's to know; everything here is of one tenant.

export const db = Db.scope([...entities] as const)

export const jsonb = <T>(value: T) => sql<T>`${JSON.stringify(value)}::jsonb`
export const texts = (values: readonly string[]) => sql<string[]>`${[...values]}::text[]`

// ---------------------------------------------------------------------------
// charters and their editions
// ---------------------------------------------------------------------------

export interface CharterRow {
  readonly id: string
  readonly orgNodeId: string
  readonly currentEditionId: string | null
  readonly draftEditionId: string | null
  readonly openOriginal: boolean
  readonly withdrawnAt: Date | null
}

const CHARTER = [
  'id',
  'orgNodeId',
  'currentEditionId',
  'draftEditionId',
  'openOriginal',
  'withdrawnAt',
] as const

export const charterOf = (tenantId: string, id: string, lock = false) =>
  db
    .query((k) =>
      k
        .selectFrom('Charter')
        .select(CHARTER)
        .where('tenantId', '=', tenantId)
        .where('id', '=', id)
        .$if(lock, (q) => q.forUpdate())
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row): CharterRow | null => row ?? null))

export interface EditionRow {
  readonly id: string
  readonly charterId: string
  readonly number: number
  readonly state: EditionState
  readonly reason: string | null
  readonly attachmentId: string
  readonly fileName: string
  readonly digest: string | null
  readonly pagesTotal: number | null
  readonly pagesRead: number
  readonly paged: boolean | null
  readonly title: string
  readonly code: string | null
  readonly issuer: string | null
  /** a day, as `2025-03-08` */
  readonly effectiveOn: string | null
  readonly summary: string | null
  readonly drafted: readonly string[]
  readonly likelyOf: string | null
  readonly likeness: 'same' | 'later' | 'refused' | null
  readonly remarks: readonly string[]
  readonly dropped: readonly Dropped[]
  readonly tidying: 'proposed' | 'working' | 'drafted' | 'failed' | 'declined' | 'done' | null
  readonly drafts: Drafts | null
  readonly revision: number
  readonly createdAt: Date
  readonly createdBy: string
  readonly publishedAt: Date | null
}

const EDITION = [
  'id',
  'charterId',
  'number',
  'state',
  'reason',
  'attachmentId',
  'fileName',
  'digest',
  'pagesTotal',
  'pagesRead',
  'paged',
  'title',
  'code',
  'issuer',
  'effectiveOn',
  'summary',
  'drafted',
  'likelyOf',
  'likeness',
  'remarks',
  'dropped',
  'tidying',
  'drafts',
  'revision',
  'createdAt',
  'createdBy',
  'publishedAt',
] as const

/** a day as the database hands it over, whichever way its driver writes one */
const dayOf = (value: unknown): string | null =>
  value === null || value === undefined
    ? null
    : value instanceof Date
      ? `${String(value.getFullYear())}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
      : String(value).slice(0, 10)

const editionRow = (row: Record<string, unknown>) =>
  ({ ...row, effectiveOn: dayOf(row['effectiveOn']) }) as unknown as EditionRow

export const editionOf = (tenantId: string, id: string, lock = false) =>
  db
    .query((k) =>
      k
        .selectFrom('CharterEdition')
        .select(EDITION)
        .where('tenantId', '=', tenantId)
        .where('id', '=', id)
        .$if(lock, (q) => q.forUpdate())
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row): EditionRow | null => (row ? editionRow(row) : null)))

export const editionsOf = (tenantId: string, charterId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('CharterEdition')
        .select(EDITION)
        .where('tenantId', '=', tenantId)
        .where('charterId', '=', charterId)
        .where('state', '!=', 'dropped')
        .orderBy('number', 'desc')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map(editionRow)))

type EditionChange = Partial<{
  readonly state: EditionState
  readonly reason: string | null
  readonly attachmentId: string
  readonly fileName: string
  readonly digest: string | null
  readonly pagesTotal: number | null
  readonly pagesRead: number
  readonly paged: boolean | null
  readonly title: string
  readonly code: string | null
  readonly issuer: string | null
  readonly effectiveOn: string | null
  readonly summary: string | null
  readonly drafted: readonly string[]
  readonly likelyOf: string | null
  readonly likeness: EditionRow['likeness']
  /** `Remark`s, and whatever a reading of another time left */
  readonly remarks: readonly string[]
  readonly dropped: readonly Dropped[]
  readonly tidying: EditionRow['tidying']
  readonly drafts: Drafts | null
  readonly reader: string
  readonly publishedAt: Date
  readonly publishedBy: string
}>

/** writes these of an edition; a revision on, where it is somebody's doing */
export const changeEdition = (
  tenantId: string,
  id: string,
  change: EditionChange,
  by?: { readonly at: Date; readonly userId: string },
) => {
  const { drafted, remarks, dropped, drafts, ...plain } = change
  return db
    .query((k) =>
      k
        .updateTable('CharterEdition')
        .set((eb) => ({
          ...plain,
          ...(drafted ? { drafted: texts(drafted) } : {}),
          ...(remarks ? { remarks: texts(remarks) } : {}),
          ...(dropped ? { dropped: jsonb([...dropped]) } : {}),
          ...(drafts === undefined ? {} : { drafts: drafts === null ? null : jsonb(drafts) }),
          ...(by
            ? { updatedAt: by.at, updatedBy: by.userId, revision: eb('revision', '+', 1) }
            : {}),
        }))
        .where('tenantId', '=', tenantId)
        .where('id', '=', id)
        .returning('revision')
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row?.revision ?? 0))
}

// ---------------------------------------------------------------------------
// what an edition is made of
// ---------------------------------------------------------------------------

export interface PageRow {
  readonly number: number
  readonly width: number | null
  readonly height: number | null
  readonly lines: readonly PageLine[]
  readonly seen: Seen | null
  readonly unclear: boolean
  readonly confirmedAt: Date | null
}

const PAGE = ['number', 'width', 'height', 'lines', 'seen', 'unclear', 'confirmedAt'] as const

export const pagesOf = (tenantId: string, editionId: string, only?: readonly number[]) =>
  db
    .query((k) =>
      k
        .selectFrom('CharterPage')
        .select(PAGE)
        .where('tenantId', '=', tenantId)
        .where('editionId', '=', editionId)
        .$if(only !== undefined, (q) =>
          q.where('number', 'in', only!.length > 0 ? [...only!] : [0]),
        )
        .orderBy('number')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows as readonly PageRow[]))

export const keepPage = (tenantId: string, editionId: string, page: Omit<PageRow, 'confirmedAt'>) =>
  db.query((k) =>
    k
      .insertInto('CharterPage')
      .values({
        tenantId,
        editionId,
        number: page.number,
        width: page.width,
        height: page.height,
        lines: jsonb([...page.lines]),
        seen: page.seen === null ? null : jsonb(page.seen),
        unclear: page.unclear,
      })
      .onConflict((on) =>
        on.columns(['tenantId', 'editionId', 'number']).doUpdateSet((eb) => ({
          width: eb.ref('excluded.width'),
          height: eb.ref('excluded.height'),
          lines: eb.ref('excluded.lines'),
          seen: eb.ref('excluded.seen'),
          unclear: eb.ref('excluded.unclear'),
          confirmedAt: null,
          confirmedBy: null,
        })),
      )
      .execute(),
  )

export const confirmPage = (
  tenantId: string,
  editionId: string,
  number: number,
  by: { readonly at: Date; readonly userId: string } | null,
) =>
  db.query((k) =>
    k
      .updateTable('CharterPage')
      .set({ confirmedAt: by?.at ?? null, confirmedBy: by?.userId ?? null })
      .where('tenantId', '=', tenantId)
      .where('editionId', '=', editionId)
      .where('number', '=', number)
      .execute(),
  )

export const markPage = (tenantId: string, editionId: string, number: number, unclear: boolean) =>
  db.query((k) =>
    k
      .updateTable('CharterPage')
      .set({ unclear })
      .where('tenantId', '=', tenantId)
      .where('editionId', '=', editionId)
      .where('number', '=', number)
      .execute(),
  )

export interface DoubtRow {
  readonly id: string
  readonly page: number
  readonly line: string
  readonly before: string
  readonly after: string
  readonly readings: readonly string[]
  readonly position: number
  readonly settled: string | null
}

const DOUBT = ['id', 'page', 'line', 'before', 'after', 'readings', 'position', 'settled'] as const

export const doubtsOf = (tenantId: string, editionId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('CharterDoubt')
        .select(DOUBT)
        .where('tenantId', '=', tenantId)
        .where('editionId', '=', editionId)
        .orderBy('page')
        .orderBy('position')
        .orderBy('id')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows as readonly DoubtRow[]))

/** what is still in doubt on a page, taken away for another reading of it to say anew */
export const dropOpenDoubts = (tenantId: string, editionId: string, page: number) =>
  db.query((k) =>
    k
      .deleteFrom('CharterDoubt')
      .where('tenantId', '=', tenantId)
      .where('editionId', '=', editionId)
      .where('page', '=', page)
      .where('settled', 'is', null)
      .execute(),
  )

export const settleDoubt = (
  tenantId: string,
  ids: readonly string[],
  settled: string,
  by: { readonly at: Date; readonly userId: string },
) =>
  ids.length === 0
    ? Effect.void
    : db.query((k) =>
        k
          .updateTable('CharterDoubt')
          .set({ settled, settledAt: by.at, settledBy: by.userId })
          .where('tenantId', '=', tenantId)
          .where('id', 'in', [...ids])
          .execute(),
      )

export interface ClauseRow {
  readonly id: string
  readonly key: string
  readonly kind: 'section' | 'clause'
  readonly position: number
  readonly depth: number
  readonly label: string
  /** what it is called among all of them, as it was published; empty until then */
  readonly path: string
  readonly seat: number | null
  readonly topic: string
  readonly topicDrafted: boolean
  readonly body: string
  readonly readBody: string | null
  readonly readLabel: string | null
  readonly lines: readonly string[]
  readonly origin: 'file' | 'drafted' | 'written'
  readonly sources: readonly { readonly key: string; readonly words: string }[] | null
  readonly gap: boolean
}

export const CLAUSE = [
  'id',
  'key',
  'kind',
  'position',
  'depth',
  'label',
  'path',
  'seat',
  'topic',
  'topicDrafted',
  'body',
  'readBody',
  'readLabel',
  'lines',
  'origin',
  'sources',
  'gap',
] as const

export const clausesIn = (tenantId: string, editionId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('CharterClause')
        .select(CLAUSE)
        .where('tenantId', '=', tenantId)
        .where('editionId', '=', editionId)
        .orderBy('position')
        .orderBy('id')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows as readonly ClauseRow[]))

/**
 * How many pages of a file are read by now. Several are read side by side and
 * say so in whatever order they are written, so the number only ever grows.
 */
export const pagesReadBy = (tenantId: string, editionId: string, read: number, total: number) =>
  db.query((k) =>
    k
      .updateTable('CharterEdition')
      .set({ pagesRead: sql<number>`greatest(pages_read, ${read})`, pagesTotal: total })
      .where('tenantId', '=', tenantId)
      .where('id', '=', editionId)
      .execute(),
  )

/** the number of the next edition of a charter: one that was taken away again gave its own back */
export const nextNumber = (tenantId: string, charterId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('CharterEdition')
        .select((eb) => eb.fn.max('number').as('last'))
        .where('tenantId', '=', tenantId)
        .where('charterId', '=', charterId)
        .where('state', '<>', 'dropped')
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => Number(row?.last ?? 0) + 1))

/** all the clauses of the edition one of them is in, where that is an edition of this charter */
export const clausesBeside = Effect.fnUntraced(function* (
  tenantId: string,
  charterId: string,
  clauseId: string,
) {
  const own = yield* db.query((k) =>
    k
      .selectFrom('CharterClause as l')
      .innerJoin('CharterEdition as e', (join) =>
        join.onRef('e.tenantId', '=', 'l.tenantId').onRef('e.id', '=', 'l.editionId'),
      )
      .select('l.editionId')
      .where('l.tenantId', '=', tenantId)
      .where('l.id', '=', clauseId)
      .where('e.charterId', '=', charterId)
      .executeTakeFirst(),
  )
  return own === undefined ? [] : yield* clausesIn(tenantId, own.editionId)
})

/** what is written for a clause; what is not said is as the table has it */
export type NewClause = Pick<ClauseRow, 'kind' | 'position' | 'depth'> &
  Partial<Omit<ClauseRow, 'id' | 'kind' | 'position' | 'depth' | 'path' | 'seat'>>

const AT_ONCE = 200

export const addClauses = (tenantId: string, editionId: string, clauses: readonly NewClause[]) =>
  Effect.gen(function* () {
    const ids: string[] = []
    for (let at = 0; at < clauses.length; at += AT_ONCE) {
      const rows = yield* db.query((k) =>
        k
          .insertInto('CharterClause')
          .values(
            clauses.slice(at, at + AT_ONCE).map((clause) => ({
              tenantId,
              editionId,
              ...(clause.key === undefined ? {} : { key: clause.key }),
              kind: clause.kind,
              position: clause.position,
              depth: clause.depth,
              label: clause.label ?? '',
              topic: clause.topic ?? '',
              topicDrafted: clause.topicDrafted ?? false,
              body: clause.body ?? '',
              readBody: clause.readBody ?? null,
              readLabel: clause.readLabel ?? null,
              lines: texts(clause.lines ?? []),
              origin: clause.origin ?? 'file',
              sources: clause.sources ? jsonb([...clause.sources]) : null,
              gap: clause.gap ?? false,
            })),
          )
          .returning('id')
          .execute(),
      )
      ids.push(...rows.map(({ id }) => id))
    }
    return ids
  })

/** writes down what each clause is called, for whoever refers to one by itself */
export const callClauses = (
  tenantId: string,
  editionId: string,
  clauses: readonly Pick<ClauseRow, 'id' | 'path' | 'seat'>[],
) =>
  db.query((k) =>
    sql`
      update charter_clauses c set path = v.path, seat = v.seat
      from unnest(
        ${clauses.map(({ id }) => id)}::uuid[],
        ${clauses.map(({ path }) => path)}::text[],
        ${clauses.map(({ seat }) => seat)}::int[]
      ) as v (id, path, seat)
      where c.tenant_id = ${tenantId} and c.edition_id = ${editionId} and c.id = v.id
    `.execute(k as never),
  )

/** takes away what an edition was made into, for it to be made anew */
export const clearEdition = (tenantId: string, editionId: string) =>
  Effect.gen(function* () {
    for (const table of ['CharterDoubt', 'CharterClause'] as const) {
      yield* db.query((k) =>
        k
          .deleteFrom(table)
          .where('tenantId', '=', tenantId)
          .where('editionId', '=', editionId)
          .execute(),
      )
    }
  })

export const addDoubts = (
  tenantId: string,
  editionId: string,
  doubts: readonly Omit<DoubtRow, 'id' | 'settled'>[],
) =>
  Effect.gen(function* () {
    for (let at = 0; at < doubts.length; at += AT_ONCE) {
      yield* db.query((k) =>
        k
          .insertInto('CharterDoubt')
          .values(
            doubts.slice(at, at + AT_ONCE).map(({ readings, ...doubt }) => ({
              tenantId,
              editionId,
              ...doubt,
              readings: texts(readings),
            })),
          )
          .execute(),
      )
    }
  })
