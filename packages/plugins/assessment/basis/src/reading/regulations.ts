import { Effect, Layer } from 'effect'
import { sql } from 'kysely'
import type { Audit } from '@qualy/audit-contract/effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { AssessmentReaders, type ShownQuestion } from '@qualy/plugin-assessment/plugin'
import type { Orm } from '@qualy/plugin-database/server'
import type { Documents } from '@qualy/plugin-documents/server'
import type { Llm, LlmFeatures } from '@qualy/plugin-llm/server'
import type { Secrets } from '@qualy/plugin-secrets/plugin'
import type { Storage } from '@qualy/plugin-storage/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied, type Rbac } from '@qualy/rbac-contract/effect'
import { render, text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { editionsFor, shelf } from '../charters/access.ts'
import { askingOf } from '../charters/asking.ts'
import { boundRows, inMarkdown, quoted, type Said } from '../charters/binding.ts'
import { libraryContext } from '../charters/context.ts'
import { type ClauseRow, clausesIn } from '../charters/db.ts'
import { placed } from '../charters/places.ts'
import { Charters } from '../charters/service.ts'
import { aboutOf, allOver, isTop, readOut } from '../charters/tree.ts'
import { CharterNotFound, CharterRefused } from '../errors.ts'
import { type CitedClause, type HeldClause, type ListedCharter, Regulations } from '../plugin.ts'
import { CLAUSES_MOST, type KeptBasis, PART, sentAgain } from '../question/words.ts'
import { findClauses } from '../search/finding.ts'

// The regulations of a tenant as far as somebody may read them, for
// another plugin that answers their questions out of them.
//
// Whoever keeps charters has all that come to them. Everybody else has the
// clauses the questions they are shown go by, and of a charter its keepers
// opened the whole of it: the same as on the pages, and by the same rules.

const m = messageRefs<typeof M>(import.meta.url)

/** as much of a charter as is read at a time, in letters, and of one clause of it */
const PAGE_LETTERS = 8_000
/** as many charters as are listed at a time */
const LISTED = 50
/** and as much of each clause that was found among others */
const FOUND_LETTERS = 2_000
const cut = (body: string, letters: number) =>
  inMarkdown(body.length > letters ? `${body.slice(0, letters)}…` : body)

type Called = Pick<Said, 'label' | 'path' | 'seat' | 'origin'>

/** what a clause is called by itself, wherever it is spoken of: a paragraph after what it is one of */
const nameOf = ({ label, path, seat, origin }: Called, locale: SupportedLocale): string =>
  [
    path || label,
    seat === null
      ? ''
      : render(text(origin === 'file' ? m.clause_passage : m.clause_point, { number: seat }), {
          locale,
        }),
  ]
    .filter((one) => one !== '')
    .join(' ')

/** with the charter it stands in: the one name a clause has among all of them */
export const citeOf = (
  charter: string,
  clause: Called & Pick<Said, 'topic'>,
  locale: SupportedLocale,
): string => `《${charter}》${nameOf(clause, locale) || clause.topic}`

interface BoundTo {
  readonly clauseId: string
  readonly editionId: string
  readonly itemId: string
  readonly open: boolean
}

/** as much of what a clause stands under as says what it is a part of */
const OVER_LETTERS = 80
const overIn = (words: string) =>
  words.length > OVER_LETTERS ? `${words.slice(0, OVER_LETTERS)}…` : words

/** some of the clauses of an edition, each with the parts and the clauses it stands in */
const underTheirs = (
  clauses: readonly ClauseRow[],
  some: (clause: ClauseRow, at: number) => boolean,
) =>
  clauses.flatMap((clause, at) =>
    clause.kind === 'clause' && some(clause, at)
      ? [
          {
            clause,
            under: allOver(clauses, at)
              .map((over) => overIn(readOut(over).replaceAll('\n', ' ')))
              .filter((one) => one !== ''),
          },
        ]
      : [],
  )

type UnderWay = NonNullable<ListedCharter['progress']>['state']
const UNDER_WAY: readonly string[] = [
  'waiting',
  'reading',
  'locked',
  'failed',
  'proofreading',
] satisfies readonly UnderWay[]
const isUnderWay = (state: string): state is UnderWay => UNDER_WAY.includes(state)

const make = Effect.gen(function* () {
  const { withDb, access, llm } = yield* libraryContext
  const readers = yield* AssessmentReaders
  const charters = yield* Charters

  /** the clauses the questions somebody is shown go by */
  const boundTo = (tenantId: string, questions: readonly ShownQuestion[]) =>
    questions.length === 0
      ? Effect.succeed<readonly BoundTo[]>([])
      : shelf.query((k) =>
          sql<BoundTo>`
            select b.clause_id as "clauseId", l.edition_id as "editionId", b.item_id as "itemId",
              b.open
            from item_clauses b
            join charter_clauses l on l.tenant_id = b.tenant_id and l.id = b.clause_id
            where b.tenant_id = ${tenantId}
              and b.item_id = any(${questions.map(({ itemId }) => itemId)}::uuid[])
          `
            .execute(k as never)
            .then(({ rows }) => rows),
        )

  /** everything these clauses say, clause by clause: what stands under each of them, and which that is */
  const coveredBy = Effect.fnUntraced(function* (tenantId: string, ids: readonly string[]) {
    const covered = new Map<string, Set<string>>()
    if (ids.length === 0) return covered
    const rows = yield* shelf.query((k) =>
      sql<{ id: string; over: string }>`
        select d.id, b.id as over
        from charter_clauses b
        join charter_clauses d on d.tenant_id = b.tenant_id and d.edition_id = b.edition_id
          and d.position >= b.position
        where b.tenant_id = ${tenantId} and b.id = any(${[...new Set(ids)]}::uuid[])
          and not exists (
            select from charter_clauses x
            where x.tenant_id = b.tenant_id and x.edition_id = b.edition_id
              and x.position > b.position and x.position <= d.position and x.depth <= b.depth)
      `
        .execute(k as never)
        .then(({ rows: found }) => found),
    )
    for (const { id, over } of rows) covered.set(id, (covered.get(id) ?? new Set()).add(over))
    return covered
  })

  /** the editions that come to somebody as a keeper of charters; none for everybody else */
  const kept = Effect.fnUntraced(function* (as: Principal, withdrawn = false) {
    const scope = yield* access.reachOf(as)
    return scope.tenantWide || scope.anchors.length > 0
      ? editionsFor(as.tenantId, scope, withdrawn)
      : sql`select null::uuid where false`
  })

  const cited = (
    clause: Said & { readonly charterId: string; readonly charter: string },
    locale: SupportedLocale,
  ): Omit<CitedClause, 'questions'> => ({
    cite: citeOf(clause.charter, clause, locale),
    clauseId: clause.id,
    charterId: clause.charterId,
    charter: clause.charter,
    topic: clause.topic,
    text: cut(clause.body, FOUND_LETTERS),
    under: clause.above
      .split('\n')
      .filter((one) => one !== '')
      .map(overIn),
  })

  return Regulations.of({
    list: Effect.fn('Regulations.list')(function* (as, { page }) {
      const scope = yield* withDb(access.reachOf(as))
      if (!scope.tenantWide && scope.anchors.length === 0) {
        // the ones the questions they are shown go by
        const questions = yield* readers.shown(as.tenantId, as)
        return yield* withDb(
          Effect.gen(function* () {
            const bound = yield* boundTo(as.tenantId, questions)
            const rows = yield* shelf.query((k) =>
              sql<{
                charterId: string
                charter: string
                code: string | null
                withdrawn: boolean
                // a statement of its own brings a time as the driver writes it
                at: string | null
              }>`
                select distinct on (e.charter_id) e.charter_id as "charterId", e.title as charter,
                  e.code, c.withdrawn_at is not null as withdrawn, e.published_at as at
                from charter_editions e
                join charters c on c.tenant_id = e.tenant_id and c.id = e.charter_id
                where e.tenant_id = ${as.tenantId}
                  and e.id = any(${[...new Set(bound.map(({ editionId }) => editionId))]}::uuid[])
                order by e.charter_id, e.number desc
              `
                .execute(k as never)
                .then(({ rows: found }) => found),
            )
            const all = rows.toSorted((a, b) => a.charter.localeCompare(b.charter))
            return {
              items: all
                .slice((page - 1) * LISTED, page * LISTED)
                .map(({ withdrawn, at, ...one }): ListedCharter => ({
                  ...one,
                  unit: null,
                  standing: withdrawn ? 'withdrawn' : 'in-force',
                  publishedAt: at === null ? null : new Date(at),
                })),
              total: all.length,
              pages: Math.max(1, Math.ceil(all.length / LISTED)),
            }
          }),
        )
      }
      const limit = String(LISTED)
      const nobody = { items: [], total: 0 }
      const published = yield* charters
        .list(as, { page: String(page), limit })
        .pipe(Effect.orElseSucceed(() => ({ ...nobody, page })))
      // past the last page a list answers with its last one
      const own = published.page === page ? published.items : []
      const first = Math.max(1, Math.ceil(published.total / LISTED))
      const waiting = yield* charters
        .pending(as, { page: String(Math.max(1, page - first + 1)), limit })
        .pipe(Effect.orElseSucceed(() => nobody))
      const pages = first + Math.max(0, Math.ceil(waiting.total / LISTED) - 1)
      return {
        items: [
          ...own.map((one): ListedCharter => ({
            charterId: one.id,
            charter: one.title,
            code: one.code,
            unit: one.unit.name,
            standing: one.withdrawn ? 'withdrawn' : one.upcoming ? 'upcoming' : 'in-force',
            publishedAt: one.publishedAt,
          })),
          // they begin on the last page of the others
          ...(page < first || page > pages
            ? []
            : waiting.items.map((one): ListedCharter => ({
                charterId: one.charterId,
                charter: one.title,
                code: one.code,
                unit: one.unit.name,
                standing: 'draft',
                publishedAt: null,
                ...(isUnderWay(one.state)
                  ? {
                      progress: {
                        state: one.state,
                        pagesRead: one.pagesRead,
                        pagesTotal: one.pagesTotal,
                        doubts: one.doubts,
                      },
                    }
                  : {}),
              }))),
        ],
        total: published.total + waiting.total,
        pages,
      }
    }),

    units: Effect.fn('Regulations.units')(function* (as) {
      const units = yield* charters.sharable(as)
      const names = new Map(units.map(({ id, name }) => [id, name]))
      return units.map(({ id, name, parentId }) => ({
        id,
        name,
        above: (parentId !== null && names.get(parentId)) || null,
      }))
    }),

    bringIn: Effect.fn('Regulations.bringIn')(function* (as, attachmentId, to) {
      if ('charterId' in to) {
        const { charter, unit, keeps, current } = yield* charters.detail(as, to.charterId)
        if (!keeps) return yield* new AccessDenied({ reason: 'kept by another unit' })
        if (charter.draftEditionId !== null)
          return yield* new CharterRefused({ reason: 'draft-there' })
        return {
          unit: unit.name,
          charter: current?.title ?? null,
          commit: charters.take(as, attachmentId, { charterId: charter.id }),
        }
      }
      const unit = (yield* charters.sharable(as)).find(({ id }) => id === to.unitId)
      if (!unit) return yield* new AccessDenied({ reason: 'keeps no charters at this unit' })
      return {
        unit: unit.name,
        charter: null,
        commit: charters.take(as, attachmentId, { orgNodeId: unit.id }),
      }
    }),

    find: Effect.fn('Regulations.find')(function* (as, { question, most, subject, locale }) {
      const questions = yield* readers.shown(as.tenantId, as)
      return yield* withDb(
        Effect.gen(function* () {
          const bound = yield* boundTo(as.tenantId, questions)
          const covered = yield* coveredBy(
            as.tenantId,
            bound.map(({ clauseId }) => clauseId),
          )
          const found = yield* findClauses({
            tenantId: as.tenantId,
            editions: yield* kept(as),
            clauses: sql`select unnest(${[...covered.keys()]}::uuid[])`,
            question,
            // the same words may stand in two editions of one charter
            most: most * 2,
            ask: askingOf(llm, { tenantId: as.tenantId, subject, waitedFor: true }),
          })
          const clauses = yield* quoted(
            as.tenantId,
            found.map(({ clauseId }) => clauseId),
          )
          const seen = new Set<string>()
          return clauses
            .filter(({ key, body }) => {
              const said = `${key} ${body}`
              return !seen.has(said) && seen.add(said) !== undefined
            })
            .slice(0, most)
            .map((clause) => {
              const over = covered.get(clause.id)
              const own = new Set(
                bound.flatMap(({ clauseId, itemId }) => (over?.has(clauseId) ? [itemId] : [])),
              )
              return {
                ...cited(clause, locale),
                questions: questions.filter(({ itemId }) => own.has(itemId)),
              }
            })
        }),
      )
    }),

    chosen: Effect.fn('Regulations.chosen')(function* (as, wanted, locale) {
      const rounds = new Map<string, string[]>()
      for (const { id, batchId } of wanted)
        if (batchId !== undefined) rounds.set(batchId, [...(rounds.get(batchId) ?? []), id])
      // a round that is not theirs to run has none for them
      const named = yield* Effect.forEach(rounds, ([batchId, ids]) =>
        charters.named(as, batchId, ids).pipe(
          Effect.map((rows) => rows.map(({ id }) => id)),
          Effect.orElseSucceed((): readonly string[] => []),
        ),
      )
      return yield* withDb(
        Effect.gen(function* () {
          const library = yield* kept(as)
          const ids = wanted.map(({ id }) => id)
          const own = yield* shelf.query((k) =>
            sql<{ id: string }>`
              select l.id from charter_clauses l
              where l.tenant_id = ${as.tenantId} and l.id = any(${ids}::uuid[])
                and l.edition_id in (${library})
            `
              .execute(k as never)
              .then(({ rows }) => rows),
          )
          const may = new Set([...named.flat(), ...own.map(({ id }) => id)])
          const rows = yield* quoted(
            as.tenantId,
            ids.filter((id) => may.has(id)),
          )
          return rows.map((row) => ({
            ...cited(row, locale),
            name: [nameOf(row, locale), aboutOf(row)].filter((one) => one !== '').join(' '),
            text: cut(row.body, PAGE_LETTERS),
          }))
        }),
      )
    }),

    toGoBy: Effect.fn('Regulations.toGoBy')(function* (as, batchId, clauseIds) {
      const wanted = [...new Set(clauseIds)].slice(0, CLAUSES_MOST)
      if (wanted.length === 0) return null
      const usable = yield* charters
        .named(as, batchId, wanted)
        .pipe(Effect.orElseSucceed((): Effect.Success<ReturnType<typeof charters.named>> => []))
      if (usable.length === 0) return null
      const rows = yield* withDb(
        quoted(
          as.tenantId,
          usable.map(({ id }) => id),
        ),
      )
      const kept: KeptBasis = {
        clauses: rows.map(
          ({ id, key, label, path, seat, origin, topic, charterId, charter }, at) => ({
            ...{ id, key, label, path, seat, origin, topic, charterId, charter },
            edition: { number: usable[at]!.edition.number, label: usable[at]!.edition.label },
            // that is for whoever sets the question up to say
            open: false,
          }),
        ),
        dictionaries: [],
        points: [],
      }
      return { kept: { [PART]: kept }, sent: { [PART]: sentAgain(kept) } }
    }),

    ofQuestion: Effect.fn('Regulations.ofQuestion')(function* (as, itemId, locale) {
      const { batchId } = yield* readers.ofQuestion(as.tenantId, itemId, as)
      const rows = yield* withDb(boundRows(as.tenantId, batchId, itemId))
      return rows.map((row): HeldClause => {
        const { now, currentId, editionId } = row
        const same =
          currentId === null ||
          currentId === editionId ||
          (now !== null && now.body === row.body && now.label === row.label)
        return {
          ...cited(row, locale),
          ...(same ? {} : { since: now === null ? null : cut(now.body, FOUND_LETTERS) }),
        }
      })
    }),

    read: Effect.fn('Regulations.read')(function* (as, charterId, { from, locale }) {
      const questions = yield* readers.shown(as.tenantId, as)
      return yield* withDb(
        Effect.gen(function* () {
          const bound = yield* boundTo(as.tenantId, questions)
          const library = yield* kept(as, true)
          const [edition] = yield* shelf.query((k) =>
            sql<{ id: string; title: string; kept: boolean; withdrawn: boolean }>`
              select e.id, e.title, e.id in (${library}) as kept,
                c.withdrawn_at is not null as withdrawn
              from charter_editions e
              join charters c on c.tenant_id = e.tenant_id and c.id = e.charter_id
              where e.tenant_id = ${as.tenantId} and e.charter_id = ${charterId}
                and (e.id in (${library})
                  or e.id = any(${bound.map(({ editionId }) => editionId)}::uuid[]))
              order by kept desc, e.number desc
              limit 1
            `
              .execute(k as never)
              .then(({ rows }) => rows),
          )
          if (edition === undefined) return yield* new CharterNotFound()
          const here = bound.filter(({ editionId }) => editionId === edition.id)
          const whole = edition.kept || here.some(({ open }) => open)
          const own = new Set(here.map(({ clauseId }) => clauseId))
          const rows = placed(yield* clausesIn(as.tenantId, edition.id))
          // an article is read whole; one that a question goes by is, however far down it stands
          const all = underTheirs(rows, ({ id }, at) => (whole ? isTop(rows, at) : own.has(id)))
          let letters = 0
          const upTo = all.findIndex(({ clause }, at) => {
            if (at < from) return false
            letters += clause.whole.length
            // one that is too long by itself is a page all the same
            return at > from && letters > PAGE_LETTERS
          })
          const end = upTo === -1 ? all.length : upTo
          return {
            charterId,
            charter: edition.title,
            whole,
            withdrawn: edition.withdrawn,
            next: end < all.length ? end : null,
            clauses: all.slice(from, end).map(({ clause, under }) => ({
              cite: citeOf(edition.title, clause, locale),
              clauseId: clause.id,
              topic: clause.topic,
              text: cut(clause.whole, PAGE_LETTERS),
              under,
            })),
          }
        }),
      )
    }),
  })
})

export const regulationsLayer: Layer.Layer<
  Regulations,
  never,
  | Orm
  | Rbac
  | Audit
  | Storage
  | Documents
  | Secrets
  | Llm
  | LlmFeatures
  | AssessmentReaders
  | Charters
> = Layer.effect(Regulations, make)
