import { unzipSync } from 'fflate'

// The parts of an office file, which is an archive of them. A part nobody
// asks for is not unpacked.

/** all that is unpacked of one file together; a document of a thousand pages is a tenth of it */
const MOST_UNPACKED = 200 * 1024 * 1024

export interface Archive {
  /** one part, or null where the file has none of that name */
  readonly part: (name: string) => Uint8Array | null
  readonly text: (name: string) => string | null
}

export const archiveOf = (file: Uint8Array): Archive => {
  let unpacked = 0
  const part = (name: string): Uint8Array | null => {
    const found = unzipSync(file, {
      filter: (entry) => {
        if (entry.name !== name) return false
        unpacked += entry.originalSize
        if (unpacked > MOST_UNPACKED) throw new Error('more in it than anybody could read')
        return true
      },
    })
    return found[name] ?? null
  }
  return {
    part,
    text: (name) => {
      const bytes = part(name)
      return bytes === null ? null : new TextDecoder().decode(bytes)
    },
  }
}
