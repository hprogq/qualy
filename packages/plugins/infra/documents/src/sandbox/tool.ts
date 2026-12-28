import type { Json } from '@qualy/sandbox/module'
import type { Opened, Wanted } from '../document.ts'
import { kindOf, wordsOf } from './kind.ts'
import { openPdf, openPicture, openWebp } from './pages.ts'
import { openSheets } from './sheets.ts'
import { openSlides } from './slides.ts'
import { openText } from './texts.ts'
import { openWord } from './word.ts'

// Opens a file somebody uploaded, where it can do no harm: in a process with
// no network, no key and nothing to read but what it was handed.

export type OpenRequest = Wanted & {
  /** base64 */
  readonly file: string
}

/** as large as a picture inside a document is of any use */
const SIDE_WITHIN = 1600

const pictureOf = async (file: Uint8Array): Promise<string | null> => {
  const opened = await opening(file, { side: SIDE_WITHIN })
  return opened._tag === 'pages' && opened.pages.length === 1 ? opened.pages[0]!.picture : null
}

const opening = async (file: Uint8Array, wanted: Wanted): Promise<Opened> => {
  const { kind, called } = kindOf(file)
  try {
    switch (kind) {
      case 'pdf':
        return openPdf(file, wanted)
      case 'picture':
        return openPicture(file, called, wanted)
      case 'webp':
        return await openWebp(file, wanted)
      case 'word':
        return await openWord(file, pictureOf)
      case 'slides':
        return await openSlides(file, pictureOf)
      case 'sheets':
        return openSheets(file)
      case 'text':
        return openText(wordsOf(file) ?? '')
      case 'locked':
        return { _tag: 'locked' }
      default:
        return { _tag: 'unopened', kind: called }
    }
  } catch {
    // what a library makes of a damaged file is not worth telling apart
    return { _tag: 'broken' }
  }
}

export const open = async (request: Json): Promise<Json> => {
  const { file, ...wanted } = request as unknown as OpenRequest
  return (await opening(new Uint8Array(Buffer.from(file, 'base64')), wanted)) as unknown as Json
}
