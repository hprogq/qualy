import { Effect } from 'effect'
import { defaultLocale } from '@qualy/i18n-contract'
import { transaction, withDatabase } from '@qualy/plugin-database/server'
import { CANONICAL_ADMIN_ROLE } from '@qualy/rbac-contract'
import { RoleProvisioning } from '@qualy/rbac-contract/provisioning'
import { render, text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { db } from './db.ts'

const m = messageRefs<typeof M>(import.meta.url)

/** the office an institution is administered by, and who holds it first */
export const makeRoleProvisioning = Effect.map(withDatabase, (withDb) =>
  RoleProvisioning.of({
    appointFirst: Effect.fn('Rbac.appointFirst')(function* (tenantId, userId) {
      yield* withDb(
        transaction(
          Effect.gen(function* () {
            // it carries every capability there is, by what it is and not by
            // a list: a plugin added tomorrow is covered without touching it
            const role = yield* db.query((k) =>
              k
                .insertInto('Role')
                .values({
                  tenantId,
                  code: CANONICAL_ADMIN_ROLE,
                  name: render(text(m.role_tenantAdministrator), { locale: defaultLocale }),
                  kind: 'tenant',
                  systemKey: CANONICAL_ADMIN_ROLE,
                  permissionMode: 'all-active',
                  status: 'active',
                  assignable: true,
                })
                .returning('id')
                .executeTakeFirstOrThrow(),
            )
            // over all of the institution, and so at no unit of it
            yield* db.query((k) =>
              k.insertInto('RoleGrant').values({ tenantId, userId, roleId: role.id }).execute(),
            )
          }),
        ),
      ).pipe(Effect.orDie)
    }),
  }),
)
