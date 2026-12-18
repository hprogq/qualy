import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { isPluginDescriptor, Plugin, type PluginDescriptor } from '@qualy/plugin-kit'
import { BrowserModules } from '@qualy/plugin-kit/browser'
import { uiSurfacesOf } from '@qualy/plugin-ui-registry/plugin'
import { loginSurfacesOf } from '@qualy/auth-contract/plugin'
import { surfaceLabel, type BrowserSurface, type ClientComponentRef } from '@qualy/ui-contract'
import { currentResolution, readEntries, resolvePluginExport } from '@qualy/assembly/host'
import { manifestPath } from './manifest.ts'

// The browser's plugin aggregate, as a module SOURCE rather than a file.
//
// What the descriptors declare is a binding: this page id, this layout
// contract, this item under this slot, this login driver type - and the
// module that renders it. The browser is given the left-hand side and the
// build keeps the right, so the aggregate is four tables of loaders keyed by
// surface, and a manifest that names a page can be resolved without anyone
// being told which package holds it.
//
// Every surface is claimed exactly once, here. The server registry refuses
// two claims too, but a build that let the second import overwrite the first
// would have shipped the wrong renderer before any server started - and the
// browser tests never start one.
//
// Where a plugin's modules come from is the ASSEMBLY's answer, not a
// dependency of the composition root. The collector resolves each package
// through the host resolver, from the workspace the manifest names, and
// writes relative imports into the aggregate - so apps/web never had to
// name a plugin for one to be built, and the check that made it name them
// only ever enforced a second list of the same facts.
//
// The registry follows the ACTIVE set, and the aggregate has no other mode:
// a disabled plugin's modules never enter the graph, in development or in a
// release, so nothing of it reaches a browser. `all` stays on the collector
// itself because tooling genuinely asks the other question - which module
// WOULD have implemented a surface nobody built - and answering it by
// guessing is what the chunk sentinel stopped doing.
//

/** one public surface and the module this build resolved behind it */
export interface SurfaceBinding {
  readonly surface: BrowserSurface
  /** the module as its plugin declared it, relative to the plugin's src/ */
  readonly module: string
  readonly export: string
  /** the module on disk, absolute */
  readonly file: string
  /** for a layout, the slots it renders, by key */
  readonly slots?: readonly string[]
}

export interface WebPluginEntry {
  name: string
  /** what this plugin puts on screen, by the address the browser uses */
  surfaces: SurfaceBinding[]
  /** the modules whose default export is this plugin's browser half, absolute */
  browserModules: string[]
}

// every surface one descriptor declares, with the reference that implements
// it - each kind from the capability that owns it, so the host computing the
// same contract at boot reads the same two walks rather than a second copy
const declaredSurfaces = (
  descriptor: PluginDescriptor,
): { surface: BrowserSurface; ref: ClientComponentRef; slots?: readonly string[] }[] => [
  ...uiSurfacesOf(descriptor).map((entry) => ({
    surface: entry.surface,
    ref: entry.component,
    ...(entry.slots === undefined ? {} : { slots: entry.slots }),
  })),
  ...loginSurfacesOf(descriptor).map((entry) => ({ surface: entry.surface, ref: entry.component })),
]

export async function collectWebPlugins(
  options: { all?: boolean; ymlPath?: string } = {},
): Promise<WebPluginEntry[]> {
  const manifest = manifestPath(options.ymlPath)
  const resolution = await currentResolution(manifest)
  const found: WebPluginEntry[] = []
  const claimedSurfaces = new Map<string, string>()
  const claim = (registry: Map<string, string>, key: string, owner: string, what: string) => {
    const existing = registry.get(key)
    if (existing) throw new Error(`${what} conflict: ${key} claimed by ${existing} and ${owner}`)
    registry.set(key, owner)
  }

  for (const entry of await readEntries({ manifestPath: manifest, all: options.all ?? false })) {
    // A plugin is a package whose default export is a descriptor calling
    // itself by that package's name, which resolution has already checked and
    // refused loudly where it was not. The scope it is published under says
    // nothing: `@qualy/plugin-*` is this repository's naming convention, and
    // reading it as the definition made a third-party plugin silently invisible
    // to the browser build - installed, resolved, selected, and then skipped
    // here without a word.
    const descriptor = resolution.descriptors.get(entry.name)
    if (!isPluginDescriptor(descriptor)) {
      throw new Error(`${entry.name} is selected but is not a plugin descriptor`)
    }
    // Through the package's own exports, never through a guess at its
    // layout: a workspace plugin answers with a source file and a published
    // one with whatever it ships, and neither has to be this repository.
    const moduleOf = (subpath: string) => resolvePluginExport(entry.name, subpath, manifest)

    const surfaces: SurfaceBinding[] = []
    for (const { surface, ref, slots } of declaredSurfaces(descriptor)) {
      const file = moduleOf(ref.module)
      claim(claimedSurfaces, surfaceLabel(surface), entry.name, 'surface')
      surfaces.push({
        surface,
        module: ref.module,
        export: ref.export,
        file,
        ...(slots === undefined ? {} : { slots }),
      })
    }

    const browserModules: string[] = []
    for (const declared of Plugin.contributionsOf(descriptor, BrowserModules)) {
      browserModules.push(moduleOf(declared.module))
    }

    if (surfaces.length > 0 || browserModules.length > 0) {
      found.push({
        name: entry.name,
        surfaces,
        browserModules,
      })
    }
  }
  return found
}

// Import specifiers in the generated modules are RELATIVE to the directory
// the module is written into. An absolute filesystem path reads as a
// root-relative URL to vite, so neither the dependency scanner nor the dev
// server follows it; a relative path is one both agree on.
const specifier = (file: string, fromDir: string | undefined): string => {
  if (fromDir === undefined) return pathToFileURL(file).pathname
  const relative = path.relative(fromDir, file).split(path.sep).join('/')
  return relative.startsWith('.') ? relative : `./${relative}`
}

/**
 * A loader entry: one surface's address, and the import edge behind it.
 *
 * The registry hands a loader to `React.lazy`, which reads `default`. A
 * surface served by another export of its module gets that export under the
 * name lazy reads, looked up as a string literal so no declared name is ever
 * spliced into the generated code as source; several surfaces naming one module share its import, so
 * the bundler sees one dynamic entry where it saw one per surface.
 */
const loader = (
  key: string,
  binding: { readonly export: string },
  target: string,
  indent = '  ',
) => {
  const load = `import(${JSON.stringify(target)})`
  return binding.export === 'default'
    ? `${indent}${JSON.stringify(key)}: () => ${load},`
    : `${indent}${JSON.stringify(key)}: () => ${load}.then((module) => ({ default: module[${JSON.stringify(binding.export)}] })),`
}

/**
 * The surface tables: four tables of loaders, keyed by surface, and the
 * slots each layout renders.
 *
 * Four rather than one, because the four address spaces are different - a
 * page id, a layout contract, a slot and the item under it, a login driver
 * type - and a single table would have to invent a prefix to keep them
 * apart. The values are the only place a module path appears in what the
 * browser runs, and they are erased by the bundler into chunk urls.
 */
const surfaceTables = (
  entries: readonly WebPluginEntry[],
  targetOf: (entry: WebPluginEntry, binding: SurfaceBinding) => string,
) => {
  const pageEntries: string[] = []
  const layoutEntries: string[] = []
  const layoutSlotEntries: string[] = []
  const slotEntries = new Map<string, string[]>()
  const loginEntries: string[] = []
  for (const entry of entries) {
    for (const binding of entry.surfaces) {
      // a real dynamic import per module: the edge Vite splits chunks on
      const { surface } = binding
      const target = targetOf(entry, binding)
      if (surface.kind === 'page') pageEntries.push(loader(surface.id, binding, target))
      else if (surface.kind === 'layout') {
        layoutEntries.push(loader(surface.id, binding, target))
        if (binding.slots?.length)
          layoutSlotEntries.push(
            `  ${JSON.stringify(surface.id)}: ${JSON.stringify(binding.slots)},`,
          )
      } else if (surface.kind === 'login') {
        loginEntries.push(loader(surface.id, binding, target))
      } else {
        const items = slotEntries.get(surface.slot) ?? []
        items.push(loader(surface.id, binding, target, '    '))
        slotEntries.set(surface.slot, items)
      }
    }
  }
  const slotTable = [...slotEntries].flatMap(([key, items]) => [
    `  ${JSON.stringify(key)}: {`,
    ...items,
    '  },',
  ])
  return [
    'export const pageComponents = {',
    ...pageEntries,
    '}',
    '',
    'export const layoutComponents = {',
    ...layoutEntries,
    '}',
    '',
    // data, not loaders: which slots each layout renders, so the runtime can
    // start their items while it fetches the layout
    'export const layoutSlots = {',
    ...layoutSlotEntries,
    '}',
    '',
    'export const slotComponents = {',
    ...slotTable,
    '}',
    '',
    'export const loginComponents = {',
    ...loginEntries,
    '}',
    '',
  ]
}

/** every plugin's browser half, imported as a value with a lifecycle */
const browserPluginList = (entries: readonly WebPluginEntry[], fromDir: string | undefined) => {
  const imports: string[] = []
  const list: string[] = []
  for (const entry of entries) {
    for (const module of entry.browserModules) {
      // a value with a lifecycle, not an import for its side effect: the
      // host decides when it sets up, when it starts and when it stops
      const name = `browser${String(list.length)}`
      imports.push(`import ${name} from ${JSON.stringify(specifier(module, fromDir))}`)
      list.push(`  ${name},`)
    }
  }
  return { imports, body: ['export const browserPlugins = [', ...list, ']', ''] }
}

/**
 * The browser's aggregate: the surface tables and the browser halves, for a
 * page that resolves its own surfaces.
 */
export async function buildPluginModuleSource(
  options: { ymlPath?: string; fromDir?: string } = {},
): Promise<string> {
  const entries = await collectWebPlugins(options)
  const browser = browserPluginList(entries, options.fromDir)
  return [
    ...browser.imports,
    '',
    ...surfaceTables(entries, (_entry, binding) => specifier(binding.file, options.fromDir)),
    ...browser.body,
  ].join('\n')
}

/**
 * The same collection, split by where it runs (docs/adr/0012-rsc-data-mode.md).
 *
 * The surface tables go to the server component environment only, which
 * resolves a request's surfaces and hands the browser references to the few
 * it needs; the browser halves go to the browser only. One collection, so
 * the two can never disagree about which plugins are in the product.
 */
export async function buildEnvironmentModuleSources(
  options: { ymlPath?: string; fromDir?: string } = {},
): Promise<{ readonly surfaces: string; readonly browserPlugins: string }> {
  const entries = await collectWebPlugins(options)
  const browser = browserPluginList(entries, options.fromDir)
  return {
    // By the plugin's own export subpath, resolved where the table is
    // built: a plugin may answer a subpath with one module for the server and
    // another for the page, as packages do with export conditions, and only
    // the environment importing it knows which one it is asking for.
    surfaces: surfaceTables(
      entries,
      (entry, binding) => `${entry.name}${binding.module.replace(/^\./, '')}`,
    ).join('\n'),
    browserPlugins: [...browser.imports, '', ...browser.body].join('\n'),
  }
}

/**
 * The private map from a public surface to the module behind it.
 *
 * Surface addressing takes the implementation off the wire; it must not take
 * it out of existence, or a `surface-missing` report and a question about
 * which chunk a page landed in become unanswerable. So the build writes the
 * answer down beside its output, under the same rule as a source map:
 * archived with the build, never installed into a release, never served.
 */
/**
 * @param chunkOf where a module ended up, when a build is asking
 */
export async function buildSurfaceMapSource(
  options: { ymlPath?: string; chunkOf?: (file: string) => string | undefined } = {},
): Promise<string> {
  const map: Record<string, { owner: string; module: string; export: string; chunk?: string }> = {}
  for (const entry of await collectWebPlugins(options)) {
    for (const binding of entry.surfaces) {
      const chunk = options.chunkOf?.(binding.file)
      map[surfaceLabel(binding.surface)] = {
        owner: entry.name,
        module: binding.module,
        export: binding.export,
        // Which output file carries it, recorded where the answer exists.
        // The tree-shaking sentinel used to derive it from the file name,
        // which only worked while a chunk was named after its module - and
        // naming a public file after a source file is the disclosure this
        // build stopped making. The bundler knows; it writes it down.
        ...(chunk === undefined ? {} : { chunk }),
      }
    }
  }
  return `${JSON.stringify(map, null, 2)}\n`
}

/**
 * The same modules as static imports, for the dependency scanner only.
 *
 * The aggregate reaches components through dynamic imports so vite can split
 * chunks on them - but the cold-start dependency scanner does not follow a
 * dynamic import to an absolute path, so any third-party package reached only
 * through a component was discovered mid-run, and the re-optimize reload tore
 * down every mounted test. This module is never executed; it exists so the
 * scanner sees the whole component tree before anything runs.
 */
export async function buildPluginScanSource(
  options: { ymlPath?: string; fromDir?: string } = {},
): Promise<string> {
  const modules = new Set<string>()
  for (const entry of await collectWebPlugins(options)) {
    for (const binding of entry.surfaces) modules.add(specifier(binding.file, options.fromDir))
    for (const module of entry.browserModules) modules.add(specifier(module, options.fromDir))
  }
  return [...modules].map((file) => `import ${JSON.stringify(file)}`).join('\n') + '\n'
}
