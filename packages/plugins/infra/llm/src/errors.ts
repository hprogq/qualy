// What the model gateway can answer instead of an object, as tags a caller can
// act on.
//
// Plain tagged errors rather than wire errors, for the reason storage gives:
// nothing serves the gateway over http. The business plugin that called it
// decides what its own api says, and none of these carry provider text - a
// model's answer can repeat whatever it was sent, and an error is the kind of
// value that ends up in a log.

export type LlmRefusedReason =
  /** the institution has not opened the ability, or has closed it */
  | 'tenant-disabled'
  /** it was opened under terms that no longer describe what this deployment would send */
  | 'needs-confirmation'
  /** what this one step is sent, or to whom, came to the ability since; the rest of it goes on */
  | 'step-unconfirmed'
  /** what the ability says must hold for this data did not, just before it would have been sent */
  | 'no-basis'
  /** no model this deployment may use is configured for the ability */
  | 'unconfigured'
  /** the model that answers for the ability may not receive this kind of data here */
  | 'not-permitted'
  /** this one call would be allowed to cost more than a call may */
  | 'call-budget'
  /** the caller's unit of work has spent what it was given */
  | 'run-budget'
  /** the tenant has spent what it may in the current window */
  | 'tenant-budget'
  /** and this person what one of them may of it */
  | 'person-budget'
  /** every place for a call in this process stayed taken for as long as a call may wait */
  | 'busy'
  /** the prompt carries a file this gateway does not send: its kind, its size or its count */
  | 'input-rejected'

/** the call was not made; nothing was sent and nothing was charged */
export class LlmRefused extends Error {
  readonly _tag = 'LLM_REFUSED'
  readonly reason: LlmRefusedReason
  constructor(input: { reason: LlmRefusedReason }) {
    super(`model call refused: ${input.reason}`)
    this.reason = input.reason
  }
}

/**
 * The model answered, and the answer was not the object asked for.
 *
 * Charged: the provider produced tokens whether or not they parsed. The issue
 * is what the schema decoder said - a path and an expectation - which is what
 * a repair prompt needs and what a log may hold.
 */
export class LlmOutputInvalid extends Error {
  readonly _tag = 'LLM_OUTPUT_INVALID'
  readonly callId: string
  readonly issue: string
  constructor(input: { callId: string; issue: string }) {
    super('model answer did not match the schema')
    this.callId = input.callId
    this.issue = input.issue
  }
}

export type LlmFailureKind =
  /** the provider asked us to slow down; nothing was generated */
  | 'rate-limited'
  /** the provider failed on its side; whether it generated, and billed, first is unknown */
  | 'provider-error'
  /** the provider refused the request itself: credentials, quota, policy or shape */
  | 'rejected'
  /** the connection broke or the call ran out of time; whether it was billed is unknown */
  | 'unreachable'
  /** the model answered and never came to an end: it ran into its limit, or was broken off */
  | 'incomplete'

/**
 * The model answered, and the answer was thrown away: what the call was made
 * under - the institution's setting, or the basis for the data in it - stopped
 * holding while the call was out. It is charged and on record like any other.
 */
export class LlmResultDiscarded extends Error {
  readonly _tag = 'LLM_RESULT_DISCARDED'
  readonly callId: string
  constructor(input: { callId: string }) {
    super('model answer discarded: what it was asked under no longer holds')
    this.callId = input.callId
  }
}

/** no answer came back */
export class LlmProviderFailed extends Error {
  readonly _tag = 'LLM_PROVIDER_FAILED'
  readonly callId: string
  readonly kind: LlmFailureKind
  /** how long the provider asked to be left alone, where it said so */
  readonly retryAfterSeconds: number | undefined
  constructor(input: { callId: string; kind: LlmFailureKind; retryAfterSeconds?: number }) {
    super(`model call failed: ${input.kind}`)
    this.callId = input.callId
    this.kind = input.kind
    this.retryAfterSeconds = input.retryAfterSeconds
  }
}

export type LlmError = LlmRefused | LlmOutputInvalid | LlmProviderFailed | LlmResultDiscarded
