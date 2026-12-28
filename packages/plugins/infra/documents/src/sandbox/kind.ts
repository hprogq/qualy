// What a file is, by what stands in it. Its name and what it was declared as
// are whatever the person who uploaded it had.

export type Kind =
  | 'pdf'
  | 'picture'
  | 'webp'
  | 'word'
  | 'slides'
  | 'sheets'
  | 'text'
  /** an office file with a password: no archive any more, but one stream in an older container */
  | 'locked'
  | 'unknown'

const startsWith = (file: Uint8Array, ...bytes: readonly number[]) =>
  bytes.every((byte, at) => file[at] === byte)

const says = (file: Buffer, words: string, encoding: BufferEncoding = 'latin1') =>
  file.includes(Buffer.from(words, encoding))

export const kindOf = (bytes: Uint8Array): { readonly kind: Kind; readonly called: string } => {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // a few writers put a line or two before it
  if (file.subarray(0, 1024).includes('%PDF-')) return { kind: 'pdf', called: 'pdf' }
  if (startsWith(file, 0xff, 0xd8)) return { kind: 'picture', called: 'jpeg' }
  if (startsWith(file, 0x89, 0x50, 0x4e, 0x47)) return { kind: 'picture', called: 'png' }
  if (says(file.subarray(0, 6), 'GIF8')) return { kind: 'picture', called: 'gif' }
  if (startsWith(file, 0x42, 0x4d)) return { kind: 'picture', called: 'bmp' }
  if (startsWith(file, 0x49, 0x49, 0x2a, 0) || startsWith(file, 0x4d, 0x4d, 0, 0x2a)) {
    return { kind: 'picture', called: 'tiff' }
  }
  if (says(file.subarray(0, 4), 'RIFF') && says(file.subarray(8, 12), 'WEBP')) {
    return { kind: 'webp', called: 'webp' }
  }
  if (says(file.subarray(4, 8), 'ftyp')) {
    return { kind: 'unknown', called: file.subarray(8, 12).toString('latin1').trim().toLowerCase() }
  }
  if (startsWith(file, 0x50, 0x4b)) {
    if (says(file, 'word/document.xml')) return { kind: 'word', called: 'docx' }
    if (says(file, 'ppt/presentation.xml')) return { kind: 'slides', called: 'pptx' }
    if (says(file, 'xl/workbook.xml')) return { kind: 'sheets', called: 'xlsx' }
    return { kind: 'unknown', called: 'zip' }
  }
  if (startsWith(file, 0xd0, 0xcf, 0x11, 0xe0)) {
    if (says(file, 'EncryptedPackage', 'utf16le')) return { kind: 'locked', called: 'office' }
    for (const [stream, called] of [
      ['WordDocument', 'doc'],
      ['PowerPoint Document', 'ppt'],
      ['Workbook', 'xls'],
    ] as const) {
      if (says(file, stream, 'utf16le')) return { kind: 'unknown', called }
    }
    return { kind: 'unknown', called: 'office' }
  }
  const words = wordsOf(file)?.slice(0, 512).trimStart().toLowerCase()
  if (words === undefined) return { kind: 'unknown', called: 'unknown' }
  // these are words only to the program that shows them
  if (words.startsWith('{\\rtf')) return { kind: 'unknown', called: 'rtf' }
  if (/^(?:<!doctype html|<html|<\?xml|<svg)/u.test(words)) {
    return { kind: 'unknown', called: words.includes('html') ? 'html' : 'xml' }
  }
  return { kind: 'text', called: 'text' }
}

/**
 * The words of a plain text, or null when it is none.
 *
 * Strictly, one encoding after the other: what decodes without a single error
 * as UTF-8 is that, and the older Chinese one is what most of the rest is
 * where this is used. Anything with the zeros of a binary is neither.
 */
export const wordsOf = (file: Uint8Array): string | null => {
  if (startsWith(file, 0xff, 0xfe)) return new TextDecoder('utf-16le').decode(file)
  if (startsWith(file, 0xfe, 0xff)) return new TextDecoder('utf-16be').decode(file)
  if (file.subarray(0, 8192).includes(0)) return null
  for (const encoding of ['utf-8', 'gb18030']) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(file)
    } catch {
      // the next one
    }
  }
  return null
}
