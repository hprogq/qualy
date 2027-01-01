import { Schema as S } from 'effect'
import { boundedText, trimmedName, uuidInput as uuid } from '@qualy/api-kit/schema'

// What a browser may say in a conversation. Of a change it says its number and
// what was decided; what is to be done was fixed when the change was made.

const place = S.Struct({ type: boundedText(64), id: boundedText(128) })
const reference = S.Struct({
  ...place.fields,
  name: boundedText(256),
  version: S.optional(boundedText(128)),
  position: S.optional(boundedText(256)),
  /** what it is kept in */
  within: S.optional(place),
})

/**
 * What the address of a page names, by its parameters. What those things are
 * called is the server's to say, and only to somebody who may see them.
 */
const params = S.Record(boundedText(64), boundedText(128)).check(S.isMaxProperties(10))
/** the page somebody has open, for a question that has no body */
export const Where = S.Struct({
  page: S.optional(boundedText(128)),
  params: S.optional(S.fromJsonString(params)),
})
export type Where = typeof Where.Type
const request = {
  /** what the sender has on their screen */
  revision: S.Int,
  /** the same for one press of a button however often it arrives */
  key: uuid,
}
/** once more what broke off, from where the conversation stands */
export const Again = S.Struct(request)
export type Again = typeof Again.Type

/** as many files as go along with one message */
export const FILES_AT_ONCE = 10
export const AttachmentIds = S.Array(uuid).check(S.isMinLength(1), S.isMaxLength(FILES_AT_ONCE))
export const Send = S.Struct({
  ...request,
  text: boundedText(65536),
  attachmentIds: S.optional(AttachmentIds),
  /** where they are, and whether there is something on it that nobody has saved yet */
  page: S.optional(
    S.Struct({
      id: boundedText(128),
      params,
      /** which of its parts is open, as its address says it */
      view: S.optional(boundedText(128)),
      unsaved: S.optional(S.Boolean),
    }),
  ),
  /** what they point at */
  references: S.optional(S.Array(reference).check(S.isMaxLength(10))),
  /** what of the product goes along, by what it was chosen in; the server reads it */
  materials: S.optional(
    S.Array(
      S.Struct({
        from: S.TemplateLiteral([S.String, '/', S.String]),
        id: boundedText(128),
        within: S.optional(place),
      }),
    ).check(S.isMaxLength(40)),
  ),
  /** the clock they read, by the name of its zone: what "today" is to them */
  zone: S.optional(boundedText(64)),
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
  /** the lines that were taken out of a card about several things, from 1 */
  leaveOut: S.optional(S.Array(S.Int).check(S.isMaxLength(64), S.isUnique())),
  /** or the one line it is about, while the others go on waiting */
  only: S.optional(S.Int),
})

/** which of its lines was made on a page, and as what */
export const Made = S.Struct({ line: S.Int, id: uuid })

export const Rename = S.Struct({ revision: S.Int, title: trimmedName(100) })
export type Rename = typeof Rename.Type
