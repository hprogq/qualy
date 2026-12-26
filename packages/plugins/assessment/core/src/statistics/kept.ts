import { Context, Effect, Layer } from 'effect'
import { type Contributed, ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'
import type { PersonAsOf, RoundAsOf, RoundMoment } from '../history/types.ts'

// The copies of a round other plugins keep, as its statistics read them. This
// plugin does not know what a copy was made for, and asks its keeper for as
// much of it as a sheet of everybody's points takes (sheet.ts).

/**
 * A complete copy of a round somebody made and keeps, for its statistics to be
 * read of as they are of the round itself: a publication, say. Which copies
 * there are and what each of them says is their keeper's alone; whose figures
 * a reader sees of one is decided here, as it is for the round.
 */
export interface KeptRound {
  readonly id: string
  /** what whoever made it calls it */
  readonly name: string
  /** the moment it is of, and the last change of the round it takes in */
  readonly moment: RoundMoment
  /** changes when the copy is made again, and with nothing else */
  readonly mark: string
}

/** what a copy says of everybody in it, as far as putting them beside one another needs */
export interface KeptAccounts {
  readonly groups: RoundAsOf['groups']
  readonly items: RoundAsOf['items']
  readonly unitTypes: RoundAsOf['unitTypes']
  readonly people: readonly (Pick<PersonAsOf, 'participantId' | 'units'> & {
    /** what each question came to, by its id */
    readonly items: Readonly<Record<string, string>>
  })[]
}

export interface KeptRounds {
  /** the latest first */
  readonly list: (tenantId: string, batchId: string) => Effect.Effect<readonly KeptRound[]>
  /** null for one it does not keep of this round */
  readonly read: (
    tenantId: string,
    batchId: string,
    id: string,
  ) => Effect.Effect<KeptAccounts | null>
}

/** bound once while the catalog builds, over the running services */
export interface KeptRoundsRegistration<R = never> {
  readonly bind: Effect.Effect<KeptRounds, never, R>
}

export const KeptRoundsPoint = ExtensionPoint.make<KeptRoundsRegistration<unknown>>(
  '@qualy/plugin-assessment/kept-rounds',
  { phase: 'runtime' },
)

/** every copy of a round, whichever plugin keeps it */
export class KeptRoundCatalog extends Context.Service<KeptRoundCatalog, KeptRounds>()(
  '@qualy/plugin-assessment/KeptRoundCatalog',
) {}

/** the keepers of one catalog, asked one after another */
export const bindKeptRounds = <R>(
  contributions: readonly Contributed<KeptRoundsRegistration<R>>[],
) =>
  Effect.gen(function* () {
    const keepers = yield* Effect.forEach(contributions, ({ value }) => value.bind)
    return KeptRoundCatalog.of({
      list: (tenantId, batchId) =>
        Effect.map(
          Effect.forEach(keepers, (keeper) => keeper.list(tenantId, batchId)),
          (lists) => lists.flat().toSorted((a, b) => b.moment.at - a.moment.at),
        ),
      read: Effect.fnUntraced(function* (tenantId, batchId, id) {
        for (const keeper of keepers) {
          const found = yield* keeper.read(tenantId, batchId, id)
          if (found !== null) return found
        }
        return null
      }),
    })
  })

export const Kept = {
  /** declares that this plugin keeps copies of rounds */
  rounds: <R>(registration: KeptRoundsRegistration<R>): PluginFeature =>
    Plugin.contribute(KeptRoundsPoint, registration as KeptRoundsRegistration<unknown>),

  provider: Plugin.provideExtension(KeptRoundsPoint, {
    compile: (contributions) => Layer.effect(KeptRoundCatalog, bindKeptRounds(contributions)),
  }),
}
