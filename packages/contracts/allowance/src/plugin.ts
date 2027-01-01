import { Context, Effect, Layer } from 'effect'
import { ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'
import type { Text } from '@qualy/text'
import type { Allowance, Held } from './index.ts'

// What institutions use, declared by whoever keeps it.
//
// A plugin that holds somebody to a limit says here what the limit is called,
// what the deployment allows and how much an institution has used. Whoever
// looks after the institutions reads all of them the same way, and never
// learns what a file or a model is.

export interface Meter {
  /** the name its limit is asked for under, or what is only counted goes by */
  readonly code: string
  readonly of: Held
  readonly name: Text
  readonly unit: 'credits' | 'bytes' | 'count'
  /** as its limit is given on a command line, `--ai`; none for what is only counted */
  readonly option?: string
}

/** what there is to know of it here; credits are counted in millionths */
export interface Metered {
  /** what the deployment allows everybody, for what has a limit */
  readonly configured?: Allowance
  /** how much an institution has used, since an instant where its limit is for a time */
  readonly used?: (tenantId: string, since: Date | null) => Effect.Effect<bigint>
}

interface MeterContribution extends Meter {
  /** runs once while the catalog builds, taking what it needs from the running graph */
  readonly bind: Effect.Effect<Metered, never, unknown>
}

export type BoundMeter = Meter & Metered

export const MeterDeclarations = ExtensionPoint.make<MeterContribution>(
  '@qualy/allowance-contract/meters',
  { phase: 'runtime' },
)

/** everything this assembly counts, in the order it was declared */
export class MeterCatalog extends Context.Service<MeterCatalog, readonly BoundMeter[]>()(
  '@qualy/allowance-contract/MeterCatalog',
) {}

const OPTION = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

/** the declarations bound to the running graph; one option names one amount */
export const compileMeters = (
  declarations: readonly { readonly pluginId: string; readonly value: MeterContribution }[],
) =>
  Layer.effect(
    MeterCatalog,
    Effect.gen(function* () {
      const taken = new Map<string, string>()
      const catalog: BoundMeter[] = []
      for (const { pluginId, value } of declarations) {
        const { bind, ...meter } = value
        const refuse = (why: string) => Effect.die(new Error(`${pluginId}: ${why}`))
        const { option } = meter
        if (option !== undefined && !OPTION.test(option))
          return yield* refuse(`"${option}" is no option`)
        const names = [
          `${meter.code} of a ${meter.of}`,
          ...(option === undefined ? [] : [`--${option}`]),
        ]
        for (const name of names) {
          const owner = taken.get(name)
          if (owner !== undefined) return yield* refuse(`${name} is declared by ${owner} already`)
          taken.set(name, pluginId)
        }
        const metered = yield* bind
        if ((option === undefined) !== (metered.configured === undefined))
          return yield* refuse(
            `${meter.code} has an option without a limit, or a limit without one`,
          )
        catalog.push({ ...meter, ...metered })
      }
      return catalog
    }),
  )

export const Metering = {
  /** something an institution uses, and the limit it is held to where there is one */
  meter: <R>(meter: Meter & { readonly bind: Effect.Effect<Metered, never, R> }): PluginFeature =>
    Plugin.contribute(MeterDeclarations, meter),

  /** the owner's interpretation: every meter, ready to be read */
  provider: Plugin.provideExtension(MeterDeclarations, { compile: compileMeters }),
}
