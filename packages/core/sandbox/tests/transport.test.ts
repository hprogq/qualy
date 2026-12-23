import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { NodeSocket } from '@effect/platform-node'
import { Effect, Layer, Logger, References, Schema } from 'effect'
import { Rpc, RpcClient, RpcClientError, RpcGroup, RpcSerialization } from 'effect/rpc'
import { Socket } from 'effect/socket'
import { describe, expect, it, onTestFinished } from 'vitest'
import { logSandboxFailure, sandboxFailureAttributes, sandboxProtocolLayer } from '../src/index.ts'

describe('what is said of a failure on the way', () => {
  it('is why, underneath the general one', () => {
    const quiet = new RpcClientError.RpcClientError({
      reason: new Socket.SocketReadError({ cause: new Error('ping timeout') }),
    })
    expect(sandboxFailureAttributes(quiet)).toEqual({
      'sandbox.failure': 'SocketReadError',
      'sandbox.cause': 'ping-timeout',
    })
  })

  it('is nothing anybody wrote', async () => {
    const logs: unknown[] = []
    const logger = Logger.make((entry) => {
      const annotations = entry.fiber.getRef(References.CurrentLogAnnotations)
      logs.push({ message: entry.message, annotations })
    })
    const absent = new RpcClientError.RpcClientError({
      reason: new Socket.SocketOpenError({
        kind: 'Unknown',
        cause: Object.assign(new Error('private words at /private/place'), {
          code: 'ECONNREFUSED',
        }),
      }),
    })
    await Effect.runPromise(
      logSandboxFailure('use', absent).pipe(Effect.provide(Logger.layer([logger]))),
    )
    expect(logs).toMatchObject([
      {
        annotations: {
          'sandbox.call': 'use',
          'sandbox.failure': 'SocketOpenError',
          'sandbox.cause': 'ECONNREFUSED',
        },
      },
    ])
    expect(JSON.stringify(logs)).not.toContain('private')

    const unreadable = Effect.runSync(
      Effect.flip(Schema.decodeUnknownEffect(Schema.Number)('private')),
    )
    expect(sandboxFailureAttributes(unreadable)).toEqual({ 'sandbox.failure': 'schema-decode' })
    const odd = { reason: { _tag: 'private words', cause: { code: 'private' } } }
    expect(sandboxFailureAttributes(odd)).toEqual({ 'sandbox.failure': 'unknown' })
  })
})

const Probe = RpcGroup.make(Rpc.make('Probe', { success: Schema.String }))

/** answers what it is asked and every ping, but on its first `silent` connections nothing at all */
const peer = async ({ silent }: { readonly silent: number }) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-quiet-'))
  const socketPath = path.join(directory, 'peer.sock')
  const open = new Set<net.Socket>()
  const seen = { connections: 0, pings: 0, requests: 0 }
  const server = net.createServer((socket) => {
    open.add(socket)
    seen.connections += 1
    const isSilent = seen.connections <= silent
    let rest = ''
    socket.on('error', () => undefined)
    socket.on('data', (chunk: Buffer) => {
      const lines = (rest + chunk.toString('utf8')).split('\n')
      rest = lines.pop()!
      for (const line of lines) {
        const { _tag, id } = JSON.parse(line) as { _tag: string; id: string }
        const isPing = _tag === 'Ping'
        seen[isPing ? 'pings' : 'requests'] += 1
        if (isSilent) continue
        const exit = { _tag: 'Success', value: 'ready' }
        const reply = isPing ? { _tag: 'Pong' } : { _tag: 'Exit', requestId: id, exit }
        socket.write(`${JSON.stringify(reply)}\n`)
      }
    })
  })
  await new Promise<void>((resolve) => server.listen(socketPath, resolve))
  onTestFinished(async () => {
    for (const socket of open) socket.destroy()
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(directory, { recursive: true, force: true })
  })
  const connection = sandboxProtocolLayer.pipe(
    Layer.provide(NodeSocket.layerNet({ path: socketPath }).pipe(Layer.orDie)),
    Layer.provide(RpcSerialization.layerNdjson),
  )
  return { seen, connection }
}

// both have to wait for the clock, so they do it together
describe.concurrent('a connection', () => {
  it('is kept while nobody asks anything', async ({ expect }) => {
    const { seen, connection } = await peer({ silent: 0 })
    await Effect.runPromise(
      Effect.gen(function* () {
        const client = yield* RpcClient.make(Probe)
        expect(yield* client.Probe()).toBe('ready')
        yield* Effect.sleep(11_000)
        expect(yield* client.Probe()).toBe('ready')
      }).pipe(Effect.scoped, Effect.provide(connection)),
    )
    expect(seen.connections).toBe(1)
    expect(seen.pings).toBeGreaterThanOrEqual(2)
  }, 20_000)

  it('is given up when the other end has gone quiet, and made again', async ({ expect }) => {
    const { seen, connection } = await peer({ silent: 1 })
    await Effect.runPromise(
      Effect.gen(function* () {
        const client = yield* RpcClient.make(Probe)
        const failure = yield* Effect.flip(client.Probe())
        expect(failure.reason._tag).toBe('SocketReadError')
        yield* Effect.sleep(1_000)
        expect(yield* client.Probe()).toBe('ready')
      }).pipe(Effect.scoped, Effect.provide(connection)),
    )
    // what was lost is not asked again by itself
    expect(seen).toMatchObject({ connections: 2, requests: 2 })
  }, 30_000)
})
