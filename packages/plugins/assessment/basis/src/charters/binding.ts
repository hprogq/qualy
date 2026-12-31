import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import { sql } from 'kysely'
import { BadRequest } from '@qualy/api-kit/schema'
import type { BatchNotFound, ItemNotFound } from '@qualy/plugin-assessment/errors'
import {
  type AssessmentConfigurationAccess,
  basisChanged,
  BasisChanges,
  type BasisText,
  type QuestionAt,
  QuestionPartRefused,
  QuestionParts,
  questionPartsChanged,
} from '@qualy/plugin-assessment/plugin'
import { type Orm, transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { CharterNotFound, ReviewPointsChanged } from '../errors.ts'
import { PART } from '../question/words.ts'
import { findClauses } from '../search/finding.ts'
import { shelf } from './access.ts'
import { askingOf } from './asking.ts'
import type { LibraryContext } from './context.ts'
import type { RoundReach } from './round-reach.ts'
import { counterpartOf } from './changes.ts'
import { type ClauseRow, clausesIn, db } from './db.ts'
import { placed } from './places.ts'

// The clauses the questions of a round are judged by.
//
// A round refers to a clause in the words of the edition it was taken from,
// and keeps to them: what is judged does not change under those who judge it
// because somebody published something. Whoever runs the round is told where
// a later edition says something else, and has the question go over to it or
// stay where it is. Next year's regulation is another charter: which of its
// clauses takes the place of which is found by what they say, and is for them
// to confirm.

/** a clause by itself: what it is called, what it is about and what it says */
export type Said = Pick<
  ClauseRow,
  'id' | 'key' | 'label' | 'path' | 'seat' | 'origin' | 'topic' | 'above'
> & {
  /** all it says, with everything that stands under it */
  readonly body: string
}

/** what an edition is called: by what whoever published it said, or by its number */
export interface NamedEdition {
  readonly number: number
  readonly label: string | null
}

export interface Bound extends Said {
  readonly charterId: string
  readonly charter: string
  readonly code: string | null
  readonly edition: NamedEdition
  /** the charter is not in force any more; what goes by it goes on by it */
  readonly withdrawn: boolean
  /** the charter may be looked at whole by whoever the question is shown to */
  readonly open: boolean
  /** the same clause in the edition in force, where the question goes by an older one */
  readonly later:
    | (NamedEdition & {
        readonly id: string
        readonly how: 'changed' | 'same' | 'removed'
        /** null where it is not in that edition any more */
        readonly now: Said | null
      })
    | null
}

export interface BoundList {
  readonly clauses: readonly Bound[]
  /** which list this is; null for one with nothing on it */
  readonly token: string | null
}

/** a charter a round may refer to */
export interface Choice {
  readonly id: string
  readonly editionId: string
  readonly title: string
  readonly code: string | null
  readonly unit: string
}

export interface FoundClause extends Said {
  readonly charterId: string
  readonly charter: string
}

type Refusal = BatchNotFound | AccessDenied

export interface BindingMethods {
  readonly bound: (
    as: Principal,
    batchId: string,
  ) => Effect.Effect<readonly ({ readonly itemId: string } & BoundList)[], Refusal>
  /**
   * Has a question go by these from now on, in this order, in the transaction
   * that saves the question. Answers whether that is anything else than before.
   */
  readonly goBy: (
    as: Principal,
    at: QuestionAt,
    wanted: {
      readonly clauseIds: readonly string[]
      /** the charters whoever the question is shown to may look at the whole of */
      readonly open: readonly string[]
    },
  ) => Effect.Effect<boolean, QuestionPartRefused>
  readonly bind: (
    as: Principal,
    batchId: string,
    itemId: string,
    input: { readonly token: string | null; readonly clauseIds: readonly string[] },
  ) => Effect.Effect<BoundList, Refusal | ItemNotFound | ReviewPointsChanged | BadRequest>
  /** has all it goes by of a charter go over to the edition in force, or stay where it is */
  readonly follow: (
    as: Principal,
    batchId: string,
    itemId: string,
    input: {
      readonly charterId: string
      /** the edition that was looked at: another one that went out since has to be looked at first */
      readonly editionId: string
      readonly follow: boolean
    },
  ) => Effect.Effect<BoundList, Refusal | ItemNotFound | ReviewPointsChanged>
  /** for each clause it goes by of one charter, the one of another charter that says the most of the same */
  readonly counterparts: (
    as: Principal,
    batchId: string,
    itemId: string,
    input: { readonly from: string; readonly to: string },
  ) => Effect.Effect<
    readonly { readonly clauseId: string; readonly counterpartId: string | null }[],
    Refusal | ItemNotFound | CharterNotFound
  >
  readonly choices: (
    as: Principal,
    batchId: string,
  ) => Effect.Effect<
    {
      readonly charters: readonly Choice[]
      /** whether a model may be asked which of them have to do with a question */
      readonly assisted: boolean
    },
    Refusal
  >
  /** the clauses of one of them, for whoever picks some */
  readonly clausesFor: (
    as: Principal,
    batchId: string,
    charterId: string,
  ) => Effect.Effect<readonly ClauseRow[], Refusal | CharterNotFound>
  readonly find: (
    as: Principal,
    batchId: string,
    question: string,
  ) => Effect.Effect<readonly FoundClause[], Refusal>
}

/** a clause as it is quoted: what it says about itself, and a table where it has one */
export const inMarkdown = (body: string): string =>
  body
    .split('\n')
    .reduce<string[]>((parts, line) => {
      const row = line.startsWith('|')
      const last = parts.at(-1)
      // rows stand together; every other line is a paragraph
      if (row && last?.startsWith('|')) parts[parts.length - 1] = `${last}\n${line}`
      else parts.push(row ? line : line.replaceAll(/^([#>*+-])/gu, '\\$1'))
      return parts
    }, [])
    .map((part) => part.replaceAll('<br>', ' '))
    .join('\n\n')

export interface BoundRow extends Said {
  readonly itemId: string
  readonly editionId: string
  readonly charterId: string
  readonly charter: string
  readonly code: string | null
  readonly number: number
  readonly edition: string | null
  readonly withdrawn: boolean
  /** whoever the question is shown to may look at the whole of the charter */
  readonly open: boolean
  readonly currentId: string | null
  readonly currentNumber: number | null
  readonly currentLabel: string | null
  /** the same clause in the edition in force; null where it is not in it */
  readonly now: Said | null
}

/** the clauses questions of a round go by, with what the edition in force says instead */
export const boundRows = (tenantId: string, batchId: string, itemId?: string) =>
  shelf.query((k) =>
    sql<BoundRow>`
      select b.item_id as "itemId", l.id, l.key, l.label, l.path, l.seat, l.origin, l.topic,
        l.above, l.whole as body,
        l.edition_id as "editionId", b.charter_id as "charterId", e.title as charter, e.code,
        e.number, e.label as edition, c.withdrawn_at is not null as withdrawn,
        b.open, c.current_edition_id as "currentId",
        f.number as "currentNumber", f.label as "currentLabel",
        case when n.id is null then null else jsonb_build_object(
          'id', n.id, 'key', n.key, 'label', n.label,
          'path', n.path, 'seat', n.seat, 'origin', n.origin, 'topic', n.topic,
          'above', n.above, 'body', n.whole)
        end as now
      from item_clauses b
      join charter_clauses l on l.tenant_id = b.tenant_id and l.id = b.clause_id
      join charter_editions e on e.tenant_id = l.tenant_id and e.id = l.edition_id
      join charters c on c.tenant_id = b.tenant_id and c.id = b.charter_id
      left join charter_editions f on f.tenant_id = c.tenant_id and f.id = c.current_edition_id
      left join charter_clauses n on n.tenant_id = c.tenant_id
        and n.edition_id = c.current_edition_id and n.key = l.key
      where b.tenant_id = ${tenantId} and b.batch_id = ${batchId}
        ${itemId === undefined ? sql`` : sql`and b.item_id = ${itemId}`}
      order by b.item_id, b.position, b.id
    `
      .execute(k as never)
      .then(({ rows }) => rows),
  )

export const saidIn = ({ id, key, label, path, seat, origin, topic, above, body }: Said): Said => ({
  id,
  key,
  label,
  path,
  seat,
  origin,
  topic,
  above,
  body,
})

const listOf = (rows: readonly BoundRow[]): BoundList => ({
  clauses: rows.map((row): Bound => {
    const { now, currentId } = row
    const same = now !== null && now.body === row.body && now.label === row.label
    return {
      ...saidIn(row),
      charterId: row.charterId,
      charter: row.charter,
      code: row.code,
      edition: { number: row.number, label: row.edition },
      withdrawn: row.withdrawn,
      open: row.open,
      later:
        currentId === null || currentId === row.editionId
          ? null
          : {
              id: currentId,
              number: row.currentNumber ?? 0,
              label: row.currentLabel,
              how: now === null ? 'removed' : same ? 'same' : 'changed',
              now,
            },
    }
  }),
  token:
    rows.length === 0
      ? null
      : createHash('sha256')
          .update(JSON.stringify(rows.map(({ id }) => id)))
          .digest('hex'),
})

/** the clauses of one question as whoever judges by them reads them, in their order */
export const clauseTexts = (tenantId: string, batchId: string, itemId: string) =>
  Effect.map(boundRows(tenantId, batchId, itemId), (rows) =>
    rows.map(({ id, key, label, path, topic, above, body, charter }): BasisText => ({
      id: `clause:${key}`,
      kind: 'clause',
      scope: 'question',
      name: [path || label, topic].filter((one) => one !== '').join(' ') || null,
      source: charter,
      // a line of a list says what it is a line of as well
      text: inMarkdown([above.replaceAll('\n', ' '), body].filter((one) => one !== '').join('\n')),
      version: id,
    })),
  )

/** the clauses one question goes by, each with the charter it is of */
export const boundClauses = (tenantId: string, batchId: string, itemId: string) =>
  Effect.map(boundRows(tenantId, batchId, itemId), (rows): readonly FoundClause[] =>
    rows.map((row) => ({
      ...saidIn(row),
      charterId: row.charterId,
      charter: row.charter,
    })),
  )

export const makeBinding = (
  { withDb, by, assisted, llm }: LibraryContext,
  rounds: AssessmentConfigurationAccess['Service'],
  reach: RoundReach,
  changes: BasisChanges['Service'],
  parts: QuestionParts['Service'],
): BindingMethods => {
  const { usableFor, requireItem } = reach

  /** said beside a write that is made by itself: that is a version of the question as well */
  const changed = (as: Principal, at: QuestionAt) =>
    Effect.gen(function* () {
      yield* basisChanged(at)
      yield* questionPartsChanged(at, as.userId)
    }).pipe(
      Effect.provideService(BasisChanges, changes),
      Effect.provideService(QuestionParts, parts),
    )

  const listFor = (tenantId: string, batchId: string, itemId: string) =>
    Effect.map(boundRows(tenantId, batchId, itemId), listOf)

  /** the edition of a charter a round may go by from now on */
  const usable = Effect.fnUntraced(function* (as: Principal, batchId: string, charterId: string) {
    const editions = yield* usableFor(as, batchId)
    const [edition] = yield* shelf.query((k) =>
      sql<{ id: string }>`
        select e.id from charter_editions e
        where e.tenant_id = ${as.tenantId} and e.charter_id = ${charterId}
          and e.id in (${editions})
      `
        .execute(k as never)
        .then(({ rows }) => rows),
    )
    return edition?.id ?? (yield* new CharterNotFound())
  })

  /**
   * Which of these a question may go by: clauses in force that a round of its
   * kind may refer to, those of an edition it goes by anyway, and whatever an
   * earlier version of it went by - that one can always be put back.
   */
  const usableAmong = Effect.fnUntraced(function* (
    as: Principal,
    { batchId, itemId }: QuestionAt,
    ids: readonly string[],
  ) {
    if (ids.length === 0) return new Map<string, string>()
    const editions = yield* usableFor(as, batchId)
    const found = yield* shelf.query((k) =>
      sql<{ id: string; charterId: string }>`
        select l.id, e.charter_id as "charterId"
        from charter_clauses l
        join charter_editions e on e.tenant_id = l.tenant_id and e.id = l.edition_id
        where l.tenant_id = ${as.tenantId} and l.id = any(${[...ids]}::uuid[])
          and l.kind = 'clause'
          and (l.edition_id in (${editions})
            or exists (
              select from item_clauses b
              join charter_clauses o on o.tenant_id = b.tenant_id and o.id = b.clause_id
              where b.tenant_id = l.tenant_id and b.item_id = ${itemId}
                and o.edition_id = l.edition_id)
            or exists (
              select from assessment_item_revisions r
              where r.tenant_id = l.tenant_id and r.item_id = ${itemId}
                and r.parts->${PART}::text->'clauses'
                  @> jsonb_build_array(jsonb_build_object('id', l.id))))
      `
        .execute(k as never)
        .then(({ rows }) => rows),
    )
    return new Map(found.map(({ id, charterId }) => [id, charterId]))
  })

  const writeAll = Effect.fnUntraced(function* (
    as: Principal,
    { batchId, itemId }: QuestionAt,
    clauses: readonly {
      readonly id: string
      readonly charterId: string
      readonly open: boolean
    }[],
  ) {
    const { at, userId } = yield* by(as)
    yield* db.query((k) =>
      k
        .deleteFrom('ItemClause')
        .where('tenantId', '=', as.tenantId)
        .where('batchId', '=', batchId)
        .where('itemId', '=', itemId)
        .execute(),
    )
    if (clauses.length === 0) return
    yield* db.query((k) =>
      k
        .insertInto('ItemClause')
        .values(
          clauses.map(({ id, charterId, open }, position) => ({
            tenantId: as.tenantId,
            batchId,
            itemId,
            charterId,
            clauseId: id,
            open,
            position,
            boundAt: at,
            boundBy: userId,
          })),
        )
        .execute(),
    )
  })

  const goBy = Effect.fnUntraced(function* (
    as: Principal,
    at: QuestionAt,
    {
      clauseIds,
      open,
    }: { readonly clauseIds: readonly string[]; readonly open: readonly string[] },
  ) {
    const before = yield* boundRows(at.tenantId, at.batchId, at.itemId)
    const wanted = [...new Set(clauseIds)]
    const usable = yield* usableAmong(as, at, wanted)
    const unusable = wanted.findIndex((id) => !usable.has(id))
    // one that may not be referred to and one that is not there are the same
    if (unusable !== -1) {
      return yield* new QuestionPartRefused({
        issues: [{ path: `clauses.${unusable}`, reason: 'clause-not-usable' }],
      })
    }
    const next = wanted.map((id) => {
      const charterId = usable.get(id)!
      return { id, charterId, open: open.includes(charterId) }
    })
    if (
      next.length === before.length &&
      next.every(({ id, open: whole }, i) => before[i]!.id === id && before[i]!.open === whole)
    ) {
      return false
    }
    yield* writeAll(as, at, next)
    return true
  })

  /** the same made by itself, where it was looked at a moment ago */
  const goByNow = Effect.fnUntraced(function* (
    as: Principal,
    at: QuestionAt,
    rows: readonly BoundRow[],
    clauseIds: readonly string[],
  ) {
    const open = [...new Set(rows.flatMap((row) => (row.open ? [row.charterId] : [])))]
    if (yield* goBy(as, at, { clauseIds, open })) yield* changed(as, at)
    return yield* listFor(at.tenantId, at.batchId, at.itemId)
  })

  return {
    bound: Effect.fn('Library.bound')((as, batchId) =>
      withDb(
        Effect.gen(function* () {
          yield* rounds.requireManage(as.tenantId, batchId, as)
          const rows = yield* boundRows(as.tenantId, batchId)
          return [...new Set(rows.map(({ itemId }) => itemId))].map((itemId) => ({
            itemId,
            ...listOf(rows.filter((row) => row.itemId === itemId)),
          }))
        }),
      ),
    ),

    // whoever saves the question holds its round: that there is one is known
    goBy: Effect.fn('Library.goBy')((as, at, wanted) =>
      withDb(goBy(as, at, wanted)).pipe(
        Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (error) => Effect.die(error)),
      ),
    ),

    bind: Effect.fn('Library.bind')((as, batchId, itemId, { token, clauseIds }) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const at = { tenantId: as.tenantId, batchId, itemId }
            yield* rounds.holdManaged(as.tenantId, batchId, as)
            yield* requireItem(as, batchId, itemId)
            const before = yield* boundRows(as.tenantId, batchId, itemId)
            if (listOf(before).token !== token) return yield* new ReviewPointsChanged()
            return yield* goByNow(as, at, before, clauseIds).pipe(
              Effect.catchTag(
                'QuestionPartRefused',
                () => new BadRequest({ message: 'a clause is not one this round may go by' }),
              ),
            )
          }),
        ),
      ),
    ),

    follow: Effect.fn('Library.follow')((as, batchId, itemId, { charterId, editionId, follow }) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const at = { tenantId: as.tenantId, batchId, itemId }
            yield* rounds.holdManaged(as.tenantId, batchId, as)
            yield* requireItem(as, batchId, itemId)
            const rows = yield* boundRows(as.tenantId, batchId, itemId)
            const own = rows.filter((row) => row.charterId === charterId)
            if (own.length === 0 || own.some(({ currentId }) => currentId !== editionId)) {
              return yield* new ReviewPointsChanged()
            }
            if (!follow) return listOf(rows)
            return yield* goByNow(
              as,
              at,
              rows,
              rows.flatMap((row) =>
                row.charterId !== charterId || row.editionId === editionId
                  ? [row.id]
                  : // one that is not in the later edition goes with it
                    row.now === null
                    ? []
                    : [row.now.id],
              ),
            ).pipe(Effect.catchTag('QuestionPartRefused', () => new ReviewPointsChanged()))
          }),
        ),
      ),
    ),

    counterparts: Effect.fn('Library.counterparts')((as, batchId, itemId, { from, to }) =>
      withDb(
        Effect.gen(function* () {
          const { tenantId } = as
          yield* rounds.requireManage(tenantId, batchId, as)
          yield* requireItem(as, batchId, itemId)
          const rows = yield* boundRows(tenantId, batchId, itemId)
          const among = placed(yield* clausesIn(tenantId, yield* usable(as, batchId, to)))
          return rows
            .filter(({ charterId }) => charterId === from)
            .map((row) => ({
              clauseId: row.id,
              counterpartId: counterpartOf(row, among)?.id ?? null,
            }))
        }),
      ),
    ),

    choices: Effect.fn('Library.choices')((as, batchId) =>
      withDb(
        Effect.gen(function* () {
          yield* rounds.requireManage(as.tenantId, batchId, as)
          const editions = yield* usableFor(as, batchId)
          const charters = yield* shelf.query((k) =>
            sql<Choice>`
              select c.id, e.id as "editionId", e.title, e.code, n.name as unit
              from charter_editions e
              join charters c on c.tenant_id = e.tenant_id and c.id = e.charter_id
              join org_nodes n on n.tenant_id = c.tenant_id and n.id = c.org_node_id
              where e.tenant_id = ${as.tenantId} and e.id in (${editions})
              order by n.path, e.title
              limit 1000
            `
              .execute(k as never)
              .then(({ rows }) => rows),
          )
          return { charters, assisted: yield* assisted(as.tenantId) }
        }),
      ),
    ),

    clausesFor: Effect.fn('Library.clausesFor')((as, batchId, charterId) =>
      withDb(
        Effect.gen(function* () {
          yield* rounds.requireManage(as.tenantId, batchId, as)
          return placed(yield* clausesIn(as.tenantId, yield* usable(as, batchId, charterId)))
        }),
      ),
    ),

    find: Effect.fn('Library.findFor')((as, batchId, question) =>
      withDb(
        Effect.gen(function* () {
          yield* rounds.requireManage(as.tenantId, batchId, as)
          const editions = yield* usableFor(as, batchId)
          const found = yield* findClauses({
            tenantId: as.tenantId,
            editions,
            question,
            most: 20,
            ask: askingOf(llm, { tenantId: as.tenantId, subject: batchId, waitedFor: true }),
          })
          return yield* quoted(
            as.tenantId,
            found.map(({ clauseId }) => clauseId),
          )
        }),
      ),
    ),
  }
}

/** these clauses with the charter each is of, in the order in which they are asked for */
export const quoted = (tenantId: string, ids: readonly string[]) =>
  (ids.length === 0
    ? Effect.succeed<readonly FoundClause[]>([])
    : shelf.query((k) =>
        sql<FoundClause>`
          select l.id, l.key, e.charter_id as "charterId", e.title as charter, l.label, l.path, l.seat,
            l.origin, l.topic, l.above, l.whole as body
          from charter_clauses l
          join charter_editions e on e.tenant_id = l.tenant_id and e.id = l.edition_id
          where l.tenant_id = ${tenantId} and l.id = any(${[...ids]}::uuid[])
          order by array_position(${[...ids]}::uuid[], l.id)
        `
          .execute(k as never)
          .then(({ rows }) => rows),
      )) satisfies Effect.Effect<readonly FoundClause[], unknown, Orm>
