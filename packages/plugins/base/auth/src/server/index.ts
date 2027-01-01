import { Context, Effect, Layer } from 'effect'
import { Audit } from '@qualy/audit-contract/effect'
import { Headcounts, OwnAccount, Placement, UserPlacement } from '@qualy/auth-contract'
import { PeopleReading } from '@qualy/auth-contract/people'
import { LoginDrivers, LoginSessions } from '@qualy/auth-contract/login'
import { AuthOutbound } from '@qualy/auth-contract/outbound'
import { UserProvisioning } from '@qualy/auth-contract/provisioning'
import { Authenticated, SessionPresence, Viewer } from '@qualy/auth-contract/session'
import { Captcha } from '@qualy/plugin-captcha/server'
import { type Orm, withDatabase } from '@qualy/plugin-database/server'
import type { Secrets } from '@qualy/plugin-secrets/plugin'
import { Rbac } from '@qualy/rbac-contract/effect'
import { AuthConfig } from './auth-config.ts'
import { emailFlowsLayer } from './email-flows.ts'
import { loginIconsLayer } from './icons.ts'
import { makeOutbound } from './outbound.ts'
import { ownAccountOf } from './own-account.ts'
import { peopleReadingOf } from './people-reading.ts'
import { placementViolations, primaryNode, usersBlockingOrgType } from './placement.ts'
import { makeProviders } from './providers.ts'
import { publicOriginBootCheck, PublicOriginResolver, singleOriginLayer } from './public-origin.ts'
import { recoveryBootCheck } from './recovery.ts'
import { secretHealthBootCheck } from './secret-health.ts'
import { make as makeSelfSecurity } from './self-security.ts'
import { make as makeSelf } from './self.ts'
import { presenceLayer, layer as sessionLayer, viewerLayer } from './session.ts'
import { SignIn, layer as signInLayer } from './sign-in.ts'
import { AnonymousTenantResolver, singleTenantLayer } from './tenancy.ts'
import { make as makeUserTypes } from './user-types.ts'
import { make as makeUsers } from './users.ts'

// auth as an Effect layer.
//
// It provides three tags from one construction. `Placement` and
// `UserPlacement` are the ports peers hold: one question each, no database
// types crossing them, because the connection travels in the fiber and there
// is nothing left to pass. `Iam` is auth's own surface, which its handlers
// use and no peer does.
//
// Like rbac, this reads org's tables directly and never holds the org
// service. Keeping it that way is what keeps the service graph acyclic.

export class Iam extends Context.Service<
  Iam,
  {
    readonly placementViolations: (tenantId: string) => Effect.Effect<number>
    readonly userTypes: Effect.Success<ReturnType<typeof makeUserTypes>>
    readonly users: Effect.Success<ReturnType<typeof makeUsers>>
    readonly providers: Effect.Success<ReturnType<typeof makeProviders>>
    readonly self: Effect.Success<ReturnType<typeof makeSelf>>
    readonly selfSecurity: Effect.Success<ReturnType<typeof makeSelfSecurity>>
  }
>()('@qualy/plugin-auth/Iam') {}

export const make = Effect.fn('Auth.make')(function* () {
  const withDb = yield* withDatabase
  const providers = yield* makeProviders()
  const userTypes = yield* makeUserTypes(providers)
  const users = yield* makeUsers()
  const self = yield* makeSelf()
  const selfSecurity = yield* makeSelfSecurity()

  return {
    placement: {
      // org asks before it retypes a node: the people standing there do not
      // move, so the node changing under them strands them exactly as a
      // transfer would. Called inside org's locked transaction, it joins that
      // transaction and therefore sees the retype that has not committed yet.
      usersBlockingOrgType: (tenantId: string, orgNodeId: string, orgTypeId: string) =>
        withDb(usersBlockingOrgType(tenantId, orgNodeId, orgTypeId)),
    },
    userPlacement: {
      // where one person stands, which is a fact rather than the rule
      // above it. Null when nobody stands anywhere: a deleted unit detaches
      // a deleted user, and a caller reading an audience from this should
      // read that as reaching nothing rather than as reaching everything.
      primaryNode: (tenantId: string, userId: string) => withDb(primaryNode(tenantId, userId)),
    },
    iam: {
      // the same predicate every individual write is decided by, asked of
      // every row at once
      placementViolations: (tenantId: string) => withDb(placementViolations(tenantId)),
      userTypes,
      providers,
      users,
      self,
      selfSecurity,
    },
  }
})

/**
 * What this plugin contributes.
 *
 * One construction provides both tags, so the port org holds and the surface
 * auth's own handlers use come from the same state rather than two.
 */
const tags: Layer.Layer<
  Placement | UserPlacement | Headcounts | OwnAccount | PeopleReading | UserProvisioning | Iam,
  never,
  Orm | Rbac | Audit | LoginDrivers | Secrets | PublicOriginResolver | AuthConfig
> = Layer.effectContext(
  Effect.gen(function* () {
    const { placement, userPlacement, iam } = yield* make()
    return Context.empty().pipe(
      Context.add(Placement, placement),
      Context.add(UserPlacement, userPlacement),
      Context.add(Headcounts, { atUnits: iam.users.headcounts }),
      // somebody's own account, for whoever tells it to them elsewhere than here
      Context.add(OwnAccount, ownAccountOf(iam)),
      // and the people somebody may read, for whoever tells of them
      Context.add(PeopleReading, peopleReadingOf(iam)),
      // the bulk door a directory import provisions through
      Context.add(UserProvisioning, iam.users.provisioning),
      Context.add(Iam, iam),
    )
  }),
)

/**
 * What this plugin contributes.
 *
 * The session middleware ships with it because auth owns sessions, and any
 * plugin's endpoint may declare it. Merging it alongside is safe here for the
 * reason the ui authorizer is: it is a required service, so an endpoint that
 * declares the middleware cannot be composed into an assembly that does not
 * provide it. The requirement reaches the entry point and fails the build.
 */
export { config } from './auth-config.ts'

/** the deployment's outbound policy, as its configuration states it */
const outboundLayer: Layer.Layer<AuthOutbound, never, AuthConfig> = Layer.effect(
  AuthOutbound,
  Effect.map(AuthConfig, (config) =>
    makeOutbound(
      config.outbound ?? {
        requireHttps: config.secureCookies,
        allowLoopback: !config.secureCookies,
        privateAllowlist: [],
      },
    ),
  ),
)

/** the services alone; the entry composes them with what the plugin registers */
export const serviceLayer: Layer.Layer<
  | Placement
  | UserPlacement
  | Headcounts
  | OwnAccount
  | PeopleReading
  | UserProvisioning
  | Iam
  | Authenticated
  | Viewer
  | SessionPresence
  | SignIn
  | LoginSessions
  | AnonymousTenantResolver
  | PublicOriginResolver
  | AuthOutbound,
  never,
  Orm | Rbac | Audit | AuthConfig | LoginDrivers | Secrets | Captcha
  // The two resolvers are part of what this plugin provides, not of what it
  // asks for: one deployment, one tenant and one public address. A host that
  // one day tells tenants apart by their name replaces these two layers and
  // nothing else here changes. The outbound port rides with them: every
  // driver reaches its upstream through the policy this deployment set.
> = Layer.mergeAll(tags, sessionLayer, viewerLayer, presenceLayer, signInLayer).pipe(
  Layer.provideMerge(Layer.mergeAll(singleTenantLayer, singleOriginLayer, outboundLayer)),
)

/**
 * The services and the checks the host runs before serving.
 *
 * Kept apart from `serviceLayer` so a stack that composes auth's services
 * for a test does not also have to stand up the boot barrier.
 */
export const pluginLayer = Layer.mergeAll(
  recoveryBootCheck,
  publicOriginBootCheck,
  secretHealthBootCheck,
  // the flows that go through somebody's inbox, which is where the plugin
  // meets the mail capability; a stack composing auth's services for a test
  // does not have to stand up mail
  emailFlowsLayer,
  // and the doors' own images, which is where it meets storage
  loginIconsLayer,
).pipe(
  // the checks stand on the services, which is also where the two resolvers
  // come from: merged beside them they would be built in parallel with what
  // they depend on
  Layer.provideMerge(serviceLayer),
)
