import fs from 'node:fs'
import path from 'node:path'
import { walkFiles } from './walk.ts'

// What a module loads when node runs it, and everything it loads in turn.
//
// Read from the text rather than from a running process: a gate asks what
// could be reached, and a module nobody loaded today is reached all the same.

/** every specifier bar those of the type-only statements, which node drops */
export const runtimeImports = (source: string): string[] => {
  const runtime = source.replace(/^\s*(?:import|export)\s+type\s[^;]*?\bfrom\s+'[^']+'/gm, '')
  return [...runtime.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|^import\s+)'([^']+)'/gm)].map(
    (match) => match[1]!,
  )
}

/** the package a specifier belongs to: `@qualy/ui/button` -> `@qualy/ui` */
export const packageOf = (specifier: string): string =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/')

interface Manifest {
  readonly name: string
  readonly exports?: Readonly<Record<string, unknown>>
}

export interface WorkspacePackage extends Manifest {
  /** absolute */
  readonly dir: string
}

/** the workspace's packages, by name */
export const workspacePackages = (root: string): ReadonlyMap<string, WorkspacePackage> =>
  new Map(
    ['apps', 'packages']
      .flatMap((family) => walkFiles(path.join(root, family)))
      .filter((file) => path.basename(file) === 'package.json')
      .map((file) => {
        const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as Manifest
        return [manifest.name, { ...manifest, dir: path.dirname(file) }] as const
      }),
  )

/** the file a package publishes under a subpath (`.`, `./sandbox`), where it does */
export const exportedFile = (
  { exports, dir }: WorkspacePackage,
  subpath: string,
): string | undefined => {
  const target = exports?.[subpath]
  return typeof target === 'string' ? path.join(dir, target) : undefined
}

/**
 * Every source of the workspace reached from these files, each with what it
 * imports. An import that leads out of the workspace is listed and not
 * followed, and so is one of a file that is not there (made by a build).
 */
export const reachedFrom = (
  root: string,
  entries: readonly string[],
): ReadonlyMap<string, readonly string[]> => {
  const packages = workspacePackages(root)
  const reached = new Map<string, readonly string[]>()
  const queue = [...entries]
  while (queue.length > 0) {
    const file = queue.pop()!
    if (reached.has(file) || !fs.existsSync(file)) continue
    const imports = /\.tsx?$/.test(file) ? runtimeImports(fs.readFileSync(file, 'utf8')) : []
    reached.set(file, imports)
    for (const specifier of imports) {
      if (specifier.startsWith('.')) {
        queue.push(path.resolve(path.dirname(file), specifier))
        continue
      }
      const name = packageOf(specifier)
      const found = packages.get(name)
      const target =
        found === undefined ? undefined : exportedFile(found, `.${specifier.slice(name.length)}`)
      if (target !== undefined) queue.push(target)
    }
  }
  return reached
}
