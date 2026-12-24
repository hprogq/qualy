import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { ImportNodesCleaned, ImportReversed } from '../actions.ts'
import type { ImportBasics } from './basics.ts'
import type { ImportDeps } from './deps.ts'
import { livingCreatedUserIds, nodesOf, reversalStanding } from './rows.ts'
import { insertEvent } from './writes.ts'

// Taking back what an import did: the people it made, and the units nobody
// needs any more.

export const makeReversing = (deps: ImportDeps, { dieQuery, reachable }: ImportBasics) => {
  const { withDb, audit, org, users } = deps

  const reversalPreview = Effect.fn('DirectoryImport.reversalPreview')(function* (
    tenantId: string,
    importId: string,
    as: Principal,
  ) {
    yield* reachable(tenantId, importId, as)
    return yield* dieQuery(withDb(reversalStanding(tenantId, importId)))
  })

  const reverse = Effect.fn('DirectoryImport.reverse')(function* (
    tenantId: string,
    importId: string,
    input: { readonly reason: string },
    as: Principal,
  ) {
    yield* reachable(tenantId, importId, as)
    const living = yield* dieQuery(withDb(livingCreatedUserIds(tenantId, importId)))
    return yield* withDb(
      transaction(
        Effect.gen(function* () {
          const outcome = yield* users.retireUsers(tenantId, living, as)
          yield* insertEvent({
            tenantId,
            importId,
            kind: 'reversed',
            actorId: as.userId,
            reason: input.reason.trim() || null,
            affectedUserCount: outcome.retired,
            deletedNodeCount: 0,
            retainedNodeCount: 0,
          })
          yield* audit.record(ImportReversed, {
            tenantId,
            actor: { kind: 'user', userId: as.userId },
            target: { id: importId },
            details: { retired: outcome.retired, skipped: outcome.skipped },
          })
          return outcome
        }),
      ),
    ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
  })

  const cleanNodes = Effect.fn('DirectoryImport.cleanNodes')(function* (
    tenantId: string,
    importId: string,
    as: Principal,
  ) {
    yield* reachable(tenantId, importId, as)
    // deepest first, each in its own transaction: a unit whose children
    // went first can go itself, and one that stays is named with why
    const created = (yield* dieQuery(withDb(nodesOf(tenantId, importId))))
      .filter((node) => node.disposition === 'created' && node.orgNodeId !== null)
      .sort((a, b) => b.depthInImport - a.depthInImport)
    let deleted = 0
    const retained: {
      orgNodeId: string
      path: string
      reason: 'has-children' | 'in-use' | 'missing'
    }[] = []
    for (const node of created) {
      if (node.presentId === null) continue
      const outcome = yield* org.deleteUnused(tenantId, node.orgNodeId!, as)
      if (outcome === 'deleted') deleted += 1
      else retained.push({ orgNodeId: node.orgNodeId!, path: node.pathSnapshot, reason: outcome })
    }
    yield* withDb(
      transaction(
        Effect.gen(function* () {
          yield* insertEvent({
            tenantId,
            importId,
            kind: 'nodes-cleaned',
            actorId: as.userId,
            reason: null,
            affectedUserCount: 0,
            deletedNodeCount: deleted,
            retainedNodeCount: retained.length,
          })
          yield* audit.record(ImportNodesCleaned, {
            tenantId,
            actor: { kind: 'user', userId: as.userId },
            target: { id: importId },
            details: { deleted, retained: retained.length },
          })
        }),
      ),
    ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
    return { deleted, retained }
  })

  return {
    reversalPreview,

    reverse,

    cleanNodes,
  }
}
