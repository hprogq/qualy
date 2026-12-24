import { Effect, Layer } from 'effect'
import {
  HttpApi,
  HttpApiBuilder,
  HttpApiScalar,
  type HttpApi as HttpApiType,
  type HttpApiGroup,
} from 'effect/http-api'

import { ExtensionPoint, Plugin, type AnyLayer, type PluginFeature } from '@qualy/plugin-kit'
import { QUALY_API_ID, QUALY_API_PREFIX } from './index.ts'
import { handlersIn } from './handlers.ts'
import { Api as BrowserSafeApi } from './local.ts'
import { storableBodies } from './storable-text.ts'
import { validateErrorCodes } from './error-codes.ts'

// The http api's face in the descriptor model.
//
// A group's handler layer is a value, and a value defers: nothing builds
// until the assembler composes it, so a plugin hands over the layer it
// already knows how to type - upstream inference intact - and the phase does
// the rest. `afterServices` is not a preference but what upstream types
// demand: a group's middleware is implemented by other plugins, and that is
// a real requirement of the group layer, so handlers can only close above
// the complete service graph.

export interface ApiGroupContribution {
  readonly group: HttpApiGroup.Constraint
  /** the group's handlers, exactly as HttpApiBuilder.group typed them */
  readonly handlers: AnyLayer
}

/** every plugin's api group with its handler layer, in plugin order */
export const ApiGroups = ExtensionPoint.make<ApiGroupContribution>('@qualy/api-kit/groups', {
  phase: 'afterServices',
})

/**
 * Routes that are not api endpoints and cannot be: the browser shell is a raw
 * handler on the router's wildcard. Same phase as the handlers, for the same
 * reason - a route serves with whatever services exist.
 */
export const RawRoutes = ExtensionPoint.make<AnyLayer>('@qualy/api-kit/routes', {
  phase: 'afterServices',
})

/** what the host decides to expose about the api's own description */
export interface ApiDocumentation {
  /** where the openapi document is served, if anywhere */
  readonly spec?: `/${string}`
  /** where the reference ui is served, if anywhere */
  readonly reference?: `/${string}`
}

/** the layer, rebuilt under its contributor's name for every log it emits */
const ownedBy = (pluginId: string, layer: AnyLayer): AnyLayer =>
  Layer.fromBuild((memoMap, scope) =>
    Effect.annotateLogs(Layer.buildWithMemoMap(layer, memoMap, scope), { source: pluginId }),
  )

export const Api = {
  /**
   * The local api a plugin implements its group against.
   *
   * Defined in `./local.ts` and re-exported here so a plugin's server half
   * keeps one import: the browser reaches for the leaf directly, because
   * this module leads to the reference ui and the whole server surface.
   */
  local: BrowserSafeApi.local,

  /** types the handlers of one of its groups when they are written in several files */
  handlersIn,

  /** declares one group and the handlers behind it */
  group: (group: HttpApiGroup.Constraint, handlers: AnyLayer): PluginFeature =>
    Plugin.contribute(ApiGroups, { group, handlers }),

  /** declares raw routes, registered beside the api on the same router */
  routes: (routes: AnyLayer): PluginFeature => Plugin.contribute(RawRoutes, routes),

  /**
   * The owner's interpretation: the runtime aggregate.
   *
   * The one type erasure of the model lives in this loop - `add` demands the
   * literal group type, which a runtime list cannot carry. It is contained
   * here: every plugin's group, handlers and client keep their own inference,
   * and what the erased aggregate serves is checked by the boot smoke rather
   * than the compiler. The openapi document and the reference ui come from
   * the same value, where the host's exposure decision says so.
   */
  provider: (options?: {
    readonly documentation?: Effect.Effect<ApiDocumentation, unknown>
  }): PluginFeature =>
    Plugin.provideExtension(ApiGroups, {
      compile: (contributions) => {
        validateErrorCodes(
          contributions.map(({ pluginId, value }) => ({ pluginId, group: value.group })),
        )
        // A group identifier claimed twice would resolve to whichever handler
        // layer merged last; upstream's aggregate has no reason to know two
        // plugins were involved, so the refusal happens here, naming both.
        const owners = new Map<string, string>()
        for (const contribution of contributions) {
          const identifier = contribution.value.group.identifier
          const previous = owners.get(identifier)
          if (previous) {
            throw new Error(
              `api group ${identifier} is declared by both ${previous} and ${contribution.pluginId}`,
            )
          }
          owners.set(identifier, contribution.pluginId)
        }
        let api = HttpApi.make(QUALY_API_ID) as unknown as HttpApiType.HttpApi<
          string,
          HttpApiGroup.Constraint
        >
        for (const contribution of contributions) {
          api = api.add(contribution.value.group)
        }
        const runtime = api.prefix(QUALY_API_PREFIX)
        const handlers = Layer.mergeAll(
          Layer.empty,
          // built under the contributor's name, so a handler layer that fails
          // to close names its plugin rather than a fiber id
          ...contributions.map((entry) => ownedBy(entry.pluginId, entry.value.handlers)),
        )
        return Layer.unwrap(
          Effect.map(options?.documentation ?? Effect.succeed<ApiDocumentation>({}), (docs) =>
            Layer.mergeAll(
              HttpApiBuilder.layer(runtime, docs.spec ? { openapiPath: docs.spec } : {}).pipe(
                Layer.provide(handlers),
                // route middleware, so it knows which endpoint a body is for:
                // a JSON body is checked where a payload is decoded, and a
                // door that streams its body is left alone
                Layer.provide(storableBodies(runtime)),
              ),
              docs.reference ? HttpApiScalar.layer(runtime, { path: docs.reference }) : Layer.empty,
            ),
          ),
        )
      },
    }),

  /** the raw-routes interpretation: registration order carries no meaning */
  routesProvider: Plugin.provideExtension(RawRoutes, {
    compile: (contributions) =>
      Layer.mergeAll(
        Layer.empty,
        // same rule as the handlers: a route layer speaks under the plugin
        // that contributed it - the web plugin's vite mount says [web], not
        // the name of whoever compiled the aggregate
        ...contributions.map((entry) => ownedBy(entry.pluginId, entry.value)),
      ),
  }),
}
