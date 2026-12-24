import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from 'effect/http-api'
import { trimmedName, uuidInput } from '@qualy/api-kit/schema'
import { BUILTIN_LOGIN_ICONS } from '@qualy/auth-contract/login-icons'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  LoginMethodIconUnavailable,
  ProviderIconInvalid,
  ProviderNotFound,
} from '../server/errors.ts'
import { loginMethodIcon } from './providers.ts'

/** the image kinds a door's icon may be: drawn by a browser without running anything */
export const LOGIN_ICON_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const

/** the most an icon may weigh; it is drawn at fifty pixels */
export const LOGIN_ICON_MAX_BYTES = 256 * 1024

/** the most an SVG icon may weigh; a mark is a few kilobytes */
export const LOGIN_ICON_SVG_MAX_BYTES = 64 * 1024

/** the ground an icon's image stands on */
const iconSurface = Schema.Literals(['light', 'dark'])

// A door's uploaded icon: prepared and chosen by the tenant's administrators,
// read by anybody on the sign-in page. Apart from the other groups because it
// is the one part of this plugin that stores files.
export const loginIconApiGroup = HttpApiGroup.make('loginIcon')
  .add(
    // the image itself, for the sign-in page; `v` is only the cache's key
    HttpApiEndpoint.get('getLoginMethodIcon', '/auth/login-methods/:providerCode/icon', {
      params: Schema.Struct({ providerCode: Schema.String.check(Schema.isMaxLength(63)) }),
      query: Schema.Struct({
        v: Schema.optional(Schema.String.check(Schema.isMaxLength(64))),
        // the image for a dark surface, where there is one
        surface: Schema.optional(Schema.Literal('dark')),
      }),
      success: HttpApiSchema.StreamUint8Array(),
      error: [LoginMethodIconUnavailable],
    }),
  )
  .add(
    // a place to put an image before choosing it: one ticket, one file
    HttpApiEndpoint.post('prepareProviderIconUpload', '/auth/providers/:providerId/icon-uploads', {
      params: Schema.Struct({ providerId: uuidInput }),
      payload: Schema.Struct({
        filename: trimmedName(255),
        declaredMime: Schema.Literals(LOGIN_ICON_TYPES),
        /** decimal bytes */
        size: Schema.String.check(Schema.isPattern(/^[1-9]\d{0,6}$/)),
      }),
      success: Schema.Struct({
        reservationId: Schema.String,
        attachmentId: Schema.String,
        grant: Schema.Struct({ driver: Schema.String, payload: Schema.Unknown }),
        expiresAt: Schema.String,
      }),
      error: [ProviderNotFound, ProviderIconInvalid, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // how the door is drawn: one of the page's own icons, an image for a light
    // or a dark surface - uploaded, or an SVG sent as it is - the dark one
    // taken away again, or its kind's own again
    HttpApiEndpoint.put('setProviderIcon', '/auth/providers/:providerId/icon', {
      params: Schema.Struct({ providerId: uuidInput }),
      payload: Schema.Struct({
        icon: Schema.Union([
          Schema.Struct({
            kind: Schema.Literal('builtin'),
            key: Schema.Literals(BUILTIN_LOGIN_ICONS),
          }),
          Schema.Struct({
            kind: Schema.Literal('upload'),
            reservationId: uuidInput,
            surface: iconSurface,
          }),
          Schema.Struct({
            kind: Schema.Literal('svg'),
            // characters, not bytes; the bytes are weighed on arrival
            markup: Schema.String.check(Schema.isMaxLength(LOGIN_ICON_SVG_MAX_BYTES)),
            surface: iconSurface,
          }),
          Schema.Struct({ kind: Schema.Literal('clear'), surface: Schema.Literal('dark') }),
          Schema.Struct({ kind: Schema.Literal('default') }),
        ]),
      }),
      success: Schema.Struct({ icon: loginMethodIcon, iconChosen: Schema.Boolean }),
      error: [ProviderNotFound, ProviderIconInvalid, AccessDenied],
    }).middleware(Authenticated),
  )
