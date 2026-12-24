import { Effect } from 'effect'
import { encodeQueryCursor } from '@qualy/api-kit'
import type { Orm } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import type { ActionDecision } from '../administrative-import/deps.ts'
import type { CitedAttachmentStorage } from '../entry/bind-attachments.ts'
import { BatchNotFound } from '../errors.ts'
import type { ItemTypeDriver } from '../plugin.ts'

// One determination the office makes for several people at once.

/**
 * How many of an act's people one read carries.
 *
 * The rows are keyed by participant, which is what `operationRowsPage`
 * resumes on, so the next page needs nothing but the last one's id.
 */
export const ACT_ROWS_PAGE = 200

export const actRowsFingerprint = (operationId: string) =>
  `assessment.administrative-record-rows:${operationId}`

/**
 * Where a page of one act's people resumes.
 *
 * The cursor is client-held and ends up compared as a uuid, so it is read
 * the way every other page is read: bound to the act it came from, and
 * refused as a bad request when it is not a key of that shape.
 */
export const actRowsCursor = (operationId: string, participantId: string) =>
  encodeQueryCursor(actRowsFingerprint(operationId), [participantId])

/** how the targets were chosen; history once the act is written */
export type RecordTarget =
  | { readonly kind: 'people'; readonly participantIds: readonly string[] }
  | {
      readonly kind: 'organization'
      readonly orgNodeIds: readonly string[]
      readonly userTypeIds: readonly string[]
    }

/** a person this act cannot reach, and why */
export interface RecordTargetBlocker {
  readonly participantId: string
  readonly userId: string
  readonly displayName: string
  readonly businessNo: string | null
  readonly reason: string
}

export interface AdministrativeRecordPreview {
  readonly item: { readonly id: string; readonly title: string; readonly revisionId: string }
  /** how many the selection found before anything was refused */
  readonly requestedCount: number
  /** how many would be recorded if the blocked are dropped */
  readonly eligibleCount: number
  readonly blocked: readonly RecordTargetBlocker[]
  /**
   * The identity of the set the caller is being shown.
   *
   * A count cannot do this job: `A B C D` and `B C D E` are both four, and
   * only one of them is what somebody looked at. Hashing the sorted ids
   * makes the confirmation name the people rather than the number, and it
   * needs nothing stored - the set is recomputed at commit and compared.
   */
  readonly targetFingerprint: string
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

export interface AdministrativeRecordInput {
  readonly itemId: string
  readonly expectedItemRevisionId?: string
  readonly target: RecordTarget
  /** people the caller has knowingly dropped from the act */
  readonly excludedParticipantIds?: readonly string[]
  readonly payload: Record<string, unknown>
  readonly recognition?: { readonly values: Record<string, unknown> }
  readonly basis: string
}

/** the same act, confirmed: on whom it was seen to land, and by which press */
export interface AdministrativeRecordCommit extends AdministrativeRecordInput {
  readonly expectedTargetFingerprint: string
  /**
   * The press this act comes of, minted by the screen that confirmed it.
   *
   * The fingerprint says the same PEOPLE were confirmed, which a first press
   * succeeding does not change; this says it is the same PRESS.
   */
  readonly idempotencyKey: string
}

/** the id set, spelled one way, so the same people always hash the same */
export const fingerprintOf = (participantIds: readonly string[]): string =>
  hashCanonicalJson([...participantIds].sort())
