/**
 * The sandbox itself: one unix socket and the few things that can be asked of
 * it. It runs as a process of its own (`apps/sandbox`), beside a developer's
 * server, and inside a test, always this one way.
 *
 * Everything is up before the socket is: a deployment that finds the socket
 * finds a sandbox that answers, and nobody's request waits for one to warm up.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { NodeSocketServer } from '@effect/platform-node'
import { Effect, Layer } from 'effect'
import { RpcSerialization, RpcServer } from 'effect/rpc'
import { SocketServer } from 'effect/socket'
import {
  SandboxBroke,
  SandboxBusy,
  SandboxLacks,
  SandboxOverrun,
  SandboxRefused,
  type SandboxRefusal,
} from '../errors.ts'
import type { Json, LanguageServer, SandboxModule, ToolProcess } from '../module.ts'
import {
  FRAME_BYTES,
  MESSAGE_BYTES,
  SandboxRpcs,
  type AskRequest,
  type LanguageServerState,
} from '../protocol.ts'
import { logDefect } from './defects.ts'
import { Conversations, type ConversationLimits } from './language/conversations.ts'
import { programWorkers, runCalls } from './programs.ts'
import type { ToolRequest } from './tool-worker.ts'
import { Workers, type JobProblem } from './workers.ts'

export interface SandboxOptions {
  readonly socketPath: string
  /** the plugins that bring something, each with the url of its `./sandbox` */
  readonly modules: ReadonlyMap<string, string>
  /** the release this is of */
  readonly release: string
  readonly conversations?: Partial<ConversationLimits>
}

const toolWorkers = ({ memoryMb = 192, waiting = 8 }: ToolProcess = {}): Workers =>
  new Workers({
    module: new URL('./tool-worker.ts', import.meta.url),
    count: 1,
    waiting,
    // enough for a whole compiler and its library, which are not kept for
    // somebody who may be back tomorrow
    processMb: memoryMb,
    freshAfterMs: 5 * 60_000,
  })

const refusalOf = (caught: unknown): SandboxRefusal => {
  if (caught instanceof Error) {
    logDefect('a request to the sandbox broke', caught)
    return new SandboxBroke()
  }
  const problem = caught as JobProblem
  switch (problem.kind) {
    case 'overrun':
      return new SandboxOverrun()
    case 'refused':
      return new SandboxRefused({ issue: problem.issue })
    case 'busy':
    case 'closed':
      return new SandboxBusy()
    case 'lost':
    case 'broke':
      return new SandboxBroke()
  }
}

/** done, or refused in the words that cross the socket; an answer too long for it is no answer */
const answering = <A>(work: () => Promise<A>): Effect.Effect<A, SandboxRefusal> =>
  Effect.tryPromise({ try: work, catch: refusalOf }).pipe(
    Effect.filterOrFail(
      (answer) => Buffer.byteLength(JSON.stringify(answer)) <= MESSAGE_BYTES,
      () => new SandboxRefused({ issue: 'the answer is too long' }),
    ),
  )

interface Prepared {
  readonly server: LanguageServer
  readonly shared: string
}

/** the language server of each plugin, being made ready before anybody asks for it */
class LanguageServers {
  readonly #ready = new Map<string, Promise<Prepared | null>>()
  readonly #states = new Map<string, LanguageServerState>()

  constructor(modules: ReadonlyMap<string, string>, directory: string) {
    for (const [plugin, url] of modules) {
      this.#states.set(plugin, 'preparing')
      const ready = prepared(url, path.join(directory, `shared-${String(this.#ready.size)}`)).then(
        (made) => {
          this.#states.set(plugin, made === null ? 'none' : 'ready')
          return made
        },
        (error: unknown) => {
          logDefect(`the language server of ${plugin} could not be made ready`, error)
          this.#states.set(plugin, 'failed')
          return null
        },
      )
      this.#ready.set(plugin, ready)
    }
  }

  get states() {
    return Object.fromEntries(this.#states)
  }

  of(plugin: string): Promise<Prepared | null> {
    return this.#ready.get(plugin) ?? Promise.resolve(null)
  }

  /** once none of them is still at it */
  async settled(): Promise<void> {
    await Promise.all(this.#ready.values())
  }
}

const broughtBy = async (url: string): Promise<SandboxModule> =>
  ((await import(url)) as { default: SandboxModule }).default

const prepared = async (url: string, shared: string): Promise<Prepared | null> => {
  const brought = await broughtBy(url)
  const server = await brought.languageServer?.()
  if (server === undefined || server === null) return null
  fs.mkdirSync(shared, { recursive: true })
  await server.prepare?.(shared)
  return { server, shared }
}

const handlersLayer = ({ modules, release, conversations: limits }: SandboxOptions) =>
  SandboxRpcs.toLayer(
    Effect.gen(function* () {
      const workers = (make: () => Workers) =>
        Effect.acquireRelease(
          Effect.promise(async () => {
            const made = make()
            await made.start()
            return made
          }),
          (made) => Effect.promise(() => made.close()),
        )
      const programs = yield* workers(programWorkers)
      const tools = new Map<string, Workers>()
      for (const [plugin, url] of modules) {
        const { tool, toolProcess } = yield* Effect.promise(() => broughtBy(url))
        if (tool) tools.set(plugin, yield* workers(() => toolWorkers(toolProcess)))
      }
      const directory = yield* Effect.acquireRelease(
        // its real name: a language server answers with that one
        Effect.sync(() =>
          fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-sandbox-'))),
        ),
        (made) => Effect.sync(() => fs.rmSync(made, { recursive: true, force: true })),
      )
      const servers = new LanguageServers(modules, directory)
      const conversations = yield* Effect.acquireRelease(
        Effect.sync(() => new Conversations(path.join(directory, 'conversations'), limits)),
        (made) => Effect.promise(() => made.close()),
      )
      // whatever is being made ready writes there: the directory goes after it
      yield* Effect.addFinalizer(() => Effect.promise(() => servers.settled()))

      return {
        Status: () => Effect.sync(() => ({ release, plugins: servers.states })),
        Run: ({ program, calls, deadlineMs }) =>
          answering(() =>
            runCalls(programs, { program: Buffer.from(program, 'base64'), calls }, deadlineMs),
          ),
        Use: ({ plugin, request, deadlineMs }) => {
          const module = modules.get(plugin)
          const tool = tools.get(plugin)
          if (module === undefined || tool === undefined) return Effect.fail(new SandboxLacks())
          return answering(async () => {
            let answer: Json = null
            const job: ToolRequest = { module, request }
            const timings = await tool.run(job, deadlineMs, (part) => (answer = part as Json))
            return { answer, timings }
          })
        },
        Ask: (request: AskRequest) =>
          Effect.promise(() => servers.of(request.plugin)).pipe(
            Effect.flatMap((ready) =>
              ready === null
                ? Effect.fail(new SandboxLacks())
                : answering(() => conversations.ask(request, ready.server, ready.shared)),
            ),
          ),
      }
    }),
  )

/** the file is this process's own: one a crash left behind is in the way, and none is left */
const socketLayer = (socketPath: string) =>
  Layer.effect(
    SocketServer.SocketServer,
    Effect.gen(function* () {
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          fs.mkdirSync(path.dirname(socketPath), { recursive: true })
          fs.rmSync(socketPath, { force: true })
        }),
        () => Effect.sync(() => fs.rmSync(socketPath, { force: true })),
      )
      return yield* NodeSocketServer.make({ path: socketPath })
    }),
  )

export const sandboxServer = (options: SandboxOptions) =>
  // a defect ends its own call and not the connection under all the others
  RpcServer.layer(SandboxRpcs, { disableFatalDefects: true }).pipe(
    Layer.provide(RpcServer.layerProtocolSocketServer),
    Layer.provide(socketLayer(options.socketPath)),
    Layer.provide(RpcSerialization.layerNdjsonWith({ maxBufferSize: FRAME_BYTES })),
    // outermost, so that it is whole before there is a socket
    Layer.provide(handlersLayer(options)),
  )
