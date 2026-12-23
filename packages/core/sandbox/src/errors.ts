/**
 * How the sandbox does not answer. A program that fails is not among these:
 * its failure is an answer about the program.
 *
 * They cross the socket and reach the caller as they are. None of them is an
 * HTTP error and none carries anything of what was asked.
 */

import { Schema } from 'effect'

/** everything there is was in use; in a moment it may not be */
export class SandboxBusy extends Schema.TaggedError<SandboxBusy>()('SandboxBusy', {}) {}

/** it did not come back in its time and was stopped */
export class SandboxOverrun extends Schema.TaggedError<SandboxOverrun>()('SandboxOverrun', {}) {}

/** the request itself cannot be taken */
export class SandboxRefused extends Schema.TaggedError<SandboxRefused>()('SandboxRefused', {
  issue: Schema.String,
}) {}

/** what was asked broke, which is a defect in it and not in the request */
export class SandboxBroke extends Schema.TaggedError<SandboxBroke>()('SandboxBroke', {}) {}

/** this installation does not have what was asked for */
export class SandboxLacks extends Schema.TaggedError<SandboxLacks>()('SandboxLacks', {}) {}

export const refusals = [
  SandboxBusy,
  SandboxOverrun,
  SandboxRefused,
  SandboxBroke,
  SandboxLacks,
] as const

export type SandboxRefusal = InstanceType<(typeof refusals)[number]>
