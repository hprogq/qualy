import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { NodeSocketServer } from '@effect/platform-node'
import { CALLS_PER_RUN, FRAME_BYTES } from '@qualy/sandbox'
import { sandboxServer } from '@qualy/sandbox/server'
import { op, programOf, wordsOf } from '@qualy/program/testkit'
import { Effect, Exit, Layer, Result, Schema, Scope, type Context } from 'effect'
import { Rpc, RpcGroup, RpcSerialization, RpcServer } from 'effect/rpc'
import { SocketServer } from 'effect/socket'
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest'
import { Sandbox, sandboxLayer, type SandboxError } from '../src/service.ts'
import { sandboxTestLayer } from '../src/testkit/index.ts'

const brought = new URL('./brought/plugin.ts', import.meta.url).href
const PLUGIN = '@test/plugin'

const runtimes: { close: () => Promise<void> }[] = []

/** the service, and a way to ask it that keeps a failure as a value */
const opened = async (layer: Layer.Layer<Sandbox>) => {
  const scope = await Effect.runPromise(Scope.make())
  const context: Context.Context<Sandbox> = await Effect.runPromise(
    Layer.buildWithScope(layer, scope),
  )
  const close = () => Effect.runPromise(Scope.close(scope, Exit.void))
  const ask = <A>(work: (sandbox: Sandbox['Service']) => Effect.Effect<A, SandboxError>) =>
    Effect.runPromise(
      Effect.flatMap(Sandbox, work).pipe(
        Effect.result,
        Effect.map((result) => (Result.isSuccess(result) ? result.success : result.failure)),
        Effect.provide(context),
      ),
    )
  runtimes.push({ close })
  return { ask, close }
}
afterAll(() => Promise.all(runtimes.map(({ close }) => close())))

/** says `yes`, whatever it is told; there is room for a long text */
const program = programOf({
  memory: { least: 40, most: 40 },
  run: [...op.constant(64), ...op.globalSet(1), ...op.constant(7)],
  data: [{ at: 64, bytes: wordsOf('yes') }],
})
const YES = { status: 7, text: 'yes', cpuMs: expect.any(Number) as number }

describe('a sandbox that is there', () => {
  let sandbox: Awaited<ReturnType<typeof opened>>
  beforeAll(async () => {
    sandbox = await opened(sandboxTestLayer(new Map([[PLUGIN, brought]])))
  })

  it('answers every call of a program, however many there are', async () => {
    const calls = Array.from({ length: CALLS_PER_RUN * 2 + 3 }, (_, at) => [String(at)])
    const outcomes = await sandbox.ask(({ run }) => run(program, calls))
    expect(outcomes).toEqual(calls.map(() => YES))
    expect(await sandbox.ask(({ run }) => run(program, []))).toEqual([])
  })

  it('sends in several messages what does not fit in one', async () => {
    const long = '长'.repeat(500_000)
    const outcomes = await sandbox.ask(({ run }) =>
      run(
        program,
        Array.from({ length: 6 }, () => [long]),
      ),
    )
    expect(outcomes).toEqual(Array.from({ length: 6 }, () => YES))
  })

  it('refuses what fits in no message, before it closes everybody’s connection', async () => {
    const tooLong = { _tag: 'SandboxRefused', issue: 'the request is too long' }
    // six bytes each once they are written down
    const long = '\u0001'.repeat(FRAME_BYTES / 5)
    expect(await sandbox.ask(({ run }) => run(program, [['a'], [long]]))).toMatchObject(tooLong)
    expect(await sandbox.ask(({ use }) => use(PLUGIN, long))).toMatchObject(tooLong)
    expect(await sandbox.ask(({ use }) => use(PLUGIN, 'hello'))).toEqual({ heard: 'hello' })
  })

  it('ends a tool once it has had the time it was given, and is there for the next', async () => {
    const began = performance.now()
    expect(await sandbox.ask(({ use }) => use(PLUGIN, 'hang', 300))).toMatchObject({
      _tag: 'SandboxOverrun',
    })
    // as long as any tool may take is a great deal longer
    expect(performance.now() - began).toBeLessThan(10_000)
    expect(await sandbox.ask(({ use }) => use(PLUGIN, 'hello', 5_000))).toEqual({ heard: 'hello' })
  })

  it('hands on why it did not answer', async () => {
    expect(await sandbox.ask(({ use }) => use('@test/nowhere', 1))).toMatchObject({
      _tag: 'SandboxLacks',
    })
    expect(await sandbox.ask(({ run }) => run(new Uint8Array([1, 2]), [[]]))).toMatchObject({
      _tag: 'SandboxRefused',
    })
  })
})

describe('a sandbox that is not', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-peers-'))
  afterAll(() => fs.rmSync(directory, { recursive: true, force: true }))
  const UNAVAILABLE = { _tag: 'SandboxUnavailable' }

  /** something that listens where the sandbox should */
  const peer = async (name: string, onConnection: (socket: net.Socket) => void) => {
    const at = path.join(directory, `${name}.sock`)
    const open = new Set<net.Socket>()
    const server = net.createServer((socket) => {
      open.add(socket)
      socket.on('error', () => undefined)
      onConnection(socket)
    })
    await new Promise<void>((resolve) => server.listen(at, resolve))
    onTestFinished(async () => {
      for (const socket of open) socket.destroy()
      await new Promise((resolve) => server.close(resolve))
    })
    return at
  }
  const asked = async (at: string) => {
    const { ask } = await opened(sandboxLayer(at))
    return ask(({ use }) => use(PLUGIN, 'hello'))
  }

  // side by side: each takes as long as nobody answering may take
  it.concurrent.each([
    ['nobody listens', () => Promise.resolve(path.join(directory, 'absent.sock'))],
    ['everybody is shown the door', () => peer('slam', (socket) => socket.destroy())],
    [
      'the answer is noise',
      () =>
        peer('noise', (socket) => socket.on('data', () => socket.write('no json\n{"odd":1}\n'))),
    ],
    [
      'the answer never ends',
      () =>
        peer('flood', (socket) => socket.on('data', () => socket.write('x'.repeat(FRAME_BYTES)))),
    ],
  ])(
    'is an outage when %s',
    async (_, listen) => {
      expect(await asked(await listen())).toMatchObject(UNAVAILABLE)
    },
    60_000,
  )

  it('is an outage when it is of another release and answers something else', async () => {
    const at = path.join(directory, 'other.sock')
    const Other = RpcGroup.make(
      Rpc.make('Use', {
        payload: Schema.Struct({}),
        success: Schema.Struct({ said: Schema.String }),
      }),
    )
    const other = RpcServer.layer(Other, { disableFatalDefects: true }).pipe(
      Layer.provide(Other.toLayer({ Use: () => Effect.succeed({ said: 'hello' }) })),
      Layer.provide(RpcServer.layerProtocolSocketServer),
      Layer.provide(Layer.effect(SocketServer.SocketServer, NodeSocketServer.make({ path: at }))),
      Layer.provide(RpcSerialization.layerNdjson),
    )
    const scope = await Effect.runPromise(Scope.make())
    onTestFinished(() => Effect.runPromise(Scope.close(scope, Exit.void)))
    await Effect.runPromise(Layer.buildWithScope(other, scope))
    expect(await asked(at)).toMatchObject({ ...UNAVAILABLE, reason: 'the answer cannot be read' })
  })

  it('is one for the call it is lost in, and none any more once it is back', async () => {
    const at = path.join(directory, 'back.sock')
    const server = () =>
      sandboxServer({ socketPath: at, modules: new Map([[PLUGIN, brought]]), release: 'test' })
    const start = async () => {
      const scope = await Effect.runPromise(Scope.make())
      await Effect.runPromise(Layer.buildWithScope(server(), scope))
      return () => Effect.runPromise(Scope.close(scope, Exit.void))
    }
    const { ask } = await opened(sandboxLayer(at))
    const stop = await start()
    const lost = ask(({ use }) => use(PLUGIN, 'hang'))
    await new Promise((resolve) => setTimeout(resolve, 300))
    await stop()
    expect(await lost).toMatchObject({
      _tag: expect.stringMatching(/^Sandbox(Unavailable|Broke)$/),
    })
    const stopAgain = await start()
    onTestFinished(stopAgain)
    await expect
      .poll(() => ask(({ use }) => use(PLUGIN, 'hello')), { timeout: 20_000 })
      .toEqual({ heard: 'hello' })
  }, 40_000)
})
