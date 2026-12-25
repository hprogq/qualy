import { Clock, Effect, Result } from 'effect'
import { type QueryFailed, transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { lockBatch, oneBatch } from '../batch/db.ts'
import {
  BatchNotFound,
  BatchReadOnly,
  DeterminationRefused,
  EntryActionRefused,
  EntryNotFound,
  EntryPayloadInvalid,
  ItemNotFound,
  ItemRevisionConflict,
  ScoringUnavailable,
} from '../errors.ts'
import { boundIssues } from '../issues.ts'
import { opensTo } from '../item/channels.ts'
import { itemOf, type ItemRevisionRow, revisionOf } from '../item/db.ts'
import { announce } from '../live/events.ts'
import { type AttachmentRef, type ItemTypeDriver, ScoringRuntimeCatalog } from '../plugin.ts'
import { fillBoundEvidence } from '../scoring/bound-evidence.ts'
import { probeIdentity, ProbeNeeded, settleWithProbe } from '../scoring/failure-boundary.ts'
import { provenRecognition } from '../scoring/proven-recognition.ts'
import { readScoringPlan } from '../scoring/read-plan.ts'
import { recognitionHash } from '../scoring/recognition.ts'
import { recordAdministrativeEntryTx } from './administrative-write.ts'
import { bindCitedAttachments } from './bind-attachments.ts'
import {
  entryOf,
  insertEntry,
  insertEntryRevision,
  insertRevisionAttachments,
  nextEntryRevisionNo,
  setEntryState,
} from './db.ts'
import { type EntryDeps, refuse } from './deps.ts'
import { heldEntriesOf } from './limit-db.ts'
import { entryRefusalOf } from './limit.ts'
import { participantOf, staffReachesParticipant } from './participant-db.ts'
import type { EntryPresenting } from './presenting.ts'
import type { EntryQuestion } from './question.ts'
import { timeGiven, underTime } from './revising.ts'
import { hasOpenRound } from './round-db.ts'
import type { EntryView } from './views.ts'

// Filing a claim: starting it, and changing what it says.

export interface CreateEntryInput {
  readonly itemId: string
  readonly participantId: string
  /** the question as the caller's screen had it; absent means no claim made */
  readonly expectedItemRevisionId?: string
  readonly payload: unknown
  readonly note?: string
  /** what the office determines by recording it; administrative only */
  readonly recognition?: { readonly values: unknown }
}

export type CreateEntryError =
  | ItemNotFound
  | ItemRevisionConflict
  | BatchNotFound
  | BatchReadOnly
  | EntryActionRefused
  | EntryPayloadInvalid
  | DeterminationRefused
  | ScoringUnavailable
  | AccessDenied

export type ReviseEntryError =
  | EntryNotFound
  | ItemRevisionConflict
  | BatchReadOnly
  | EntryActionRefused
  | EntryPayloadInvalid

export interface FilingMethods {
  readonly createEntry: (
    tenantId: string,
    input: CreateEntryInput,
    as: Principal,
  ) => Effect.Effect<EntryView, CreateEntryError, ScoringRuntimeCatalog>
  readonly appendEntryRevision: (
    tenantId: string,
    entryId: string,
    input: {
      payload: unknown
      note?: string
      expectedItemRevisionId?: string
      /** the version of the claim the writer's screen was drawn from */
      expectedEntryRevisionId?: string
    },
    as: Principal,
  ) => Effect.Effect<EntryView, ReviseEntryError>
}

export const makeFilingMethods = (
  deps: EntryDeps,
  { view, revisionView, loadEntry }: EntryPresenting,
  { driverOf, sameQuestion }: EntryQuestion,
): FilingMethods => {
  const { withDb, storage } = deps

  /**
   * A payload through its driver: decoded against the exact configuration
   * the revision will cite, dates held to the round.
   */
  const decodePayload = (
    driver: ItemTypeDriver,
    revision: ItemRevisionRow,
    payload: unknown,
    materialRange: { start: string; end: string },
  ) =>
    Effect.result(driver.decodePayload(revision.formConfig, payload, { materialRange })).pipe(
      Effect.flatMap((decoded) =>
        Result.isFailure(decoded)
          ? Effect.fail(
              new EntryPayloadInvalid({
                // bounded here too: a driver need not refuse through the
                // class that bounds its list
                issues: boundIssues(
                  (decoded.failure as { issues?: readonly { field: string; reason: string }[] })
                    .issues ?? [{ field: '', reason: 'unreadable' }],
                ),
              }),
            )
          : Effect.succeed(decoded.success),
      ),
    )

  const bindAttachments = (input: {
    tenantId: string
    entryId: string | null
    actorId: string
    refs: readonly AttachmentRef[]
  }) => bindCitedAttachments(storage, input)

  const createEntry: FilingMethods['createEntry'] = Effect.fn('Assessment.createEntry')(
    function* (tenantId, input, as) {
      const runtime = yield* ScoringRuntimeCatalog
      // An administrative record is approved the moment it is written, so
      // what the office determined is proven against the question's
      // arithmetic before the row exists - between two runs of this
      // transaction, never inside one. A student's filing determines
      // nothing and runs once, as before.
      const attempt = (proven: string | null) =>
        withDb(
          transaction(
            Effect.gen(function* () {
              // the first read only locates the batch; nothing else read
              // before the lock may be trusted - a void can land between the
              // read and the lock, and its whole point is that no new work
              // starts after it
              const located = yield* itemOf(tenantId, input.itemId)
              if (located === null) return yield* new ItemNotFound()
              const locked = yield* lockBatch(tenantId, located.batchId, as)
              if (!locked) return yield* new BatchNotFound()
              if (locked.status === 'archived') return yield* new BatchReadOnly()
              const item = (yield* itemOf(tenantId, input.itemId))!
              const participant = yield* participantOf(tenantId, item.batchId, input.participantId)
              if (participant === null) return yield* refuse('create', 'participant-not-found')
              if (participant.status !== 'active') {
                return yield* refuse('create', 'participant-not-active')
              }
              if (item.status !== 'active') return yield* refuse('create', 'item-not-active')
              // a derived question is granted, never filed: there is no claim
              // for anybody - participant or staff - to create under it
              if (driverOf(item)?.interaction === 'derived') {
                return yield* refuse('create', 'item-not-fileable')
              }
              yield* sameQuestion(item, input.expectedItemRevisionId)
              const revision =
                item.currentRevisionId === null
                  ? null
                  : yield* revisionOf(tenantId, item.currentRevisionId)
              if (revision === null) return yield* refuse('create', 'item-not-configured')

              // Which door this comes through is who is filing for whom: a
              // person filing for themselves takes the participant door,
              // anybody else is the office recording a fact about them. The
              // question says which doors are open, and a shut door is a
              // refusal about the question, not a permission the caller
              // lacks - a participant at a question only the office records
              // is told so, and staff at a question only its participants
              // file hear the same words they always did.
              const administrative = participant.userId !== as.userId
              if (administrative && !opensTo(revision.entryChannels, 'administrative')) {
                return yield* refuse('create', 'not-your-participant')
              }
              if (!administrative && !opensTo(revision.entryChannels, 'participant')) {
                // At a question only the office records, a member of that
                // office asking about themselves is a registrar recording
                // against themselves, and that is the refusal that names
                // the rule. Anybody else at the same door is simply told it
                // is shut - which is what a participant who lacks the
                // office's authority is actually looking at.
                const office = yield* deps.authorize(as, 'assessment.entry.record', item.batchId, {
                  itemId: item.id,
                  participantId: participant.id,
                })
                return yield* refuse(
                  'create',
                  opensTo(revision.entryChannels, 'administrative') && office.allowed
                    ? 'self-record-refused'
                    : 'entry-channel-closed',
                )
              }
              const code = administrative ? 'assessment.entry.record' : 'assessment.entry.create'
              const decision = yield* deps.authorize(as, code, item.batchId, {
                itemId: item.id,
                participantId: participant.id,
              })
              if (!decision.allowed) return yield* refuse('create', decision.reason)
              if (administrative) {
                // A record is one person writing a fact about another, and it
                // is approved the moment it is written - no reviewer ever sees
                // it. Both halves of that depend on the two people being two
                // people: a registrar who also sits on the roster must not be
                // able to hand themselves points nobody looked at. The screen
                // not offering them is a courtesy; this is the rule.
                if (participant.userId === as.userId) {
                  return yield* refuse('create', 'self-record-refused')
                }
                const reaches = yield* staffReachesParticipant({
                  tenantId,
                  batchId: item.batchId,
                  userId: as.userId,
                  permissionCode: code,
                  participant,
                })
                if (!reaches) return yield* refuse('create', 'participant-out-of-reach')
                // the basis is the record: an administrative fact without its
                // document reference is an assertion nobody can check
                if ((input.note ?? '').trim() === '') {
                  return yield* refuse('create', 'basis-required')
                }
              }

              // each door counts against its own allowance for the round, so
              // a participant's drafts never shut the office out and the
              // office's findings never shut the participant out
              const full = entryRefusalOf(
                item.maxEntries,
                yield* heldEntriesOf(tenantId, item.id, participant.id),
                administrative ? 'administrative' : 'participant',
              )
              if (full !== null) return yield* refuse('create', full)

              const batch = yield* oneBatch(tenantId, item.batchId)
              const materialRange = deps.parseRange(String(batch!.materialRange))
              const driver = driverOf(item)
              if (driver === undefined) return yield* refuse('create', 'item-type-not-installed')
              const plan = yield* Effect.orDie(readScoringPlan(revision))
              // a field the determination stands for is not asked of the
              // office twice: whatever it left blank is written from what it
              // determined, and the decoder then judges the two as one
              const payload =
                administrative &&
                typeof input.payload === 'object' &&
                input.payload !== null &&
                !Array.isArray(input.payload)
                  ? fillBoundEvidence(
                      plan,
                      input.payload as Record<string, unknown>,
                      input.recognition === undefined
                        ? {}
                        : ((input.recognition.values ?? {}) as Record<string, unknown>),
                    )
                  : input.payload
              const decoded = yield* decodePayload(driver, revision, payload, materialRange)
              // a determination is a thing only an approving door may carry:
              // a student filing a claim does not get to say what it is worth
              if (!administrative && input.recognition !== undefined) {
                return yield* new EntryPayloadInvalid({
                  issues: [{ field: 'recognition', reason: 'not-allowed' }],
                })
              }
              // and where the door does carry one, it has to actually carry
              // it: a record is approved the moment it is written, so a
              // request that omits a non-empty determination would have the
              // defaults recorded as the officer's words unseen
              if (
                administrative &&
                input.recognition === undefined &&
                Object.keys(plan.recognitionSchemas).length > 0
              ) {
                return yield* new EntryPayloadInvalid({
                  issues: [{ field: 'recognition', reason: 'required' }],
                })
              }

              // What the office determined by recording this, proven complete
              // and proven scorable before anything is written. The member of
              // staff filing it is its author, so what they send is
              // authoritative and the plan's defaults are only what the form
              // was pre-filled with - the same rule as a reviewer's approval.
              const determined = administrative
                ? yield* provenRecognition(
                    plan,
                    input.recognition === undefined ? {} : input.recognition.values,
                    materialRange,
                  )
                : undefined
              if (determined !== undefined) {
                const identity = probeIdentity({
                  revisionId: revision.id,
                  planHash: plan.planHash,
                  recognition: recognitionHash(determined),
                })
                if (proven !== identity) {
                  return yield* new ProbeNeeded({
                    probe: {
                      identity,
                      revisionId: revision.id,
                      tenantId,
                      batchId: item.batchId,
                      itemId: item.id,
                      plan,
                      recognition: determined,
                    },
                  })
                }
              }

              const refs = driver.attachmentRefs(revision.formConfig, decoded)
              yield* bindAttachments({ tenantId, entryId: null, actorId: as.userId, refs })
              // An administrative fact goes through the one writer both doors
              // use, so a record and an import cannot drift into writing the
              // same thing differently. A participant's own filing does not:
              // it is a draft with no determination, which is a different
              // sequence and not a special case of this one.
              const { entryId, revisionId } = administrative
                ? yield* recordAdministrativeEntryTx({
                    tenantId,
                    batchId: item.batchId,
                    itemId: item.id,
                    itemRevisionId: revision.id,
                    participantId: participant.id,
                    subjectUserId: participant.userId,
                    actorUserId: as.userId,
                    payload: decoded,
                    recognition: determined,
                    basis: input.note ?? '',
                    source: 'record',
                    attachments: refs,
                  })
                : yield* Effect.gen(function* () {
                    const id = yield* insertEntry({
                      tenantId,
                      batchId: item.batchId,
                      itemId: item.id,
                      participantId: participant.id,
                      source: 'self',
                      status: 'draft',
                    })
                    const written = yield* insertEntryRevision({
                      tenantId,
                      entryId: id,
                      itemId: item.id,
                      itemRevisionId: revision.id,
                      revisionNo: 1,
                      payload: decoded,
                      actorId: as.userId,
                      subjectId: participant.userId,
                      source: 'self',
                      note: input.note?.trim() || null,
                    })
                    yield* insertRevisionAttachments(
                      tenantId,
                      written,
                      refs.map((ref, position) => ({
                        attachmentId: ref.attachmentId,
                        position,
                      })),
                    )
                    yield* setEntryState({
                      tenantId,
                      entryId: id,
                      from: ['draft'],
                      to: 'draft',
                      currentRevisionId: written,
                    })
                    return { entryId: id, revisionId: written }
                  })
              yield* announce(tenantId, item.batchId, [
                { kind: 'entries-changed', subjectUserId: participant.userId },
                ...(administrative
                  ? [{ kind: 'result-changed' as const, subjectUserId: participant.userId }]
                  : []),
              ])
              const entry = (yield* entryOf(tenantId, entryId))!
              return view(entry, yield* revisionView(tenantId, revisionId), as, participant)
            }),
          ).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
        )
      return yield* settleWithProbe(
        runtime,
        attempt,
        (first, again) =>
          new ItemRevisionConflict({ itemId: first.itemId, currentRevisionId: again.revisionId }),
      )
    },
  )

  const appendEntryRevision: FilingMethods['appendEntryRevision'] = Effect.fn(
    'Assessment.appendEntryRevision',
  )(function* (tenantId, entryId, input, as) {
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          const located = yield* entryOf(tenantId, entryId)
          if (located === null) return yield* new EntryNotFound()
          const locked = yield* lockBatch(tenantId, located.batchId, as)
          if (locked!.status === 'archived') return yield* new BatchReadOnly()
          // only what was read under the lock is trusted; the locate read
          // races with voids by design
          const { entry, item, participant } = (yield* loadEntry(tenantId, entryId))!
          // editing is the subject's own act, always: proxies file once and
          // hold nothing afterwards, staff records are corrected by voiding
          if (participant.userId !== as.userId) return yield* refuse('edit', 'not-your-entry')
          if (participant.status !== 'active')
            return yield* refuse('edit', 'participant-not-active')
          if (entry.source === 'record' || entry.source === 'import') {
            return yield* refuse('edit', 'entry-not-editable')
          }
          if (
            entry.status !== 'draft' &&
            entry.status !== 'rejected' &&
            entry.status !== 'needs_revision'
          ) {
            return yield* refuse('edit', 'entry-not-editable')
          }
          // A refused claim under appeal still reads `rejected` (§32.21), and
          // the appeal is judging the filing it was opened on: a new version
          // now would move the claim out from under its own round. Changing
          // the material is the other door, and it opens when the round ends.
          if (yield* hasOpenRound(tenantId, entryId)) {
            return yield* refuse('edit', 'appeal-under-way')
          }
          if (item.status !== 'active') return yield* refuse('edit', 'item-not-active')
          yield* sameQuestion(item, input.expectedItemRevisionId)
          // another tab or device can have saved since this screen was
          // drawn: writing on top would replace that version unseen
          if (
            input.expectedEntryRevisionId !== undefined &&
            input.expectedEntryRevisionId !== entry.currentRevisionId
          ) {
            return yield* refuse('edit', 'entry-changed')
          }
          const revision =
            item.currentRevisionId === null
              ? null
              : yield* revisionOf(tenantId, item.currentRevisionId)
          if (revision === null || !opensTo(revision.entryChannels, 'participant')) {
            return yield* refuse('edit', 'entry-not-editable')
          }
          const decision = underTime(
            yield* deps
              .authorize(as, 'assessment.entry.edit', entry.batchId, {
                itemId: item.id,
                participantId: participant.id,
              })
              .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (error) => Effect.die(error))),
            timeGiven(entry, yield* Clock.currentTimeMillis),
          )
          if (!decision.allowed) return yield* refuse('edit', decision.reason)

          const batch = yield* oneBatch(tenantId, entry.batchId)
          const materialRange = deps.parseRange(String(batch!.materialRange))
          const driver = driverOf(item)
          if (driver === undefined) return yield* refuse('edit', 'item-type-not-installed')
          const decoded = yield* decodePayload(driver, revision, input.payload, materialRange)
          const revisionNo = yield* nextEntryRevisionNo(tenantId, entryId)
          const revisionId = yield* insertEntryRevision({
            tenantId,
            entryId,
            itemId: item.id,
            itemRevisionId: revision.id,
            revisionNo,
            payload: decoded,
            actorId: as.userId,
            subjectId: participant.userId,
            source: 'self',
            note: input.note?.trim() || null,
          })
          const refs = driver.attachmentRefs(revision.formConfig, decoded)
          yield* bindAttachments({ tenantId, entryId, actorId: as.userId, refs })
          yield* insertRevisionAttachments(
            tenantId,
            revisionId,
            refs.map((ref, position) => ({ attachmentId: ref.attachmentId, position })),
          )
          // a rejected entry, or one an administrator sent back, re-enters
          // work through its next revision
          yield* setEntryState({
            tenantId,
            entryId,
            from: ['draft', 'rejected', 'needs_revision'],
            to: 'draft',
            currentRevisionId: revisionId,
          })
          yield* announce(tenantId, entry.batchId, [
            { kind: 'entries-changed', subjectUserId: participant.userId },
          ])
          const written = (yield* entryOf(tenantId, entryId))!
          return view(written, yield* revisionView(tenantId, revisionId), as, participant)
        }),
      ).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
    )
  })

  return {
    createEntry,

    appendEntryRevision,
  }
}
