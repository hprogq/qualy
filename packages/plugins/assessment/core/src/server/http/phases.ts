import { Effect } from 'effect'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { cursorUnusable, pageSize } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import type { EditWarning } from '../../phase/engine/edits.ts'
import { type PhaseSpecInput, planFingerprintOf, type PlanPhase } from '../../phase/plan.ts'
import type { TemplateRow } from '../../phase/template-db.ts'
import { Assessment } from '../index.ts'
import { handlersOf } from './handler.ts'
import { isoOf, parseInstant } from './wire.ts'

const toPhaseDto = (row: PlanPhase) => ({
  id: row.id,
  ordinal: row.ordinal,
  phaseKey: row.phaseKey,
  displayName: row.displayName,
  description: row.description,
  entryNote: row.entryNote,
  plannedEntryAt: isoOf(row.plannedEntryAt),
  actualEntryAt: isoOf(row.actualEntryAt),
  permissionProfile: row.permissionProfile,
  itemScope: row.itemScope,
  participantScope: row.participantScope,
  sourceTemplateId: row.sourceTemplateId,
  sourceTemplateVersion: row.sourceTemplateVersion,
})

const toWarningDto = (warning: EditWarning) => ({
  reason: warning.reason,
  phaseId: warning.phaseId,
  ...(warning.index !== undefined ? { index: warning.index } : {}),
})

interface WirePhaseSpec {
  readonly id?: string
  readonly phaseKey: string
  readonly displayName: string
  readonly description?: string
  readonly entryNote?: string
  readonly permissionProfile?: readonly string[]
  readonly itemScope?: readonly string[]
  readonly participantScope?: readonly string[]
}

// Absent survives this boundary. specOver reads an omitted field as "leave
// what is stored", and a caller can only omit what this mapping does not
// invent: filling description/entryNote/permissionProfile with their empty
// values here silently turned every name-only projection into an explicit
// clear - refused on an ended phase, worse on a live one.
export const parseSpec = (spec: WirePhaseSpec) =>
  Effect.gen(function* () {
    const parsed: PhaseSpecInput = {
      ...(spec.id !== undefined ? { id: spec.id } : {}),
      phaseKey: spec.phaseKey,
      displayName: spec.displayName,
      ...(spec.description !== undefined ? { description: spec.description } : {}),
      ...(spec.entryNote !== undefined ? { entryNote: spec.entryNote } : {}),
      ...(spec.permissionProfile !== undefined
        ? { permissionProfile: spec.permissionProfile }
        : {}),
      ...(spec.itemScope !== undefined ? { itemScope: spec.itemScope } : {}),
      ...(spec.participantScope !== undefined ? { participantScope: spec.participantScope } : {}),
    }
    return parsed
  })

/** a stored spec (epoch ms) back to the wire (iso) */
const specDto = (spec: PhaseSpecInput) => ({
  ...(spec.id !== undefined ? { id: spec.id } : {}),
  phaseKey: spec.phaseKey,
  displayName: spec.displayName,
  description: spec.description ?? '',
  permissionProfile: spec.permissionProfile ?? [],
})

const templateDto = (row: TemplateRow) => ({
  id: row.id,
  name: row.name,
  kind: row.kind as 'timeline' | 'phase',
  version: row.version,
  phases: (row.phases as unknown as readonly PhaseSpecInput[]).map(specDto),
})

export const phaseHandlers = handlersOf({
  getPhases: Effect.fn('assessment.getPhases.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const phases = yield* assessment.getPlan(principal.tenantId, params.batchId, principal)
    return { phases: phases.map(toPhaseDto), planFingerprint: planFingerprintOf(phases) }
  }),

  putPhases: Effect.fn('assessment.putPhases.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const specs =
      payload.phases === undefined ? undefined : yield* Effect.forEach(payload.phases, parseSpec)
    const result = yield* assessment.replacePlan(
      principal.tenantId,
      params.batchId,
      {
        ...(payload.fromTemplateId !== undefined ? { fromTemplateId: payload.fromTemplateId } : {}),
        ...(specs !== undefined ? { specs } : {}),
        ...(payload.expectedPlanFingerprint !== undefined
          ? { expectedFingerprint: payload.expectedPlanFingerprint }
          : {}),
      },
      principal,
    )
    return {
      phases: result.phases.map(toPhaseDto),
      warnings: result.warnings.map(toWarningDto),
    }
  }),

  schedulePhase: Effect.fn('assessment.schedulePhase.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const at = payload.plannedEntryAt === null ? null : yield* parseInstant(payload.plannedEntryAt)
    const phases = yield* assessment.schedulePhase(
      principal.tenantId,
      params.batchId,
      params.phaseId,
      at,
      principal,
    )
    return { phases: phases.map(toPhaseDto) }
  }),

  advancePhase: Effect.fn('assessment.advancePhase.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const phases = yield* assessment.advancePhase(
      principal.tenantId,
      params.batchId,
      payload,
      principal,
    )
    return { phases: phases.map(toPhaseDto) }
  }),

  getTimeline: Effect.fn('assessment.getTimeline.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    // the plan of a batch is readable by whoever the batch is readable
    // by, which is not the same as whoever knows an id
    yield* assessment.assertVisible(principal.tenantId, params.batchId, principal)
    const timeline = yield* assessment.timeline(
      principal.tenantId,
      params.batchId,
      principal.userId,
    )
    return {
      timeline: timeline.map((entry) => ({
        phaseId: entry.phaseId,
        displayName: entry.displayName,
        description: entry.description,
        entryNote: entry.entryNote,
        status: entry.status,
        entry: {
          kind: entry.entry.kind,
          at: 'at' in entry.entry ? isoOf(entry.entry.at) : null,
        },
        reviewing: entry.reviewing,
        submitting: entry.submitting,
        recording: entry.recording,
        operations: entry.operations,
        scope: entry.scope,
      })),
    }
  }),

  listTemplates: Effect.fn('assessment.listTemplates.handler')(function* ({ query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const limit = pageSize(query.limit, DEFAULT_PAGE_SIZE)
    const fingerprint = 'assessment.phase-templates'
    const key = readQueryCursor(query.cursor, fingerprint, ['text', 'uuid'])
    if (key === null) return yield* cursorUnusable()
    const found = yield* assessment.listTemplates(
      principal.tenantId,
      {
        ...(query.kind !== undefined ? { kind: query.kind } : {}),
        ...(key !== undefined ? { after: { name: key[0]!, id: key[1]! } } : {}),
        limit: limit + 1,
      },
      principal,
    )
    const page = found.slice(0, limit)
    const last = page[page.length - 1]
    return {
      items: page.map(templateDto),
      nextCursor:
        found.length > limit && last ? encodeQueryCursor(fingerprint, [last.name, last.id]) : null,
    }
  }),

  createTemplate: Effect.fn('assessment.createTemplate.handler')(function* ({ payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const template = yield* assessment.createTemplate(
      principal.tenantId,
      {
        name: payload.name,
        ...(payload.kind !== undefined ? { kind: payload.kind } : {}),
        phases: yield* Effect.forEach(payload.phases, parseSpec),
      },
      principal,
    )
    return { template: templateDto(template) }
  }),

  updateTemplate: Effect.fn('assessment.updateTemplate.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const template = yield* assessment.updateTemplate(
      principal.tenantId,
      params.templateId,
      {
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.phases !== undefined
          ? { phases: yield* Effect.forEach(payload.phases, parseSpec) }
          : {}),
      },
      principal,
    )
    return { template: templateDto(template) }
  }),

  deleteTemplate: Effect.fn('assessment.deleteTemplate.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    yield* assessment.deleteTemplate(principal.tenantId, params.templateId, principal)
    return { ok: true as const }
  }),

  itemOptions: Effect.fn('assessment.itemOptions.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.itemOptions(principal.tenantId, params.batchId, principal)
  }),
})
