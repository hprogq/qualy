import { Effect } from 'effect'
import { BadRequest } from '@qualy/api-kit/schema'
import { attachmentInfo, presentAttachmentMetadata, Storage } from '@qualy/plugin-storage/server'
import type { OtherClaim } from '../../review/others.ts'
import type { Principal } from '@qualy/rbac-contract'
import { entryFileIds, reviewFileIds } from '../../attachment/citations.ts'
import type { BatchCardRow } from '../../batch/cards.ts'
import type { FieldColumn } from '../../claims-table/columns.ts'
import { parseRange } from '../../batch/detail.ts'
import type { EntryView } from '../../entry/views.ts'
import type { ReviewDetailView } from '../../review/views.ts'
import type { RoundAtHand } from '../../standing/rounds.ts'

// What the service answers, as the wire carries it.

/** one of somebody's other claims, with the day it was handed in as the wire has days */
export const otherWire = <C extends OtherClaim>(claim: C) => ({
  ...claim,
  submittedAt: new Date(claim.submittedAt).toISOString(),
})

export const isoOf = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString())

/** a column of a table of claims: where its answers are kept is nobody's business but the reads' */
export const columnWire = ({ held: _, judged, ...column }: FieldColumn) => ({
  ...column,
  judged: judged.length > 0,
})

export const parseInstant = (value: string) => {
  const ms = Date.parse(value)
  return Number.isNaN(ms)
    ? Effect.fail(new BadRequest({ message: `unreadable instant: ${value}` }))
    : Effect.succeed(ms)
}

export const entryDto = (entry: EntryView) => ({
  id: entry.id,
  batchId: entry.batchId,
  itemId: entry.itemId,
  participantId: entry.participantId,
  status: entry.status,
  source: entry.source,
  currentRevision:
    entry.currentRevision === null
      ? null
      : {
          id: entry.currentRevision.id,
          revisionNo: entry.currentRevision.revisionNo,
          itemRevisionId: entry.currentRevision.itemRevisionId,
          payload: entry.currentRevision.payload,
          note: entry.currentRevision.note,
          source: entry.currentRevision.source,
          actorId: entry.currentRevision.actorId,
          subjectId: entry.currentRevision.subjectId,
          attachments: entry.currentRevision.attachments,
          createdAt: new Date(entry.currentRevision.createdAt).toISOString(),
        },
  currentReviewInstanceId: entry.currentReviewInstanceId,
  createdAt: new Date(entry.createdAt).toISOString(),
  reviseBy: isoOf(entry.reviseBy),
  openRound: entry.openRound === null ? null : { origin: entry.openRound.origin },
  recognition:
    entry.recognition === null
      ? null
      : {
          id: entry.recognition.id,
          source: entry.recognition.source,
          entryRevisionId: entry.recognition.entryRevisionId,
          fields: entry.recognition.fields.map((field) => ({
            id: field.id,
            schema: field.schema,
          })),
          values: entry.recognition.values,
          createdAt: new Date(entry.recognition.createdAt).toISOString(),
          actorName: entry.recognition.actorName,
          byPanel: entry.recognition.byPanel,
        },
  supplement:
    entry.supplement === null
      ? null
      : {
          requestId: entry.supplement.requestId,
          instanceId: entry.supplement.instanceId,
          requestNo: entry.supplement.requestNo,
          instructions: entry.supplement.instructions,
          requirements: entry.supplement.requirements,
          requestedByName: entry.supplement.requestedByName,
          requestedAt: new Date(entry.supplement.requestedAt).toISOString(),
          dueAt: isoOf(entry.supplement.dueAt),
        },
  refusal:
    entry.refusal === null
      ? null
      : { ...entry.refusal, at: new Date(entry.refusal.at).toISOString() },
  capabilities: entry.capabilities,
})

export const entriesWithFiles = Effect.fnUntraced(function* (
  entries: readonly EntryView[],
  principal: Principal,
) {
  const storage = yield* Storage
  const metadata = yield* storage.metadataMany({
    tenantId: principal.tenantId,
    attachmentIds: [...new Set(entries.flatMap(entryFileIds))],
  })
  const byId = new Map(metadata.map((meta) => [meta.id, meta]))
  return entries.map((entry) => ({
    ...entryDto(entry),
    files: (entry.currentRevision?.attachments ?? []).flatMap((file) => {
      const meta = byId.get(file.attachmentId)
      return meta === undefined ? [] : [attachmentInfo(meta)]
    }),
  }))
})

export const reviewDto = (review: ReviewDetailView) => ({
  id: review.id,
  state: review.state,
  outcome: review.outcome,
  roundNo: review.roundNo,
  origin: review.origin,
  entryId: review.entryId,
  batchId: review.batchId,
  itemId: review.itemId,
  itemTitle: review.itemTitle,
  name: review.name,
  participantName: review.participantName,
  businessNo: review.businessNo,
  unitName: review.unitName,
  unitPath: review.unitPath,
  submittedAt: new Date(review.submittedAt).toISOString(),
  completedAt: review.completedAt === null ? null : new Date(review.completedAt).toISOString(),
  revision: review.revision,
  form: review.form,
  chain: {
    route: review.chain.route,
    stageId: review.chain.stageId,
    normal: review.chain.normal.map(stageDto),
    escalation: review.chain.escalation.map(stageDto),
  },
  actions: review.actions,
  context:
    review.context === null
      ? null
      : {
          basis: review.context.basis,
          worth: review.context.worth,
        },
  events: review.events.map((event) => ({
    kind: event.kind,
    actorId: event.actorId,
    actorName: event.actorName,
    reason: event.reason,
    comment: event.comment,
    suggestedPayload: event.suggestedPayload,
    ...(event.recognition === undefined ? {} : { recognition: event.recognition }),
    at: new Date(event.at).toISOString(),
  })),
  supplements: review.supplements.map(supplementDto),
  recognitionForm: review.recognitionForm,
  capabilities: review.capabilities,
})

/** one step of a route on the wire; only the times change shape */
export const stageDto = (stage: ReviewDetailView['chain']['normal'][number]) => ({
  ...stage,
  opinions:
    stage.opinions === null
      ? null
      : stage.opinions.map((opinion) => ({
          ...opinion,
          at: new Date(opinion.at).toISOString(),
        })),
})

/** one ask and its answer, on the wire: the workbench and the claim's story
 *  read the same shape, so a change to it reaches both */
export const supplementDto = (supplement: ReviewDetailView['supplements'][number]) => ({
  id: supplement.id,
  requestNo: supplement.requestNo,
  status: supplement.status,
  instructions: supplement.instructions,
  requirements: supplement.requirements,
  requestedBy: supplement.requestedBy,
  requestedByName: supplement.requestedByName,
  requestedAt: new Date(supplement.requestedAt).toISOString(),
  dueAt: isoOf(supplement.dueAt),
  answeredAt: supplement.answeredAt === null ? null : new Date(supplement.answeredAt).toISOString(),
  cancelledAt:
    supplement.cancelledAt === null ? null : new Date(supplement.cancelledAt).toISOString(),
  response:
    supplement.response === null
      ? null
      : {
          payload: supplement.response.payload,
          attachments: supplement.response.attachments,
          respondedAt: new Date(supplement.response.respondedAt).toISOString(),
        },
})

/** where a round stands in its plan, a line to a stage */
const timelineDto = (timeline: BatchCardRow['timeline']) =>
  timeline.map((entry) => ({
    phaseId: entry.phaseId,
    displayName: entry.displayName,
    status: entry.status,
    entry: {
      kind: entry.entry.kind,
      at: entry.entry.kind === 'pending' ? null : new Date(entry.entry.at).toISOString(),
    },
  }))

export const roundDto = (round: RoundAtHand) => ({
  id: round.id,
  name: round.name,
  status: round.status,
  timezone: round.timezone,
  participantCount: round.participantCount,
  timeline: timelineDto(round.timeline),
  endedAt: isoOf(round.endedAt),
  tasks: round.tasks,
  unread: round.unread,
})

export const toBatchListDto = (row: BatchCardRow) => ({
  id: row.id,
  name: row.name,
  descriptionMd: row.descriptionMd,
  participantCount: row.participantCount,
  materialRange: parseRange(row.materialRange),
  timezone: row.timezone,
  status: row.status as 'draft' | 'active' | 'archived',
  configRevision: row.configRevision,
  manageable: row.manageable,
  currentPhaseId: row.currentPhaseId,
  currentPhaseName: row.currentPhaseName,
  timeline: timelineDto(row.timeline),
  createdAt: new Date(row.createdAt).toISOString(),
})

export const reviewWithFiles = Effect.fnUntraced(function* (
  review: ReviewDetailView,
  principal: Principal,
) {
  return {
    ...reviewDto(review),
    files: yield* presentAttachmentMetadata(principal.tenantId, reviewFileIds(review)),
  }
})
