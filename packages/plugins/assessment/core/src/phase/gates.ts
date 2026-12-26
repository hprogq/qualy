import { Clock, Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessReading } from '../access/reading.ts'
import { oneBatch } from '../batch/db.ts'
import { BatchNotFound } from '../errors.ts'
import { PARTICIPANT_ACTION_CODES } from '../permissions.ts'
import { activeParticipantByUser } from '../roster/db.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import type { GateContext, GateDecision } from './gate.ts'
import { decide, gateView } from './standing.ts'

// What the stage in hand lets through, asked together with who is asking.

export const makePhaseGates = ({ withDb }: ServiceContext, { batchAuthority }: AccessReading) => {
  /**
   * Whether one person may do these things in this batch, answered one code
   * at a time from what is read once: who they are in it, and what the stage
   * in hand opens. A screen that offers several acts asks them together.
   */
  const authorizeActions = Effect.fn('Assessment.authorizeEntryActions')(function* (
    principal: Principal,
    codes: readonly string[],
    batchId: string,
  ) {
    // Layer one: authority in THIS batch, which is not the same question
    // as authority in the tenant.
    //
    // A participant needs no grant, and could not be given one: their
    // actions are not rbac permissions at all. Being on the roster is what
    // those capabilities are made of. Everybody else holds what this batch
    // accepted from the tenant and has not taken back, or what this batch
    // granted directly.
    //
    // Which node it applies to is not asked yet: entries do not exist, so
    // there is no object to locate. When they do, the participant's frozen
    // lineage is what the scopes here get compared against.
    const isParticipants = (code: string) => PARTICIPANT_ACTION_CODES.includes(code as never)
    const member =
      codes.some(isParticipants) &&
      (yield* dieQuery(
        withDb(activeParticipantByUser(principal.tenantId, batchId, principal.userId)),
      )) !== null
    const staff = codes.every(isParticipants)
      ? new Set<string>()
      : yield* batchAuthority(principal.tenantId, batchId, principal.userId)
    const holds = (code: string) => (isParticipants(code) ? member : staff.has(code))
    const refused = (code: string) =>
      ({
        allowed: false,
        layer: 'authority',
        reason: isParticipants(code) ? 'not-participant' : 'permission-not-held',
      }) as const
    if (!codes.some(holds)) return (code: string, _ctx?: GateContext) => refused(code)
    // Layer two: the phase gate.
    const batch = yield* dieQuery(withDb(oneBatch(principal.tenantId, batchId)))
    if (!batch) return yield* new BatchNotFound()
    const now = yield* Clock.currentTimeMillis
    const view = yield* dieQuery(withDb(gateView(principal.tenantId, batch, now)))
    return (code: string, ctx?: GateContext) => {
      if (!holds(code)) return refused(code)
      const decision = decide(view, code, ctx)
      if (!decision.allowed) {
        return { allowed: false, layer: 'gate', reason: decision.reason } as const
      }
      // Layer three: the resource policy. Entries do not exist yet, so there
      // is no object state to guard; the slot exists so callers already
      // compose all three.
      return { allowed: true } as const
    }
  })

  const authorizeAction = (
    principal: Principal,
    code: string,
    batchId: string,
    ctx?: GateContext,
  ) => Effect.map(authorizeActions(principal, [code], batchId), (answer) => answer(code, ctx))

  /**
   * `authorizeAction` for every participant act on every named item, priced
   * as one request: the roster once, the gate view once, then the same pure
   * `decide` per (act, item). Per item because a scoped supplementary phase
   * admits some questions and not others - a blanket answer either shuts the
   * admitted ones or opens the rest.
   */
  const participantGates = Effect.fn('Assessment.participantGates')(function* (
    principal: Principal,
    batchId: string,
    participantId: string,
    itemIds: readonly string[],
  ) {
    const member =
      (yield* dieQuery(
        withDb(activeParticipantByUser(principal.tenantId, batchId, principal.userId)),
      )) !== null
    const batch = yield* dieQuery(withDb(oneBatch(principal.tenantId, batchId)))
    if (!batch) return yield* new BatchNotFound()
    const now = yield* Clock.currentTimeMillis
    const view = yield* dieQuery(withDb(gateView(principal.tenantId, batch, now)))
    const one = (code: string, itemId: string) => {
      if (!member) return { allowed: false, layer: 'authority', reason: 'not-participant' } as const
      const decision = decide(view, code, { itemId, participantId })
      return decision.allowed
        ? ({ allowed: true } as const)
        : ({ allowed: false, layer: 'gate', reason: decision.reason } as const)
    }
    return new Map(
      itemIds.map((itemId) => [
        itemId,
        {
          create: one('assessment.entry.create', itemId),
          edit: one('assessment.entry.edit', itemId),
          submit: one('assessment.entry.submit', itemId),
          withdraw: one('assessment.entry.withdraw', itemId),
          abandon: one('assessment.entry.abandon', itemId),
          appeal: one('assessment.entry.appeal', itemId),
        },
      ]),
    )
  })

  // the stage's own answers, whoever asks and whatever they hold: read once,
  // for however many codes and claims are asked about
  const stageAnswers = (
    tenantId: string,
    batchId: string,
  ): Effect.Effect<(code: string, ctx?: GateContext) => GateDecision> =>
    Effect.gen(function* () {
      const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
      if (!batch) return () => ({ allowed: false, reason: 'no-active-phase' })
      const now = yield* Clock.currentTimeMillis
      const view = yield* dieQuery(withDb(gateView(tenantId, batch, now)))
      return (code: string, ctx?: GateContext) => decide(view, code, ctx)
    })
  const stageDecides = (tenantId: string, batchId: string, code: string, ctx?: GateContext) =>
    Effect.map(stageAnswers(tenantId, batchId), (answer) => answer(code, ctx))

  // whether the phase of the moment opens a gated code, asked of nobody in
  // particular: the codes read this way decide what a screen says, not who
  // may act
  const phaseOpens = (tenantId: string, batchId: string, code: string) =>
    Effect.map(stageDecides(tenantId, batchId, code), (decision) => decision.allowed)

  // the phase gate alone, for a participant's act asked about on their
  // behalf: whether the person a claim belongs to could take it now
  const subjectGate = (tenantId: string, batchId: string, code: string, ctx: GateContext) =>
    stageDecides(tenantId, batchId, code, ctx)

  // the same gate every entry act passes through, asked for judging: what the
  // queue is filtered by, and so what every count of it says too
  const reviewGate = (
    tenantId: string,
    batchId: string,
    code: 'assessment.review.process' | 'assessment.review.escalate' = 'assessment.review.process',
  ) => stageDecides(tenantId, batchId, code)

  /**
   * The recording authority and the phase gate for one question, read once
   * and answered per person - the same two layers `authorizeAction` asks,
   * without asking the database again for every row of a file.
   */
  const recordGate = Effect.fn('Assessment.recordGate')(function* (
    principal: Principal,
    batchId: string,
    itemId: string,
  ) {
    const held = (yield* batchAuthority(principal.tenantId, batchId, principal.userId)).has(
      'assessment.entry.record',
    )
    const batch = yield* dieQuery(withDb(oneBatch(principal.tenantId, batchId)))
    if (!batch) return yield* new BatchNotFound()
    const now = yield* Clock.currentTimeMillis
    const view = yield* dieQuery(withDb(gateView(principal.tenantId, batch, now)))
    return (participantId: string) => {
      if (!held) {
        return { allowed: false, layer: 'authority', reason: 'permission-not-held' } as const
      }
      const decision = decide(view, 'assessment.entry.record', { itemId, participantId })
      return decision.allowed
        ? ({ allowed: true } as const)
        : ({ allowed: false, layer: 'gate', reason: decision.reason } as const)
    }
  })

  return {
    authorizeAction,
    authorizeActions,
    participantGates,
    phaseOpens,
    stageAnswers,
    subjectGate,
    reviewGate,
    recordGate,
  }
}

export type PhaseGates = ReturnType<typeof makePhaseGates>
