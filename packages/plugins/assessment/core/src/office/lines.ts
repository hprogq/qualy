import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { TableRow } from '../claims-table/read-db.ts'
import type { ActionAvailability } from '../entry/deps.ts'
import { type ClaimLine, makeLines } from '../round-claims/lines.ts'
import { RECORD, type OfficeDeps } from './asking.ts'
import { type RecordFacts, recordFactsOf } from './facts-db.ts'

// What the office recorded as a line of its table says it: as any claim, with
// why it was recorded and in which act, and whether it can be taken back.

export interface RecordLine extends ClaimLine, RecordFacts {
  readonly recordedAt: number
  readonly revoke: ActionAvailability
}

const NO_FACTS: RecordFacts = {
  basis: null,
  recordedBy: null,
  recordedById: null,
  act: null,
}

export const makeRecordLines = (
  deps: Pick<
    OfficeDeps,
    'authorize' | 'authorizeSeveral' | 'requireRosterReach' | 'stageAnswers' | 'itemTypes'
  >,
) => {
  const linesOf = makeLines(deps)
  return (
    tenantId: string,
    batch: { readonly id: string; readonly status: string },
    table: readonly Pick<TableRow, 'id' | 'cells' | 'was'>[],
    options: {
      readonly search: string
      /** whoever may be offered to put them right, by their user id beside it; nobody where they are only read */
      readonly as: Principal | null
    },
  ) =>
    Effect.gen(function* () {
      const lines = yield* linesOf(
        tenantId,
        batch,
        table.map(({ id, cells, was }) => {
          const { recorded, basis: _, ...said } = cells
          return { id, was, cells: { ...said, filed: recorded ?? '0' } }
        }),
        options,
      )
      const facts = yield* recordFactsOf(
        tenantId,
        lines.map(({ entryId }) => entryId),
      )
      const { as } = options
      const own =
        as === null
          ? new Set<string>()
          : new Set(
              lines.flatMap((line) => (line.participantUserId === as.userId ? [line.entryId] : [])),
            )
      const stage =
        as === null || batch.status === 'archived'
          ? null
          : yield* deps.stageAnswers(tenantId, batch.id)
      const revokeOf = (line: ClaimLine): ActionAvailability => {
        // over, not theirs to judge, or gone with its question already
        if (stage === null || own.has(line.entryId) || line.state === 'gone')
          return { state: 'hidden', reason: null }
        const decision = stage(RECORD, {
          itemId: line.itemId,
          participantId: line.participantId,
        })
        return decision.allowed
          ? { state: 'available', reason: null }
          : { state: 'blocked', reason: decision.reason }
      }
      return lines.map((line): RecordLine => ({
        ...line,
        ...(facts.get(line.entryId) ?? NO_FACTS),
        recordedAt: line.filedAt,
        revoke: revokeOf(line),
      }))
    })
}
