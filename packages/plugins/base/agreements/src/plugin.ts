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

export type Answer = 'agreed' | 'declined'

/** one line of what somebody would agree to */
export interface AgreementLine {
  /** the condition it says, by its key; null for one that is only said */
  readonly key: string | null
  readonly text: string
}

/** what somebody is told before they answer, in their language */
export interface AgreementTold {
  /** the question, as whatever asks it is headed */
  readonly title: string
  /** what they would be agreeing to, in a sentence or two */
  readonly says: string
  readonly facts: readonly { readonly name: string; readonly lines: readonly AgreementLine[] }[]
  /** what becomes of it when somebody who agreed no longer does */
  readonly ends: string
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
  readonly told: (tenantId: string, locale: SupportedLocale) => Effect.Effect<AgreementTold>
  /** somebody answered, told in the transaction that writes it down */
  readonly answered?: (
    who: { readonly tenantId: string; readonly userId: string },
    answer: Answer,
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
