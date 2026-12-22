import { Schema as S } from 'effect'
import { HttpApiGroup, HttpApiEndpoint as Endpoint } from 'effect/http-api'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  BadRequest,
  boundedText,
  trimmedName,
  pageQuery,
  pageOf,
  uuidInput as uuid,
} from '@qualy/api-kit/schema'
import { AssistantRefused, ConversationFull, SensitiveInput } from './errors.ts'
const error = [BadRequest, AccessDenied, AssistantRefused, ConversationFull]
const reference = S.Struct({
  type: boundedText(64),
  id: boundedText(128),
  name: boundedText(256),
  version: S.optional(boundedText(128)),
  position: S.optional(boundedText(256)),
})
const stepObject = S.Struct({ type: S.String, name: S.String })
// `stale` is the author's word that their draft has moved on; `expired` a
// change nobody decided on before the ability behind it was closed or changed.
const status = S.Literals(['pending', 'applied', 'declined', 'stale', 'expired', 'auto-applied'])
const objectRef = S.Struct({ id: S.String, type: S.String, version: S.String, name: S.String })
export const capabilityDecision = S.Struct({
  messageId: uuid,
  decision: S.Literals(['allow', 'decline']),
})
export const Capability = S.Struct({
  code: S.String,
  name: S.String,
  purpose: S.String,
  data: S.Array(S.String),
  providers: S.Array(S.Struct({ name: S.String, company: S.String, region: S.String })),
})
export const creationDecision = S.Struct({
  messageId: uuid,
  decision: S.Literals(['create', 'decline']),
})
export const CreationPreview = S.Struct({
  type: S.String,
  name: S.String,
  passed: S.Int,
  failed: S.Int,
})
const pendingCreation = S.Struct({ messageId: uuid, ...CreationPreview.fields })
export const Work = S.Struct({
  goal: S.String,
  sources: S.Array(reference),
  decisions: S.Array(S.Struct({ statement: S.String, evidence: S.String })),
  objects: S.Array(objectRef),
  pending: S.Array(
    S.Struct({
      callId: S.String,
      question: S.String,
      options: S.Array(S.String),
      allowText: S.Boolean,
    }),
  ),
  progress: S.Array(
    S.Struct({
      object: S.optional(objectRef),
      messageId: S.String,
      tool: S.String,
      summary: S.String,
      status: S.NullOr(status),
    }),
  ),
})
export type Work = typeof Work.Type
const request = { revision: S.Int, key: uuid }
export const AttachmentIds = S.Array(uuid).check(S.isMinLength(1), S.isMaxLength(5))
export const Send = S.Struct({
  ...request,
  text: boundedText(65536),
  attachmentIds: S.optional(AttachmentIds),
  /** Older clients send a single file. Do not combine both fields. */
  attachmentId: S.optional(uuid),
  location: S.optional(reference),
  sources: S.optional(S.Array(reference).check(S.isMaxLength(10))),
})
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
export const Rename = S.Struct({ revision: S.Int, title: trimmedName(100) })
const summary = S.Struct({
  id: uuid,
  title: S.String,
  titleSource: S.Literals(['user', 'model', 'fallback']),
  lastActiveAt: S.String,
  revision: S.Int,
})
export const message = S.Struct({
  id: uuid,
  turnId: uuid,
  sequence: S.Int,
  role: S.String,
  parts: S.Json,
  object: S.optional(S.NullOr(stepObject)),
  artifact: S.NullOr(S.Json),
  status: S.NullOr(status),
})
const turn = S.Struct({
  stepLimit: S.Boolean,
  current: S.NullOr(
    S.Struct({
      tool: S.String,
      subject: S.String,
      count: S.Number,
      object: S.optional(S.NullOr(stepObject)),
    }),
  ),
  id: uuid,
  status: S.String,
  errorCode: S.NullOr(S.String),
})
const params = S.Struct({ id: uuid })
const ref = S.Struct({ id: uuid })
export const assistantApi = HttpApiGroup.make('assistant').add(
  Endpoint.get('listCapabilities', '/assistant/capabilities', {
    success: S.Struct({
      visible: S.Boolean,
      capabilities: S.Array(Capability),
      allowed: S.Array(Capability),
    }),
    error,
  }).middleware(Authenticated),
  Endpoint.delete('revokeCapability', '/assistant/capabilities/:code', {
    params: S.Struct({ code: boundedText(63) }),
    success: S.Struct({ code: S.String }),
    error,
  }).middleware(Authenticated),
  Endpoint.post('resolveCapability', '/assistant/conversations/:id/permissions', {
    params,
    payload: capabilityDecision,
    success: ref,
    error,
  }).middleware(Authenticated),
  Endpoint.post('prepareText', '/assistant/uploads', {
    payload: S.Struct({
      filename: boundedText(255),
      size: S.Int.check(S.isBetween({ minimum: 1, maximum: 131072 })),
    }),
    success: S.Struct({
      reservationId: uuid,
      attachmentId: uuid,
      expiresAt: S.Number,
      grant: S.Struct({ driver: S.String, payload: S.Unknown }),
    }),
    error,
  }).middleware(Authenticated),
  Endpoint.post('completeText', '/assistant/uploads/:id', {
    params,
    success: ref,
    error,
  }).middleware(Authenticated),
  Endpoint.get('listConversations', '/assistant/conversations', {
    query: S.Struct(pageQuery),
    success: S.Struct({ ...pageOf(summary).fields, displayName: S.String }),
    error,
  }).middleware(Authenticated),
  Endpoint.post('createConversation', '/assistant/conversations', {
    payload: S.Struct({ carryFrom: S.optional(uuid) }),
    success: ref,
    error,
  }).middleware(Authenticated),
  Endpoint.get('getConversation', '/assistant/conversations/:id', {
    params,
    query: S.Struct({ after: S.optional(boundedText(12)) }),
    success: S.Struct({
      conversation: summary,
      work: S.Struct({
        ...Work.fields,
        pendingCapability: S.optional(
          S.NullOr(S.Struct({ messageId: uuid, ...Capability.fields })),
        ),
        pendingCreation: S.NullOr(pendingCreation),
      }),
      messages: S.Array(message),
      next: S.NullOr(S.Number),
      turn: S.NullOr(turn),
    }),
    error,
  }).middleware(Authenticated),
  Endpoint.put('renameConversation', '/assistant/conversations/:id/title', {
    params,
    payload: Rename,
    success: summary,
    error,
  }).middleware(Authenticated),
  Endpoint.post('sendMessage', '/assistant/conversations/:id/messages', {
    params,
    payload: Send,
    success: ref,
    error: [...error, SensitiveInput],
  }).middleware(Authenticated),
  Endpoint.post('answerQuestions', '/assistant/conversations/:id/answers', {
    params,
    payload: Answer,
    success: ref,
    error: [...error, SensitiveInput],
  }).middleware(Authenticated),
  Endpoint.post('cancelTurn', '/assistant/conversations/:id/cancel', {
    params,
    payload: S.Struct({ turnId: uuid }),
    success: ref,
    error,
  }).middleware(Authenticated),
  Endpoint.post('resolveCreation', '/assistant/conversations/:id/creations', {
    params,
    payload: creationDecision,
    success: ref,
    error,
  }).middleware(Authenticated),
  Endpoint.post('reportProposal', '/assistant/conversations/:id/proposals', {
    params,
    payload: S.Struct({ messageId: uuid, status: S.Literals(['applied', 'declined', 'stale']) }),
    success: ref,
    error,
  }).middleware(Authenticated),
  Endpoint.delete('removeConversation', '/assistant/conversations/:id', {
    params,
    success: ref,
    error,
  }).middleware(Authenticated),
)
