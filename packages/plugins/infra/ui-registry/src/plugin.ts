import { Layer } from 'effect'
import { type Text } from '@qualy/text'
import {
  definePage,
  reactComponent,
  type BrowserSurface,
  type ClientComponentRef,
  type LayoutContractId,
  type LayoutDeclaration,
  type NamespacedId,
  type PageObject,
  type PagePlace,
  type PageRef,
  type PageViews,
  type SlotDeclaration,
  type UiSurfaces,
  type UiVisibility,
  type CollectionDeclaration,
  type UiCollectionToken,
  type UiSlotToken,
  type UiSlotKey,
} from '@qualy/ui-contract'
import {
  ExtensionPoint,
  Plugin,
  type PluginDescriptor,
  type PluginFeature,
} from '@qualy/plugin-kit'
import { registerSurfaces, uiContributionsLayer, uiLayer } from './server/registry.ts'
import { documentContext } from './document-context.ts'
import { helpTopic } from './help.ts'
import { object } from './objects.ts'

export type { DocumentContextProvider } from './document-context.ts'
export { help, only, type HelpTopic } from './help.ts'
export {
  UiObjectDeclarations,
  type ObjectGlance,
  type ObjectKind,
  type ObjectReader,
} from './objects.ts'

// The shell's face in the descriptor model.
//
// A surface declaration is prepare-phase data: it runs no query and touches
// no service. The component is a ClientComponentRef - renderer, module,
// export - never a React value: importing one would drag the client module
// graph into every process that reads the descriptor, and a function does
// not serialise. The build turns references into real import() edges; the
// manifest projects them to registry keys; client code links by page id.

/** every plugin's surface declarations, in plugin order */
export const UiSurfaceDeclarations = ExtensionPoint.make<UiSurfaces>(
  '@qualy/plugin-ui-registry/surfaces',
  { phase: 'prepare' },
)

/**
 * The browser surfaces one descriptor declares, with what implements each.
 *
 * Read by the browser build, which turns the references into import edges,
 * and by the host, which hashes the identities to check that the release it
 * is about to serve was built from these same surfaces. Two readers, one
 * walk: a second copy of this loop would let the two disagree about what the
 * contract IS, and the disagreement would show up as a deployment that
 * refuses to start for no reason a log could explain.
 *
 * Login drivers are the fourth kind and are not here: they are auth's
 * declaration, and this capability does not read another's.
 */
export const uiSurfacesOf = (
  descriptor: PluginDescriptor,
): {
  surface: BrowserSurface
  component: ClientComponentRef
  slots?: readonly NamespacedId[]
}[] => {
  const found: {
    surface: BrowserSurface
    component: ClientComponentRef
    slots?: readonly NamespacedId[]
  }[] = []
  for (const surfaces of Plugin.contributionsOf(descriptor, UiSurfaceDeclarations)) {
    for (const page of surfaces.pages ?? []) {
      found.push({ surface: { kind: 'page', id: page.page.id }, component: page.component })
    }
    for (const layout of surfaces.layouts ?? []) {
      found.push({
        surface: { kind: 'layout', id: layout.contract },
        component: layout.component,
        ...(layout.slots === undefined ? {} : { slots: layout.slots }),
      })
    }
    for (const slot of surfaces.slots ?? []) {
      found.push({
        surface: { kind: 'slot', slot: slot.key, id: slot.id },
        component: slot.component,
      })
    }
  }
  return found
}

export interface PageOptions {
  readonly id: NamespacedId
  readonly path: string
  readonly component: ClientComponentRef
  readonly layout: LayoutContractId
  readonly visibility: UiVisibility
  /** the one thing it is about, by the parameter that names it */
  readonly object?: PageObject
  /** what it is a part of, by the path parameter that names it */
  readonly within?: PagePlace
  /** the slots it renders, whose items are told of with it */
  readonly slots?: readonly UiSlotToken[]
  /** its parts, where one of them is open at a time and the address says which */
  readonly views?: PageViews
  /** what a browser tab calls it; a page with a menu entry inherits its words */
  readonly title?: Text
  readonly navigation?: {
    readonly label: Text
    readonly icon?: string
    readonly order?: number
    readonly group?: NamespacedId
  }
}

/** the feature and the identity it declared, one value */
export type PageFeature = PluginFeature & { readonly page: PageRef }

export const Ui = {
  /** a React component module; its default export implements it, or the export named */
  react: reactComponent,

  /**
   * One routable screen, whole: identity, framing, visibility, navigation
   * and the client module that implements it - a single declaration in the
   * descriptor, nothing else to keep in step.
   */
  page: (options: PageOptions): PageFeature => {
    const page = definePage({ id: options.id, path: options.path })
    const { object, within, slots, views } = options
    const has = (param: string) => options.path.split('/').includes(`:${param}`)
    if (object && has(object.param) === (object.in === 'query'))
      throw new Error(
        `page ${options.id} is about "${object.param}", which is ${object.in === 'query' ? 'in' : 'not in'} its path`,
      )
    if (within && !has(within.param))
      throw new Error(`page ${options.id} is within "${within.param}", which is not in its path`)
    const feature = Plugin.contribute(UiSurfaceDeclarations, {
      pages: [
        {
          page,
          component: options.component,
          layout: options.layout,
          visibility: options.visibility,
          ...(object === undefined ? {} : { object }),
          ...(within === undefined ? {} : { within }),
          ...(views === undefined ? {} : { views }),
          ...(slots === undefined ? {} : { slots: slots.map(({ key }) => key) }),
          ...(options.title === undefined ? {} : { title: options.title }),
          ...(options.navigation === undefined ? {} : { navigation: options.navigation }),
        },
      ],
    })
    return { ...feature, page }
  },

  /**
   * An implementation of a layout contract, which only a layout plugin
   * ships, with the slots it renders: their items are fetched beside it.
   */
  layout: ({
    slots,
    ...declaration
  }: Omit<LayoutDeclaration, 'slots'> & {
    readonly slots?: readonly UiSlotToken[]
  }): PluginFeature =>
    Plugin.contribute(UiSurfaceDeclarations, {
      layouts: [
        slots === undefined
          ? declaration
          : { ...declaration, slots: slots.map((slot) => slot.key) },
      ],
    }),

  /** a renderer for a named slot */
  slot: (declaration: Omit<SlotDeclaration, 'key'> & { readonly key: UiSlotKey }): PluginFeature =>
    Plugin.contribute(UiSurfaceDeclarations, { slots: [declaration] }),

  /**
   * One item of a collection, typed by the token it names: the token carries
   * the item's schema, and the registry decodes the item against it when
   * this plugin's surfaces are registered.
   */
  collection: <TContribution>(
    token: UiCollectionToken<TContribution, unknown>,
    item: Omit<CollectionDeclaration<NoInfer<TContribution>>, 'collection'>,
  ): PluginFeature =>
    Plugin.contribute(UiSurfaceDeclarations, { collections: [{ ...item, collection: token }] }),

  /** the bulk form, for collections and anything the sugar above does not say */
  surfaces: (surfaces: UiSurfaces): PluginFeature =>
    Plugin.contribute(UiSurfaceDeclarations, surfaces),

  /** something of this plugin's that a whole page reads, delivered with the manifest */
  documentContext,

  /** a kind of thing this plugin has pages about, and what one of them is called */
  object,

  /** how something on this plugin's pages is done, for whoever is asked about it */
  help: helpTopic,

  /**
   * The owner's interpretation: the registry, already populated.
   *
   * The registry service survives - the manifest reads it per request, and
   * duplicate ids still refuse the build - but contributors no longer reach
   * it: the assembler hands their declarations over before any service layer
   * exists, so requiring `Ui` stops being part of declaring a page.
   */
  provider: Plugin.provideExtension(UiSurfaceDeclarations, {
    compile: (contributions) =>
      Layer.mergeAll(
        Layer.empty,
        ...contributions.map((contribution) =>
          registerSurfaces(contribution.value, contribution.pluginId),
        ),
      ).pipe(
        // the registry, and beside it the one view of it a contributor may
        // reach for while its own layer builds
        Layer.provideMerge(uiContributionsLayer.pipe(Layer.provideMerge(uiLayer))),
      ),
  }),
}
