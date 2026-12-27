import { Context, Effect, Layer } from 'effect'
import { ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'
import type { Principal } from '@qualy/rbac-contract'
import type { Text } from '@qualy/text'

// Who is using a unit, asked before it is deleted.
//
// Org sits under everything that points at a unit - people stand at one, a
// duty is held over one, a round is administered from one - and the
// dependency runs upward, so org can see none of those tables. What it could
// say when a delete was refused was therefore only that "something" still
// used the unit, which sent the reader looking through the whole product for
// a reference nothing would show them.
//
// So the question is turned round: whoever points at units says so here, and
// org asks every one of them before it offers a delete. A reporter answers
// with what a reader can act on - how many, a few by name, and the page
// where they can be dealt with - never with its own table names.

export interface NodeUsage {
  /** stable within the reporter: what kind of thing is holding the unit */
  readonly kind: string
  /** the kind in words: "People", "Role grants" */
  readonly label: Text
  readonly count: number
  /**
   * Whether anything a reader can do makes this go away.
   *
   * People can be moved and a grant in force withdrawn. A withdrawn grant
   * kept as history, or a round that has been archived, cannot - and offering
   * a way to "deal with" them sends the reader to a page that refuses. Said
   * here so the screen can tell the two apart instead of finding out.
   */
  readonly clearable: boolean
  /** a few of them by name, so the reader knows what to look for; never the whole set */
  readonly examples: readonly string[]
  /** the page where these can be moved or withdrawn, when there is one */
  readonly target?: {
    readonly pageId: string
    readonly params?: Readonly<Record<string, string>>
    readonly search?: Readonly<Record<string, string>>
  }
}

export type NodeUsageReport = (
  tenantId: string,
  orgNodeId: string,
) => Effect.Effect<readonly NodeUsage[]>

/**
 * One plugin's answer. `bind` runs once while the catalog builds, taking what
 * it needs from the running graph; what it hands back asks for nothing.
 */
export interface NodeUsageReporter<R = never> {
  readonly id: string
  readonly bind: Effect.Effect<NodeUsageReport, never, R>
}

export const NodeUsageReporters = ExtensionPoint.make<NodeUsageReporter<any>>(
  '@qualy/org-contract/node-usage-reporters',
  { phase: 'runtime' },
)

/** every reporter's answer for one unit, in the order their plugins were assembled */
export class NodeUsageCatalog extends Context.Service<
  NodeUsageCatalog,
  { readonly usageOf: NodeUsageReport }
>()('@qualy/org-contract/NodeUsageCatalog') {}

// What a kind of unit is allowed for: the kinds of people who may stand at
// one, the roles that may be held over one. Asked by the page of the kind,
// which shows them, and before the kind is deleted, since a rule that names it
// keeps it. The same direction as above: whoever owns the rule says so here.

export interface TypeUsageItem {
  readonly id: string
  readonly name: string
  /** the rule names this kind, which keeps it; one that takes every kind does not */
  readonly holds: boolean
}

export interface TypeUsage {
  /** stable within the reporter */
  readonly kind: string
  /** what they are, over the names: "Roles held here" */
  readonly label: Text
  /** how many rules name this kind, whoever is asking */
  readonly held: number
  /** what stands in the way of deleting the kind, said with that number */
  readonly blocking: Text
  /** those the reader may read; null where the reader may read none of them */
  readonly items: readonly TypeUsageItem[] | null
  /** the page where the rule is set */
  readonly target?: NodeUsage['target']
}

export type TypeUsageReport = (
  as: Principal,
  orgTypeId: string,
) => Effect.Effect<readonly TypeUsage[]>

/** bound once like a unit's reporter; the answer is read as the one asking */
export interface TypeUsageReporter<R = never> {
  readonly id: string
  readonly bind: Effect.Effect<TypeUsageReport, never, R>
}

export const TypeUsageReporters = ExtensionPoint.make<TypeUsageReporter<any>>(
  '@qualy/org-contract/type-usage-reporters',
  { phase: 'runtime' },
)

export class TypeUsageCatalog extends Context.Service<
  TypeUsageCatalog,
  { readonly usageOf: TypeUsageReport }
>()('@qualy/org-contract/TypeUsageCatalog') {}

// What moving units changes beyond the tree itself, said before the move: the
// people who go with them, the duties held from above that stop or begin, the
// rounds under way that have somebody there.

export interface UnitMove {
  /** the units moved, each with everything under it */
  readonly nodeIds: readonly string[]
  readonly toParentId: string
}

export interface UnitMoveEffect {
  readonly kind: string
  /** where it is said among the others */
  readonly order: number
  /** what it is about: "People" */
  readonly label: Text
  readonly lines: readonly {
    /** what happens */
    readonly said: Text
    /** and to which ones, where it is of some by name */
    readonly names: readonly Text[]
  }[]
}

export type UnitMoveReport = (
  tenantId: string,
  move: UnitMove,
) => Effect.Effect<readonly UnitMoveEffect[]>

export interface UnitMoveReporter<R = never> {
  readonly id: string
  readonly bind: Effect.Effect<UnitMoveReport, never, R>
}

export const UnitMoveReporters = ExtensionPoint.make<UnitMoveReporter<any>>(
  '@qualy/org-contract/unit-move-reporters',
  { phase: 'runtime' },
)

export class UnitMoveCatalog extends Context.Service<
  UnitMoveCatalog,
  { readonly effectsOf: UnitMoveReport }
>()('@qualy/org-contract/UnitMoveCatalog') {}

/** every reporter bound once, in the order their plugins were assembled */
const bindAll = <Report>(
  contributions: readonly {
    readonly value: { readonly bind: Effect.Effect<Report, never, any> }
  }[],
) =>
  Effect.gen(function* () {
    const bound: Report[] = []
    for (const contribution of contributions) bound.push(yield* contribution.value.bind)
    return bound
  })

export const OrgUsage = {
  /** declares what of this plugin's holds on to a unit */
  reporter: <R>(reporter: NodeUsageReporter<R>): PluginFeature =>
    Plugin.contribute(NodeUsageReporters, reporter as NodeUsageReporter<any>),
  /** declares what of this plugin's names a kind of unit */
  typeReporter: <R>(reporter: TypeUsageReporter<R>): PluginFeature =>
    Plugin.contribute(TypeUsageReporters, reporter as TypeUsageReporter<any>),
  /** declares what of this plugin's changes when units move */
  moveReporter: <R>(reporter: UnitMoveReporter<R>): PluginFeature =>
    Plugin.contribute(UnitMoveReporters, reporter as UnitMoveReporter<any>),

  /** org's interpretation: every reporter bound once, asked together */
  provider: Plugin.provideExtension(NodeUsageReporters, {
    compile: (contributions) =>
      Layer.effect(
        NodeUsageCatalog,
        Effect.map(bindAll<NodeUsageReport>(contributions), (bound) =>
          NodeUsageCatalog.of({
            usageOf: (tenantId, orgNodeId) =>
              Effect.map(
                Effect.forEach(bound, (report) => report(tenantId, orgNodeId)),
                (answers) => answers.flat().filter((usage) => usage.count > 0),
              ),
          }),
        ),
      ),
  }),
  typeProvider: Plugin.provideExtension(TypeUsageReporters, {
    compile: (contributions) =>
      Layer.effect(
        TypeUsageCatalog,
        Effect.map(bindAll<TypeUsageReport>(contributions), (bound) =>
          TypeUsageCatalog.of({
            usageOf: (as, orgTypeId) =>
              Effect.map(
                Effect.forEach(bound, (report) => report(as, orgTypeId)),
                (answers) => answers.flat(),
              ),
          }),
        ),
      ),
  }),
  moveProvider: Plugin.provideExtension(UnitMoveReporters, {
    compile: (contributions) =>
      Layer.effect(
        UnitMoveCatalog,
        Effect.map(bindAll<UnitMoveReport>(contributions), (bound) =>
          UnitMoveCatalog.of({
            effectsOf: (tenantId, move) =>
              Effect.map(
                Effect.forEach(bound, (report) => report(tenantId, move)),
                (answers) => answers.flat().toSorted((a, b) => a.order - b.order),
              ),
          }),
        ),
      ),
  }),
}
