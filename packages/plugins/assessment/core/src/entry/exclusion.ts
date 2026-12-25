import { Effect } from 'effect'
import { OPEN_REVIEW_STATES } from '../review/reviewers-db.ts'
import { bumpParticipantAttention } from './attention-db.ts'
import { cancelReviewInstance, insertReviewEvent, repointReviewRound } from './round-db.ts'
import { setEntryState } from './db.ts'
import { db, uuids } from '../db/sql.ts'

// What taking somebody off a round's roster does to the work still moving on
// their claims (§9, BatchParticipant). Membership is what a participant's every act is made
// of, so the moment it lapses nothing of theirs may stay in motion: a round
// nobody may answer or be told about would wait forever in a reviewer's
// queue, and an ask for more material would wait on a person who can no
// longer give it.

/** the outcome and the round event both say it: the subject left the roster */
export const SUBJECT_EXCLUDED = 'subject-excluded'

/** every round still open on these people's claims, with what each claim stands on */
const openRoundsOf = (tenantId: string, participantIds: readonly string[]) =>
  db.query((k) =>
    k
      .selectFrom('ReviewInstance as ri')
      .innerJoin('Entry as e', (join) =>
        join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
      )
      .select([
        'ri.id',
        'ri.entryId',
        'ri.origin',
        'ri.currentRoute',
        'ri.currentStageId',
        'ri.appealedInstanceId',
        'e.participantId',
      ])
      .where('ri.tenantId', '=', tenantId)
      .where((eb) => eb('e.participantId', '=', eb.fn.any(uuids(participantIds))))
      .where('ri.state', 'in', [...OPEN_REVIEW_STATES])
      .orderBy('ri.id')
      .execute(),
  )

/**
 * The time these people were given for claims sent back to them, ended.
 *
 * They can do nothing with it from here on, and it must not run out while
 * they cannot: readmitted, they find the claim still sent back, and the
 * stage of the round says what they may do about it.
 */
const endTimeGiven = (tenantId: string, participantIds: readonly string[]) =>
  db.query((k) =>
    k
      .updateTable('Entry')
      .set({ reviseBy: null })
      .where('tenantId', '=', tenantId)
      .where((eb) => eb('participantId', '=', eb.fn.any(uuids(participantIds))))
      .where('reviseBy', 'is not', null)
      .execute(),
  )

/**
 * Ends every open round on the claims of people taken off a roster, inside
 * the transaction that takes them off.
 *
 * Decided by what each round is (ruling of 2026-09-25 #12). A first review
 * is void: the claim goes back to a draft its owner may send again if they
 * are readmitted, as if it had never been handed on. A round reconsidering a
 * settled claim (an appeal, or one reopened by staff) is void too, and the
 * claim keeps the status and the determination it never lost; only the
 * pointer goes back, onto the round that concluded it, or onto none when what
 * was contested is a determination or a revocation no round made. Asks for more material close with their
 * round, a sitting panel is dissolved with it, and a round standing blocked
 * at a vacant step ends the same way. Returns whose claims moved, for the
 * caller's announcements.
 */
export const endRoundsOfExcluded = (input: {
  tenantId: string
  participantIds: readonly string[]
  actorId: string
}) =>
  Effect.gen(function* () {
    const { tenantId } = input
    const touched = new Set<string>()
    for (const round of yield* openRoundsOf(tenantId, input.participantIds)) {
      const ended = yield* cancelReviewInstance({
        tenantId,
        instanceId: round.id,
        outcome: SUBJECT_EXCLUDED,
      })
      if (!ended) continue
      yield* insertReviewEvent({
        tenantId,
        reviewInstanceId: round.id,
        kind: SUBJECT_EXCLUDED,
        actorId: input.actorId,
        route: round.currentRoute as 'normal' | 'escalation',
        stageId: round.currentStageId,
      })
      if (round.origin === 'appeal' || round.origin === 'reopen') {
        // a claim that is not standing on this round keeps its pointer: the
        // compare-and-set on the pointer leaves it alone
        yield* repointReviewRound({
          tenantId,
          entryId: round.entryId,
          from: round.id,
          to: round.appealedInstanceId,
        })
      } else {
        // a first review, however re-routed: void, back to a draft its
        // owner may send again once readmitted
        yield* setEntryState({
          tenantId,
          entryId: round.entryId,
          from: ['in_review'],
          to: 'draft',
          currentReviewInstanceId: null,
          atRound: round.id,
        })
      }
      yield* bumpParticipantAttention(tenantId, round.entryId)
      touched.add(round.participantId)
    }
    yield* endTimeGiven(tenantId, input.participantIds)
    return touched
  })
