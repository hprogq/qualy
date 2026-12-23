import { Schema as S } from 'effect'
import { boundedText, trimmedName, uuidInput as uuid } from '@qualy/api-kit/schema'

// What a browser may say in a conversation. Of a change it says its number and
// what was decided; what is to be done was fixed when the change was made.

const reference = S.Struct({
  type: boundedText(64),
  id: boundedText(128),
  name: boundedText(256),
  version: S.optional(boundedText(128)),
  position: S.optional(boundedText(256)),
})
const params = S.Record(boundedText(64), boundedText(128)).check(S.isMaxProperties(10))

const request = {
  /** what the sender has on their screen */
  revision: S.Int,
  /** the same for one press of a button however often it arrives */
  key: uuid,
}
export const AttachmentIds = S.Array(uuid).check(S.isMinLength(1), S.isMaxLength(5))
export const Send = S.Struct({
  ...request,
  text: boundedText(65536),
  attachmentIds: S.optional(AttachmentIds),
  /** where they are, by its id, with what its path is filled in with */
  page: S.optional(S.Struct({ id: boundedText(128), params, object: S.optional(reference) })),
  /** what they point at */
  references: S.optional(S.Array(reference).check(S.isMaxLength(10))),
  /** the ability of the entry they came in by; it is opened if they may use it */
  ability: S.optional(boundedText(63)),
})
export type Send = typeof Send.Type

export const Answer = S.Struct({
  ...request,
  answers: S.Array(
    S.Struct({
      callId: boundedText(256),
      option: S.optional(S.Int),
      text: S.optional(boundedText(4000)),
    }),
  ).check(S.isMaxLength(12)),
})
export type Answer = typeof Answer.Type

export const Permit = S.Struct({ messageId: uuid, decision: S.Literals(['allow', 'decline']) })
export type Permit = typeof Permit.Type

export const Decide = S.Struct({
  /** this once, or from now on in this conversation for this object or for all; or not */
  decision: S.Literals(['once', 'object', 'operation', 'decline']),
})

export const Rename = S.Struct({ revision: S.Int, title: trimmedName(100) })
export type Rename = typeof Rename.Type
