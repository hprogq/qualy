import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { BatchAuthority } from '../batch/authority.ts'
import { AccessInvalid, type BatchNotFound, BatchReadOnly } from '../errors.ts'
import type { ServiceContext } from '../server/context.ts'
import { changesChosen, type ChosenChanges } from './choosing.ts'
import {
  acceptAccessSources,
  acceptPermissions,
  dropRefusals,
  markLossesRead,
  refuseOffers,
} from './db.ts'
import { type AccessChange, type Holding, isLoss } from './holdings.ts'
import type { CHANGE_ACTS } from './kinds.ts'
import type { Staff } from './staff.ts'

// What is made of what the organization changed (§32.124): an offer is taken,
// not taken, or put back to wait; a loss has happened and can only be read.
//
// Which changes they are is worked out again under the round's lock. One that
// somebody else decided meanwhile, or that the organization took back, is not
// decided twice: it is left out, and whoever asked is told how many were done.

export type ChangeAct = (typeof CHANGE_ACTS)[number]

export interface DecidingMethods {
  readonly decideAccessChanges: (
    tenantId: string,
    batchId: string,
    asked: {
      readonly act: ChangeAct
      readonly changes: ChosenChanges
      readonly reason: string | null
    },
    as: Principal,
  ) => Effect.Effect<
    { readonly done: number; readonly left: number },
    BatchNotFound | BatchReadOnly | AccessInvalid | AccessDenied
  >
}

/** whether this can be made of it, as it stands */
export const mayBecome = (act: ChangeAct, { kind, state }: AccessChange): boolean => {
  switch (act) {
    case 'accept':
      return !isLoss(kind) && (state === 'pending' || state === 'refused')
    case 'refuse':
      return !isLoss(kind) && state === 'pending'
    case 'reopen':
      return state === 'refused'
    case 'read':
      return isLoss(kind) && state === 'pending'
  }
}

export const makeDecidingMethods = (
  { withDb }: Pick<ServiceContext, 'withDb'>,
  readStaff: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<Staff, never, never>,
  { requireBatchAdministration, lockManagedBatch }: BatchAuthority,
): DecidingMethods => ({
  decideAccessChanges: Effect.fn('Assessment.decideAccessChanges')(function* (
    tenantId,
    batchId,
    { act, changes, reason },
    as,
  ) {
    yield* requireBatchAdministration(tenantId, batchId, as)
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          const locked = yield* lockManagedBatch(tenantId, batchId, as)
          // a closed round takes nobody and nothing on: it would widen what
          // it hands out the day it reopens. What was lost can still be read
          if (locked.status === 'archived' && act !== 'read') return yield* new BatchReadOnly()
          const staff = yield* readStaff(tenantId, batchId, as)
          const asked = changesChosen(staff, changes)
          const due = asked.filter((change) => mayBecome(act, change))
          if (due.length === 0) return yield* new AccessInvalid({ reason: 'nothing-left' })
          const by = as.userId
          const offers = due.flatMap(({ holding, codes }) =>
            codes.map((code) => ({ whose: holding.assignmentId, code })),
          )
          /** what these are about that the round has a record of */
          const recorded = due.flatMap(({ holding: { sourceId }, codes }) =>
            sourceId === null ? [] : codes.map((code) => ({ whose: sourceId, code })),
          )
          switch (act) {
            case 'accept': {
              // one assignment can be offered in several goes, and is one record
              const taken = new Map<string, { holding: Holding; codes: string[] }>()
              for (const { holding, codes } of due) {
                if (holding.sourceId !== null) continue
                const one = taken.get(holding.assignmentId) ?? { holding, codes: [] }
                one.codes.push(...codes)
                taken.set(holding.assignmentId, one)
              }
              yield* acceptAccessSources({
                tenantId,
                batchId,
                origin: 'inherited',
                acceptedBy: by,
                offeredLater: true,
                sources: [...taken.values()].map(({ holding, codes }) => ({
                  roleAssignmentId: holding.assignmentId,
                  subjectId: holding.userId,
                  permissions: codes,
                })),
              })
              yield* acceptPermissions({
                tenantId,
                acceptedBy: by,
                offeredLater: true,
                accepted: recorded,
              })
              yield* dropRefusals({ tenantId, batchId, offers })
              break
            }
            case 'refuse':
              yield* refuseOffers({
                tenantId,
                batchId,
                refused: due.flatMap(({ holding, codes }) =>
                  codes.map((code) => ({
                    roleAssignmentId: holding.assignmentId,
                    subjectId: holding.userId,
                    code,
                  })),
                ),
                reason,
                by,
              })
              break
            case 'reopen':
              yield* dropRefusals({ tenantId, batchId, offers })
              break
            case 'read':
              yield* markLossesRead({ tenantId, lost: recorded, by })
          }
          const wanted = 'ids' in changes ? new Set(changes.ids).size : asked.length
          return { done: due.length, left: wanted - due.length }
        }),
      ),
    ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
  }),
})
