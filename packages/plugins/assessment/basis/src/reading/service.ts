import { Context, Effect, Layer } from 'effect'
import type { Audit } from '@qualy/audit-contract/effect'
import type { ItemNotFound, ReviewNotFound } from '@qualy/plugin-assessment/errors'
import { AssessmentReaders } from '@qualy/plugin-assessment/plugin'
import type { Orm } from '@qualy/plugin-database/server'
import type { Documents } from '@qualy/plugin-documents/server'
import type { Llm, LlmFeatures } from '@qualy/plugin-llm/server'
import type { Secrets } from '@qualy/plugin-secrets/plugin'
import type { Storage } from '@qualy/plugin-storage/server'
import type { Principal } from '@qualy/rbac-contract'
import type { Rbac } from '@qualy/rbac-contract/effect'
import { boundRows as boundClauses, type BoundRow, saidIn, type Said } from '../charters/binding.ts'
import { libraryContext } from '../charters/context.ts'
import { editionOf } from '../charters/db.ts'
import { picturesOf } from '../charters/drawing.ts'
import { type Original, originalOf } from '../charters/original.ts'
import { boundRows as boundDictionaries } from '../dictionaries/binding.ts'
import type { Lookup } from '../dictionaries/looking.ts'
import type { ReadPage } from '../dictionaries/pages.ts'
import { Dictionaries } from '../dictionaries/service.ts'
import { CharterNotFound, DictionaryNotFound } from '../errors.ts'
import { pointsOf } from '../points/db.ts'
import { listOf, type PointList } from '../points/service.ts'

// What a question is judged by, for those who read it and do not run the
// round it is of.
//
// The clauses it goes by, and the lists names are looked up in, are there for
// everybody the question is there for: whoever files should know them. What
// reviewers agreed on among themselves is for whoever judges the claim. The
// rest of a charter is there only where the question opens it.

/** a clause a question goes by, as it is read */
export interface ReadClause extends Said {
  readonly charterId: string
  readonly charter: string
  readonly code: string | null
  /** the reader may look at the file it stands in */
  readonly opens: boolean
}

/** what whoever files under a question may know of what it is judged by */
export interface QuestionBasis {
  readonly clauses: readonly ReadClause[]
  readonly dictionaries: readonly {
    readonly id: string
    readonly name: string
    readonly rows: number
  }[]
}

/** what one claim is judged by, besides the rule on its question */
export interface ClaimBasis extends QuestionBasis {
  readonly batchId: string
  readonly itemId: string
  readonly points: { readonly question: PointList; readonly round: PointList }
  /** the reader runs the round, and may change the points of the question */
  readonly manages: boolean
  /** and may have a model draft some */
  readonly assisted: boolean
}

interface Asked {
  readonly words: string
  readonly dictionaryId?: string | undefined
}

export class BasisReading extends Context.Service<
  BasisReading,
  {
    /** the clauses and the lists of a question, for whoever the question is shown to */
    readonly ofQuestion: (
      as: Principal,
      itemId: string,
    ) => Effect.Effect<QuestionBasis, ItemNotFound>
    /** the rows of its lists nearest to some words, or of one of them alone */
    readonly lookUpFor: (
      as: Principal,
      itemId: string,
      asked: Asked,
    ) => Effect.Effect<Lookup, ItemNotFound>
    /** the file one of them stands in, where its charter is open to them */
    readonly original: (
      as: Principal,
      itemId: string,
      clauseId: string,
    ) => Effect.Effect<Original, ItemNotFound | CharterNotFound>
    /** and what the pages of that file look like, as files; none for whom it is not open to */
    readonly pictures: (
      as: Principal,
      itemId: string,
      clauseId: string,
    ) => Effect.Effect<readonly string[]>
    /** everything kept here that a claim is judged by, for whoever may judge it */
    readonly ofClaim: (
      as: Principal,
      instanceId: string,
    ) => Effect.Effect<ClaimBasis, ReviewNotFound>
    /** the same rows, for whoever judges a claim to it */
    readonly lookUp: (
      as: Principal,
      instanceId: string,
      asked: Asked,
    ) => Effect.Effect<Lookup, ReviewNotFound>
    /** one of the lists itself, page by page, for whoever judges a claim to it */
    readonly rows: (
      as: Principal,
      instanceId: string,
      dictionaryId: string,
      asked: {
        readonly page?: string | undefined
        readonly limit?: string | undefined
        readonly search?: string | undefined
      },
    ) => Effect.Effect<ReadPage, ReviewNotFound | DictionaryNotFound>
  }
>()('@qualy/plugin-assessment-basis/BasisReading') {}

const make = Effect.gen(function* () {
  const { withDb, access, assisted } = yield* libraryContext
  const readers = yield* AssessmentReaders
  const dictionaries = yield* Dictionaries

  /** which of the charters somebody may look at more of than the clauses that are gone by */
  const openTo = Effect.fnUntraced(function* (as: Principal, rows: readonly BoundRow[]) {
    const open = new Set(rows.filter(({ open }) => open).map(({ charterId }) => charterId))
    for (const charterId of new Set(rows.map((row) => row.charterId))) {
      if (open.has(charterId)) continue
      const keeps = yield* access.seen(as, charterId).pipe(
        Effect.map((seen) => seen.keeps),
        Effect.catchTag('ASSESSMENT_CHARTER_NOT_FOUND', () => Effect.succeed(false)),
      )
      if (keeps) open.add(charterId)
    }
    return open
  })

  const clausesFor = Effect.fnUntraced(function* (as: Principal, batchId: string, itemId: string) {
    const rows = yield* boundClauses(as.tenantId, batchId, itemId)
    const open = yield* openTo(as, rows)
    return rows.map((row): ReadClause => ({
      ...saidIn(row),
      charterId: row.charterId,
      charter: row.charter,
      code: row.code,
      opens: open.has(row.charterId),
    }))
  })

  const listsFor = (tenantId: string, batchId: string, itemId: string) =>
    Effect.map(boundDictionaries(tenantId, batchId, itemId), (lists) =>
      lists.map(({ id, name, rows }) => ({ id, name, rows })),
    )

  /** the edition a clause of a question stands in, for whoever may look at the whole of it */
  const opened = Effect.fnUntraced(function* (as: Principal, itemId: string, clauseId: string) {
    const { batchId } = yield* readers.ofQuestion(as.tenantId, itemId, as)
    const row = (yield* boundClauses(as.tenantId, batchId, itemId)).find(
      ({ id }) => id === clauseId,
    )
    if (row === undefined || !(yield* openTo(as, [row])).has(row.charterId)) {
      return yield* new CharterNotFound()
    }
    return row.editionId
  })

  return BasisReading.of({
    ofQuestion: Effect.fn('BasisReading.ofQuestion')(function* (as, itemId) {
      const { batchId } = yield* readers.ofQuestion(as.tenantId, itemId, as)
      return yield* withDb(
        Effect.all({
          clauses: clausesFor(as, batchId, itemId),
          dictionaries: listsFor(as.tenantId, batchId, itemId),
        }),
      )
    }),

    lookUpFor: Effect.fn('BasisReading.lookUpFor')(function* (as, itemId, { words, dictionaryId }) {
      const { batchId } = yield* readers.ofQuestion(as.tenantId, itemId, as)
      return yield* dictionaries.lookUp(as.tenantId, batchId, itemId, [words], dictionaryId)
    }),

    original: Effect.fn('BasisReading.original')((as, itemId, clauseId) =>
      withDb(
        Effect.flatMap(opened(as, itemId, clauseId), (editionId) =>
          originalOf(as.tenantId, editionId, clauseId),
        ),
      ),
    ),

    pictures: Effect.fn('BasisReading.pictures')((as, itemId, clauseId) =>
      withDb(
        Effect.gen(function* () {
          const edition = yield* editionOf(as.tenantId, yield* opened(as, itemId, clauseId))
          if (edition === null) return []
          return [...(yield* picturesOf(as.tenantId, edition.attachmentId)).values()]
        }).pipe(
          Effect.catchTags({
            ASSESSMENT_CHARTER_NOT_FOUND: () => Effect.succeed([]),
            ASSESSMENT_ITEM_NOT_FOUND: () => Effect.succeed([]),
          }),
        ),
      ),
    ),

    ofClaim: Effect.fn('BasisReading.ofClaim')(function* (as, instanceId) {
      const { batchId, itemId, manages } = yield* readers.ofClaim(as.tenantId, instanceId, as)
      return yield* withDb(
        Effect.gen(function* () {
          const points = yield* pointsOf(as.tenantId, batchId, itemId)
          return {
            batchId,
            itemId,
            points: {
              question: listOf(points.filter((point) => point.itemId !== null)),
              round: listOf(points.filter((point) => point.itemId === null)),
            },
            clauses: yield* clausesFor(as, batchId, itemId),
            dictionaries: yield* listsFor(as.tenantId, batchId, itemId),
            manages,
            assisted: manages && (yield* assisted(as.tenantId)),
          }
        }),
      )
    }),

    lookUp: Effect.fn('BasisReading.lookUp')(function* (as, instanceId, { words, dictionaryId }) {
      const { batchId, itemId } = yield* readers.ofClaim(as.tenantId, instanceId, as)
      return yield* dictionaries.lookUp(as.tenantId, batchId, itemId, [words], dictionaryId)
    }),

    rows: Effect.fn('BasisReading.rows')(function* (as, instanceId, dictionaryId, asked) {
      const { batchId, itemId } = yield* readers.ofClaim(as.tenantId, instanceId, as)
      const read = yield* dictionaries.read(as.tenantId, batchId, itemId, dictionaryId, asked)
      if (read === null) return yield* new DictionaryNotFound()
      return read
    }),
  })
})

export const basisReadingLayer: Layer.Layer<
  BasisReading,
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
  | Dictionaries
> = Layer.effect(BasisReading, make)
