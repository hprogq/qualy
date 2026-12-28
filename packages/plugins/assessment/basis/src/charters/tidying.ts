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
import { CharterChanged, type CharterNotFound, type CharterRefused } from '../errors.ts'
import { askingOf } from './asking.ts'
import type { LibraryContext } from './context.ts'
import { addClauses, changeEdition, clausesIn, db, editionOf, type PageRow, pagesOf } from './db.ts'
import type { After } from './editing.ts'
import type { Drafts, Quote } from './shapes.ts'

// Long passages nobody numbered, made into clauses people can refer to: a
// model drafts, somebody says of each what is so, and the passages stay where
// they are, for whoever wants to know where a clause is from.

export const TIDY_UP = 'assessment.charter.tidy'

type Refusal = AccessDenied | CharterNotFound | CharterRefused

/** what is taken of a list of drafts: which, by where it stands on it, and as what */
export interface Taken {
  readonly at: number
  readonly text: string
}

export interface TidyingMethods {
  readonly tidy: (as: Principal, charterId: string) => Effect.Effect<void, Refusal>
  /** nobody wants that, or what became of it */
  readonly leave: (as: Principal, charterId: string) => Effect.Effect<void, Refusal>
  readonly takeDrafts: (
    as: Principal,
    charterId: string,
    revision: number,
    taken: {
      readonly points: readonly Taken[]
      readonly disputes: readonly Taken[]
      readonly open: readonly Taken[]
    },
  ) => Effect.Effect<After, Refusal | CharterChanged>
}

/** the lines of a clause its quoted words stand on; all of them where that cannot be told */
export const linesSaying = (
  words: string,
  lines: readonly { readonly id: string; readonly text: string }[],
): readonly string[] => {
  const tight = (text: string) => text.replace(/\s/gu, '')
  const said = tight(words)
  let whole = ''
  const spans = lines.map(({ id, text }) => {
    const from = whole.length
    whole += tight(text)
    return { id, from, to: whole.length }
  })
  const start = whole.indexOf(said)
  if (start === -1) return lines.map(({ id }) => id)
  return spans
    .filter(({ from, to }) => from < start + said.length && to > start)
    .map(({ id }) => id)
}

export const makeTidying = ({ withDb, by, holdDraft }: LibraryContext): TidyingMethods => ({
  tidy: Effect.fn('Library.tidy')((as, charterId) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          const { edition } = yield* holdDraft(as, charterId)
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
          const { edition } = yield* holdDraft(as, charterId)
          yield* changeEdition(as.tenantId, edition.id, { tidying: 'declined', drafts: null })
        }),
      ),
    ),
  ),

  takeDrafts: Effect.fn('Library.takeDrafts')((as, charterId, revision, taken) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          const { tenantId } = as
          const { edition } = yield* holdDraft(as, charterId)
          const { drafts } = edition
          if (edition.revision !== revision || drafts === null) return yield* new CharterChanged()
          const chosen = chosenOf(drafts, taken)
          if (chosen === null) return yield* new CharterChanged()
          const who = yield* by(as)
          const clauses = new Map(
            (yield* clausesIn(tenantId, edition.id)).map((clause) => [clause.id, clause]),
          )
          const words = wordsOf(yield* pagesOf(tenantId, edition.id))
          yield* db.query((k) =>
            k
              .updateTable('CharterClause')
              .set((eb) => ({ position: eb('position', '+', chosen.length) }))
              .where('tenantId', '=', tenantId)
              .where('editionId', '=', edition.id)
              .execute(),
          )
          // before everything they were drafted from: they are what is referred to
          yield* addClauses(
            tenantId,
            edition.id,
            chosen.map(({ topic, body, from }, position) => ({
              kind: 'clause',
              position,
              depth: 0,
              label: '',
              topic,
              body,
              lines: [
                ...new Set(
                  from.flatMap((quote) =>
                    linesSaying(
                      quote.words,
                      (clauses.get(quote.clauseId)?.lines ?? []).map((id) => ({
                        id,
                        text: words.get(id) ?? '',
                      })),
                    ),
                  ),
                ),
              ],
              origin: 'drafted' as const,
            })),
          )
          const after = yield* changeEdition(
            tenantId,
            edition.id,
            { tidying: 'done', drafts: null },
            who,
          )
          return { revision: after }
        }),
      ),
    ),
  ),
})

const wordsOf = (pages: readonly PageRow[]): ReadonlyMap<string, string> =>
  new Map(pages.flatMap(({ lines }) => lines.map(({ id, text }) => [id, text] as const)))

/** what each that was taken says and rests on, in the order of the list; null where one is not on it */
const chosenOf = (
  drafts: Drafts,
  taken: Parameters<TidyingMethods['takeDrafts']>[3],
):
  | readonly { readonly topic: string; readonly body: string; readonly from: readonly Quote[] }[]
  | null => {
  const each = <T>(
    list: readonly T[],
    some: readonly Taken[],
    make: (one: T) => { readonly topic: string; readonly from: readonly Quote[] },
  ) =>
    some
      .toSorted((a, b) => a.at - b.at)
      .map(({ at, text }) => {
        const one = list[at]
        return one === undefined || text.trim() === '' ? null : { ...make(one), body: text.trim() }
      })
  const all = [
    ...each(drafts.points, taken.points, ({ from }) => ({ topic: '', from })),
    ...each(drafts.disputes, taken.disputes, ({ about, sides }) => ({ topic: about, from: sides })),
    ...each(drafts.open, taken.open, ({ about, from }) => ({ topic: about, from: [from] })),
  ]
  return all.some((one) => one === null) ? null : all.filter((one) => one !== null)
}

const tidying = Effect.fn('Library.tidying')(function* (task: Task) {
  const { tenantId, subject: editionId } = task
  const edition = yield* editionOf(tenantId, editionId)
  if (edition?.state !== 'proofreading' || edition.tidying !== 'working') return
  const passages = (yield* clausesIn(tenantId, editionId)).flatMap(
    ({ id, kind, label, body, origin }) =>
      kind === 'clause' && origin === 'file' && body !== ''
        ? [{ id, text: label === '' ? body : `${label} ${body}` }]
        : [],
  )
  const ask = askingOf(yield* Llm, {
    tenantId,
    subject: editionId,
    spare: task.attempt > 1,
    // somebody pressed for it, and looks at the page
    waitedFor: task.attempt === 1,
  })
  const drafts =
    passages.length === 0
      ? { points: [], disputes: [], open: [] }
      : yield* tidied(ask, passages).pipe(
          Effect.catchTag('Unasked', () => Effect.succeed<Drafts | null>(null)),
        )
  yield* transaction(
    Effect.gen(function* () {
      if (!(yield* task.held)) return
      const now = yield* editionOf(tenantId, editionId, true)
      if (now?.state !== 'proofreading' || now.tidying !== 'working') return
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
