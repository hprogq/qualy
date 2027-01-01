import { Effect, Schema as S } from 'effect'
import { boundedText, uuidInput } from '@qualy/api-kit/schema'
import { Regulations } from '@qualy/plugin-assessment-basis/plugin'
import {
  AssessmentItemCandidates,
  AssessmentReading,
  type ItemView,
  type QuestionWriting,
} from '@qualy/plugin-assessment/plugin'
import { assessmentTerms } from '@qualy/plugin-assessment/terms'
import { worthOf } from '@qualy/plugin-assessment/worth'
import { Assistant, refused, type ResultCard } from '@qualy/plugin-assistant/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import { canonicalDecimal } from '@qualy/value-schema'
import type * as M from '#messages'
import { questionOf, type FormField } from '../question/question.ts'
import { factsOf, namesOf } from '../question/tell.ts'
import { clock, maybe } from './rounds-ability.ts'

// What the assistant can say to somebody of what they filed themselves, and of
// what they may file: how it stands and why, what it counts for, what the rules
// ask, and until when something can be done (docs/assessment-design.md, §32.145).
//
// No tool takes a person, so there is no asking about anybody else here, and
// none writes: what a claim states is its owner's to state. Who reviewed it is
// never told, whatever the stage shows on the page.

const m = messageRefs<typeof M>(import.meta.url)

export const own = Assistant.capability({
  code: 'assessment.own',
  name: text(m.cap_own),
  icon: 'file-text',
  permission: 'assistant.use',
  purpose: { id: 'assessment.own.answers', label: text(m.cap_ownPurpose) },
  data: [{ id: 'assistant.own', label: text(m.cap_ownData), class: 'personal' }],
  objects: [],
  operations: {},
  guide: `Tell the person about their own claims and about the items they can file under, out of what these tools return and out of nothing else. There is no way here to look at anybody else's.
Start from the batch the person is in; where they are in none, find theirs with the ability about batches. List their claims before you speak of one, and read a claim before you say why it stands as it does.
Asked why a claim was refused or sent back, give what was written about it, in its own words where they are few, then which condition of the item it is about, naming the clause by its cite where there is one, and then what the person can do now and until when: "can" says what is open to them at this moment, "cannot" what is not and why, and nothing else can be done now. Where nothing was written, say so and do not guess a reason.
Asked what a claim counts for, say it from "points" and "counts". How the whole total comes about is told by the account, which the ability about batches reads.
Asked what they can file, list the items once: "canFileNow" with "theirClaims" below "claimsAtMost" is what is open to them, and no claim has to be read for that. Name all of those shortly, by their groups. Read what items ask for only when they want to know it, together and at most one batch of them; of more than that offer to go on with the ones they choose. Leave it to them whether they have what is asked for.
Never say that a claim will be approved, how many points somebody is going to get for one that is not decided, or that a decision was wrong. When they think it is, say how an objection is raised, if that is open to them.
Write nothing for them to hand in, neither what a field is to state nor a text of an objection, and do not fill in anything from a file they send. You may explain what a field asks for, and say what their own text leaves open.
Who reviewed or reviews a claim is not known here.`,
  terms: assessmentTerms,
  offers: text(m.cap_ownOffers),
})

const batchId = uuidInput.annotate({ description: 'The batch, by its batchId.' })
const STANDS = ['draft', 'under-review', 'sent-back', 'approved', 'refused', 'given-up'] as const
type Stands = (typeof STANDS)[number]
type Mine = Effect.Success<
  ReturnType<AssessmentReading['Service']['listMyEntries']>
>['entries'][number]
const STANDING: Readonly<Record<Mine['status'], Stands>> = {
  draft: 'draft',
  in_review: 'under-review',
  needs_revision: 'sent-back',
  approved: 'approved',
  rejected: 'refused',
  voided: 'given-up',
}
const ACTS = ['edit', 'submit', 'withdraw', 'appeal', 'abandon'] as const
/** as they are said to a model: each names what it is done to */
const ACT = {
  edit: 'change-the-claim',
  submit: 'hand-the-claim-in',
  withdraw: 'take-the-claim-back',
  appeal: 'object-to-the-decision',
  abandon: 'give-the-claim-up-for-good',
} as const satisfies Record<(typeof ACTS)[number], string>
const DOING = ACTS.map((act) => ACT[act])
const CAN = [...DOING, 'answer-what-was-asked'] as const
type Can = (typeof CAN)[number]
const COUNTS = ['yes', 'another-counted', 'not-approved', 'item-stopped'] as const

const claimName = (fields: readonly FormField[], payload: unknown): string | undefined => {
  const said = payload as Readonly<Record<string, unknown>> | null
  const field = fields.find(({ type }) => type === 'text')
  const value = field && said?.[field.key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}
/** what was filled in, by the names of the fields; a file only as being there */
const filled = (fields: readonly FormField[], payload: unknown) => {
  const said = (payload ?? {}) as Readonly<Record<string, unknown>>
  return fields.map((field) => {
    const value = said[field.key]
    const label = (one: unknown) =>
      field.options?.find((option) => option.value === one)?.label ?? String(one)
    return {
      field: field.label,
      ...(value === undefined || value === null || value === ''
        ? {}
        : field.type === 'attachment'
          ? { files: Array.isArray(value) ? value.length : 1 }
          : {
              value: Array.isArray(value)
                ? value.map(label).join(', ')
                : typeof value === 'object'
                  ? JSON.stringify(value)
                  : label(value),
            }),
    }
  })
}

const list = own.read({
  name: 'list_own_claims',
  description:
    'List the claims of the person who asks in one batch: item, what it is about, how each stands, what it counts for, whether it waits for them and until when. Latest first, 50 to a page.',
  parameters: {
    batchId,
    page: S.optional(
      S.Int.check(S.isGreaterThanOrEqualTo(1)).annotate({
        description: 'The first page if left out.',
      }),
    ),
  },
  result: S.Struct({
    batchId: S.String,
    batch: S.String,
    total: S.Int,
    page: S.Int,
    pages: S.Int,
    claims: S.Array(
      S.Struct({
        claimId: S.String,
        item: S.String,
        about: S.optional(S.String),
        stands: S.Literals(STANDS),
        points: S.optional(S.String),
        counts: S.optional(S.Literals(COUNTS)),
        underAppeal: S.optional(S.Literal(true)),
        waitsForThem: S.optional(S.Literals(['revise', 'answer-what-was-asked'])),
        until: S.optional(S.String),
      }),
    ),
  }),
  say: (_, outcome) => ({
    doing: text(m.step_listingOwn),
    label: text(m.step_listOwn),
    outcome:
      outcome?.kind === 'done'
        ? text(m.step_ownClaims, { count: outcome.result.total })
        : undefined,
  }),
  forming: () => ({ doing: text(m.step_listingOwn) }),
  card: ({ batchId: id, claims, total }): ResultCard | undefined =>
    claims.length === 0
      ? undefined
      : {
          title: text(m.card_own),
          blocks: [
            {
              kind: 'things',
              items: claims.map(({ item, about, stands, points, waitsForThem }) => ({
                name: about ?? item,
                about: about === undefined ? undefined : item,
                end:
                  stands === 'approved' && points !== undefined
                    ? text(m.card_ownPoints, { points })
                    : text(STANDS_SAID[stands]),
                due: waitsForThem !== undefined,
              })),
              total,
            },
          ],
          page: {
            id: 'assessment/batch-my-entries',
            within: { type: 'assessment-batch', id },
          },
        },
})
const STANDS_SAID = {
  draft: m.own_draft,
  'under-review': m.own_underReview,
  'sent-back': m.own_sentBack,
  approved: m.own_approved,
  refused: m.own_refused,
  'given-up': m.own_givenUp,
} as const satisfies Record<Stands, unknown>

const Clause = S.Struct({ cite: S.String, text: S.String })
const Happened = S.Struct({
  at: S.String,
  what: S.String,
  step: S.optional(S.String),
  reason: S.optional(S.String),
  comment: S.optional(S.String),
})
const read = own.read({
  name: 'read_own_claim',
  description:
    'Read one claim of the person who asks: what was filled in, everything that became of it with what was written, what it counts for, what is open to them now, and the rules of its item.',
  parameters: { claimId: uuidInput },
  result: S.Struct({
    claimId: S.String,
    batchId: S.String,
    item: S.String,
    stands: S.Literals(STANDS),
    filled: S.Array(
      S.Struct({
        field: S.String,
        value: S.optional(S.String),
        files: S.optional(S.Int),
      }),
    ),
    /** why it is back with them, as the last word on it has it */
    said: S.optional(S.Struct({ reason: S.optional(S.String), comment: S.optional(S.String) })),
    /** what a reviewer asked for besides */
    asked: S.optional(S.Struct({ for: S.String, until: S.optional(S.String) })),
    happened: S.Array(Happened),
    likelyDecided: S.optional(S.String),
    points: S.optional(S.String),
    counts: S.optional(S.Literals(COUNTS)),
    can: S.Array(S.Literals(CAN)),
    /** what usually could be done and now cannot, and what stands in its way */
    cannot: S.optional(S.Array(S.Struct({ act: S.Literals(DOING), because: S.String }))),
    /** an objection to the decision is being looked into; until then the decision stands */
    underAppeal: S.optional(S.Literal(true)),
    reviseUntil: S.optional(S.String),
    rules: S.optional(
      S.Struct({
        says: S.optional(S.String),
        basis: S.optional(S.String),
        clauses: S.optional(S.Array(Clause)),
      }),
    ),
  }),
  cites: ({ rules }) =>
    (rules?.clauses ?? []).map(({ cite, text: words }) => ({ name: cite, text: words })),
  say: (_, outcome) => ({
    doing: text(m.step_readingOwn),
    label: text(m.step_readOwn),
    by: outcome?.kind === 'done' ? outcome.result.item : undefined,
  }),
  forming: () => ({ doing: text(m.step_readingOwn) }),
})

const items = own.read({
  name: 'list_own_items',
  description:
    'List the items of a batch the person can see: what each is worth, how many claims it takes and how many they have under it, and whether they can file another now.',
  parameters: {
    batchId,
    query: S.optional(boundedText(100).annotate({ description: 'Words of its name or group.' })),
  },
  result: S.Struct({
    batchId: S.String,
    items: S.Array(
      S.Struct({
        itemId: S.String,
        item: S.String,
        group: S.String,
        worth: S.optional(S.String),
        /** none where there is no limit */
        claimsAtMost: S.optional(S.Int),
        /** those given up are not among them */
        theirClaims: S.Int,
        canFileNow: S.Boolean,
        filedByStaff: S.optional(S.Literal(true)),
      }),
    ),
  }),
  say: ({ query }, outcome) => ({
    doing: text(m.step_listingItems),
    label: text(m.step_listItems),
    by: query,
    outcome:
      outcome?.kind === 'done'
        ? text(m.step_batchItems, { count: outcome.result.items.length })
        : undefined,
  }),
  forming: () => ({ doing: text(m.step_listingItems) }),
})

/** as many items as are read at once */
const READ_AT_ONCE = 8
const Asked = S.Struct({
  itemId: S.String,
  item: S.String,
  group: S.String,
  says: S.optional(S.String),
  basis: S.optional(S.String),
  clauses: S.optional(S.Array(Clause)),
  worth: S.optional(S.String),
  /** what the amount depends on, and the amounts, where it is a table of them */
  amounts: S.optional(
    S.Struct({
      by: S.Array(S.Struct({ name: S.String, options: S.Array(S.String) })),
      points: S.Array(S.Array(S.String)),
    }),
  ),
  claimsAtMost: S.optional(S.Int),
  fields: S.Array(
    S.Struct({
      field: S.String,
      kind: S.String,
      required: S.Boolean,
      hint: S.optional(S.String),
      options: S.optional(S.Array(S.String)),
      filesAtMost: S.optional(S.Int),
      datedInMaterialPeriod: S.optional(S.Literal(true)),
    }),
  ),
  canFileNow: S.Boolean,
})
const item = own.read({
  name: 'read_own_items',
  description:
    'Read what items ask of whoever files under them, up to 8 at once: what each is for, the rules it goes by, what it is worth and on what that depends, and every field with what has to be in it.',
  parameters: {
    batchId,
    itemIds: S.Array(uuidInput).check(S.isMinLength(1), S.isMaxLength(READ_AT_ONCE), S.isUnique()),
  },
  result: S.Struct({
    /** the days what is handed in may be dated */
    materialPeriod: S.Struct({ from: S.String, to: S.String }),
    items: S.Array(Asked),
  }),
  cites: ({ items: found }) =>
    found.flatMap(({ clauses = [] }) =>
      clauses.map(({ cite, text: words }) => ({ name: cite, text: words })),
    ),
  say: (_, outcome) => ({
    doing: text(m.step_readingItem),
    label: text(m.step_readItem),
    by:
      outcome?.kind === 'done'
        ? outcome.result.items.map(({ item: name }) => name).join('、')
        : undefined,
  }),
  forming: () => ({ doing: text(m.step_readingItem) }),
})

const PAGE = 50
/** as many claims as one person is looked through for; nobody has near as many */
const MOST = 500
const dayBefore = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)

/** what a claim comes to, in a few signs; nothing where the arithmetic does not say */
const worth = (view: ItemView): string | undefined => {
  const found = worthOf(questionOf(view).scoring.calculator)
  if (found === null) return undefined
  const [least, most] = [found.least, found.most].map((one) => canonicalDecimal(one) ?? one)
  return least === most ? least : `${least!} to ${most!}`
}

export const ownTools = Assistant.tools(
  own,
  { list, read, items, item },
  Effect.gen(function* () {
    const reading = yield* AssessmentReading
    const candidates = yield* AssessmentItemCandidates
    const regulations = yield* Regulations
    const late = yield* Effect.context<QuestionWriting>()

    /** theirs to see or not there; why is not told */
    const seen = <A, E extends { readonly _tag: string }>(
      effect: Effect.Effect<A, E, QuestionWriting>,
    ) =>
      effect.pipe(
        Effect.provideContext(late),
        Effect.mapError(({ _tag }) =>
          refused(_tag.endsWith('_NOT_FOUND') ? 'not-found' : 'not-permitted'),
        ),
      )
    const frameOf = (id: string, as: Principal) =>
      seen(candidates.frame(as.tenantId, id.toLowerCase(), as))

    /** everything they filed in a round, and what they may file now */
    const mineIn = Effect.fn('Own.mine')(function* (id: string, as: Principal) {
      const entries: Mine[] = []
      let filing: readonly { itemId: string; create: { state: string } }[] = []
      let cursor: string | undefined
      do {
        const page = yield* seen(
          reading.listMyEntries(
            as.tenantId,
            id,
            { limit: '100', ...(cursor === undefined ? {} : { cursor }) },
            as,
          ),
        )
        entries.push(...page.entries)
        filing = page.filing
        cursor = page.nextCursor ?? undefined
      } while (cursor !== undefined && entries.length < MOST)
      return { entries, filing }
    })
    /** what each claim counts for, as far as their own account is open to them */
    const worthIn = (id: string, as: Principal) =>
      seen(reading.getMyResult(as.tenantId, id, as)).pipe(
        Effect.map(
          ({ lines }) =>
            new Map(
              lines.flatMap(({ provenance, value, kind }) =>
                provenance?.entryId === undefined
                  ? []
                  : [
                      [
                        provenance.entryId,
                        {
                          points: value,
                          counts:
                            kind === 'entry'
                              ? ('yes' as const)
                              : kind === 'entry-not-counted'
                                ? ('another-counted' as const)
                                : kind === 'item-voided'
                                  ? ('item-stopped' as const)
                                  : ('not-approved' as const),
                        },
                      ] as const,
                    ],
              ),
            ),
        ),
        Effect.orElseSucceed(() => new Map<string, never>()),
      )
    const clausesOf = (itemId: string, as: Principal, locale: 'zh-CN' | 'en-US') =>
      regulations.ofQuestion(as, itemId, locale).pipe(
        Effect.map((clauses) => clauses.map(({ cite, text: words }) => ({ cite, text: words }))),
        Effect.orElseSucceed(() => []),
      )
    const fieldsIn = (view: ItemView | undefined) =>
      view === undefined ? [] : questionOf(view).fields

    return {
      list: Effect.fn('Own.list')(function* ({ batchId: asked, page = 1 }, { principal }) {
        const id = asked.toLowerCase()
        const { batch, items: all } = yield* frameOf(id, principal)
        const { timezone } = yield* seen(reading.getBatch(principal.tenantId, id, principal))
        const at = clock(timezone)
        const { entries } = yield* mineIn(id, principal)
        const counted = yield* worthIn(id, principal)
        const views = new Map(all.map((one) => [one.id, one]))
        return {
          batchId: batch.id,
          batch: batch.name,
          total: entries.length,
          page,
          pages: Math.max(1, Math.ceil(entries.length / PAGE)),
          claims: entries.slice((page - 1) * PAGE, page * PAGE).map((entry) => {
            const view = views.get(entry.itemId)
            const stands = STANDING[entry.status]
            return {
              claimId: entry.id,
              item: view?.title ?? '',
              ...maybe('about', claimName(fieldsIn(view), entry.currentRevision?.payload)),
              stands,
              ...counted.get(entry.id),
              ...(entry.openRound?.origin === 'appeal' ? { underAppeal: true as const } : {}),
              ...(entry.supplement
                ? { waitsForThem: 'answer-what-was-asked' as const }
                : (stands === 'refused' || stands === 'sent-back') &&
                    entry.capabilities.edit.state === 'available'
                  ? { waitsForThem: 'revise' as const }
                  : {}),
              ...maybe('until', at(entry.supplement?.dueAt ?? entry.reviseBy)),
            }
          }),
        }
      }),

      read: Effect.fn('Own.read')(function* ({ claimId }, { principal, locale }) {
        const { tenantId } = principal
        const history = yield* seen(
          reading.getEntryHistory(tenantId, claimId.toLowerCase(), principal),
        )
        const { revisions, rounds, events } = history
        // whoever reviews may open it as well: here it is for its owner alone
        const mine = yield* mineIn(history.entry.batchId, principal).pipe(
          Effect.mapError(() => refused('not-found')),
        )
        // What can be done is told by their own list alone: with its history a
        // claim does not say that something is running which stands in the way.
        const entry = mine.entries.find(({ id }) => id === history.entry.id)
        if (!entry) return yield* refused('not-found')
        const { items: all } = yield* frameOf(entry.batchId, principal)
        const view = all.find(({ id }) => id === entry.itemId)
        const { timezone } = yield* seen(reading.getBatch(tenantId, entry.batchId, principal))
        const at = clock(timezone)
        const counted = yield* worthIn(entry.batchId, principal)
        const current = revisions.find(({ id }) => id === entry.currentRevision?.id) ?? revisions[0]
        const form = current?.formConfig as { readonly fields?: readonly FormField[] } | undefined
        const question = view && questionOf(view)
        const clauses = yield* clausesOf(entry.itemId, principal, locale)
        const open = (act: (typeof ACTS)[number]) => entry.capabilities[act].state === 'available'
        const can: readonly Can[] = [
          ...ACTS.filter(open).map((act) => ACT[act]),
          ...(entry.supplement ? (['answer-what-was-asked'] as const) : []),
        ]
        const running = rounds.find(({ completedAt }) => completedAt === null)
        const cannot = ACTS.flatMap((act) => {
          const { state, reason } = entry.capabilities[act]
          return state === 'blocked' ? [{ act: ACT[act], because: reason ?? 'not-now' }] : []
        })
        return {
          claimId: entry.id,
          batchId: entry.batchId,
          item: view?.title ?? '',
          stands: STANDING[entry.status],
          filled: filled(form?.fields ?? [], current?.payload),
          ...(entry.refusal && (entry.refusal.reason || entry.refusal.comment)
            ? {
                said: {
                  ...maybe('reason', entry.refusal.reason),
                  ...maybe('comment', entry.refusal.comment),
                },
              }
            : {}),
          ...(entry.supplement
            ? {
                asked: {
                  for: entry.supplement.instructions,
                  ...maybe('until', at(entry.supplement.dueAt)),
                },
              }
            : {}),
          happened: [
            ...rounds.flatMap((round) =>
              round.events.map((event) => ({
                when: event.at,
                what: event.kind,
                step: round.steps.find(({ stageId }) => stageId === event.stageId)?.label,
                reason: event.reason,
                comment: event.comment,
              })),
            ),
            ...events.map((event) => ({
              when: event.at,
              what: event.kind,
              step: undefined,
              reason: event.reason,
              comment: null,
            })),
          ]
            .toSorted((one, other) => one.when - other.when)
            .map(({ when, what, step, reason, comment }) => ({
              at: at(when)!,
              what,
              ...maybe('step', step),
              ...maybe('reason', reason),
              ...maybe('comment', comment),
            })),
          ...maybe('likelyDecided', at(running?.expectedAt)),
          ...counted.get(entry.id),
          can,
          ...(cannot.length ? { cannot } : {}),
          ...(entry.openRound?.origin === 'appeal' ? { underAppeal: true as const } : {}),
          ...maybe('reviseUntil', at(entry.reviseBy)),
          ...(question
            ? {
                rules: {
                  ...maybe('says', question.description),
                  ...maybe('basis', question.basis),
                  ...(clauses.length ? { clauses } : {}),
                },
              }
            : {}),
        }
      }),

      items: Effect.fn('Own.items')(function* ({ batchId: asked, query }, { principal }) {
        const id = asked.toLowerCase()
        const frame = yield* frameOf(id, principal)
        const { filing, entries } = yield* mineIn(id, principal)
        const names = namesOf(frame)
        const words = query?.trim().toLowerCase() ?? ''
        return {
          batchId: frame.batch.id,
          items: frame.items
            .filter(({ status }) => status === 'active')
            .map((view) => {
              const question = questionOf(view)
              return {
                itemId: view.id,
                item: view.title,
                group: names.group(view.scoreGroupId).join(' / '),
                ...maybe('worth', worth(view)),
                ...maybe('claimsAtMost', view.maxEntries),
                theirClaims: entries.filter(
                  ({ itemId, status }) => itemId === view.id && status !== 'voided',
                ).length,
                canFileNow:
                  filing.find(({ itemId }) => itemId === view.id)?.create.state === 'available',
                ...(question.channels.includes('participant')
                  ? {}
                  : { filedByStaff: true as const }),
              }
            })
            .filter((one) => `${one.item} ${one.group}`.toLowerCase().includes(words)),
        }
      }),

      item: Effect.fn('Own.items.read')(function* (
        { batchId: asked, itemIds },
        { principal, locale },
      ) {
        const id = asked.toLowerCase()
        const frame = yield* frameOf(id, principal)
        const wanted = new Set(itemIds.map((one) => one.toLowerCase()))
        const views = frame.items.filter((one) => wanted.has(one.id) && one.status === 'active')
        if (views.length < wanted.size) return yield* refused('not-found')
        const { materialRange } = yield* seen(reading.getBatch(principal.tenantId, id, principal))
        const { filing } = yield* mineIn(id, principal)
        const names = namesOf(frame)
        return {
          materialPeriod: { from: materialRange.start, to: dayBefore(materialRange.end) },
          items: yield* Effect.forEach(views, (view) =>
            Effect.map(clausesOf(view.id, principal, locale), (clauses) => {
              const facts = factsOf(questionOf(view), names, null)
              const { score } = facts
              return {
                itemId: view.id,
                item: view.title,
                group: facts.group.join(' / '),
                ...maybe('says', facts.description),
                ...maybe('basis', facts.basis),
                ...(clauses.length ? { clauses } : {}),
                ...maybe('worth', worth(view)),
                ...(score.by === 'table'
                  ? { amounts: { by: score.conditions, points: score.amounts } }
                  : {}),
                ...maybe('claimsAtMost', view.maxEntries),
                fields: facts.fields.map((field) => ({
                  field: field.label,
                  kind: field.type,
                  required: field.required,
                  ...maybe('hint', field.hint),
                  ...(field.options.length ? { options: field.options } : {}),
                  ...maybe('filesAtMost', field.files),
                  ...(field.inMaterialPeriod ? { datedInMaterialPeriod: true as const } : {}),
                })),
                canFileNow:
                  filing.find((one) => one.itemId === view.id)?.create.state === 'available',
              }
            }),
          ),
        }
      }),
    }
  }),
)
