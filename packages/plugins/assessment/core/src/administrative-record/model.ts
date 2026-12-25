import { Effect } from 'effect'
import type { Orm } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { ActionDecision } from '../phase/gate.ts'
import type { CitedAttachmentStorage } from '../entry/bind-attachments.ts'
import { BatchNotFound } from '../errors.ts'
import type { ItemTypeDriver } from '../plugin.ts'
import type { OfficeAsking } from '../office/asking.ts'
import type { RecordTarget } from '../office/targets.ts'

// One determination the office makes for several people at once.

/** the people an act would be about, as somebody confirms them */
export interface TargetsSeen {
  readonly people: number
  /** whoever was named and cannot be recorded on now, and why */
  readonly refused: readonly { readonly participantId: string; readonly reason: string }[]
  /**
   * The identity of the set the caller is being shown.
   *
   * A count cannot do this job: `A B C D` and `B C D E` are both four, and
   * only one of them is what somebody looked at. Hashing the sorted ids
   * makes the confirmation name the people rather than the number, and it
   * needs nothing stored - the set is recomputed at commit and compared.
   */
  readonly stamp: string
}

export interface AdministrativeRecordDeps {
  readonly withDb: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, Exclude<R, Orm>>
  /** the recording authority and the phase gate, asked once per act */
  readonly recordGate: (
    principal: Principal,
    batchId: string,
    itemId: string,
  ) => Effect.Effect<(participantId: string) => ActionDecision, BatchNotFound>
  readonly holdsRecord: (
    tenantId: string,
    batchId: string,
    userId: string,
  ) => Effect.Effect<boolean>
  /** who may record in a round, and on whom and what */
  readonly asking: OfficeAsking
  readonly itemTypes: ReadonlyMap<string, ItemTypeDriver>
  readonly parseRange: (text: string) => { start: string; end: string }
  /**
   * Storage's two doors, so a finding's file crosses into storage in the same
   * transaction that writes the finding. A door that writes a revision and
   * skips this leaves the file staged, and the staged sweep deletes the bytes
   * out from under the row that cites them.
   */
  readonly storage: CitedAttachmentStorage
}

/**
 * How many people one act may reach.
 *
 * Not a page size - the whole point is that the set is settled in one go -
 * but an act that would touch tens of thousands of people is a mistake being
 * made, not a batch being recorded, and it should be refused while it is
 * still arithmetic.
 */
export const MAX_RECORD_TARGETS = 5000

export interface RecordInput {
  readonly itemId: string
  readonly expectedItemRevisionId?: string
  readonly target: RecordTarget
  readonly payload: Record<string, unknown>
  readonly recognition?: { readonly values: Record<string, unknown> } | undefined
  readonly basis: string
  /** the people it was seen to land on */
  readonly stamp: string
  /**
   * The press this act comes of, minted by the screen that confirmed it.
   *
   * The stamp says the same PEOPLE were confirmed, which a first press
   * succeeding does not change; this says it is the same PRESS.
   */
  readonly idempotencyKey: string
}
