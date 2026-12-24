import { Effect } from 'effect'
import type { OrgNodeRef } from '@qualy/org-contract'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import type { ImportDeps } from './deps.ts'
import { UserImportNotFound } from './errors.ts'
import { MANAGE, type ResolvedNode } from './model.ts'
import type { ImportIssue } from './plan.ts'
import { importOf, nodesReached } from './rows.ts'

// Whose authority an import runs on, and where it ends.

export const importBasics = (deps: ImportDeps) => {
  const { withDb, rbac, org } = deps

  const dieQuery = <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, Exclude<E, { _tag: 'QueryFailed' }>, R> =>
    effect.pipe(
      Effect.catchIf(
        (error): error is E & { _tag: 'QueryFailed' } =>
          typeof error === 'object' &&
          error !== null &&
          (error as { _tag?: string })._tag === 'QueryFailed',
        (error) => Effect.die(error),
      ),
    ) as never

  /** the anchor is where authority is judged: every row stands under it */
  const requireReach = (as: Principal, code: string, nodeId: string) =>
    rbac.canAt(as, code, nodeId).pipe(
      Effect.flatMap((allowed) =>
        allowed
          ? Effect.void
          : Effect.fail(
              new AccessDenied({
                reason: `${code} is not held at the unit the rows stand under`,
              }),
            ),
      ),
    )

  /**
   * The door every file-reading step opens with: somebody who administers
   * users nowhere has no import to prepare, and a file they staged for
   * anything else is not this door's to read. Asked before a byte is read.
   */
  const requireManageSomewhere = Effect.fn('DirectoryImport.requireManageSomewhere')(function* (
    as: Principal,
  ) {
    const scope = yield* rbac.listAuthorizedScope(as, MANAGE)
    if (!scope.tenantWide && scope.anchors.length === 0) {
      return yield* new AccessDenied({ reason: 'auth.user.manage is not held anywhere' })
    }
  })

  /**
   * Which of the units a commit would write at lie outside the caller's
   * authority, each named once.
   *
   * A target is the key of a unit in the plan, or null for the anchor. One
   * that exists is reached as the write would reach it; one yet to be made
   * stands under the nearest unit that exists, and only a grant over that
   * unit's whole subtree reaches it.
   */
  const unreached = Effect.fn('DirectoryImport.unreached')(function* (
    tenantId: string,
    as: Principal,
    anchorId: string,
    nodeByKey: ReadonlyMap<string, ResolvedNode>,
    asks: readonly {
      readonly code: string
      readonly reason: string
      readonly targets: readonly { readonly key: string | null; readonly label: string }[]
    }[],
  ) {
    const found: ImportIssue[] = []
    for (const ask of asks) {
      if (ask.targets.length === 0) continue
      const placed = ask.targets.map((target) => {
        let key = target.key
        let below = false
        while (key !== null && nodeByKey.get(key)!.existing === null) {
          key = nodeByKey.get(key)!.parentKey
          below = true
        }
        const id = key === null ? anchorId : nodeByKey.get(key)!.existing!.id
        return { ...target, id, below }
      })
      const scope = yield* rbac.listAuthorizedScope(as, ask.code)
      const whole = {
        tenantWide: scope.tenantWide,
        anchors: scope.anchors.filter((anchor) => anchor.coverage === 'subtree'),
      }
      const at = yield* dieQuery(
        withDb(
          nodesReached(
            tenantId,
            scope,
            placed.filter((one) => !one.below).map((one) => one.id),
          ),
        ),
      )
      const under = yield* dieQuery(
        withDb(
          nodesReached(
            tenantId,
            whole,
            placed.filter((one) => one.below).map((one) => one.id),
          ),
        ),
      )
      const named = new Set<string>()
      for (const one of placed) {
        if ((one.below ? under : at).has(one.id) || named.has(one.label)) continue
        named.add(one.label)
        found.push({
          rowNo: null,
          field: null,
          severity: 'error',
          reason: ask.reason,
          detail: one.label,
        })
      }
    }
    return found
  })

  /** a unit and everything above it, root first, walked parent by parent */
  const ancestryOf = Effect.fn('DirectoryImport.ancestryOf')(function* (
    tenantId: string,
    node: OrgNodeRef,
  ) {
    const chain: OrgNodeRef[] = [node]
    let current = node
    // a tree is a few levels deep; a cycle is impossible by construction,
    // and the bound below is what says so if a row ever lies
    while (current.parentId !== null && chain.length < 64) {
      const parent = (yield* org.nodesById(tenantId, [current.parentId]))[0]
      if (parent === undefined) break
      chain.unshift(parent)
      current = parent
    }
    return chain
  })

  /** the words a unit is known by, top to bottom, for a path a reader can read */
  const namesOf = Effect.fn('DirectoryImport.namesOf')(function* (
    tenantId: string,
    node: OrgNodeRef,
  ) {
    return (yield* ancestryOf(tenantId, node)).map((one) => one.name)
  })

  // --- history ---

  /**
   * One import the reader may see: its anchor is inside their reach.
   *
   * The anchor is not held by a foreign key, because an import is a record
   * that outlives its units, and cleaning another import's units can take
   * this one's anchor away. A unit that is gone is inside nobody's anchored
   * reach, so the import stays readable to a tenant-wide reader, as the list
   * reads it, instead of vanishing for everybody.
   */
  const reachable = Effect.fn('DirectoryImport.reachable')(function* (
    tenantId: string,
    importId: string,
    as: Principal,
  ) {
    const row = yield* dieQuery(withDb(importOf(tenantId, importId)))
    if (row === null) return yield* new UserImportNotFound()
    const scope = yield* rbac.listAuthorizedScope(as, MANAGE)
    if (scope.tenantWide) return row
    if (!(yield* rbac.canAt(as, MANAGE, row.anchorNodeId))) return yield* new UserImportNotFound()
    return row
  })

  return {
    dieQuery,
    requireReach,
    requireManageSomewhere,
    unreached,
    ancestryOf,
    namesOf,
    reachable,
  }
}

export type ImportBasics = ReturnType<typeof importBasics>
