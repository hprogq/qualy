import { Schema as S } from 'effect'
import { HttpApiGroup, HttpApiEndpoint as Endpoint } from 'effect/http-api'
import { Authenticated, Viewer } from '@qualy/auth-contract/session'
import { supportedLocales } from '@qualy/i18n-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  BadRequest,
  boundedText,
  pageOf,
  pageQuery,
  positiveIntParam,
  uuidInput as uuid,
} from '@qualy/api-kit/schema'
import { AssistantFileRefused, AssistantRefused, ConversationFull } from './errors.ts'
import { Again, Answer, Decide, Made, Permit, Rename, Send, Where } from './input.ts'
import { Ability, ChangeStatus, Here, Listed, Summary, View } from './view.ts'

// What a browser asks of the assistant (docs/architecture/assistant.md, 7.1).
//
// A change is spoken of by its number and nothing else: what is to be done was
// fixed when it was submitted, and what a page says about it counts for nothing.

const error = [BadRequest, AccessDenied, AssistantRefused]
const written = [...error, ConversationFull]
const filing = [BadRequest, AccessDenied, AssistantRefused, AssistantFileRefused]
const one = { id: uuid }
const params = S.Struct(one)
const change = S.Struct({ ...one, change: positiveIntParam })
const code = S.Struct({ code: boundedText(63) })
/** what a change has come to, with a turn that may already go on with it */
const settled = S.Struct({
  status: ChangeStatus,
  /** why the one thing that was decided on goes on waiting after all */
  why: S.optional(S.String),
})

export const assistantApi = HttpApiGroup.make('assistant').add(
  Endpoint.get('listAbilities', '/assistant/abilities', {
    success: S.Struct({
      /** whether there is an assistant for them at all */
      visible: S.Boolean,
      /** the ones that can be used now, by their codes */
      open: S.Array(S.String),
      /** the kinds of thing there are, for what a page points at before anything was said */
      kinds: S.Array(S.Struct({ type: S.String, label: S.String, icon: S.String })),
      /** what of the product can go along with a message, by the window it is chosen in */
      materials: S.Array(
        S.Struct({
          id: S.TemplateLiteral([S.String, '/', S.String]),
          icon: S.String,
          label: S.String,
        }),
      ),
      /** what they have allowed, whether or not it can be used now */
      allowed: S.Array(Ability),
    }),
    error,
  }).middleware(Authenticated),
  Endpoint.get('getHere', '/assistant/here', {
    query: Where,
    success: Here,
    error,
  }).middleware(Authenticated),
  Endpoint.delete('withholdAbility', '/assistant/abilities/:code', {
    params: code,
    success: code,
    error,
  }).middleware(Authenticated),
  // a file is uploaded as it is chosen, and sent with a message by its id
  Endpoint.post('prepareFile', '/assistant/uploads', {
    payload: S.Struct({
      filename: boundedText(255),
      size: S.Int.check(S.isGreaterThan(0)),
      mime: S.String.check(S.isMaxLength(127)),
    }),
    success: S.Struct({
      reservationId: uuid,
      attachmentId: uuid,
      expiresAt: S.Number,
      grant: S.Struct({ driver: S.String, payload: S.Unknown }),
    }),
    error: filing,
  }).middleware(Authenticated),
  Endpoint.post('completeFile', '/assistant/uploads/:id', {
    params,
    success: S.Struct({ id: uuid, pages: S.NullOr(S.Int) }),
    error: filing,
  }).middleware(Authenticated),
  Endpoint.get('listConversations', '/assistant/conversations', {
    query: S.Struct({ ...pageQuery, q: S.optional(boundedText(100)) }),
    success: pageOf(Listed),
    error,
  }).middleware(Authenticated),
  Endpoint.post('createConversation', '/assistant/conversations', {
    payload: S.Struct({ carryFrom: S.optional(uuid) }),
    success: params,
    error,
  }).middleware(Authenticated),
  Endpoint.get('getConversation', '/assistant/conversations/:id', {
    params,
    /** the revision they have, for what was said to be left out if it is the same */
    query: S.Struct({ since: S.optional(boundedText(12)) }),
    success: View,
    error,
  }).middleware(Authenticated),
  // A live channel (`words.ts`), declared here for its address alone. Who may
  // hear it is judged once the connection is there, so it refuses nobody before.
  Endpoint.get('followTurn', '/assistant/conversations/:id/words', {
    params,
    /** a connection has no headers to say its language in */
    query: { turn: uuid, locale: S.Literals(supportedLocales) },
  }).middleware(Viewer),
  Endpoint.put('renameConversation', '/assistant/conversations/:id/title', {
    params,
    payload: Rename,
    success: Summary,
    error,
  }).middleware(Authenticated),
  Endpoint.delete('removeConversation', '/assistant/conversations/:id', {
    params,
    success: params,
    error,
  }).middleware(Authenticated),
  Endpoint.post('sendMessage', '/assistant/conversations/:id/messages', {
    params,
    payload: Send,
    success: params,
    error: written,
  }).middleware(Authenticated),
  Endpoint.get('getFile', '/assistant/conversations/:id/messages/:message/files/:file', {
    /** which of the files of that message, from 1 */
    params: S.Struct({ ...one, message: uuid, file: positiveIntParam }),
    success: S.Struct({ name: S.String, text: S.String }),
    error,
  }).middleware(Authenticated),
  Endpoint.post('answerQuestions', '/assistant/conversations/:id/answers', {
    params,
    payload: Answer,
    success: params,
    error: written,
  }).middleware(Authenticated),
  Endpoint.post('retryTurn', '/assistant/conversations/:id/retry', {
    params,
    payload: Again,
    success: params,
    error,
  }).middleware(Authenticated),
  Endpoint.post('cancelTurn', '/assistant/conversations/:id/cancel', {
    params,
    payload: S.Struct({ turnId: uuid }),
    success: params,
    error,
  }).middleware(Authenticated),
  Endpoint.post('permitAbility', '/assistant/conversations/:id/permissions', {
    params,
    payload: Permit,
    success: params,
    error,
  }).middleware(Authenticated),
  Endpoint.get('getChange', '/assistant/conversations/:id/changes/:change', {
    params: change,
    /** which of several things, from 1 */
    query: { line: S.optional(positiveIntParam) },
    /** in the shape its own plugin declared; null for one that has no more to it */
    success: S.Struct({ detail: S.NullOr(S.Json) }),
    error,
  }).middleware(Authenticated),
  Endpoint.post('decideChange', '/assistant/conversations/:id/changes/:change/decision', {
    params: change,
    payload: Decide,
    success: settled,
    error,
  }).middleware(Authenticated),
  Endpoint.post('checkChange', '/assistant/conversations/:id/changes/:change/check', {
    params: change,
    success: settled,
    error,
  }).middleware(Authenticated),
  Endpoint.post('madeChange', '/assistant/conversations/:id/changes/:change/made', {
    params: change,
    payload: Made,
    success: settled,
    error,
  }).middleware(Authenticated),
  Endpoint.delete('revokeGrant', '/assistant/conversations/:id/changes/:change/grant', {
    params: change,
    success: S.Struct({ change: S.Int }),
    error,
  }).middleware(Authenticated),
)
