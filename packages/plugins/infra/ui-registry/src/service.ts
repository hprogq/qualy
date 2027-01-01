import { Context, Effect, Scope } from 'effect'
import type { Place } from '@qualy/auth-contract/place'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { Principal } from '@qualy/rbac-contract'
import type {
  CollectionDeclaration,
  HelpText,
  PageObject,
  PagePlace,
  UiVisibility,
} from '@qualy/ui-contract'
import type { UiAuthorizer } from './server/authorizer.ts'

// The UI capability, as a contributor consumes it at RUN TIME.
//
// One method, and the narrowness is the point. Almost every surface is a
// static declaration on a descriptor, compiled before anything is built; this
// is for the few that cannot be, because they depend on a value only the
// running assembly has - a plugin's own configuration deciding whether to
// offer an option at all. Those register while their own layer is built, and
// a Scope carries the removal.
//
// A page, a layout or a slot may NOT be added this way, which is why they are
// not here. A renderer reaches a browser through the descriptor and only
// through it: the collector reads the declarations, writes a loader for each
// and hashes the set into the release's browser contract. One added at run
// time would be named by the server's manifest with no loader in any bundle
// and no place in any contract - a screen the shell resolves to nothing, on a
// release that believes it is intact. The registry behind this can still do
// it, because boot-time registration of what the descriptors declared is how
// anything gets registered at all; what changed is that the ability is no
// longer published.
//
// A collection item carries no renderer. It is data the layout already knows
// how to draw, which is why it is the one contribution a running assembly can
// safely make.

export class UiContributions extends Context.Service<
  UiContributions,
  {
    /** an item in a collection the layout renders, for a surface a value decides */
    readonly contribute: (
      declaration: CollectionDeclaration,
      owner?: string,
    ) => Effect.Effect<void, never, Scope.Scope>
    /**
     * Shows what stands under a permission to whoever this lets in without it:
     * for something an institution may open to everybody, whatever their roles.
     * It is asked once for a manifest, and only of somebody no role gives it to.
     */
    readonly admit: (
      permission: string,
      lets: (principal: Principal) => Effect.Effect<boolean>,
    ) => Effect.Effect<void, never, Scope.Scope>
  }
>()('@qualy/plugin-ui-registry/UiContributions') {}

// What one reader is shown, read rather than added to: the same projection
// the browser is given, for a plugin that has to speak of pages to somebody
// and must not name one that person does not have.

export interface ManifestLayout {
  readonly contract: string
}

export interface ManifestPage {
  readonly id: string
  readonly path: string
  readonly layout: string
  /** the one thing it is about, by the parameter that names it */
  readonly object?: PageObject
  /** what it is a part of, by the path parameter that names it */
  readonly within?: PagePlace
  /** the word of its query that says which of its parts is open */
  readonly view?: string
  /** what a tab should call it, in the reader's language */
  readonly title?: string
}

export interface Manifest {
  /** whether a live session was recognised, and nothing about what it may see */
  readonly viewer: 'anonymous' | 'authenticated'
  /** where the address leads, when that is not into an institution */
  readonly elsewhere?:
    | { readonly kind: 'entrance' }
    | { readonly kind: 'nowhere'; readonly entrance?: string }
  /** the same for one person in every session, different for two; absent for nobody */
  readonly identity?: string
  readonly layouts: readonly ManifestLayout[]
  readonly pages: readonly ManifestPage[]
  readonly collections: Readonly<Record<string, readonly unknown[]>>
  readonly slots: Readonly<Record<string, readonly { id: string; order: number }[]>>
}

export class UiManifest extends Context.Service<
  UiManifest,
  {
    readonly build: (
      principal: Principal | undefined,
      locale: SupportedLocale,
      /** where the address leads; into their institution, when it is not said */
      place?: Place,
    ) => Effect.Effect<Manifest, never, UiAuthorizer>
    /** what the part of a page is called that its address asks for, where it has such parts */
    readonly viewOf: (
      page: string,
      asked: string | undefined,
      locale: SupportedLocale,
    ) => Effect.Effect<string | undefined>
    /**
     * What somebody has to have to be shown a page, for a neighbour that says
     * why they are not; it is for the server and goes on no wire.
     */
    readonly gateOf: (page: string) => Effect.Effect<UiVisibility | undefined>
    /** what other plugins have put on a page for this reader, as each says what it is for */
    readonly parts: (
      principal: Principal,
      page: string,
    ) => Effect.Effect<readonly HelpText[], never, UiAuthorizer>
  }
>()('@qualy/plugin-ui-registry/UiManifest') {}
