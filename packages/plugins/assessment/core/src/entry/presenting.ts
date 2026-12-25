import { Effect, Result } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { opensTo } from '../item/channels.ts'
import { itemOf, type ItemRow, revisionOf } from '../item/db.ts'
import type { Conclusion } from '../review/conclusion.ts'
import type { OpenSupplementRow } from '../review/supplement-db.ts'
import { reviewersVeiled as veiledFor } from '../review/veil.ts'
import { currentRecognitionsOfEntries } from '../scoring/recognition-db.ts'
import { recognitionViewOf } from '../scoring/recognition-view.ts'
import type { OwnerWorkFacts } from './attention-db.ts'
import { entryOf, entryRevisionOf, type EntryRow, revisionAttachmentsOf } from './db.ts'
import type { ActionDecision } from '../phase/gate.ts'
import type { ActionAvailability, EntryDeps, EntryGates } from './deps.ts'
import { type ParticipantAnchor, participantOf, staffReachesParticipant } from './participant-db.ts'
import { appealRouteRefusal, type QuestionFacts, submitRouteRefusal } from './question-facts.ts'
import type {
  EntryRecognitionView,
  EntryRefusalView,
  EntryRevisionView,
  EntryView,
} from './views.ts'

// Turning the rows of a claim into what one reader of it is shown.

export const makeEntryPresenting = (deps: EntryDeps) => {
  /** the phase gate's word on each participant act, per item, asked once per request */
  const gatesFor = (
    as: Principal,
    batchId: string,
    participantId: string,
    itemIds: readonly string[],
  ) =>
    deps
      .participantGates(as, batchId, participantId, itemIds)
      .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (error) => Effect.die(error)))

  const view = (
    entry: EntryRow,
    revision: EntryRevisionView | null,
    as: Principal,
    participant: ParticipantAnchor | null,
    /** the gates of the question, already counted with the time the claim was given */
    gates?: EntryGates,
    supplement?: OpenSupplementRow | null,
    refusal?: EntryRefusalView | null,
    /** the last round's provenance and whether it is still running */
    standing?: { origin: string; begun: boolean; open: boolean },
    /** what it stands recognised as, where the caller read it */
    recognition?: EntryRecognitionView | null,
    /**
     * The conclusion the claim stands on and whether it may still be
     * appealed, where the caller read it; the same answer the appeal itself
     * reads under the lock.
     */
    conclusion?: Conclusion | null,
    /** what the question itself allows, where the caller read it */
    question?: QuestionFacts,
  ): EntryView => {
    const own = participant !== null && participant.userId === as.userId
    const active = own && participant.status === 'active'
    // What the question itself refuses, whatever the minute allows: the
    // writes say the same words for the same facts, so a button offered here
    // is a call that goes through.
    const refusedBy = (act: 'edit' | 'submit' | 'appeal'): ActionDecision | undefined =>
      question === undefined
        ? undefined
        : !question.active
          ? { allowed: false, layer: 'policy', reason: 'item-not-active' }
          : act === 'appeal' && !question.appealRoute
            ? { allowed: false, layer: 'policy', reason: 'no-appeal-route' }
            : undefined
    // A route with nowhere to stand for this person is one more of those
    // facts: every step of it names a level they sit under none of, the
    // write refuses it (`review-level-missing`), and no appointment mends it
    // - so the key says so before the press rather than after (ADR 0007).
    // The write asks it after the phase, and so does the key.
    const lineage = participant?.anchorLineage ?? null
    const routeRefusal = (act: 'submit' | 'appeal'): ActionDecision | undefined => {
      if (question === undefined || lineage === null) return undefined
      const reason =
        act === 'submit'
          ? submitRouteRefusal(question, lineage)
          : appealRouteRefusal(question, lineage)
      return reason === null ? undefined : { allowed: false, layer: 'policy', reason }
    }
    /** the first of these that says no, in the order the write asks them */
    const firstRefusal = (
      ...decisions: readonly (ActionDecision | undefined)[]
    ): ActionDecision | undefined =>
      decisions.find((decision) => decision !== undefined && !decision.allowed)
    // ownership and state say whether an act belongs on this claim at all;
    // the gate says whether this minute allows it. `hidden` is the first
    // kind of no, `blocked` the second - a blocked act renders disabled
    // with its reason, because a vanished button reads as a broken page.
    const when = (fits: boolean, gate?: ActionDecision): ActionAvailability =>
      !active || !fits
        ? { state: 'hidden', reason: null }
        : gate !== undefined && !gate.allowed
          ? { state: 'blocked', reason: gate.reason }
          : { state: 'available', reason: null }
    // A round under way on this claim answers it, whatever the status says:
    // a refused claim under appeal still reads `rejected`, and the writes
    // that would put new material or a second round beside that appeal
    // refuse with this reason, so the screen says it before the press.
    const underway: ActionDecision | undefined =
      standing?.open === true
        ? { allowed: false, layer: 'policy', reason: 'appeal-under-way' }
        : undefined
    return {
      id: entry.id,
      batchId: entry.batchId,
      itemId: entry.itemId,
      participantId: entry.participantId,
      status: entry.status,
      source: entry.source,
      currentRevision: revision,
      currentReviewInstanceId: entry.currentReviewInstanceId,
      createdAt: entry.createdAt,
      reviseBy: entry.reviseBy,
      // only where it is being acted on: an approved claim's history is read
      // in its own account, not pinned to the card
      refusal:
        refusal == null || (entry.status !== 'rejected' && entry.status !== 'needs_revision')
          ? null
          : refusal,
      recognition: recognition ?? null,
      // A round running right now, and what opened it. The claim's own status
      // cannot say so: an appeal leaves it standing where it stood (§32.21),
      // and a card reading "已认定" through an appeal says the argument is
      // over while it is being had.
      openRound:
        standing?.open === true
          ? { origin: standing.origin as NonNullable<EntryView['openRound']>['origin'] }
          : null,
      // an ask is answered by a participant, and somebody off the roster is
      // not one: there is nothing to offer them, and nobody else answers it
      supplement:
        supplement == null || (participant !== null && participant.status !== 'active')
          ? null
          : {
              requestId: supplement.requestId,
              instanceId: supplement.instanceId,
              requestNo: supplement.requestNo,
              instructions: supplement.instructions,
              requirements: supplement.requirements,
              requestedByName: supplement.requestedByName,
              requestedAt: supplement.requestedAt,
              dueAt: supplement.dueAt,
            },
      // discovery, not authorization - the gate is asked again at the act -
      // but the same gate, so a button that renders enabled is a call that
      // goes through. Callers answering a write already hold the fresh row
      // and skip the gates; the screens re-read through the gated paths.
      capabilities: {
        // Editing is the subject's own act, on their own claim. A penalty
        // the office recorded or a fact an import carried in is corrected by
        // voiding it, never by rewriting it - the same rule `abandon` states
        // below, which the write has always enforced and this line had not:
        // the screen offered a press that came back `entry-not-editable`.
        edit: when(
          (entry.source === 'self' || entry.source === 'proxy') &&
            (entry.status === 'draft' ||
              entry.status === 'rejected' ||
              entry.status === 'needs_revision'),
          underway ?? refusedBy('edit') ?? gates?.edit,
        ),
        // a rejected filing may go back as it stands (§32.65): the word was
        // "no, as filed" and the answer may be "look again". What was sent
        // back for revision may not - the round asked for different material
        submit:
          active && entry.status === 'needs_revision'
            ? { state: 'blocked', reason: 'must-revise-first' }
            : when(
                (entry.source === 'self' || entry.source === 'proxy') &&
                  (entry.status === 'draft' || entry.status === 'rejected'),
                firstRefusal(underway, refusedBy('submit'), gates?.submit, routeRefusal('submit')),
              ),
        // Taking work back to edit ends where review begins (§32.69): once
        // anybody has decided, escalated, asked for material or voted -
        // anywhere along a continuation lineage - the words said stand, and
        // the way out is abandoning the claim, not unsaying the round. An
        // appeal round is not withdrawable at all: taking an appeal back is
        // a different act with a different landing, and it is not built.
        withdraw:
          entry.status === 'in_review' && standing?.origin === 'appeal'
            ? { state: 'hidden', reason: null }
            : active && entry.status === 'in_review' && standing?.begun === true
              ? { state: 'blocked', reason: 'review-under-way' }
              : when(entry.status === 'in_review', gates?.withdraw),
        // There has to be a decision to disagree with. A round is one; so is
        // a determination the office wrote without a round, which is the
        // only thing a student can say about a recorded penalty. A claim the
        // rule approved by itself is neither - nobody formed an opinion
        // there, the configuration did, and that is not a thing to appeal.
        appeal:
          // A round already under way is what the write refuses first
          // (`review-already-open`), and an appeal IS such a round: without
          // this the button stayed lit through the appeal it had just
          // opened, and pressing it answered "still under review" - a
          // sentence about a round the reader started.
          standing?.open === true
            ? { state: 'blocked', reason: 'review-already-open' }
            : conclusion !== undefined
              ? // one appeal per conclusion (ruling of 2026-09-25): a
                // conclusion an appeal reached, or one already contested,
                // stays on the card with the reason rather than vanishing
                when(
                  conclusion !== null,
                  conclusion?.exhausted === true
                    ? { allowed: false, layer: 'policy', reason: 'appeal-exhausted' }
                    : firstRefusal(refusedBy('appeal'), gates?.appeal, routeRefusal('appeal')),
                )
              : when(
                  (entry.status === 'approved' || entry.status === 'rejected') &&
                    (entry.currentReviewInstanceId !== null ||
                      ((entry.source === 'record' || entry.source === 'import') &&
                        entry.currentRecognitionId !== null)),
                  firstRefusal(refusedBy('appeal'), gates?.appeal, routeRefusal('appeal')),
                ),
        // Giving a claim up is open across the whole life of the claim,
        // approved included (§32.69): "the school recognized it" and "its
        // owner still uses it this term" are different facts. The phase
        // plan closes it - typically at final publication - so a full
        // quota can be reworked while the term runs, and nothing moves
        // once results are settled.
        //
        // What a student may give up is what a student put forward. A
        // penalty the office recorded, or a fact an import carried in, is
        // not theirs to withdraw - it was never their claim, and letting
        // them abandon it would be letting them delete a deduction. Undoing
        // an administrative fact is an administrative act (see
        // `interveneOnEntry`), and disagreeing with one is an appeal.
        abandon: when(
          (entry.source === 'self' || entry.source === 'proxy') &&
            (entry.status === 'draft' ||
              entry.status === 'rejected' ||
              entry.status === 'needs_revision' ||
              entry.status === 'in_review' ||
              entry.status === 'approved'),
          gates?.abandon,
        ),
      },
    }
  }

  /**
   * The version of a claim this reader is shown (ruling of 2026-09-29): its
   * owner reads the one on their desk; everybody else the one last handed
   * in, which a claim being revised after a return goes on showing until the
   * revision is sent. A draft never handed in shows nothing to anybody but
   * its owner, and `mayReadEntry` keeps them from asking.
   */
  const shownRevisionOf = (
    entry: EntryRow,
    participant: { readonly userId: string } | null,
    as: Principal,
  ) =>
    participant !== null && participant.userId === as.userId
      ? entry.currentRevisionId
      : entry.lastSubmittedRevisionId

  const revisionView = (tenantId: string, revisionId: string | null) =>
    Effect.gen(function* () {
      if (revisionId === null) return null
      const revision = yield* entryRevisionOf(tenantId, revisionId)
      if (revision === null) return null
      const attachments = yield* revisionAttachmentsOf(tenantId, revisionId)
      return {
        id: revision.id,
        revisionNo: revision.revisionNo,
        itemRevisionId: revision.itemRevisionId,
        payload: revision.payload,
        note: revision.note,
        source: revision.source,
        actorId: revision.actorId,
        subjectId: revision.subjectId,
        attachments,
        createdAt: revision.createdAt,
      } satisfies EntryRevisionView
    })

  /** everything several methods reload: the entry with its item and person */
  const loadEntry = (tenantId: string, entryId: string) =>
    Effect.gen(function* () {
      const entry = yield* entryOf(tenantId, entryId)
      if (entry === null) return null
      const item = yield* itemOf(tenantId, entry.itemId)
      const participant = yield* participantOf(tenantId, entry.batchId, entry.participantId)
      return { entry, item: item!, participant: participant! }
    })

  /**
   * Who may read one entry, asked once so every door agrees.
   *
   * Three ways in, and the third is the one that was missing. The subject
   * reads their own history whatever their standing now (§32.56). A batch
   * administrator reads the round they run. And a recorder reads the
   * administrative facts they could have written themselves - the list
   * already offers them those rows, filtered by exactly this permission and
   * this reach, so a detail that asked for the administrator's authority
   * instead answered "no such entry" for a row the same person had just been
   * shown, and the screen behind it did nothing at all.
   *
   * A claim its owner filed is deliberately NOT in the third case: holding
   * `assessment.entry.record` is the power to write facts about people, not
   * the power to read what they submitted about themselves.
   *
   * And a fourth: whoever may view all claims over this participant (ruling
   * of 2026-09-29), or re-determine them (2026-09-25 #33: a result cannot be
   * re-made by somebody who may not read what it was made from), reads
   * every claim of theirs, filed or recorded.
   *
   * The recorder's door is a reading with a task behind it: the record page
   * lists the facts and opens them here. The lists of somebody's claims with
   * no task behind them - their account, their user page - open to the
   * other three only (ruling of 2026-09-29), `userEntriesPage` in sql.
   *
   * Every door but the first opens only onto a claim that was handed in
   * (ruling of 2026-09-29): a draft never sent is its owner's desk, and no
   * authority reads it. What the others read of a claim handed in is the
   * version last handed in (`shownRevisionOf`).
   */
  const mayReadEntry = (
    tenantId: string,
    entry: {
      readonly batchId: string
      readonly source: string
      readonly lastSubmittedRevisionId: string | null
    },
    participant: ParticipantAnchor & { readonly userId: string },
    as: Principal,
  ) =>
    Effect.gen(function* () {
      if (participant.userId === as.userId) return true
      if (entry.lastSubmittedRevisionId === null) return false
      const roster = yield* Effect.result(deps.requireRosterReach(as, tenantId, entry.batchId))
      if (Result.isSuccess(roster)) return true
      const readsAll = yield* staffReachesParticipant({
        tenantId,
        batchId: entry.batchId,
        userId: as.userId,
        permissionCode: ['assessment.entry.read-all', 'assessment.entry.redetermine'],
        participant,
      })
      if (readsAll) return true
      if (entry.source !== 'record' && entry.source !== 'import') return false
      return yield* staffReachesParticipant({
        tenantId,
        batchId: entry.batchId,
        userId: as.userId,
        permissionCode: 'assessment.entry.record',
        participant,
      })
    })

  /** whether this reader is kept from knowing who judged the claim (§32.85) */
  const reviewersVeiled = (
    tenantId: string,
    batchId: string,
    participant: ParticipantAnchor | null,
    as: Principal,
  ) =>
    veiledFor(deps.phaseOpens, {
      tenantId,
      batchId,
      subjectUserId: participant?.userId ?? null,
      readerUserId: as.userId,
    })

  /** the same view with the people who judged it left out */
  const veil = (shown: EntryView, veiled: boolean): EntryView =>
    !veiled
      ? shown
      : {
          ...shown,
          refusal: shown.refusal === null ? null : { ...shown.refusal, actorName: null },
          supplement:
            shown.supplement === null ? null : { ...shown.supplement, requestedByName: null },
        }

  /**
   * What one claim stands recognised as, in the words of the version that
   * judged it.
   *
   * The values are addressed by opaque ids the browser cannot read, so the
   * frozen contract that names them travels with them - the question may
   * have been edited since, and the determination is still about the
   * version it was made under.
   */
  const recognitionOf = (tenantId: string, entry: EntryRow, veiled: boolean) =>
    Effect.gen(function* () {
      if (entry.currentRecognitionId === null) return null
      // Only while the claim actually stands on it. A determination is a
      // round's conclusion, and a claim back under review - appealed,
      // reopened, sent back, withdrawn - has no conclusion just now: the one
      // it used to have is precisely what the open round is revisiting.
      // Showing it anyway told the filer their claim was recognised as
      // something while somebody was deciding whether it still is.
      if (entry.status !== 'approved') return null
      const standing = (yield* currentRecognitionsOfEntries(tenantId, [entry.id]))[0]
      if (standing === undefined) return null
      return yield* recognitionViewOf(standing, veiled)
    })

  /**
   * What `ownerMayRefile` asks of the question itself, before the phase: it
   * is still asked, its current version asks participants to file, and it
   * is filed at all (not derived).
   */
  const questionTakesRefiling = (question: OwnerWorkFacts) => {
    if (!question.active || question.entryChannels === null) return false
    if (!opensTo(question.entryChannels, 'participant')) return false
    const driver = deps.itemTypes.get(question.itemType)
    return driver !== undefined && driver.interaction !== 'derived'
  }

  /**
   * What sending a draft for review asks of the question itself, before the
   * phase: the same refusals `setEntryStatus` reaches before it reads the
   * draft (`item-not-active`, `item-not-configured`,
   * `item-type-not-installed`).
   */
  const questionTakesDraft = (question: OwnerWorkFacts) =>
    question.active &&
    question.entryChannels !== null &&
    deps.itemTypes.get(question.itemType) !== undefined

  /**
   * Whether a claim's owner could revise it and send it again right now: on
   * the roster, on a live question whose current version asks participants
   * to file and is filed at all (not derived), with the phase opening both
   * edit and submit to them. The one condition under which an approved
   * claim may be handed back (ruling of 2026-09-25 #13) - otherwise it would
   * stop counting with nobody able to make it count again. The hand-back and
   * the offer of it on a staff screen ask this one question.
   *
   * `timed` is a hand-back that gives them time: until it runs out they may
   * do both in any phase, so the phase is not asked (§32.120 ②).
   */
  const ownerMayRefile = (
    tenantId: string,
    batchId: string,
    item: ItemRow,
    participant: ParticipantAnchor,
    { timed }: { readonly timed: boolean },
  ) =>
    Effect.gen(function* () {
      if (participant.status !== 'active' || item.status !== 'active') return false
      const revision =
        item.currentRevisionId === null ? null : yield* revisionOf(tenantId, item.currentRevisionId)
      const question = {
        itemType: item.itemType,
        active: true,
        entryChannels: revision === null ? null : revision.entryChannels,
      }
      if (!questionTakesRefiling(question)) return false
      if (timed) return true
      const ctx = { itemId: item.id, participantId: participant.id }
      const edit = yield* deps.subjectGate(tenantId, batchId, 'assessment.entry.edit', ctx)
      if (!edit.allowed) return false
      const submit = yield* deps.subjectGate(tenantId, batchId, 'assessment.entry.submit', ctx)
      return submit.allowed
    })

  return {
    gatesFor,
    view,
    shownRevisionOf,
    revisionView,
    loadEntry,
    mayReadEntry,
    reviewersVeiled,
    veil,
    recognitionOf,
    questionTakesRefiling,
    questionTakesDraft,
    ownerMayRefile,
  }
}

export type EntryPresenting = ReturnType<typeof makeEntryPresenting>
