import { Clock, Effect, Exit } from 'effect'
import {
  adviceChanged,
  AssessmentClaims,
  BasisCatalog,
  BasisFinders,
  type BasisText,
  type ClaimAtHand,
  type PromptWords,
  promptWords,
} from '@qualy/plugin-assessment/plugin'
import { transaction, type Orm, type QueryFailed } from '@qualy/plugin-database/server'
import { Documents } from '@qualy/plugin-documents/server'
import { Llm, LlmFeatures } from '@qualy/plugin-llm/server'
import { Storage } from '@qualy/plugin-storage/server'
import {
  type Task,
  TaskFailed,
  type TaskHandler,
  type TaskPostponed,
} from '@qualy/plugin-tasks/server'
import { CHECK, type StepId } from '../ability.ts'
import { type Finding, NOTHING_YET, type Part } from '../finding.ts'
import { type AskError, type Asking, askingOf, LOOK_TAKES, LookOver } from './asking.ts'
import { addToFinding, beginCheck, type CheckRow, endCheck, setAside, standingCheck } from './db.ts'
import { heldBeside } from './beside/held.ts'
import { type Digests, digestsOf, sameDigests } from './digests.ts'
import { answersFound, conditionsFound, settingOf, valuesFound } from './judging.ts'
import { wordsToLookUp } from './looked-up.ts'
import { type Held, materialOf } from './material.ts'
import { agreedNow, comparedWith, openFor } from './standing.ts'

// One claim held against its material, from beginning to end.
//
// Begun again it goes on where it stopped: pages that were read are not read
// again, and a part that was answered is not asked again. Every part is
// written down as it comes, so whoever has the claim open sees it grow. And
// it is written down only while it still speaks for the claim: consent taken
// back, new material or a closed ability set the look aside, and nothing
// finds its way into one that was.

interface Grounds {
  readonly claim: ClaimAtHand
  readonly basis: readonly BasisText[]
  readonly digests: Digests
}

/**
 * The look this one is: the one begun already where a try before this ended
 * halfway, or a new one that takes the place of whatever stood. What still
 * holds of that is taken over, and stays to be seen until it is answered anew.
 */
const begun = Effect.fnUntraced(function* (
  { claim, basis, digests }: Grounds,
  standing: CheckRow | null,
) {
  const { tenantId, batchId, entryId, instanceId } = claim
  if (standing?.state === 'working' && sameDigests(standing, digests)) {
    return { id: standing.id, finding: standing.finding }
  }
  const same =
    standing !== null && standing.state === 'ready' && standing.material === digests.material
  const answered: readonly Part[] = !same
    ? []
    : [
        ...(standing.basis === digests.basis ? (['values', 'conditions'] as const) : []),
        ...(standing.words === digests.words ? (['answers'] as const) : []),
        ...(standing.beside === digests.beside ? (['repeats'] as const) : []),
      ]
  const finding: Finding = !same
    ? NOTHING_YET
    : {
        ...standing.finding,
        done: standing.finding.done.filter((part) => answered.includes(part)),
        // what was taken out since is no condition any more
        conditions: standing.finding.conditions.filter(({ basisId, version }) =>
          basis.some((one) => one.id === basisId && one.version === version),
        ),
        answers: standing.finding.answers.filter(({ wordId }) =>
          claim.said.some(({ id }) => id === wordId),
        ),
      }
  return yield* transaction(
    Effect.gen(function* () {
      const startedAt = new Date(yield* Clock.currentTimeMillis)
      yield* setAside({ tenantId, instanceId }, startedAt)
      const id = yield* beginCheck({
        tenantId,
        batchId,
        entryId,
        instanceId,
        subjectUserId: claim.subject.userId,
        ...digests,
        finding,
        startedAt,
      })
      yield* adviceChanged(tenantId, batchId)
      return { id, finding }
    }),
  )
})

type Add = (
  found: Partial<Omit<Finding, 'done'>>,
  part: Part | null,
) => Effect.Effect<void, AskError, Orm>

/** the questions there are to the material itself, those that are not answered yet */
const questioned = Effect.fnUntraced(function* (input: {
  readonly claim: ClaimAtHand
  readonly basis: readonly BasisText[]
  readonly seen: readonly Held[]
  readonly words: PromptWords
  readonly ask: Asking
  readonly documents: Documents['Service']
  readonly finders: BasisFinders['Service']
  readonly todo: (part: Part) => boolean
  readonly add: Add
}) {
  const { claim, basis, seen, words, ask, documents, finders, todo, add } = input
  const { tenantId, batchId, itemId } = claim
  // only what is on the material can say which row of a list is meant, so
  // the lists are looked into once it has been read
  const entries = basis.some(({ kind }) => kind === 'list')
    ? yield* finders.near(
        tenantId,
        batchId,
        itemId,
        wordsToLookUp(
          claim,
          seen.map(({ sheet }) => sheet),
        ),
      )
    : []
  const setting = yield* settingOf({
    claim,
    basis: [...basis, ...entries],
    held: seen,
    documents,
    words,
    ask,
  })
  return [
    ...(todo('values')
      ? [Effect.flatMap(valuesFound(setting), (found) => add(found, 'values'))]
      : []),
    ...(todo('conditions')
      ? [
          Effect.flatMap(
            conditionsFound(setting).pipe(
              Effect.catchTag('Unanswerable', () =>
                Effect.succeed({ conditions: [], notices: [] }),
              ),
            ),
            (found) => add(found, 'conditions'),
          ),
        ]
      : []),
    ...(todo('answers')
      ? [
          claim.said.length === 0
            ? add({ answers: [] }, 'answers')
            : Effect.flatMap(
                answersFound(setting).pipe(
                  Effect.catchTag('Unanswerable', () => Effect.succeed({ answers: [] })),
                ),
                (found) => add(found, 'answers'),
              ),
        ]
      : []),
  ]
})

const looking = Effect.fn('Check.look')(function* (task: Task) {
  const { tenantId, subject: instanceId } = task
  const claims = yield* AssessmentClaims
  const catalog = yield* BasisCatalog
  const finders = yield* BasisFinders
  const features = yield* LlmFeatures
  const llm = yield* Llm
  const storage = yield* Storage
  const documents = yield* Documents

  const claim = yield* claims.atHand(tenantId, instanceId)
  if (claim === null || !claim.open) return
  const { batchId, itemId, subject } = claim
  const agreedTo = (step?: StepId) =>
    agreedNow(features.needed(CHECK, step), tenantId, batchId, subject.userId)
  if (!(yield* openFor(tenantId)) || !(yield* agreedTo())) return

  // what else they handed in, where the round is to know of that and they agreed to it
  const rounds = yield* comparedWith(tenantId, batchId, subject.userId)
  const beside = rounds === null ? null : yield* claims.beside(claim, rounds)
  if (claim.files.length === 0 && !beside?.length) return

  const basis = yield* catalog.of(tenantId, batchId, itemId)
  const digests = digestsOf(claim, basis, beside)
  const standing = yield* standingCheck(tenantId, instanceId)
  if (standing?.state === 'ready' && sameDigests(standing, digests)) return
  const { id: checkId, finding } = yield* begun({ claim, basis, digests }, standing)

  /** written down, if the look still speaks for the claim and the task is still ours */
  const write = Effect.fnUntraced(function* (
    found: Partial<Omit<Finding, 'done'>>,
    part: Part | null,
  ) {
    const kept = (yield* task.held) && (yield* addToFinding(tenantId, checkId, found, part))
    if (!kept) return yield* new LookOver({ reason: 'set-aside' })
  })
  /** one more part, told to whoever has the claim open */
  const add = (found: Partial<Omit<Finding, 'done'>>, part: Part | null) =>
    transaction(Effect.andThen(write(found, part), adviceChanged(tenantId, batchId)))

  const ask = askingOf(llm, {
    tenantId,
    checkId,
    spare: task.attempt > 1,
    waitedFor: false,
    basis: (step) => agreedTo(step).pipe(Effect.orDie),
  })
  const words = yield* promptWords(tenantId)
  const { held, unread } = yield* materialOf({
    ...claim,
    storage,
    documents,
    ask,
    // page by page, and nobody is woken for one: who waits for it looks again
    onRead: (read, of) => transaction(write({ reading: { read, of } }, null)),
  })
  const seen = held.filter(({ sheet }) => sheet.clear !== 'none')
  yield* add({ unread }, null)

  const todo = (part: Part) => !finding.done.includes(part)
  const parts = [
    ...(seen.length === 0
      ? [
          add(
            {
              fields: [],
              conditions: [],
              answers: [],
              notices: [],
              values: [],
              note: unread.length < claim.files.length ? { _tag: 'blank' } : null,
            },
            'values',
          ),
        ]
      : yield* questioned({ claim, basis, seen, words, ask, documents, finders, todo, add })),
    ...(todo('repeats')
      ? [
          beside === null
            ? add({ repeats: [], compared: null }, 'repeats')
            : Effect.flatMap(
                heldBeside({
                  claim,
                  sheets: seen.map(({ sheet }) => sheet),
                  beside,
                  storage,
                  documents,
                  words,
                  ask,
                }),
                ({ repeats }) => add({ repeats, compared: beside.length }, 'repeats'),
              ),
        ]
      : []),
  ]
  // one that fails does not stop the others: what they find is found, and
  // the next try asks for the rest alone
  const exits = yield* Effect.forEach(parts, Effect.exit, { concurrency: 'unbounded' })
  for (const exit of exits) if (Exit.isFailure(exit)) return yield* exit

  yield* transaction(
    Effect.gen(function* () {
      if (!(yield* task.held) || !(yield* agreedTo())) return
      const finishedAt = new Date(yield* Clock.currentTimeMillis)
      yield* endCheck(tenantId, { checkId }, { state: 'ready', reason: null, finishedAt })
      yield* adviceChanged(tenantId, batchId)
    }),
  )
})

type Needs =
  | AssessmentClaims
  | BasisCatalog
  | BasisFinders
  | LlmFeatures
  | Llm
  | Storage
  | Documents
  | Orm

export const LOOK = 'assessment.check'

export const lookHandler: TaskHandler<Needs> = {
  kind: LOOK,
  // the gateway holds back what goes out; this only keeps files from piling up in memory
  concurrency: 4,
  timeout: LOOK_TAKES,
  run: (task): Effect.Effect<void, TaskFailed | TaskPostponed | QueryFailed, Needs> =>
    looking(task).pipe(
      Effect.catchTags({
        LookOver: () => Effect.void,
        // the values are what a look is for
        Unanswerable: ({ reason }) => Effect.fail(new TaskFailed({ reason, final: true })),
      }),
    ),
  onGivenUp: ({ tenantId, subject }, reason) =>
    Effect.gen(function* () {
      const finishedAt = new Date(yield* Clock.currentTimeMillis)
      const ended = yield* endCheck(
        tenantId,
        { instanceId: subject },
        { state: 'failed', reason: reason.slice(0, 63), finishedAt },
      )
      if (ended) yield* adviceChanged(tenantId, ended.batchId)
    }),
}
