import { Effect } from 'effect'
import type { TypeUsage, TypeUsageReport } from '@qualy/org-contract/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { TypeCreated, TypeDeleted, TypeUpdated } from '../actions.ts'
import { actorOf, type OrgBasics } from './basics.ts'
import {
  deleteType,
  insertType,
  listTypes,
  typeHasLiveNodes,
  typeHasNodes,
  unitsOfType,
  updateType,
} from './db.ts'
import type { OrgDeps } from './deps.ts'
import {
  type CreateTypeError,
  type DeleteTypeError,
  RuleCycle,
  RuleInUse,
  RuleInvalid,
  TypeInUse,
  TypeNotFound,
  type UpdateTypeError,
} from './errors.ts'
import type { TypeRow } from './model.ts'
import { writeRules } from './rules.ts'

// The kinds of units there are.

export interface Types {
  readonly listTypes: (
    tenantId: string,
    as: Principal,
  ) => Effect.Effect<readonly TypeRow[], AccessDenied>
  readonly createType: (
    tenantId: string,
    /** with the kinds it may stand under, which make it usable at once */
    input: { name: string; sortOrder?: number; parentTypeIds?: readonly string[] },
    as: Principal,
  ) => Effect.Effect<TypeRow, CreateTypeError>
  readonly updateType: (
    tenantId: string,
    typeId: string,
    fields: { name?: string; sortOrder?: number },
    as: Principal,
  ) => Effect.Effect<TypeRow, UpdateTypeError>
  readonly deleteType: (
    tenantId: string,
    typeId: string,
    as: Principal,
  ) => Effect.Effect<void, DeleteTypeError>
  /** what a kind is allowed for elsewhere, and what keeps it from being deleted */
  readonly typeUsage: (
    tenantId: string,
    typeId: string,
    as: Principal,
    usageOf: TypeUsageReport,
  ) => Effect.Effect<
    { units: { standing: number; binned: number } | null; usage: readonly TypeUsage[] },
    TypeNotFound | AccessDenied
  >
}

export const makeTypes = (deps: OrgDeps, { atRoot, writeAtRoot, typeOf }: OrgBasics): Types => {
  const { withDb, rbac, audit } = deps
  const write = writeRules(audit)

  return {
    // type and rule metadata is tenant-global, so reading it needs the
    // permission held anywhere in the tenant rather than at a specific node
    listTypes: (tenantId: string, as: Principal) =>
      withDb(
        Effect.gen(function* () {
          if (!(yield* rbac.hasPermission(as, 'org.tree.read'))) {
            return yield* new AccessDenied({ reason: 'cannot read the organization' })
          }
          return yield* listTypes(tenantId).pipe(Effect.orDie)
        }).pipe(Effect.withSpan('Org.listTypes')),
      ),

    createType: Effect.fn('Org.createType')(function* (
      tenantId: string,
      input: { name: string; sortOrder?: number; parentTypeIds?: readonly string[] },
      as: Principal,
    ) {
      return yield* writeAtRoot(tenantId, as, () =>
        Effect.gen(function* () {
          const created = yield* insertType({
            tenantId,
            name: input.name,
            sortOrder: input.sortOrder ?? 0,
          })
          yield* audit.record(TypeCreated, {
            tenantId,
            actor: actorOf(as),
            target: { id: created.id, label: input.name },
            details: {},
          })
          const allow = (input.parentTypeIds ?? []).map((parentTypeId) => ({
            parentTypeId,
            childTypeId: created.id,
          }))
          yield* write(tenantId, { allow, forbid: [] }, as).pipe(
            // a kind made a moment ago stands over nothing and is used by
            // nothing, so none of these can be the answer
            Effect.catchIf(
              (error) =>
                error instanceof RuleCycle ||
                error instanceof RuleInUse ||
                error instanceof RuleInvalid,
              (error) => Effect.die(error),
            ),
          )
          return created
        }),
      )
    }),

    updateType: Effect.fn('Org.updateType')(function* (
      tenantId: string,
      typeId: string,
      fields: { name?: string; sortOrder?: number },
      as: Principal,
    ) {
      return yield* writeAtRoot(tenantId, as, () =>
        Effect.gen(function* () {
          const before = yield* typeOf(tenantId, typeId)
          if (!before) return yield* new TypeNotFound()
          yield* updateType(tenantId, typeId, fields)
          // the row as it now stands, read here rather than by the handler:
          // listTypes asks for org.tree.read, and this write proved manage
          const written = (yield* typeOf(tenantId, typeId))!
          yield* audit.record(TypeUpdated, {
            tenantId,
            actor: actorOf(as),
            target: { id: written.id, label: written.name },
            details: {
              changes:
                before.name === written.name
                  ? []
                  : [{ field: 'name', from: before.name, to: written.name }],
            },
          })
          return written
        }),
      )
    }),

    deleteType: Effect.fn('Org.deleteType')(function* (
      tenantId: string,
      typeId: string,
      as: Principal,
    ) {
      yield* writeAtRoot(tenantId, as, () =>
        Effect.gen(function* () {
          const type = yield* typeOf(tenantId, typeId)
          if (!type) return yield* new TypeNotFound()
          // a unit in the bin holds the kind as surely as one in the tree,
          // and sends the reader somewhere else entirely
          if (yield* typeHasLiveNodes(tenantId, typeId)) {
            return yield* new TypeInUse({ reason: 'nodes' })
          }
          if (yield* typeHasNodes(tenantId, typeId)) {
            return yield* new TypeInUse({ reason: 'deleted-nodes' })
          }
          // the rules that name it go with it: with no unit of the kind left
          // they allow nothing that exists
          yield* deleteType(tenantId, typeId)
          yield* audit.record(TypeDeleted, {
            tenantId,
            actor: actorOf(as),
            target: { id: type.id, label: type.name },
            details: {},
          })
        }),
      )
    }),

    typeUsage: Effect.fn('Org.typeUsage')(function* (
      tenantId: string,
      typeId: string,
      as: Principal,
      usageOf: TypeUsageReport,
    ) {
      return yield* withDb(
        Effect.gen(function* () {
          if (!(yield* rbac.hasPermission(as, 'org.tree.read'))) {
            return yield* new AccessDenied({ reason: 'cannot read the organization' })
          }
          if (!(yield* typeOf(tenantId, typeId))) return yield* new TypeNotFound()
          // How many units there are of it in all is for whoever may delete
          // it: a reader of one branch counts what they can see.
          const manages = yield* atRoot(tenantId, as).pipe(
            Effect.as(true),
            Effect.catchTag('ACCESS_DENIED', () => Effect.succeed(false)),
          )
          return {
            units: manages ? yield* unitsOfType(tenantId, typeId).pipe(Effect.orDie) : null,
            usage: yield* usageOf(as, typeId),
          }
        }),
      )
    }),
  }
}
