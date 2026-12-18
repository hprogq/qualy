import { Plugin, type PluginDescriptor } from '@qualy/plugin-kit'
import { BrowserModules } from '@qualy/plugin-kit/browser'
import { uiSurfacesOf } from '@qualy/plugin-ui-registry/plugin'
import { loginSurfacesOf } from '@qualy/auth-contract/plugin'
import type { BrowserSurface, ClientComponentRef } from '@qualy/ui-contract'

// What the browser build reads out of the descriptors, and nothing else.
//
// The generated modules - the surface tables, the layouts' slots, the
// plugins' browser halves - are a function of exactly this: every surface
// with the reference that implements it, and every browser module. The
// collector turns it into import edges; a development session compares it
// across a reload to know whether the dev server's generated modules are
// still the ones these descriptors would produce, so a descriptor edit that
// touches none of it replaces the backend alone. One walk for both, so the
// two cannot disagree about what the build depends on.
//
// It imports no vite: a server process computes it from the descriptors it
// has already loaded.

export interface DeclaredSurface {
  readonly surface: BrowserSurface
  readonly ref: ClientComponentRef
  readonly slots?: readonly string[]
}

// each kind from the capability that owns it, so the host computing the
// release's contract at boot reads the same two walks rather than a copy
export const declaredSurfaces = (descriptor: PluginDescriptor): DeclaredSurface[] => [
  ...uiSurfacesOf(descriptor).map((entry) => ({
    surface: entry.surface,
    ref: entry.component,
    ...(entry.slots === undefined ? {} : { slots: entry.slots }),
  })),
  ...loginSurfacesOf(descriptor).map((entry) => ({ surface: entry.surface, ref: entry.component })),
]

/** the package export subpaths whose default export is a plugin's browser half */
export const declaredBrowserModules = (descriptor: PluginDescriptor): string[] =>
  Plugin.contributionsOf(descriptor, BrowserModules).map((declared) => declared.module)

/** everything the browser build derives from these descriptors, in their order */
export const browserBuildInputsOf = (descriptors: readonly PluginDescriptor[]) =>
  descriptors.map((descriptor) => ({
    plugin: descriptor.id,
    surfaces: declaredSurfaces(descriptor),
    browserModules: declaredBrowserModules(descriptor),
  }))
