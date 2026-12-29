import { Context } from 'effect'
import type { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { ShownQuestion } from '@qualy/plugin-assessment/plugin'
import type { Principal } from '@qualy/rbac-contract'
import type { CharterNotFound } from './errors.ts'

// What other plugins may have of the regulations of an institution.

/** a clause by the one name it has among all of them */
export interface CitedClause {
  /** the charter in its marks, and the clause after it: 《…》第六条 */
  readonly cite: string
  readonly clauseId: string
  readonly charterId: string
  readonly charter: string
  /** what it is about, in a few words; empty where nobody says */
  readonly topic: string
  /** what it says, in Markdown; the beginning of it, where it is very long */
  readonly text: string
  /** what it is a part of, the outermost first: a line of a list says little by itself */
  readonly under: readonly string[]
  /** the questions the reader is shown that go by it */
  readonly questions: readonly ShownQuestion[]
}

export interface RegulationPage {
  readonly charterId: string
  readonly charter: string
  readonly clauses: readonly Pick<CitedClause, 'cite' | 'clauseId' | 'topic' | 'text' | 'under'>[]
  /** which clause the next page begins with, counted from 0; null at the end */
  readonly next: number | null
  /** all of the charter is there for the reader, and not only what their questions go by */
  readonly whole: boolean
}

/**
 * The regulations as far as somebody may read them: everything that comes to
 * them as a keeper of charters, and the clauses the questions they are shown
 * go by. Nobody is told of the rest, not even that there is any.
 */
export class Regulations extends Context.Service<
  Regulations,
  {
    /** the clauses that answer a question best, the best first */
    readonly find: (
      as: Principal,
      asked: {
        readonly question: string
        readonly most: number
        /** what it is asked for, which has an allowance of its own: a conversation, say */
        readonly subject: string
        readonly locale: SupportedLocale
      },
    ) => Effect.Effect<readonly CitedClause[]>
    /** one charter from a clause on, as much as is read at a time */
    readonly read: (
      as: Principal,
      charterId: string,
      asked: { readonly from: number; readonly locale: SupportedLocale },
    ) => Effect.Effect<RegulationPage, CharterNotFound>
  }
>()('@qualy/plugin-assessment-basis/Regulations') {}
