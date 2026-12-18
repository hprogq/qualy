import { execFileSync } from 'node:child_process'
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
import { manifestPath } from '../lib/manifest.ts'
import { TYPE_CHECKER } from './type-engine.ts'

// Ui.react("./client/X.tsx") is a string, and TypeScript resolves modules
// only at real import sites - so on its own, a typo'd path or a module whose
// default export is not a component would surface at boot, or worse, when a
// user opens the page. This check runs inside `pnpm typecheck`: for every
// component reference on every active descriptor it writes one assertion file
// into the plugin's own client directory - the client tsconfig, with DOM and
// jsx, already covers it - runs the compiler over that project, and reads back
// only the diagnostics that landed on the assertion file.
//
// The compiler is the `tsc` binary rather than a compiler API: TypeScript 7 is
// a native executable and no longer ships the JS `createProgram` surface the
// in-memory version of this check used.
//
// Pages assert `ComponentType<{}>`: the shell mounts them with no props, so
// a page component with required props is a page nobody can render. Layouts,
// slots and login methods receive props from their contracts and assert only
// that the export is a component at all. The export is the default one unless
// the reference names another.

/** transient, and named so a stray copy is obviously not source */
const ASSERTION_FILE = '__qualy-component-check__.tsx'
// this program is the plugin's client program plus one generated file, so it
// keeps its own build info rather than sharing the one `pnpm typecheck` writes
const CACHE = 'node_modules/.cache/qualy-components-tsrs'

interface Reference {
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

/** the diagnostics for one plugin's references, empty when they all hold */
function checkPlugin(packageDir: string, references: readonly Reference[]): string[] {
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
  if (checkable.length === 0) return failures

  const clientDir = path.join(packageDir, 'src/client')
  if (!fs.existsSync(path.join(clientDir, 'tsconfig.json'))) {
    failures.push(
      `${checkable[0]!.pluginId}: declares client components but has no src/client/tsconfig.json`,
    )
    return failures
  }

  const lines = ["import type { ComponentType } from 'react'"]
  checkable.forEach((reference, index) => {
    const specifier = `./${path.relative(clientDir, reference.file).split(path.sep).join('/')}`
    lines.push(
      reference.export === 'default'
        ? `import component${index} from '${specifier}'`
        : `import { ${reference.export} as component${index} } from '${specifier}'`,
    )
    lines.push(
      reference.kind === 'page'
        ? `const check${index}: ComponentType<{}> = component${index} // a page mounts with no props`
        : `const check${index}: ComponentType<never> = component${index}`,
    )
    lines.push(`void check${index}`)
  })
  const source = lines.join('\n')

  const assertions = path.join(clientDir, ASSERTION_FILE)
  fs.writeFileSync(assertions, `${source}\n`)
  fs.mkdirSync(CACHE, { recursive: true })
  const buildInfo = path.join(CACHE, `${path.basename(packageDir)}.tsbuildinfo`)
  let output: string
  // a compiler that never ran, died on a signal, or refused its project
  // before checking any file has said nothing about the references, so it
  // is a failure rather than an empty list of diagnostics
  let compilerFailure: string | undefined
  try {
    execFileSync(
      TYPE_CHECKER[0],
      [
        ...TYPE_CHECKER.slice(1),
        '-p',
        clientDir,
        '--noEmit',
        '--pretty',
        'false',
        '--incremental',
        '--tsBuildInfoFile',
        buildInfo,
      ],
      { encoding: 'utf8', stdio: 'pipe' },
    )
    output = ''
  } catch (error) {
    const failure = error as {
      stdout?: string
      stderr?: string
      status?: number | null
      message?: string
    }
    output = `${failure.stdout ?? ''}${failure.stderr ?? ''}`
    // diagnostics are the only reason a compiler that ran exits non-zero;
    // without one positioned at a file it failed before checking anything
    if (typeof failure.status !== 'number' || !/\(\d+,\d+\): error TS\d+:/.test(output)) {
      const detail = output.trim().split('\n').slice(0, 5).join('\n') || failure.message
      compilerFailure = `${checkable[0]!.pluginId}: the compiler did not check src/client - ${detail}`
    }
  } finally {
    fs.rmSync(assertions, { force: true })
  }

  if (compilerFailure !== undefined) return [...failures, compilerFailure]

  // the project's own errors are reported by its own typecheck pass; only what
  // landed on the assertion file says anything about a component reference
  const relative = path.relative(process.cwd(), assertions)
  for (const line of output.split('\n')) {
    if (!line.startsWith(`${relative}(`) && !line.startsWith(`${assertions}(`)) continue
    const at = /\((\d+),\d+\): [a-z]+ [A-Z]+\d+: (.*)$/.exec(line)
    if (at === null) continue
    // the failing assertion's line names the reference it checks
    const named = /component(\d+)/.exec(source.split('\n')[Number(at[1]) - 1] ?? '')
    const reference = named ? checkable[Number(named[1])] : undefined
    failures.push(
      reference
        ? `${reference.pluginId}: ${reference.module} (${reference.kind}) - ${at[2]}`
        : `component check: ${at[2]}`,
    )
  }
  return failures
}

/** every broken component reference across the active assembly */
export async function checkClientComponents(): Promise<string[]> {
  const resolution = await currentResolution(manifestPath())
  const byPackage = new Map<string, Reference[]>()
  for (const id of resolution.runtimePlugins) {
    const descriptor = resolution.descriptors.get(id)
    if (!isPluginDescriptor(descriptor)) continue
    const references = [
      ...collectReferences(id, descriptor),
      ...(await collectDriverReferences(id, descriptor)),
    ]
    if (references.length === 0) continue
    const dir = resolvePackageDir(id, manifestPath())
    byPackage.set(dir, [...(byPackage.get(dir) ?? []), ...references])
  }
  const failures: string[] = []
  for (const [dir, references] of byPackage) {
    failures.push(...checkPlugin(dir, references))
  }
  return failures
}
