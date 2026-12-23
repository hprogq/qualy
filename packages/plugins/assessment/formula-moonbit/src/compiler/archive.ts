/**
 * A few named files in one: how long the list is, the list, and the files one
 * after another.
 *
 * The compiler and the editor's language server read the standard library as
 * files that are made here once (`scripts/library.ts`). In one file they are
 * one download, one read, and one thing to check.
 */

export interface Archive<About> {
  readonly about: About
  readonly files: ReadonlyMap<string, Uint8Array>
}

interface Index {
  readonly about: unknown
  readonly files: readonly (readonly [name: string, length: number])[]
}

export const packArchive = <About>({ about, files }: Archive<About>): Uint8Array => {
  const index: Index = { about, files: [...files].map(([name, bytes]) => [name, bytes.length]) }
  const list = new TextEncoder().encode(JSON.stringify(index))
  const parts = [list, ...files.values()]
  const out = new Uint8Array(4 + parts.reduce((sum, part) => sum + part.length, 0))
  new DataView(out.buffer).setUint32(0, list.length)
  let at = 4
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

/** every file a view of `bytes`: nothing is copied */
export const readArchive = <About>(bytes: Uint8Array): Archive<About> => {
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0)
  let at = 4 + length
  const index = JSON.parse(new TextDecoder().decode(bytes.subarray(4, at))) as Index
  const files = new Map<string, Uint8Array>()
  for (const [name, size] of index.files) {
    files.set(name, bytes.subarray(at, at + size))
    at += size
  }
  if (at !== bytes.length) throw new RangeError('the archive is not as long as it says')
  return { about: index.about as About, files }
}
