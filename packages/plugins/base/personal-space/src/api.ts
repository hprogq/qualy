import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  numberedPageOf,
  numberedPageQuery,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'

// One's own files. There is no person anywhere in it: the session says who,
// and being signed in is the whole of the authority for it.

/** as many as are taken away in one request */
export const REMOVED_AT_ONCE = 200

const ownFile = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  size: Schema.Number,
  uploadedAt: Schema.String,
})
export type OwnFile = typeof ownFile.Type

export const personalSpaceApiGroup = HttpApiGroup.make('personalSpace').add(
  HttpApiEndpoint.get('getOwnSpace', '/iam/self/space', {
    // in bytes, all of them
    success: Schema.Struct({
      used: Schema.Number,
      room: Schema.Number,
      /** what was uploaded within so many days, and how much may be */
      uploaded: Schema.Number,
      uploads: Schema.Number,
      days: Schema.Number,
    }),
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listOwnFiles', '/iam/self/space/files', {
    query: Schema.Struct({
      ...numberedPageQuery,
      q: Schema.optional(boundedText(100)),
      order: Schema.optional(Schema.Literals(['latest', 'largest'])),
    }),
    success: numberedPageOf(ownFile),
    error: [BadRequest],
  }).middleware(Authenticated),
  // Nothing but one's own is in it, and nobody else is told: no act of an
  // administration, and so none for its trail.
  HttpApiEndpoint.post('removeOwnFiles', '/iam/self/space/removals', {
    payload: Schema.Struct({
      ids: Schema.Array(uuidInput).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(REMOVED_AT_ONCE),
      ),
    }),
    success: Schema.Struct({ files: Schema.Number, bytes: Schema.Number }),
    error: [BadRequest],
  }).middleware(Authenticated),
)
