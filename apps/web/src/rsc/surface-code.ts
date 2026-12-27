import { readFile } from 'node:fs/promises'
import type { PageAhead } from '@qualy/ui-contract'
import { SURFACE_CODE, type SurfaceCode } from '@qualy/release-contract/private'

// The files each surface's code comes in, as the build wrote them down beside this
// half of it (packages/build/web/src/surface-code.ts). A development server has no
// such files: its modules come as they are written, and nothing is fetched ahead.

let read: Promise<SurfaceCode | undefined> | undefined

export const surfaceCode = (): Promise<SurfaceCode | undefined> =>
  (read ??= readFile(new URL(`./${SURFACE_CODE}`, import.meta.url), 'utf8').then(
    (text) => JSON.parse(text) as SurfaceCode,
    () => undefined,
  ))

/** the files some surfaces come in together: those a page asks for by name, and with them all they need */
export const codeOfSurfaces = async (surfaces: Iterable<string>): Promise<PageAhead['code']> => {
  const known = await surfaceCode()
  const named = new Set<string>()
  const files = new Set<string>()
  for (const surface of surfaces) {
    const own = known?.surfaces[surface]
    if (known === undefined || own === undefined) continue
    own.forEach((at, order) => {
      const file = `/${known.files[at]!}`
      if (order === 0) named.add(file)
      files.add(file)
    })
  }
  return { named: [...named], files: [...files] }
}
