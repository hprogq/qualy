import fs from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'
import { SURFACE_CODE, type SurfaceCode } from '@qualy/release-contract/private'
import { staticClosure } from './chunk-graph.ts'
import { BROWSER_SURFACE_MAP } from './release-vite.ts'

// Which files each surface's code comes in, read off the finished build and left
// beside the half of it a server runs (docs/adr/0012-rsc-data-mode.md).
//
// A page fetches the code of the pages its reader may go to next while it has
// nothing else to do. It has to be told the files: asked for as modules, one that
// does not come is taken for a page that cannot go on, and the reader is stopped in
// what they were doing over a page they never opened.

/** one file of a build, as far as this reads it */
interface Built {
  readonly type: 'chunk' | 'asset'
  readonly fileName: string
  readonly isEntry?: boolean
  readonly imports?: readonly string[]
  readonly source?: unknown
  /** what vite notes on a chunk: the stylesheets its modules import */
  readonly viteMetadata?: { readonly importedCss?: ReadonlySet<string> }
}

/** what every page has already, by the time any of it runs, is named for none of them */
export const surfaceCodeOf = (bundle: Readonly<Record<string, Built>>): SurfaceCode => {
  const map = bundle[BROWSER_SURFACE_MAP]
  if (map?.type !== 'asset') throw new Error('the code of surfaces needs the browser surface map')
  const surfaces = JSON.parse(String(map.source)) as Record<string, { readonly chunk?: string }>
  const chunks = Object.values(bundle).filter(({ type }) => type === 'chunk')
  const imports = new Map(chunks.map(({ fileName, imports = [] }) => [fileName, imports] as const))
  const styles = new Map(
    chunks.map(
      ({ fileName, viteMetadata }) => [fileName, [...(viteMetadata?.importedCss ?? [])]] as const,
    ),
  )
  const booted = staticClosure(
    imports,
    chunks.filter(({ isEntry }) => isEntry === true).map(({ fileName }) => fileName),
  )
  const files: string[] = []
  const numbers = new Map<string, number>()
  const numberOf = (file: string): number => {
    const known = numbers.get(file)
    if (known !== undefined) return known
    numbers.set(file, files.length)
    return files.push(file) - 1
  }
  return {
    surfaces: Object.fromEntries(
      Object.entries(surfaces).flatMap(([label, { chunk }]) => {
        if (chunk === undefined) return []
        const reached = [...staticClosure(imports, [chunk])].filter((file) => !booted.has(file))
        const all = [chunk, ...reached.filter((file) => file !== chunk)]
        return [
          [
            label,
            [...new Set([...all, ...all.flatMap((file) => styles.get(file) ?? [])])].map(numberOf),
          ],
        ]
      }),
    ),
    files,
  }
}

/** writes it into the directory a server's half of the build is in */
export const qualySurfaceCode = ({ into }: { readonly into: string }): Plugin => ({
  name: 'qualy-surface-code',
  apply: 'build',
  enforce: 'post',
  writeBundle(_options, bundle) {
    fs.writeFileSync(
      path.join(into, SURFACE_CODE),
      `${JSON.stringify(surfaceCodeOf(bundle as Readonly<Record<string, Built>>))}\n`,
    )
  },
})
