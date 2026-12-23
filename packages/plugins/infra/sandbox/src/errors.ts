import type { SandboxRefusal } from '@qualy/sandbox'
import { Schema } from 'effect'

/**
 * Nobody answered, or not in a way that can be read: an outage. It is said to
 * whoever was waiting; nothing here takes the sandbox's place.
 */
export class SandboxUnavailable extends Schema.TaggedError<SandboxUnavailable>()(
  'SandboxUnavailable',
  { reason: Schema.String },
) {}

export type SandboxError = SandboxRefusal | SandboxUnavailable
