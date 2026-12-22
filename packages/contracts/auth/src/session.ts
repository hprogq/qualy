import { Context, Schema, type Effect } from 'effect'
import { HttpApiMiddleware, HttpApiSchema } from 'effect/http-api'
import type { Principal } from '@qualy/rbac-contract'

// What an endpoint declares, with nothing behind it.
//
// Its own module because every plugin's api.ts names this middleware, and
// api.ts is what the browser imports: leaving the declaration beside the layer
// dragged the database driver into the bundle through a chain no one would
// think to look at. A declaration needs a schema and a tag; the thing that
// resolves a cookie needs a connection, and only one of those belongs in a
// browser.

// Presentation only. Keep the name out of principals passed to business
// services and audit events. Non-HTTP contexts have no greeting.
export const CurrentDisplayName = Context.Reference<string>(
  '@qualy/auth-contract/CurrentDisplayName',
  {
    defaultValue: () => '',
  },
)

/** who the request is, resolved once */
export class CurrentUser extends Context.Service<CurrentUser, Principal>()(
  '@qualy/plugin-auth/CurrentUser',
) {}

export class AuthRequired extends Schema.TaggedError<AuthRequired>()(
  'AUTH_REQUIRED',
  {},
  { httpApiStatus: 401, identifier: 'AuthRequired' },
) {}

/**
 * A session that was presented and has since expired.
 *
 * Distinct from being unauthenticated on purpose: the client can tell the
 * difference between "sign in" and "you were signed out", and only this case
 * clears the cookie. An unknown token gets the same answer as no token, so a
 * caller cannot learn that a token once existed.
 */
export class SessionExpired extends Schema.TaggedError<SessionExpired>()(
  'SESSION_EXPIRED',
  {},
  { httpApiStatus: 401, identifier: 'SessionExpired' },
) {}

/**
 * The page a request came from belongs to somebody other than whoever holds
 * the session now (docs/adr/0013-document-identity.md).
 *
 * Another tab signed in as somebody else, and this page - loaded and filled
 * in for the person before - must not act as them. Refused before anything
 * is done; the page stops and offers only a reload.
 */
export class IdentityChanged extends Schema.TaggedError<IdentityChanged>()(
  'IDENTITY_CHANGED',
  {},
  { httpApiStatus: 409, identifier: 'IdentityChanged' },
) {}

/**
 * A page of ours that did not say whose it is. A broken client rather than a
 * different person: the page stops asking and is asked to reload, as for any
 * page the server cannot talk to.
 */
export class IdentityUnasserted extends Schema.TaggedError<IdentityUnasserted>()(
  'IDENTITY_UNASSERTED',
  {},
  { httpApiStatus: 409, identifier: 'IdentityUnasserted' },
) {}

/**
 * Marks an endpoint that asks who is signed in: the manifest, the session.
 * Its answer is what a page decides its recovery by, so it is never refused
 * for naming somebody else - and never taken as the page's identity either.
 */
export class IdentityProbe extends Context.Service<IdentityProbe, true>()(
  '@qualy/plugin-auth/IdentityProbe',
) {}

/**
 * Too many attempts from one place, or at one address, in a short while.
 *
 * Temporary, and said the same way whoever asks: a limit that answered
 * differently for an address that exists would tell a stranger which ones
 * do. Nothing is locked - the window runs out and the next attempt is
 * weighed like any other.
 */
export class TooManyAttempts extends Schema.TaggedError<TooManyAttempts>()(
  'TOO_MANY_ATTEMPTS',
  { retryAfterSeconds: Schema.Number },
  { httpApiStatus: 429, identifier: 'TooManyAttempts' },
) {}

/** how long a refusal for too many attempts asks to wait, or nothing when it is another failure */
export const retryAfterOf = (failure: unknown): number | undefined =>
  failure instanceof TooManyAttempts ? failure.retryAfterSeconds : undefined

/**
 * The same refusal as an endpoint declares it: the body every api error
 * has, and the wait again as a `Retry-After` header, which is what a client
 * that is not ours reads.
 */
export const TooManyAttemptsResponse = TooManyAttempts.pipe(
  HttpApiSchema.encodeToWithHeaders(
    {
      body: Schema.Struct({
        _tag: Schema.Literal('TOO_MANY_ATTEMPTS'),
        retryAfterSeconds: Schema.Number,
      }).pipe(HttpApiSchema.status(429)),
      headers: { 'retry-after': Schema.String },
    },
    {
      decode: ({ body }) => new TooManyAttempts({ retryAfterSeconds: body.retryAfterSeconds }),
      encode: (error) => ({
        body: { _tag: 'TOO_MANY_ATTEMPTS' as const, retryAfterSeconds: error.retryAfterSeconds },
        headers: { 'retry-after': String(error.retryAfterSeconds) },
      }),
    },
  ),
)

/**
 * The bare name of the session cookie; the server prefixes it with
 * `__Host-` in a secure deployment (server/session-cookie.ts). This module
 * reaches the browser and cannot know which, which is one of the reasons the
 * middleware below declares no `security` scheme: a scheme's cookie name is
 * static, and a process must read exactly one name.
 */
export const sessionCookieName = 'qualy_session'

/**
 * The prefix a secure deployment's session cookie carries: a browser only
 * accepts it with Secure, Path=/ and no Domain, and no other host, sibling
 * subdomains included, can create one for this host.
 */
const HOST_PREFIX = '__Host-'

/** the name a deployment reads and writes, from whether its cookies are secure */
export const sessionCookieNameFor = (secure: boolean): string =>
  secure ? `${HOST_PREFIX}${sessionCookieName}` : sessionCookieName

/**
 * Both names, for a process that does not read the configuration deciding
 * between them - a tool driving a server, or a server render passing on the
 * clearing of a session the api refused - and goes by the name it was given.
 */
export const sessionCookieNames: readonly [string, string] = [
  sessionCookieNameFor(true),
  sessionCookieNameFor(false),
]

/**
 * Declared without a `security` scheme on purpose.
 *
 * The builder runs a security middleware per declared scheme, in order,
 * and a cookie scheme whose cookie is absent decodes to an empty credential
 * rather than failing - so two schemes, one per cookie name, would have the
 * legacy name read in a secure deployment, which is the hole the prefix
 * closes, and the never-failing Viewer would answer anonymously from the
 * first scheme without trying the second. The layer reads the one cookie
 * its configuration names instead.
 */
export class Authenticated extends HttpApiMiddleware.Service<
  Authenticated,
  {
    provides: CurrentUser
  }
>()('@qualy/plugin-auth/Authenticated', {
  // an array rather than a union: each member keeps its own status
  // annotation, and a union collapses them into one schema whose per-member
  // statuses are never read, which is a silent 500 for every declared failure
  error: [AuthRequired, SessionExpired, IdentityChanged, IdentityUnasserted],
}) {}

/**
 * Who the request is, when it is allowed not to be anyone.
 *
 * `Authenticated` refuses an endpoint to an anonymous caller, which is right
 * for almost everything. The manifest is the exception: it is served to
 * anonymous visitors on purpose, since the login page is discovered through it.
 *
 * That endpoint therefore declares no middleware and read `CurrentUser`
 * optionally, which looked equivalent and is not: nothing provides that tag
 * unless a middleware does, so a signed-in administrator was served the
 * anonymous manifest and saw no administration pages at all. The cordis
 * enricher ran on every request and had no such hole.
 */
export class CurrentViewer extends Context.Service<
  CurrentViewer,
  { readonly principal: Principal | undefined }
>()('@qualy/plugin-auth/CurrentViewer') {}

/**
 * Resolves a session if one is presented, and refuses only a page's request
 * that the session does not belong to.
 *
 * No cookie, an unknown token and an expired one are the same answer here -
 * an anonymous viewer - because this middleware's job is to say who is asking,
 * not whether they may. What they may see is the projection's decision. The
 * one exception is a page that says whose it is (docs/adr/0013-document-identity.md):
 * a page loaded for a person whose session has gone is told so rather than
 * answered as nobody, and a page that is somebody else's is refused.
 */
export class Viewer extends HttpApiMiddleware.Service<
  Viewer,
  {
    provides: CurrentViewer
  }
>()('@qualy/plugin-auth/Viewer', {
  // a page's person whose session is gone is told so, and a page that is
  // somebody else's is refused (docs/adr/0013-document-identity.md)
  error: [AuthRequired, SessionExpired, IdentityChanged, IdentityUnasserted],
}) {}

/**
 * Whether a session already resolved is still one.
 *
 * A request is judged once, at its start; a connection that stays open for
 * minutes outlives that judgement. Whoever holds one asks this from time to
 * time, by the session's id, and lets go when the answer is no. The answer
 * is the middlewares' own - ended, idle past its limit, a disabled account
 * or tenant are all "no" - and asking it is never use: it touches nothing.
 */
export class SessionPresence extends Context.Service<
  SessionPresence,
  { readonly isLive: (sessionId: string) => Effect.Effect<boolean> }
>()('@qualy/plugin-auth/SessionPresence') {}
