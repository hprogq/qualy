import fs from 'node:fs'
import path from 'node:path'
import { isPluginDescriptor, Plugin, type PluginDescriptor } from '@qualy/plugin-kit'
import { UiSurfaceDeclarations } from '@qualy/plugin-ui-registry/plugin'
import {
  currentResolution,
  resolvePackageDir,
  resolvePluginExport,
  resolvePluginModuleUrl,
} from '@qualy/assembly/host'
import { createFileSystemLayer } from 'typescript/fs'
import { API } from 'typescript/sync'
import { manifestPath } from '../lib/manifest.ts'

// Ui.react("./client/X.tsx") is a string, and TypeScript resolves modules
// only at real import sites - so on its own, a typo'd path or a module whose
// default export is not a component would surface at boot, or worse, when a
// user opens the page. This check runs inside `pnpm typecheck`: for every
// component reference on every active descriptor it adds an assertion to the
// plugin's own client program - the client tsconfig, with DOM and jsx, covers
// it - and asks the compiler about those alone. The file they stand in is
// only ever in the compiler's memory.
//
// Pages assert `ComponentType<{}>`: the shell mounts them with no props, so
// a page component with required props is a page nobody can render. Layouts,
// slots and login methods receive props from their contracts and assert only
// that the export is a component at all. The export is the default one unless
// the reference names another.

const ASSERTION_FILE = '__qualy-component-check__.tsx'

export interface Reference {
  pluginId: string
  kind: 'page' | 'component'
  module: string
  export: string
}

const collectReferences = (pluginId: string, descriptor: PluginDescriptor): Reference[] => {
  const refs: Reference[] = []
  for (const surfaces of Plugin.contributionsOf(descriptor, UiSurfaceDeclarations)) {
    for (const page of surfaces.pages ?? []) {
      refs.push({ pluginId, kind: 'page', ...page.component })
    }
    for (const layout of surfaces.layouts ?? []) {
      refs.push({ pluginId, kind: 'component', ...layout.component })
    }
    for (const slot of surfaces.slots ?? []) {
      refs.push({ pluginId, kind: 'component', ...slot.component })
    }
  }
  return refs
}

const collectDriverReferences = async (
  pluginId: string,
  descriptor: PluginDescriptor,
): Promise<Reference[]> => {
  const { LoginDriverDeclarations } = (await import(
    resolvePluginModuleUrl('@qualy/auth-contract/plugin', manifestPath())
  )) as typeof import('../../packages/contracts/auth/src/plugin.ts')
  return Plugin.contributionsOf(descriptor, LoginDriverDeclarations).flatMap((driver) =>
    driver.presentation.mode === 'component'
      ? [{ pluginId, kind: 'component' as const, ...driver.presentation.component }]
      : [],
  )
}

/** what the compiler is asked about one plugin: its client program, and the file added to it */
interface Assertions {
  readonly project: string
  readonly file: string
  readonly source: string
  /** the reference a line of the source checks */
  readonly checks: ReadonlyMap<number, Reference>
}

/** the assertions over one plugin's references, and what is wrong before anything is compiled */
function assertionsOf(
  packageDir: string,
  references: readonly Reference[],
): { readonly failures: readonly string[]; readonly assertions?: Assertions } {
  const failures: string[] = []
  const checkable: (Reference & { file: string })[] = []
  for (const reference of references) {
    // an export subpath of the plugin's own package, resolved the way the
    // build resolves it - the package decides whether that name stands for a
    // .tsx under src/ or a .js under dist/, and this check may not guess
    let file: string
    try {
      file = resolvePluginExport(reference.pluginId, reference.module, manifestPath())
    } catch (error) {
      failures.push(`${reference.pluginId}: ${(error as Error).message}`)
      continue
    }
    if (!file.startsWith(packageDir + path.sep)) {
      failures.push(`${reference.pluginId}: ${reference.module} escapes its package`)
      continue
    }
    checkable.push({ ...reference, file })
  }
  if (checkable.length === 0) return { failures }

  const clientDir = path.join(packageDir, 'src/client')
  const project = path.join(clientDir, 'tsconfig.json')
  if (!fs.existsSync(project)) {
    failures.push(
      `${checkable[0]!.pluginId}: declares client components but has no src/client/tsconfig.json`,
    )
    return { failures }
  }

  const lines = ["import type { ComponentType } from 'react'"]
  const checks = new Map<number, Reference>()
  for (const [index, reference] of checkable.entries()) {
    const specifier = `./${path.relative(clientDir, reference.file).split(path.sep).join('/')}`
    const imported =
      reference.export === 'default'
        ? `component${index}`
        : `{ ${reference.export} as component${index} }`
    // a page mounts with no props
    const props = reference.kind === 'page' ? '{}' : 'never'
    for (const line of [
      `import ${imported} from '${specifier}'`,
      `const check${index}: ComponentType<${props}> = component${index}`,
      `void check${index}`,
    ]) {
      checks.set(lines.length, reference)
      lines.push(line)
    }
  }
  return {
    failures,
    assertions: {
      project,
      file: path.join(clientDir, ASSERTION_FILE),
      source: lines.join('\n'),
      checks,
    },
  }
}

/**
 * What the compiler says of the assertions, each file read as part of its
 * plugin's own client program. The projects' own errors are for their own
 * typecheck to report, so only these files are asked about.
 */
function compile(asked: readonly Assertions[]): string[] {
  const api = new API({ cwd: process.cwd() })
  try {
    const snapshot = api.createSnapshot({
      fileSystem: createFileSystemLayer(asked.map(({ file, source }) => [file, source])),
      openProjects: asked.map(({ project }) => project),
    })
    return asked.flatMap(({ project, file, checks }) => {
      const program = snapshot.getConfiguredProject(project)?.program
      // a program without the file has said nothing about the references
      if (program?.getSourceFile(file) === undefined) {
        return [`${project} does not cover its own directory, so its components went unchecked`]
      }
      return [
        ...program.getSyntacticDiagnostics(file),
        ...program.getSemanticDiagnostics(file),
      ].map(({ startPosition, text }) => {
        const reference = checks.get(startPosition?.line ?? -1)
        return reference === undefined
          ? `component check: ${text}`
          : `${reference.pluginId}: ${reference.module} (${reference.kind}) - ${text}`
      })
    })
  } finally {
    api.close()
  }
}

/** what is wrong with these references, each asked of its own plugin's client program */
export function checkReferences(references: readonly Reference[]): string[] {
  const byPlugin = new Map<string, Reference[]>()
  for (const reference of references) {
    const others = byPlugin.get(reference.pluginId)
    if (others === undefined) byPlugin.set(reference.pluginId, [reference])
    else others.push(reference)
  }
  const checked = [...byPlugin].map(([id, own]) =>
    assertionsOf(resolvePackageDir(id, manifestPath()), own),
  )
  const assertions = checked.flatMap((one) => one.assertions ?? [])
  return [
    ...checked.flatMap((one) => one.failures),
    ...(assertions.length === 0 ? [] : compile(assertions)),
  ]
}

/** every broken component reference across the active assembly */
export async function checkClientComponents(): Promise<string[]> {
  const resolution = await currentResolution(manifestPath())
  const references: Reference[] = []
  for (const id of resolution.runtimePlugins) {
    const descriptor = resolution.descriptors.get(id)
    if (!isPluginDescriptor(descriptor)) continue
    references.push(
      ...collectReferences(id, descriptor),
      ...(await collectDriverReferences(id, descriptor)),
    )
  }
  return checkReferences(references)
}
