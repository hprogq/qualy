import { Cause, Context, Effect, Exit, Layer } from 'effect'
import { describe, expect, it } from 'vitest'
import { literal } from '@qualy/text'
import { compileMeters, MeterCatalog, type Meter, type Metered } from '../src/plugin.ts'

const room: Metered = { configured: { amount: 10n, period: null } }

class Counter extends Context.Service<Counter, { readonly now: bigint }>()('test/Counter') {}

const rooms: Meter = { code: 'rooms', of: 'tenant', name: literal('Rooms'), unit: 'count' }

const catalogOf = (
  ...declared: (Meter & { bind: Effect.Effect<Metered, never, Counter>; by?: string })[]
) =>
  Effect.runPromiseExit(
    MeterCatalog.pipe(
      Effect.provide(
        compileMeters(
          declared.map(({ by = '@qualy/plugin-rooms', ...value }) => ({ pluginId: by, value })),
        ).pipe(Layer.provide(Layer.succeed(Counter, { now: 3n }))) as Layer.Layer<MeterCatalog>,
      ),
    ),
  )

describe('what institutions use', () => {
  it('binds each meter to the running graph, in the order it was declared', async () => {
    const exit = await catalogOf(
      { ...rooms, option: 'rooms', bind: Effect.succeed(room) },
      {
        ...rooms,
        code: 'guests',
        bind: Effect.map(Counter, ({ now }) => ({ used: () => Effect.succeed(now) })),
      },
    )
    if (!Exit.isSuccess(exit)) throw new Error(Cause.pretty(exit.cause))
    expect(exit.value.map(({ code, option, configured }) => [code, option, configured])).toEqual([
      ['rooms', 'rooms', room.configured],
      ['guests', undefined, undefined],
    ])
    expect(await Effect.runPromise(exit.value[1]!.used!('t', null))).toBe(3n)
  })

  it.each([
    [
      'two limits under one option',
      [
        { ...rooms, option: 'rooms', bind: Effect.succeed(room) },
        { ...rooms, code: 'halls', option: 'rooms', bind: Effect.succeed(room), by: 'other' },
      ],
      'other: --rooms is declared by @qualy/plugin-rooms already',
    ],
    [
      'the same thing counted twice',
      [
        { ...rooms, bind: Effect.succeed({}) },
        { ...rooms, bind: Effect.succeed({}) },
      ],
      'rooms of a tenant is declared',
    ],
    [
      'an option nobody could type',
      [{ ...rooms, option: '-x', bind: Effect.succeed(room) }],
      'no option',
    ],
    [
      'an option without a limit',
      [{ ...rooms, option: 'rooms', bind: Effect.succeed({}) }],
      'without a limit',
    ],
    [
      'a limit nobody can change',
      [{ ...rooms, bind: Effect.succeed(room) }],
      'a limit without one',
    ],
  ])('refuses %s', async (_, declared, why) => {
    const exit = await catalogOf(...declared)
    expect(Exit.isFailure(exit) && Cause.pretty(exit.cause)).toContain(why)
  })
})
