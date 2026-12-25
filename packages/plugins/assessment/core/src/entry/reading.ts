import { Clock, Effect, Result } from 'effect'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { type BadRequest, cursorUnusable, pageSize } from '@qualy/api-kit/schema'
import type { QueryFailed } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { oneBatch } from '../batch/db.ts'
import { BatchNotFound, EntryNotFound, ParticipantNotFound } from '../errors.ts'
import { itemOf, revisionOf } from '../item/db.ts'
import {
  type Conclusion,
  conclusionOfEntry,
  conclusionsOf,
  roundEffectOf,
} from '../review/conclusion.ts'
import { withdrawStandingsOf } from '../review/db.ts'
import { responseRuleNow } from '../review/deadline.ts'
import { readPolicy } from '../review/policy.ts'
import { openSupplementsOfEntries, supplementsOfInstances } from '../review/supplement-db.ts'
import { responseChoices } from '../review/terms.ts'
import { unnamedUnlessOwn } from '../review/veil.ts'
import { participantRowByUser } from '../scoring/db.ts'
import { currentRecognitionsOfEntries, recognitionsOfEntry } from '../scoring/recognition-db.ts'
import { recognitionViewOf } from '../scoring/recognition-view.ts'
import { recognitionHash } from '../scoring/recognition.ts'
import { activeItemIdsOf, ownerWorkFactsOf, unreadEntryIdsOf } from './attention-db.ts'
import { coursesOf } from './course.ts'
import {
  attachmentsOfRevisions,
  entriesOfParticipantPage,
  entryCreatedIso,
  entryEventsOf,
  entryRevisionsOf,
  type EntryRow,
} from './db.ts'
import type { ActionDecision } from '../phase/gate.ts'
import { type ActionAvailability, byPanel, type EntryDeps } from './deps.ts'
import { heldInRoundOf } from './limit-db.ts'
import { accountRefusalOf } from './limit.ts'
import { type ParticipantAnchor, participantOf, staffReachesParticipant } from './participant-db.ts'
import type { EntryPresenting } from './presenting.ts'
import { questionFactsOf, submitRouteRefusal } from './question-facts.ts'
import { gatesUnderTime, timeGiven } from './revising.ts'
import { eventsOfRounds, latestRefusalOf, roundsOfEntry } from './round-db.ts'
import type { EntryHistoryView, EntryRoundView, EntryView, ParticipantEntryView } from './views.ts'

// Claims read: by whoever filed them, by whoever judges them, and by whoever
// answers for the account.

export interface EntryReading {
  readonly getEntry: (
    tenantId: string,
    entryId: string,
    as: Principal,
  ) => Effect.Effect<EntryView, EntryNotFound>
  /**
   * Whether this person may read that entry at all - the same boundary the
   * detail and its history use, offered to the doors that hold a citation
   * rather than a row (an attachment is one).
   */
  readonly mayReadEntryById: (
    tenantId: string,
    entryId: string,
    as: Principal,
  ) => Effect.Effect<boolean>
  /**
   * Of the questions the owner's drafts and claims sent back stand on, the
   * ones they could get on with right now, for a line that offers to
   * continue only what would go through. Each asks what its own write asks:
   * a draft is finished by sending it, so the submit gate is enough; a claim
   * sent back needs a new version sent, so both gates (`ownerMayRefile`) -
   * and neither while it was sent back with time that has not run out
   * (`timed`, a subset of `toFix`). Asked by the owner themselves, whose
   * gates these are.
   */
  readonly itemsOwnerMayContinue: (
    tenantId: string,
    batchId: string,
    participantId: string,
    asked: {
      readonly draft: readonly string[]
      readonly toFix: readonly string[]
      readonly timed: readonly string[]
    },
    as: Principal,
  ) => Effect.Effect<{ readonly draft: ReadonlySet<string>; readonly toFix: ReadonlySet<string> }>
  readonly listMyEntries: (
    tenantId: string,
    batchId: string,
    page: { cursor?: string; limit?: string },
    as: Principal,
  ) => Effect.Effect<
    {
      participantId: string
      entries: readonly EntryView[]
      /**
       * The phase gate's word on filing into each active question, whether
       * its route has anywhere to stand for this person, and on creating,
       * the owner's own allowance in the round
       */
      filing: readonly {
        itemId: string
        create: ActionAvailability
        submit: ActionAvailability
      }[]
      nextCursor: string | null
      attention: { unreadEntryIds: readonly string[] }
    },
    BatchNotFound | ParticipantNotFound | AccessDenied | BadRequest
  >
  /**
   * One named participant's claims, for whoever administers the round.
   *
   * Deliberately not `listMyEntries` with a different subject. That one
   * also answers what its reader may do next - the phase gate per question,
   * the unread marks - and none of that is a fact about the participant: it
   * is the participant's own working state, and an administrator reading an
   * account has no use for it and no business seeing it. What this adds
   * instead is the determination each claim currently stands on, which is
   * the half the owner's own page never needed.
   */
  readonly listParticipantEntries: (
    tenantId: string,
    batchId: string,
    participantId: string,
    page: { cursor?: string; limit?: string },
    as: Principal,
  ) => Effect.Effect<
    {
      participantId: string
      entries: readonly ParticipantEntryView[]
      nextCursor: string | null
    },
    BatchNotFound | ParticipantNotFound | AccessDenied | BadRequest
  >
  readonly getEntryHistory: (
    tenantId: string,
    entryId: string,
    as: Principal,
  ) => Effect.Effect<EntryHistoryView, EntryNotFound>
}

export const makeEntryReading = (
  deps: EntryDeps,
  {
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
  }: EntryPresenting,
): EntryReading => {
  const { withDb } = deps

  const itemsOwnerMayContinue: EntryReading['itemsOwnerMayContinue'] = (
    tenantId,
    batchId,
    participantId,
    asked,
    as,
  ) =>
    withDb(
      Effect.gen(function* () {
        const draft = new Set<string>()
        const toFix = new Set<string>()
        const participant = yield* participantOf(tenantId, batchId, participantId)
        // the gates below are the reader's own, so they answer for this
        // participant only when the reader is them
        if (
          participant === null ||
          participant.status !== 'active' ||
          participant.userId !== as.userId
        ) {
          return { draft, toFix }
        }
        // every question the card names, and every gate on them, read once
        const itemIds = [...new Set([...asked.draft, ...asked.toFix])]
        const questions = yield* ownerWorkFactsOf(tenantId, batchId, itemIds)
        const gates = yield* gatesFor(as, batchId, participantId, [...questions.keys()])
        for (const itemId of new Set(asked.draft)) {
          const question = questions.get(itemId)
          if (question === undefined || !questionTakesDraft(question)) continue
          if (gates.get(itemId)?.submit.allowed === true) draft.add(itemId)
        }
        for (const itemId of new Set(asked.toFix)) {
          const question = questions.get(itemId)
          if (question === undefined || !questionTakesRefiling(question)) continue
          const gate = gates.get(itemId)
          if (
            asked.timed.includes(itemId) ||
            (gate?.edit.allowed === true && gate.submit.allowed)
          ) {
            toFix.add(itemId)
          }
        }
        return { draft, toFix }
      }),
    ).pipe(Effect.orDie)

  /** the same question by id, for the doors that hold a citation rather than a row */
  const mayReadEntryById = (
    tenantId: string,
    entryId: string,
    as: Principal,
  ): Effect.Effect<boolean> =>
    withDb(
      Effect.gen(function* () {
        const loaded = yield* loadEntry(tenantId, entryId)
        if (loaded === null) return false
        return yield* mayReadEntry(tenantId, loaded.entry, loaded.participant, as)
      }),
      // a database that cannot answer is not a refusal to hand to a caller
      // deciding whether to show a file; it is this process being broken
    ).pipe(Effect.orDie)

  const getEntry: EntryReading['getEntry'] = Effect.fn('Assessment.getEntry')(
    function* (tenantId, entryId, as) {
      return yield* withDb(
        Effect.gen(function* () {
          const loaded = yield* loadEntry(tenantId, entryId)
          if (loaded === null) return yield* new EntryNotFound()
          const { entry, participant } = loaded
          // everyone learns nothing - not even existence - without a way in
          if (!(yield* mayReadEntry(tenantId, entry, participant, as))) {
            return yield* new EntryNotFound()
          }
          const asked = yield* openSupplementsOfEntries(tenantId, [entryId])
          const said = yield* latestRefusalOf(tenantId, [entryId])
          // Whatever the claim's own status says. An appeal leaves the claim
          // standing where it stood (§32.21), so "is a round running" cannot
          // be read off the status - and it is what decides both the word on
          // the card and whether another appeal may be started.
          const standings =
            entry.currentReviewInstanceId === null
              ? new Map<string, { origin: string; begun: boolean; open: boolean }>()
              : yield* withdrawStandingsOf(tenantId, [entry.currentReviewInstanceId])
          const veiled = yield* reviewersVeiled(tenantId, entry.batchId, participant, as)
          const question = (yield* questionFactsOf(tenantId, [entry.itemId])).get(entry.itemId)
          return veil(
            view(
              entry,
              yield* revisionView(tenantId, shownRevisionOf(entry, participant, as)),
              as,
              participant,
              undefined,
              asked[0] ?? null,
              said.get(entryId) ?? null,
              entry.currentReviewInstanceId === null
                ? undefined
                : standings.get(entry.currentReviewInstanceId),
              yield* recognitionOf(tenantId, entry, veiled),
              yield* conclusionOfEntry(tenantId, entryId),
              question,
            ),
            veiled,
          )
        }).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
      )
    },
  )

  const listMyEntries: EntryReading['listMyEntries'] = Effect.fn('Assessment.listMyEntries')(
    function* (tenantId, batchId, page, as) {
      const fingerprint = `my-entries:${batchId}:${as.userId}`
      const key = readQueryCursor(page.cursor, fingerprint, ['timestamp', 'uuid'])
      if (key === null) return yield* cursorUnusable()
      const limit = pageSize(page.limit, DEFAULT_PAGE_SIZE)
      return yield* withDb(
        Effect.gen(function* () {
          const batch = yield* oneBatch(tenantId, batchId)
          if (!batch) return yield* new BatchNotFound()
          // one's own filings only, behind the same door as every other
          // read of the round; the membership row is historical standing
          yield* deps.requireBatchVisible(tenantId, batchId, as)
          const membership = yield* participantRowByUser(tenantId, batchId, as.userId)
          if (membership === null) return yield* new ParticipantNotFound()
          const participant = (yield* participantOf(tenantId, batchId, membership.id))!
          const rows = yield* entriesOfParticipantPage({
            tenantId,
            batchId,
            participantId: membership.id,
            after: key === undefined ? undefined : [key[0]!, key[1]!],
            limit: limit + 1,
          })
          const pageRows = rows.slice(0, limit)
          // gates per item: the questions being asked now, plus whatever
          // items the page's claims still name (a claim outlives its item)
          const activeItems = yield* activeItemIdsOf(tenantId, batchId)
          const gatesByItem = yield* gatesFor(as, batchId, membership.id, [
            ...new Set([...activeItems, ...pageRows.map((entry) => entry.itemId)]),
          ])
          // A withdrawn question takes no new work on the claims it leaves
          // behind, and one with no escalation step hears no appeal, whatever
          // the phase opens: read once for the page, said by the view the
          // same way the detail says it. The questions being asked now are
          // read with them, for what filing into each would meet.
          const questions = yield* questionFactsOf(tenantId, [
            ...new Set([...activeItems, ...pageRows.map((entry) => entry.itemId)]),
          ])
          const askedByEntry = new Map(
            (yield* openSupplementsOfEntries(
              tenantId,
              pageRows.map((entry) => entry.id),
            )).map((asked) => [asked.entryId, asked]),
          )
          // one query for the page, not one per card
          const standings = yield* withdrawStandingsOf(
            tenantId,
            // whatever the claim's own status says: an appeal leaves it
            // standing where it stood (§32.21), so a round running right now
            // is not something the status can be read for
            pageRows
              .filter((one) => one.currentReviewInstanceId !== null)
              .map((one) => one.currentReviewInstanceId!),
          )
          const saidByEntry = yield* latestRefusalOf(
            tenantId,
            pageRows
              .filter((one) => one.status === 'rejected' || one.status === 'needs_revision')
              .map((one) => one.id),
          )
          // what each claim stands on, and whether it is still appealable
          const conclusions = yield* conclusionsOf(
            tenantId,
            pageRows.map((one) => one.id),
          )
          const entries: EntryView[] = []
          const now = yield* Clock.currentTimeMillis
          const veiled = yield* reviewersVeiled(tenantId, batchId, participant, as)
          for (const entry of pageRows) {
            entries.push(
              veil(
                view(
                  entry,
                  yield* revisionView(tenantId, entry.currentRevisionId),
                  as,
                  participant,
                  gatesUnderTime(gatesByItem.get(entry.itemId), timeGiven(entry, now)),
                  askedByEntry.get(entry.id) ?? null,
                  saidByEntry.get(entry.id) ?? null,
                  entry.currentReviewInstanceId === null
                    ? undefined
                    : standings.get(entry.currentReviewInstanceId),
                  yield* recognitionOf(tenantId, entry, veiled),
                  conclusions.get(entry.id) ?? null,
                  questions.get(entry.itemId),
                ),
                veiled,
              ),
            )
          }
          // What filing into each question would meet, before any claim
          // exists. Discovery only, like the per-claim block: the act itself
          // is authorized again on the way in. These rows answer for the
          // phase, for a route with nowhere to stand for this person, and
          // for the owner's own allowance in the round - none of which the
          // screen can work out from one page of claims; the other
          // structural reasons (the question's own quota, its doors, a
          // voided item) stay with the screen. The phase is asked first, as
          // the write asks it.
          //
          // The route is ADR 0007's refusal said before anything is filled
          // in rather than at the end of it: every step names a level this
          // person sits under none of, so the submission would be refused
          // and no appointment mends it. Starting a claim that can never be
          // handed on is not offered either; a draft already written stays
          // the owner's to keep.
          const own = participant.userId === as.userId && participant.status === 'active'
          const routeOf = (itemId: string): string | null => {
            const question = questions.get(itemId)
            if (question === undefined || !question.participantFiled) return null
            return submitRouteRefusal(question, participant.anchorLineage)
          }
          const opening = (
            decision?: ActionDecision,
            route: string | null = null,
          ): ActionAvailability =>
            !own
              ? { state: 'hidden', reason: null }
              : decision !== undefined && !decision.allowed
                ? { state: 'blocked', reason: decision.reason }
                : route !== null
                  ? { state: 'blocked', reason: route }
                  : { state: 'available', reason: null }
          const roundFull = own
            ? accountRefusalOf(yield* heldInRoundOf(tenantId, membership.id), 'participant')
            : null
          const creating = (
            decision?: ActionDecision,
            route: string | null = null,
          ): ActionAvailability => {
            const gated = opening(decision, route)
            return gated.state === 'available' && roundFull !== null
              ? { state: 'blocked', reason: roundFull }
              : gated
          }
          const filing = activeItems.map((itemId) => {
            const gate = gatesByItem.get(itemId)
            const route = routeOf(itemId)
            return {
              itemId,
              create: creating(gate?.create, route),
              submit: opening(gate?.submit, route),
            }
          })
          const last = pageRows[pageRows.length - 1]
          const lastIso =
            rows.length > limit && last !== undefined
              ? yield* entryCreatedIso(tenantId, last.id)
              : null
          return {
            participantId: membership.id,
            entries,
            filing,
            nextCursor:
              lastIso !== null && last !== undefined
                ? encodeQueryCursor(fingerprint, [lastIso, last.id])
                : null,
            attention: {
              unreadEntryIds: yield* unreadEntryIdsOf({
                tenantId,
                batchId,
                participantId: membership.id,
              }),
            },
          }
        }).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
      )
    },
  )

  /**
   * The corrections a member of staff may offer on one person's claims,
   * decided once per page: the authority and the phase through the same
   * door the acts pass, the reach over this participant, and the question
   * each claim answers. Somebody without the authority, or reading their own
   * claims, is offered neither reopening nor re-determining - not a disabled
   * button. Handing a claim back is offered to whoever administers the
   * roster, on the same `ownerMayRefile` the hand-back asks.
   */
  const correctionOffers = (
    tenantId: string,
    batch: { readonly id: string; readonly status: string },
    participant: ParticipantAnchor,
    rows: readonly EntryRow[],
    as: Principal,
  ) =>
    Effect.gen(function* () {
      const door = (code: string) =>
        Effect.gen(function* () {
          if (participant.userId === as.userId || batch.status === 'archived') return null
          const decision = yield* deps
            .authorize(as, code, batch.id, { participantId: participant.id })
            .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (error) => Effect.die(error)))
          if (!decision.allowed && decision.layer === 'authority') return null
          const reaches = yield* staffReachesParticipant({
            tenantId,
            batchId: batch.id,
            userId: as.userId,
            permissionCode: code,
            participant,
          })
          return reaches ? decision : null
        })
      const reopen = yield* door('assessment.review.reopen')
      const redetermine = yield* door('assessment.entry.redetermine')
      // Handing a claim back is running the round: the roster's own door,
      // with no phase in it. For an approved claim, whether its owner could
      // take it up again now is asked of the same question the hand-back
      // itself asks, once per question on the page.
      const administers =
        batch.status !== 'archived' &&
        Result.isSuccess(yield* Effect.result(deps.requireRosterReach(as, tenantId, batch.id)))
      const refilable = new Map<string, boolean>()
      // a round that sets deadlines hands a claim back with time to put it
      // right, which answers for the phase - while there is any to give
      const rule = administers ? yield* responseRuleNow(tenantId, batch.id) : null
      const givesTime =
        rule !== null && responseChoices(rule, yield* Clock.currentTimeMillis).days.length > 0
      if (administers) {
        for (const itemId of new Set(
          rows.filter((row) => row.status === 'approved').map((row) => row.itemId),
        )) {
          const item = yield* itemOf(tenantId, itemId)
          refilable.set(
            itemId,
            item !== null &&
              (yield* ownerMayRefile(tenantId, batch.id, item, participant, { timed: givesTime })),
          )
        }
      }
      const conclusions =
        reopen === null
          ? new Map<string, Conclusion>()
          : yield* conclusionsOf(
              tenantId,
              rows.map((row) => row.id),
            )
      const questions = new Map<string, { active: boolean; escalation: boolean }>()
      if (reopen !== null || redetermine !== null) {
        for (const itemId of new Set(rows.map((row) => row.itemId))) {
          const item = yield* itemOf(tenantId, itemId)
          const live =
            item === null || item.currentRevisionId === null
              ? null
              : yield* revisionOf(tenantId, item.currentRevisionId)
          questions.set(itemId, {
            active: item !== null && item.status === 'active',
            escalation: live !== null && readPolicy(live.reviewPolicy).escalation.length > 0,
          })
        }
      }
      const hidden: ActionAvailability = { state: 'hidden', reason: null }
      const blocked = (reason: string): ActionAvailability => ({ state: 'blocked', reason })
      const open: ActionAvailability = { state: 'available', reason: null }
      return (entry: EntryRow, running: boolean): ParticipantEntryView['corrections'] => {
        const question = questions.get(entry.itemId)
        const decided = entry.status === 'approved' || entry.status === 'rejected'
        const filed = entry.source !== 'record' && entry.source !== 'import'
        return {
          // back to its owner: a filing under review whatever the phase, or
          // an approved one only while its owner could take it up again
          returnForRevision:
            !administers || !filed || (entry.status !== 'in_review' && entry.status !== 'approved')
              ? hidden
              : rule !== null && !givesTime
                ? blocked('no-time-to-answer')
                : entry.status === 'approved' && refilable.get(entry.itemId) !== true
                  ? blocked('owner-cannot-refile')
                  : open,
          // the escalation route again: a conclusion to contest, no round
          // already running, and a route to walk
          reopen:
            reopen === null || !conclusions.has(entry.id)
              ? hidden
              : running
                ? blocked('review-already-open')
                : question?.active !== true
                  ? blocked('item-not-active')
                  : !question.escalation
                    ? blocked('no-appeal-route')
                    : participant.status !== 'active'
                      ? blocked('participant-not-active')
                      : !reopen.allowed
                        ? blocked(reopen.reason)
                        : open,
          // a new result for any decided claim; a round still running is
          // ended with it, which the screen says before it is pressed
          redetermine:
            redetermine === null || !decided
              ? hidden
              : question?.active !== true
                ? blocked('item-not-active')
                : !redetermine.allowed
                  ? blocked(redetermine.reason)
                  : open,
        }
      }
    })

  const listParticipantEntries: EntryReading['listParticipantEntries'] = Effect.fn(
    'Assessment.listParticipantEntries',
  )(function* (tenantId, batchId, participantId, page, as) {
    // the cursor is bound to this batch AND this participant: a cursor is
    // only meaningful against the question it came from, and "the same page
    // of somebody else's claims" is a different question
    const fingerprint = `participant-entries:${batchId}:${participantId}`
    const key = readQueryCursor(page.cursor, fingerprint, ['timestamp', 'uuid'])
    if (key === null) return yield* cursorUnusable()
    const limit = pageSize(page.limit, DEFAULT_PAGE_SIZE)
    return yield* withDb(
      Effect.gen(function* () {
        const batch = yield* oneBatch(tenantId, batchId)
        if (!batch) return yield* new BatchNotFound()
        // one refusal for an id out of reach and an id naming nobody, so a
        // reader without reach cannot learn whether an id is on this roster
        const reading = yield* deps.requireAccountReach(as, tenantId, batchId, participantId)
        // somebody's claims with no task in hand are read by a reading power
        // (ruling of 2026-09-29); a recorder reads the account beside them
        // and the office's own records on the record page
        if (reading !== 'whole') {
          return yield* new AccessDenied({ reason: 'cannot view the claims of this participant' })
        }
        const participant = yield* participantOf(tenantId, batchId, participantId)
        if (participant === null) return yield* new ParticipantNotFound()
        // the claims handed in, which is what `mayReadEntry` opens to
        // anybody but their owner: a page that listed the rest would offer
        // rows that answer with a refusal
        const rows = yield* entriesOfParticipantPage({
          tenantId,
          batchId,
          participantId,
          handedInOnly: participant.userId !== as.userId,
          after: key === undefined ? undefined : [key[0]!, key[1]!],
          limit: limit + 1,
        })
        const pageRows = rows.slice(0, limit)
        // one query per page for each thing a row needs, never one per row
        const askedByEntry = new Map(
          (yield* openSupplementsOfEntries(
            tenantId,
            pageRows.map((entry) => entry.id),
          )).map((asked) => [asked.entryId, asked]),
        )
        const standings = yield* withdrawStandingsOf(
          tenantId,
          pageRows
            .filter((one) => one.currentReviewInstanceId !== null)
            .map((one) => one.currentReviewInstanceId!),
        )
        const saidByEntry = yield* latestRefusalOf(
          tenantId,
          pageRows
            .filter((one) => one.status === 'rejected' || one.status === 'needs_revision')
            .map((one) => one.id),
        )
        const recognitions = new Map(
          (yield* currentRecognitionsOfEntries(
            tenantId,
            pageRows.map((entry) => entry.id),
          )).map((one) => [one.entryId, one]),
        )
        // a member of staff reading their own roster row is still the one
        // who filed, and is told what the filer is told
        const veiled = yield* reviewersVeiled(tenantId, batchId, participant, as)
        const corrections = yield* correctionOffers(
          tenantId,
          { id: batchId, status: batch.status },
          participant,
          pageRows,
          as,
        )
        const entries: ParticipantEntryView[] = []
        for (const entry of pageRows) {
          const standing = recognitions.get(entry.id)
          const running =
            entry.currentReviewInstanceId !== null &&
            standings.get(entry.currentReviewInstanceId)?.open === true
          entries.push({
            corrections: corrections(entry, running),
            // no gates: the acts this view carries are the participant's own,
            // and the reader is not the participant. `view` answers `hidden`
            // for every one of them on its own, from the same ownership test
            // every other reader passes through.
            entry: veil(
              view(
                entry,
                yield* revisionView(tenantId, shownRevisionOf(entry, participant, as)),
                as,
                participant,
                undefined,
                askedByEntry.get(entry.id) ?? null,
                saidByEntry.get(entry.id) ?? null,
                entry.currentReviewInstanceId === null
                  ? undefined
                  : standings.get(entry.currentReviewInstanceId),
              ),
              veiled,
            ),
            recognition:
              standing === undefined
                ? null
                : {
                    id: standing.id,
                    source: standing.source,
                    entryRevisionId: standing.entryRevisionId,
                    values: standing.values,
                    createdAt: standing.createdAt,
                    createdByName: veiled ? null : standing.createdByName,
                    byPanel: byPanel(standing),
                  },
          })
        }
        const last = pageRows[pageRows.length - 1]
        const lastIso =
          rows.length > limit && last !== undefined
            ? yield* entryCreatedIso(tenantId, last.id)
            : null
        return {
          participantId,
          entries,
          nextCursor:
            lastIso !== null && last !== undefined
              ? encodeQueryCursor(fingerprint, [lastIso, last.id])
              : null,
        }
      }).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
    )
  })

  const getEntryHistory: EntryReading['getEntryHistory'] = Effect.fn('Assessment.getEntryHistory')(
    function* (tenantId, entryId, as) {
      return yield* withDb(
        Effect.gen(function* () {
          const loaded = yield* loadEntry(tenantId, entryId)
          if (loaded === null) return yield* new EntryNotFound()
          const { entry, participant } = loaded
          // the same read rule as the entry itself (§32.56), plus the one
          // this screen exists for: whoever is judging an open round of this
          // claim reads how it got here. Anyone else learns nothing, not
          // even that it exists.
          if (participant.userId !== as.userId) {
            const judging = yield* deps.mayReviewEntry(as, tenantId, entryId)
            // the same boundary the detail uses, so a recorder who can open
            // an administrative fact can read how it got there
            if (!judging && !(yield* mayReadEntry(tenantId, entry, participant, as))) {
              return yield* new EntryNotFound()
            }
          }
          // Everybody but the owner reads as far as the version last handed
          // in (ruling of 2026-09-29): what was written after it is still on
          // the owner's desk, and becomes history when it is sent.
          const written = yield* entryRevisionsOf(tenantId, entryId)
          const shown = shownRevisionOf(entry, participant, as)
          const reach =
            participant.userId === as.userId
              ? Number.POSITIVE_INFINITY
              : (written.find((revision) => revision.id === shown)?.revisionNo ?? 0)
          const revisions = written.filter((revision) => revision.revisionNo <= reach)
          const forms = new Map<string, unknown>()
          for (const itemRevisionId of new Set(revisions.map((r) => r.itemRevisionId))) {
            const cited = yield* revisionOf(tenantId, itemRevisionId)
            forms.set(itemRevisionId, cited?.formConfig ?? null)
          }
          const attachments = yield* attachmentsOfRevisions(
            tenantId,
            revisions.map((revision) => revision.id),
          )
          const rounds = yield* roundsOfEntry(tenantId, entryId)
          // every determination the claim has had, for telling what each
          // round that revisited a conclusion did to it
          const historicalRecognitions = yield* recognitionsOfEntry(tenantId, entryId)
          const determinations = historicalRecognitions.map((one) => ({
            id: one.id,
            reviewInstanceId: one.reviewInstanceId,
            hash: recognitionHash(one.values),
          }))
          const events = yield* eventsOfRounds(
            tenantId,
            rounds.map((round) => round.id),
          )
          const courses = yield* coursesOf({
            tenantId,
            batchId: entry.batchId,
            rounds: rounds.map((round) => ({
              ...round,
              entryId,
              itemId: entry.itemId,
              startedAt: round.createdAt,
            })),
            events: new Map(
              [...events].map(([id, said]) => [
                id,
                said.map((event) => ({ ...event, at: event.createdAt })),
              ]),
            ),
          })
          const ownEvents = yield* entryEventsOf(tenantId, entryId)
          const asked = yield* openSupplementsOfEntries(tenantId, [entryId])
          const said = yield* latestRefusalOf(tenantId, [entryId])
          const supplements = yield* supplementsOfInstances(
            tenantId,
            rounds.map((round) => round.id),
          )
          const veiled = yield* reviewersVeiled(tenantId, entry.batchId, participant, as)
          // the participant's own acts keep their name; everybody else in a
          // round is somebody who judged it
          // `byRound` is read before the veil and travels beside it: a round
          // that concluded by itself (a sitting reaching quorum) and a round
          // whose judge this reader may not be told about are different
          // facts, and taking the name away must not turn one into the other
          const actor = (event: { actorId: string | null; actorName: string | null }) => ({
            byRound: event.actorId === null,
            ...unnamedUnlessOwn(veiled, as.userId, {
              actorId: event.actorId,
              actorName: event.actorName,
            }),
          })
          return {
            reviewersShown: !veiled,
            recognitions: yield* Effect.forEach(historicalRecognitions, (one) =>
              recognitionViewOf(one, veiled).pipe(
                Effect.map((recognition) => ({
                  ...recognition,
                  reviewInstanceId: one.reviewInstanceId,
                  reviewEventId: one.reviewEventId,
                })),
              ),
            ),
            entry: veil(
              view(
                entry,
                yield* revisionView(tenantId, shownRevisionOf(entry, participant, as)),
                as,
                participant,
                undefined,
                asked[0] ?? null,
                said.get(entryId) ?? null,
              ),
              veiled,
            ),
            revisions: revisions.map((revision) => ({
              id: revision.id,
              revisionNo: revision.revisionNo,
              itemRevisionId: revision.itemRevisionId,
              payload: revision.payload,
              note: revision.note,
              source: revision.source,
              actorId: revision.actorId,
              subjectId: revision.subjectId,
              attachments: attachments.get(revision.id) ?? [],
              createdAt: revision.createdAt,
              formConfig: forms.get(revision.itemRevisionId) ?? null,
            })),
            rounds: rounds.map((round): EntryRoundView => ({
              id: round.id,
              roundNo: round.roundNo,
              state: round.state,
              outcome: round.outcome,
              revisionId: round.revisionId,
              origin: round.origin,
              supersedesInstanceId: round.supersedesInstanceId,
              appealedInstanceId: round.appealedInstanceId,
              appealedRecognitionId: round.appealedRecognitionId,
              effect: roundEffectOf(round, rounds, determinations),
              submittedAt: round.createdAt,
              completedAt: round.completedAt,
              ...courses.get(round.id)!,
              events: (events.get(round.id) ?? []).map((event) => ({
                id: event.id,
                kind: event.kind,
                route: event.route,
                stageId: event.stageId,
                ...actor(event),
                reason: event.reason,
                comment: event.comment,
                suggestedPayload: event.suggestedPayload,
                at: event.createdAt,
              })),
              supplements: (supplements.get(round.id) ?? []).map((asked) =>
                veiled ? { ...asked, requestedBy: '', requestedByName: null } : asked,
              ),
            })),
            // the claim's own trail under the same veil: the member of staff
            // who sent it back is named nowhere else to this reader either
            events: ownEvents.map((event) => ({
              kind: event.kind,
              ...unnamedUnlessOwn(veiled, as.userId, {
                actorId: event.actorId,
                actorName: event.actorName,
              }),
              reason: event.reason,
              at: event.createdAt,
            })),
          }
        }).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
      )
    },
  )

  return {
    getEntry,

    mayReadEntryById,

    itemsOwnerMayContinue,

    listMyEntries,

    listParticipantEntries,

    getEntryHistory,
  }
}
