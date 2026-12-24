import { Effect } from 'effect'
import type { Orm } from '@qualy/plugin-database/server'
import type { Storage } from '@qualy/plugin-storage/server'
import type { Principal } from '@qualy/rbac-contract'
import { BatchNotFound } from '../errors.ts'
import type { ItemTypeDriver } from '../plugin.ts'

// What importing needs from the rest of this domain.

/** one act's answer from the batch's authority and the phase gate */
export type ActionDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly layer: string; readonly reason: string }

export interface AdministrativeImportDeps {
  readonly withDb: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, Exclude<R, Orm>>
  /** authority in the batch, then the phase gate, for one act */
  readonly authorize: (
    principal: Principal,
    code: string,
    batchId: string,
    ctx?: { readonly itemId?: string; readonly participantId?: string },
  ) => Effect.Effect<ActionDecision, BatchNotFound>
  /**
   * The recording authority and the phase gate for one question, asked once
   * and then answered per person: a phase that admits only some people is a
   * different answer for each row, and asking the database once a row would
   * price a two-thousand-row file at two thousand gate reads.
   */
  readonly recordGate: (
    principal: Principal,
    batchId: string,
    itemId: string,
  ) => Effect.Effect<(participantId: string) => ActionDecision, BatchNotFound>
  /** whether this person holds the recording authority in this round at all */
  readonly holdsRecord: (
    tenantId: string,
    batchId: string,
    userId: string,
  ) => Effect.Effect<boolean>
  readonly storage: Pick<
    Storage['Service'],
    'prepareUpload' | 'completeUpload' | 'open' | 'read' | 'metadata' | 'bind'
  >
  /** the kinds of question, each the only reader of its own payloads */
  readonly itemTypes: ReadonlyMap<string, ItemTypeDriver>
  readonly parseRange: (text: string) => { start: string; end: string }
  /** what this tenant calls a person's identifier, for the template's first header */
  readonly businessNoLabel: (tenantId: string, locale: string) => Effect.Effect<string>
}
