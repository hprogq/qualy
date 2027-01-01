import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { Effect, Schema as S } from 'effect'
import { boundedText, uuidInput } from '@qualy/api-kit/schema'
import { FormulaCandidates } from '@qualy/plugin-assessment-formula/plugin'
import { formulaTerms } from '@qualy/plugin-assessment-formula/terms'
import { BASIS_MOST } from '@qualy/plugin-assessment/api/limits'
import {
  AssessmentItemCandidates,
  routesInUse,
  type ItemFrame,
  type ItemView,
  type QuestionWriting,
} from '@qualy/plugin-assessment/plugin'
import { Regulations } from '@qualy/plugin-assessment-basis/plugin'
import { assessmentTerms } from '@qualy/plugin-assessment/terms'
import { worthOf } from '@qualy/plugin-assessment/worth'
import {
  Assistant,
  MOVED,
  refused,
  type Outcome,
  type Passage,
  type ToolContext,
} from '@qualy/plugin-assistant/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import { canonicalDecimal } from '@qualy/value-schema'
import type * as M from '#messages'
import { FILED_BY, ItemCard, QuestionChange, QuestionDraft, type ScoreFacts } from '../item-card.ts'
import { asks } from './asks.ts'
import { BATCH, CHARTER, CLAUSES, ITEM, ITEMS } from '../items.ts'
import { unsaidAmounts } from '../question/amounts.ts'
import {
  changed,
  composed,
  filedBy,
  countedOf,
  type Grounds,
  type Problem,
  type Say,
} from '../question/compose.ts'
import { groupRows, groupsFrom } from '../question/groups.ts'
import {
  COUNTS_TOLD,
  Groups,
  ITEMS_MOST,
  Origin,
  patch as patchParts,
  Proposal,
  READ_MOST,
  Review,
  SaidCounts,
  SaidQuestion,
  SaidReview,
  type Patch,
  type Score,
} from '../question/language.ts'
import { GRANTED, inputOf, questionOf, revisionOf, type Question } from '../question/question.ts'
import { reviewFrom, usualReview } from '../question/review.ts'
import {
  differencesOf,
  factsOf,
  namesOf,
  saidCounts,
  saidOf,
  saidReview,
  type Names,
} from '../question/tell.ts'

// What the assistant can do with the questions of a round: read them and the
// groups they are in, and submit new groups, new questions or a change to one.
//
// What a model writes is a proposal, in the words of the rules; what is
// stored is worked out here, judged by the same check a save from the form
// goes through, and saved by the same save. Publishing a question, taking
// one out of a round and changing one people already file under are decided
// on its own page, where what they do to others can be seen.

const m = messageRefs<typeof M>(import.meta.url)

export const items = Assistant.capability({
  code: ITEMS,
  name: text(m.cap_items),
  icon: 'clipboard-list',
  permission: 'assessment.batch.manage',
  purpose: { id: 'assessment.items.drafting', label: text(m.cap_itemsPurpose) },
  data: [{ id: 'assistant.items', label: text(m.cap_itemsData), class: 'tenant_content' }],
  objects: [ITEM],
  operations: {
    group: {
      label: text(m.op_group),
      undo: text(m.op_groupUndo),
      reach: 'shared',
      affects: text(m.op_groupAffects),
    },
    create: {
      label: text(m.op_createItem),
      undo: text(m.op_createItemUndo),
      reach: 'shared',
      affects: text(m.op_createItemAffects),
      words: {
        allow: (count) => text(m.op_createItemDo, { count }),
        decline: text(m.op_createItemNot),
        done: text(m.op_createItemDone),
        left: text(m.op_createItemLeft),
      },
    },
    change: {
      label: text(m.op_changeItem),
      undo: text(m.op_changeItemUndo),
      reach: 'shared',
      affects: text(m.op_changeItemAffects),
    },
  },
  guide: `A batch holds items. An item is one thing people are given points for, or lose them by. An entry is one occurrence of it: one award, one absence, one activity. The amounts of a score group add up, within the ceiling and the floor of that group, into the group it is in, and one outermost group holds everything.

Read the batch before you propose anything in it, and read an item before you change it.

From written rules to items:
- One item for each thing that is given points for by itself, in the order of the rules. Levels, places and ranks of the same thing are conditions of one item, never items of their own.
- Quote what an item rests on. The passages are looked up in what the person gave and refused when they are not there, so copy them.
- What counts "each time" is a fixed amount for each entry, with any number of entries. An entry states a number only where people hold one, such as hours.
- fixed is for one amount; table for amounts that depend on one or two things that can be listed; formula for what has to be calculated, such as so much per hour, or for three things and more. Write numbers in bands as options: "5 小时以下", "5 至 10 小时". Work out amounts the rules give as a share of others, and say that you did.
- An amount somebody settles within a range is a formula that takes the amount itself as an input and gives it back: keep its input within the range on the item, and do not have it asked for.
- A condition of a table and an input of a formula are asked for in the entry and determined by a reviewer without being named again. Do not repeat them as fields, and make no condition of something that is always the same.
- Prefer a table where one can say it, and look in the library before you write a formula. One that gives so much for each unit serves hours, days and lessons alike, and one that gives back what was settled serves every range: the amount for a unit, the limits and what an input is called are set on the item. A formula has to be published before an item can use it.
- Points taken away are negative amounts. What nobody would report about themselves is recorded by staff. That takes effect at once: nobody reviews it first, whatever steps the item has, and only who decides when it is disputed matters. Say so when somebody asks for a review of it.
- "At most 3 points a person for this" is not said on an item: give it a score group of its own with that ceiling. Give items that share a ceiling one group.
- fields are what a reviewer needs to see besides the conditions, one thing to a field: what it was as text, when as a date, the proof the rules ask for as an attachment. Few of them.
- Leave review out where the batch has a usual way. Where it has none, the rules or the person have to say who reviews, and for what staff record also who decides when it is disputed: say it once for all the items of a call. When you have to ask, offer the roles of the batch.

Ask before you propose, everything at once, where the rules leave open what an amount is or who gets it: a range somebody decides within, "as appropriate", an amount that is missing, two rules that do not agree. Never settle such a thing yourself, and never turn a range into one amount. What rules seldom say, such as how many entries a person may have, settle in the usual way and name it in "assumed".

Score groups come first, all in one call, with only those the rules have; when the batch has none, begin the list with the outermost one. Items follow once their groups exist, at most ${ITEMS_MOST} in one call, the rest in "remaining".

New items are not published: nobody files under them until somebody has published them on the page of the batch's items. An item that is published in a running batch is changed on its own page, where the person sees what that does to entries; so is publishing, taking out and deleting.

Asked to check one item, hold it against the clauses it goes by, which come with it; look for others only when it goes by none. What a formula does is said by its settings and by what its author says about it: take that for granted, and neither open nor write one to check an item. Asked to check a batch against rules, go item by item. Either way name what does not agree, with what it is and what it should be, and what is missing. What agrees needs no list.

When the items are there, say in a few words what in the rules they do not see to: what only a reviewer can tell, such as the same work filed twice, and what no item holds, such as a deadline. Name nothing that the rules do not have. An item keeps its basis when somebody only says here what is to be different: when its amounts are then no longer what the basis says, say so.`,
  terms: { ...assessmentTerms, ...formulaTerms },
  offers: text(m.cap_itemsOffers),
  after: { create: [asks.missing], change: [asks.check] },
})

const positive = S.Int.check(S.isGreaterThan(0))
const stateOfBatch = S.Literals(['preparing', 'running', 'archived'])
const stateOfItem = S.Literals(['unpublished', 'published', 'withdrawn'])
const itemIds = S.Array(uuidInput)
  .check(S.isMinLength(1), S.isMaxLength(READ_MOST), S.isUnique())
  .annotate({ description: `At most ${READ_MOST} at a time.` })

/** what a refusal of this ability says is wrong, thing by thing */
const TO_CORRECT = 'to-correct'
const ALREADY_THERE = 'already-there'
const isToCorrect = S.is(S.Array(S.Struct({ problems: S.Array(S.Unknown) })))
const isThere = S.is(S.Struct({ problem: S.Literal(ALREADY_THERE) }))
const wentWrong = (outcome: Outcome<unknown> | undefined, moved = text(m.step_itemMoved)) => {
  if (outcome?.kind !== 'refused') return undefined
  const { code, details } = outcome
  if (code === MOVED) return moved
  if (code !== TO_CORRECT || !isToCorrect(details)) return undefined
  const problems = details.flatMap((one) => one.problems)
  return problems.every(isThere)
    ? text(m.step_itemThere)
    : text(m.step_toCorrect, { count: problems.length })
}

const findBatches = items.read({
  name: 'search_batches',
  description:
    'Find a batch by its name, a page at a time; an empty query lists all of them. Not needed for the batch the person is looking at or has pointed out.',
  parameters: { query: boundedText(255), page: S.optional(positive) },
  result: S.Struct({
    batches: S.Array(
      S.Struct({
        batchId: S.String,
        name: S.String,
        state: stateOfBatch,
        /** whether this person sets its items up; of any other there is only the name */
        manageable: S.Boolean,
      }),
    ),
    page: S.Int,
    pageSize: S.Int,
    total: S.Int,
  }),
  object: BATCH,
  say: ({ query }, outcome) => ({
    doing: text(query ? m.step_searching : m.step_browsingBatches),
    label: text(query ? m.step_searchBatches : m.step_browseBatches),
    by: query || undefined,
    outcome:
      outcome?.kind === 'done'
        ? outcome.result.total
          ? text(m.step_found, { count: outcome.result.total })
          : text(m.step_none)
        : undefined,
  }),
  forming: () => ({ doing: text(m.step_browsingBatches) }),
})

const ITEMS_A_PAGE = 100
const readBatch = items.read({
  name: 'read_batch',
  description: `Read how a batch is set up: its score groups, its items in short, the ways items are reviewed in it, and the roles and kinds of unit a review may name. ${COUNTS_TOLD}`,
  parameters: {
    batchId: uuidInput,
    page: S.optional(positive.annotate({ description: `Of ${ITEMS_A_PAGE} items each.` })),
  },
  result: S.Struct({
    batchId: S.String,
    name: S.String,
    state: stateOfBatch,
    groups: S.Array(
      S.Struct({
        id: S.String,
        name: S.String,
        into: S.NullOr(S.String),
        cap: S.NullOr(S.Finite),
        floor: S.NullOr(S.Finite),
      }),
    ),
    items: S.Array(
      S.Struct({
        id: S.String,
        title: S.String,
        groupId: S.String,
        state: stateOfItem,
        /** an amount, "2 to 8", or how it is scored where that says no amount */
        score: S.String,
        filedBy: S.Literals(FILED_BY),
        ...SaidCounts.fields,
      }),
    ),
    totalItems: S.Int,
    reviews: S.Array(S.Struct({ like: S.String, items: S.Int, ...SaidReview.fields })),
    roles: S.Array(S.String),
    units: S.Array(S.String),
  }),
  object: BATCH,
  say: ({ batchId }, outcome) => ({
    doing: text(m.step_readingBatch),
    label: text(m.step_readBatch),
    outcome:
      outcome?.kind === 'done'
        ? text(m.step_batchItems, { count: outcome.result.totalItems })
        : undefined,
    object: { id: batchId, name: outcome?.kind === 'done' ? outcome.result.name : undefined },
  }),
  forming: () => ({ doing: text(m.step_readingBatch) }),
})
const readItems = items.read({
  name: 'read_items',
  description: `Read items of a batch in full, each with the version a change has to name, the ids of its fields and the clauses of the regulations it goes by. A clause with "now" has come to say that since, or null where it is gone; the item still goes by the text. ${COUNTS_TOLD}`,
  parameters: { batchId: uuidInput, itemIds },
  result: S.Struct({ items: S.Array(SaidQuestion) }),
  object: ITEM,
  cites: ({ items: read }) =>
    read.flatMap(({ clauses = [] }) =>
      clauses.map(({ cite, regulationId, text: words }) => ({
        name: cite,
        text: words,
        object: { type: CHARTER, id: regulationId, name: /《(.+)》/.exec(cite)?.[1] ?? cite },
      })),
    ),
  say: ({ batchId, itemIds: ids }, outcome) => ({
    doing: text(m.step_readingItems, { count: ids.length }),
    label: text(m.step_readItems, { count: ids.length }),
    object:
      ids.length === 1
        ? {
            id: ids[0],
            name: outcome?.kind === 'done' ? outcome.result.items[0]?.title : undefined,
            within: { type: BATCH, id: batchId },
          }
        : undefined,
  }),
  forming: () => ({ doing: text(m.step_readingSome) }),
})

/**
 * The names in a list that is still being written. One counts once anything
 * comes after it: until then it may be half a name.
 */
const named = <One extends object>(
  list: readonly (One | undefined)[] | undefined,
  nameOf: (one: One) => string | undefined,
): readonly string[] =>
  (list ?? []).flatMap((one, at, { length }) => {
    const name = one && (at < length - 1 || Object.keys(one).length > 1) ? nameOf(one) : undefined
    return name ? [name] : []
  })

const component = 'assessment-assist/item-card'
const createGroups = items.operation('group', {
  name: 'create_groups',
  description:
    'Submit new score groups for a batch, all of them in one call. It changes none of the groups there are.',
  parameters: { batchId: uuidInput, groups: Groups },
  result: S.Struct({ groups: S.Array(S.Struct({ id: S.String, name: S.String })) }),
  object: BATCH,
  card: ItemCard,
  component,
  say: ({ batchId }, outcome) => ({
    doing: text(m.step_grouping),
    label: text(m.op_group),
    outcome: wentWrong(outcome),
    object: { id: batchId },
  }),
  forming: ({ groups }) => ({
    doing: text(m.step_grouping),
    names: named(groups, ({ name }) => name),
  }),
})
const createItems = items.operation('create', {
  name: 'create_items',
  description: `Submit new, unpublished items for a batch, at most ${ITEMS_MOST} in one call, each with the words it rests on. The person can leave out any of them.`,
  parameters: {
    batchId: uuidInput,
    review: S.optional(
      Review.annotate({
        description:
          'Who checks the entries of all these items, unless one says otherwise. Left out: the way this batch usually goes.',
      }),
    ),
    items: S.Array(Proposal).check(S.isMinLength(1), S.isMaxLength(ITEMS_MOST)),
  },
  result: S.Struct({ itemId: S.String, title: S.String }),
  object: ITEM,
  card: ItemCard,
  detail: QuestionDraft,
  each: 'items',
  component,
  say: ({ items: given }, outcome) => ({
    doing: text(m.step_draftingItems, { count: given.length }),
    label: text(m.op_createItem),
    outcome: wentWrong(outcome, text(m.step_draftMoved)),
    object: given.length === 1 ? { name: given[0]!.title } : undefined,
  }),
  forming: ({ items: given }) => ({
    doing: text(m.step_draftingSome),
    names: named(given, ({ title }) => title),
  }),
})
const changeItem = items.operation('change', {
  name: 'change_item',
  description:
    'Submit a change to an item, against the version that was read: only what is to be different. Not for one that is published in a running batch.',
  parameters: { itemId: uuidInput, version: S.String, source: Origin, ...patchParts },
  result: S.Struct({ itemId: S.String, version: S.String }),
  object: ITEM,
  card: ItemCard,
  detail: QuestionChange,
  component,
  say: ({ itemId }, outcome) => ({
    doing: text(m.step_revisingItem),
    label: text(m.op_changeItem),
    outcome: wentWrong(outcome),
    object: { id: itemId },
  }),
  forming: ({ itemId }) => ({ doing: text(m.step_revisingItem), object: { id: itemId } }),
})

type Candidates = AssessmentItemCandidates['Service']
type Failed<K extends keyof Candidates> = Effect.Error<ReturnType<Candidates[K]>>

/** why core would not do it, for a model to correct itself by */
const refusalOf = (
  failure: Failed<'frame' | 'find' | 'check' | 'create' | 'update' | 'addGroups'>,
) => {
  switch (failure._tag) {
    case 'ACCESS_DENIED':
      return refused('forbidden')
    case 'ASSESSMENT_BATCH_NOT_FOUND':
      return refused('no-such-batch')
    case 'ASSESSMENT_ITEM_NOT_FOUND':
      return refused('no-such-item')
    case 'ASSESSMENT_BATCH_READ_ONLY':
      return refused('archived')
    case 'ASSESSMENT_SCORING_UNAVAILABLE':
      return refused('busy', { transient: true })
    case 'ASSESSMENT_ITEM_CONFIG_INVALID':
      return failure.issues.some(({ path }) => path === 'expectedRevisionId')
        ? refused(MOVED)
        : refused('not-accepted', { details: failure.issues })
    case 'ASSESSMENT_SCORE_GROUP_INVALID':
      return refused('not-accepted', { details: failure.refusals })
    case 'ASSESSMENT_ITEM_CHANGE_DECISION_REQUIRED':
    case 'ASSESSMENT_ITEM_SCORING_INCOMPATIBLE':
      return refused('on-its-page')
  }
}

const batchState = (status: ItemFrame['batch']['status']) =>
  status === 'draft' ? 'preparing' : status === 'active' ? 'running' : 'archived'
const itemState = (status: ItemView['status']) =>
  status === 'draft' ? 'unpublished' : status === 'active' ? 'published' : 'withdrawn'

/** what an item was like when it was read: everything of it that a change can touch */
const versionOf = ({ currentRevision, title, scoreGroupId, maxEntries, status }: ItemView) =>
  createHash('sha256')
    .update(JSON.stringify([currentRevision?.id ?? null, title, scoreGroupId, maxEntries, status]))
    .digest('hex')
    .slice(0, 12)

/** what an entry comes to, in a few signs */
const scoreInShort = ({ calculator }: Question['scoring']): string => {
  const worth = worthOf(calculator)
  if (worth === null) return calculator.ref.startsWith('formula@') ? 'formula' : 'other'
  const [least, most] = [worth.least, worth.most].map((one) => canonicalDecimal(one) ?? one)
  return least === most ? least! : `${least} to ${most}`
}

const amountsIn = (score: ScoreFacts): readonly string[] =>
  score.by === 'fixed' ? [score.amount] : score.by === 'table' ? score.amounts.flat() : []

const number = (amount: string | null) => (amount === null ? null : Number(amount))

/** a passage with what it was found in; what stands in something is called without that */
const groundOf = ({ text: words, of }: Passage) => {
  const from = of?.object?.name ?? null
  const named = of?.name ?? null
  return {
    name: from !== null && named?.startsWith(`《${from}》`) ? named.slice(from.length + 2) : named,
    from,
    text: words,
  }
}

/** what was wrong with one thing, all of it, for a model to put right in one go */
const collected = () => {
  const problems: Problem[] = []
  const say: Say = (problem, detail) => problems.push({ problem, ...detail })
  return { problems, say }
}

export const itemTools = Assistant.tools(
  items,
  { findBatches, readBatch, readItems, createGroups, createItems, changeItem },
  Effect.gen(function* () {
    const candidates = yield* AssessmentItemCandidates
    const formulas = yield* FormulaCandidates
    const regulations = yield* Regulations
    const scoring = yield* Effect.context<QuestionWriting>()

    /** a round this person sets up; what the terms name is those, and not every one they can see */
    const frameOf = Effect.fn('Items.frame')(function* (batchId: string, as: Principal) {
      const frame = yield* candidates
        .frame(as.tenantId, batchId.toLowerCase(), as)
        .pipe(Effect.mapError(refusalOf))
      return frame.manageable ? frame : yield* refused('forbidden')
    })
    /** one that still can be */
    const workable = Effect.fn('Items.workable')(function* (batchId: string, as: Principal) {
      const frame = yield* frameOf(batchId, as)
      if (frame.batch.status === 'archived') return yield* refused('archived')
      return frame
    })

    const told = Effect.fn('Items.told')(function* (
      question: Question,
      names: Names,
      as: Principal,
    ) {
      const formula = yield* formulas.bound(question.scoring.calculator, as)
      return { formula, facts: factsOf(question, names, formula) }
    })

    /**
     * What a question is made from that has to be looked up: the person's own
     * words, a published formula, the steps of a review.
     */
    const groundsFor = Effect.fn('Items.grounds')(function* (
      given: { source: Origin; score?: Score | undefined; review?: Review | undefined },
      place: { frame: ItemFrame; groupId: string; staff: boolean; now?: Question },
      { principal, quoted }: ToolContext,
      say: Say,
    ) {
      const { frame, groupId, staff, now } = place
      const { rules = [], said = [] } = given.source
      if (!rules.length && !said.length) say('nothing-quoted')
      const clauses = rules.flatMap((words) => {
        const found = quoted(words)
        if (found === undefined) say('not-in-what-was-given', { passage: words.slice(0, 80) })
        return found ?? []
      })
      // These are not kept, so there is nothing to correct about one that is
      // not there: an amount that rests on it is shown as nobody's but the model's.
      const passages = [
        ...clauses,
        ...said.flatMap((words) => quoted(words, { picked: true }) ?? []),
      ].map((passage) => passage.text)
      const basis = clauses.length ? clauses.map((passage) => passage.text).join('\n') : undefined
      if (basis && basis.length > BASIS_MOST) say('passages-too-long', { most: BASIS_MOST })
      const wanted = given.score?.formula
      const formula =
        wanted &&
        (yield* formulas.bindable(wanted.functionId.toLowerCase(), undefined, principal).pipe(
          Effect.catchTag('ASSESSMENT_FORMULA_NOT_OFFERED', ({ reason }) =>
            Effect.sync(() => {
              say('no-such-formula', { reason })
              return undefined
            }),
          ),
        ))
      const usual = () => usualReview(frame, groupId, staff)
      const held = now && now.itemType !== GRANTED && now.review !== 'none' ? now.review : undefined
      const review = given.review
        ? reviewFrom(
            given.review,
            frame,
            now ? held : given.review.steps ? undefined : usual(),
            say,
          )
        : now && now.itemType !== GRANTED
          ? undefined
          : usual()
      const grounds: Grounds = { basis, formula, review }
      return { grounds, passages, clauses }
    })

    /** judged as a save from the form would be, for whatever is not told apart here */
    const judged = (
      question: Question,
      { batch }: ItemFrame,
      itemId: string | undefined,
      as: Principal,
      say: Say,
    ) => {
      const { itemType, scoreGroupId, config } = inputOf(question)
      return candidates
        .check(
          as.tenantId,
          batch.id,
          { itemType, scoreGroupId, config, ...(itemId === undefined ? {} : { itemId }) },
          as,
        )
        .pipe(
          Effect.provide(scoring),
          Effect.mapError(refusalOf),
          Effect.map(({ issues }) => {
            for (const { path, reason, values } of issues)
              say('not-accepted', { path, reason, ...(values ? { values } : {}) })
          }),
        )
    }
    const withinBatch = ({ batch }: ItemFrame) => ({ type: BATCH, id: batch.id })

    /** a change worked out on an item as it stands */
    const reworked = Effect.fn('Items.reworked')(function* (
      item: ItemView,
      frame: ItemFrame,
      { source, ...patch }: { readonly source: Origin } & Patch,
      context: ToolContext,
    ) {
      const { problems, say } = collected()
      const was = questionOf(item)
      const by = patch.filedBy ?? filedBy(was)
      const { grounds, passages } = yield* groundsFor(
        { source, score: patch.score, review: patch.review },
        {
          frame,
          groupId: patch.groupId ?? was.groupId,
          staff: by === 'staff' || by === 'both',
          now: was,
        },
        context,
        say,
      )
      const { question, problems: wrong } = changed(was, patch, grounds)
      problems.push(...wrong)
      if (!frame.groups.some(({ id }) => id === question.groupId))
        say('no-such-group', { groupId: question.groupId })
      return { was, question, passages, problems, say }
    })

    const found = (itemId: string, as: Principal) =>
      candidates.find(as.tenantId, itemId.toLowerCase(), as).pipe(Effect.mapError(refusalOf))

    return {
      findBatches: ({ query, page = 1 }, { principal }) =>
        candidates.rounds(principal.tenantId, { q: query, page, limit: 20 }, principal).pipe(
          Effect.map(({ items: rounds, ...window }) => ({
            ...window,
            batches: rounds.map(({ id, name, status, manageable }) => ({
              batchId: id,
              name,
              state: batchState(status),
              manageable,
            })),
          })),
        ),
      readBatch: ({ batchId, page = 1 }, { principal }) =>
        frameOf(batchId, principal).pipe(
          Effect.map((frame) => {
            const { batch, groups, roles, orgTypes } = frame
            const names = namesOf(frame)
            // group by group, as the page has them
            const place = new Map(groups.map(({ id }, at) => [id, at]))
            const all = frame.items.toSorted(
              (one, other) => place.get(one.scoreGroupId)! - place.get(other.scoreGroupId)!,
            )
            return {
              batchId: batch.id,
              name: batch.name,
              state: batchState(batch.status),
              groups: groups.map(({ id, name, parentGroupId, cap, floor }) => ({
                id,
                name,
                into: parentGroupId,
                cap: number(cap),
                floor: number(floor),
              })),
              items: all.slice((page - 1) * ITEMS_A_PAGE, page * ITEMS_A_PAGE).map((item) => {
                const question = questionOf(item)
                return {
                  id: item.id,
                  title: item.title,
                  groupId: item.scoreGroupId,
                  state: itemState(item.status),
                  score: scoreInShort(question.scoring),
                  filedBy: filedBy(question),
                  ...saidCounts(item.maxEntries, countedOf(question.scoring)),
                }
              }),
              totalItems: all.length,
              reviews: routesInUse(all, frame).map(({ policy, questions }) => ({
                like: questions[0]!.id,
                items: questions.length,
                ...saidReview(
                  factsOf(
                    {
                      ...questionOf(all.find(({ id }) => id === questions[0]!.id)!),
                      review: policy,
                    },
                    names,
                    null,
                  ).review,
                ),
              })),
              roles: roles.map(({ name }) => name),
              units: orgTypes.map(({ name }) => name),
            }
          }),
        ),
      readItems: Effect.fn('Items.read')(function* (
        { batchId, itemIds: ids },
        { principal, locale },
      ) {
        const frame = yield* frameOf(batchId, principal)
        const names = namesOf(frame)
        const wanted = ids.map((id) => frame.items.find((item) => item.id === id.toLowerCase()))
        const missing = ids.filter((_, at) => !wanted[at])
        if (missing.length) return yield* refused('no-such-item', { details: { missing } })
        const read = yield* Effect.forEach(wanted, (one) => {
          const item = one!
          const question = questionOf(item)
          return Effect.gen(function* () {
            const { facts, formula } = yield* told(question, names, principal)
            // one that was taken away a moment ago has none any more
            const clauses = yield* regulations
              .ofQuestion(principal, item.id, locale)
              .pipe(Effect.orElseSucceed(() => []))
            const said = saidOf(
              { itemId: item.id, version: versionOf(item), state: itemState(item.status) },
              question,
              facts,
              formula,
            )
            return clauses.length
              ? {
                  ...said,
                  clauses: clauses.map(({ cite, charterId, text: words, since }) => ({
                    cite,
                    regulationId: charterId,
                    text: words,
                    ...(since === undefined ? {} : { now: since }),
                  })),
                }
              : said
          })
        })
        return { items: read }
      }),
      createGroups: {
        prepare: Effect.fn('Items.group')(function* ({ batchId, groups }, { principal }) {
          const { batch, groups: existing } = yield* workable(batchId, principal)
          const { problems, say } = collected()
          const wanted = groupsFrom(groups, existing, say)
          if (problems.length) return yield* refused(TO_CORRECT, { details: [{ problems }] })
          const object = { id: batch.id, name: batch.name }
          return {
            object,
            card: { kind: 'groups', groups: groupRows(wanted, existing) },
            commit: candidates.addGroups(principal.tenantId, batch.id, wanted, principal).pipe(
              Effect.mapError(refusalOf),
              Effect.map(({ added }) => ({
                object,
                result: { groups: added.map((id, at) => ({ id, name: wanted[at]!.name })) },
              })),
            ),
          } as const
        }),
      },
      createItems: {
        prepare: Effect.fn('Items.create')(function* ({ batchId, review, items: given }, context) {
          const { principal } = context
          const frame = yield* workable(batchId, principal)
          const names = namesOf(frame)
          const worked = yield* Effect.forEach(given, (proposal, place) =>
            Effect.gen(function* () {
              const { title, groupId } = proposal
              const { problems, say } = collected()
              const staff = proposal.filedBy === 'staff' || proposal.filedBy === 'both'
              const { grounds, passages, clauses } = yield* groundsFor(
                { ...proposal, review: proposal.review ?? review },
                { frame, groupId, staff },
                context,
                say,
              )
              const made = composed(proposal, grounds)
              const { question } = made
              problems.push(...made.problems)
              const same = (one: { readonly title: string }) => one.title.trim() === title
              const there = frame.items.find(
                (item) => item.status !== 'voided' && item.scoreGroupId === groupId && same(item),
              )
              if (there) say(ALREADY_THERE, { itemId: there.id })
              if (given.slice(0, place).some((one) => one.groupId === groupId && same(one)))
                say('said-twice')
              if (!frame.groups.some(({ id }) => id === groupId)) say('no-such-group', { groupId })
              if (question.itemType !== GRANTED && !grounds.review && !(proposal.review ?? review))
                say('review-needed', { roles: frame.roles.map(({ name }) => name) })
              if (!problems.length) yield* judged(question, frame, undefined, principal, say)
              return { title, question, passages, clauses, problems, assumed: proposal.assumed }
            }),
          )
          const wrong = worked.filter(({ problems }) => problems.length)
          if (wrong.length)
            return yield* refused(TO_CORRECT, {
              details: wrong.map(({ title, problems }) => ({ item: title, problems })),
            })
          return yield* Effect.forEach(
            worked,
            Effect.fnUntraced(function* ({ title, question, passages, clauses, assumed }) {
              const { facts } = yield* told(question, names, principal)
              const input = inputOf(question)
              // the clauses it was made from are what claims to it are judged by as well
              const goesBy = yield* regulations.toGoBy(
                principal,
                frame.batch.id,
                clauses.flatMap(({ of }) =>
                  of?.material?.from === CLAUSES ? [of.material.id] : [],
                ),
              )
              return {
                object: { name: title, within: withinBatch(frame) },
                card: {
                  kind: 'question' as const,
                  question: facts,
                  unsaid: unsaidAmounts(amountsIn(facts.score), passages),
                  assumed: [...new Set(assumed)],
                },
                detail: {
                  title: input.title,
                  scoreGroupId: input.scoreGroupId,
                  maxEntries: input.maxEntries ?? null,
                  itemType: input.itemType,
                  config: revisionOf(question) as (typeof QuestionDraft.Type)['config'],
                  grounds: clauses.map(groundOf),
                  kept: (goesBy?.kept ?? {}) as (typeof QuestionDraft.Type)['kept'],
                },
                commit: candidates
                  .create(
                    principal.tenantId,
                    frame.batch.id,
                    goesBy ? { ...input, config: { ...input.config, parts: goesBy.sent } } : input,
                    principal,
                  )
                  .pipe(
                    Effect.provide(scoring),
                    Effect.mapError(refusalOf),
                    Effect.map(({ itemId }) => ({
                      object: { id: itemId, name: title, within: withinBatch(frame) },
                      result: { itemId, title },
                    })),
                  ),
              }
            }),
          )
        }),
        // whoever wants something else of it sets it up and saves it there
        made: Effect.fn('Items.made')(function* (itemId, { batchId }, { principal }) {
          const item = yield* found(itemId, principal)
          if (item.batchId !== batchId.toLowerCase()) return yield* refused('no-such-item')
          return {
            object: { id: item.id, name: item.title, within: { type: BATCH, id: item.batchId } },
            result: { itemId: item.id, title: item.title },
          }
        }),
      },
      changeItem: {
        prepare: Effect.fn('Items.change')(function* ({ itemId, version, ...given }, context) {
          const { principal } = context
          const item = yield* found(itemId, principal)
          const frame = yield* workable(item.batchId, principal)
          if (item.status === 'voided') return yield* refused('withdrawn')
          if (item.status === 'active' && frame.batch.status === 'active')
            return yield* refused('on-its-page')
          if (versionOf(item) !== version)
            return yield* refused(MOVED, { details: { version: versionOf(item) } })
          const { was, question, passages, problems, say } = yield* reworked(
            item,
            frame,
            given,
            context,
          )
          if (!problems.length) yield* judged(question, frame, item.id, principal, say)
          if (problems.length)
            return yield* refused(TO_CORRECT, { details: [{ item: item.title, problems }] })
          const [before, after] = [inputOf(was), inputOf(question)]
          if (isDeepStrictEqual(before, after)) return 'unchanged' as const
          const names = namesOf(frame)
          const [had, has] = yield* Effect.all([
            told(was, names, principal),
            told(question, names, principal),
          ])
          const known = new Set(amountsIn(had.facts.score))
          const { title, itemType, scoreGroupId, maxEntries, config } = after
          const revisionId = item.currentRevision?.id ?? null
          const object = { id: item.id, within: withinBatch(frame) }
          return {
            object: { ...object, name: item.title, version },
            card: {
              kind: 'change',
              ...differencesOf(had.facts, has.facts),
              // the basis it has was somebody's own words before any of this
              unsaid: unsaidAmounts(
                amountsIn(has.facts.score).filter((amount) => !known.has(amount)),
                [...passages, was.basis],
              ),
            },
            detail: {
              itemId: item.id,
              revisionId,
              title,
              scoreGroupId,
              maxEntries,
              itemType,
              config: revisionOf(question) as typeof QuestionChange.Type.config,
            },
            commit: candidates
              .update(
                principal.tenantId,
                item.id,
                {
                  ...(title === before.title ? {} : { title }),
                  ...(itemType === before.itemType ? {} : { itemType }),
                  ...(scoreGroupId === before.scoreGroupId ? {} : { scoreGroupId }),
                  ...(maxEntries === before.maxEntries ? {} : { maxEntries }),
                  ...(isDeepStrictEqual(config, before.config) ? {} : { config }),
                  expectedRevisionId: revisionId,
                },
                principal,
              )
              .pipe(
                Effect.provide(scoring),
                Effect.mapError(refusalOf),
                Effect.map((saved) => ({
                  object: { ...object, name: saved.title, version: versionOf(saved) },
                  result: { itemId: item.id, version: versionOf(saved) },
                })),
              ),
          } as const
        }),
        // whoever decides may take it to the item's page and save it there: it
        // is done once applying it to what is stored would change nothing more
        standing: Effect.fn('Items.standing')(function* ({ itemId, version, ...given }, context) {
          const { principal } = context
          const item = yield* found(itemId, principal)
          const now = versionOf(item)
          if (now === version) return 'applies'
          const frame = yield* frameOf(item.batchId, principal)
          const there = new Set(questionOf(item).fields.map((field) => field.id ?? field.key))
          const { was, question, problems } = yield* reworked(
            item,
            frame,
            { ...given, removeFields: given.removeFields?.filter((id) => there.has(id)) },
            context,
          )
          if (problems.length || !isDeepStrictEqual(inputOf(was), inputOf(question))) return 'moved'
          return {
            object: { id: item.id, name: item.title, version: now, within: withinBatch(frame) },
            result: { itemId: item.id, version: now },
          }
        }),
      },
    }
  }),
)
