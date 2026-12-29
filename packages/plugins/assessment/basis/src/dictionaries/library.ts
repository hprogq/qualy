import { Effect } from 'effect'
import { sql } from 'kysely'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { likeContains, pageNumber, pageSize, pageWindow } from '@qualy/api-kit/schema'
import type { AuthorizationScope } from '@qualy/rbac-contract'
import { keptBy, type Shelf, shelf } from '../charters/access.ts'
import { momentOf, type Use } from '../uses.ts'
import { DICTIONARY_ID, reach, UNIT } from './access.ts'
import type { Column } from './columns.ts'

// The dictionaries as their list shows them. It is of what comes to the
// reader and of nothing else, decided in the query itself.

export interface DictionaryLine {
  readonly id: string
  readonly name: string
  readonly unit: { readonly id: string; readonly name: string }
  readonly columns: readonly string[]
  readonly rows: number
  /** how much of it stands on more than one row, by its key; for its keepers alone */
  readonly repeated: number
  /** how much of it is changed and not published */
  readonly changes: number
  readonly published: boolean
  readonly withdrawn: boolean
  /** it is another unit's, and only offered */
  readonly offered: boolean
  readonly uses: number
  readonly updatedAt: Date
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
    readonly many: number
  }[]
  /** what only comes to the reader because another unit offers it */
  readonly offered: number
  /** how many of those the reader keeps wait for them, by what they wait for */
  readonly waiting: {
    /** something in it stands on more than one row */
    readonly repeated: number
    /** something in it has not been published */
    readonly unpublished: number
  }
}

/** its keepers see what is being changed, and everybody else what is in force */
const speaking = (scope: AuthorizationScope) =>
  sql<boolean>`${sql.ref('e.id')} = case when ${keptBy(scope, UNIT)}
    then coalesce(${sql.ref('d.draft_edition_id')}, ${sql.ref('d.current_edition_id')})
    else ${sql.ref('d.current_edition_id')} end`

/** the dictionaries that come to somebody, each in the edition they work with */
const comingTo = (k: Shelf, tenantId: string, scope: AuthorizationScope) =>
  k
    .selectFrom('Dictionary as d')
    .innerJoin('OrgNode as n', (join) =>
      join.onRef('n.tenantId', '=', 'd.tenantId').onRef('n.id', '=', 'd.orgNodeId'),
    )
    .innerJoin('DictionaryEdition as e', (join) =>
      join.onRef('e.tenantId', '=', 'd.tenantId').on(speaking(scope)),
    )
    .where('d.tenantId', '=', tenantId)
    .where(reach.thereFor(scope, DICTIONARY_ID, UNIT))

export const overviewOf = Effect.fn('Dictionaries.overview')(function* (
  tenantId: string,
  scope: AuthorizationScope,
) {
  const others = reach.offeredOnly(scope, DICTIONARY_ID, UNIT)
  const [units, offered, waiting] = yield* Effect.all([
    shelf.query((k) =>
      comingTo(k, tenantId, scope)
        .where((eb) => eb.not(others))
        .select((eb) => ['n.id', 'n.name', eb.fn.countAll<string>().as('many')])
        .groupBy(['n.id', 'n.name', 'n.path'])
        .orderBy('n.path')
        .execute(),
    ),
    shelf.query((k) =>
      comingTo(k, tenantId, scope)
        .where(others)
        .select((eb) => eb.fn.countAll<string>().as('many'))
        .executeTakeFirst(),
    ),
    shelf.query((k) =>
      comingTo(k, tenantId, scope)
        .where(keptBy(scope, UNIT))
        // nobody has to do anything about one that is out of use
        .where('d.withdrawnAt', 'is', null)
        .select([
          sql<string>`count(*) filter (where ${sql.ref('e.repeated')} > 0)`.as('repeated'),
          sql<string>`count(*) filter (where ${sql.ref('d.current_edition_id')} is null
            or (${sql.ref('e.state')} = 'draft' and ${sql.ref('e.changes')} > 0))`.as(
            'unpublished',
          ),
        ])
        .executeTakeFirst(),
    ),
  ])
  const own = units.map(({ id, name, many }) => ({ id, name, many: Number(many) }))
  const elsewhere = Number(offered?.many ?? 0)
  return {
    all: own.reduce((sum, { many }) => sum + many, elsewhere),
    units: own,
    offered: elsewhere,
    waiting: {
      repeated: Number(waiting?.repeated ?? 0),
      unpublished: Number(waiting?.unpublished ?? 0),
    },
  } satisfies DictionariesOverview
})

export const listDictionaries = Effect.fn('Dictionaries.list')(function* (
  tenantId: string,
  scope: AuthorizationScope,
  asked: Asked & {
    /** one unit's, or only what other units offer */
    readonly unit?: string | undefined
    readonly offered?: boolean | undefined
    /** in its name, or in anything that stands in it */
    readonly search?: string | undefined
  },
) {
  const search = asked.search?.trim() ?? ''
  const matching = (k: Shelf) =>
    comingTo(k, tenantId, scope)
      .$if(asked.unit !== undefined, (q) => q.where('d.orgNodeId', '=', asked.unit!))
      .$if(asked.offered === true, (q) => q.where(reach.offeredOnly(scope, DICTIONARY_ID, UNIT)))
      .$if(search !== '', (q) =>
        q.where((eb) =>
          eb.or([
            eb('d.name', 'ilike', likeContains(search)),
            sql<boolean>`exists (
              select 1 from dictionary_rows r cross join lateral jsonb_each_text(r.cells) c
              where r.tenant_id = ${sql.ref('e.tenant_id')}
                and r.dictionary_id = ${sql.ref('e.dictionary_id')}
                and r.since <= ${sql.ref('e.number')}
                and (r.until is null or r.until > ${sql.ref('e.number')})
                and c.value ilike ${likeContains(search)}
                and ${sql.ref('e.columns')} @> jsonb_build_array(jsonb_build_object('key', c.key)))`,
          ]),
        ),
      )
  const count = yield* shelf.query((k) =>
    matching(k)
      .select((eb) => eb.fn.countAll<string>().as('many'))
      .executeTakeFirst(),
  )
  const total = Number(count?.many ?? 0)
  const { page, offset, size } = windowOf(asked, total)
  const rows = yield* shelf.query((k) =>
    matching(k)
      .select((eb) => [
        'd.id',
        'd.name',
        'd.withdrawnAt',
        'd.currentEditionId',
        'd.updatedAt',
        'n.id as unitId',
        'n.name as unitName',
        'e.columns',
        'e.rows',
        'e.repeated',
        'e.changes',
        'e.state',
        keptBy(scope, UNIT).as('kept'),
        reach.offeredOnly(scope, DICTIONARY_ID, UNIT).as('offered'),
        eb
          .selectFrom('ItemDictionary as b')
          .whereRef('b.tenantId', '=', 'd.tenantId')
          .whereRef('b.dictionaryId', '=', 'd.id')
          .select((q) => q.fn.countAll<string>().as('many'))
          .as('uses'),
      ])
      // what is in force comes before what no longer is
      .orderBy(sql`d.withdrawn_at is not null`)
      .orderBy('n.path')
      .orderBy('d.name')
      .orderBy('d.id')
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
      rows: row.rows,
      repeated: row.kept ? row.repeated : 0,
      changes: row.kept && row.state === 'draft' ? row.changes : 0,
      published: row.currentEditionId !== null,
      withdrawn: row.withdrawnAt !== null,
      offered: row.offered,
      uses: Number(row.uses ?? 0),
      updatedAt: row.updatedAt,
    })),
    total,
    page,
    pageSize: size,
  } satisfies Paged<DictionaryLine>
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
