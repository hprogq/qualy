import { Effect, Schema as S } from 'effect'
import { boundedText, trimmedName, uuidInput } from '@qualy/api-kit/schema'
import { Regulations } from '@qualy/plugin-assessment-basis/plugin'
import {
  AssessmentItemCandidates,
  AssessmentReading,
  AssessmentRoundMaking,
  planFingerprintOf,
  type PlanPhase,
} from '@qualy/plugin-assessment/plugin'
import { assessmentTerms } from '@qualy/plugin-assessment/terms'
import { Assistant, MOVED, refused, type ResultCard } from '@qualy/plugin-assistant/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { BATCH } from '../items.ts'
import { asks } from './asks.ts'

// What the assistant can do for a round that is being set up: make a draft of
// one, lay out its stages, and say what it still lacks.
//
// When a stage begins is not for it to settle. The first time a stage is
// given a time the round starts running and people are let in, so that is
// done on the page of the stages, by whoever runs the round.

const m = messageRefs<typeof M>(import.meta.url)

export const setup = Assistant.capability({
  code: 'assessment.setup',
  name: text(m.cap_setup),
  icon: 'list-plus',
  permission: 'assessment.batch.manage',
  purpose: { id: 'assessment.setup.rounds', label: text(m.cap_setupPurpose) },
  data: [{ id: 'assistant.setup', label: text(m.cap_setupData), class: 'tenant_content' }],
  objects: [],
  operations: {
    create: {
      label: text(m.op_createBatch),
      undo: text(m.op_createBatchUndo),
      reach: 'shared',
      affects: text(m.op_createBatchAffects),
    },
    stages: {
      label: text(m.op_planStages),
      undo: text(m.op_planStagesUndo),
      reach: 'shared',
      affects: text(m.op_planStagesAffects),
    },
  },
  guide: `A batch is one round of an assessment. It is made as a draft, with a name, the period its materials have to be dated in, and the people who take part, taken from units and by kind. Nobody is shown a draft, and nothing in it holds for anybody.

To set one up from a written regulation, or from a file of it, go step by step and submit one step at a time:
1. Find out what the person has not told and the text does not say: the name, the period, the units and the kinds of people. Read the choices first, and ask for all that is open at once.
2. Create the batch.
3. Plan its stages from what the text says of them. Where it says nothing, take the usual ones: filing, reviewing, appeals. Leave their times alone: the batch starts running the moment a first time is saved, and not when that time comes, so the person sets them last, on the page of its stages. Name the dates the text has, for them to enter there.
4. Its score groups and items are the business of the ability for items, and a formula they need that of the one for formulas: go on with those where they are there.
5. Check what is missing.
Name the next step in "remaining", so that you go on with it once the person has decided. A step they decline or do themselves is done with: go on from what is there.
When the text is a file of this conversation and the person keeps regulations, mention once that it can be brought into the library as well. The items can then go by its clauses. Do not wait for that.

A batch is found by its name with the ability that answers about batches, when the person is not on its page and nothing so far told its id.
Asked whether a batch is ready, or what is still missing, check it and answer from that alone: what is missing first, each with where to see to it, then what is worth a look. Call it ready only when nothing is missing. That a batch is in order does not say that its items agree with the rules; offer to go through them when the person wants to know that.
Publishing items, setting times and starting a batch are done on their pages.`,
  terms: assessmentTerms,
  offers: text(m.cap_setupOffers),
  after: { stages: [asks.readiness] },
})

const UNITS_TOLD = 100
const Choice = S.Struct({ id: S.String, name: S.String })
const choices = setup.read({
  name: 'batch_choices',
  description:
    'The units this person can make a batch for, from the top down, and the kinds of people who can take part in one. A unit brings in everybody below it. With a query, only the units whose names have it.',
  parameters: { query: S.optional(boundedText(100)) },
  result: S.Struct({
    units: S.Array(S.Struct({ ...Choice.fields, under: S.optional(S.String) })),
    /** how many units there are in all, where these are the first */
    totalUnits: S.Int,
    kinds: S.Array(Choice),
  }),
  say: () => ({ doing: text(m.step_readingChoices), label: text(m.step_readChoices) }),
  forming: () => ({ doing: text(m.step_readingChoices) }),
})

const day = S.String.check(
  S.isPattern(/^\d{4}-\d{2}-\d{2}$/),
  S.makeFilter((value: string) => !Number.isNaN(Date.parse(value)) || 'is no day'),
)
const ids = (most: number) =>
  S.Array(uuidInput).check(S.isMinLength(1), S.isMaxLength(most), S.isUnique())
const create = setup.operation('create', {
  name: 'create_batch',
  description:
    'Submit a new draft batch with the people who take part in it. Of units that lie in one another name only the upper one.',
  parameters: {
    name: trimmedName(255),
    from: day.annotate({ description: 'The first day materials may be dated.' }),
    to: day.annotate({ description: 'The last day, which still counts.' }),
    unitIds: ids(200),
    kindIds: ids(50),
  },
  result: S.Struct({ batchId: S.String, participants: S.Int }),
  object: BATCH,
  card: S.Struct({
    from: S.String,
    to: S.String,
    units: S.Array(S.String),
    kinds: S.Array(S.String),
  }),
  facts: ({ from, to, units, kinds }) => [
    { label: text(m.fact_period), value: text(m.fact_fromTo, { from, to }) },
    { label: text(m.fact_units), value: namesIn(units) },
    { label: text(m.fact_kinds), value: namesIn(kinds) },
  ],
  say: ({ name }, outcome) => ({
    doing: text(m.step_creatingBatch),
    label: text(m.op_createBatch),
    object: { name },
    outcome:
      outcome?.kind === 'done'
        ? text(m.step_participants, { count: outcome.result.participants })
        : undefined,
  }),
  forming: ({ name }) => ({
    doing: text(m.step_creatingBatch),
    object: name ? { name } : undefined,
  }),
})
/** several names in one line of a card */
const NAMED = 6
const namesIn = (names: readonly string[]) =>
  names.length > NAMED
    ? text(m.fact_namesAndMore, {
        names: names.slice(0, NAMED).join('、'),
        count: names.length,
      })
    : names.join('、')

/** what a stage can open, in words a model has for it, each with the codes of the gate */
const OPENS = {
  filing: [
    'assessment.entry.create',
    'assessment.entry.edit',
    'assessment.entry.submit',
    'assessment.entry.withdraw',
    'assessment.entry.abandon',
  ],
  recording: ['assessment.entry.record'],
  reviewing: ['assessment.review.process', 'assessment.review.escalate'],
  appealing: ['assessment.entry.appeal'],
  rechecking: ['assessment.review.reopen'],
} as const
type Opens = keyof typeof OPENS
const OPENED = Object.keys(OPENS) as readonly Opens[]
/** the one act that makes the word true of a stage */
const TELLING: Readonly<Record<Opens, string>> = {
  filing: 'assessment.entry.submit',
  recording: 'assessment.entry.record',
  reviewing: 'assessment.review.process',
  appealing: 'assessment.entry.appeal',
  rechecking: 'assessment.review.reopen',
}
const opensOf = ({ permissionProfile }: Pick<PlanPhase, 'permissionProfile'>) =>
  OPENED.filter((word) => permissionProfile.includes(TELLING[word]))

/** where each word stands among those that are said, so that a message can put its marks between them */
const wordsIn = (opens: readonly Opens[]) => {
  const said = OPENED.filter((word) => opens.includes(word))
  const at = (word: Opens) =>
    !said.includes(word) ? 'no' : said[0] === word ? 'first' : ('more' as const)
  return {
    any: said.length === 0 ? 'no' : 'yes',
    filing: at('filing'),
    recording: at('recording'),
    reviewing: at('reviewing'),
    appealing: at('appealing'),
    rechecking: at('rechecking'),
  }
}

const STAGES_MOST = 20
const StageCard = S.Struct({ name: S.String, opens: S.Array(S.Literals(OPENED)) })
const stages = setup.operation('stages', {
  name: 'plan_stages',
  description:
    'Submit the stages of a draft batch, all of them in their order, each with what it opens. It takes the place of the stages there are. It sets no times.',
  parameters: {
    batchId: uuidInput,
    stages: S.Array(
      S.Struct({
        name: trimmedName(100),
        opens: S.Array(S.Literals(OPENED)).check(S.isUnique()).annotate({
          description:
            'filing: participants file and hand in. recording: staff record items. reviewing: reviewers decide. appealing: participants contest. rechecking: staff reopen what was decided. Empty for a stage that only announces.',
        }),
        description: S.optional(boundedText(500)),
      }),
    ).check(S.isMinLength(1), S.isMaxLength(STAGES_MOST)),
  },
  result: S.Struct({ stages: S.Int }),
  object: BATCH,
  card: S.Struct({ stages: S.Array(StageCard), gone: S.Array(S.String) }),
  facts: ({ stages: planned, gone }) => [
    ...planned.map(({ name, opens }, at) => ({
      label: text(m.fact_stage, { at: at + 1, name }),
      value: text(m.fact_opens, wordsIn(opens)),
    })),
    ...(gone.length ? [{ label: text(m.fact_stagesGone), value: namesIn(gone) }] : []),
  ],
  say: ({ batchId, stages: planned }, outcome) => ({
    doing: text(m.step_planningStages),
    label: text(m.op_planStages),
    object: { id: batchId },
    outcome: outcome?.kind === 'done' ? text(m.step_stages, { count: planned.length }) : undefined,
  }),
  forming: ({ stages: planned }) => ({
    doing: text(m.step_planningStages),
    names: (planned ?? []).slice(0, -1).flatMap((one) => one?.name ?? []),
  }),
})

const CHECKED = [
  'people',
  'items',
  'unpublished-items',
  'clauses-changed',
  'stages',
  'no-filing-stage',
  'no-reviewing-after-filing',
  'no-times',
  'nobody-reviews',
  'nobody-reviews-appeals',
  'permissions-to-accept',
] as const
type Checked = (typeof CHECKED)[number]
const check = setup.read({
  name: 'check_batch',
  description:
    'Look a batch over before it starts: whether it has people, published items, stages that lead somewhere, times, and reviewers for everybody. "missing" keeps it from working, "look" is worth a look.',
  parameters: { batchId: uuidInput },
  result: S.Struct({
    batchId: S.String,
    batch: S.String,
    state: S.Literals(['preparing', 'running', 'archived']),
    ready: S.Boolean,
    checks: S.Array(
      S.Struct({
        check: S.Literals(CHECKED),
        stands: S.Literals(['fine', 'missing', 'look']),
        count: S.optional(S.Int),
      }),
    ),
  }),
  object: BATCH,
  say: ({ batchId }, outcome) => {
    const open =
      outcome?.kind === 'done'
        ? outcome.result.checks.filter(({ stands }) => stands !== 'fine').length
        : 0
    return {
      doing: text(m.step_checkingBatch),
      label: text(m.step_checkBatch),
      object: {
        id: batchId.toLowerCase(),
        name: outcome?.kind === 'done' ? outcome.result.batch : undefined,
      },
      outcome:
        outcome?.kind !== 'done'
          ? undefined
          : open === 0
            ? text(m.step_allInOrder)
            : text(m.step_toSeeTo, { count: open }),
    }
  },
  forming: () => ({ doing: text(m.step_checkingBatch) }),
  card: ({ batchId, batch, checks }): ResultCard => ({
    title: text(m.card_readiness),
    note: batch,
    blocks: [
      {
        kind: 'things',
        items: checks.map(({ check: one, stands, count }) => ({
          name: text(CHECK_SAID[one]),
          end:
            count !== undefined && COUNTED[one]
              ? text(COUNTED[one], { count })
              : stands === 'fine'
                ? text(m.check_fine)
                : undefined,
          due: stands === 'missing',
        })),
        total: checks.length,
      },
    ],
    page: { id: 'assessment/batch', object: { type: BATCH, id: batchId } },
  }),
})
const CHECK_SAID = {
  people: m.check_people,
  items: m.check_items,
  'unpublished-items': m.check_unpublished,
  'clauses-changed': m.check_clauses,
  stages: m.check_stages,
  'no-filing-stage': m.check_noFiling,
  'no-reviewing-after-filing': m.check_noReviewing,
  'no-times': m.check_noTimes,
  'nobody-reviews': m.check_noReviewer,
  'nobody-reviews-appeals': m.check_noAppealReviewer,
  'permissions-to-accept': m.check_permissions,
} as const satisfies Record<Checked, unknown>
const COUNTED: Partial<Record<Checked, (typeof m)['card_peopleCount' | 'card_things']>> = {
  people: m.card_peopleCount,
  items: m.card_things,
  'unpublished-items': m.card_things,
  'clauses-changed': m.card_things,
  stages: m.card_things,
  'nobody-reviews': m.card_peopleCount,
  'nobody-reviews-appeals': m.card_peopleCount,
  'permissions-to-accept': m.card_things,
}

/** the day after the last one that counts, which is where the period ends */
const dayAfter = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

type Making = AssessmentRoundMaking['Service']
type Failed<K extends keyof Making> = Effect.Error<ReturnType<Making[K]>>
const refusalOf = (failure: Failed<keyof Making>) => {
  switch (failure._tag) {
    case 'ACCESS_DENIED':
      return refused('forbidden')
    case 'ASSESSMENT_BATCH_NOT_FOUND':
      return refused('no-such-batch')
    case 'ASSESSMENT_BATCH_READ_ONLY':
      return refused('archived')
    case 'ASSESSMENT_BATCH_REFERENCE_INVALID':
      return refused(failure.reference)
    case 'ASSESSMENT_PLAN_INVALID':
      return failure.refusals.some(({ reason }) => reason === 'plan-changed')
        ? refused(MOVED)
        : refused('not-accepted', { details: failure.refusals })
    default:
      return refused('not-accepted')
  }
}

export const setupTools = Assistant.tools(
  setup,
  { choices, create, stages, check },
  Effect.gen(function* () {
    const making = yield* AssessmentRoundMaking
    const candidates = yield* AssessmentItemCandidates
    const reading = yield* AssessmentReading
    const regulations = yield* Regulations

    const choicesOf = Effect.fn('Setup.choices')(function* ({ tenantId, ...as }: Principal) {
      const principal = { tenantId, ...as }
      const { nodes } = yield* making
        .scopeOptions(tenantId, principal)
        .pipe(Effect.mapError(refusalOf))
      const kinds = yield* making
        .userTypeOptions(tenantId, principal)
        .pipe(Effect.mapError(refusalOf))
      const names = new Map(nodes.map(({ id, name }) => [id, name]))
      return {
        units: nodes.map(({ id, name, parentId }) => ({
          id,
          name,
          under: parentId === null ? undefined : names.get(parentId),
        })),
        kinds: kinds.map(({ id, name }) => ({ id, name })),
      }
    })
    /** a round this person runs, as it is being set up */
    const roundOf = Effect.fn('Setup.round')(function* (batchId: string, as: Principal) {
      const frame = yield* candidates
        .frame(as.tenantId, batchId.toLowerCase(), as)
        .pipe(
          Effect.mapError(({ _tag }) =>
            refused(_tag === 'ACCESS_DENIED' ? 'forbidden' : 'no-such-batch'),
          ),
        )
      if (!frame.manageable) return yield* refused('forbidden')
      const plan = yield* making
        .getPlan(as.tenantId, frame.batch.id, as)
        .pipe(Effect.mapError(refusalOf))
      return { ...frame, plan }
    })

    return {
      choices: ({ query }, { principal }) =>
        choicesOf(principal).pipe(
          Effect.map(({ units, kinds }) => {
            const wanted = query
              ? units.filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase()))
              : units
            return {
              units: wanted
                .slice(0, UNITS_TOLD)
                .map(({ id, name, under }) => ({ id, name, ...(under ? { under } : {}) })),
              totalUnits: wanted.length,
              kinds,
            }
          }),
        ),

      create: {
        prepare: Effect.fn('Setup.create')(function* (
          { name, from, to, unitIds, kindIds },
          { principal },
        ) {
          const { units, kinds } = yield* choicesOf(principal)
          const among = (all: readonly { id: string; name: string }[], wanted: readonly string[]) =>
            wanted.map((id) => all.find((one) => one.id === id.toLowerCase()))
          const [chosen, kind] = [among(units, unitIds), among(kinds, kindIds)]
          if (chosen.includes(undefined)) return yield* refused('no-such-unit')
          if (kind.includes(undefined)) return yield* refused('no-such-kind')
          if (from > to) return yield* refused('period-ends-before-it-begins')
          const input = {
            name,
            materialRange: { start: from, end: dayAfter(to) },
            import: {
              orgNodeIds: chosen.map((one) => one!.id),
              userTypeIds: kind.map((one) => one!.id),
            },
          }
          return {
            object: { name },
            card: {
              from,
              to,
              units: chosen.map((one) => one!.name),
              kinds: kind.map((one) => one!.name),
            },
            commit: making.createBatch(principal.tenantId, input, principal).pipe(
              Effect.mapError(refusalOf),
              Effect.map(({ id, participantCount }) => ({
                object: { id, name },
                result: { batchId: id, participants: participantCount },
              })),
            ),
          }
        }),
      },

      stages: {
        prepare: Effect.fn('Setup.stages')(function* ({ batchId, stages: planned }, { principal }) {
          const { batch, plan } = yield* roundOf(batchId, principal)
          // once it runs, a stage is changed where what that does to people shows
          if (batch.status !== 'draft') return yield* refused('on-its-page')
          const names = planned.map(({ name }) => name)
          if (new Set(names).size < names.length) return yield* refused('names-twice')
          // one of the same name stays what it is, with whatever was narrowed about it
          const kept = new Map(plan.map((one) => [one.displayName, one]))
          const taken = new Set(plan.map(({ phaseKey }) => phaseKey))
          const fresh = () => {
            let at = taken.size + 1
            while (taken.has(`stage-${String(at)}`)) at++
            taken.add(`stage-${String(at)}`)
            return `stage-${String(at)}`
          }
          const specs = planned.map(({ name, opens, description }) => {
            const was = kept.get(name)
            // what it opens besides is no word of these, and stays
            const besides = (was?.permissionProfile ?? []).filter(
              (code) => !OPENED.some((word) => (OPENS[word] as readonly string[]).includes(code)),
            )
            return {
              ...(was ? { id: was.id } : {}),
              phaseKey: was?.phaseKey ?? fresh(),
              displayName: name,
              description: description ?? was?.description ?? '',
              entryNote: was?.entryNote ?? '',
              permissionProfile: [...opens.flatMap((word) => OPENS[word]), ...besides],
            }
          })
          const same =
            plan.length === planned.length &&
            planned.every(({ name, opens, description }, at) => {
              const was = plan[at]!
              return (
                was.displayName === name &&
                (description ?? was.description) === was.description &&
                opensOf(was).join() === OPENED.filter((word) => opens.includes(word)).join()
              )
            })
          if (same) return 'unchanged'
          return {
            object: { id: batch.id, name: batch.name },
            card: {
              stages: planned.map(({ name, opens }) => ({
                name,
                opens: OPENED.filter((word) => opens.includes(word)),
              })),
              gone: plan
                .filter(({ displayName }) => !names.includes(displayName))
                .map(({ displayName }) => displayName),
            },
            commit: making
              .replacePlan(
                principal.tenantId,
                batch.id,
                { specs, expectedFingerprint: planFingerprintOf(plan) },
                principal,
              )
              .pipe(
                Effect.mapError(refusalOf),
                Effect.map(({ phases }) => ({
                  object: { id: batch.id, name: batch.name },
                  result: { stages: phases.length },
                })),
              ),
          }
        }),
      },

      check: Effect.fn('Setup.check')(function* ({ batchId }, { principal, locale }) {
        const { batch, items, plan } = yield* roundOf(batchId, principal)
        const { tenantId } = principal
        const detail = yield* reading
          .getBatch(tenantId, batch.id, principal)
          .pipe(Effect.mapError(() => refused('no-such-batch')))
        const owed = yield* reading.getOwed(tenantId, batch.id, principal)
        const published = items.filter(({ status }) => status === 'active')
        const unpublished = items.filter(({ status }) => status === 'draft').length
        const moved = yield* Effect.forEach(
          [...published, ...items.filter(({ status }) => status === 'draft')],
          ({ id }) =>
            regulations.ofQuestion(principal, id, locale).pipe(
              Effect.orElseSucceed(() => []),
              Effect.map((clauses) => clauses.some(({ since }) => since !== undefined)),
            ),
          { concurrency: 4 },
        )
        const clauses = moved.filter(Boolean).length
        const opens = plan.map(opensOf)
        const files = opens.findLastIndex((words) => words.includes('filing'))
        const reviews = opens.findLastIndex((words) => words.includes('reviewing'))
        // what only staff record needs nobody to file it
        const isFiled = published.some(
          ({ currentRevision }) => currentRevision?.entryChannels.includes('participant') ?? false,
        )
        const count = (many: number, one: Checked, stands: 'missing' | 'look') =>
          many === 0 ? [] : [{ check: one, stands, count: many } as const]
        const lacks = (so: boolean, one: Checked) =>
          so ? [{ check: one, stands: 'missing' } as const] : []
        const there = (many: number, one: Checked) =>
          ({ check: one, stands: many === 0 ? 'missing' : 'fine', count: many }) as const
        const checks = [
          there(detail.participantCount, 'people'),
          there(published.length, 'items'),
          ...count(unpublished, 'unpublished-items', 'look'),
          ...count(clauses, 'clauses-changed', 'look'),
          there(plan.length, 'stages'),
          ...lacks(plan.length > 0 && isFiled && files < 0, 'no-filing-stage'),
          ...lacks(files >= 0 && reviews < files, 'no-reviewing-after-filing'),
          ...lacks(
            plan.length > 0 &&
              plan.every(
                ({ plannedEntryAt, actualEntryAt }) =>
                  plannedEntryAt === null && actualEntryAt === null,
              ),
            'no-times',
          ),
          ...count(owed?.cannotSubmit ?? 0, 'nobody-reviews', 'missing'),
          ...count(owed?.cannotAppeal ?? 0, 'nobody-reviews-appeals', 'look'),
          ...count(owed?.permissions ?? 0, 'permissions-to-accept', 'look'),
        ]
        return {
          batchId: batch.id,
          batch: batch.name,
          state:
            batch.status === 'draft'
              ? ('preparing' as const)
              : batch.status === 'active'
                ? ('running' as const)
                : ('archived' as const),
          ready: checks.every(({ stands }) => stands !== 'missing'),
          checks,
        }
      }),
    }
  }),
)
