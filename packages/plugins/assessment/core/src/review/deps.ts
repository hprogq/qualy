import { Effect } from 'effect'
import type { Orm } from '@qualy/plugin-database/server'
import type { AttachmentMeta } from '@qualy/plugin-storage/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { BatchNotFound, EntryActionRefused } from '../errors.ts'
import type { MaterialFollower } from '../advice/arrivals.ts'
import type { ActionDecision, GateDecision } from '../phase/gate.ts'
import type { ItemTypeDriver } from '../plugin.ts'

// What judging needs from the rest of this domain, and the words it shares.

export interface ReviewDeps {
  readonly withDb: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, Exclude<R, Orm>>
  /** the phase gate's word on assessment.review.process in this batch, now */
  readonly reviewGate: (tenantId: string, batchId: string) => Effect.Effect<GateDecision>
  /** and on assessment.review.escalate, which a phase opens separately */
  readonly escalateGate: (tenantId: string, batchId: string) => Effect.Effect<GateDecision>
  /** whether the batch's phase of the moment opens a gated code */
  readonly phaseOpens: (tenantId: string, batchId: string, code: string) => Effect.Effect<boolean>
  /** refuses whoever the batch is not there for */
  readonly requireBatchVisible: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<void, AccessDenied>
  /** administrative reach over the batch, the same door getEntry uses */
  readonly rosterReach: (as: Principal, tenantId: string, batchId: string) => Effect.Effect<boolean>
  readonly parseRange: (text: string) => { start: string; end: string }
  readonly itemTypes: ReadonlyMap<string, ItemTypeDriver>
  /** told, in the transaction that brings it, of material or a word somebody has to look at */
  readonly arrived: MaterialFollower
  /** the storage doors a supplement answer walks, and what tells two files are one */
  readonly storage: {
    readonly metadata: (input: {
      readonly tenantId: string
      readonly attachmentId: string
    }) => Effect.Effect<AttachmentMeta, unknown>
    readonly bind: (input: {
      readonly tenantId: string
      readonly attachmentId: string
      readonly ownerUserId: string
    }) => Effect.Effect<AttachmentMeta, unknown>
    readonly metadataMany: (input: {
      readonly tenantId: string
      readonly attachmentIds: readonly string[]
    }) => Effect.Effect<readonly AttachmentMeta[]>
  }
  /** the participant-action door, for the one act a participant does here */
  readonly authorize: (
    principal: Principal,
    code: string,
    batchId: string,
    ctx?: { participantId?: string },
  ) => Effect.Effect<ActionDecision, BatchNotFound>
}

export const refuse = (action: string, reason: string) => new EntryActionRefused({ action, reason })
