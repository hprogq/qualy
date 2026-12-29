import { Duration, Effect } from 'effect'
import { type Orm, type QueryFailed, transaction } from '@qualy/plugin-database/server'
import { Llm, LlmFeatures } from '@qualy/plugin-llm/server'
import {
  enqueue,
  type Task,
  type TaskFailed,
  type TaskHandler,
  type TaskPostponed,
} from '@qualy/plugin-tasks/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { tidied } from '../drafts/tidying.ts'
import type { CharterNotFound, CharterRefused } from '../errors.ts'
import { askingOf } from './asking.ts'
import type { LibraryContext } from './context.ts'
import { changeEdition, editionOf, pagesOf } from './db.ts'
import { paragraphsOf } from './paragraphs.ts'
import type { Drafts } from './shapes.ts'

// Long passages nobody numbered, made into clauses people can refer to: a
// model puts them in order, and somebody says of each what is so. It reads
// the paragraphs of the file, whatever has become of the text since, so it
// may be asked as often as anybody likes. What they take takes the place of
// those paragraphs on their page, and is part of the charter once they save.

export const TIDY_UP = 'assessment.charter.tidy'

type Refusal = AccessDenied | CharterNotFound | CharterRefused

export interface TidyingMethods {
  readonly tidy: (as: Principal, charterId: string) => Effect.Effect<void, Refusal>
  /** nobody wants that, or what became of it */
  readonly leave: (as: Principal, charterId: string) => Effect.Effect<void, Refusal>
}

export const makeTidying = ({ withDb, holdText }: LibraryContext): TidyingMethods => ({
  tidy: Effect.fn('Library.tidy')((as, charterId) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          const { edition } = yield* holdText(as, charterId)
          if (edition.tidying === 'working') return
          yield* changeEdition(as.tenantId, edition.id, { tidying: 'working', drafts: null })
          yield* enqueue({ tenantId: as.tenantId, kind: TIDY_UP, subject: edition.id })
        }),
      ),
    ),
  ),

  leave: Effect.fn('Library.leave')((as, charterId) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          const { edition } = yield* holdText(as, charterId)
          yield* changeEdition(as.tenantId, edition.id, { tidying: 'declined', drafts: null })
        }),
      ),
    ),
  ),
})

const tidying = Effect.fn('Library.tidying')(function* (task: Task) {
  const { tenantId, subject: editionId } = task
  const edition = yield* editionOf(tenantId, editionId)
  if (edition?.tidying !== 'working') return
  const paragraphs = paragraphsOf(yield* pagesOf(tenantId, editionId))
  const ask = askingOf(yield* Llm, {
    tenantId,
    subject: editionId,
    spare: task.attempt > 1,
    // somebody pressed for it, and looks at the page
    waitedFor: task.attempt === 1,
  })
  const drafts =
    paragraphs.length === 0
      ? { points: [], disputes: [], open: [] }
      : yield* tidied(ask, paragraphs).pipe(
          Effect.catchTag('Unasked', () => Effect.succeed<Drafts | null>(null)),
        )
  yield* transaction(
    Effect.gen(function* () {
      if (!(yield* task.held)) return
      const now = yield* editionOf(tenantId, editionId, true)
      if (now?.tidying !== 'working') return
      yield* changeEdition(tenantId, editionId, {
        tidying: drafts === null ? 'failed' : 'drafted',
        drafts,
      })
    }),
  )
})

type Needs = Orm | Llm | LlmFeatures

export const tidyHandler: TaskHandler<Needs> = {
  kind: TIDY_UP,
  concurrency: 2,
  timeout: Duration.minutes(5),
  run: (task): Effect.Effect<void, TaskFailed | TaskPostponed | QueryFailed, Needs> =>
    tidying(task),
  onGivenUp: ({ tenantId, subject }) =>
    Effect.gen(function* () {
      const edition = yield* editionOf(tenantId, subject)
      if (edition?.tidying !== 'working') return
      yield* changeEdition(tenantId, subject, { tidying: 'failed' })
    }),
}
