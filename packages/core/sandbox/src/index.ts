/**
 * What the server and the sandbox say to each other.
 *
 * The sandbox is a process of its own that handles what people write: it runs
 * programs, uses the tools plugins bring, and asks language servers. It knows
 * nothing of what any of it is for, and has nothing worth taking: no network,
 * no database, no secret. What it answers is as untrusted as what it is
 * handed. See docs/architecture/sandbox.md.
 */

export {
  SandboxBroke,
  SandboxBusy,
  SandboxLacks,
  SandboxOverrun,
  SandboxRefused,
  type SandboxRefusal,
} from './errors.ts'
export {
  CALLS_PER_RUN,
  FRAME_BYTES,
  MESSAGE_BYTES,
  ProgramOutcome,
  SandboxRpcs,
  SandboxStatus,
  SandboxTimings,
  type RunRequest,
  type AskRequest,
  type UseRequest,
} from './protocol.ts'
export { runningRelease, sandboxSocketPath } from './whereabouts.ts'
export { logSandboxFailure, sandboxFailureAttributes, sandboxProtocolLayer } from './transport.ts'
