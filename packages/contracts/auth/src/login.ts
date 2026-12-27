import { Context, Data, Effect, Layer, Redacted, Scope } from 'effect'
import { type HttpServerRequest } from 'effect/http/HttpServerRequest'
import { isText, type Text } from '@qualy/text'
import { commonErrorCodes } from '@qualy/i18n-contract'
import { type ClientComponentRef } from '@qualy/ui-contract'
import { type TooManyAttempts } from './session.ts'
import {
  type ReauthenticationRequired,
  type SignInFlowRejected,
  type SignInMethodUnavailable,
} from './sign-in-failure.ts'

// The login surface a driver plugin needs, and the registry of drivers itself.
//
// A driver proves who somebody is; the core turns that proof into a session.
// A driver registers itself while its own layer is built and the core reads
// the registry per request, which is the shape the router upstream uses for
// routes: nothing has to be built after everything else to be complete,
// because nothing reads the registry until a request arrives.
//
// The alternative, deriving the catalog from the manifest, needed a generated
// module, a subpath export and a declaration per driver - four places to
// change to add a way of signing in.

/**
 * How a driver asks to be presented on the sign-in screen.
 *
 * `component` says only that there is one: which renderer draws it is
 * answered by the driver's TYPE, which the method already carries and the
 * browser build filed the renderer under. The wire used to carry a module
 * key beside the mode, so every visitor to the login screen was told which
 * package and which file implement the way in.
 */
export type LoginPresentation =
  | { readonly mode: 'component' }
  /** a same-origin path; an absolute url is dropped rather than followed */
  | { readonly mode: 'redirect'; readonly href: string }

/**
 * The same statement as a declaration. A component is a module REFERENCE,
 * static so the build can collect it without running anything: the build
 * files it under the driver's type and nothing else ever needs it. A
 * redirect href stays a function of the provider row, because an SSO entry
 * point is per provider and never enters a browser bundle.
 */
export type LoginPresentationDeclaration =
  | { readonly mode: 'component'; readonly component: ClientComponentRef }
  | { readonly mode: 'redirect'; readonly href: (provider: { readonly code: string }) => string }

/** props every embedded credential renderer receives from the login shell */
export interface LoginMethodRendererProps {
  method: LoginMethod & { mode: 'component' }
  onAuthenticated: () => void
  /**
   * What was typed is right and was set for one sign-in: the page takes the
   * ticket, asks for a credential of the person's own and signs them in.
   */
  onRenewal: (ticket: string) => void
  /** a demonstration account picked on the sign-in page, for a form that takes an address and password */
  prefill?: { readonly email: string; readonly password: string }
}

export {
  BUILTIN_LOGIN_ICONS,
  MAX_PRIMARY_LOGIN_METHODS,
  type BuiltinLoginIcon,
} from './login-icons.ts'
import { type BuiltinLoginIcon } from './login-icons.ts'

/**
 * How a way in is drawn: one of ours, an uploaded image by version, or its
 * initial.
 *
 * An image comes in up to two versions, by the ground it stands on rather
 * than by the page's theme: `version` for a light surface, `onDark` for a
 * dark one - which is a dark theme's page, and equally a light theme's
 * recommended button. Without `onDark` the one image stands on both.
 */
export type LoginMethodIcon =
  | { readonly kind: 'builtin'; readonly key: BuiltinLoginIcon }
  | { readonly kind: 'image'; readonly version: string; readonly onDark: string | null }
  | null

/**
 * Where a way in stands on the sign-in page.
 *
 * `primary` doors are listed in full, at most three of them; the rest are
 * `secondary`, drawn as tiles under them. It says how the page presents a
 * door, not that the door matters more.
 */
export type LoginProminence = 'primary' | 'secondary'

/** a provider row paired with how its driver asks to be presented */
export type LoginMethod = {
  readonly code: string
  readonly type: string
  readonly name: string
  readonly prominence: LoginProminence
  /** the one door the tenant recommends, always a primary one; at most one */
  readonly recommended: boolean
  readonly icon: LoginMethodIcon
} & LoginPresentation

/**
 * What an anonymous visitor is told about where they are signing in.
 *
 * The workspace by name and nothing else about it: the product is Qualy on
 * every page, the tenant is only which workspace this is. Which tenant that
 * is gets resolved on the server, so the page does not change when the
 * answer starts coming from the host.
 */
export interface LoginContext {
  readonly failureMessages?: Readonly<Record<string, string>>
  readonly tenant: { readonly name: string } | null
  readonly methods: readonly LoginMethod[]
  /**
   * What a password here has to be, where a door keeps passwords: the
   * pages that set one say it while it is typed rather than after a refusal.
   */
  readonly passwordRule: { readonly minLength: number; readonly maxLength: number } | null
  /**
   * Accounts a demonstration deployment hands out, with their passwords:
   * published on purpose, and frozen so nobody can take them. Absent on any
   * deployment that names none. The field says `publicPassword` because it
   * is one: no secret travels under the name a secret would.
   */
  readonly demoAccounts?: readonly {
    readonly label: string
    readonly email: string
    readonly publicPassword: string
  }[]
}

/**
 * How a driver finds the person a proof is about.
 *
 * Two answers, and they are the whole of it:
 *
 * - `user-field`: by a fact the person already has. The password door looks
 *   people up by their email; a campus door whose accounts ARE business
 *   numbers looks them up by that. Nothing about the door is stored on the
 *   person to make this work.
 * - `binding-subject`: by an account that lives elsewhere (an OAuth or OIDC
 *   provider), whose durable id is kept in a binding the person made.
 *
 * Which one is fixed by the driver, not by an administrator: it is what the
 * protocol proves.
 */
export type SubjectResolution =
  | { readonly mode: 'user-field'; readonly field: 'email' | 'businessNo' }
  | { readonly mode: 'binding-subject' }

/**
 * What an administrator, or only the person, may write about a person for
 * this kind of door. Absent when there is nothing to write: a door that goes
 * by the business number needs no binding at all.
 *
 * - `managed`: a credential whoever administers the person may set, reset
 *   or withdraw - a password. The driver turns what was typed into what is
 *   stored, so the core never learns what a password is or how it is kept.
 *   Only a `user-field` door can be managed: the person is found by their
 *   own field, and the binding holds nothing but the credential.
 * - `self`: an external account only the person can bind, by going through
 *   the driver's own flow. An administrator reads it and may withdraw it.
 *   Only a `binding-subject` door can be bound this way.
 */
/**
 * What makes a secret acceptable, answered for one secret: true where it
 * holds. The same three for every driver that manages one, so a form can
 * list them before anything is sent and mark the one a refusal was about.
 */
export interface SecretChecks {
  /** within the declared minimum and maximum length */
  readonly length: boolean
  /** carries nothing of the person or the workspace: a name, an address, a number */
  readonly impersonal: boolean
  /** not one of the common or patterned ones a guesser tries early */
  readonly unguessable: boolean
}

/** who a secret is being set for, as far as judging it goes */
export interface SecretSubject {
  readonly email: string | null
  readonly displayName: string
  /** the student or staff number */
  readonly businessNo: string | null
  /** the workspace's name */
  readonly workspace: string
}

export type AuthBindingDeclaration =
  | {
      readonly mode: 'managed'
      /** the secret typed for the person, and what makes one acceptable */
      readonly secret: {
        readonly label: Text
        readonly hint?: Text
        readonly minLength: number
        readonly maxLength: number
      }
      /**
       * What was typed, turned into what is stored.
       *
       * Answers `ok: false` rather than failing: a secret that cannot be
       * one is an answer to the person typing, not an error. The secret
       * leaves only as a digest - the core stores what it is handed.
       */
      readonly prepare: (input: {
        secret: string
        subject: SecretSubject
      }) => Effect.Effect<
        | { readonly ok: true; readonly credentialHash: string }
        | { readonly ok: false; readonly checks: SecretChecks }
      >
      /**
       * The checks `prepare` would make, without making a digest: asked
       * while the secret is still being typed.
       */
      readonly assess: (input: {
        secret: string
        subject: SecretSubject
      }) => Effect.Effect<SecretChecks>
      /**
       * Whether what was typed is the credential a stored digest was made
       * from. Asked when a person changes their own: the one who knows the
       * old one is the one who may set a new one.
       */
      readonly verify: (input: { secret: string; credentialHash: string }) => Effect.Effect<boolean>
    }
  | {
      readonly mode: 'self'
      /**
       * Where a signed-in person begins binding an account of this kind to
       * themselves: a same-origin path of one of the driver's own routes.
       * Absent when the driver offers no way to bind from the account page.
       */
      readonly start?: (provider: { readonly code: string }) => string
    }

/**
 * What one entrance of a driver's kind needs to be told, beyond its name.
 *
 * A CAS entrance needs the server's address; an OAuth one a client id and a
 * secret. The core cannot know any of that, so the driver says what to ask
 * for - the form is built from these - and turns what was typed into the
 * `config` it will read back when somebody signs in.
 *
 * `secret` fields never enter the config. They are encrypted by the secrets
 * capability under the entrance's id and the field's key, reported to a
 * screen only as stored or not, and read by the driver at sign-in.
 *
 * `required` says what the entrance needs before it can be put in service,
 * not what a save must contain: an entrance is set up over several saves,
 * and one that is missing something stays out of service until it has it.
 */
interface EntranceFieldBase {
  readonly key: string
  readonly label: Text
  readonly hint?: Text
  readonly required: boolean
  /**
   * Shown, stored and asked of the entrance only while another field of the
   * same form holds this value: the custom endpoints of a CAS entrance whose
   * protocol is set to custom. A plain equality and nothing more - a form
   * that needs more than that is asking the wrong question of its fields.
   */
  readonly visibleWhen?: { readonly field: string; readonly equals: string | boolean }
  /** where the form puts it; advanced fields fold away until asked for */
  readonly section?: 'basic' | 'advanced'
}

/** one of a fixed set, stored as the option's value */
export interface EntranceChoice {
  readonly value: string
  readonly label: Text
}

export type EntranceField = EntranceFieldBase &
  (
    | { readonly kind: 'text' | 'url' | 'secret' }
    | {
        readonly kind: 'choice'
        readonly options: readonly EntranceChoice[]
        /** what the field holds until somebody chooses; required fields want one */
        readonly defaultValue?: string
      }
    | { readonly kind: 'toggle'; readonly defaultValue?: boolean }
    | {
        readonly kind: 'number'
        readonly min?: number
        readonly max?: number
        /** 1 for whole numbers; absent for any finite number */
        readonly step?: number
        readonly defaultValue?: number
      }
  )

/** what a non-secret field holds, once read: text and urls as strings */
export type EntranceValue = string | boolean | number

export interface EntranceKind {
  /** what this kind of entrance is called when one is being added */
  readonly label: Text
  /** what an entrance of the kind connects to, in a line, for whoever is choosing one */
  readonly about?: Text
  readonly fields: readonly EntranceField[]
  /**
   * The config keys that say whose accounts the entrance speaks for, and how
   * an answer names somebody: a CAS server's address and where its person
   * identifier is read from, an OAuth issuer. Once anybody has bound an
   * account through the entrance, even a binding since withdrawn, or signed
   * in through it, these no longer change: every subject stored would start
   * naming an account at another provider, and a door that finds people by
   * their own field would let another server answer for them.
   */
  readonly identityNamespaceKeys?: readonly string[]
  /**
   * What the driver works out from the settings, checked and stored beside
   * them.
   *
   * `values` is every visible non-secret field as it will stand, defaults
   * applied, already parsed to its kind. The settings themselves are stored
   * by the core under their own keys; what this answers goes under `derived`
   * - a CAS entrance's endpoints, expanded once from its server and protocol,
   * so a later release that derives them differently does not move an
   * entrance nobody touched. Absent means nothing is derived. An answer of
   * `ok: false` names the field that cannot stand as it is.
   */
  readonly prepareConfig?: (input: {
    readonly values: Readonly<Record<string, EntranceValue>>
  }) => Effect.Effect<
    | { readonly ok: true; readonly derived?: Readonly<Record<string, unknown>> }
    | { readonly ok: false; readonly invalid: string }
  >
}

/** the config key the core stores what `prepareConfig` derived under */
export const DERIVED_CONFIG_KEY = 'derived'

/**
 * Who makes the doors of a driver's kind.
 *
 * - `system-singleton`: the platform, exactly one per tenant at a fixed
 *   address. A tenant administers it (name, audience, in service or not)
 *   and can neither add a second one nor delete it. The password door.
 * - `tenant-managed`: the tenant's administrators, as many as they need,
 *   each told what the driver asks for.
 */
export type ProviderProvisioning =
  | {
      readonly mode: 'system-singleton'
      readonly code: string
      /** what the kind is called on the screens that list the tenant's ways in */
      readonly label: Text
    }
  | { readonly mode: 'tenant-managed'; readonly entrance: EntranceKind }

export interface LoginDriver {
  readonly type: string
  /** Redirect failures owned by this driver, rendered at the login projection. */
  readonly failures?: Readonly<Record<string, Text>>
  readonly presentation: LoginPresentationDeclaration
  /** how its doors are drawn until an administrator chooses otherwise */
  readonly icon?: BuiltinLoginIcon
  readonly provisioning: ProviderProvisioning
  readonly resolution: SubjectResolution
  readonly binding?: AuthBindingDeclaration
  /**
   * Where this driver's kind of entrance expects somebody to be sent back to,
   * as a same-origin path of one of its own routes.
   *
   * Declaring it says the entrance sends people away and takes them back,
   * which is what makes this deployment's public address something it needs:
   * an entrance of this kind cannot be put in service until there is one, and
   * a production process that finds one in service without it refuses to
   * start. The absolute address handed to the other server is built by the
   * core, from the address the deployment is configured with.
   */
  readonly callback?: (provider: { readonly code: string }) => string
  /**
   * Whether this entrance can prove the person is at the keyboard now,
   * rather than riding a session the other side kept: a password typed
   * here, a single sign-on server told to ask for the password every time,
   * an OpenID provider asked to sign the person in afresh. Such an entrance
   * is offered to somebody asked to show it is them again, before a change
   * to how the account is reached.
   *
   * Only the offer: whether one sign-in did prove it is the driver's to say
   * as it completes that sign-in (`completeLogin`'s `present`), from the
   * check it just made. Absent means it cannot: an entrance whose other side
   * may let the person straight through cannot stand for asking them again.
   */
  readonly provesPresence?: (provider: {
    readonly config: Readonly<Record<string, unknown>>
  }) => boolean
  /**
   * Where somebody is sent to show it is them again through this entrance,
   * as a same-origin path of one of the driver's own routes. That route must
   * bind the initiating user and session. Absent means it cannot be offered
   * as a reauthentication method.
   */
  readonly reauthenticate?: (provider: { readonly code: string }) => string
  /**
   * Where whoever administers this entrance is sent to try it, as a
   * same-origin path of one of the driver's own routes: the whole way out and
   * back with an account of their own, whether or not the entrance is in
   * service, ending in what was found and never in a session. That route
   * takes the trial the browser was prepared for, starts its flow as one, and
   * hands what came back to `concludeTrial`. Absent means there is nothing on
   * another side to try.
   */
  readonly trial?: (provider: { readonly code: string }) => string
}

/**
 * Why a driver declaration cannot be served, or undefined when it can.
 *
 * A managed credential is written beside a person the door finds by their
 * own field; a self binding holds the external subject the door finds them
 * by. The other two pairings describe a door that could never let anybody
 * in, and an assembly that contains one is broken rather than degraded.
 */
export const driverContradiction = (driver: LoginDriver): string | undefined => {
  for (const [code, message] of Object.entries(driver.failures ?? {})) {
    if (
      !/^[A-Z][A-Z0-9_]*$/.test(code) ||
      commonErrorCodes.some((common) => common === code) ||
      [
        'AUTH_FLOW_REJECTED',
        'AUTH_EXTERNAL_ACCOUNT_UNBOUND',
        'AUTH_PERSON_NOT_FOUND',
        'AUTH_METHOD_UNAVAILABLE',
      ].includes(code) ||
      !isText(message)
    ) {
      return `login driver ${driver.type} declares an invalid redirect failure ${code}`
    }
  }
  if (driver.provisioning.mode === 'tenant-managed') {
    const fields = driver.provisioning.entrance.fields
    const keys = new Set(fields.map((field) => field.key))
    for (const field of fields) {
      if (field.key === DERIVED_CONFIG_KEY) {
        return `login driver ${driver.type} declares a field named ${DERIVED_CONFIG_KEY}, which the core keeps for itself`
      }
      if (field.visibleWhen !== undefined && !keys.has(field.visibleWhen.field)) {
        return `login driver ${driver.type} shows ${field.key} on a field it does not declare`
      }
      if (
        field.kind === 'choice' &&
        field.defaultValue !== undefined &&
        !field.options.some((option) => option.value === field.defaultValue)
      ) {
        return `login driver ${driver.type} defaults ${field.key} to a value it does not offer`
      }
    }
  }
  if (driver.binding?.mode === 'managed' && driver.resolution.mode !== 'user-field') {
    return `login driver ${driver.type} manages a credential but does not find people by a field of their own`
  }
  if (driver.binding?.mode === 'self' && driver.resolution.mode !== 'binding-subject') {
    return `login driver ${driver.type} lets people bind an account but does not find them by it`
  }
  if (driver.resolution.mode === 'binding-subject' && driver.binding?.mode !== 'self') {
    return `login driver ${driver.type} finds people by a binding nobody can make`
  }
  return undefined
}

/** every login driver this assembly serves, as its drivers registered them */
export class LoginDrivers extends Context.Service<
  LoginDrivers,
  {
    /**
     * Adds a driver for as long as the registering layer lives.
     *
     * Scoped, so a plugin that goes away takes its driver with it rather than
     * leaving the sign-in screen offering a way in that nothing implements.
     */
    readonly register: (
      driver: LoginDriver,
      owner?: string,
    ) => Effect.Effect<void, never, Scope.Scope>
    /** the driver and its declaring plugin, or none if no plugin implements it */
    readonly forType: (
      type: string,
    ) => Effect.Effect<{ driver: LoginDriver; owner: string } | undefined>
    /** every driver this assembly serves, in the order they registered */
    readonly all: Effect.Effect<readonly { driver: LoginDriver; owner: string }[]>
  }
>()('@qualy/auth-contract/LoginDrivers') {}

/**
 * The registry itself, provided by whoever consumes it.
 *
 * A Map in a closure rather than a field that is reassigned: registration
 * mutates the container, and every reader holds the same one.
 */
export const loginDriversLayer: Layer.Layer<LoginDrivers> = Layer.sync(LoginDrivers, () => {
  const drivers = new Map<string, { driver: LoginDriver; owner: string }>()
  return LoginDrivers.of({
    register: (driver, owner) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          // Two plugins claiming one provider type would leave whichever
          // registered last deciding how the other is presented. It is a
          // broken assembly rather than a condition anything can handle, so
          // the layer refuses to build.
          if (drivers.has(driver.type)) {
            throw new Error(`login driver type ${driver.type} is registered twice`)
          }
          const contradiction = driverContradiction(driver)
          if (contradiction !== undefined) throw new Error(contradiction)
          for (const previous of drivers.values()) {
            for (const code of Object.keys(driver.failures ?? {})) {
              if (Object.hasOwn(previous.driver.failures ?? {}, code))
                throw new Error(
                  `login failure ${code} is declared by both ${previous.driver.type} and ${driver.type}`,
                )
            }
          }
          drivers.set(driver.type, { driver, owner: owner ?? 'an unnamed contributor' })
        }),
        () => Effect.sync(() => drivers.delete(driver.type)),
      ).pipe(Effect.orDie, Effect.asVoid),
    forType: (type) => Effect.sync(() => drivers.get(type)),
    all: Effect.sync(() => [...drivers.values()]),
  })
})

/**
 * A layer that contributes one driver, which is a whole driver plugin's
 * contribution to the running application.
 */
export const registerLoginDriver = (
  driver: LoginDriver,
  owner?: string,
): Layer.Layer<never, never, LoginDrivers> =>
  Layer.effectDiscard(Effect.flatMap(LoginDrivers, (drivers) => drivers.register(driver, owner)))

/** this deployment has no public address, so nothing can be sent back to it */
export class PublicOriginUnavailable extends Data.TaggedError('PublicOriginUnavailable')<{
  readonly tenantSlug: string
}> {}

/** a stored secret of an entrance that is not there */
export class ProviderSecretMissing extends Data.TaggedError('ProviderSecretMissing')<{
  readonly key: string
}> {}

/**
 * One entrance, resolved: who it belongs to, what it was told, and a way to
 * ask for what it was told in confidence.
 *
 * The settings are the plain ones; a secret is fetched one key at a time and
 * arrives redacted, so a driver that logs the whole thing logs nothing.
 */
export interface ResolvedProvider {
  readonly tenantId: string
  readonly tenantSlug: string
  readonly providerId: string
  /** the driver's kind, which is also the route it was reached through */
  readonly type: string
  readonly code: string
  readonly version: number
  readonly config: Readonly<Record<string, unknown>>
  readonly secret: (key: string) => Effect.Effect<Redacted.Redacted<string>, ProviderSecretMissing>
}

/** why a flow could not be taken up; the caller decides what to say */
export type FlowRejection =
  | 'unknown'
  | 'expired'
  | 'consumed'
  | 'provider-mismatch'
  | 'session-mismatch'
  /** it came back in a browser other than the one that set out */
  | 'browser-mismatch'

export class AuthFlowRejected extends Data.TaggedError('AuthFlowRejected')<{
  readonly reason: FlowRejection
}> {}

/**
 * What a driver puts aside when a flow starts: a value, or one built from the
 * flow's own state.
 *
 * The second is for a protocol whose return address has to carry the state -
 * CAS has no state parameter of its own, so the service it is asked to
 * validate against is the callback with the state in it. The core makes the
 * state first, hands it over, and seals what comes back, so the exact string
 * sent away is the one kept, byte for byte, and never rebuilt on the way back.
 */
export type FlowPayload =
  | Redacted.Redacted<string>
  | ((state: Redacted.Redacted<string>) => Redacted.Redacted<string>)

/** why an account could not be bound to a person, as the driver reports it */
export type BindingRejection =
  /** the flow was not a bind, or not this entrance's */
  | 'not-a-bind'
  /** the entrance went out of service or away since the flow began */
  | 'provider-unavailable'
  /** the entrance no longer admits this person's kind */
  | 'audience-excluded'
  /** the person was disabled or deleted since the flow began */
  | 'user-unavailable'
  /** this person already has an account bound at this entrance */
  | 'already-bound'
  /** somebody else has this account bound here */
  | 'subject-taken'
  /** the person is a shared demonstration account, whose ways in are fixed */
  | 'demo-account'

export class AuthBindingRejected extends Data.TaggedError('AuthBindingRejected')<{
  readonly reason: BindingRejection
}> {}

/**
 * Something the person's session holds from the other side, kept with the
 * session and only there: an upstream session credential, tokens a later
 * request spends on the person's behalf. The core seals it and never reads
 * it; the driver that wrote it is the one that knows what it is.
 */
export interface SessionGrantInput {
  /**
   * The driver's own word for what it keeps, one per session and entrance.
   * Words starting `qualy:` are the core's own and refused.
   */
  readonly kind: string
  readonly state: Redacted.Redacted<string>
  readonly expiresAt?: Date
}

/** a flow that has just started; the state travels to the other server */
export interface StartedFlow {
  readonly flowId: string
  readonly state: Redacted.Redacted<string>
  readonly expiresAt: Date
}

/**
 * What a flow is for: signing in, binding an account to whoever is signed in,
 * or trying the entrance, which is a sign-in up to the point of making a
 * session and ends in what it found.
 */
export type FlowPurpose = 'login' | 'bind' | 'trial'

/** a flow taken up exactly once */
export interface ConsumedFlow {
  readonly flowId: string
  readonly purpose: FlowPurpose
  /** whose flow it was, for a bind or a trial */
  readonly userId?: string
  readonly sessionId?: string
  /** where the person asked to be returned to, if anywhere safe */
  readonly returnPath?: string
  /** what the driver put aside when it started, opened again */
  readonly payload?: Redacted.Redacted<string>
}

/**
 * Why an attempt failed, precisely, for the record alone.
 *
 * A driver states what IT could see - a proof that did not verify, an
 * identity that does not exist - and the core adds what only it knows when a
 * proven user still may not come in. The wire answer stays the driver's one
 * uniform refusal; none of this reaches an anonymous caller.
 */
export type SignInFailureReason =
  | 'invalid-credentials'
  | 'binding-not-found'
  | 'user-not-found'
  | 'user-disabled'
  | 'user-deleted'
  | 'user-type-disabled'
  | 'tenant-disabled'
  /** the other side refused the proof it was shown */
  | 'external-rejected'
  /** the other side could not be asked */
  | 'external-unavailable'
  /** the other side answered in a form the driver cannot read */
  | 'external-invalid'
  /** the entrance went out of service or away while the proof was being made */
  | 'provider-unavailable'
  /** the entrance stopped admitting the person's kind while the proof was being made */
  | 'audience-excluded'

/** one thing the other side said of an account, by its own name for it */
export interface TrialFact {
  readonly name: string
  readonly value: string
}

/** what a trial came to, as far as the driver can tell */
export type TrialFinding =
  | {
      /** it got no further than the other side */
      readonly kind: 'stopped'
      /**
       * Where: before anybody could be sent there, when they came back with
       * nothing to check, or when what they brought was checked.
       */
      readonly at: 'departure' | 'return' | 'proof'
      readonly reason: Extract<
        SignInFailureReason,
        'external-rejected' | 'external-unavailable' | 'external-invalid' | 'provider-unavailable'
      >
      /** the other side's own word for it, for whoever configures the entrance */
      readonly detail?: string
    }
  | {
      /** the other side vouched for somebody */
      readonly kind: 'vouched'
      /**
       * What this entrance finds people by, as the answer has it: a number,
       * an address, an account's id. Undefined where the answer holds none.
       */
      readonly by: string | undefined
    }

export interface SignedInUser {
  readonly id: string
  readonly displayName: string
  readonly businessNo: string | null
  readonly userType: { readonly id: string; readonly code: string; readonly name: string }
  readonly primaryOrgNode: {
    readonly id: string
    readonly name: string
    readonly orgType: { readonly id: string; readonly name: string }
    /**
     * Root first, the node itself last: where this person stands, spelled out
     * level by level. Each step carries what that level is called - "College",
     * "Class" - so a screen can label it without knowing the tenant's tree.
     */
    readonly lineage: readonly {
      readonly id: string
      readonly name: string
      readonly typeName: string
    }[]
  }
  readonly tenant: { readonly id: string; readonly slug: string; readonly name: string }
}

/**
 * What admitting an attempt answered: go on, or first meet this challenge -
 * a provider's name and its own challenge, for the driver to send back as a
 * `CAPTCHA_REQUIRED` refusal without reading it.
 */
export type AdmissionAnswer =
  | { readonly kind: 'admitted' }
  | {
      readonly kind: 'challenge'
      readonly prompt: {
        readonly provider: string
        readonly challenge: Readonly<Record<string, unknown>>
      }
    }

/** a live binding, with what a driver needs to check the proof against it */
export interface FoundBinding {
  readonly id: string
  readonly userId: string
  readonly credentialHash: string | null
  /**
   * Set by somebody else for one sign-in. Once it is proven the driver asks
   * for `beginRenewal` instead of a session, which it could not have.
   */
  readonly temporary: boolean
}

/**
 * What the core offers a driver.
 *
 * A tag rather than a direct import: a driver depends on the core package
 * already, but a service tag is a value, and keeping the value here is what
 * lets the core stay unaware of which drivers exist.
 */
export interface LoginSessionsShape {
  /** Prepare a bind for this document's authenticated session. */
  readonly prepareBinding: (input: {
    tenantId: string
    userId: string
    sessionId: string
    providerId: string
  }) => Effect.Effect<
    void,
    SignInMethodUnavailable | SignInFlowRejected | ReauthenticationRequired | TooManyAttempts,
    HttpServerRequest
  >
  /** Spend the browser's prepared bind before starting the provider redirect. */
  readonly takePreparedBinding: (input: {
    provider: ResolvedProvider
    origin: string
  }) => Effect.Effect<void, AuthFlowRejected, HttpServerRequest>
  /**
   * Prepare a trial of this entrance for this document's authenticated
   * session, in service or not, and answer where to go: the path its driver
   * declares. Who may try one is the caller's to have asked.
   */
  readonly prepareTrial: (input: {
    tenantId: string
    userId: string
    sessionId: string
    providerId: string
  }) => Effect.Effect<
    string,
    SignInMethodUnavailable | SignInFlowRejected | TooManyAttempts,
    HttpServerRequest
  >
  /**
   * Spend the browser's prepared trial before starting the provider redirect.
   * Answers the entrance it is of, which may be out of service, and the
   * trial itself, for a departure that fails to be concluded with.
   */
  readonly takePreparedTrial: (input: {
    providerCode: string
    expectedType: string
  }) => Effect.Effect<
    { readonly provider: ResolvedProvider; readonly flow: ConsumedFlow },
    AuthFlowRejected,
    HttpServerRequest
  >
  /**
   * Ends a trial in what it found, and answers where to send the browser.
   *
   * The questions a sign-in would have asked next are asked here - who that
   * is, whether they may come in, whether this entrance is for their kind -
   * and only answered: no session is made or touched, and nothing goes on
   * the record of sign-ins. What was found is kept with the flow, sealed,
   * for the session that tried it and nobody else.
   */
  readonly concludeTrial: (input: {
    provider: ResolvedProvider
    flow: ConsumedFlow
    found: TrialFinding
    /** what the other side said of the account, by its own names */
    told?: readonly TrialFact[]
  }) => Effect.Effect<string>
  /**
   * Where this entrance's kind expects to be called back, absolute.
   *
   * Built from the deployment's public address and the path the driver
   * declares, so a driver never has to know how it is reached.
   */
  readonly callbackUrl: (provider: ResolvedProvider) => Effect.Effect<URL, PublicOriginUnavailable>
  /**
   * Starts one redirect through somebody else's server.
   *
   * The state is a secret the other server carries and hands back; only its
   * digest is stored, and the browser that asked keeps the state itself in
   * a cookie set on the response to this request. A payload - a verifier, a
   * nonce - is sealed under the flow's own identity and cannot be opened as
   * any other flow's. A bind pins the session it began in, so an account
   * bound on the way back is bound for the person who asked, in the session
   * they asked from - and begins only in a session that showed it is them
   * a moment ago. A trial is pinned the same way.
   */
  readonly startFlow: (input: {
    provider: ResolvedProvider
    purpose: FlowPurpose
    /** for a bind or a trial: who is doing it, and from which session */
    binding?: { userId: string; sessionId: string }
    returnPath?: string
    payload?: FlowPayload
  }) => Effect.Effect<
    StartedFlow,
    AuthFlowRejected | TooManyAttempts | ReauthenticationRequired,
    HttpServerRequest
  >
  /**
   * Takes a flow up, once and only once.
   *
   * A flow that is unknown, expired, already taken up, or belongs to another
   * entrance is refused - and burned in the same breath, so a state that
   * reaches the wrong route is spent rather than left for a second attempt.
   * So is one that comes back to a browser other than the one that set out,
   * and a bind or a trial that comes back outside the session it began in.
   */
  readonly consumeFlow: (input: {
    provider: ResolvedProvider
    state: string
  }) => Effect.Effect<ConsumedFlow, AuthFlowRejected, HttpServerRequest>
  /**
   * Binds an external account to the person a bind flow belongs to.
   *
   * Takes the consumed flow rather than a person: who is binding is whoever
   * began the flow, in the session they began it in, and the core checks the
   * flow was a bind this entrance just took up. A driver cannot name a
   * person from anything that arrived on the way back. In one transaction:
   * the entrance still serves and admits the person's kind, the person is
   * still there and has no account bound here yet, and nobody else has this
   * one.
   */
  readonly bindSubject: (input: {
    provider: ResolvedProvider
    flow: ConsumedFlow
    subject: string
    /** what the account is called over there, for the screens; never looked up by */
    displayLabel?: string
  }) => Effect.Effect<{ readonly bindingId: string }, AuthBindingRejected>
  /**
   * Admits one sign-in attempt, or answers with a challenge to meet first.
   *
   * Asked before anything expensive: before a password hash is checked,
   * before an upstream is called, and before anything is looked up. The only
   * refusal is the resource fuse on where the request came from; the
   * identifier - when the driver has one - is weighed as risk alone, the same
   * way whether or not anybody answers to it, and never refuses: a limit
   * anybody could fill by typing somebody else's address would keep that
   * person out.
   *
   * When the risk is raised the attempt must carry a proof bound to this
   * entrance and identifier; without one, or with one that does not prove
   * it, the answer is a challenge, which the driver sends back as it is. A
   * proof carried while the risk is not raised is not looked at. A proof
   * admits this one attempt and clears nothing.
   */
  readonly admitAttempt: (input: {
    provider: ResolvedProvider
    identifier?: string
    /** what the browser sent back after meeting a challenge, as it sent it */
    captcha?: { readonly provider: string; readonly response: string }
  }) => Effect.Effect<AdmissionAnswer, TooManyAttempts>
  /**
   * Forgets the risk weighed at an identifier, once the credential offered
   * for it has been proven - before the account's own state is asked about,
   * so an account that may not come in for another reason does not keep the
   * person who knows its password challenged.
   */
  readonly clearIdentifierRisk: (input: {
    provider: ResolvedProvider
    identifier: string
  }) => Effect.Effect<void>
  /**
   * A public provider code resolved against the anonymous tenant.
   *
   * The expected type is checked here so a row belonging to one driver
   * cannot be driven through another's route.
   */
  readonly resolveProvider: (input: {
    providerCode: string
    expectedType: string
    /**
     * The state somebody came back with, if that is what this is. An
     * entrance out of service is nobody's way in, but it answers to the
     * return of a trial that set out from it.
     */
    returning?: string
  }) => Effect.Effect<ResolvedProvider | undefined>
  /**
   * The living person whose own field holds this value, when this door's
   * audience admits their kind; undefined otherwise, indistinguishably.
   *
   * For a `user-field` driver. The value is compared as stored, so a driver
   * normalizes what was typed first (an email with `normalizeEmail`).
   * Whether the account may still come in is `completeLogin`'s question.
   */
  readonly findUserByField: (input: {
    tenantId: string
    providerId: string
    field: 'email' | 'businessNo'
    value: string
  }) => Effect.Effect<{ readonly userId: string } | undefined>
  /** the person's live binding to this door, for a door that keeps a credential */
  readonly findBindingForUser: (input: {
    tenantId: string
    providerId: string
    userId: string
  }) => Effect.Effect<FoundBinding | undefined>
  /**
   * The live binding holding this external subject, for a living person
   * this door's audience admits; for a `binding-subject` driver.
   */
  readonly findBindingBySubject: (input: {
    tenantId: string
    providerId: string
    subject: string
  }) => Effect.Effect<FoundBinding | undefined>
  /**
   * Records a refused attempt, then the driver answers its uniform refusal.
   *
   * The core writes the event so every driver produces the same record: the
   * resolved provider is the attempt's context, the ids say how far it got,
   * and what the caller typed is deliberately not part of the shape. Nothing
   * before a resolved provider is recorded at all - a URL that names no
   * door is noise for the access log, not an attempt on an account.
   */
  readonly failAttempt: (
    provider: ResolvedProvider,
    input: {
      reason: SignInFailureReason
      userId?: string
      bindingId?: string
    },
  ) => Effect.Effect<void>
  /**
   * The driver proved a temporary credential: a ticket for putting the
   * person's own in its place, which the driver sends back as an
   * `AUTH_CREDENTIAL_RENEWAL_REQUIRED` refusal.
   *
   * It names the credential that was proven and is worth nothing once that
   * is replaced, however that came about, or after a few minutes. Undefined
   * when the account may not come in after all, which is recorded here as
   * `completeLogin` records it and answered as uniformly.
   */
  readonly beginRenewal: (input: {
    tenantId: string
    providerId: string
    userId: string
    bindingId: string
    /** the exact credential the driver verified */
    credentialHash: string
  }) => Effect.Effect<Redacted.Redacted<string> | undefined>
  /**
   * The driver proved the user; create a session, or reauthenticate the
   * initiating session without replacing the browser cookie.
   *
   * Answers undefined when the account state forbids signing in after all,
   * or when the entrance went out of service or stopped admitting the
   * person's kind while the proof was being made - recording the refusal
   * with the precise reason itself - so a driver reports one uniform
   * refusal rather than describing the account to whoever asked. The
   * entrance is asked again in the transaction that writes the session,
   * after any write closing it has committed, so a session never outlives
   * the door it came through. On success the session (which remembers this
   * door and this binding), the binding's last-used stamp and the sign-in
   * event commit as one transaction. Reauthentication updates the initiating
   * session's proof and grants instead. The only place a session is ever
   * created, and never for a temporary credential: a driver that asks for one
   * without looking is broken.
   */
  readonly completeLogin: (input: {
    tenantId: string
    providerId: string
    userId: string
    bindingId?: string
    /** the exact credential the driver verified, rechecked before the session is written */
    bindingCredentialHash?: string
    /** what the bound account is called over there now, when the driver learned it */
    bindingDisplayLabel?: string
    /** The initiating session for reauthentication; no new session or cookie is issued. */
    reauthenticationSessionId?: string
    /** Notify other documents after a redirect sign-in, without exposing identity. */
    notifySessionChange?: boolean
    /** what the session keeps from the other side, written with it */
    grants?: readonly SessionGrantInput[]
    /**
     * Whether the check just made proved the person at the keyboard now:
     * the password typed, the server seen to have asked for the credentials
     * again. The session then counts as having shown it is its owner's.
     * Said by the driver from what it checked, never worked out afterwards
     * from settings that may have moved since; absent is no.
     */
    present?: boolean
  }) => Effect.Effect<SignedInUser | undefined, never, HttpServerRequest>
}

export class LoginSessions extends Context.Service<LoginSessions, LoginSessionsShape>()(
  '@qualy/auth-contract/LoginSessions',
) {}
