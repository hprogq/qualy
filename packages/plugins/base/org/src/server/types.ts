import { Effect } from 'effect'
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
  typeHasRules,
  updateType,
} from './db.ts'
import type { OrgDeps } from './deps.ts'
import {
  type CreateTypeError,
  type DeleteTypeError,
  TypeInUse,
  TypeNotFound,
  type UpdateTypeError,
} from './errors.ts'
import type { TypeRow } from './model.ts'

// The kinds of units there are.

export interface Types {
  readonly listTypes: (
    tenantId: string,
    as: Principal,
  ) => Effect.Effect<readonly TypeRow[], AccessDenied>
  readonly createType: (
    tenantId: string,
    input: { name: string; sortOrder?: number },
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
}

export const makeTypes = (deps: OrgDeps, { writeAtRoot, typeOf }: OrgBasics): Types => {
  const { withDb, rbac, audit } = deps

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
      input: { name: string; sortOrder?: number },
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
          if (!(yield* typeOf(tenantId, typeId))) return yield* new TypeNotFound()
          yield* updateType(tenantId, typeId, fields)
          // the row as it now stands, read here rather than by the handler:
          // listTypes asks for org.tree.read, and this write proved manage
          const written = (yield* typeOf(tenantId, typeId))!
          yield* audit.record(TypeUpdated, {
            tenantId,
            actor: actorOf(as),
            target: { id: written.id, label: written.name },
            details: {
              fields: (['name', 'sortOrder'] as const).filter(
                (field) => fields[field] !== undefined,
              ),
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
          if (yield* typeHasRules(tenantId, typeId)) {
            return yield* new TypeInUse({ reason: 'rules still reference this org type' })
          }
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
  }
}
