import { Effect } from 'effect'
import { type RawBuilder, sql } from 'kysely'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { likeContains, pageNumber, pageSize, pageWindow } from '@qualy/api-kit/schema'
import type { AuthorizationScope } from '@qualy/rbac-contract'
import { keptBy, type Shelf, shelf } from '../charters/access.ts'
import { inTree, type Order, type Within } from '../charters/library.ts'
import { wordsOf } from '../search/words.ts'
import { momentOf, type Use } from '../uses.ts'
import { DICTIONARY_ID, reach, UNIT } from './access.ts'
import type { Column } from './columns.ts'

// The dictionaries as their lists show them. They are of what comes to the
// reader and of nothing else, decided in the query itself. One stands in the
// first of them as soon as it was published, and until then in the second.

export interface DictionaryLine {
  readonly id: string
  readonly name: string
  readonly unit: { readonly id: string; readonly name: string }
  readonly columns: readonly string[]
  /** what the first of its rows are called, or the first with what is looked for */
  readonly few: readonly string[]
  readonly rows: number
  readonly withdrawn: boolean
  /** something of it is changed and not published; said to its keepers alone */
  readonly revising: boolean
  readonly uses: number
  /** when what is in force was published */
  readonly publishedAt: Date
}

/** a dictionary nobody has published yet, or a file that is read to become one */
export interface PendingDictionary {
  /** of the dictionary, or of the file for as long as that is read */
  readonly id: string
  /** how far its file has got, where there is no dictionary yet */
  readonly reading: {
    readonly state: 'waiting' | 'reading' | 'unreadable'
    readonly reason: string | null
    readonly pagesRead: number
    readonly pagesTotal: number | null
  } | null
  readonly name: string
  readonly unit: { readonly id: string; readonly name: string }
  readonly rows: number
  /** how much of it stands on more than one row, by its key */
  readonly repeated: number
  readonly broughtAt: Date
}

export interface Paged<A> {
  readonly items: readonly A[]
  readonly total: number
  readonly page: number
  readonly pageSize: number
}

export interface Asked {
  readonly page?: string | undefined
  readonly limit?: string | undefined
}

export const windowOf = ({ page, limit }: Asked, total: number) => {
  const size = pageSize(limit, DEFAULT_PAGE_SIZE)
  return { size, ...pageWindow(pageNumber(page), size, total) }
}

/** how many dictionaries come to somebody, by the unit that keeps them */
export interface DictionariesOverview {
  readonly all: number
  readonly units: readonly {
    readonly id: string
    readonly name: string
    /** how many of the others in the list it stands under */
    readonly depth: number
    readonly many: number
  }[]
  /** what only comes to the reader because another unit offers it */
  readonly offered: number
  /** what nobody has published yet, and how much of it waits for somebody */
  readonly pending: { readonly all: number; readonly due: number }
}

/** the dictionaries in force that come to somebody */
const comingTo = (
  k: Shelf,
  tenantId: string,
  scope: AuthorizationScope,
  { unit, offered = false }: Within = {},
) =>
  k
    .selectFrom('Dictionary as d')
    .innerJoin('OrgNode as n', (join) =>
      join.onRef('n.tenantId', '=', 'd.tenantId').onRef('n.id', '=', 'd.orgNodeId'),
    )
    .innerJoin('DictionaryEdition as e', (join) =>
      join.onRef('e.tenantId', '=', 'd.tenantId').onRef('e.id', '=', 'd.currentEditionId'),
    )
    .where('d.tenantId', '=', tenantId)
    .where(reach.thereFor(scope, DICTIONARY_ID, UNIT))
    .$if(unit !== undefined, (q) => q.where('d.orgNodeId', '=', unit!))
    .$if(offered, (q) => q.where(reach.offeredOnly(scope, DICTIONARY_ID, UNIT)))

/**
 * What nobody has published yet, of units whose dictionaries somebody keeps,
 * together with the files that are read to become some.
 */
const pending = (tenantId: string, scope: AuthorizationScope) => sql`
  select d.id, d.name, n.id as unit_id, n.name as unit_name, e.rows, e.repeated,
    d.created_at as brought_at, null::varchar as state, null::varchar as reason,
    0 as pages_read, null::int as pages_total
  from dictionaries d
  join org_nodes n on n.tenant_id = d.tenant_id and n.id = d.org_node_id
  join dictionary_editions e on e.tenant_id = d.tenant_id and e.id = d.draft_edition_id
  where d.tenant_id = ${tenantId} and d.current_edition_id is null and ${keptBy(scope, UNIT)}
  union all
  select i.id, i.file_name, n.id, n.name, 0, 0, i.created_at, i.reading, i.reason, i.pages_read,
    i.pages_total
  from dictionary_imports i
  join org_nodes n on n.tenant_id = i.tenant_id and n.id = i.org_node_id
  where i.tenant_id = ${tenantId} and i.reading is not null and ${keptBy(scope, UNIT)}`

export const overviewOf = Effect.fn('Dictionaries.overview')(function* (
  tenantId: string,
  scope: AuthorizationScope,
) {
  const [units, offered, waiting] = yield* Effect.all([
    shelf.query((k) =>
      comingTo(k, tenantId, scope)
        .where((eb) => eb.not(reach.offeredOnly(scope, DICTIONARY_ID, UNIT)))
        .select((eb) => ['n.id', 'n.name', 'n.path', eb.fn.countAll<string>().as('many')])
        .groupBy(['n.id', 'n.name', 'n.path'])
        .orderBy('n.path')
        .execute(),
    ),
    shelf.query((k) =>
      comingTo(k, tenantId, scope, { offered: true })
        .select((eb) => eb.fn.countAll<string>().as('many'))
        .executeTakeFirst(),
    ),
    shelf.query((k) =>
      sql<{ many: number; due: number }>`
        select count(*)::int as many,
          count(*) filter (where p.state is null or p.state = 'unreadable')::int as due
        from (${pending(tenantId, scope)}) p
      `
        .execute(k as never)
        .then(({ rows }) => rows[0]),
    ),
  ])
  const own = inTree(units.map((unit) => ({ ...unit, many: Number(unit.many) })))
  const elsewhere = Number(offered?.many ?? 0)
  return {
    all: own.reduce((sum, { many }) => sum + many, elsewhere),
    units: own,
    offered: elsewhere,
    pending: { all: waiting?.many ?? 0, due: waiting?.due ?? 0 },
  } satisfies DictionariesOverview
})

const STANDS = sql<boolean>`(r.tenant_id = e.tenant_id and r.dictionary_id = e.dictionary_id
  and r.since <= e.number and (r.until is null or r.until > e.number))`

/** whether one row has all of these words, in whatever cells it has now */
const holds = (words: readonly string[]): RawBuilder<boolean> =>
  sql<boolean>`(${sql.join(
    words.map(
      (word) => sql`exists (select 1 from jsonb_each_text(r.cells) c
        where c.value ilike ${likeContains(word)}
          and e.columns @> jsonb_build_array(jsonb_build_object('key', c.key)))`,
    ),
    sql` and `,
  )})`

/** so many of its rows are named beside what a dictionary is called */
const FEW = 3

/** what the first rows of an edition are called, or the first with these words */
const fewOf = (words: readonly string[]) => sql<string[]>`array(
  select r.cells ->> w.key from dictionary_rows r, lateral (
    select c.column_of ->> 'key' as key
    from jsonb_array_elements(e.columns) with ordinality as c(column_of, at)
    where (c.column_of ->> 'prime')::boolean order by c.at limit 1
  ) w
  where ${STANDS} and coalesce(r.cells ->> w.key, '') <> ''
    ${words.length === 0 ? sql`` : sql`and ${holds(words)}`}
  order by r.position, r.key limit ${FEW})`

const named = (words: readonly string[]) =>
  sql<boolean>`(${sql.join(
    words.map((word) => sql`d.name ilike ${likeContains(word)}`),
    sql` and `,
  )})`

export const listDictionaries = Effect.fn('Dictionaries.list')(function* (
  tenantId: string,
  scope: AuthorizationScope,
  asked: Asked &
    Within & {
      /** in its name, or in anything that stands in it */
      readonly search?: string | undefined
      readonly order?: Order | undefined
    },
) {
  const words = wordsOf(asked.search)
  const matching = (k: Shelf) =>
    comingTo(k, tenantId, scope, asked).$if(words.length > 0, (q) =>
      q.where(
        sql<boolean>`(${named(words)}
          or exists (select 1 from dictionary_rows r where ${STANDS} and ${holds(words)}))`,
      ),
    )
  const count = yield* shelf.query((k) =>
    matching(k)
      .select((eb) => eb.fn.countAll<string>().as('many'))
      .executeTakeFirst(),
  )
  const total = Number(count?.many ?? 0)
  const { page, offset, size } = windowOf(asked, total)
  const way = asked.order === 'oldest' ? 'asc' : 'desc'
  const rows = yield* shelf.query((k) =>
    matching(k)
      .select((eb) => [
        'd.id',
        'd.name',
        'd.withdrawnAt',
        'n.id as unitId',
        'n.name as unitName',
        'e.columns',
        'e.rows',
        'e.publishedAt',
        fewOf([]).as('first'),
        (words.length === 0 ? sql<string[]>`'{}'::text[]` : fewOf(words)).as('hits'),
        sql<boolean>`(${keptBy(scope, UNIT)} and exists (
          select 1 from dictionary_editions o
          where o.tenant_id = d.tenant_id and o.id = d.draft_edition_id and o.changes > 0))`.as(
          'revising',
        ),
        eb
          .selectFrom('ItemDictionary as b')
          .whereRef('b.tenantId', '=', 'd.tenantId')
          .whereRef('b.dictionaryId', '=', 'd.id')
          .select((q) => q.fn.countAll<string>().as('many'))
          .as('uses'),
      ])
      // what is in force comes before what no longer is
      .orderBy(sql`d.withdrawn_at is not null`)
      .orderBy('e.publishedAt', way)
      .orderBy('d.id', way)
      .limit(size)
      .offset(offset)
      .execute(),
  )
  return {
    items: rows.map((row): DictionaryLine => ({
      id: row.id,
      name: row.name,
      unit: { id: row.unitId, name: row.unitName },
      columns: (row.columns as readonly Column[]).map(({ name }) => name),
      few: row.hits.length > 0 ? row.hits : row.first,
      rows: row.rows,
      withdrawn: row.withdrawnAt !== null,
      revising: row.revising,
      uses: Number(row.uses ?? 0),
      // an edition in force was published, which the table sees to
      publishedAt: row.publishedAt!,
    })),
    total,
    page,
    pageSize: size,
  } satisfies Paged<DictionaryLine>
})

export const listPending = Effect.fn('Dictionaries.pending')(function* (
  tenantId: string,
  scope: AuthorizationScope,
  asked: Asked & { readonly search?: string | undefined; readonly order?: Order | undefined },
) {
  const words = wordsOf(asked.search)
  const matching = sql`(${pending(tenantId, scope)}) p
    where ${
      words.length === 0
        ? sql`true`
        : sql.join(
            words.map((word) => sql`p.name ilike ${likeContains(word)}`),
            sql` and `,
          )
    }`
  const count = yield* shelf.query((k) =>
    sql<{ many: number }>`select count(*)::int as many from ${matching}`
      .execute(k as never)
      .then(({ rows }) => rows[0]?.many ?? 0),
  )
  const { page, offset, size } = windowOf(asked, count)
  const way = asked.order === 'oldest' ? sql`asc` : sql`desc`
  const rows = yield* shelf.query((k) =>
    sql<{
      id: string
      name: string
      unitId: string
      unitName: string
      rows: number
      repeated: number
      broughtAt: string
      state: 'waiting' | 'reading' | 'unreadable' | null
      reason: string | null
      pagesRead: number
      pagesTotal: number | null
    }>`
      select p.id, p.name, p.unit_id as "unitId", p.unit_name as "unitName", p.rows, p.repeated,
        ${momentOf(sql`p.brought_at`)} as "broughtAt", p.state, p.reason,
        p.pages_read as "pagesRead", p.pages_total as "pagesTotal"
      from ${matching}
      order by p.brought_at ${way}, p.id ${way}
      limit ${size} offset ${offset}
    `
      .execute(k as never)
      .then(({ rows: all }) => all),
  )
  return {
    items: rows.map(
      ({
        unitId,
        unitName,
        state,
        reason,
        pagesRead,
        pagesTotal,
        broughtAt,
        ...row
      }): PendingDictionary => ({
        ...row,
        unit: { id: unitId, name: unitName },
        reading: state === null ? null : { state, reason, pagesRead, pagesTotal },
        broughtAt: new Date(broughtAt),
      }),
    ),
    total: count,
    page,
    pageSize: size,
  } satisfies Paged<PendingDictionary>
})

/** the questions looked up in a dictionary, those of the newest round first */
export const usesOf = (tenantId: string, dictionaryId: string) =>
  shelf.query((k) =>
    sql<Use>`
      select b.batch_id as "batchId", r.name as "batchName", b.item_id as "itemId",
        i.title as "itemTitle", e.number, e.label, e.id = d.current_edition_id as current,
        ${momentOf(sql`b.bound_at`)} as "boundAt"
      from item_dictionaries b
      join dictionaries d on d.tenant_id = b.tenant_id and d.id = b.dictionary_id
      join dictionary_editions e on e.tenant_id = b.tenant_id and e.id = b.edition_id
      join assessment_items i on i.tenant_id = b.tenant_id and i.id = b.item_id
      join assessment_batches r on r.tenant_id = b.tenant_id and r.id = b.batch_id
      where b.tenant_id = ${tenantId} and b.dictionary_id = ${dictionaryId}
      order by r.created_at desc, i.sort_order, i.id
    `
      .execute(k as never)
      .then(({ rows }) => rows),
  )
