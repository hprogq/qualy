import { Effect } from 'effect'
import { type RawBuilder, sql } from 'kysely'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { likeContains, pageNumber, pageSize, pageWindow } from '@qualy/api-kit/schema'
import type { AuthorizationScope } from '@qualy/rbac-contract'
import { excerptOf, wordsOf } from '../search/words.ts'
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
  readonly unit: { readonly id: string; readonly name: string }
  readonly withdrawn: boolean
  /** its day has not come yet, by the day it is where the reader is */
  readonly upcoming: boolean
  /** something of it is changed and not published; said to its keepers alone */
  readonly revising: boolean
  /** how many clauses an institution counts in it */
  readonly clauses: number
  readonly uses: number
  /** when what is in force was published */
  readonly publishedAt: Date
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

/** which of what comes to somebody: one unit's, or only what other units offer */
export interface Within {
  readonly unit?: string | undefined
  readonly offered?: boolean | undefined
}

/** the newest first, unless they are asked for the other way round */
export type Order = 'newest' | 'oldest'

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

/** what nobody has published yet, of units whose charters somebody keeps */
const pending = (k: Shelf, tenantId: string, scope: AuthorizationScope) =>
  k
    .selectFrom('Charter as c')
    .innerJoin('OrgNode as n', (join) =>
      join.onRef('n.tenantId', '=', 'c.tenantId').onRef('n.id', '=', 'c.orgNodeId'),
    )
    .innerJoin('CharterEdition as e', (join) =>
      join.onRef('e.tenantId', '=', 'c.tenantId').onRef('e.id', '=', 'c.draftEditionId'),
    )
    .where('c.tenantId', '=', tenantId)
    .where('c.currentEditionId', 'is', null)
    .where(keptBy(scope, UNIT))

const openDoubts = sql<number>`(
  select count(*)::int from charter_doubts d
  where d.tenant_id = e.tenant_id and d.edition_id = e.id and d.settled_at is null)`

const day = (value: string) => sql<boolean>`e.effective_on > ${value}::date`

/** units in the order of their tree, each as deep as those among them that it stands under */
export const inTree = <U extends { readonly path: string }>(
  units: readonly U[],
): readonly (Omit<U, 'path'> & { readonly depth: number })[] => {
  const over: string[] = []
  return units.map(({ path, ...unit }) => {
    while (over.length > 0 && !path.startsWith(`${over.at(-1)!}.`)) over.pop()
    over.push(path)
    return { ...unit, depth: over.length - 1 }
  })
}

export const overviewOf = Effect.fn('Library.overview')(function* (
  tenantId: string,
  scope: AuthorizationScope,
) {
  const [units, offered, waiting] = yield* Effect.all([
    shelf.query((k) =>
      inForce(k, tenantId)
        .where((eb) => eb.and([thereFor(scope, CHARTER_ID, UNIT), eb.not(offeredOnly(scope))]))
        .select((eb) => ['n.id', 'n.name', 'n.path', eb.fn.countAll<string>().as('many')])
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
      pending(k, tenantId, scope)
        .select((eb) => [
          eb.fn.countAll<string>().as('many'),
          sql<string>`count(*) filter (where e.state not in ('waiting', 'reading'))`.as('due'),
        ])
        .executeTakeFirst(),
    ),
  ])
  const own = inTree(units.map((unit) => ({ ...unit, many: Number(unit.many) })))
  const others = Number(offered?.many ?? 0)
  return {
    all: own.reduce((sum, { many }) => sum + many, others),
    units: own,
    offered: others,
    /** what was brought in and not published, and how much of it waits for somebody */
    pending: { all: Number(waiting?.many ?? 0), due: Number(waiting?.due ?? 0) },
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

/** what is in force of all that comes to somebody, where they look for it */
const comingTo = (
  k: Shelf,
  tenantId: string,
  scope: AuthorizationScope,
  { unit, offered = false }: Within,
) =>
  inForce(k, tenantId)
    .where(thereFor(scope, CHARTER_ID, UNIT))
    .$if(unit !== undefined, (q) => q.where('c.orgNodeId', '=', unit!))
    .$if(offered, (q) => q.where(offeredOnly(scope)))

/**
 * How many clauses an institution counts in each of these editions: those with
 * a number that stand in no other clause, or all that stand in none where
 * nobody numbered any. Nothing in a clause is a section, so one stands in
 * another where one before it in the same section stands further out.
 */
export const clauseCounts = (tenantId: string, editionIds: readonly string[]) =>
  editionIds.length === 0
    ? Effect.succeed(new Map<string, number>())
    : shelf
        .query((k) =>
          sql<{ id: string; many: number }>`
            with placed as (
              select edition_id, kind, depth, label, position,
                count(*) filter (where kind = 'section')
                  over (partition by edition_id order by position) as section
              from charter_clauses
              where tenant_id = ${tenantId} and edition_id = any(${[...editionIds]}::uuid[])
            ),
            seated as (
              select edition_id, label, depth <= coalesce(min(depth) over (
                partition by edition_id, section order by position
                rows between unbounded preceding and 1 preceding), depth) as top
              from placed where kind = 'clause'
            )
            select edition_id as id, coalesce(
              nullif(count(*) filter (where top and label <> ''), 0),
              count(*) filter (where top))::int as many
            from seated group by edition_id
          `
            .execute(k as never)
            .then(({ rows }) => rows),
        )
        .pipe(Effect.map((rows) => new Map(rows.map(({ id, many }) => [id, many]))))

export const listCharters = Effect.fn('Library.list')(function* (
  tenantId: string,
  scope: AuthorizationScope,
  asked: Asked & Within & { readonly order?: Order | undefined; readonly today: string },
) {
  const matching = (k: Shelf) => comingTo(k, tenantId, scope, asked)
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
        'c.id',
        'e.id as editionId',
        'e.title',
        'e.code',
        'e.publishedAt',
        'n.id as unitId',
        'n.name as unitName',
        'c.withdrawnAt',
        'c.draftEditionId',
        day(asked.today).as('upcoming'),
        keptBy(scope, UNIT).as('kept'),
        eb
          .selectFrom('ItemClause as b')
          .whereRef('b.tenantId', '=', 'c.tenantId')
          .whereRef('b.charterId', '=', 'c.id')
          .select((q) => q.fn.count<string>('b.itemId').distinct().as('many'))
          .as('uses'),
      ])
      // what is in force comes before what no longer is
      .orderBy(sql`c.withdrawn_at is not null`)
      .orderBy('e.publishedAt', way)
      .orderBy('c.id', way)
      .limit(size)
      .offset(offset)
      .execute(),
  )
  const clauses = yield* clauseCounts(
    tenantId,
    rows.map(({ editionId }) => editionId),
  )
  return {
    items: rows.map((row): CharterLine => ({
      id: row.id,
      title: row.title,
      code: row.code,
      unit: { id: row.unitId, name: row.unitName },
      withdrawn: row.withdrawnAt !== null,
      upcoming: row.upcoming === true,
      revising: row.kept && row.draftEditionId !== null,
      clauses: clauses.get(row.editionId) ?? 0,
      uses: Number(row.uses ?? 0),
      // an edition in force was published, which the table sees to
      publishedAt: row.publishedAt!,
    })),
    total,
    page,
    pageSize: size,
  } satisfies Paged<CharterLine>
})

// ---------------------------------------------------------------------------
// looking for words in all of it
// ---------------------------------------------------------------------------

/** a clause with what was looked for in it, as a line of it says */
export interface ClauseHit extends Called {
  readonly id: string
  readonly words: string
}

/** a charter with what was looked for in its name, or in some of its clauses */
export interface FoundCharter {
  readonly id: string
  readonly title: string
  readonly code: string | null
  readonly unit: { readonly id: string; readonly name: string }
  readonly withdrawn: boolean
  /** the first of the clauses it was found by */
  readonly clauses: readonly ClauseHit[]
  /** how many it was found by altogether */
  readonly many: number
}

/** so many clauses of one charter are shown before somebody opens it */
const HITS_SHOWN = 5

const NAME = sql<string>`(e.title || ' ' || coalesce(e.code, ''))`
// what a model says a clause is about is not in the clause
const SAID = sql<string>`((case when l.topic_drafted then '' else l.topic end) || ' ' || l.body)`
const says = (text: RawBuilder<string>, word: string) =>
  sql<boolean>`${text} ilike ${likeContains(word)}`
const every = (parts: readonly RawBuilder<boolean>[]) =>
  sql<boolean>`(${sql.join([...parts], sql` and `)})`
const some = (parts: readonly RawBuilder<boolean>[]) =>
  sql<boolean>`(${sql.join([...parts], sql` or `)})`

/**
 * Whether a clause is what somebody looks for: every word is in it or in the
 * name of its charter, and it has one the name has not, or all of them.
 */
const isHit = (words: readonly string[]) =>
  every([
    every(words.map((word) => some([says(SAID, word), says(NAME, word)]))),
    some([
      every(words.map((word) => says(SAID, word))),
      ...words.map((word) => sql<boolean>`(${says(SAID, word)} and not ${says(NAME, word)})`),
    ]),
  ])

export const findInCharters = Effect.fn('Library.findIn')(function* (
  tenantId: string,
  scope: AuthorizationScope,
  asked: Asked & Within & { readonly words: readonly string[] },
) {
  const { words } = asked
  if (words.length === 0) return { items: [], total: 0, page: 1, pageSize: 1, clauses: 0 }
  const hits = sql<number>`(select count(*)::int from charter_clauses l
    where l.tenant_id = e.tenant_id and l.edition_id = e.id and ${isHit(words)})`
  const found = (k: Shelf) =>
    k
      .selectFrom(
        comingTo(k, tenantId, scope, asked)
          .select([
            'c.id',
            'e.id as editionId',
            'e.title',
            'e.code',
            'e.publishedAt as published',
            'c.withdrawnAt as withdrawn',
            'n.id as unitId',
            'n.name as unitName',
            every(words.map((word) => says(NAME, word))).as('named'),
            hits.as('many'),
          ])
          .as('f'),
      )
      .where((eb) => eb.or([eb('f.named', '=', true), eb('f.many', '>', 0)]))
  const sums = yield* shelf.query((k) =>
    found(k)
      .select((eb) => [
        eb.fn.countAll<string>().as('charters'),
        eb.fn.sum<string | null>('f.many').as('clauses'),
      ])
      .executeTakeFirst(),
  )
  const total = Number(sums?.charters ?? 0)
  const { page, offset, size } = windowOf(asked, total)
  const rows = yield* shelf.query((k) =>
    found(k)
      .selectAll('f')
      .orderBy(sql`f.withdrawn is not null`)
      // one that is called so is what most who look for it mean
      .orderBy('f.named', 'desc')
      .orderBy('f.published', 'desc')
      .orderBy('f.id', 'desc')
      .limit(size)
      .offset(offset)
      .execute(),
  )
  const ids = rows.flatMap(({ editionId, many }) => (many > 0 ? [editionId] : []))
  const clauses =
    ids.length === 0
      ? []
      : yield* shelf.query((k) =>
          sql<Called & { id: string; editionId: string; said: string }>`
            select h.id, h.edition_id as "editionId", h.label, h.path, h.seat, h.origin, h.topic,
              h.said
            from (
              select l.id, l.edition_id, l.label, l.path, l.seat, l.origin, l.topic,
                ${SAID} as said,
                row_number() over (partition by l.edition_id order by l.position) as nth
              from charter_clauses l
              join charter_editions e on e.tenant_id = l.tenant_id and e.id = l.edition_id
              where l.tenant_id = ${tenantId} and l.edition_id = any(${ids}::uuid[])
                and ${isHit(words)}
            ) h
            where h.nth <= ${HITS_SHOWN}
            order by h.edition_id, h.nth
          `
            .execute(k as never)
            .then(({ rows: all }) => all),
        )
  return {
    items: rows.map((row): FoundCharter => ({
      id: row.id,
      title: row.title,
      code: row.code,
      unit: { id: row.unitId, name: row.unitName },
      withdrawn: row.withdrawn !== null,
      clauses: clauses
        .filter(({ editionId }) => editionId === row.editionId)
        .map(({ editionId: _, said, ...clause }) => ({
          ...clause,
          words: excerptOf(said, words),
        })),
      many: row.many,
    })),
    total,
    page,
    pageSize: size,
    /** how many clauses it was found in altogether */
    clauses: Number(sums?.clauses ?? 0),
  }
})

// ---------------------------------------------------------------------------
// what was brought in and nobody has published
// ---------------------------------------------------------------------------

export interface PendingCharter {
  readonly charterId: string
  /** what it is called; its file, for as long as nobody has read that */
  readonly title: string
  readonly code: string | null
  readonly fileName: string
  readonly unit: { readonly id: string; readonly name: string }
  readonly state: EditionState
  readonly reason: string | null
  readonly pagesRead: number
  readonly pagesTotal: number | null
  /** how many places in it could not be read for sure, and nobody has settled */
  readonly doubts: number
  readonly broughtAt: Date
  readonly likely: {
    readonly id: string
    readonly title: string
    readonly how: 'same' | 'later'
    /** whether the reader may add an edition to it */
    readonly kept: boolean
  } | null
}

export const listPending = Effect.fn('Library.pending')(function* (
  tenantId: string,
  scope: AuthorizationScope,
  asked: Asked & { readonly search?: string | undefined; readonly order?: Order | undefined },
) {
  const called = sql<string>`(e.title || ' ' || e.file_name || ' ' || coalesce(e.code, ''))`
  const words = wordsOf(asked.search)
  const matching = (k: Shelf) =>
    pending(k, tenantId, scope).$if(words.length > 0, (q) =>
      q.where(every(words.map((word) => says(called, word)))),
    )
  const count = yield* shelf.query((k) =>
    matching(k)
      .select((eb) => eb.fn.countAll<string>().as('many'))
      .executeTakeFirst(),
  )
  const total = Number(count?.many ?? 0)
  const { page, offset, size } = windowOf(asked, total)
  // whoever has just brought a file looks for it at the top, whatever is to be done about it
  const way = asked.order === 'oldest' ? 'asc' : 'desc'
  const rows = yield* shelf.query((k) =>
    matching(k)
      .select([
        'c.id as charterId',
        'e.title',
        'e.code',
        'e.fileName',
        'n.id as unitId',
        'n.name as unitName',
        'e.state',
        'e.reason',
        'e.pagesRead',
        'e.pagesTotal',
        'e.likelyOf',
        'e.likeness',
        'e.createdAt as broughtAt',
        openDoubts.as('doubts'),
      ])
      .orderBy('e.createdAt', way)
      .orderBy('e.id', way)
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
            .select(['c.id', 'e.title', keptBy(scope, UNIT).as('kept')])
            .where('c.tenantId', '=', tenantId)
            .where('c.id', 'in', others)
            .where(thereFor(scope, CHARTER_ID, UNIT))
            .execute(),
        )
  return {
    items: rows.map(({ unitId, unitName, likelyOf, likeness, ...row }): PendingCharter => {
      const other = likely.find(({ id }) => id === likelyOf)
      return {
        ...row,
        state: row.state as EditionState,
        unit: { id: unitId, name: unitName },
        likely:
          other === undefined || (likeness !== 'same' && likeness !== 'later')
            ? null
            : { ...other, how: likeness },
      }
    }),
    total,
    page,
    pageSize: size,
  } satisfies Paged<PendingCharter>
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
