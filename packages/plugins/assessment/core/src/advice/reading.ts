import { Effect, Layer, Option } from 'effect'
import { transaction, withDatabase, type Orm } from '@qualy/plugin-database/server'
import { entryRevisionOf, revisionAttachmentsOf } from '../entry/db.ts'
import { type ItemRevisionRow, itemOf, revisionOf } from '../item/db.ts'
import { basisOf, descriptionOf } from '../item/display.ts'
import { type BindableField, type ItemTypeDriver, ItemTypeCatalog } from '../plugin.ts'
import { groupsAbove } from '../review/context-db.ts'
import { instanceOf } from '../review/db.ts'
import { filesOfClaims, otherClaimsOf } from '../review/others-db.ts'
import { supplementsOf, type SupplementRow } from '../review/supplement-db.ts'
import type { ScoringPlan } from '../scoring/plan.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { recognitionFormFields } from '../scoring/recognition.ts'
import { dieQuery } from '../server/context.ts'
import { oneBatch } from '../batch/db.ts'
import { type MaterialRange, parseRange } from '../batch/detail.ts'
import {
  AssessmentClaims,
  type ClaimAtHand,
  type ClaimBeside,
  type ClaimFile,
  type Determination,
  type EarlierWord,
  type QuestionAsked,
} from './claim.ts'
import { openRounds, placedAs, wordsOnClaim } from './reading-db.ts'

// One claim put together for whoever holds it against its material.

const asRecord = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : {}

/** the words said on a claim that are still to be answered, as what they are to the material */
const KIND_OF: Readonly<Record<string, EarlierWord['kind']>> = {
  rejected: 'refused',
  escalated: 'doubted',
  appealed: 'contested',
  reopened: 'contested',
  approved: 'remarked',
  'opinion-approved': 'remarked',
  'opinion-rejected': 'remarked',
}

/**
 * What was said before that this round has to answer.
 *
 * Of this round: whatever was passed on with it, and what was asked for. Of
 * the rounds before: why the last one refused it, since that is why the claim
 * is here again - and nothing older, which a later round has answered. That
 * somebody approved or refused is said by nothing here; only their words are.
 */
const stillToAnswer = (
  words: readonly {
    readonly id: string
    readonly kind: string
    readonly reason: string | null
    readonly comment: string | null
    readonly instanceId: string
    readonly roundNo: number
  }[],
  supplements: readonly SupplementRow[],
  instanceId: string,
): readonly EarlierWord[] => {
  const refusal = words.findLast(
    (word) => word.instanceId !== instanceId && word.kind === 'rejected',
  )
  const said = words.filter(
    (word) => word === refusal || (word.instanceId === instanceId && KIND_OF[word.kind]),
  )
  return [
    ...said.map((word): EarlierWord => ({
      id: word.id,
      kind: KIND_OF[word.kind]!,
      reason: word.reason,
      words: word.comment,
      pieces: [],
    })),
    ...supplements
      .filter(({ status }) => status === 'answered')
      .map((asked): EarlierWord => {
        const answers = asRecord(asked.response?.payload)
        return {
          id: asked.id,
          kind: 'asked',
          reason: null,
          words: asked.instructions,
          pieces: asked.requirements.map(({ key, label }) => ({
            label,
            answer: typeof answers[key] === 'string' ? answers[key] : null,
          })),
        }
      }),
  ]
}

/** what a question asks for, and what is settled about it afterwards */
export const asksFor = ({
  displayConfig,
  fields,
  plan,
}: {
  readonly displayConfig: unknown
  readonly fields: readonly BindableField[]
  /** null where there is no arithmetic to be had, as in one that is still being written */
  readonly plan: ScoringPlan | null
}): Omit<QuestionAsked, 'title' | 'groups'> => {
  const bindings = plan?.defaultBindings ?? {}
  return {
    guidance: descriptionOf(displayConfig),
    rule: basisOf(displayConfig),
    fields: fields.map(({ fieldId, payloadKey, schema }) => ({
      id: fieldId,
      key: payloadKey,
      schema,
    })),
    determinations:
      plan === null
        ? []
        : (recognitionFormFields(plan) ?? []).map(({ id, schema }): Determination => ({
            id,
            schema,
            from: Object.hasOwn(bindings, id) ? (bindings[id]?.payloadKey ?? null) : null,
          })),
  }
}

/** and the same of a version of it */
const askedIn = (
  driver: ItemTypeDriver | undefined,
  revision: ItemRevisionRow,
  range: MaterialRange,
) =>
  Effect.map(Effect.option(readScoringPlan(revision)), (plan) =>
    asksFor({
      displayConfig: revision.displayConfig,
      fields: driver?.bindableFields?.(revision.formConfig, { materialRange: range }) ?? [],
      plan: Option.getOrNull(plan),
    }),
  )

/** as many of somebody's other claims as anything is held against, the latest of them */
const BESIDE_MOST = 300

/** somebody's other claims, each read by the form it was filed in */
const claimsBeside = Effect.fnUntraced(function* (
  itemTypes: ItemTypeCatalog['Service'],
  { tenantId, batchId, entryId, range, subject }: ClaimAtHand,
  batchIds: readonly string[],
) {
  const rows = (yield* otherClaimsOf({
    tenantId,
    userId: subject.userId,
    besides: entryId,
    batchIds: [batchId, ...batchIds],
  })).slice(0, BESIDE_MOST)
  const files = yield* filesOfClaims(tenantId, rows)
  return rows.map((row): ClaimBeside => {
    const payload = asRecord(row.payload)
    const fields =
      itemTypes.get(row.itemType)?.bindableFields?.(row.formConfig, { materialRange: range }) ?? []
    return {
      entryId: row.entryId,
      revisionId: row.revisionId,
      batchId: row.batchId,
      batchName: row.batchName,
      itemId: row.itemId,
      title: row.itemTitle,
      fields: fields.map(({ fieldId, payloadKey, schema }) => ({
        id: fieldId,
        key: payloadKey,
        schema,
        value: Object.hasOwn(payload, payloadKey) ? payload[payloadKey] : undefined,
      })),
      note: row.note,
      files: (files.get(row.entryId) ?? []).map(({ attachmentId }) => attachmentId),
    }
  })
})

/** the groups a question counts into, the outermost first */
export const groupNames = (of: { tenantId: string; batchId: string; groupId: string }) =>
  Effect.map(groupsAbove(of), (groups) => groups.map(({ name }) => name))

const make = Effect.gen(function* () {
  const withDb = yield* withDatabase
  const itemTypes = yield* ItemTypeCatalog

  const atHand = Effect.fn('AssessmentClaims.atHand')(function* (
    tenantId: string,
    instanceId: string,
  ) {
    const row = yield* instanceOf(tenantId, instanceId)
    if (row === null) return null
    const revision = yield* entryRevisionOf(tenantId, row.revisionId)
    // the round judges by the question as it froze it, and the filing is read
    // as an answer to that, whatever form it was written under
    const written = revision && (yield* revisionOf(tenantId, revision.itemRevisionId))
    const judged = yield* revisionOf(tenantId, row.recognitionRevisionId)
    if (!revision || !written || !judged) return null
    const driver = itemTypes.get(row.itemType)
    const range = parseRange(row.batchMaterialRange)
    const payload = asRecord(
      driver?.projectPayload === undefined
        ? revision.payload
        : driver.projectPayload(written.formConfig, judged.formConfig, revision.payload),
    )
    const asks = yield* askedIn(driver, judged, range)

    const cited = new Map(
      (driver?.attachmentRefs(written.formConfig, revision.payload) ?? []).map((ref) => [
        ref.attachmentId,
        ref.field,
      ]),
    )
    const filed = (yield* revisionAttachmentsOf(tenantId, row.revisionId)).map(
      ({ attachmentId }): ClaimFile => ({
        attachmentId,
        field: cited.get(attachmentId) ?? null,
        answers: null,
      }),
    )
    const supplements = yield* supplementsOf(tenantId, instanceId)
    const added = supplements.flatMap(({ requestNo, response }) =>
      (response?.attachments ?? []).map(({ attachmentId }): ClaimFile => ({
        attachmentId,
        field: null,
        answers: requestNo,
      })),
    )
    const placed = yield* placedAs(tenantId, row.participantId)
    return {
      tenantId,
      batchId: row.batchId,
      batchName: row.batchName,
      entryId: row.entryId,
      instanceId: row.id,
      itemId: row.itemId,
      revisionId: row.revisionId,
      questionRevisionId: judged.id,
      open: row.state !== 'completed',
      roundNo: row.roundNo,
      contested: row.origin === 'appeal' || row.origin === 'reopen',
      range,
      question: {
        title: row.itemTitle,
        groups: yield* groupNames({ tenantId, batchId: row.batchId, groupId: row.scoreGroupId }),
        ...asks,
        fields: asks.fields.map((field) => ({
          ...field,
          value: Object.hasOwn(payload, field.key) ? payload[field.key] : undefined,
        })),
      },
      subject: {
        participantId: row.participantId,
        userId: row.subjectUserId,
        name: row.subjectName,
        businessNo: row.subjectBusinessNo,
        ...placed,
      },
      note: revision.note,
      // one file may answer two things, and is one piece of material
      files: [...new Map([...filed, ...added].map((file) => [file.attachmentId, file])).values()],
      said: stillToAnswer(yield* wordsOnClaim(tenantId, row.entryId), supplements, instanceId),
    } satisfies ClaimAtHand
  })

  const question = Effect.fn('AssessmentClaims.question')(function* (
    tenantId: string,
    batchId: string,
    itemId: string,
  ) {
    const item = yield* itemOf(tenantId, itemId)
    const batch = yield* oneBatch(tenantId, batchId)
    if (item === null || batch === null || item.batchId !== batchId) return null
    const revision =
      item.currentRevisionId === null ? null : yield* revisionOf(tenantId, item.currentRevisionId)
    if (revision === null) return null
    return {
      title: item.title,
      groups: yield* groupNames({ tenantId, batchId, groupId: item.scoreGroupId }),
      ...(yield* askedIn(itemTypes.get(item.itemType), revision, parseRange(batch.materialRange))),
    } satisfies QuestionAsked
  })

  return AssessmentClaims.of({
    question: (tenantId, batchId, itemId) => dieQuery(withDb(question(tenantId, batchId, itemId))),
    atHand: (tenantId, instanceId) =>
      dieQuery(
        withDb(
          transaction(atHand(tenantId, instanceId), {
            isolation: 'repeatable read',
            readOnly: true,
          }),
        ),
      ),
    beside: (claim, batchIds) => dieQuery(withDb(claimsBeside(itemTypes, claim, batchIds))),
    open: (tenantId, filter) => dieQuery(withDb(openRounds(tenantId, filter))),
  })
})

export const claimsLayer: Layer.Layer<AssessmentClaims, never, Orm | ItemTypeCatalog> =
  Layer.effect(AssessmentClaims, make)
