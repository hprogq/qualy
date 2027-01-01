import { Context } from 'effect'
import type { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { ItemNotFound } from '@qualy/plugin-assessment/errors'
import type { ShownQuestion } from '@qualy/plugin-assessment/plugin'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { CharterNotFound, CharterRefused, CharterUploadRefused } from './errors.ts'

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

/** a clause somebody chose, by what it is called where they chose it as well */
export interface ChosenClause extends Omit<CitedClause, 'questions'> {
  readonly name: string
}

/** a clause a question goes by, in the words it had when somebody chose it */
export interface HeldClause extends Omit<CitedClause, 'questions'> {
  /**
   * What became of it in the edition in force, if that is another one and
   * does not say the same: what it says there, or null where it has no such
   * clause any more. A question goes by its own words until somebody changes that.
   */
  readonly since?: string | null
}

export interface RegulationPage {
  readonly charterId: string
  readonly charter: string
  readonly clauses: readonly Pick<CitedClause, 'cite' | 'clauseId' | 'topic' | 'text' | 'under'>[]
  /** which clause the next page begins with, counted from 0; null at the end */
  readonly next: number | null
  /** all of the charter is there for the reader, and not only what their questions go by */
  readonly whole: boolean
  /** it holds no longer */
  readonly withdrawn: boolean
}

/** one charter among those somebody may look into */
export interface ListedCharter {
  readonly charterId: string
  readonly charter: string
  /** its number among the papers of the institution */
  readonly code: string | null
  /** whose it is; only said to whoever keeps charters */
  readonly unit: string | null
  /** `draft` was brought in and never published, `upcoming` holds from a day that is still to come */
  readonly standing: 'in-force' | 'upcoming' | 'withdrawn' | 'draft'
  readonly publishedAt: Date | null
  /** for a `draft`, how far it has got and what it waits for */
  readonly progress?: {
    readonly state: 'waiting' | 'reading' | 'locked' | 'failed' | 'proofreading'
    readonly pagesRead: number
    readonly pagesTotal: number | null
    /** places that could not be read for sure, and nobody has settled */
    readonly doubts: number
  }
}

/** where a file somebody has goes in: among the charters of a unit, or on top of one that is there */
export type IntoLibrary = { readonly unitId: string } | { readonly charterId: string }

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
    /**
     * The charters there are, by name and standing, a page at a time: those
     * that hold no longer as well, and for their keepers those nobody has
     * published yet, which come last.
     */
    readonly list: (
      as: Principal,
      asked: { readonly page: number },
    ) => Effect.Effect<{
      readonly items: readonly ListedCharter[]
      readonly total: number
      readonly pages: number
    }>
    /** the units somebody keeps charters for, from the top down: where they may bring a file in */
    readonly units: (as: Principal) => Effect.Effect<
      readonly {
        readonly id: string
        readonly name: string
        readonly above: string | null
      }[]
    >
    /**
     * Brings a file of somebody's own space into the library. What comes back
     * says where it goes, and nothing is done before `commit` is run, in the
     * transaction of whoever asks. It is a draft from then on, which is read
     * in the background and holds for nobody until a person publishes it.
     */
    readonly bringIn: (
      as: Principal,
      attachmentId: string,
      to: IntoLibrary,
    ) => Effect.Effect<
      {
        readonly unit: string
        /** the charter it is to be the next edition of */
        readonly charter: string | null
        readonly commit: Effect.Effect<
          { readonly charterId: string; readonly editionId: string },
          AccessDenied | CharterNotFound | CharterRefused | CharterUploadRefused
        >
      },
      AccessDenied | CharterNotFound | CharterRefused
    >
    /** one charter from a clause on, as much as is read at a time */
    readonly read: (
      as: Principal,
      charterId: string,
      asked: { readonly from: number; readonly locale: SupportedLocale },
    ) => Effect.Effect<RegulationPage, CharterNotFound>
    /**
     * Clauses somebody chose to hand on, each with all that stands under it,
     * in the order they were chosen. What they may not read, or is not there,
     * is left out. One chosen for a round is there for whoever runs that.
     */
    readonly chosen: (
      as: Principal,
      ids: readonly { readonly id: string; readonly batchId?: string | undefined }[],
      locale: SupportedLocale,
    ) => Effect.Effect<readonly ChosenClause[]>
    /**
     * What a question of a round has to be given for it to go by these
     * clauses: as a version of it keeps them, and as they are sent with it.
     * Null where the round may go by none of them.
     */
    readonly toGoBy: (
      as: Principal,
      batchId: string,
      clauseIds: readonly string[],
    ) => Effect.Effect<{
      readonly kept: Readonly<Record<string, unknown>>
      readonly sent: Readonly<Record<string, unknown>>
    } | null>
    /** the clauses one question goes by, for whoever it is shown to */
    readonly ofQuestion: (
      as: Principal,
      itemId: string,
      locale: SupportedLocale,
    ) => Effect.Effect<readonly HeldClause[], ItemNotFound>
  }
>()('@qualy/plugin-assessment-basis/Regulations') {}
