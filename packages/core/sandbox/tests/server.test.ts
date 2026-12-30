import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { op, programOf, wordsOf } from '@qualy/program/testkit'
import { Effect, Result } from 'effect'
import { describe, expect, it, onTestFinished } from 'vitest'
import type { Json } from '../src/module.ts'
import { FRAME_BYTES } from '../src/index.ts'
import { openSandbox } from './support.ts'

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')

/** answers with status 7 and `yes`, unless it is given something that begins with a certain sign */
const program = base64(
  programOf({
    locals: 1,
    run: [
      // `h`: never comes back
      ...op.constant(0x10000),
      ...op.load,
      ...op.constant('h'.charCodeAt(0)),
      ...op.equal,
      ...op.if,
      ...op.loop,
      ...op.br(0),
      ...op.end,
      ...op.end,
      // `x`: stops itself
      ...op.constant(0x10000),
      ...op.load,
      ...op.constant('x'.charCodeAt(0)),
      ...op.equal,
      ...op.if,
      ...op.unreachable,
      ...op.end,
      // `w`: works for a while
      ...op.constant(0x10000),
      ...op.load,
      ...op.constant('w'.charCodeAt(0)),
      ...op.equal,
      ...op.if,
      ...op.loop,
      ...op.localGet(0),
      ...op.constant(1),
      ...op.add,
      ...op.localTee(0),
      ...op.constant(100_000_000),
      ...op.notEqual,
      ...op.brIf(0),
      ...op.end,
      ...op.end,
      ...op.constant(64),
      ...op.globalSet(1),
      ...op.constant(7),
    ],
    data: [{ at: 64, bytes: wordsOf('yes') }],
  }),
)

const YES = { status: 7, text: 'yes', cpuMs: expect.any(Number) as number }

describe('a sandbox', () => {
  it('runs a program for every call, and tells apart what became of each', async () => {
    const { client } = await openSandbox()
    const calls = [['a'], ['x'], ['h'], ['b', 'c'], []]
    const { outcomes, timings } = await Effect.runPromise(
      client.Run({ program, calls, deadlineMs: 300 }),
    )
    expect(outcomes).toEqual([YES, { failed: 'broke' }, { failed: 'overrun' }, YES, YES])
    expect(timings.executeMs).toBeGreaterThan(290)
  })

  it('goes on running programs beside one that hangs', async () => {
    const { client } = await openSandbox()
    const run = (values: string, deadlineMs: number) =>
      client.Run({ program, calls: [[values]], deadlineMs })
    const [hung, ran] = await Effect.runPromise(
      Effect.all([Effect.timed(run('h', 2_000)), Effect.timed(run('a', 2_000))], {
        concurrency: 'unbounded',
      }),
    )
    expect(hung[1].outcomes).toEqual([{ failed: 'overrun' }])
    expect(ran[1].outcomes).toEqual([YES])
  })

  it('says what a call took of a processor', async () => {
    const { client } = await openSandbox()
    const { outcomes, timings } = await Effect.runPromise(
      client.Run({ program, calls: [['a'], ['w']], deadlineMs: 5_000 }),
    )
    const [quick, long] = outcomes.map((outcome) => ('cpuMs' in outcome ? outcome.cpuMs : NaN))
    expect(quick).toBeLessThan(long!)
    expect(long).toBeGreaterThan(5)
    // its own time, which is no longer than the clock's
    expect(long).toBeLessThan(timings.executeMs + 5)
  })

  it('takes nothing for a program that is not one', async () => {
    const { client } = await openSandbox()
    const refused = await Effect.runPromise(
      Effect.flip(
        client.Run({ program: base64(Buffer.from('hello')), calls: [], deadlineMs: 100 }),
      ),
    )
    expect(refused).toMatchObject({ _tag: 'SandboxRefused' })
  })

  it('uses what a plugin brought, and says when it breaks, hangs or is not there', async () => {
    const { client } = await openSandbox()
    // only what hangs is given little time: how fast a machine is says nothing
    // about whether the others answer
    const use = (request: Json, plugin = '@test/plugin', deadlineMs = 10_000) =>
      Effect.runPromise(
        client.Use({ plugin, request, deadlineMs }).pipe(
          Effect.map(({ answer }) => answer),
          Effect.result,
          Effect.map((result) => (Result.isSuccess(result) ? result.success : result.failure._tag)),
        ),
      )
    expect(await use({ some: ['thing', 1, null] })).toEqual({ heard: { some: ['thing', 1, null] } })
    expect(await use('throw')).toBe('SandboxBroke')
    expect(await use('hang', '@test/plugin', 500)).toBe('SandboxOverrun')
    expect(await use('long')).toBe('SandboxRefused')
    expect(await use('hello', '@test/nowhere')).toBe('SandboxLacks')
    // nor has one that brought something else a tool
    expect(await use('hello', '@test/nothing')).toBe('SandboxLacks')
    // and is as good as before, and knows nothing of the server's surroundings
    const known = (await use('look around')) as readonly string[]
    expect(known.filter((name) => ['PATH', 'HOME', 'DATABASE_URL'].includes(name))).toEqual([])
  })

  it('says of itself what it is and what it has', async () => {
    const { client } = await openSandbox({ release: 'v1' })
    const status = () => Effect.runPromise(client.Status())
    await expect.poll(async () => (await status()).plugins['@test/plugin']).toBe('ready')
    expect(await status()).toEqual({
      release: 'v1',
      plugins: { '@test/plugin': 'ready', '@test/nothing': 'none' },
    })
  })

  it('has a socket only while it is up, whatever was left there', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-socket-'))
    onTestFinished(() => fs.rmSync(directory, { recursive: true, force: true }))
    const socketPath = path.join(directory, 'sandbox.sock')
    fs.writeFileSync(socketPath, 'left behind')
    const { close, client } = await openSandbox({ socketPath })
    expect((await Effect.runPromise(client.Status())).release).toBe('test')
    await close()
    expect(fs.existsSync(socketPath)).toBe(false)
  })

  it('answers the others while somebody sends it nonsense', async () => {
    const { client, socketPath } = await openSandbox()
    const send = (bytes: string) =>
      new Promise<void>((resolve) => {
        const socket = net.connect(socketPath, () => socket.end(bytes))
        socket.on('error', () => undefined)
        socket.on('close', () => resolve())
        socket.resume()
      })
    await Promise.all([
      send('not json at all\n'),
      send('{"_tag":"Request"}\n'),
      send(`${'x'.repeat(FRAME_BYTES + 10)}\n`),
      send(`{"_tag":"Request","id":"1","tag":"Run","payload":{"program":1},"headers":[]}\n`),
    ])
    const { outcomes } = await Effect.runPromise(
      client.Run({ program, calls: [['a']], deadlineMs: 1_000 }),
    )
    expect(outcomes).toEqual([YES])
  })
})
