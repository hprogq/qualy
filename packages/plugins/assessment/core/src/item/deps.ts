import { Effect } from 'effect'
import type { Orm, QueryFailed } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import type { MaterialFollower } from '../advice/arrivals.ts'
import type { MaterialRange } from '../batch/detail.ts'
import type { Catalogs } from './config.ts'

// What questions need from the rest of this domain.

export interface ItemDeps {
  readonly withDb: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, Exclude<R, Orm>>
  readonly requireBatchVisible: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<void, AccessDenied>
  readonly requireRosterReach: (
    as: Principal,
    tenantId: string,
    batchId: string,
  ) => Effect.Effect<void, AccessDenied>
  readonly recordConfigChange: (
    tenantId: string,
    batchId: string,
    status: string,
    diff: Record<string, unknown>,
    actorId: string | null,
    reason: string | null,
  ) => Effect.Effect<void, QueryFailed, Orm>
  readonly parseRange: (text: string) => MaterialRange
  /** told, in the transaction that opens it, of a round that goes on as another one */
  readonly arrived: MaterialFollower
  /** whether this person holds the record authority inside the batch */
  readonly hasRecordAuthority: (
    tenantId: string,
    batchId: string,
    userId: string,
  ) => Effect.Effect<boolean>
  readonly catalogs: Catalogs
}
