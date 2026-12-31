import { createHash } from 'node:crypto'
import { Clock, Context, Effect, Layer } from 'effect'
import { BadRequest } from '@qualy/api-kit/schema'
import { type BatchNotFound, ItemNotFound } from '@qualy/plugin-assessment/errors'
import {
  AssessmentConfigurationAccess,
  AssessmentItemCandidates,
  basisChanged,
  BasisChanges,
  type QuestionAt,
  QuestionPartRefused,
  QuestionParts,
  questionPartsChanged,
} from '@qualy/plugin-assessment/plugin'
import { type Orm, transaction, withDatabase } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { ReviewPointsChanged } from '../errors.ts'
import {
  addPoint,
  changePoint,
  type PointKind,
  type PointRow,
  pointsEver,
  pointsOf,
  type PointWrite,
  removePoints,
} from './db.ts'

// What claims are judged by, as the people who run a round write it down.
//
// A list is written as a whole: what it says, in which order. Whoever saves
// one says which list they had before them, so that nobody's change is undone
// by somebody who never saw it.

export interface PointList {
  readonly points: readonly {
    readonly id: string
    readonly kind: PointKind
    readonly text: string
    readonly changedAt: string
    readonly changedBy: string | null
  }[]
  /** which list this is: another one as soon as anything in it changes; null for one with nothing on it */
  readonly token: string | null
}

export interface PointWish {
  /** one of the list, where it is not new */
  readonly id?: string | undefined
  readonly kind: PointKind
  readonly text: string
}

export class ReviewPoints extends Context.Service<
  ReviewPoints,
  {
    readonly list: (
      as: Principal,
      batchId: string,
    ) => Effect.Effect<
      {
        readonly round: PointList
        readonly questions: readonly ({ readonly itemId: string } & PointList)[]
      },
      BatchNotFound | AccessDenied
    >
    readonly replace: (
      as: Principal,
      batchId: string,
      /** null for the list of the whole round */
      itemId: string | null,
      wish: { readonly token: string | null; readonly points: readonly PointWish[] },
    ) => Effect.Effect<
      PointList,
      BatchNotFound | ItemNotFound | AccessDenied | ReviewPointsChanged | BadRequest
    >
    /**
     * Has the claims of a question be judged by these from now on, in this
     * order, in the transaction that saves the question. Answers whether that
     * is anything else than before.
     */
    readonly goBy: (
      as: Principal,
      at: QuestionAt,
      points: readonly PointWish[],
    ) => Effect.Effect<boolean, QuestionPartRefused>
  }
>()('@qualy/plugin-assessment-basis/ReviewPoints') {}

export const listOf = (rows: readonly PointRow[]): PointList => ({
  points: rows.map(({ id, kind, text, updatedAt, author }) => ({
    id,
    kind,
    text,
    changedAt: new Date(updatedAt).toISOString(),
    changedBy: author,
  })),
  token:
    rows.length === 0
      ? null
      : createHash('sha256')
          .update(JSON.stringify(rows.map(({ id, revision }) => [id, revision])))
          .digest('hex'),
})

/**
 * A list as somebody wants it, in place of the one there is: whether anything
 * is different then, or which of them is not one it can have.
 */
const replaceWith = Effect.fnUntraced(function* (
  of: PointWrite,
  rows: readonly PointRow[],
  points: readonly PointWish[],
) {
  const before = new Map(rows.map((row) => [row.id, row]))
  // one that was taken off goes back on as itself, for whoever was judged by it then
  const wanted = points.flatMap(({ id }) => (id === undefined || before.has(id) ? [] : [id]))
  const once = new Map(
    of.itemId === null
      ? []
      : (yield* pointsEver(of.tenantId, of.itemId, wanted)).map((row) => [row.id, row]),
  )
  const kept = new Set<string>()
  for (const [at, { id }] of points.entries()) {
    if (id === undefined) continue
    if ((!before.has(id) && !once.has(id)) || kept.has(id)) return { strange: at }
    kept.add(id)
  }
  const gone = rows.filter(({ id }) => !kept.has(id)).map(({ id }) => id)
  yield* removePoints(of, gone)
  let changed = gone.length > 0
  for (const [position, { id, kind, text }] of points.entries()) {
    const now = { kind, text: text.trim(), position }
    const was = id === undefined ? undefined : (before.get(id) ?? once.get(id))
    if (was === undefined) yield* addPoint(of, now)
    else if (
      !before.has(was.id) ||
      was.kind !== now.kind ||
      was.text !== now.text ||
      was.position !== now.position
    ) {
      yield* changePoint(of, was, now)
    } else continue
    changed = true
  }
  return { changed }
})

const make = Effect.gen(function* () {
  const provided = yield* withDatabase
  const access = yield* AssessmentConfigurationAccess
  const candidates = yield* AssessmentItemCandidates
  const changes = yield* BasisChanges
  const parts = yield* QuestionParts
  const withDb = <A, E>(effect: Effect.Effect<A, E, Orm | BasisChanges | QuestionParts>) =>
    provided(
      effect.pipe(
        Effect.provideService(BasisChanges, changes),
        Effect.provideService(QuestionParts, parts),
      ),
    ).pipe(
      Effect.catchIf(
        (error): error is E & { _tag: 'QueryFailed' } =>
          (error as { _tag?: string } | null)?._tag === 'QueryFailed',
        (error) => Effect.die(error),
      ),
    ) as Effect.Effect<A, Exclude<E, { _tag: 'QueryFailed' }>>

  return ReviewPoints.of({
    list: Effect.fn('ReviewPoints.list')((as, batchId) =>
      withDb(
        Effect.gen(function* () {
          yield* access.requireManage(as.tenantId, batchId, as)
          const rows = yield* pointsOf(as.tenantId, batchId)
          const questions = new Set(rows.flatMap(({ itemId }) => (itemId === null ? [] : [itemId])))
          return {
            round: listOf(rows.filter(({ itemId }) => itemId === null)),
            questions: [...questions].map((itemId) => ({
              itemId,
              ...listOf(rows.filter((row) => row.itemId === itemId)),
            })),
          }
        }),
      ),
    ),

    replace: Effect.fn('ReviewPoints.replace')((as, batchId, itemId, { token, points }) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { tenantId } = as
            yield* access.holdManaged(tenantId, batchId, as)
            if (itemId !== null) {
              const { items } = yield* candidates.frame(tenantId, batchId, as)
              if (!items.some(({ id }) => id === itemId)) return yield* new ItemNotFound()
            }
            const rows = (yield* pointsOf(tenantId, batchId, itemId ?? undefined)).filter(
              (row) => row.itemId === itemId,
            )
            if (listOf(rows).token !== token) return yield* new ReviewPointsChanged()
            const at = new Date(yield* Clock.currentTimeMillis)
            const made = yield* replaceWith(
              { tenantId, batchId, itemId, at, by: as.userId },
              rows,
              points,
            )
            if ('strange' in made) {
              return yield* new BadRequest({ message: 'a point is not of this list' })
            }
            if (made.changed) {
              yield* basisChanged({ tenantId, batchId, itemId })
              // those of a question are a part of it, and a version of it as much as any other
              if (itemId !== null) {
                yield* questionPartsChanged({ tenantId, batchId, itemId }, as.userId)
              }
            }
            return listOf(
              (yield* pointsOf(tenantId, batchId, itemId ?? undefined)).filter(
                (row) => row.itemId === itemId,
              ),
            )
          }),
        ),
      ),
    ),

    goBy: Effect.fn('ReviewPoints.goBy')((as, { tenantId, batchId, itemId }, points) =>
      withDb(
        Effect.gen(function* () {
          const rows = (yield* pointsOf(tenantId, batchId, itemId)).filter(
            (row) => row.itemId === itemId,
          )
          const at = new Date(yield* Clock.currentTimeMillis)
          const made = yield* replaceWith(
            { tenantId, batchId, itemId, at, by: as.userId },
            rows,
            points,
          )
          if ('strange' in made) {
            return yield* new QuestionPartRefused({
              issues: [{ path: `points.${made.strange}`, reason: 'point-not-of-question' }],
            })
          }
          return made.changed
        }),
      ),
    ),
  })
})

export const reviewPointsLayer: Layer.Layer<
  ReviewPoints,
  never,
  Orm | AssessmentConfigurationAccess | AssessmentItemCandidates | BasisChanges | QuestionParts
> = Layer.effect(ReviewPoints, make)
