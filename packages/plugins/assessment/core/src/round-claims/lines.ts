import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { TableRow } from '../claims-table/read-db.ts'
import { type Corrections, makeCorrections, NOTHING_OFFERED } from '../entry/corrections.ts'
import { courseEventsOf, latestRoundsOf } from '../entry/course-db.ts'
import { type ClaimCourse, coursesOf } from '../entry/course.ts'
import type { EntryDeps } from '../entry/deps.ts'
import { identityPartsOf, type LinePart, lineOf } from '../entry/identity.ts'
import { latestRefusalOf } from '../entry/round-db.ts'
import { OPEN_REVIEW_STATES } from '../review/reviewers-db.ts'
import { openSupplementsOfEntries } from '../review/supplement-db.ts'
import { type ClaimRow, claimRowsOf } from './claims-db.ts'
import { matchOf } from './match.ts'
import type { ClaimStanding } from './states.ts'

// The claims of a table as its lines say them: whose each is, what it is
// called, how it stands and who it waits for, and what may be put right.

/** one claim, as far as a line and the acts on it go */
export interface ClaimLine extends Pick<ClaimCourse, 'done' | 'total' | 'step' | 'waitingSince'> {
  readonly entryId: string
  readonly itemId: string
  readonly itemTitle: string
  readonly participantId: string
  readonly participantUserId: string
  readonly participantName: string
  readonly businessNo: string | null
  readonly unitName: string | null
  /** the claim's identity line, in the parts every list draws it from */
  readonly name: readonly LinePart[]
  /** where the words looked for are, when they are in none of what the line shows */
  readonly found: { readonly name: string; readonly value: string } | null
  readonly filedAt: number
  /** what it counts for, before any limit takes a part of it; null where it counts for nothing */
  readonly worth: string | null
  /** what it says in the columns of its question's fields, by their keys */
  readonly cells: Readonly<Record<string, string>>
  /** what was filed where it was determined as something else */
  readonly was: Readonly<Record<string, string>>
  readonly state: ClaimStanding
  /** the office recorded it, and nobody filed it */
  readonly recorded: boolean
  /** what its owner has to do, and until when: they took it back themselves, or it is asked of them */
  readonly wants: 'supplement' | 'revision' | 'submission' | null
  readonly dueAt: number | null
  readonly decidedAt: number | null
  /** why it was refused or sent back, in the fewest words there are for it */
  readonly reason: string | null
  readonly corrections: Corrections
}

export const makeLines = (
  deps: Pick<
    EntryDeps,
    'authorize' | 'authorizeSeveral' | 'requireRosterReach' | 'stageAnswers' | 'itemTypes'
  >,
) => {
  const correctionsOf = makeCorrections(deps)
  /** the lines of these claims, with whatever each of them says of itself */
  return (
    tenantId: string,
    batch: { readonly id: string; readonly status: string },
    table: readonly Pick<TableRow, 'id' | 'cells' | 'was'>[],
    {
      search,
      as,
    }: {
      readonly search: string
      /** whoever may be offered to put them right; nobody where the lines are only read */
      readonly as: Principal | null
    },
  ) =>
    Effect.gen(function* () {
      const ids = table.map(({ id }) => id)
      const rows = yield* claimRowsOf(tenantId, ids)
      const rounds = ids.length === 0 ? [] : yield* latestRoundsOf({ tenantId, entryIds: ids })
      const courses = yield* coursesOf({
        tenantId,
        batchId: batch.id,
        rounds,
        events: yield* courseEventsOf(
          tenantId,
          rounds.map(({ id }) => id),
        ),
      })
      const roundOf = new Map(rounds.map((round) => [round.entryId, round.id]))
      const asks = new Map(
        (yield* openSupplementsOfEntries(tenantId, ids)).map((ask) => [ask.entryId, ask]),
      )
      const refusals = yield* latestRefusalOf(
        tenantId,
        [...rows.values()]
          .filter(({ status }) => status === 'rejected' || status === 'needs_revision')
          .map(({ entryId }) => entryId),
      )
      const isOpen = (state: string | null) =>
        state !== null && (OPEN_REVIEW_STATES as readonly string[]).includes(state)
      const corrections =
        as === null
          ? new Map<string, Corrections>()
          : yield* correctionsOf(
              tenantId,
              batch,
              [...rows.values()].map((row) => ({
                id: row.entryId,
                itemId: row.itemId,
                status: row.status,
                source: row.source,
                participant: {
                  id: row.participantId,
                  userId: row.participantUserId,
                  status: row.participantStatus,
                },
                running: isOpen(row.roundState),
              })),
              as,
            )
      const recorded = (row: ClaimRow) => row.source === 'record' || row.source === 'import'
      return table.flatMap(({ id, cells, was }): readonly ClaimLine[] => {
        const row = rows.get(id)
        if (row === undefined) return []
        const { filed, worth, state, item: _, ...said } = cells
        const course = courses.get(roundOf.get(id) ?? '')
        const here = course?.steps.find((step) => step.state === 'current')
        const ask = asks.get(id)
        const refusal = refusals.get(id)
        const name = lineOf(identityPartsOf(row))
        const waits = state === 'owner'
        return [
          {
            entryId: id,
            itemId: row.itemId,
            itemTitle: row.itemTitle,
            participantId: row.participantId,
            participantUserId: row.participantUserId,
            participantName: row.participantName,
            businessNo: row.businessNo,
            unitName: row.unitName,
            name,
            found: matchOf(row, name, search),
            filedAt: Number(filed),
            worth: worth ?? null,
            cells: said,
            was,
            state: state as ClaimStanding,
            recorded: recorded(row),
            wants: !waits
              ? null
              : ask !== undefined
                ? 'supplement'
                : row.status === 'draft' && row.reviseBy === null
                  ? 'submission'
                  : 'revision',
            dueAt: !waits ? null : ask === undefined ? row.reviseBy : ask.dueAt,
            decidedAt:
              state === 'settled' || state === 'refused'
                ? (row.completedAt ??
                  (row.status === 'approved' ? row.determinedAt : null) ??
                  refusal?.at ??
                  null)
                : null,
            reason: refusal === undefined ? null : (refusal.reason ?? refusal.comment),
            done: course?.steps.filter((step) => step.state === 'done').length ?? 0,
            total: course?.steps.length ?? 0,
            step:
              here === undefined
                ? null
                : { label: here.label, nodeName: here.nodeName, roleNames: here.roleNames },
            waitingSince: course?.waitingSince ?? null,
            corrections: corrections.get(id) ?? NOTHING_OFFERED,
          },
        ]
      })
    })
}
