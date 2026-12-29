import { Effect } from 'effect'
import { type Orm, transaction } from '@qualy/plugin-database/server'
import { linesIn } from '@qualy/plugin-documents/copied'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { CharterChanged, CharterNotFound, CharterRefused } from '../errors.ts'
import { askingOf } from './asking.ts'
import { putRight } from './changes.ts'
import type { LibraryContext } from './context.ts'
import {
  addClauses,
  addDoubts,
  changeClause,
  changeEdition,
  type ClauseRow,
  clausesIn,
  db,
  doubtsOf,
  dropOpenDoubts,
  type EditionRow,
  keepPage,
  markPage,
  type PageRow,
  pagesOf,
  settleDoubt,
} from './db.ts'
import { pictureOf } from './pictures.ts'
import { COPY } from './prompts.ts'
import { aroundPages, made } from './reading.ts'
import { type ReadLine, seated, twiceRead } from './scans.ts'

// What an edition was read as, put right before it is published.
//
// The file says what it says; what may be wrong is how it was read. Each
// place that was read in two ways is settled by itself and at once, and what
// was read is kept beside what somebody says it is. How a text is cut is
// changed on the page and kept as a whole (`writing.ts`).

type Refusal = AccessDenied | CharterNotFound | CharterRefused | CharterChanged

/** the number an edition has after a change, for the next one to name */
export interface After {
  readonly revision: number
}

export interface EditingMethods {
  /** says what places that were read in two ways are; whether each was found in its clause */
  readonly settle: (
    as: Principal,
    charterId: string,
    input: { readonly doubtIds: readonly string[]; readonly settled: string },
  ) => Effect.Effect<After & { readonly placed: boolean }, Refusal>
  /** has a page read by another model, and names what it reads differently */
  readonly readPage: (
    as: Principal,
    charterId: string,
    page: number,
  ) => Effect.Effect<After & { readonly doubts: number }, Refusal>
  readonly describe: (
    as: Principal,
    charterId: string,
    revision: number,
    input: {
      readonly title: string
      readonly code: string | null
      readonly issuer: string | null
      readonly effectiveOn: string | null
      readonly summary: string | null
    },
  ) => Effect.Effect<After, Refusal>
}

export const makeEditing = (context: LibraryContext): EditingMethods => {
  const { withDb, by, holdDraft, documents, storage, secrets, llm } = context

  /** a change of an edition as it was when whoever makes it saw it */
  const onDraft = <A extends object, E>(
    as: Principal,
    charterId: string,
    revision: number | null,
    work: (
      edition: EditionRow,
      who: { readonly at: Date; readonly userId: string },
    ) => Effect.Effect<A, E, Orm>,
  ) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          const { edition } = yield* holdDraft(as, charterId)
          if (revision !== null && edition.revision !== revision) return yield* new CharterChanged()
          const who = yield* by(as)
          const done = yield* work(edition, who)
          const after = yield* changeEdition(as.tenantId, edition.id, {}, who)
          return { ...done, revision: after }
        }),
      ),
    )

  /** makes room for so many after a place */
  const shift = (tenantId: string, editionId: string, after: number, many: number) =>
    db.query((k) =>
      k
        .updateTable('CharterClause')
        .set((eb) => ({ position: eb('position', '+', many) }))
        .where('tenantId', '=', tenantId)
        .where('editionId', '=', editionId)
        .where('position', '>', after)
        .execute(),
    )

  /** what a clause said first, unless somebody has changed it before */
  const asRead = ({ body, label, readBody, readLabel }: ClauseRow) => ({
    readBody: readBody ?? body,
    readLabel: readLabel ?? label,
  })

  /** a page nobody could read before: it has its lines now, and the clauses in them */
  const firstRead = Effect.fnUntraced(function* (
    tenantId: string,
    edition: EditionRow,
    page: PageRow,
    seen: readonly ReadLine[],
    said: string,
  ) {
    const { lines } = twiceRead(page.number, seen, [])
    const read = {
      ...page,
      lines,
      seen: { by: [{ model: 'read', prompt: COPY.id, said }], doubts: [] },
    }
    yield* keepPage(tenantId, edition.id, read)
    const order = new Map(
      (yield* pagesOf(tenantId, edition.id)).flatMap((one) =>
        one.lines.map(({ id }) => [id, one.number] as const),
      ),
    )
    const before = (yield* clausesIn(tenantId, edition.id)).findLast((clause) =>
      clause.lines.some((id) => (order.get(id) ?? Number.POSITIVE_INFINITY) < page.number),
    )
    const { clauses } = made([read])
    const position = before?.position ?? -1
    yield* shift(tenantId, edition.id, position, clauses.length)
    yield* addClauses(
      tenantId,
      edition.id,
      clauses.map((clause, at) => ({ ...clause, position: position + 1 + at })),
    )
  })

  return {
    settle: Effect.fn('Library.settle')((as, charterId, { doubtIds, settled }) =>
      onDraft(as, charterId, null, (edition, who) =>
        Effect.gen(function* () {
          const doubts = (yield* doubtsOf(as.tenantId, edition.id)).filter(({ id }) =>
            doubtIds.includes(id),
          )
          if (doubts.length < doubtIds.length) return yield* new CharterChanged()
          const clauses = yield* clausesIn(as.tenantId, edition.id)
          let placed = true
          for (const doubt of doubts) {
            const clause = clauses.find(({ lines }) => lines.includes(doubt.line))
            // a line that is in no clause has nobody to mislead
            if (clause === undefined) continue
            const now = (yield* clauseNow(as.tenantId, edition.id, clause.id)) ?? clause
            const was = doubt.settled ?? doubt.readings[0] ?? ''
            const body = putRight(now.body, { ...doubt, readings: [was] }, settled)
            if (body === null) placed = false
            else if (body !== now.body) {
              yield* changeClause(as.tenantId, clause.id, { ...asRead(now), body }, who)
            }
          }
          yield* settleDoubt(
            as.tenantId,
            doubts.map(({ id }) => id),
            settled,
            who,
          )
          return { placed }
        }),
      ),
    ),

    readPage: Effect.fn('Library.readPage')(function* (as, charterId, number) {
      const edition = yield* withDb(
        transaction(Effect.map(holdDraft(as, charterId), (held) => held.edition)),
      )
      const [page] = yield* withDb(pagesOf(as.tenantId, edition.id, [number]))
      if (page === undefined) return yield* new CharterNotFound()
      const jpeg = yield* pictureOf(
        { storage, documents, secrets },
        { tenantId: as.tenantId, edition, page: number, side: 2_000 },
      )
      const asker = askingOf(llm, {
        tenantId: as.tenantId,
        subject: edition.id,
        waitedFor: true,
        // somebody else than whoever read it the first time
        spare: true,
      })
      const said =
        jpeg === null
          ? null
          : yield* withDb(
              asker
                .words({
                  step: 'read',
                  prompt: COPY,
                  text: COPY.text,
                  pictures: [{ of: `${edition.id}:${String(number)}`, jpeg }],
                  maxOutputTokens: 8_000,
                })
                .pipe(
                  Effect.catchTags({
                    Unasked: () => Effect.succeed(null),
                    TaskFailed: () => Effect.succeed(null),
                    TaskPostponed: () => Effect.succeed(null),
                  }),
                ),
            )
      if (said === null) return yield* new CharterRefused({ reason: 'no-model' })
      const again = linesIn(said)
      return yield* onDraft(as, charterId, null, (held) =>
        Effect.gen(function* () {
          if (page.lines.length === 0) {
            yield* firstRead(as.tenantId, held, page, again, said)
            return { doubts: 0 }
          }
          const { doubts, unclear } = twiceRead(
            number,
            page.lines.map(({ text, cells, place }) => ({
              text: cells ? cells.join(' | ') : text,
              place,
            })),
            again,
          )
          // where two of the three who read it by now say the same there is no doubt any more
          yield* dropOpenDoubts(as.tenantId, held.id, number)
          const settled = (yield* doubtsOf(as.tenantId, held.id)).filter(
            ({ page: on, settled: words }) => on === number && words !== null,
          )
          // and a place somebody has settled is not asked about once more
          const aside = aroundPages(held.dropped)
          const fresh = doubts.filter(
            ({ line, readings }) =>
              !aside.has(line) &&
              !settled.some((one) => one.line === line && readings.includes(one.settled!)),
          )
          yield* addDoubts(
            as.tenantId,
            held.id,
            seated(fresh).map((doubt) => ({ ...doubt, page: number })),
          )
          yield* markPage(as.tenantId, held.id, number, unclear)
          return { doubts: fresh.length }
        }),
      )
    }),

    describe: Effect.fn('Library.describe')((as, charterId, revision, input) =>
      onDraft(as, charterId, revision, (edition) =>
        Effect.as(
          changeEdition(as.tenantId, edition.id, {
            title: input.title.trim(),
            code: input.code?.trim() || null,
            issuer: input.issuer?.trim() || null,
            effectiveOn: input.effectiveOn,
            summary: input.summary?.trim() || null,
            // what somebody has looked over is nobody's proposal any more
            drafted: [],
          }),
          {},
        ),
      ),
    ),
  }
}

/** one of them as it is by now, after what was put right a moment ago */
const clauseNow = (tenantId: string, editionId: string, id: string) =>
  Effect.map(clausesIn(tenantId, editionId), (clauses) => clauses.find((one) => one.id === id))
