import { Effect, Schema as S } from 'effect'
import { boundedText, uuidInput } from '@qualy/api-kit/schema'
import {
  AssessmentReading,
  HeldBack,
  type KeptRoundCatalog,
  type ScoringRuntimeCatalog,
} from '@qualy/plugin-assessment/plugin'
import { assessmentTerms } from '@qualy/plugin-assessment/terms'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { Assistant, refused, type ResultCard } from '@qualy/plugin-assistant/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { BATCH } from '../items.ts'

// What the assistant can tell of the rounds somebody has to do with: what
// waits for them, how far the reviews are, who stands where and what
// everybody came to.
//
// Every tool asks what a page asks, in the name of whoever is asking, so
// nobody is told here what they are not shown there. Nothing is changed by
// any of it. The claims of somebody who said no to having them read by a model
// are told of without what they say.

const m = messageRefs<typeof M>(import.meta.url)

export const rounds = Assistant.capability({
  code: 'assessment.rounds',
  name: text(m.cap_rounds),
  icon: 'list-checks',
  permission: 'assistant.use',
  purpose: { id: 'assessment.rounds.answers', label: text(m.cap_roundsPurpose) },
  data: [
    { id: 'assistant.rounds', label: text(m.cap_roundsData), class: 'tenant_content' },
    { id: 'assistant.people', label: text(m.cap_roundsPeople), class: 'personal' },
  ],
  objects: [BATCH],
  operations: {},
  guide: `Tell what waits for the person, how far a batch is, who stands where and what the figures come to, out of what these tools return and out of nothing else. Nothing here changes anything: a review is decided, a score corrected and a result published on the pages.
Start from the batch the person is in. Where they are in none and the question is about one, list the batches; take the only one that fits, or the one that runs, and say which it is.
Ask for what the question needs and no more. "What do I have to do" is list_batches, and batch_overview for each that has something waiting. How many tasks they have is what tasksForYou says; how many claims, people or permissions are in one is told with that task. "How is it going" is batch_progress. A name is looked up with find_participants before anything is said about the person.
When it is likely to be over is likelyOver, and where that is not there nobody can tell: make no estimate of your own, not even from the pace.
Times are on the clock of the batch. Points are as an account writes them. What is waiting for a participant is not with a reviewer.
Whether results were published, and what changed since, is not told by these tools and never to be concluded from the name of a stage: the ability about publications knows.
Whether reviewers are missing is told by batch_overview, for how many people, and in which units by batch_progress. That is all there is to find about it: who is to review there is decided on the page of permissions.
A claim with "withheld" belongs to somebody who did not agree to have claims processed by AI: say that what it says cannot be read here, and where it stands.
A figure is a fact, not a verdict. A reviewer whose share of approvals lies far from what is usual is a reason to look and nothing more; say that whenever you name one. Do not rank people unless they ask for it, and never guess why somebody came to what they came to.
Say of a page what it is for, and never what can be found on it from memory.
Where a tool refuses because the person may not see it, say that they do not have the permission, and no more.`,
  terms: assessmentTerms,
  offers: text(m.cap_roundsOffers),
})

export const PAGE = 20
export const batchId = uuidInput.annotate({ description: 'The batch, by its batchId.' })
export const page = S.optional(
  S.Int.check(S.isGreaterThanOrEqualTo(1)).annotate({ description: 'The first page if left out.' }),
)
const places = S.optional(
  S.Int.check(S.isGreaterThanOrEqualTo(1)).annotate({
    description: 'How many get a place, for the line between in and out.',
  }),
)
const share = S.optional(
  S.Finite.check(S.isGreaterThan(0), S.isLessThanOrEqualTo(100)).annotate({
    description: 'The same as a share of the people, in per cent. 20 if neither is given.',
  }),
)
export const paged = { total: S.Int, page: S.Int, pages: S.Int }
export const pagesOf = (total: number, size: number) => Math.max(1, Math.ceil(total / size))
export const maybe = <Name extends string, Value>(name: Name, value: Value | null | undefined) =>
  (value === null || value === undefined || value === '' ? {} : { [name]: value }) as {
    readonly [Key in Name]?: Value
  }

/** a moment on the clock of the round */
export const clock = (zone: string) => {
  const said = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    dateStyle: 'short',
    timeStyle: 'short',
  })
  return (at: number | string | null | undefined): string | undefined =>
    at === null || at === undefined ? undefined : said.format(new Date(at))
}
/** the same as a card writes it */
export const moment = (said: string): Text => {
  const [, month, day, time] = /^\d+-(\d+)-(\d+) (\S+)$/u.exec(said) ?? []
  return text(m.card_moment, { month: Number(month), day: Number(day), time: time ?? '' })
}
const hours = (seconds: number | null | undefined) =>
  seconds === null || seconds === undefined ? undefined : Math.round(seconds / 360) / 10
const points = (hundredths: number) => (Math.round(hundredths) / 100).toFixed(2)
const percent = (part: number | null) => (part === null ? undefined : `${(part * 100).toFixed(1)}%`)
const lineOf = (name: readonly { readonly label: string | null; readonly value: string }[]) =>
  name.map(({ label, value }) => (label === null ? value : `${label}: ${value}`)).join(', ')
const stepName = (step: {
  readonly label: string | null
  readonly roleNames: readonly string[]
  readonly nodeName?: string | null
}) => step.label ?? [step.nodeName, step.roleNames.join('/')].filter(Boolean).join(' ')

/** groups as they are read, each before what is in it: an account is added up the other way round */
const topDown = <Group extends { readonly groupId: string; readonly parentGroupId: string | null }>(
  groups: readonly Group[],
  within: string | null = null,
): readonly Group[] =>
  groups
    .filter(({ parentGroupId }) => parentGroupId === within)
    .flatMap((group) => [group, ...topDown(groups, group.groupId)])

/** the pages say no in their own ways, and a model is told which of two it was */
export const asked = <A, E extends { readonly _tag: string }, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.mapError(effect, ({ _tag }) =>
    refused(
      _tag === 'ACCESS_DENIED'
        ? 'not-permitted'
        : _tag.endsWith('_NOT_FOUND')
          ? 'not-found'
          : 'not-available',
    ),
  )

// ---------------------------------------------------------------------------
// what there is, and what waits
// ---------------------------------------------------------------------------

const list = rounds.read({
  name: 'list_batches',
  description:
    'List the batches the person takes part in, reviews or runs: how each stands, its current stage and until when, and how many tasks wait for them in it. Claims to review count as one task for each step, however many there are. 20 to a page, newest first.',
  parameters: {
    search: S.optional(boundedText(100).annotate({ description: 'Words of its name.' })),
    status: S.optional(S.Literals(['draft', 'running', 'ended'])),
    page,
  },
  result: S.Struct({
    ...paged,
    batches: S.Array(
      S.Struct({
        batchId: S.String,
        name: S.String,
        status: S.Literals(['draft', 'running', 'ended']),
        participants: S.Int,
        stage: S.optional(S.String),
        stageEnds: S.optional(S.String),
        /** tasks that wait for the person who asks: one for each step they review at */
        tasksForYou: S.Int,
        unreadResults: S.Int,
      }),
    ),
  }),
  object: BATCH,
  say: ({ search }, outcome) => ({
    doing: text(m.step_listingBatches),
    label: text(m.step_listBatches),
    by: search,
    outcome:
      outcome?.kind === 'done'
        ? text(m.step_batchesInAll, { count: outcome.result.total })
        : undefined,
  }),
  forming: () => ({ doing: text(m.step_listingBatches) }),
  card: ({ batches, total }): ResultCard | undefined =>
    batches.length === 0
      ? undefined
      : {
          title: text(m.card_batches),
          blocks: [
            {
              kind: 'things',
              items: batches.map(({ batchId, name, status, stage, stageEnds, tasksForYou }) => ({
                name,
                about:
                  status === 'running' && stage
                    ? stageEnds
                      ? text(m.card_stageUntil, { stage, at: moment(stageEnds) })
                      : stage
                    : text(status === 'draft' ? m.card_draft : m.card_ended),
                end: tasksForYou > 0 ? text(m.card_waits, { count: tasksForYou }) : undefined,
                due: tasksForYou > 0,
                object: { type: BATCH, id: batchId },
              })),
              total,
            },
          ],
          page: { id: 'assessment/batches' },
        },
})

const Waiting = S.Struct({
  kind: S.Literals(['more-material-asked', 'returned', 'draft']),
  entryId: S.String,
  item: S.String,
  claim: S.String,
  due: S.optional(S.String),
  says: S.optional(S.String),
})
const read = rounds.read({
  name: 'batch_overview',
  description:
    'Read one batch for the person who asks: its stages with their times, and all that waits for them in it, as a participant, as a reviewer and as whoever runs it. Nothing else waits for them: it is the whole of what list_batches counts.',
  parameters: { batchId },
  result: S.Struct({
    batchId: S.String,
    batch: S.String,
    status: S.Literals(['draft', 'running', 'ended']),
    participants: S.Int,
    stages: S.Array(
      S.Struct({
        name: S.String,
        standing: S.Literals(['over', 'current', 'to-come']),
        begins: S.optional(S.String),
      }),
    ),
    asParticipant: S.optional(S.Struct({ unreadResults: S.Int, waiting: S.Array(Waiting) })),
    asReviewer: S.optional(
      S.Struct({
        toReview: S.Int,
        reviewedToday: S.Int,
        /** claims whose participants have brought what this reviewer had asked for: a task each */
        materialArrived: S.Int,
        steps: S.Array(
          S.Struct({
            step: S.String,
            waiting: S.Int,
            oldestSince: S.optional(S.String),
            items: S.Array(S.Struct({ item: S.String, waiting: S.Int })),
          }),
        ),
      }),
    ),
    /** what only whoever runs the batch can mend; there is none for anybody else */
    asManager: S.optional(
      S.Struct({
        claimsNobodyCanReview: S.Boolean,
        peopleWithNoReviewer: S.Int,
        peopleWithNoReviewerForAppeals: S.Int,
        participantsMovedInOrganization: S.Boolean,
        permissionsToAccept: S.Int,
      }),
    ),
  }),
  object: BATCH,
  say: ({ batchId }, outcome) => ({
    doing: text(m.step_lookingAtBatch),
    label: text(m.step_lookAtBatch),
    object: {
      id: batchId.toLowerCase(),
      name: outcome?.kind === 'done' ? outcome.result.batch : undefined,
    },
  }),
  forming: () => ({ doing: text(m.step_lookingAtBatch) }),
  card: ({ batchId, asParticipant, asReviewer, asManager }): ResultCard | undefined => {
    const within = { type: BATCH, id: batchId }
    const items = [
      ...(asReviewer && asReviewer.toReview > 0
        ? asReviewer.steps.map(({ step, waiting, oldestSince }) => ({
            name: step,
            about: oldestSince
              ? text(m.card_since, { at: moment(oldestSince) })
              : text(m.card_toReview),
            end: text(m.card_claims, { count: waiting }),
            due: true,
          }))
        : []),
      ...(asReviewer && asReviewer.materialArrived > 0
        ? [
            {
              name: text(m.card_answered),
              end: text(m.card_claims, { count: asReviewer.materialArrived }),
              due: true,
            },
          ]
        : []),
      ...(asManager
        ? [
            ...(asManager.claimsNobodyCanReview ? [{ name: text(m.card_owedBlocked) }] : []),
            ...(asManager.peopleWithNoReviewer > 0
              ? [
                  {
                    name: text(m.card_owedSubmit),
                    end: text(m.card_peopleCount, { count: asManager.peopleWithNoReviewer }),
                  },
                ]
              : []),
            ...(asManager.peopleWithNoReviewerForAppeals > 0
              ? [
                  {
                    name: text(m.card_owedAppeal),
                    end: text(m.card_peopleCount, {
                      count: asManager.peopleWithNoReviewerForAppeals,
                    }),
                  },
                ]
              : []),
            ...(asManager.participantsMovedInOrganization
              ? [{ name: text(m.card_owedMoved) }]
              : []),
            ...(asManager.permissionsToAccept > 0
              ? [
                  {
                    name: text(m.card_owedPermissions),
                    end: text(m.card_things, { count: asManager.permissionsToAccept }),
                  },
                ]
              : []),
          ]
        : []),
      ...(asParticipant?.waiting ?? []).map(({ kind, item, claim, due }) => ({
        name: claim || item,
        about: text(
          kind === 'draft'
            ? m.card_taskDraft
            : kind === 'returned'
              ? m.card_taskReturned
              : m.card_taskMaterial,
          { item },
        ),
        end: due ? text(m.card_until, { at: moment(due) }) : undefined,
        due: kind !== 'draft',
      })),
    ]
    return items.length === 0
      ? undefined
      : {
          title: text(m.card_tasks),
          blocks: [{ kind: 'things', items, total: items.length }],
          page: { id: 'assessment/batch', object: within },
        }
  },
})

// ---------------------------------------------------------------------------
// how far it is
// ---------------------------------------------------------------------------

const progress = rounds.read({
  name: 'batch_progress',
  description:
    'How far the reviews of a batch are: claims approved, refused, under review and waiting for their participants, the pace of the last three days and when it is likely to be over, what waits at each step, and the units nobody reviews in.',
  parameters: {
    batchId,
    unitIds: S.optional(
      S.Array(uuidInput).check(S.isMaxLength(20)).annotate({
        description: 'Only the people of these units and below. Ids come from unit_statistics.',
      }),
    ),
  },
  result: S.Struct({
    batchId: S.String,
    batch: S.String,
    asOf: S.String,
    claims: S.optional(
      S.Struct({
        approved: S.Int,
        refused: S.Int,
        underReview: S.Int,
        waitingForParticipant: S.Int,
      }),
    ),
    concludedPerDay: S.optional(S.Number),
    likelyOver: S.optional(S.String),
    reviewingEnds: S.optional(S.String),
    hoursToConclude: S.optional(
      S.Struct({ half: S.Number, nineInTen: S.optional(S.Number) }).annotate({
        description: 'How long it took for half of those already decided, not how long is left.',
      }),
    ),
    steps: S.Array(
      S.Struct({
        stepId: S.String,
        step: S.String,
        waiting: S.Int,
        oldestSince: S.optional(S.String),
        approved: S.Int,
        refused: S.Int,
      }),
    ),
    /** nothing where whoever asks does not run the batch */
    withoutReviewer: S.optional(
      S.Struct({
        people: S.Int,
        units: S.Array(S.Struct({ unit: S.String, people: S.Int })),
        unitsInAll: S.Int,
      }),
    ),
  }),
  object: BATCH,
  say: ({ batchId }, outcome) => ({
    doing: text(m.step_readingProgress),
    label: text(m.step_readProgress),
    object: {
      id: batchId.toLowerCase(),
      name: outcome?.kind === 'done' ? outcome.result.batch : undefined,
    },
  }),
  forming: () => ({ doing: text(m.step_readingProgress) }),
  card: ({
    batchId,
    asOf,
    claims,
    steps,
    concludedPerDay,
    likelyOver,
    reviewingEnds,
    hoursToConclude,
    withoutReviewer,
  }): ResultCard | undefined =>
    claims === undefined
      ? undefined
      : {
          title: text(m.card_progress),
          note: text(m.card_asOf, { at: moment(asOf) }),
          blocks: [
            {
              kind: 'parts',
              items: [
                { label: text(m.card_approved), count: claims.approved, tone: 'done' },
                { label: text(m.card_refused), count: claims.refused, tone: 'going' },
                { label: text(m.card_underReview), count: claims.underReview, tone: 'ahead' },
                {
                  label: text(m.card_forParticipant),
                  count: claims.waitingForParticipant,
                  tone: 'wanting',
                },
              ],
            },
            {
              kind: 'figures',
              items: [
                ...(concludedPerDay === undefined
                  ? []
                  : [
                      {
                        label: text(m.card_pace),
                        value: text(m.card_perDay, { count: concludedPerDay }),
                      },
                    ]),
                ...(likelyOver === undefined
                  ? []
                  : [
                      {
                        label: text(m.card_likelyOver),
                        value: moment(likelyOver),
                        ...(reviewingEnds === undefined
                          ? {}
                          : { note: text(m.card_reviewEnds, { at: moment(reviewingEnds) }) }),
                      },
                    ]),
                ...(hoursToConclude === undefined
                  ? []
                  : [
                      {
                        label: text(m.card_toConclude),
                        value: text(m.card_hours, { count: hoursToConclude.half }),
                      },
                    ]),
                ...(withoutReviewer === undefined || withoutReviewer.unitsInAll === 0
                  ? []
                  : [
                      {
                        label: text(m.card_noReviewer),
                        value: text(m.card_units, { count: withoutReviewer.unitsInAll }),
                      },
                    ]),
              ],
            },
            ...(steps.some(({ waiting }) => waiting > 0)
              ? [
                  {
                    kind: 'things' as const,
                    items: steps
                      .filter(({ waiting }) => waiting > 0)
                      .map(({ step, waiting, oldestSince }) => ({
                        name: step,
                        about: oldestSince
                          ? text(m.card_since, { at: moment(oldestSince) })
                          : undefined,
                        end: text(m.card_claims, { count: waiting }),
                      })),
                  },
                ]
              : []),
          ].filter((block) => block.kind !== 'figures' || block.items.length > 0) as never,
          page: {
            id: 'assessment/batch-statistics',
            within: { type: BATCH, id: batchId },
            view: 'reviews',
          },
        },
})

// ---------------------------------------------------------------------------
// claims and people
// ---------------------------------------------------------------------------

/** how a claim stands, in the words the pages sort it by */
const STANDINGS = {
  'no-reviewer': 'stuck',
  'waiting-for-participant': 'owner',
  'under-review': 'review',
  refused: 'refused',
  approved: 'settled',
  'item-stopped': 'off',
  'given-up': 'gone',
} as const
type Standing = keyof typeof STANDINGS
const SAID = Object.fromEntries(
  Object.entries(STANDINGS).map(([said, kept]) => [kept, said]),
) as Record<(typeof STANDINGS)[Standing], Standing>
const standingWord: Readonly<Record<Standing, Text>> = {
  'no-reviewer': text(m.card_noReviewer),
  'waiting-for-participant': text(m.card_forParticipant),
  'under-review': text(m.card_underReview),
  refused: text(m.card_refused),
  approved: text(m.card_approved),
  'item-stopped': text(m.card_stopped),
  'given-up': text(m.card_givenUp),
}
const Standings = S.Literals(Object.keys(STANDINGS) as [Standing, ...Standing[]])

const claims = rounds.read({
  name: 'find_claims',
  description:
    'Find claims of a batch: by person, item, how they stand, or words in them. Each says whose it is, how it stands, since when it waits and what it counts for. With itemId it also says what was filled in. 20 to a page, those filed last first. Only for somebody who may read the claims of others.',
  parameters: {
    batchId,
    participantIds: S.optional(S.Array(uuidInput).check(S.isMaxLength(20))),
    itemId: S.optional(uuidInput),
    search: S.optional(
      boundedText(100).annotate({ description: 'A name, a number or words of a claim.' }),
    ),
    standings: S.optional(S.Array(Standings).check(S.isMaxLength(7))),
    longestWaitingFirst: S.optional(
      S.Boolean.annotate({
        description:
          'Those a reviewer has had longest come first, by waitingSince; the rest come after them.',
      }),
    ),
    page,
  },
  result: S.Struct({
    batchId: S.String,
    ...paged,
    claims: S.Array(
      S.Struct({
        entryId: S.String,
        item: S.String,
        itemId: S.String,
        participantId: S.String,
        participant: S.String,
        number: S.optional(S.String),
        unit: S.optional(S.String),
        claim: S.optional(S.String),
        fields: S.optional(S.Record(S.String, S.String)),
        filed: S.optional(S.String),
        standing: Standings,
        step: S.optional(S.String),
        waitingSince: S.optional(S.String),
        due: S.optional(S.String),
        points: S.optional(S.String),
        reason: S.optional(S.String),
        withheld: S.optional(S.Literal(true)),
      }),
    ),
  }),
  object: BATCH,
  say: ({ search, batchId }, outcome) => ({
    doing: text(m.step_findingClaims),
    label: text(m.step_findClaims),
    ...(search ? { by: search } : { object: { id: batchId.toLowerCase() } }),
    outcome:
      outcome?.kind === 'done'
        ? text(m.step_claimsInAll, { count: outcome.result.total })
        : undefined,
  }),
  forming: () => ({ doing: text(m.step_findingClaims) }),
  card: ({ batchId, claims, total }): ResultCard | undefined =>
    claims.length === 0
      ? undefined
      : {
          title: text(m.card_claimsTitle),
          blocks: [
            {
              kind: 'things',
              items: claims.map((one) => ({
                name: [one.participant, one.claim ?? one.item].join(' '),
                about: [
                  one.claim === undefined || one.claim === one.item ? undefined : one.item,
                  one.unit,
                ]
                  .filter(Boolean)
                  .join('  '),
                // among many under review, since when says more than that they are
                end:
                  one.points ??
                  (one.standing === 'under-review' && one.waitingSince !== undefined
                    ? text(m.card_waitsFrom, { at: moment(one.waitingSince) })
                    : standingWord[one.standing]),
                due: one.standing === 'no-reviewer',
              })),
              total,
            },
          ],
          page: { id: 'assessment/batch-claims', within: { type: BATCH, id: batchId } },
        },
})

const people = rounds.read({
  name: 'find_participants',
  description:
    'Find participants of a batch by name, number or unit: how many claims each has and how they stand, and their total now. 20 to a page. It never ranks anybody, and has no addresses or telephone numbers; the page of participants has none either. Only for somebody who may see the participants.',
  parameters: {
    batchId,
    search: S.optional(
      boundedText(200).annotate({ description: 'Names or numbers, several set apart by spaces.' }),
    ),
    unitId: S.optional(uuidInput),
    filedNothing: S.optional(
      S.Boolean.annotate({ description: 'Only those without a single claim.' }),
    ),
    page,
  },
  result: S.Struct({
    batchId: S.String,
    ...paged,
    participants: S.Array(
      S.Struct({
        participantId: S.String,
        name: S.String,
        number: S.optional(S.String),
        unit: S.optional(S.String),
        points: S.optional(S.String),
        claims: S.Struct({
          all: S.Int,
          approved: S.Int,
          refused: S.Int,
          underReview: S.Int,
          waitingForParticipant: S.Int,
          withoutReviewer: S.Int,
        }),
        due: S.optional(S.String),
      }),
    ),
  }),
  object: BATCH,
  say: ({ search, batchId }, outcome) => ({
    doing: text(m.step_findingPeople),
    label: text(m.step_findPeople),
    ...(search ? { by: search } : { object: { id: batchId.toLowerCase() } }),
    outcome:
      outcome?.kind === 'done'
        ? text(m.step_peopleInAll, { count: outcome.result.total })
        : undefined,
  }),
  forming: () => ({ doing: text(m.step_findingPeople) }),
  // somebody looked up by name is no list to look at
  card: ({ batchId, participants, total }): ResultCard | undefined =>
    participants.length < 2
      ? undefined
      : {
          title: text(m.card_people),
          blocks: [
            {
              kind: 'table',
              columns: [
                text(m.card_name),
                text(m.card_total),
                text(m.card_filed),
                text(m.card_approved),
                text(m.card_underReview),
              ],
              rows: participants.map(({ name, points, claims }) => [
                name,
                points ?? '',
                claims.all,
                claims.approved,
                claims.underReview,
              ]),
              total,
            },
          ],
          page: { id: 'assessment/batch-results', within: { type: BATCH, id: batchId } },
        },
})

const account = rounds.read({
  name: 'read_account',
  description:
    'Read how the total of one participant comes about: every group with its limit, and every claim with what it counts for or why it does not. Leave participantId out for the person who asks.',
  parameters: { batchId, participantId: S.optional(uuidInput) },
  result: S.Struct({
    batchId: S.String,
    total: S.String,
    groups: S.Array(
      S.Struct({
        group: S.String,
        depth: S.Int,
        points: S.String,
        before: S.optional(S.String),
        limit: S.optional(S.String),
      }),
    ),
    lines: S.Array(
      S.Struct({
        what: S.String,
        points: S.String,
        counts: S.Literals([
          'yes',
          'another-counted',
          'not-approved',
          'item-stopped',
          'limit',
          'given-to-all',
        ]),
      }),
    ),
    linesInAll: S.Int,
    /** the claims themselves are kept back: only the groups are told */
    withheld: S.optional(S.Literal(true)),
  }),
  object: BATCH,
  say: () => ({
    doing: text(m.step_readingAccount),
    label: text(m.step_readAccount),
  }),
  forming: () => ({ doing: text(m.step_readingAccount) }),
  card: ({ total, groups }): ResultCard | undefined => ({
    title: text(m.card_account),
    note: text(m.card_provisional),
    blocks: [
      { kind: 'figures', items: [{ label: text(m.card_total), value: total }] },
      {
        kind: 'table',
        columns: [text(m.card_group), text(m.card_points), text(m.card_limit)],
        rows: groups.map(({ group, depth, points, limit }) => [
          `${'\u2003'.repeat(depth)}${group}`,
          points,
          limit ?? '',
        ]),
      },
    ],
  }),
})

// ---------------------------------------------------------------------------
// the figures
// ---------------------------------------------------------------------------

const scores = rounds.read({
  name: 'score_statistics',
  description:
    'How the totals of a batch lie: mean, median, spread, the line for a number or share of places, how many lie close to it, and what each top group has to do with the differences.',
  parameters: { batchId, places, share },
  result: S.Struct({
    batchId: S.String,
    asOf: S.String,
    people: S.Int,
    notScored: S.Int,
    mean: S.optional(S.String),
    median: S.optional(S.String),
    deviation: S.optional(S.String),
    lowerQuarter: S.optional(S.String),
    upperQuarter: S.optional(S.String),
    places: S.Int,
    line: S.optional(S.String),
    nextBelowLine: S.optional(S.String),
    withinHalfPointOfLine: S.optional(S.Int),
    groups: S.Array(
      S.Struct({
        group: S.String,
        limit: S.optional(S.String),
        mean: S.String,
        reachedLimit: S.optional(S.Int),
        partOfDifferences: S.optional(S.String),
      }),
    ),
  }),
  object: BATCH,
  say: ({ batchId }) => ({
    doing: text(m.step_readingScores),
    label: text(m.step_readScores),
    object: { id: batchId.toLowerCase() },
  }),
  forming: () => ({ doing: text(m.step_readingScores) }),
  card: ({
    batchId,
    asOf,
    mean,
    median,
    deviation,
    places,
    line,
    withinHalfPointOfLine,
    groups,
  }): ResultCard | undefined =>
    mean === undefined || median === undefined
      ? undefined
      : {
          title: text(m.card_scores),
          note: text(m.card_asOf, { at: moment(asOf) }),
          blocks: [
            {
              kind: 'figures',
              items: [
                { label: text(m.card_mean), value: mean },
                { label: text(m.card_median), value: median },
                ...(deviation ? [{ label: text(m.card_deviation), value: deviation }] : []),
                ...(line
                  ? [
                      {
                        label: text(m.card_line),
                        value: line,
                        note: text(m.card_placesOf, { places }),
                      },
                    ]
                  : []),
                ...(withinHalfPointOfLine
                  ? [
                      {
                        label: text(m.card_near),
                        value: text(m.card_peopleCount, { count: withinHalfPointOfLine }),
                      },
                    ]
                  : []),
              ],
            },
            {
              kind: 'table',
              columns: [
                text(m.card_group),
                text(m.card_mean),
                text(m.card_limit),
                text(m.card_part),
              ],
              rows: groups.map(({ group, mean, limit, partOfDifferences }) => [
                group,
                mean,
                limit ?? '',
                partOfDifferences ?? '',
              ]),
            },
          ],
          page: {
            id: 'assessment/batch-statistics',
            within: { type: BATCH, id: batchId },
            view: 'scores',
          },
        },
})

const near = rounds.read({
  name: 'list_near_line',
  description:
    'Who lies close to the line between in and out, the highest first, with the distance to it. 20 to a page.',
  parameters: {
    batchId,
    places,
    share,
    within: S.optional(
      S.Finite.check(S.isGreaterThan(0)).annotate({
        description: 'How far from the line, in points. 0.5 if left out.',
      }),
    ),
    page,
  },
  result: S.Struct({
    batchId: S.String,
    line: S.optional(S.String),
    ...paged,
    people: S.Array(
      S.Struct({
        participantId: S.String,
        name: S.String,
        unit: S.optional(S.String),
        points: S.String,
        above: S.String,
      }),
    ),
  }),
  object: BATCH,
  say: ({ batchId }, outcome) => ({
    doing: text(m.step_readingNear),
    label: text(m.step_readNear),
    object: { id: batchId.toLowerCase() },
    outcome:
      outcome?.kind === 'done'
        ? text(m.step_peopleInAll, { count: outcome.result.total })
        : undefined,
  }),
  forming: () => ({ doing: text(m.step_readingNear) }),
  card: ({ batchId, line, people, total }): ResultCard | undefined =>
    line === undefined || people.length === 0
      ? undefined
      : {
          title: text(m.card_nearTitle),
          note: text(m.card_lineAt, { line }),
          blocks: [
            {
              kind: 'things',
              items: people.map(({ name, unit, points, above }) => ({
                name,
                about: unit,
                end: `${points}  ${above}`,
              })),
              total,
            },
          ],
          page: {
            id: 'assessment/batch-statistics',
            within: { type: BATCH, id: batchId },
            view: 'scores',
          },
        },
})

const units = rounds.read({
  name: 'unit_statistics',
  description:
    'The units of one level beside one another: people, mean, median and how many reach the line. It says which levels there are, and takes the widest if none is named. Also the way to the ids of units. 20 to a page.',
  parameters: {
    batchId,
    levelId: S.optional(uuidInput.annotate({ description: 'One of the levels it returns.' })),
    places,
    share,
    page,
  },
  result: S.Struct({
    batchId: S.String,
    level: S.optional(S.String),
    levels: S.Array(S.Struct({ levelId: S.String, name: S.String, units: S.Int })),
    ...paged,
    units: S.Array(
      S.Struct({
        unitId: S.String,
        unit: S.String,
        people: S.Int,
        mean: S.String,
        median: S.String,
        reachLine: S.optional(S.Int),
      }),
    ),
    partBetweenUnits: S.optional(S.String),
    partByChance: S.optional(S.String),
  }),
  object: BATCH,
  say: ({ batchId }) => ({
    doing: text(m.step_readingUnits),
    label: text(m.step_readUnits),
    object: { id: batchId.toLowerCase() },
  }),
  forming: () => ({ doing: text(m.step_readingUnits) }),
  card: ({ batchId, level, units, total }): ResultCard | undefined =>
    units.length === 0
      ? undefined
      : {
          title: text(m.card_unitsTitle),
          blocks: [
            {
              kind: 'table',
              columns: [
                level ?? text(m.card_unit),
                text(m.card_peopleWord),
                text(m.card_mean),
                text(m.card_reach),
              ],
              rows: units.map(({ unit, people, mean, reachLine }) => [
                unit,
                people,
                mean,
                reachLine ?? '',
              ]),
              total,
            },
          ],
          page: {
            id: 'assessment/batch-statistics',
            within: { type: BATCH, id: batchId },
            view: 'scores',
          },
        },
})

const items = rounds.read({
  name: 'item_statistics',
  description:
    'What each item of a batch comes to: how many got points by it, its mean, how many claims were filed, approved and refused, and how long half of them took.',
  parameters: { batchId },
  result: S.Struct({
    batchId: S.String,
    asOf: S.String,
    people: S.Int,
    items: S.Array(
      S.Struct({
        itemId: S.String,
        item: S.String,
        group: S.optional(S.String),
        peopleWithPoints: S.Int,
        mean: S.optional(S.String),
        filed: S.optional(S.Int),
        approved: S.optional(S.Int),
        refused: S.optional(S.Int),
        hoursForHalf: S.optional(S.Number),
      }),
    ),
  }),
  object: BATCH,
  say: ({ batchId }) => ({
    doing: text(m.step_readingItemFigures),
    label: text(m.step_readItemFigures),
    object: { id: batchId.toLowerCase() },
  }),
  forming: () => ({ doing: text(m.step_readingItemFigures) }),
  card: ({ batchId, asOf, items }): ResultCard | undefined =>
    items.length === 0
      ? undefined
      : {
          title: text(m.card_items),
          note: text(m.card_asOf, { at: moment(asOf) }),
          blocks: [
            {
              kind: 'table',
              columns: [
                text(m.card_item),
                text(m.card_withPoints),
                text(m.card_mean),
                text(m.card_filed),
                text(m.card_approved),
              ],
              rows: items.map(({ item, peopleWithPoints, mean, filed, approved }) => [
                item,
                peopleWithPoints,
                mean ?? '',
                filed ?? '',
                approved ?? '',
              ]),
              total: items.length,
            },
          ],
          page: {
            id: 'assessment/batch-statistics',
            within: { type: BATCH, id: batchId },
            view: 'items',
          },
        },
})

const reviewers = rounds.read({
  name: 'reviewer_statistics',
  description:
    'Everybody who reviewed at one step: how many they decided, how many they approved, how many would be usual for the items they had, and how long half of them took.',
  parameters: {
    batchId,
    step: S.optional(
      boundedText(400).annotate({
        description: 'A step by its stepId, from batch_progress; the first if left out.',
      }),
    ),
  },
  result: S.Struct({
    batchId: S.String,
    reviewers: S.Array(
      S.Struct({
        reviewer: S.String,
        unit: S.optional(S.String),
        decided: S.Int,
        approvedShare: S.String,
        usualShare: S.String,
        /** so far from it that it is hardly chance */
        unusual: S.Boolean,
        hoursForHalf: S.optional(S.Number),
      }),
    ),
  }),
  object: BATCH,
  say: ({ batchId }) => ({
    doing: text(m.step_readingReviewers),
    label: text(m.step_readReviewers),
    object: { id: batchId.toLowerCase() },
  }),
  forming: () => ({ doing: text(m.step_readingReviewers) }),
  card: ({ batchId, reviewers }): ResultCard | undefined =>
    reviewers.length === 0
      ? undefined
      : {
          title: text(m.card_reviewers),
          blocks: [
            {
              kind: 'table',
              columns: [
                text(m.card_reviewer),
                text(m.card_decided),
                text(m.card_approvedShare),
                text(m.card_usualShare),
              ],
              rows: reviewers.map(({ reviewer, decided, approvedShare, usualShare }) => [
                reviewer,
                decided,
                approvedShare,
                usualShare,
              ]),
              total: reviewers.length,
            },
          ],
          page: {
            id: 'assessment/batch-statistics',
            within: { type: BATCH, id: batchId },
            view: 'reviews',
          },
        },
})

// ---------------------------------------------------------------------------

/** beyond 99.8 per cent of what chance would bring */
const HARDLY_CHANCE = 3.09
const NEAR = 0.5
const QUARTERS = [0.25, 0.5, 0.75] as const

/** the amount this part of the people do not exceed, out of totals with how many have each */
const quantile = (totals: readonly number[], many: readonly number[], part: number) => {
  const all = many.reduce((sum, one) => sum + one, 0)
  let passed = 0
  for (const [at, total] of totals.entries()) {
    passed += many[at] ?? 0
    if (passed >= all * part) return total
  }
  return totals.at(-1) ?? 0
}

export const roundTools = Assistant.tools(
  rounds,
  {
    list,
    read,
    progress,
    claims,
    people,
    account,
    scores,
    near,
    units,
    items,
    reviewers,
  },
  Effect.gen(function* () {
    const reading = yield* AssessmentReading
    // what other plugins contribute is there once everything is put together,
    // which is when a tool runs and not when it is bound
    type Late = ScoringRuntimeCatalog | KeptRoundCatalog | HeldBack
    const late = yield* Effect.context<Late>()
    const told = <A, E extends { readonly _tag: string }>(effect: Effect.Effect<A, E, Late>) =>
      asked(Effect.provideContext(effect, late))
    const heldBack = Effect.fnUntraced(function* (tenantId: string, batchId: string) {
      const holding = yield* HeldBack
      return yield* holding(tenantId, batchId)
    })
    const quotaOf = ({
      places,
      share,
    }: {
      readonly places?: number | undefined
      readonly share?: number | undefined
    }) => ({
      ...(places === undefined ? {} : { places: String(places) }),
      ...(share === undefined ? {} : { share: String(share) }),
    })
    /** whether the claims of this participant may not be told; one without any has nothing to keep */
    const keptBack = Effect.fnUntraced(function* (
      as: Principal,
      locale: SupportedLocale,
      id: string,
      participantId: string,
    ) {
      const { items } = yield* reading.listClaims(
        as.tenantId,
        id,
        { people: [participantId], limit: '1' },
        locale,
        as,
      )
      const [first] = items
      return first !== undefined && (yield* heldBack(as.tenantId, id)).has(first.participantUserId)
    })
    const KEPT = { draft: 'draft', running: 'active', ended: 'archived' } as const
    const STATUS = { draft: 'draft', active: 'running', archived: 'ended' } as const

    return {
      list: ({ search, status, page = 1 }, { principal }) =>
        told(
          reading.listRounds(
            principal.tenantId,
            { q: search, status: status && KEPT[status], page, limit: PAGE },
            principal,
          ),
        ).pipe(
          Effect.map(({ items, total, page, pageSize }) => ({
            total,
            page,
            pages: pagesOf(total, pageSize),
            batches: items.map((round) => {
              const at = clock(round.timezone)
              const here = round.timeline.findIndex(({ status }) => status === 'current')
              const next = round.timeline[here + 1]?.entry
              return {
                batchId: round.id,
                name: round.name,
                status: STATUS[round.status],
                participants: round.participantCount,
                ...maybe('stage', round.timeline[here]?.displayName),
                ...maybe(
                  'stageEnds',
                  here >= 0 && next && next.kind !== 'pending' ? at(next.at) : undefined,
                ),
                tasksForYou: round.tasks,
                unreadResults: round.unread,
              }
            }),
          })),
        ),

      read: ({ batchId }, { principal }) =>
        told(
          Effect.gen(function* () {
            const id = batchId.toLowerCase()
            const batch = yield* reading.getBatch(principal.tenantId, id, principal)
            const at = clock(batch.timezone)
            const [stages, mine, owed] = yield* Effect.all([
              reading.timeline(principal.tenantId, id, principal.userId),
              reading.getMyOverview(principal.tenantId, id, principal),
              reading.getOwed(principal.tenantId, id, principal),
            ])
            const { participant, reviewer } = mine
            return {
              batchId: id,
              batch: batch.name,
              status: STATUS[batch.status],
              participants: batch.participantCount,
              stages: stages.map(({ displayName, status, entry }) => ({
                name: displayName,
                standing:
                  status === 'ended' ? 'over' : status === 'current' ? 'current' : 'to-come',
                ...maybe('begins', entry.kind === 'pending' ? undefined : at(entry.at)),
              })),
              ...(participant === null
                ? {}
                : {
                    asParticipant: {
                      unreadResults: participant.unreadEntryIds.length,
                      waiting: [
                        ...participant.actions.map((one) => ({
                          kind: one.kind === 'supplement' ? 'more-material-asked' : 'returned',
                          entryId: one.entryId,
                          item: one.itemTitle,
                          claim: lineOf(one.name),
                          ...maybe('due', at(one.dueAt)),
                          ...maybe('says', one.summary),
                        })),
                        ...participant.drafts.map((one) => ({
                          kind: 'draft' as const,
                          entryId: one.entryId,
                          item: one.itemTitle,
                          claim: lineOf(one.name),
                        })),
                      ],
                    },
                  }),
              ...(owed === null
                ? {}
                : {
                    asManager: {
                      claimsNobodyCanReview: owed.blocked,
                      peopleWithNoReviewer: owed.cannotSubmit,
                      peopleWithNoReviewerForAppeals: owed.cannotAppeal,
                      participantsMovedInOrganization: owed.moved,
                      permissionsToAccept: owed.permissions,
                    },
                  }),
              ...(reviewer === null
                ? {}
                : {
                    asReviewer: {
                      toReview: reviewer.pendingCount,
                      reviewedToday: reviewer.judgedToday,
                      materialArrived: reviewer.answered.reduce((sum, { count }) => sum + count, 0),
                      steps: reviewer.steps.map(({ step, count, items, waitingSince }) => ({
                        step: stepName(step),
                        waiting: count,
                        ...maybe('oldestSince', at(waitingSince)),
                        items: items.map(({ title, count }) => ({ item: title, waiting: count })),
                      })),
                    },
                  }),
            } as const
          }),
        ) as never,

      progress: ({ batchId, unitIds }, { principal }) =>
        told(
          Effect.gen(function* () {
            const id = batchId.toLowerCase()
            const batch = yield* reading.getBatch(principal.tenantId, id, principal)
            const at = clock(batch.timezone)
            const told = yield* reading.getReviewStatistics(
              principal.tenantId,
              id,
              unitIds ? { unitIds } : {},
              principal,
            )
            // who is missing where is for whoever runs it, and the rest stands without
            const vacant = yield* reading
              .listVacancies(principal.tenantId, id, principal)
              .pipe(Effect.orElseSucceed(() => undefined))
            const empty = new Map(
              (vacant ?? []).flatMap(({ vacant }) =>
                vacant.map((unit) => [unit.id ?? '', unit] as const),
              ),
            )
            const { flow, middle, ninetieth } = told
            return {
              batchId: id,
              batch: batch.name,
              asOf: at(told.at)!,
              ...(flow === null
                ? {}
                : {
                    claims: {
                      approved: flow.now.passed,
                      refused: flow.now.refused,
                      underReview: flow.now.reviewing,
                      waitingForParticipant: flow.now.waiting,
                    },
                    concludedPerDay: Math.round(flow.pace * 10) / 10,
                    ...maybe('likelyOver', at(flow.clearedAt)),
                  }),
              ...maybe('reviewingEnds', at(told.reviewEnd.over ? null : told.reviewEnd.at)),
              ...(middle === null
                ? {}
                : {
                    hoursToConclude: {
                      half: hours(middle)!,
                      ...maybe('nineInTen', hours(ninetieth)),
                    },
                  }),
              steps: told.steps.map((step) => ({
                stepId: step.key,
                step: stepName(step),
                waiting: step.pending,
                ...maybe('oldestSince', at(step.since)),
                approved: step.passed,
                refused: step.refused,
              })),
              ...(vacant === undefined
                ? {}
                : {
                    withoutReviewer: {
                      people: [...empty.values()].reduce((sum, { people }) => sum + people, 0),
                      units: [...empty.values()]
                        .toSorted((a, b) => b.people - a.people)
                        .slice(0, 20)
                        .map(({ name, people }) => ({ unit: name ?? '', people })),
                      unitsInAll: empty.size,
                    },
                  }),
            }
          }),
        ),

      claims: (
        { batchId, participantIds, itemId, search, standings, longestWaitingFirst, page = 1 },
        { principal, locale },
      ) =>
        told(
          Effect.gen(function* () {
            const id = batchId.toLowerCase()
            const { timezone } = yield* reading.getBatch(principal.tenantId, id, principal)
            const at = clock(timezone)
            const found = yield* reading.listClaims(
              principal.tenantId,
              id,
              {
                itemId: itemId?.toLowerCase(),
                people: participantIds?.map((one) => one.toLowerCase()),
                search,
                ...(longestWaitingFirst ? { sort: 'waits' } : {}),
                page: String(page),
                limit: String(PAGE),
                ...(standings?.length
                  ? { filter: JSON.stringify({ state: standings.map((one) => STANDINGS[one]) }) }
                  : {}),
              },
              locale,
              principal,
            )
            const kept = yield* heldBack(principal.tenantId, id)
            const titles = new Map(found.fields.map(({ key, name }) => [key, name]))
            return {
              batchId: id,
              total: found.total,
              page: found.page,
              pages: pagesOf(found.total, found.pageSize),
              claims: found.items.map((one) => {
                const withheld = kept.has(one.participantUserId)
                const fields = Object.entries(one.cells).filter(([, said]) => said !== '')
                return {
                  entryId: one.entryId,
                  item: one.itemTitle,
                  itemId: one.itemId,
                  participantId: one.participantId,
                  participant: one.participantName,
                  ...maybe('number', one.businessNo),
                  ...maybe('unit', one.unitName),
                  ...(withheld
                    ? { withheld }
                    : {
                        ...maybe('claim', lineOf(one.name)),
                        ...(fields.length
                          ? {
                              fields: Object.fromEntries(
                                fields.map(([key, said]) => [titles.get(key) ?? key, said]),
                              ),
                            }
                          : {}),
                        ...maybe('reason', one.reason),
                      }),
                  ...maybe('filed', at(one.filedAt)),
                  standing: SAID[one.state],
                  ...maybe('step', one.step ? stepName(one.step) : undefined),
                  ...maybe('waitingSince', at(one.waitingSince)),
                  ...maybe('due', at(one.dueAt)),
                  ...maybe('points', one.worth),
                } as const
              }),
            }
          }),
        ),

      people: ({ batchId, search, unitId, filedNothing, page = 1 }, { principal }) =>
        told(
          Effect.gen(function* () {
            const id = batchId.toLowerCase()
            const { timezone } = yield* reading.getBatch(principal.tenantId, id, principal)
            const at = clock(timezone)
            const found = yield* reading.listRoster(
              principal.tenantId,
              id,
              {
                search,
                unitId: unitId?.toLowerCase(),
                ...(filedNothing ? { filter: JSON.stringify({ filed: { to: 0 } }) } : {}),
                page: String(page),
                limit: String(PAGE),
              },
              principal,
            )
            return {
              batchId: id,
              total: found.total,
              page: found.page,
              pages: pagesOf(found.total, found.pageSize),
              participants: found.items.map(({ claims, ...one }) => ({
                participantId: one.participantId,
                name: one.name,
                ...maybe('number', one.businessNo),
                ...maybe('unit', one.unitName),
                ...maybe('points', one.total),
                claims: {
                  all: claims.all,
                  approved: claims.settled,
                  refused: claims.refused,
                  underReview: claims.review,
                  waitingForParticipant: claims.owner,
                  withoutReviewer: claims.stuck,
                },
                ...maybe('due', at(one.dueAt)),
              })),
            }
          }),
        ),

      account: ({ batchId, participantId }, { principal, locale }) =>
        told(
          Effect.gen(function* () {
            const id = batchId.toLowerCase()
            const result = yield* participantId === undefined
              ? reading.getMyResult(principal.tenantId, id, principal)
              : reading.getParticipantResult(
                  principal.tenantId,
                  id,
                  participantId.toLowerCase(),
                  principal,
                )
            // what somebody filed themselves is theirs to ask about
            const withheld =
              participantId !== undefined &&
              (yield* keptBack(principal, locale, id, participantId.toLowerCase()))
            const COUNTS = {
              entry: 'yes',
              'entry-not-counted': 'another-counted',
              'excluded-evidence': 'not-approved',
              'item-voided': 'item-stopped',
              'group-adjustment': 'limit',
              derived: 'given-to-all',
            } as const
            return {
              batchId: id,
              total: result.total,
              groups: topDown(result.groups).map((group) => ({
                group: group.name,
                depth: group.depth,
                points: group.final,
                ...maybe('before', group.raw === group.final ? undefined : group.raw),
                ...maybe('limit', group.cap),
              })),
              lines: withheld
                ? []
                : result.lines.slice(0, 100).map(({ label, value, kind }) => ({
                    what: label,
                    points: value,
                    counts: COUNTS[kind],
                  })),
              linesInAll: result.lines.length,
              ...(withheld ? { withheld } : {}),
            }
          }),
        ),

      scores: ({ batchId, ...quota }, { principal }) =>
        told(
          Effect.gen(function* () {
            const id = batchId.toLowerCase()
            const { timezone } = yield* reading.getBatch(principal.tenantId, id, principal)
            const [{ at, spread, missing }, { places, groups }, close] = yield* Effect.all([
              reading.getScoreSpread(principal.tenantId, id, {}, principal),
              reading.getGroupStatistics(principal.tenantId, id, quotaOf(quota), principal),
              reading.listPeopleNearLine(
                principal.tenantId,
                id,
                { ...quotaOf(quota), within: String(NEAR), limit: '1' },
                principal,
              ),
            ])
            const { totals, people } = spread
            const many = people.reduce((sum, one) => sum + one, 0)
            const mean =
              totals.reduce((sum, total, at) => sum + total * (people[at] ?? 0), 0) / (many || 1)
            const apart = Math.sqrt(
              totals.reduce((sum, total, at) => sum + (total - mean) ** 2 * (people[at] ?? 0), 0) /
                (many || 1),
            )
            const [lower, middle, upper] = QUARTERS.map((part) => quantile(totals, people, part))
            const below = totals.filter((total) => close.cut !== null && total < close.cut).at(-1)
            return {
              batchId: id,
              asOf: clock(timezone)(at)!,
              people: many,
              notScored: missing,
              ...(many === 0
                ? {}
                : {
                    mean: points(mean),
                    median: points(middle!),
                    deviation: points(apart),
                    lowerQuarter: points(lower!),
                    upperQuarter: points(upper!),
                  }),
              places,
              ...(close.cut === null
                ? {}
                : {
                    line: points(close.cut),
                    ...maybe('nextBelowLine', below === undefined ? undefined : points(below)),
                    withinHalfPointOfLine: close.total,
                  }),
              groups: groups
                .filter(({ parentId }) => parentId === null)
                .map((group) => ({
                  group: group.name,
                  ...maybe('limit', group.cap === null ? undefined : points(group.cap)),
                  mean: points(group.mean),
                  ...maybe('reachedLimit', group.full),
                  ...maybe('partOfDifferences', percent(group.part)),
                })),
            }
          }),
        ),

      near: ({ batchId, within = NEAR, page = 1, ...quota }, { principal }) =>
        told(
          Effect.gen(function* () {
            const id = batchId.toLowerCase()
            const found = yield* reading.listPeopleNearLine(
              principal.tenantId,
              id,
              {
                ...quotaOf(quota),
                within: String(within),
                page: String(page),
                limit: String(PAGE),
              },
              principal,
            )
            const { cut } = found
            return {
              batchId: id,
              ...maybe('line', cut === null ? undefined : points(cut)),
              total: found.total,
              page: found.page,
              pages: pagesOf(found.total, found.pageSize),
              people: found.items.map((one) => ({
                participantId: one.participantId,
                name: one.name,
                ...maybe('unit', one.unitName),
                points: points(one.total),
                above: `${one.total >= (cut ?? 0) ? '+' : ''}${points(one.total - (cut ?? 0))}`,
              })),
            }
          }),
        ),

      units: ({ batchId, levelId, page = 1, ...quota }, { principal }) =>
        told(
          Effect.gen(function* () {
            const id = batchId.toLowerCase()
            const [frame, found] = yield* Effect.all([
              reading.getStatistics(principal.tenantId, id, {}, principal),
              reading.listUnitStatistics(
                principal.tenantId,
                id,
                {
                  ...quotaOf(quota),
                  level: levelId?.toLowerCase(),
                  page: String(page),
                  limit: String(PAGE),
                },
                principal,
              ),
            ])
            const names = new Map(frame.units.map(({ id, name }) => [id, name]))
            return {
              batchId: id,
              ...maybe('level', found.levels.find(({ typeId }) => typeId === found.level)?.name),
              levels: found.levels.map(({ typeId, name, units }) => ({
                levelId: typeId,
                name,
                units,
              })),
              total: found.total,
              page: found.page,
              pages: pagesOf(found.total, found.pageSize),
              units: found.items.map((one) => ({
                unitId: one.unitId,
                unit: names.get(one.unitId) ?? '',
                people: one.people,
                mean: points(one.mean),
                median: points(one.median),
                ...maybe('reachLine', one.inside),
              })),
              ...maybe('partBetweenUnits', percent(found.between)),
              ...maybe('partByChance', percent(found.expected)),
            }
          }),
        ),

      items: ({ batchId }, { principal }) =>
        told(
          Effect.gen(function* () {
            const id = batchId.toLowerCase()
            const { timezone } = yield* reading.getBatch(principal.tenantId, id, principal)
            const found = yield* reading.getItemStatistics(principal.tenantId, id, {}, principal)
            const groups = new Map(found.groups.map(({ id, name }) => [id, name]))
            return {
              batchId: id,
              asOf: clock(timezone)(found.at)!,
              people: found.people,
              items: found.items.map((one) => ({
                itemId: one.id,
                item: one.title,
                ...maybe('group', groups.get(one.groupId)),
                peopleWithPoints: one.people,
                ...maybe('mean', one.mean === null ? undefined : points(one.mean)),
                ...(one.claims === null
                  ? {}
                  : {
                      filed: one.claims.filed,
                      approved: one.claims.passed,
                      refused: one.claims.refused,
                      ...maybe('hoursForHalf', hours(one.claims.middle)),
                    }),
              })),
            }
          }),
        ),

      reviewers: ({ batchId, step }, { principal }) =>
        told(
          Effect.gen(function* () {
            const id = batchId.toLowerCase()
            const found = yield* reading.getReviewerStatistics(
              principal.tenantId,
              id,
              step === undefined ? {} : { step },
              principal,
            )
            return {
              batchId: id,
              reviewers: found.reviewers.slice(0, 60).map((one) => ({
                reviewer: one.name,
                ...maybe('unit', one.unitName),
                decided: one.judged,
                approvedShare: percent(one.judged === 0 ? 0 : one.passed / one.judged)!,
                usualShare: percent(one.judged === 0 ? 0 : one.expected / one.judged)!,
                unusual:
                  one.variance > 0 &&
                  Math.abs(one.passed - one.expected) / Math.sqrt(one.variance) > HARDLY_CHANCE,
                ...maybe('hoursForHalf', hours(one.middle)),
              })),
            }
          }),
        ),
    }
  }),
)
