/** What both ends read from their environment, each for itself. */

/** where they meet; relative to the working directory while developing */
export const sandboxSocketPath = (): string =>
  process.env.QUALY_SANDBOX_SOCKET ?? '.qualy/run/sandbox.sock'

/** the release the running code is of, as the image and telemetry have it */
export const runningRelease = (): string => process.env.QUALY_VERSION ?? 'development'
