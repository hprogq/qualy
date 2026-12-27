import { Effect, Exit, Layer } from 'effect'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { loginDriversLayer } from '@qualy/auth-contract/login'
import { userActions } from '@qualy/plugin-auth/actions'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import { permissions as authPermissions } from '@qualy/plugin-auth/permissions'
import { serviceLayer as authLayer } from '@qualy/plugin-auth/server'
import { AuthConfig } from '@qualy/plugin-auth/server/sign-in'
import { entities as auditEntities } from '@qualy/plugin-audit/db'
import { serviceLayer as auditLayer } from '@qualy/plugin-audit/server'
import { captchaLayer } from '@qualy/plugin-captcha/testkit'
import type { Orm } from '@qualy/plugin-database/server'
import { databaseFor } from '@qualy/plugin-database/testkit'
import { entities as rbacEntities } from '@qualy/plugin-rbac/db'
import { permissions as rbacPermissions } from '@qualy/plugin-rbac/permissions'
import { serviceLayer as rbacLayer } from '@qualy/plugin-rbac/server'
import { entities as secretsEntities, secretsLayer } from '@qualy/plugin-secrets/testkit'
import { uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import { booted } from '@qualy/rbac-contract/testkit'
import { orgActions } from '../../src/actions.ts'
import { entities as orgEntities } from '../../src/db/entities.ts'
import { permissions as orgPermissions } from '../../src/permissions.ts'
import { type Org, serviceLayer as orgLayer } from '../../src/server/index.ts'

// The organization with the plugins it meets in one transaction: the people
// who stand at a unit and the duties held over one are auth's and rbac's, so
// their layers and tables are here as an assembly has them.

// what the orm must know for a query to name a table
const closure = [
  ...orgEntities,
  ...authEntities,
  ...rbacEntities,
  ...auditEntities,
  ...secretsEntities,
] as const

// the same declarations production compiles, stamped the same way
const catalog = compileCatalog([
  { owner: 'org', permissions: orgPermissions },
  { owner: 'auth', permissions: authPermissions },
  { owner: 'rbac', permissions: rbacPermissions },
])

export const stack = (url: string) =>
  booted(
    orgLayer.pipe(
      // the same levels the generated runtime derives: auth needs rbac, and
      // both need the database
      Layer.provideMerge(authLayer),
      Layer.provideMerge(rbacLayer),
      // the writer the services record through, on the same database
      Layer.provideMerge(
        auditLayer.pipe(
          Layer.provide(
            Layer.succeed(
              AuditActionCatalog,
              compileActionCatalog([
                { owner: 'auth', actions: userActions },
                { owner: 'org', actions: orgActions },
              ]),
            ),
          ),
        ),
      ),
      Layer.provideMerge(captchaLayer),
      Layer.provideMerge(secretsLayer),
      Layer.provideMerge(
        Layer.mergeAll(
          databaseFor(url, { entities: closure }),
          loginDriversLayer,
          uiLayer,
          Layer.succeed(
            AuthConfig,
            AuthConfig.of({
              defaultTenantSlug: 'default',
              sessionTtlSeconds: 604_800,
              secureCookies: false,
              sessionCookieName: 'qualy_session',
            }),
          ),
        ),
      ),
    ),
    { catalog },
  )

export const run = <A, E>(url: string, effect: Effect.Effect<A, E, Org | Orm>) =>
  Effect.runPromiseExit(Effect.provide(effect, stack(url)))

export const ok = <A, E>(exit: Exit.Exit<A, E>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${JSON.stringify(exit.cause)}`)
}

/**
 * The code a refusal carries, or undefined when it succeeded.
 *
 * Reads `failure` rather than checking for `_tag === 'Failure'`: a Result does
 * not always carry that discriminant where a test can see it, and the version
 * that checked for it returned undefined for every refusal - which reads
 * exactly like a call that succeeded.
 */
export const tagOf = (result: unknown) => (result as { failure?: { _tag?: string } }).failure?._tag

export const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
