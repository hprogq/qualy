import { Effect, Layer } from 'effect'
import { type KeptAccounts, type KeptRound, KeptRoundCatalog } from '../../src/plugin.ts'
import { bindKeptRounds } from '../../src/statistics/kept.ts'

// Copies of rounds a suite keeps itself, by the round they are of: what
// another plugin would keep, for whatever reads a round's statistics off one.

export interface Copy {
  readonly round: KeptRound
  readonly accounts: KeptAccounts
}

export const copies = new Map<string, readonly Copy[]>()

export const copiesLayer = Layer.effect(
  KeptRoundCatalog,
  bindKeptRounds([
    {
      pluginId: '@qualy/plugin-under-test',
      value: {
        bind: Effect.succeed({
          list: (_tenantId: string, batchId: string) =>
            Effect.succeed((copies.get(batchId) ?? []).map(({ round }) => round)),
          read: (_tenantId: string, batchId: string, id: string) =>
            Effect.succeed(
              copies.get(batchId)?.find(({ round }) => round.id === id)?.accounts ?? null,
            ),
        }),
      },
    },
  ]),
)
