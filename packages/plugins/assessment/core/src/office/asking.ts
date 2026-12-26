import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { RECORD_ROSTER_CODES } from '../batch/authority.ts'
import { oneBatch } from '../batch/db.ts'
import type { EntryDeps } from '../entry/deps.ts'
import { BatchNotFound, ItemNotFound } from '../errors.ts'
import { opensTo } from '../item/channels.ts'
import { itemOf, revisionOf } from '../item/db.ts'
import type { ActionDecision } from '../phase/gate.ts'
import type { Reach } from '../round-claims/claims-db.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'

// Who may see what the office records in a round, and on whom: whoever may
// record there, as far as that right of theirs reaches (§32.78).

export const RECORD = 'assessment.entry.record'

export interface OfficeDeps
  extends
    Pick<
      EntryDeps,
      | 'withDb'
      | 'authorize'
      | 'authorizeSeveral'
      | 'requireRosterReach'
      | 'stageAnswers'
      | 'itemTypes'
      | 'storage'
    >,
    Pick<ServiceContext, 'audit'> {
  /** the recording authority and the phase gate, asked once per act */
  readonly recordGate: (
    principal: Principal,
    batchId: string,
    itemId: string,
  ) => Effect.Effect<(participantId: string) => ActionDecision, BatchNotFound>
  readonly holdsRecord: (
    tenantId: string,
    batchId: string,
    userId: string,
  ) => Effect.Effect<boolean>
  readonly businessNoLabel: (tenantId: string, locale: string) => Effect.Effect<string>
}

/** the round, and the people of it somebody may record on */
export interface OfficeScope {
  readonly tenantId: string
  readonly batchId: string
  readonly reach: Reach
}

export const makeOfficeAsking = ({
  withDb,
  holdsRecord,
  itemTypes,
}: Pick<OfficeDeps, 'withDb' | 'holdsRecord' | 'itemTypes'>) => {
  const readerOf = Effect.fnUntraced(function* (tenantId: string, batchId: string, as: Principal) {
    const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
    if (batch === null) return yield* new BatchNotFound()
    if (!(yield* holdsRecord(tenantId, batchId, as.userId)))
      return yield* new AccessDenied({ reason: RECORD })
    const scope: OfficeScope = {
      tenantId,
      batchId,
      reach: { userId: as.userId, permissionCode: RECORD_ROSTER_CODES },
    }
    return { batch, scope }
  })

  /** a question the office may record on as it stands, and how much of it one person may have */
  const questionOf = Effect.fnUntraced(function* (
    { tenantId, batchId }: OfficeScope,
    itemId: string,
  ) {
    const item = yield* dieQuery(withDb(itemOf(tenantId, itemId)))
    if (item === null || item.batchId !== batchId || item.status !== 'active')
      return yield* new ItemNotFound()
    const revision =
      item.currentRevisionId === null
        ? null
        : yield* dieQuery(withDb(revisionOf(tenantId, item.currentRevisionId)))
    if (
      revision === null ||
      !opensTo(revision.entryChannels, 'administrative') ||
      // worked out from other questions, so that nothing is ever filed into it
      itemTypes.get(item.itemType)?.interaction === 'derived'
    )
      return yield* new ItemNotFound()
    return { id: item.id, maxEntries: item.maxEntries, revisionId: revision.id }
  })

  return { readerOf, questionOf }
}

export type OfficeAsking = ReturnType<typeof makeOfficeAsking>
