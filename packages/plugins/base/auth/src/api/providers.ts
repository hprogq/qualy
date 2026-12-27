import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  changed,
  expectedVersion,
  kebabCode,
  trimmedName,
  uuidInput,
} from '@qualy/api-kit/schema'
import { BUILTIN_LOGIN_ICONS } from '@qualy/auth-contract/login-icons'
import { Authenticated, TooManyAttempts } from '@qualy/auth-contract/session'
import { SignInFlowRejected, SignInMethodUnavailable } from '@qualy/auth-contract/sign-in-failure'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  ProviderArrangementInvalid,
  ProviderConfigIncomplete,
  ProviderConfigInvalid,
  ProviderConflict,
  ProviderIdentityNamespaceInUse,
  ProviderIsSystem,
  ProviderKindUnavailable,
  ProviderNotFound,
  ProviderTrialNotFound,
  ProviderVersionConflict,
  readinessGapSchema,
  RecoveryChannelRequired,
  UserTypeNotFound,
} from '../server/errors.ts'
import { resourceStatus } from './shared.ts'

// The ways into a tenant, as they are administered.

/** who may sign in through one door: everyone, or exactly these user types */
const audiencePolicyView = Schema.Union([
  Schema.Struct({ mode: Schema.Literal('unrestricted') }),
  Schema.Struct({
    mode: Schema.Literal('allow-list'),
    userTypeIds: Schema.Array(Schema.String),
  }),
])

const audiencePolicyWrite = Schema.Union([
  Schema.Struct({ mode: Schema.Literal('unrestricted') }),
  Schema.Struct({
    mode: Schema.Literal('allow-list'),
    userTypeIds: Schema.Array(uuidInput).check(Schema.isMaxLength(50)),
  }),
])

/** how a way in is drawn: one of the page's own icons, an uploaded image, or its initial */
export const loginMethodIcon = Schema.NullOr(
  Schema.Union([
    Schema.Struct({ kind: Schema.Literal('builtin'), key: Schema.Literals(BUILTIN_LOGIN_ICONS) }),
    // by the version of each image, which is also what makes a new one a new
    // address: one for a light surface, and one for a dark surface if given
    Schema.Struct({
      kind: Schema.Literal('image'),
      version: Schema.String,
      onDark: Schema.NullOr(Schema.String),
    }),
  ]),
)

const authProvider = Schema.Struct({
  id: Schema.String,
  code: Schema.String,
  type: Schema.String,
  /** what its driver calls the kind, in the reader's language; null for a kind no driver claims */
  kindLabel: Schema.NullOr(Schema.String),
  name: Schema.String,
  status: resourceStatus,
  // whether it has everything its kind needs to be put in service
  setup: Schema.Literals(['complete', 'incomplete']),
  isSystem: Schema.Boolean,
  sortOrder: Schema.Number,
  /** listed in full on the sign-in page, or a tile under those */
  prominence: Schema.Literals(['primary', 'secondary']),
  recommended: Schema.Boolean,
  /** how the sign-in page draws it: the administrator's choice, else its kind's own */
  icon: loginMethodIcon,
  /** whether that icon is a choice somebody made rather than its kind's own */
  iconChosen: Schema.Boolean,
  version: Schema.Number,
  createdAt: Schema.String,
  audience: audiencePolicyView,
})

export const providerEndpoints = [
  // the tenant's ways in, with who may use each: the door's own audience,
  // not a pair of flags on the user type
  HttpApiEndpoint.get('listAuthProviders', '/auth/providers', {
    success: Schema.Struct({
      providers: Schema.Array(authProvider),
      capabilities: Schema.Struct({
        /** name, order, look, audience, in service or not, deletion */
        canManage: Schema.Boolean,
        /** adding a door, and its server, client, secrets and identity rule */
        canManageTrust: Schema.Boolean,
      }),
    }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  // How each door has been used in the last days, on the calendar of whoever
  // reads it: counts alone, since who came in is the trail's to tell.
  HttpApiEndpoint.get('getAuthProviderActivity', '/auth/provider-activity', {
    query: Schema.Struct({ zone: boundedText(64) }),
    success: Schema.Struct({
      /** when each day began, the last of them today */
      starts: Schema.Array(Schema.Number),
      doors: Schema.Array(
        Schema.Struct({
          providerId: Schema.String,
          /** how many different people came in */
          people: Schema.Number,
          days: Schema.Array(Schema.Struct({ succeeded: Schema.Number, failed: Schema.Number })),
          /** what the failures were for, the most frequent first */
          reasons: Schema.Array(Schema.Struct({ reason: Schema.String, times: Schema.Number })),
        }),
      ),
    }),
    error: [BadRequest, AccessDenied],
  }).middleware(Authenticated),
  // The kinds of entrance that can be added, each with what it needs to be
  // told. What a CAS server or an OAuth client needs is the driver's
  // knowledge; the form is built from what it declares here.
  HttpApiEndpoint.get('listAuthProviderKinds', '/auth/provider-kinds', {
    success: Schema.Struct({
      kinds: Schema.Array(
        Schema.Struct({
          type: Schema.String,
          label: Schema.String,
          /** what a door of the kind connects to, in a line */
          about: Schema.NullOr(Schema.String),
          icon: loginMethodIcon,
          fields: Schema.Array(
            Schema.Struct({
              key: Schema.String,
              label: Schema.String,
              hint: Schema.NullOr(Schema.String),
              kind: Schema.Literals(['text', 'url', 'secret', 'choice', 'toggle', 'number']),
              required: Schema.Boolean,
              // advanced fields fold away until somebody asks for them
              section: Schema.Literals(['basic', 'advanced']),
              // shown only while another field holds this value, as its box carries it
              visibleWhen: Schema.NullOr(
                Schema.Struct({ field: Schema.String, equals: Schema.String }),
              ),
              // a choice's options; empty for every other kind
              options: Schema.Array(Schema.Struct({ value: Schema.String, label: Schema.String })),
              defaultValue: Schema.NullOr(Schema.String),
              min: Schema.NullOr(Schema.Number),
              max: Schema.NullOr(Schema.Number),
              step: Schema.NullOr(Schema.Number),
            }),
          ),
        }),
      ),
    }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  // an empty entrance, out of service: what its kind needs is told to it
  // afterwards, over as many saves as that takes
  HttpApiEndpoint.post('createAuthProvider', '/auth/providers', {
    payload: Schema.Struct({
      type: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(32)),
      // the address it answers at, which is in every sign-in url and never moves
      code: kebabCode,
      name: trimmedName(100),
    }),
    success: Schema.Struct({ id: Schema.String }),
    error: [ProviderKindUnavailable, ProviderConflict, AccessDenied],
  }).middleware(Authenticated),
  // One entrance as its settings screen reads it. Secrets are reported as
  // stored or not; what they are never leaves the server.
  HttpApiEndpoint.get('getAuthProvider', '/auth/providers/:providerId', {
    params: Schema.Struct({ providerId: uuidInput }),
    success: Schema.Struct({
      provider: authProvider,
      missing: Schema.Array(readinessGapSchema),
      /** where its kind expects to be called back, for whoever configures the other end */
      callbackUrl: Schema.NullOr(Schema.String),
      /** whether there is another side to go to and come back from, to try it */
      triable: Schema.Boolean,
      config: Schema.Record(Schema.String, Schema.String),
      // `readable` false: stored, and it does not open under this
      // deployment's key; kept until somebody types it again
      secrets: Schema.Array(
        Schema.Struct({ key: Schema.String, stored: Schema.Boolean, readable: Schema.Boolean }),
      ),
      // what deleting it, taking it out of service or narrowing who it
      // admits would end
      usage: Schema.Struct({
        bindings: Schema.Number,
        sessions: Schema.Number,
        sessionsByUserType: Schema.Array(
          Schema.Struct({ userTypeId: Schema.String, sessions: Schema.Number }),
        ),
        /** how many people in service have no other way in while this one is open */
        onlyWay: Schema.Number,
      }),
    }),
    error: [ProviderNotFound, AccessDenied],
  }).middleware(Authenticated),
  // Trying a door with an account of one's own, in service or not: answers
  // where the browser goes from here. It comes back to the page of the ways
  // in with the trial's id, by which what was found is read.
  HttpApiEndpoint.post('tryAuthProvider', '/auth/providers/:providerId/trials', {
    params: Schema.Struct({ providerId: uuidInput }),
    success: Schema.Struct({ href: Schema.String }),
    error: [
      ProviderNotFound,
      ProviderKindUnavailable,
      ProviderConfigIncomplete,
      SignInMethodUnavailable,
      SignInFlowRejected,
      TooManyAttempts,
      AccessDenied,
    ],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getAuthProviderTrial', '/auth/providers/:providerId/trials/:trialId', {
    params: Schema.Struct({ providerId: uuidInput, trialId: uuidInput }),
    success: Schema.Struct({
      triedAt: Schema.String,
      /** how far it got; `person` when the other side vouched for somebody */
      at: Schema.Literals(['departure', 'return', 'proof', 'person']),
      /** why a sign-in would have ended there; null when it would have gone through */
      reason: Schema.NullOr(Schema.String),
      /** the other side's own word for it */
      detail: Schema.NullOr(Schema.String),
      tookMs: Schema.NullOr(Schema.Number),
      /** what the other side said of the account, by its own names */
      told: Schema.Array(Schema.Struct({ name: Schema.String, value: Schema.String })),
      /** what this door finds people by, and what the answer had for it */
      finds: Schema.Literals(['email', 'businessNo', 'subject']),
      by: Schema.NullOr(Schema.String),
      person: Schema.NullOr(
        Schema.Struct({
          id: Schema.String,
          displayName: Schema.String,
          businessNo: Schema.NullOr(Schema.String),
        }),
      ),
    }),
    error: [ProviderTrialNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.delete('deleteAuthProvider', '/auth/providers/:providerId', {
    params: Schema.Struct({ providerId: uuidInput }),
    query: Schema.Struct({ version: Schema.String }),
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [
      ProviderNotFound,
      ProviderVersionConflict,
      ProviderIsSystem,
      RecoveryChannelRequired,
      AccessDenied,
    ],
  }).middleware(Authenticated),
  // a stored secret taken away, which leaving its box empty never does
  HttpApiEndpoint.delete('deleteAuthProviderSecret', '/auth/providers/:providerId/secrets/:key', {
    params: Schema.Struct({
      providerId: uuidInput,
      key: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(63)),
    }),
    query: Schema.Struct({ version: Schema.String }),
    success: Schema.Struct({ version: Schema.Number }),
    error: [
      ProviderNotFound,
      ProviderVersionConflict,
      ProviderKindUnavailable,
      ProviderConfigInvalid,
      ProviderConfigIncomplete,
      AccessDenied,
    ],
  }).middleware(Authenticated),
  HttpApiEndpoint.patch('updateAuthProvider', '/auth/providers/:providerId', {
    params: Schema.Struct({ providerId: uuidInput }),
    payload: changed(
      {
        version: expectedVersion,
        name: Schema.optional(trimmedName(100)),
        values: Schema.optional(Schema.Record(Schema.String, Schema.String)),
      },
      ['name', 'values'],
    ),
    success: Schema.Struct({ version: Schema.Number }),
    error: [
      ProviderNotFound,
      ProviderVersionConflict,
      ProviderKindUnavailable,
      ProviderConfigInvalid,
      ProviderConfigIncomplete,
      ProviderIdentityNamespaceInUse,
      AccessDenied,
    ],
  }).middleware(Authenticated),
  HttpApiEndpoint.put('setAuthProviderStatus', '/auth/providers/:providerId/status', {
    params: Schema.Struct({ providerId: uuidInput }),
    payload: Schema.Struct({ version: expectedVersion, status: resourceStatus }),
    success: Schema.Struct({ version: Schema.Number }),
    error: [
      ProviderNotFound,
      ProviderVersionConflict,
      ProviderConfigIncomplete,
      RecoveryChannelRequired,
      AccessDenied,
    ],
  }).middleware(Authenticated),
  // How the sign-in page presents its doors is one fact about all of them,
  // replaced whole: which are listed in full, in what order, and the rest in
  // theirs. Every door is named exactly once.
  HttpApiEndpoint.put('setAuthProviderOrder', '/auth/provider-order', {
    payload: Schema.Struct({
      primary: Schema.Array(uuidInput).check(Schema.isMaxLength(50)),
      secondary: Schema.Array(uuidInput).check(Schema.isMaxLength(50)),
    }),
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [ProviderNotFound, ProviderArrangementInvalid, AccessDenied],
  }).middleware(Authenticated),
  // the one door the tenant recommends, or none: a tenant-wide fact
  HttpApiEndpoint.put('setRecommendedAuthProvider', '/auth/provider-recommendation', {
    payload: Schema.Struct({ providerId: Schema.NullOr(uuidInput) }),
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    error: [ProviderNotFound, ProviderArrangementInvalid, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.put('setAuthProviderAudience', '/auth/providers/:providerId/audience', {
    params: Schema.Struct({ providerId: uuidInput }),
    payload: Schema.Struct({ version: expectedVersion, audience: audiencePolicyWrite }),
    success: Schema.Struct({ version: Schema.Number }),
    error: [
      ProviderNotFound,
      ProviderVersionConflict,
      UserTypeNotFound,
      RecoveryChannelRequired,
      AccessDenied,
    ],
  }).middleware(Authenticated),
] as const
