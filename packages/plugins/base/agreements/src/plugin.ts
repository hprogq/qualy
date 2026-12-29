import type { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { Orm, QueryFailed } from '@qualy/plugin-database/server'
import { ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'
import type { Principal } from '@qualy/rbac-contract'
import type { Text } from '@qualy/text'

// Things a person says yes or no to for themselves, declared by whoever needs
// the answer.
//
// Each is asked by itself, once, after somebody signed in, and again only
// when it has come to mean something they have not been shown. What it is
// about, whom it concerns and what an answer changes are its plugin's; this
// keeps the answers, asks the question, and shows everybody their own.

/**
 * Yes to all of it, no to all of it, or no to what has come to it since they
 * agreed: that goes on as it was, and what is new does not begin.
 */
export type Answer = 'agreed' | 'declined' | 'kept'

/** one line of what somebody would agree to */
export interface AgreementLine {
  /** the condition it says, by its key; null for one that is only said */
  readonly key: string | null
  readonly text: string
}

/** what somebody is told before they answer, in their language */
export interface AgreementTold {
  /** its name in full, which it has whether somebody reads it first or once more */
  readonly title: string
  /** what they would be agreeing to, in a sentence or two */
  readonly says: string
  readonly facts: readonly { readonly name: string; readonly lines: readonly AgreementLine[] }[]
  /** what saying no comes to */
  readonly declined: string
  /** what becomes of it when somebody who agreed no longer does */
  readonly ends: string
  /** when this takes effect, or since when it has */
  readonly from: Date
}

export interface AgreementSide {
  /**
   * What an answer rests on now, each by what makes it the same one. Whoever
   * answered is asked again as soon as one is here they were not shown.
   * Asked of everybody with every page, so this and `concerns` are quick.
   */
  readonly conditions: (tenantId: string) => Effect.Effect<readonly string[]>
  /** whether there is anything here for this person to say something to */
  readonly concerns: (principal: Principal) => Effect.Effect<boolean>
  /**
   * By what they agreed to before: whoever agreed to all that is in force may
   * be told of what is to take its place, and of nothing besides.
   */
  readonly told: (
    tenantId: string,
    locale: SupportedLocale,
    agreed: readonly string[],
  ) => Effect.Effect<AgreementTold>
  /**
   * Whether what somebody agreed to earlier is still enough to go on with,
   * now that there is more to it. Where nothing says so it is all or nothing.
   */
  readonly suffices?: (tenantId: string, agreed: readonly string[]) => Effect.Effect<boolean>
  /**
   * When it stops being enough, where that was said beforehand; null where it
   * goes on for good, or is not enough already.
   */
  readonly lapses?: (tenantId: string, agreed: readonly string[]) => Effect.Effect<Date | null>
  /**
   * Somebody agreed to all of it, or to none of it any more; told in the
   * transaction that writes it down. Keeping to what they had agreed to
   * changes nothing, and is not told.
   */
  readonly answered?: (
    who: { readonly tenantId: string; readonly userId: string },
    answer: Exclude<Answer, 'kept'>,
    at: Date,
  ) => Effect.Effect<void, QueryFailed, Orm>
}

export interface Agreement<R = never> {
  /** what answers are kept under */
  readonly code: string
  /** what it is called among everything somebody agreed to */
  readonly name: Text
  /** by the name icons go by */
  readonly icon: string
  readonly order?: number
  /** runs once while the catalog builds, taking what it needs from the running graph */
  readonly bind: Effect.Effect<AgreementSide, never, R>
}

export const AgreementPoint = ExtensionPoint.make<Agreement<unknown>>(
  '@qualy/plugin-agreements/agreements',
  { phase: 'runtime' },
)

export const Agreements = {
  /** declares something people say yes or no to for themselves */
  ask: <R>(agreement: Agreement<R>): PluginFeature => Plugin.contribute(AgreementPoint, agreement),
}
