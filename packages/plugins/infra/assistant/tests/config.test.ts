import { Cause, Effect, Exit } from 'effect'
import { describe, expect, it } from 'vitest'
import { AssistantConfig, config } from '../src/server/config.ts'

// What a deployment may say of the assistant, and what holds without a word.

const configured = (manifest: unknown) =>
  Effect.runPromiseExit(
    Effect.flatMap(AssistantConfig, Effect.succeed).pipe(Effect.provide(config(manifest))),
  )

describe('assistant configuration', () => {
  it.each([
    [{}, { steps: 32, budgetMicros: 3_000_000n }],
    [{ turn: {} }, { steps: 32, budgetMicros: 3_000_000n }],
    [{ turn: { steps: 8 } }, { steps: 8, budgetMicros: 3_000_000n }],
    [{ turn: { budget: '0.5' } }, { steps: 32, budgetMicros: 500_000n }],
  ])('reads %o', async (manifest, turn) => {
    const exit = await configured(manifest)
    expect(Exit.isSuccess(exit) && exit.value).toEqual({ turn })
  })

  it.each([
    [{ turn: { steps: 0 } }, 'steps'],
    [{ turn: { steps: 1.5 } }, 'steps'],
    // nothing could ever be asked with it
    [{ turn: { budget: '0' } }, 'budget'],
    [{ turn: { budget: 3 } }, 'budget'],
    [{ turn: { step: 8 } }, 'step'],
    [{ steps: 8 }, 'steps'],
  ])('refuses %o, and names what is wrong', async (manifest, key) => {
    const exit = await configured(manifest)
    expect(Exit.isFailure(exit) && Cause.pretty(exit.cause)).toContain(`"${key}"`)
  })
})
