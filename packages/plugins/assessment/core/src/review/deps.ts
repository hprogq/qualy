import { Effect } from 'effect'
import type { Orm } from '@qualy/plugin-database/server'
import type { AttachmentMeta } from '@qualy/plugin-storage/server'
import type { Principal } from '@qualy/rbac-contract'
import { BatchNotFound, EntryActionRefused } from '../errors.ts'
import type { GateDecision } from '../phase/gate.ts'
import type { ItemTypeDriver } from '../plugin.ts'

// What judging needs from the rest of this domain, and the words it shares.

/** who may act now, and why not; the same shape the entry acts pass through */
type ActionDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly layer: string; readonly reason: string }

export interface ReviewDeps {
  readonly withDb: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, Exclude<R, Orm>>
  /** the phase gate's word on assessment.review.process in this batch, now */
  readonly reviewGate: (tenantId: string, batchId: string) => Effect.Effect<GateDecision>
  /** and on assessment.review.escalate, which a phase opens separately */
  readonly escalateGate: (tenantId: string, batchId: string) => Effect.Effect<GateDecision>
  /** whether the batch's phase of the moment opens a gated code */
  readonly phaseOpens: (tenantId: string, batchId: string, code: string) => Effect.Effect<boolean>
  /** administrative reach over the batch, the same door getEntry uses */
  readonly rosterReach: (as: Principal, tenantId: string, batchId: string) => Effect.Effect<boolean>
  readonly parseRange: (text: string) => { start: string; end: string }
  readonly itemTypes: ReadonlyMap<string, ItemTypeDriver>
  /** the two storage doors a supplement answer walks, typed to what it uses */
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

/** the batch's configured reason lists, read defensively off the jsonb */
export const reasonsOf = (
  value: unknown,
): { reject: readonly string[]; escalate: readonly string[] } => {
  const read = (list: unknown): readonly string[] =>
    Array.isArray(list) ? list.filter((one): one is string => typeof one === 'string') : []
  const record = (value ?? {}) as Record<string, unknown>
  return { reject: read(record['reject']), escalate: read(record['escalate']) }
}
