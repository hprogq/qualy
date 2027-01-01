import { Effect, Layer } from 'effect'
import type { Opened, Page } from '@qualy/plugin-documents/document'
import { Documents } from '@qualy/plugin-documents/server'

// Files as the suites of the platform make them: what one comes to is written
// in it. That real ones are opened rightly is for the plugin that opens them.

/** a picture of one white point, for a page that is looked at */
const POINT = Buffer.from(
  'ffd8ffe000104a46494600010100000100010000ffdb004300030202020202030202020303030304060404040404080606050609080a0a090809090a0c0f0c0a0b0e0b09090d110d0e0f101011100a0c12131210130f101010ffc9000b080001000101011100ffcc000600101005ffda0008010100003f00d2cf20ffd9',
  'hex',
).toString('base64')

interface Written {
  /** its pages by their words; one that is null is a scan */
  readonly pages?: readonly (string | null)[]
  readonly flow?: Extract<Opened, { _tag: 'flow' }>['pieces']
  /** anything else it comes to */
  readonly as?: Opened
}
export const written = (file: Written): string => JSON.stringify(file)

/** how often each file was opened, for what has to stay open */
export const openings = { count: 0 }

export const documents = Layer.succeed(Documents, {
  open: (bytes, { from = 1, count = 10, side } = {}) =>
    Effect.sync((): Opened => {
      openings.count += 1
      let file: Written
      try {
        file = JSON.parse(Buffer.from(bytes).toString()) as Written
      } catch {
        return { _tag: 'unopened', kind: 'unknown' }
      }
      if (file.as) return file.as
      if (file.flow) return { _tag: 'flow', pieces: file.flow, remarks: [] }
      const all = file.pages ?? []
      return {
        _tag: 'pages',
        total: all.length,
        pages: all.slice(from - 1, from - 1 + count).map((text, at): Page => ({
          number: from + at,
          width: 600,
          height: 800,
          lines: (text ?? '').split('\n').map((line) => ({ text: line, place: [0, 0, 1000, 10] })),
          wordless: text === null ? 'none' : null,
          figures: [],
          picture: side === undefined ? null : POINT,
        })),
      }
    }),
})
