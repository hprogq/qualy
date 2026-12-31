import { Effect } from 'effect'
import { type RawBuilder, sql } from 'kysely'
import { likeContains } from '@qualy/api-kit/schema'
import { shelf } from '../charters/access.ts'
import { db, jsonb } from '../charters/db.ts'
import type { Cells, Column } from './columns.ts'

// The tables of dictionaries, as queries. Who may see or change what is the
// caller's to know; everything here is of one tenant.

export type EditionState = 'draft' | 'published' | 'replaced'

export interface DictionaryRecord {
  readonly id: string
  readonly orgNodeId: string
  readonly name: string
  readonly currentEditionId: string | null
  readonly draftEditionId: string | null
  readonly withdrawnAt: Date | null
  readonly updatedAt: Date
  readonly updatedBy: string
}

const DICTIONARY = [
  'id',
  'orgNodeId',
  'name',
  'currentEditionId',
  'draftEditionId',
  'withdrawnAt',
  'updatedAt',
  'updatedBy',
] as const

export const dictionaryOf = (tenantId: string, id: string, lock = false) =>
  db
    .query((k) =>
      k
        .selectFrom('Dictionary')
        .select(DICTIONARY)
        .where('tenantId', '=', tenantId)
        .where('id', '=', id)
        .$if(lock, (q) => q.forUpdate())
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row): DictionaryRecord | null => row ?? null))

export interface EditionRecord {
  readonly id: string
  readonly dictionaryId: string
  readonly number: number
  readonly state: EditionState
  readonly name: string
  /** what whoever published it calls it; null for as long as nobody has, and where nobody did */
  readonly label: string | null
  readonly columns: readonly Column[]
  readonly rows: number
  readonly repeated: number
  readonly changes: number
  readonly revision: number
  readonly createdAt: Date
  readonly updatedAt: Date
  readonly publishedAt: Date | null
  readonly publishedBy: string | null
}

const EDITION = [
  'id',
  'dictionaryId',
  'number',
  'state',
  'name',
  'label',
  'columns',
  'rows',
  'repeated',
  'changes',
  'revision',
  'createdAt',
  'updatedAt',
  'publishedAt',
  'publishedBy',
] as const

export const editionOf = (tenantId: string, id: string) =>
  db
    .query((k) =>
      k
        .selectFrom('DictionaryEdition')
        .select(EDITION)
        .where('tenantId', '=', tenantId)
        .where('id', '=', id)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row ?? null) as EditionRecord | null))

/** the editions of a dictionary, the newest first */
export const editionsOf = (tenantId: string, dictionaryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('DictionaryEdition')
        .select(EDITION)
        .where('tenantId', '=', tenantId)
        .where('dictionaryId', '=', dictionaryId)
        .orderBy('number', 'desc')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows as readonly EditionRecord[]))

export interface By {
  readonly at: Date
  readonly userId: string
}

export const addDictionary = (
  tenantId: string,
  { orgNodeId, name }: { readonly orgNodeId: string; readonly name: string },
  { at, userId }: By,
) =>
  db
    .query((k) =>
      k
        .insertInto('Dictionary')
        .values({
          tenantId,
          orgNodeId,
          name,
          createdAt: at,
          createdBy: userId,
          updatedAt: at,
          updatedBy: userId,
        })
        .returning('id')
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map(({ id }) => id))

export const addEdition = (
  tenantId: string,
  edition: Pick<
    EditionRecord,
    'dictionaryId' | 'number' | 'name' | 'columns' | 'rows' | 'repeated' | 'revision'
  >,
  { at, userId }: By,
) =>
  db
    .query((k) =>
      k
        .insertInto('DictionaryEdition')
        .values({
          tenantId,
          ...edition,
          columns: jsonb([...edition.columns]),
          state: 'draft',
          createdAt: at,
          createdBy: userId,
          updatedAt: at,
          updatedBy: userId,
        })
        .returning(EDITION)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => row as EditionRecord))

export const changeDictionary = (
  tenantId: string,
  id: string,
  change: Partial<{
    readonly name: string
    readonly currentEditionId: string | null
    readonly draftEditionId: string | null
    readonly withdrawnAt: Date | null
    readonly withdrawnBy: string | null
  }>,
  { at, userId }: By,
) =>
  db.query((k) =>
    k
      .updateTable('Dictionary')
      .set({ ...change, updatedAt: at, updatedBy: userId })
      .where('tenantId', '=', tenantId)
      .where('id', '=', id)
      .execute(),
  )

export const changeEdition = (
  tenantId: string,
  id: string,
  change: Partial<{
    readonly state: EditionState
    readonly name: string
    readonly label: string
    readonly columns: readonly Column[]
    readonly revision: number
    readonly rows: number
    readonly repeated: number
    readonly changes: number
    readonly publishedAt: Date
    readonly publishedBy: string
  }>,
  { at, userId }: By,
) => {
  const { columns, ...plain } = change
  return db.query((k) =>
    k
      .updateTable('DictionaryEdition')
      .set({
        ...plain,
        ...(columns ? { columns: jsonb([...columns]) } : {}),
        updatedAt: at,
        updatedBy: userId,
      })
      .where('tenantId', '=', tenantId)
      .where('id', '=', id)
      .execute(),
  )
}

// ---------------------------------------------------------------------------
// rows
// ---------------------------------------------------------------------------

/** the rows of one edition, as a condition on `dictionary_rows` named `r` */
export const standsIn = (
  tenantId: string,
  { dictionaryId, number }: Pick<EditionRecord, 'dictionaryId' | 'number'>,
): RawBuilder<boolean> =>
  sql<boolean>`(r.tenant_id = ${tenantId} and r.dictionary_id = ${dictionaryId}
    and r.since <= ${number} and (r.until is null or r.until > ${number}))`

export interface RowRecord {
  readonly key: string
  /** which row of the whole edition it is, from 1 */
  readonly number: number
  readonly position: number
  readonly revision: number
  /** the edition it stands in as it does since */
  readonly since: number
  readonly cells: Cells
  /** what a file has otherwise, which is said of the draft alone */
  readonly offered: Cells | null
}

type Of = Pick<EditionRecord, 'dictionaryId' | 'number'>

const FIELDS = sql`r.key, r.position, r.revision, r.since, r.cells, r.offered`

/** what stands in some columns of every row of an edition, in the order of both */
export const columnsOf = (tenantId: string, edition: Of, keys: readonly string[]) =>
  db.query((k) =>
    sql<{ key: string; number: number; said: readonly string[] }>`
      select r.key, (row_number() over (order by r.position, r.key))::int as number,
        array(select coalesce(r.cells ->> w.key, '')
          from unnest(${[...keys]}::text[]) with ordinality as w(key, at) order by w.at) as said
      from dictionary_rows r
      where ${standsIn(tenantId, edition)}
      order by r.position, r.key
    `
      .execute(k as never)
      .then(({ rows }) => rows),
  )

/**
 * A date or a number is shown as its kind writes it, and may have been
 * written otherwise: 2027.3.8 is looked for as 2027-03-08.
 */
export const figuresOf = (search: string): string | null => {
  const plain = search.normalize('NFKC').trim()
  if (!/^\d[\d-]{2,}$/u.test(plain)) return null
  const [first, ...others] = plain.split('-')
  return [[...first!].join(',?'), ...others.map((part) => part.replace(/^0/u, ''))].join('\\D?0?')
}

/** a row with something in one of these columns; what a column had that is gone is not looked at */
const holding = (columns: readonly Column[], search: string): RawBuilder<boolean> => {
  const said = sql`concat_ws(E'\\n', ${sql.join(
    columns.map(({ key }) => sql`r.cells ->> ${key}::text`),
  )})`
  const figures = figuresOf(search)
  return figures === null
    ? sql<boolean>`${said} ilike ${likeContains(search)}`
    : sql<boolean>`(${said} ilike ${likeContains(search)} or ${said} ~ ${figures})`
}

type Read = Of & Pick<EditionRecord, 'columns'>

export const countRows = (tenantId: string, edition: Read, search: string) =>
  db.query((k) =>
    sql<{ many: number }>`
      select count(*)::int as many from dictionary_rows r
      where ${standsIn(tenantId, edition)}
        ${search === '' ? sql`` : sql`and ${holding(edition.columns, search)}`}
    `
      .execute(k as never)
      .then(({ rows }) => rows[0]?.many ?? 0),
  )

/** a page of the rows of an edition; what is looked for keeps the numbers it has among all of them */
export const pageOfRows = (
  tenantId: string,
  edition: Read,
  {
    search,
    limit,
    offset,
  }: { readonly search: string; readonly limit: number; readonly offset: number },
) =>
  db.query((k) =>
    sql<RowRecord>`
      select * from (
        select ${FIELDS}, (row_number() over (order by r.position, r.key))::int as number
        from dictionary_rows r
        where ${standsIn(tenantId, edition)}
      ) r
      ${search === '' ? sql`` : sql`where ${holding(edition.columns, search)}`}
      order by r.number
      limit ${limit} offset ${offset}
    `
      .execute(k as never)
      .then(({ rows }) => rows as readonly RowRecord[]),
  )

/** these rows of an edition, as they stand in it */
export const rowsByKey = (tenantId: string, edition: Of, keys: readonly string[]) =>
  keys.length === 0
    ? Effect.succeed<readonly Omit<RowRecord, 'number'>[]>([])
    : db.query((k) =>
        sql<Omit<RowRecord, 'number'>>`
          select ${FIELDS} from dictionary_rows r
          where ${standsIn(tenantId, edition)} and r.key = any(${[...keys]}::uuid[])
          order by r.position, r.key
        `
          .execute(k as never)
          .then(({ rows }) => rows as readonly Omit<RowRecord, 'number'>[]),
      )

export interface RowWrite {
  /** null for a row nobody has given one yet */
  readonly key: string | null
  readonly position: number
  readonly cells: Cells
  readonly offered?: Cells | null
}

/** as many rows as go in with one statement */
const AT_ONCE = 1_000

/** takes rows out of the edition being worked on, and nowhere else */
const closeRows = (tenantId: string, { dictionaryId, number }: Of, keys: readonly string[]) =>
  Effect.gen(function* () {
    if (keys.length === 0) return
    // what only this edition has was never there for anybody
    yield* db.query((k) =>
      k
        .deleteFrom('DictionaryRow')
        .where('tenantId', '=', tenantId)
        .where('dictionaryId', '=', dictionaryId)
        .where('since', '=', number)
        .where('key', 'in', [...keys])
        .execute(),
    )
    yield* db.query((k) =>
      k
        .updateTable('DictionaryRow')
        .set({ until: number })
        .where('tenantId', '=', tenantId)
        .where('dictionaryId', '=', dictionaryId)
        .where('until', 'is', null)
        .where('key', 'in', [...keys])
        .execute(),
    )
  })

const keysInParts = <A>(all: readonly A[]): readonly (readonly A[])[] =>
  Array.from({ length: Math.ceil(all.length / AT_ONCE) }, (_, n) =>
    all.slice(n * AT_ONCE, (n + 1) * AT_ONCE),
  )

export const removeRows = (tenantId: string, edition: Of, keys: readonly string[]) =>
  Effect.forEach(keysInParts(keys), (some) => closeRows(tenantId, edition, some), { discard: true })

/**
 * Says of rows as they stand in the draft what a file has otherwise, or that
 * nothing is left to decide. What they say themselves is not touched by it.
 */
export const offerTo = (
  tenantId: string,
  { dictionaryId }: Of,
  rows: readonly { readonly key: string; readonly offered: Cells | null }[],
) =>
  Effect.forEach(
    keysInParts(rows),
    (some) =>
      db.query((k) =>
        sql`
          update dictionary_rows r set offered = nullif(o.offered, 'null'::jsonb)
          from jsonb_to_recordset(${JSON.stringify(some)}::jsonb) as o(key uuid, offered jsonb)
          where r.tenant_id = ${tenantId} and r.dictionary_id = ${dictionaryId}
            and r.until is null and r.key = o.key
        `.execute(k as never),
      ),
    { discard: true },
  )

/** nothing of a dictionary is left to decide about */
export const settleOffers = (tenantId: string, dictionaryId: string) =>
  db.query((k) =>
    k
      .updateTable('DictionaryRow')
      .set({ offered: null })
      .where('tenantId', '=', tenantId)
      .where('dictionaryId', '=', dictionaryId)
      .where('offered', 'is not', null)
      .execute(),
  )

/** how many rows of the draft have a cell somebody has to decide about */
export const countOffered = (tenantId: string, edition: Of) =>
  db.query((k) =>
    sql<{ many: number }>`
      select count(*)::int as many from dictionary_rows r
      where ${standsIn(tenantId, edition)} and r.offered is not null
    `
      .execute(k as never)
      .then(({ rows }) => rows[0]?.many ?? 0),
  )

/** every row of an edition as the first of another dictionary, each under the key it has */
export const copyRows = (
  tenantId: string,
  from: Of,
  { dictionaryId, number }: Of,
  { at, userId }: By,
) =>
  db.query((k) =>
    sql`
      insert into dictionary_rows (tenant_id, dictionary_id, key, since, position, cells, offered,
        changed_at, changed_by)
      select r.tenant_id, ${dictionaryId}, r.key, ${number}, r.position, r.cells, r.offered,
        ${at}, ${userId}
      from dictionary_rows r where ${standsIn(tenantId, from)}
    `.execute(k as never),
  )

/**
 * Writes rows into the edition being worked on. The edition before keeps the
 * ones it has, and a row that says again what it said there is the one it was.
 */
export const writeRows = Effect.fnUntraced(function* (
  tenantId: string,
  edition: Of,
  rows: readonly RowWrite[],
  { at, userId }: By,
) {
  for (const some of keysInParts(rows)) {
    const keys = some.flatMap(({ key }) => (key === null ? [] : [key]))
    yield* closeRows(tenantId, edition, keys)
    const before =
      keys.length === 0
        ? []
        : yield* db.query((k) =>
            k
              .selectFrom('DictionaryRow')
              .select(['id', 'key', 'cells', 'position', 'revision'])
              .where('tenantId', '=', tenantId)
              .where('dictionaryId', '=', edition.dictionaryId)
              .where('until', '=', edition.number)
              .where('key', 'in', keys)
              .execute(),
          )
    const was = new Map(before.map((row) => [row.key, row]))
    const again = some.flatMap((row) => {
      const there = row.key === null ? undefined : was.get(row.key)
      return there !== undefined && sameRow(there, row) ? [there] : []
    })
    if (again.length > 0) {
      yield* db.query((k) =>
        k
          .updateTable('DictionaryRow')
          .set({ until: null })
          .where('tenantId', '=', tenantId)
          .where(
            'id',
            'in',
            again.map(({ id }) => id),
          )
          .execute(),
      )
    }
    const back = new Set(again.map(({ key }) => key))
    yield* offerTo(
      tenantId,
      edition,
      some.flatMap(({ key, offered }) =>
        key !== null && back.has(key) && offered ? [{ key, offered }] : [],
      ),
    )
    const fresh = some.filter(({ key }) => key === null || !back.has(key))
    if (fresh.length === 0) continue
    yield* db.query((k) =>
      k
        .insertInto('DictionaryRow')
        .values(
          fresh.map(({ key, position, cells, offered }) => ({
            tenantId,
            dictionaryId: edition.dictionaryId,
            key: key ?? sql<string>`uuidv7()`,
            since: edition.number,
            position,
            cells: jsonb(cells),
            offered: offered ? jsonb(offered) : null,
            revision: (key === null ? 0 : (was.get(key)?.revision ?? 0)) + 1,
            changedAt: at,
            changedBy: userId,
          })),
        )
        .execute(),
    )
  }
})

/** whether a row stands where it stood and says what it said */
export const sameRow = (
  one: Pick<RowWrite, 'position' | 'cells'>,
  other: Pick<RowWrite, 'position' | 'cells'>,
): boolean => {
  const keys = new Set([...Object.keys(one.cells), ...Object.keys(other.cells)])
  return (
    one.position === other.position &&
    [...keys].every((key) => (one.cells[key] ?? '') === (other.cells[key] ?? ''))
  )
}

/** how many rows are new, otherwise or gone in an edition against the one before it */
export const changedRows = (tenantId: string, { dictionaryId, number }: Of) =>
  db.query((k) =>
    sql<{ many: number }>`
      select count(distinct r.key)::int as many from dictionary_rows r
      where r.tenant_id = ${tenantId} and r.dictionary_id = ${dictionaryId}
        and (r.since = ${number} or r.until = ${number})
    `
      .execute(k as never)
      .then(({ rows }) => rows[0]?.many ?? 0),
  )

/** puts everything back as the edition before had it */
export const dropRowsOf = (tenantId: string, { dictionaryId, number }: Of) =>
  Effect.gen(function* () {
    yield* settleOffers(tenantId, dictionaryId)
    yield* db.query((k) =>
      k
        .deleteFrom('DictionaryRow')
        .where('tenantId', '=', tenantId)
        .where('dictionaryId', '=', dictionaryId)
        .where('since', '=', number)
        .execute(),
    )
    yield* db.query((k) =>
      k
        .updateTable('DictionaryRow')
        .set({ until: null })
        .where('tenantId', '=', tenantId)
        .where('dictionaryId', '=', dictionaryId)
        .where('until', '=', number)
        .execute(),
    )
  })

export interface RowDifference {
  readonly key: string
  readonly position: number
  readonly was: Cells | null
  readonly now: Cells | null
}

/** what became of a row from one edition to another */
export type RowChange = 'added' | 'removed' | 'changed'

const BECAME: Readonly<Record<RowChange, RawBuilder<unknown>>> = {
  added: sql`d.was is null`,
  removed: sql`d.now is null`,
  changed: sql`d.was is not null and d.now is not null`,
}

/** what is different between two editions of a dictionary, in the order of its rows */
const apart = (tenantId: string, dictionaryId: string, from: number, to: number) => sql`
  select coalesce(a.key, b.key) as key, coalesce(b.position, a.position) as position,
    a.cells as was, b.cells as now
  from (select r.* from dictionary_rows r
    where ${standsIn(tenantId, { dictionaryId, number: from })}
      and r.until is not null and r.until <= ${to}) a
  full join (select r.* from dictionary_rows r
    where ${standsIn(tenantId, { dictionaryId, number: to })} and r.since > ${from}) b
    on b.key = a.key
  where a.cells is distinct from b.cells`

export const differencesOf = (
  tenantId: string,
  dictionaryId: string,
  {
    from,
    to,
    how,
    limit,
    offset,
  }: { from: number; to: number; how?: RowChange | undefined; limit: number; offset: number },
) =>
  db.query((k) =>
    sql<RowDifference>`
      select * from (${apart(tenantId, dictionaryId, from, to)}) d
      ${how === undefined ? sql`` : sql`where ${BECAME[how]}`}
      order by d.position, d.key limit ${limit} offset ${offset}
    `
      .execute(k as never)
      .then(({ rows }) => rows as readonly RowDifference[]),
  )

export const countDifferences = (
  tenantId: string,
  dictionaryId: string,
  from: number,
  to: number,
) =>
  db.query((k) =>
    sql<{ added: number; removed: number; changed: number }>`
      select count(*) filter (where ${BECAME.added})::int as added,
        count(*) filter (where ${BECAME.removed})::int as removed,
        count(*) filter (where ${BECAME.changed})::int as changed
      from (${apart(tenantId, dictionaryId, from, to)}) d
    `
      .execute(k as never)
      .then(({ rows }) => rows[0] ?? { added: 0, removed: 0, changed: 0 }),
  )

// ---------------------------------------------------------------------------
// the files they came from
// ---------------------------------------------------------------------------

/** what was brought into the editions of a dictionary, in the order it was */
export const filesOf = (tenantId: string, dictionaryId: string) =>
  db.query((k) =>
    k
      .selectFrom('DictionaryImport')
      .select([
        'appliedTo',
        'fileName',
        'attachmentId',
        sql<boolean>`pages is not null`.as('paged'),
        sql<boolean>`coalesce(jsonb_path_exists(pages, '$[*] ? (@.read == true)'), false)`.as(
          'read',
        ),
      ])
      .where('tenantId', '=', tenantId)
      .where('dictionaryId', '=', dictionaryId)
      .where('appliedTo', 'is not', null)
      .orderBy('appliedAt')
      .orderBy('id')
      .execute(),
  )

/**
 * Forgets what was brought into an edition that will never be, and says which
 * of the files nothing was made of any more: another dictionary may have come
 * out of the same one, or be a copy of this.
 */
export const dropFilesOf = Effect.fnUntraced(function* (
  tenantId: string,
  { dictionaryId, number }: Of,
) {
  const dropped = yield* db.query((k) =>
    k
      .deleteFrom('DictionaryImport')
      .where('tenantId', '=', tenantId)
      .where('dictionaryId', '=', dictionaryId)
      .where('appliedTo', '=', number)
      .returning('attachmentId')
      .execute(),
  )
  const files = [...new Set(dropped.map(({ attachmentId }) => attachmentId))]
  if (files.length === 0) return files
  const left = yield* db.query((k) =>
    k
      .selectFrom('DictionaryImport')
      .select('attachmentId')
      .where('tenantId', '=', tenantId)
      .where('attachmentId', 'in', files)
      .execute(),
  )
  const held = new Set(left.map(({ attachmentId }) => attachmentId))
  return files.filter((id) => !held.has(id))
})

/** the files a dictionary was made of, for one that is made of it */
export const copyFiles = (tenantId: string, from: Of, { dictionaryId, number }: Of, { at }: By) =>
  db.query((k) =>
    sql`
      insert into dictionary_imports (tenant_id, dictionary_id, attachment_id, file_name, tables,
        pages, created_at, created_by, applied_to, applied_at)
      select distinct on (i.attachment_id) i.tenant_id, ${dictionaryId}, i.attachment_id,
        i.file_name, null::jsonb, i.pages, i.created_at, i.created_by, ${number}, ${at}
      from dictionary_imports i
      where i.tenant_id = ${tenantId} and i.dictionary_id = ${from.dictionaryId}
        and i.applied_to <= ${from.number}
      order by i.attachment_id, i.created_at
    `.execute(k as never),
  )

/** how somebody is called now, for whoever sees who did something */
export const namesOf = (tenantId: string, userIds: readonly string[]) =>
  userIds.length === 0
    ? Effect.succeed<ReadonlyMap<string, string>>(new Map())
    : shelf
        .query((k) =>
          sql<{ id: string; name: string }>`
            select u.id, u.display_name as name from users u
            where u.tenant_id = ${tenantId} and u.id = any(${[...new Set(userIds)]}::uuid[])
          `
            .execute(k as never)
            .then(({ rows }) => rows),
        )
        .pipe(
          Effect.map(
            (rows): ReadonlyMap<string, string> => new Map(rows.map(({ id, name }) => [id, name])),
          ),
        )
