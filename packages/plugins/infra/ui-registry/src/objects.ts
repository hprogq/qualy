import { Context, Effect, Layer } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'
import type { Principal } from '@qualy/rbac-contract'
import type { Text } from '@qualy/text'

// The kinds of thing this product has pages about, and what one of them is
// called.
//
// A page declares which parameter of its address names the thing it is about,
// and what it is a part of (`object`, `within`). That is all an address knows.
// Whoever speaks of the thing beside the page, an assistant that is asked
// about "this one" for example, needs its name as well, and what its kind is
// called. The plugin that owns the thing can say both: once, for every page
// and every reader, and only to somebody who may see it. No page hands it on,
// so no page can forget to, and none has to know who asks.

/** who asks, and in which language */
export interface ObjectReader {
  readonly principal: Principal
  readonly locale: SupportedLocale
}

/** what one thing is called now */
export interface ObjectGlance {
  readonly name: string
  /** which version of it its page shows; how that is said is the kind's */
  readonly version?: string | undefined
}

/** A kind of thing, in the words of its own screens. */
export interface ObjectKind {
  /** as pages name it in `object` and `within` */
  readonly type: string
  readonly label: Text
  /** a drawing of the shared icon set, by its name */
  readonly icon: string
  /** how a version is said to a reader; without it none is mentioned */
  readonly version?: (version: string) => Text
  /**
   * One of them is a person. What they are called is for the screen of
   * somebody who may see it, and nothing that hands words on to others takes it.
   */
  readonly person?: true
}

export interface ObjectDeclaration<R = never> extends ObjectKind {
  /**
   * Runs once while the catalog builds, taking what it needs from the running
   * graph. What it gives back answers for one thing and one reader, by the
   * same rule as its page; whatever it refuses with means that there is no
   * name to be had.
   */
  readonly bind: Effect.Effect<
    (id: string, reader: ObjectReader) => Effect.Effect<ObjectGlance | undefined, unknown>,
    never,
    R
  >
}

export const UiObjectDeclarations = ExtensionPoint.make<ObjectDeclaration<unknown>>(
  '@qualy/plugin-ui-registry/objects',
  { phase: 'runtime' },
)

export class UiObjects extends Context.Service<
  UiObjects,
  {
    readonly kinds: ReadonlyMap<string, ObjectKind>
    /** nothing where there is no such thing, or none this reader may see */
    readonly glance: (
      thing: { readonly type: string; readonly id: string },
      reader: ObjectReader,
    ) => Effect.Effect<ObjectGlance | undefined>
  }
>()('@qualy/plugin-ui-registry/UiObjects') {}

/** declares a kind of thing this plugin has pages about */
export const object = <R>(declaration: ObjectDeclaration<R>): PluginFeature =>
  Plugin.contribute(UiObjectDeclarations, declaration)

const TYPE = /^[a-z][a-z0-9.-]{0,62}$/
/** every id in the product is one its database gave; an address may say anything */
const ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

export const compileObjects = <R>(
  contributions: readonly {
    readonly pluginId: string
    readonly value: ObjectDeclaration<R>
  }[],
) =>
  Layer.effect(
    UiObjects,
    Effect.gen(function* () {
      const kinds = new Map<string, ObjectKind>()
      const owners = new Map<string, string>()
      const bound = new Map<string, Effect.Success<ObjectDeclaration['bind']>>()
      for (const { pluginId, value } of contributions) {
        const { bind, ...kind } = value
        const { type } = kind
        if (!TYPE.test(type))
          return yield* Effect.die(new Error(`${pluginId} names a kind of object "${type}"`))
        const previous = owners.get(type)
        if (previous !== undefined)
          return yield* Effect.die(
            new Error(`the object ${type} is declared by both ${previous} and ${pluginId}`),
          )
        owners.set(type, pluginId)
        kinds.set(type, kind)
        bound.set(type, yield* bind)
      }
      return UiObjects.of({
        kinds,
        glance: Effect.fn('Ui.glance')(function* ({ type, id }, reader) {
          const read = bound.get(type)
          if (read === undefined || !ID.test(id)) return undefined
          return yield* read(id, reader).pipe(
            Effect.catch(() => Effect.succeed(undefined)),
            // the name of a thing is worth no page: without it there is none
            Effect.catchDefect((defect) =>
              Effect.logError(`the name of a ${type} could not be read`, defect).pipe(
                Effect.as(undefined),
              ),
            ),
          )
        }),
      })
    }),
  )

/** the registry's interpretation of what plugins declared */
export const objectsProvider = Plugin.provideExtension(UiObjectDeclarations, {
  compile: compileObjects,
})
