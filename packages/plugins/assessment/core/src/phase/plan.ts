import { Effect } from 'effect'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import { groupBy } from '../db/rows.ts'
import { PlanInvalid } from '../errors.ts'
import {
  insertPhase,
  insertPhaseEvent,
  listPhaseRows,
  type PhaseRow,
  replacePhaseScopes,
  scopesForBatch,
  seatPhases,
  stepAside,
  updatePhaseFields,
} from './db.ts'
import type { NewPhaseSpec, PlanEdit } from './engine/edits.ts'
import { normalizePlan } from './engine/queue.ts'
import type { PhasePlan } from './engine/types.ts'
import type { TemplateRow } from './template-db.ts'

// A round's plan as one thing: read, compared with what somebody wants it to
// be, and written back in order.

/** one phase as a plan write states it; instants already parsed to epoch ms */
export interface PhaseSpecInput extends NewPhaseSpec {
  readonly id?: string
  /**
   * supplementary-phase allowances. Empty is unrestricted; absent, on a spec
   * naming an existing phase, is "leave what is stored" (see specOver).
   */
  readonly itemScope?: readonly string[]
  readonly participantScope?: readonly string[]
}

/** a phase row with its allowances, as the plan endpoints serve it */
export interface PlanPhase extends PhaseRow {
  readonly itemScope: readonly string[]
  readonly participantScope: readonly string[]
  /** how many of those it is open to are still on the roster; null where it is open to everybody */
  readonly admits: number | null
}

/**
 * A refusal on the wire: the engine's enum plus the plan-level reasons only
 * the service can decide (removal, reorder, template application).
 */
export interface PlanRefusal {
  readonly reason: string
  readonly phaseId: string | null
  readonly blockingPhaseId?: string
  readonly code?: string
  readonly index?: number
}

/** closing a batch that has reached the end of its plan */
export const specToEngine = (spec: PhaseSpecInput): NewPhaseSpec => ({
  phaseKey: spec.phaseKey,
  displayName: spec.displayName,
  description: spec.description ?? '',
  entryNote: spec.entryNote ?? '',
  permissionProfile: spec.permissionProfile ?? [],
})

export const toSnapshots = (rows: readonly PhaseRow[]): PhasePlan =>
  normalizePlan(
    rows.map((row) => ({
      id: row.id,
      ordinal: row.ordinal,
      phaseKey: row.phaseKey,
      displayName: row.displayName,
      description: row.description,
      entryNote: row.entryNote,
      plannedEntryAt: row.plannedEntryAt,
      actualEntryAt: row.actualEntryAt,
      permissionProfile: row.permissionProfile,
    })),
  )

/** a key no other phase of this batch uses; the plan's own naming convention */
export const freshPhaseKey = (rows: readonly Pick<PhaseRow, 'phaseKey'>[]): string => {
  const used = new Set(rows.map((row) => row.phaseKey))
  let n = rows.length + 1
  while (used.has(`stage-${n}`)) n += 1
  return `stage-${n}`
}

/** an allowance as a set: order and repetition carry no meaning */
const normalScope = (ids: readonly string[] | undefined): readonly string[] =>
  [...new Set(ids ?? [])].sort()

/**
 * What a spec actually says about a phase that already exists.
 *
 * Every writer of a plan sends back a projection of the rows it read, and no
 * projection carries all five editable fields: the stage editor drops the two
 * allowances, applying a timeline template drops those and the entry note. An
 * omitted field therefore has to mean "leave what is stored" - read as an
 * empty value it silently blanked entry notes and emptied the allowances of
 * phases the write was not about, and an emptied allowance is unrestricted to
 * the gate. Clearing stays possible, by sending the empty value.
 */
export const specOver = (spec: PhaseSpecInput, existing: PlanPhase) => ({
  description: spec.description ?? existing.description,
  entryNote: spec.entryNote ?? existing.entryNote,
  permissionProfile: spec.permissionProfile ?? existing.permissionProfile,
  itemScope: spec.itemScope === undefined ? existing.itemScope : normalScope(spec.itemScope),
  participantScope:
    spec.participantScope === undefined
      ? existing.participantScope
      : normalScope(spec.participantScope),
})

/**
 * What a plan says about its structure, as one value an editor can hold on
 * to while it edits. Times are left out: they are committed one phase at a
 * time, and the scheduler settling a boundary is not somebody else's edit.
 */
export const planFingerprintOf = (plan: readonly PlanPhase[]): string =>
  hashCanonicalJson(
    plan.map((phase) => ({
      id: phase.id,
      phaseKey: phase.phaseKey,
      displayName: phase.displayName,
      description: phase.description,
      entryNote: phase.entryNote,
      permissionProfile: phase.permissionProfile,
      itemScope: phase.itemScope,
      participantScope: phase.participantScope,
    })),
  )

/**
 * What stands where and from when, as one value: whoever arranges a plan says
 * which one they looked at. A phase the clock has since let begin is still
 * where it was, at the time it was due.
 */
export const arrangementOf = (plan: readonly PhaseRow[]): string =>
  hashCanonicalJson(plan.map((phase) => [phase.id, phase.actualEntryAt ?? phase.plannedEntryAt]))

/** a plan write whose result would hold more phases than a plan may */
export const planTooLong = () =>
  new PlanInvalid({ refusals: [{ reason: 'plan-too-long', phaseId: null }] })

/** the plan with its allowances, as every plan endpoint answers it */
export const readPlan = (tenantId: string, batchId: string) =>
  Effect.gen(function* () {
    const rows = yield* listPhaseRows(tenantId, batchId)
    const scopes = yield* scopesForBatch(tenantId, batchId)
    const itemsOf = groupBy(
      scopes.items,
      (entry) => entry.phaseId,
      (entry) => entry.itemId,
    )
    const participantsOf = groupBy(
      scopes.participants,
      (entry) => entry.phaseId,
      (entry) => entry,
    )
    return rows.map((row): PlanPhase => {
      const people = participantsOf.get(row.id)
      return {
        ...row,
        itemScope: itemsOf.get(row.id) ?? [],
        participantScope: people?.map(({ participantId }) => participantId) ?? [],
        admits: people?.filter(({ status }) => status === 'active').length ?? null,
      }
    })
  })

export const fieldEditsOf = (existing: PlanPhase, spec: PhaseSpecInput): PlanEdit[] => {
  const over = specOver(spec, existing)
  const edits: PlanEdit[] = []
  if (spec.displayName !== existing.displayName) {
    edits.push({ kind: 'rename', phaseId: existing.id, displayName: spec.displayName })
  }
  if (over.description !== existing.description) {
    edits.push({ kind: 'describe', phaseId: existing.id, description: over.description })
  }
  if (over.entryNote !== existing.entryNote) {
    edits.push({ kind: 'note-entry', phaseId: existing.id, entryNote: over.entryNote })
  }
  if (JSON.stringify(over.permissionProfile) !== JSON.stringify(existing.permissionProfile)) {
    edits.push({
      kind: 'set-profile',
      phaseId: existing.id,
      permissionProfile: over.permissionProfile,
    })
  }
  return edits
}

const editEvent = (edit: PlanEdit): string => {
  switch (edit.kind) {
    case 'rename':
      return 'renamed'
    case 'describe':
      return 'described'
    case 'note-entry':
      return 'entry-noted'
    case 'set-profile':
      return 'profile-changed'
  }
}

/**
 * Rewrites the plan to the submitted order, allowances included, touching only
 * what differs: each statement that writes a phase leaves a note of it, and a
 * note nobody could tell from the one before says nothing. Returns each slot's
 * phase id.
 */
export const writePlanOrder = (
  tenantId: string,
  batchId: string,
  specs: readonly PhaseSpecInput[],
  existingById: ReadonlyMap<string, PlanPhase>,
  options: { events: boolean; actorId: string | null; provenance?: TemplateRow },
) =>
  Effect.gen(function* () {
    const moved = specs.flatMap((spec, ordinal) => {
      const existing = spec.id === undefined ? undefined : existingById.get(spec.id)
      return existing === undefined || existing.ordinal === ordinal
        ? []
        : [{ id: existing.id, ordinal, plannedEntryAt: existing.plannedEntryAt }]
    })
    yield* stepAside(
      tenantId,
      moved.map(({ id }) => id),
    )
    const ids: string[] = []
    for (const [index, spec] of specs.entries()) {
      const existing = spec.id !== undefined ? existingById.get(spec.id) : undefined
      if (existing) {
        const over = specOver(spec, existing)
        const edits = fieldEditsOf(existing, spec)
        if (edits.length > 0 || spec.phaseKey !== existing.phaseKey) {
          yield* updatePhaseFields(tenantId, existing.id, {
            displayName: spec.displayName,
            phaseKey: spec.phaseKey,
            description: over.description,
            entryNote: over.entryNote,
            permissionProfile: over.permissionProfile,
          })
        }
        const scopesChanged =
          JSON.stringify(over.itemScope) !== JSON.stringify(existing.itemScope) ||
          JSON.stringify(over.participantScope) !== JSON.stringify(existing.participantScope)
        if (scopesChanged) {
          yield* replacePhaseScopes(tenantId, existing.id, {
            items: over.itemScope,
            participants: over.participantScope,
          })
        }
        for (const edit of options.events ? edits : []) {
          yield* insertPhaseEvent({
            tenantId,
            phaseId: existing.id,
            kind: editEvent(edit),
            actorId: options.actorId,
          })
        }
        if (scopesChanged && options.events) {
          yield* insertPhaseEvent({
            tenantId,
            phaseId: existing.id,
            kind: 'scope-changed',
            actorId: options.actorId,
          })
        }
        ids.push(existing.id)
      } else {
        const phaseId = yield* insertPhase({
          tenantId,
          batchId,
          ordinal: index,
          phaseKey: spec.phaseKey,
          displayName: spec.displayName,
          description: spec.description ?? '',
          entryNote: spec.entryNote ?? '',
          permissionProfile: spec.permissionProfile ?? [],
          ...(options.provenance
            ? {
                sourceTemplateId: options.provenance.id,
                sourceTemplateVersion: options.provenance.version,
              }
            : {}),
        })
        const itemScope = normalScope(spec.itemScope)
        const participantScope = normalScope(spec.participantScope)
        if (itemScope.length > 0 || participantScope.length > 0) {
          yield* replacePhaseScopes(tenantId, phaseId, {
            items: itemScope,
            participants: participantScope,
          })
        }
        if (options.events) {
          yield* insertPhaseEvent({
            tenantId,
            phaseId,
            kind: 'inserted',
            actorId: options.actorId,
          })
        }
        ids.push(phaseId)
      }
    }
    yield* seatPhases(tenantId, moved)
    return ids
  })

/** a tenant-level template cannot name batch-local rows */
export const templateScopeRefusals = (specs: readonly PhaseSpecInput[]): PlanRefusal[] =>
  specs.flatMap((spec, index) =>
    (spec.itemScope?.length ?? 0) > 0 || (spec.participantScope?.length ?? 0) > 0
      ? [{ reason: 'scope-in-template', phaseId: null, index }]
      : [],
  )

// A phase template describes one phase's options - its name and what it
// opens. When and how a phase starts belongs to the batch that has it, so
// the stored spec is exactly one entry, manual by convention, with no times.
export const phaseTemplateShapeRefusals = (specs: readonly PhaseSpecInput[]): PlanRefusal[] =>
  specs.length === 1 ? [] : [{ reason: 'phase-template-shape', phaseId: null }]

/** allowance rules the engine has no vocabulary for */
export const scopeRefusals = (
  specs: readonly PhaseSpecInput[],
  existingById: ReadonlyMap<string, PlanPhase>,
  participants: ReadonlySet<string>,
  items: ReadonlySet<string>,
  endedIds: ReadonlySet<string>,
): PlanRefusal[] => {
  const refusals: PlanRefusal[] = []
  for (const [index, spec] of specs.entries()) {
    const participantScope = normalScope(spec.participantScope)
    for (const participantId of participantScope) {
      // the allowance names this batch's roster rows and nothing else -
      // the foreign key only knows the tenant, so the service holds the line
      if (!participants.has(participantId)) {
        refusals.push({ reason: 'participant-not-in-batch', phaseId: spec.id ?? null, index })
      }
    }
    for (const itemId of normalScope(spec.itemScope)) {
      // same line for items: the key proves the item exists in the tenant,
      // the service proves it is this batch's - an allowance naming another
      // round's question would gate on something nobody here can satisfy
      if (!items.has(itemId)) {
        refusals.push({ reason: 'item-not-in-batch', phaseId: spec.id ?? null, index })
      }
    }
    if (spec.id !== undefined && endedIds.has(spec.id)) {
      const existing = existingById.get(spec.id)!
      const over = specOver(spec, existing)
      if (
        JSON.stringify(over.itemScope) !== JSON.stringify(existing.itemScope) ||
        JSON.stringify(over.participantScope) !== JSON.stringify(existing.participantScope)
      ) {
        refusals.push({ reason: 'ended-phase-name-only', phaseId: spec.id, index })
      }
    }
  }
  return refusals
}
