import { Layer } from 'effect'
import { bindingCatalogLayer } from './binding-catalog.ts'
import { candidatesLayer } from './candidates.ts'
import { languageToolsLayer } from './languages.ts'
import { layer as libraryLayer } from './library.ts'
import { runtimeStoreLayer } from './runtime-store.ts'
import { templateLibraryLayer } from './template-library.ts'

/**
 * Everything this plugin does, over the database, the sandbox and the languages
 * formulas are written in.
 *
 * The parts know of each other what their own words say: the runtime half
 * resolves a version without a word from authoring, and the library knows
 * nothing about whom its versions have been offered to. A formula another
 * plugin proposes is tried and kept by the library's own hands.
 */
export const servicesLayer = candidatesLayer.pipe(
  Layer.provideMerge(
    Layer.mergeAll(libraryLayer, runtimeStoreLayer, bindingCatalogLayer, templateLibraryLayer),
  ),
  Layer.provideMerge(languageToolsLayer),
)
