import { Context, Effect, Layer } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { type Contributed, ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'
import { announce } from '../live/events.ts'
import type { BasisText } from './basis.ts'

// What somebody who looked at the material before has to say about it, for
// whoever judges the claim.
//
// Where it comes from is its plugin's business. Here it is only given a
// shape the review desk can draw: what stands beside which field, what became
// of each condition, and where in the material to look. It decides nothing,
// and says so little of itself that nothing here knows how to turn it into a
// decision: there is no total, no verdict and no recommendation.

/** a place in the material somebody can be shown */
export interface Spot {
  readonly attachmentId: string
  /** from 1; for a file without pages, 1 */
  readonly page: number
  /** left, top, right and bottom in thousandths of the page; null where only the page is known */
  readonly place: readonly [number, number, number, number] | null
  /** what stands there, as it stands there */
  readonly words: string
}

/** what the material says beside what was filed */
export interface FieldMark {
  /** the field's key; `subject` for whose material it is */
  readonly field: string
  readonly says:
    | 'same'
    | 'differs'
    /** the material does not say, or not so that it can be told */
    | 'unsaid'
  /** what the material has instead, in its own words */
  readonly found: string | null
  /** one sentence where the words alone would not be understood */
  readonly note: string | null
  readonly at: readonly Spot[]
}

export interface ConditionMark {
  /** which of the things the question is judged by (`BasisText`) */
  readonly basisId: string
  /** as it read when it was looked at */
  readonly text: string
  readonly says: 'met' | 'unmet' | 'unclear'
  readonly note: string
  readonly at: readonly Spot[]
}

/** what became of a word somebody left before */
export interface AnswerMark {
  /** the earlier word it answers (`EarlierWord`) */
  readonly wordId: string
  readonly says: 'settled' | 'open' | 'unclear'
  readonly note: string
  readonly at: readonly Spot[]
}

/** something about the material itself, whatever was filed */
export interface Notice {
  readonly kind: 'void' | 'expired' | 'sample' | 'partial' | 'corrected' | 'altered'
  readonly note: string
  readonly at: readonly Spot[]
}

/** another claim of the same person's, held against this one */
export interface RepeatMark {
  /** which of their claims */
  readonly entryId: string
  readonly says:
    /** the same thing, handed in there as well */
    | 'same'
    /** another part of the same thing: another stage of it, another level, another standing in it */
    | 'stage'
    /** another time of what is done again and again: another year, another day */
    | 'series'
    /** they come near each other, and there is too little to tell by */
    | 'unclear'
  /** what they have in common and in what they differ, in one sentence */
  readonly note: string | null
  /** numbers that stand in both of them, figure by figure */
  readonly numbers: readonly string[]
}

/** something a question is judged by: a `BasisText`, or the rule written on the question itself */
export interface WorkedOutBy {
  /** the text's own, and `rule` for the rule */
  readonly id: string
  readonly kind: 'rule' | BasisText['kind']
}

/** a value a determination could take, for the reviewer to take or leave */
export interface ProposedValue {
  readonly determinationId: string
  readonly value: string | number | boolean
  /** why: in one sentence, and by which of the things the question is judged by */
  readonly note: string | null
  readonly by: readonly WorkedOutBy[]
  readonly at: readonly Spot[]
}

/** what was not looked at, and why, as a code its source has words for */
export interface Unread {
  readonly attachmentId: string
  readonly why: 'locked' | 'kind' | 'too-long' | 'broken' | 'unreadable'
  /** how many pages were looked at all the same */
  readonly pages: number
}

/** how far somebody has come who is still at it, for whoever waits for what they find */
export interface Progress {
  /** what they are doing just now, in a few words */
  readonly says: string
  /** how many pieces of the work are done, of all there are; `of` is 0 while that is not known */
  readonly done: number
  readonly of: number
}

export interface Advice {
  /** who it is from: a code, for telling two of them apart */
  readonly source: string
  /** what it stands under at the desk */
  readonly name: string
  /** how far it is to be trusted, said beneath it wherever it is shown */
  readonly caution: string | null
  readonly state:
    /** somebody is at it; what is there already is there */
    | 'working'
    | 'ready'
    /** it came to nothing, and will not come */
    | 'failed'
  /** null once nobody is at it any more */
  readonly progress: Progress | null
  /** changes with everything it says */
  readonly mark: string
  /** how many of the same person's other claims it was held against; null where it was against none */
  readonly compared: number | null
  /** one sentence about all of it, where it has little to say and this is why */
  readonly note: string | null
  readonly fields: readonly FieldMark[]
  readonly conditions: readonly ConditionMark[]
  readonly answers: readonly AnswerMark[]
  readonly notices: readonly Notice[]
  readonly values: readonly ProposedValue[]
  /** the claims it may repeat, those that surely do first */
  readonly repeats: readonly RepeatMark[]
  readonly unread: readonly Unread[]
}

export interface Adviser {
  /**
   * In the language of whoever reads it; null where it has nothing to do with
   * this round, and nobody need know.
   */
  readonly of: (
    tenantId: string,
    instanceId: string,
    locale: SupportedLocale,
  ) => Effect.Effect<Advice | null>
  /** a reviewer has it open: whatever is still to be done is done first */
  readonly wanted: (tenantId: string, instanceId: string) => Effect.Effect<void>
}

/** an adviser has something else to say than before; told in the transaction that writes it down */
export const adviceChanged = (tenantId: string, batchId: string) =>
  announce(tenantId, batchId, [{ kind: 'advice-changed' }])

export interface AdviserRegistration<R = never> {
  readonly bind: Effect.Effect<Adviser, never, R>
}

export const AdvisersPoint = ExtensionPoint.make<AdviserRegistration<unknown>>(
  '@qualy/plugin-assessment/advisers',
  { phase: 'runtime' },
)

export class Advisers extends Context.Service<Advisers, readonly Adviser[]>()(
  '@qualy/plugin-assessment/Advisers',
) {}

export const bindAdvisers = <R>(contributions: readonly Contributed<AdviserRegistration<R>>[]) =>
  Effect.forEach(contributions, ({ value }) => value.bind)

export const Advising = {
  /** declares that this plugin has something to say to whoever judges a claim */
  adviser: <R>(registration: AdviserRegistration<R>): PluginFeature =>
    Plugin.contribute(AdvisersPoint, registration),

  provider: Plugin.provideExtension(AdvisersPoint, {
    compile: (contributions) => Layer.effect(Advisers, bindAdvisers(contributions)),
  }),
}
