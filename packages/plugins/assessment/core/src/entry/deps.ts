import { Effect } from 'effect'
import type { Orm } from '@qualy/plugin-database/server'
import type { AttachmentMeta } from '@qualy/plugin-storage/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { BatchNotFound, EntryActionRefused } from '../errors.ts'
import type { MaterialFollower } from '../advice/arrivals.ts'
import type { ActionDecision, GateContext, GateDecision } from '../phase/gate.ts'
import type { ItemTypeDriver } from '../plugin.ts'
import type { AccountReading } from './participant-db.ts'

// What filing needs from the rest of this domain, and the words it shares.

/**
 * What a screen may do with one act on one claim: offer it, offer it
 * disabled with the reason on hover, or not speak of it at all.
 */
export interface ActionAvailability {
  readonly state: 'available' | 'blocked' | 'hidden'
  readonly reason: string | null
}

/** the gated participant acts, decided once per request and refined per item */
export interface EntryGates {
  readonly create: ActionDecision
  readonly edit: ActionDecision
  readonly submit: ActionDecision
  readonly withdraw: ActionDecision
  readonly abandon: ActionDecision
  readonly appeal: ActionDecision
}

export interface EntryDeps {
  readonly withDb: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, Exclude<R, Orm>>
  /** the first two layers: authority in the batch, then the phase gate */
  readonly authorize: (
    principal: Principal,
    code: string,
    batchId: string,
    ctx?: GateContext,
  ) => Effect.Effect<ActionDecision, BatchNotFound>
  /** the same for several acts of one person's: read once, answered a code at a time */
  readonly authorizeSeveral: (
    principal: Principal,
    codes: readonly string[],
    batchId: string,
  ) => Effect.Effect<(code: string, ctx?: GateContext) => ActionDecision, BatchNotFound>
  /**
   * Every participant act decided for every named item in one pass - the
   * roster once, the gate view once, then pure refinement. Per item because
   * a scoped supplementary phase admits some questions and not others, and
   * a blanket answer would shut them all.
   */
  readonly participantGates: (
    principal: Principal,
    batchId: string,
    participantId: string,
    itemIds: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, EntryGates>, BatchNotFound>
  /** whether the batch's phase of the moment opens a gated code */
  readonly phaseOpens: (tenantId: string, batchId: string, code: string) => Effect.Effect<boolean>
  /**
   * The phase gate alone, for an act of the participant a claim belongs to,
   * asked by somebody else: whether that person could take it right now.
   */
  readonly subjectGate: (
    tenantId: string,
    batchId: string,
    code: string,
    ctx: GateContext,
  ) => Effect.Effect<
    { readonly allowed: true } | { readonly allowed: false; readonly reason: string }
  >
  /** the same gate read once, for a screen that asks it about many claims */
  readonly stageAnswers: (
    tenantId: string,
    batchId: string,
  ) => Effect.Effect<(code: string, ctx: GateContext) => GateDecision>
  /** whoever may judge an open round of a claim may read how it got here */
  readonly mayReviewEntry: (
    as: Principal,
    tenantId: string,
    entryId: string,
  ) => Effect.Effect<boolean>
  readonly requireRosterReach: (
    as: Principal,
    tenantId: string,
    batchId: string,
  ) => Effect.Effect<void, AccessDenied>
  /**
   * Who may read one participant as staff, and how much: administering the
   * roster, viewing all claims or re-determining over this participant reads
   * the account and every claim handed in; recording over them reads the
   * account alone (`AccountReading`, assessment-design §30 #12, ruling of
   * 2026-09-29). The same refusal whether the id names nobody or somebody
   * out of reach.
   */
  readonly requireAccountReach: (
    as: Principal,
    tenantId: string,
    batchId: string,
    participantId: string,
  ) => Effect.Effect<AccountReading, AccessDenied>
  /** the same visibility every batch read passes through */
  readonly requireBatchVisible: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<void, AccessDenied>
  readonly parseRange: (text: string) => { start: string; end: string }
  readonly itemTypes: ReadonlyMap<string, ItemTypeDriver>
  /** told, in the transaction that opens it, of a round that has something to look at */
  readonly arrived: MaterialFollower
  /** the two storage doors this module walks through, typed to what it uses */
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
}

export const refuse = (action: string, reason: string) => new EntryActionRefused({ action, reason })

/**
 * Whether a sitting determined it rather than one person: a round's
 * determination names its judge, except when several reviewers resolved it
 * together, and then it names nobody (a single voter is not its author).
 * Unsigned alone proves nothing - single reviewers' determinations were once
 * written unsigned - so the round must also have resolved a sitting; an
 * unsigned one without is shown unsigned, never as a panel's.
 */
export const byPanel = (standing: {
  source: string
  createdBy: string | null
  panelResolved: boolean
}) => standing.source === 'review' && standing.createdBy === null && standing.panelResolved
