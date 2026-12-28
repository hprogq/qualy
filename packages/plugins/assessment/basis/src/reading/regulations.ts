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
import type { Rbac } from '@qualy/rbac-contract/effect'
import { render, text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { editionsFor, shelf } from '../charters/access.ts'
import { askingOf } from '../charters/asking.ts'
import { inMarkdown, quoted, type Said } from '../charters/binding.ts'
import { libraryContext } from '../charters/context.ts'
import { type ClauseRow, clausesIn } from '../charters/db.ts'
import { placed } from '../charters/places.ts'
import { CharterNotFound } from '../errors.ts'
import { type CitedClause, Regulations } from '../plugin.ts'
import { findClauses } from '../search/finding.ts'

// The regulations of an institution as far as somebody may read them, for
// another plugin that answers their questions out of them.
//
// Whoever keeps charters has all that come to them. Everybody else has the
// clauses the questions they are shown go by, and of a charter its keepers
// opened the whole of it: the same as on the pages, and by the same rules.

const m = messageRefs<typeof M>(import.meta.url)

/** as much of a charter as is read at a time, in letters, and of one clause of it */
const PAGE_LETTERS = 8_000
/** and as much of each clause that was found among others */
const FOUND_LETTERS = 2_000
const cut = (body: string, letters: number) =>
  inMarkdown(body.length > letters ? `${body.slice(0, letters)}…` : body)

type Called = Pick<Said, 'label' | 'path' | 'seat' | 'origin'>

/** what a clause is called by itself, wherever it is spoken of */
const nameOf = ({ label, path, seat, origin }: Called, locale: SupportedLocale): string =>
  path ||
  label ||
  (seat === null
    ? ''
    : render(text(origin === 'file' ? m.clause_passage : m.clause_point, { number: seat }), {
        locale,
      }))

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

/** the clauses of an edition, each with the names of the parts it stands in */
const underTheirs = (clauses: readonly ClauseRow[]) => {
  const above: string[] = []
  return clauses.flatMap((clause) => {
    above.length = Math.min(above.length, clause.depth)
    if (clause.kind === 'clause') return [{ clause, under: above.filter(Boolean) }]
    above[clause.depth] = [clause.label, clause.topic].filter((one) => one !== '').join(' ')
    return []
  })
}

const make = Effect.gen(function* () {
  const { withDb, access, llm } = yield* libraryContext
  const readers = yield* AssessmentReaders

  /** the clauses the questions somebody is shown go by */
  const boundTo = (tenantId: string, questions: readonly ShownQuestion[]) =>
    questions.length === 0
      ? Effect.succeed<readonly BoundTo[]>([])
      : shelf.query((k) =>
          sql<BoundTo>`
            select b.clause_id as "clauseId", l.edition_id as "editionId", b.item_id as "itemId",
              c.open_original as open
            from item_clauses b
            join charter_clauses l on l.tenant_id = b.tenant_id and l.id = b.clause_id
            join charters c on c.tenant_id = b.tenant_id and c.id = b.charter_id
            where b.tenant_id = ${tenantId}
              and b.item_id = any(${questions.map(({ itemId }) => itemId)}::uuid[])
          `
            .execute(k as never)
            .then(({ rows }) => rows),
        )

  /** the editions that come to somebody as a keeper of charters; none for everybody else */
  const kept = Effect.fnUntraced(function* (as: Principal) {
    const scope = yield* access.reachOf(as)
    return scope.tenantWide || scope.anchors.length > 0
      ? editionsFor(as.tenantId, scope)
      : sql`select null::uuid where false`
  })

  const cited = (
    clause: Said & { readonly charterId: string; readonly charter: string },
    questions: CitedClause['questions'],
    locale: SupportedLocale,
  ): CitedClause => ({
    cite: citeOf(clause.charter, clause, locale),
    clauseId: clause.id,
    charterId: clause.charterId,
    charter: clause.charter,
    topic: clause.topic,
    text: cut(clause.body, FOUND_LETTERS),
    questions,
  })

  return Regulations.of({
    find: Effect.fn('Regulations.find')(function* (as, { question, most, subject, locale }) {
      const questions = yield* readers.shown(as.tenantId, as)
      return yield* withDb(
        Effect.gen(function* () {
          const bound = yield* boundTo(as.tenantId, questions)
          const found = yield* findClauses({
            tenantId: as.tenantId,
            editions: yield* kept(as),
            clauses: sql`select unnest(${[...new Set(bound.map(({ clauseId }) => clauseId))]}::uuid[])`,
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
              const own = new Set(
                bound.flatMap(({ clauseId, itemId }) => (clauseId === clause.id ? [itemId] : [])),
              )
              return cited(
                clause,
                questions.filter(({ itemId }) => own.has(itemId)),
                locale,
              )
            })
        }),
      )
    }),

    read: Effect.fn('Regulations.read')(function* (as, charterId, { from, locale }) {
      const questions = yield* readers.shown(as.tenantId, as)
      return yield* withDb(
        Effect.gen(function* () {
          const bound = yield* boundTo(as.tenantId, questions)
          const library = yield* kept(as)
          const [edition] = yield* shelf.query((k) =>
            sql<{ id: string; title: string; kept: boolean }>`
              select e.id, e.title, e.id in (${library}) as kept
              from charter_editions e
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
          const all = underTheirs(placed(yield* clausesIn(as.tenantId, edition.id))).filter(
            ({ clause }) => whole || own.has(clause.id),
          )
          let letters = 0
          const upTo = all.findIndex(({ clause }, at) => {
            if (at < from) return false
            letters += clause.body.length
            // one that is too long by itself is a page all the same
            return at > from && letters > PAGE_LETTERS
          })
          const end = upTo === -1 ? all.length : upTo
          return {
            charterId,
            charter: edition.title,
            whole,
            next: end < all.length ? end : null,
            clauses: all.slice(from, end).map(({ clause, under }) => ({
              cite: citeOf(edition.title, clause, locale),
              clauseId: clause.id,
              topic: clause.topic,
              text: cut(clause.body, PAGE_LETTERS),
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
  Orm | Rbac | Audit | Storage | Documents | Secrets | Llm | LlmFeatures | AssessmentReaders
> = Layer.effect(Regulations, make)
