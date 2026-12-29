import { Effect } from 'effect'
import { sql } from 'kysely'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { likeContains, pageNumber, pageSize, pageWindow } from '@qualy/api-kit/schema'
import type { AuthorizationScope } from '@qualy/rbac-contract'
import { momentOf, type Use } from '../uses.ts'
import { keptBy, offeredTo, type Shelf, shelf, thereFor } from './access.ts'
import type { ClauseRow } from './db.ts'
import type { EditionState } from './shapes.ts'

// The library as its lists show it. Every list is of what comes to the
// reader and of nothing else, decided in the query itself.

/** what of a charter may be said to be the case, each shown in a word */
export interface CharterLine {
  readonly id: string
  readonly title: string
  readonly code: string | null
  readonly effectiveOn: string | null
  readonly unit: { readonly id: string; readonly name: string }
  readonly withdrawn: boolean
  /** its day has not come yet, by the day it is where the reader is */
  readonly upcoming: boolean
  /** another edition of it is being worked on */
  readonly revising: boolean
  /** it is another unit's, and only offered */
  readonly offered: boolean
  readonly uses: number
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

/** charters of a tenant with their unit and the edition that speaks for them */
const inForce = (k: Shelf, tenantId: string) =>
  k
    .selectFrom('Charter as c')
    .innerJoin('OrgNode as n', (join) =>
      join.onRef('n.tenantId', '=', 'c.tenantId').onRef('n.id', '=', 'c.orgNodeId'),
    )
    .innerJoin('CharterEdition as e', (join) =>
      join.onRef('e.tenantId', '=', 'c.tenantId').onRef('e.id', '=', 'c.currentEditionId'),
    )
    .where('c.tenantId', '=', tenantId)

const UNIT = {
  id: sql.ref<string | null>('n.id'),
  tenantId: sql.ref<string | null>('n.tenant_id'),
  path: sql.ref<string | null>('n.path'),
}
const CHARTER_ID = sql.ref<string | null>('c.id')

/** editions nobody has published yet, of charters somebody keeps */
const inHand = (k: Shelf, tenantId: string, scope: AuthorizationScope) =>
  k
    .selectFrom('Charter as c')
    .innerJoin('OrgNode as n', (join) =>
      join.onRef('n.tenantId', '=', 'c.tenantId').onRef('n.id', '=', 'c.orgNodeId'),
    )
    .innerJoin('CharterEdition as e', (join) =>
      join.onRef('e.tenantId', '=', 'c.tenantId').onRef('e.id', '=', 'c.draftEditionId'),
    )
    .where('c.tenantId', '=', tenantId)
    .where(keptBy(scope, UNIT))

/** what has to be done about an edition before anything else can be */
export const NEEDS = ['attention', 'reading', 'proofreading', 'ready'] as const
export type Need = (typeof NEEDS)[number]

const openDoubts = sql<number>`(
  select count(*)::int from charter_doubts d
  where d.tenant_id = e.tenant_id and d.edition_id = e.id and d.settled_at is null)`
const attention = sql<boolean>`(e.state in ('locked', 'unreadable')
  or (e.state = 'proofreading' and coalesce(e.likeness in ('same', 'later'), false)))`
const settled = sql<boolean>`(${openDoubts} = 0)`

const needIs = (need: Need) => {
  switch (need) {
    case 'attention':
      return attention
    case 'reading':
      return sql<boolean>`e.state in ('waiting', 'reading')`
    case 'proofreading':
      return sql<boolean>`e.state = 'proofreading' and not ${attention} and not ${settled}`
    case 'ready':
      return sql<boolean>`e.state = 'proofreading' and not ${attention} and ${settled}`
  }
}

const day = (value: string) => sql<boolean>`e.effective_on > ${value}::date`
const asDay = sql<string | null>`to_char(e.effective_on, 'YYYY-MM-DD')`

export const overviewOf = Effect.fn('Library.overview')(function* (
  tenantId: string,
  scope: AuthorizationScope,
) {
  const [units, offered, hand] = yield* Effect.all([
    shelf.query((k) =>
      inForce(k, tenantId)
        .where((eb) => eb.and([thereFor(scope, CHARTER_ID, UNIT), eb.not(offeredOnly(scope))]))
        .select((eb) => ['n.id', 'n.name', eb.fn.countAll<string>().as('many')])
        .groupBy(['n.id', 'n.name', 'n.path'])
        .orderBy('n.path')
        .execute(),
    ),
    shelf.query((k) =>
      inForce(k, tenantId)
        .where(offeredOnly(scope))
        .select((eb) => eb.fn.countAll<string>().as('many'))
        .executeTakeFirst(),
    ),
    shelf.query((k) =>
      inHand(k, tenantId, scope)
        .select((eb) => [
          eb.fn.countAll<string>().as('many'),
          sql<string>`count(*) filter (where ${attention})`.as('attention'),
          sql<string>`count(*) filter (where ${needIs('reading')})`.as('reading'),
          sql<string>`count(*) filter (where ${needIs('proofreading')})`.as('proofreading'),
          sql<string>`count(*) filter (where ${needIs('ready')})`.as('ready'),
        ])
        .executeTakeFirst(),
    ),
  ])
  const own = units.map(({ id, name, many }) => ({ id, name, many: Number(many) }))
  const others = Number(offered?.many ?? 0)
  return {
    all: own.reduce((sum, { many }) => sum + many, others),
    units: own,
    offered: others,
    inHand: {
      all: Number(hand?.many ?? 0),
      attention: Number(hand?.attention ?? 0),
      reading: Number(hand?.reading ?? 0),
      proofreading: Number(hand?.proofreading ?? 0),
      ready: Number(hand?.ready ?? 0),
    },
  }
})

/** it is there for them only because another unit offered it */
const offeredOnly = (scope: AuthorizationScope) =>
  scope.tenantWide
    ? sql<boolean>`false`
    : sql<boolean>`(${offeredTo(scope, CHARTER_ID, UNIT.tenantId)}
        and not ${keptBy(scope, UNIT)}
        and not exists (
          select 1 from org_nodes qualy_mine
          where qualy_mine.tenant_id = n.tenant_id
            and qualy_mine.id = any(${scope.anchors.map(({ orgNodeId }) => orgNodeId)}::uuid[])
            and qualy_mine.path <@ n.path))`

const windowOf = ({ page, limit }: Asked, total: number) => {
  const size = pageSize(limit, DEFAULT_PAGE_SIZE)
  return { size, ...pageWindow(pageNumber(page), size, total) }
}

export const listCharters = Effect.fn('Library.list')(function* (
  tenantId: string,
  scope: AuthorizationScope,
  asked: Asked & {
    /** one unit's, or only what other units offer */
    readonly unit?: string | undefined
    readonly offered?: boolean | undefined
    readonly search?: string | undefined
    readonly today: string
  },
) {
  const search = asked.search?.trim() ?? ''
  const matching = (k: Shelf) =>
    inForce(k, tenantId)
      .where(thereFor(scope, CHARTER_ID, UNIT))
      .$if(asked.unit !== undefined, (q) => q.where('c.orgNodeId', '=', asked.unit!))
      .$if(asked.offered === true, (q) => q.where(offeredOnly(scope)))
      .$if(search !== '', (q) =>
        q.where((eb) =>
          eb.or([
            eb('e.title', 'ilike', likeContains(search)),
            eb('e.code', 'ilike', likeContains(search)),
            eb.exists(
              eb
                .selectFrom('CharterClause as l')
                .select('l.id')
                .whereRef('l.tenantId', '=', 'e.tenantId')
                .whereRef('l.editionId', '=', 'e.id')
                .where((of) =>
                  of.or([
                    of('l.body', 'ilike', likeContains(search)),
                    of('l.topic', 'ilike', likeContains(search)),
                  ]),
                ),
            ),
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
        'c.id',
        'e.title',
        'e.code',
        asDay.as('effectiveOn'),
        'n.id as unitId',
        'n.name as unitName',
        'c.withdrawnAt',
        'c.draftEditionId',
        day(asked.today).as('upcoming'),
        offeredOnly(scope).as('offered'),
        eb
          .selectFrom('ItemClause as b')
          .whereRef('b.tenantId', '=', 'c.tenantId')
          .whereRef('b.charterId', '=', 'c.id')
          .select((q) => q.fn.count<string>('b.itemId').distinct().as('many'))
          .as('uses'),
      ])
      // what is in force comes before what no longer is
      .orderBy(sql`c.withdrawn_at is not null`)
      .orderBy('n.path')
      .orderBy('e.title')
      .orderBy('c.id')
      .limit(size)
      .offset(offset)
      .execute(),
  )
  return {
    items: rows.map((row): CharterLine => ({
      id: row.id,
      title: row.title,
      code: row.code,
      effectiveOn: row.effectiveOn,
      unit: { id: row.unitId, name: row.unitName },
      withdrawn: row.withdrawnAt !== null,
      upcoming: row.upcoming === true,
      revising: row.draftEditionId !== null && !row.offered,
      offered: row.offered,
      uses: Number(row.uses ?? 0),
    })),
    total,
    page,
    pageSize: size,
  } satisfies Paged<CharterLine>
})

export interface ImportLine {
  readonly charterId: string
  readonly editionId: string
  readonly number: number
  readonly revision: number
  readonly title: string
  readonly code: string | null
  readonly fileName: string
  readonly unit: { readonly id: string; readonly name: string }
  readonly summary: string | null
  readonly drafted: readonly string[]
  readonly state: EditionState
  readonly reason: string | null
  readonly need: Need
  readonly pagesRead: number
  readonly pagesTotal: number | null
  /** how many files are read before it is this one's turn */
  readonly ahead: number
  readonly doubts: number
  readonly unclear: readonly number[]
  readonly tidying: string | null
  readonly likely: {
    readonly id: string
    readonly title: string
    readonly code: string | null
    readonly unit: string
    readonly how: 'same' | 'later'
    /** whether the reader may add an edition to it */
    readonly kept: boolean
  } | null
}

export const listImports = Effect.fn('Library.imports')(function* (
  tenantId: string,
  scope: AuthorizationScope,
  asked: Asked & { readonly need?: Need | undefined },
) {
  const matching = (k: Shelf) =>
    inHand(k, tenantId, scope).$if(asked.need !== undefined, (q) => q.where(needIs(asked.need!)))
  const count = yield* shelf.query((k) =>
    matching(k)
      .select((eb) => eb.fn.countAll<string>().as('many'))
      .executeTakeFirst(),
  )
  const total = Number(count?.many ?? 0)
  const { page, offset, size } = windowOf(asked, total)
  const rows = yield* shelf.query((k) =>
    matching(k)
      .select([
        'c.id as charterId',
        'e.id as editionId',
        'e.number',
        'e.revision',
        'e.title',
        'e.code',
        'e.fileName',
        'n.id as unitId',
        'n.name as unitName',
        'e.summary',
        'e.drafted',
        'e.state',
        'e.reason',
        'e.pagesRead',
        'e.pagesTotal',
        'e.tidying',
        'e.likelyOf',
        'e.likeness',
        openDoubts.as('doubts'),
        sql<Need>`case when ${attention} then 'attention'
          when ${needIs('reading')} then 'reading'
          when ${settled} then 'ready' else 'proofreading' end`.as('need'),
        sql<number>`(select count(*)::int from charter_editions o
          where o.tenant_id = e.tenant_id and o.state in ('waiting', 'reading')
            and o.created_at < e.created_at)`.as('ahead'),
        sql<number[]>`array(select g.number from charter_pages g
          where g.tenant_id = e.tenant_id and g.edition_id = e.id and g.unclear
          order by g.number)`.as('unclear'),
      ])
      // whoever has just brought a file looks for it at the top, whatever is to be done about it
      .orderBy('e.createdAt', 'desc')
      .orderBy('e.id', 'desc')
      .limit(size)
      .offset(offset)
      .execute(),
  )
  const others = [...new Set(rows.flatMap(({ likelyOf }) => (likelyOf === null ? [] : [likelyOf])))]
  const likely =
    others.length === 0
      ? []
      : yield* shelf.query((k) =>
          k
            .selectFrom('Charter as c')
            .innerJoin('OrgNode as n', (join) =>
              join.onRef('n.tenantId', '=', 'c.tenantId').onRef('n.id', '=', 'c.orgNodeId'),
            )
            .innerJoin('CharterEdition as e', (join) =>
              join
                .onRef('e.tenantId', '=', 'c.tenantId')
                .on(
                  sql<boolean>`${sql.ref('e.id')} = coalesce(${sql.ref('c.current_edition_id')}, ${sql.ref('c.draft_edition_id')})`,
                ),
            )
            .select(['c.id', 'e.title', 'e.code', 'n.name', keptBy(scope, UNIT).as('kept')])
            .where('c.tenantId', '=', tenantId)
            .where('c.id', 'in', others)
            .where(thereFor(scope, CHARTER_ID, UNIT))
            .execute(),
        )
  return {
    items: rows.map(({ unitId, unitName, likelyOf, likeness, ...row }): ImportLine => {
      const other = likely.find(({ id }) => id === likelyOf)
      return {
        ...row,
        state: row.state as EditionState,
        unit: { id: unitId, name: unitName },
        likely:
          other === undefined || (likeness !== 'same' && likeness !== 'later')
            ? null
            : {
                id: other.id,
                title: other.title,
                code: other.code,
                unit: other.name,
                how: likeness,
                kept: other.kept,
              },
      }
    }),
    total,
    page,
    pageSize: size,
  } satisfies Paged<ImportLine>
})

/** what a clause is called, and what it is about */
export type Called = Pick<ClauseRow, 'label' | 'path' | 'seat' | 'origin' | 'topic'>

/** the questions that go by a charter with the clauses of each, those of the newest round first */
export const usesOf = (tenantId: string, charterId: string) =>
  shelf.query((k) =>
    sql<Use & { readonly clauses: readonly Called[] }>`
      select b.batch_id as "batchId", r.name as "batchName", b.item_id as "itemId",
        i.title as "itemTitle", e.number, e.label, e.id = c.current_edition_id as current,
        ${momentOf(sql`max(b.bound_at)`)} as "boundAt",
        jsonb_agg(jsonb_build_object(
          'label', l.label, 'path', l.path, 'seat', l.seat, 'origin', l.origin, 'topic', l.topic
        ) order by l.position) as clauses
      from item_clauses b
      join charters c on c.tenant_id = b.tenant_id and c.id = b.charter_id
      join charter_clauses l on l.tenant_id = b.tenant_id and l.id = b.clause_id
      join charter_editions e on e.tenant_id = l.tenant_id and e.id = l.edition_id
      join assessment_items i on i.tenant_id = b.tenant_id and i.id = b.item_id
      join assessment_batches r on r.tenant_id = b.tenant_id and r.id = b.batch_id
      where b.tenant_id = ${tenantId} and b.charter_id = ${charterId}
      group by b.batch_id, r.name, r.created_at, b.item_id, i.title, i.sort_order, e.id,
        c.current_edition_id
      order by r.created_at desc, i.sort_order, b.item_id, e.number desc
    `
      .execute(k as never)
      .then(({ rows }) => rows),
  )

/** how many questions go by each clause, by what is the same in every edition */
export const usesByKey = (tenantId: string, charterId: string) =>
  shelf
    .query((k) =>
      sql<{ key: string; many: number }>`
        select l.key, count(distinct b.item_id)::int as many
        from item_clauses b
        join charter_clauses l on l.tenant_id = b.tenant_id and l.id = b.clause_id
        where b.tenant_id = ${tenantId} and b.charter_id = ${charterId}
        group by l.key
      `
        .execute(k as never)
        .then(({ rows }) => rows),
    )
    .pipe(Effect.map((rows) => new Map(rows.map(({ key, many }) => [key, many]))))
