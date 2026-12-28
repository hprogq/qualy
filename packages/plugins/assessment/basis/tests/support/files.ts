import * as mupdf from 'mupdf'

// The files these suites bring in, made here: pages of words in letters every
// reader has, pages that are only pictures, and a file with a password.

const page = (lines: readonly string[]) =>
  lines.map((line, n) => `BT /F 12 Tf 60 ${740 - 24 * n} Td (${line}) Tj ET`).join('\n')

const save = (document: mupdf.PDFDocument, options = 'compress') =>
  document.saveToBuffer(options).asUint8Array().slice()

const withPages = (pages: readonly (readonly string[])[]) => {
  const document = new mupdf.PDFDocument()
  const font = document.addSimpleFont(new mupdf.Font('Helvetica'))
  for (const lines of pages) {
    document.insertPage(
      -1,
      document.addPage([0, 0, 600, 800], 0, { Font: { F: font } } as never, page(lines)),
    )
  }
  return document
}

export const paper = (...pages: readonly (readonly string[])[]): Uint8Array =>
  save(withPages(pages))

export const lockedPaper = (password: string, ...pages: readonly (readonly string[])[]) =>
  save(
    withPages(pages),
    `encrypt=aes-256,user-password=${password},owner-password=${password}x,permissions=-1`,
  )

/** pages that are pictures: what is on them only somebody who looks can say */
export const scan = (many = 1): Uint8Array => {
  const document = new mupdf.PDFDocument()
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 300, 400], false)
  pixmap.clear(230)
  const image = document.addImage(new mupdf.Image(pixmap.asPNG() as never))
  for (let n = 0; n < many; n++) {
    document.insertPage(
      -1,
      document.addPage(
        [0, 0, 600, 800],
        0,
        { XObject: { I: image } } as never,
        'q 600 0 0 800 0 0 cm /I Do Q',
      ),
    )
  }
  return save(document)
}

export const words = (text: string): Uint8Array => new Uint8Array(Buffer.from(text, 'utf8'))
