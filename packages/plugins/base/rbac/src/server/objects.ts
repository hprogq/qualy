import { Effect } from 'effect'
import { withDatabase } from '@qualy/plugin-database/server'
import type { ObjectReader } from '@qualy/plugin-ui-registry/plugin'
import { Rbac } from '@qualy/rbac-contract/effect'
import { Access } from './index.ts'

/** what one role is called, by the rule of its own page */
export const roleName = Effect.map(
  Effect.all([Access, Rbac, withDatabase]),
  ([access, rbac, withDb]) =>
    (id: string, { principal }: ObjectReader) =>
      withDb(
        Effect.gen(function* () {
          yield* rbac.require(principal, 'iam.role.read')
          const { role } = yield* access.roles.get(principal.tenantId, id, principal)
          return { name: role.name }
        }),
      ),
)
