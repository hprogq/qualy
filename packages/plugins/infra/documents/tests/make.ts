import zlib from 'node:zlib'
import { strToU8, zipSync } from 'fflate'
import * as mupdf from 'mupdf'

// The files these suites open, made here: what is wrong with each is written
// beside what is expected of it, and nobody's papers are in the repository.

const crc = (bytes: Uint8Array) => zlib.crc32(bytes)

/** a png of one colour with a darker band across its top, so that which way is up can be seen */
export const png = (width: number, height: number): Uint8Array => {
  const row = width * 3 + 1
  const raw = Buffer.alloc(row * height, 255)
  for (let y = 0; y < height; y++) {
    raw[y * row] = 0
    if (y < height / 4) raw.fill(40, y * row + 1, (y + 1) * row)
  }
  const chunk = (type: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', new Uint8Array()),
  ])
}

/** the same picture as a camera held on its side leaves it: the pixels lie, and a mark says how to turn them */
export const turnedJpeg = (width: number, height: number): Uint8Array => {
  const image = new mupdf.Image(png(width, height) as never)
  const pixmap = image.toPixmap()
  const jpeg = Buffer.from(pixmap.asJPEG(90, false))
  // "turn it a quarter to the right", as the first thing after the start
  const exif = Buffer.from(
    '45786966000049492a0008000000010012010300010000000600000000000000',
    'hex',
  )
  const head = Buffer.alloc(4)
  head.writeUInt16BE(0xffe1, 0)
  head.writeUInt16BE(exif.length + 2, 2)
  return Buffer.concat([jpeg.subarray(0, 2), head, exif, jpeg.subarray(2)])
}

export interface PdfPage {
  /** what is drawn, in the pdf's own words */
  readonly draw: string
  readonly image?: Uint8Array
}

/** a pdf of these pages, 600 by 800, with one font called F and the picture called I */
export const pdf = (pages: readonly PdfPage[], save = 'compress'): Uint8Array => {
  const document = new mupdf.PDFDocument()
  const font = document.addSimpleFont(new mupdf.Font('Helvetica'))
  for (const { draw, image } of pages) {
    const resources: Record<string, unknown> = { Font: { F: font } }
    if (image) {
      resources['XObject'] = { I: document.addImage(new mupdf.Image(image as never)) }
    }
    document.insertPage(-1, document.addPage([0, 0, 600, 800], 0, resources as never, draw))
  }
  return document.saveToBuffer(save).asUint8Array().slice()
}

export const written = (text: string, x: number, y: number) =>
  `BT /F 12 Tf ${x} ${y} Td (${text}) Tj ET`

/** the table that says which letters a font's shapes are, taken out */
export const withoutLetters = (file: Uint8Array): Uint8Array => {
  const document = mupdf.Document.openDocument(
    file as never,
    'application/pdf',
  ) as mupdf.PDFDocument
  for (let n = 1; n < document.countObjects(); n++) {
    const object = document.newIndirect(n).resolve()
    if (object.isDictionary() && !object.get('ToUnicode').isNull()) object.delete('ToUnicode')
  }
  return document.saveToBuffer('compress').asUint8Array().slice()
}

// ---------------------------------------------------------------------------
// text documents
// ---------------------------------------------------------------------------

export const run = (text: string, properties = '') =>
  `<w:r><w:rPr>${properties}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`

export const paragraph = (
  inner: string,
  over: { readonly style?: string; readonly level?: number } = {},
) =>
  `<w:p><w:pPr>${over.style ? `<w:pStyle w:val="${over.style}"/>` : ''}${
    over.level === undefined
      ? ''
      : `<w:numPr><w:ilvl w:val="${over.level}"/><w:numId w:val="1"/></w:numPr>`
  }</w:pPr>${inner}</w:p>`

const level = (n: number, format: string, text: string, goesOn = false) =>
  `<w:lvl w:ilvl="${n}"><w:start w:val="1"/><w:numFmt w:val="${format}"/>${
    goesOn ? '<w:lvlRestart w:val="0"/>' : ''
  }<w:lvlText w:val="${text}"/></w:lvl>`

const NAMESPACES = [
  ['w', 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'],
  ['r', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'],
  ['a', 'http://schemas.openxmlformats.org/drawingml/2006/main'],
  ['mc', 'http://schemas.openxmlformats.org/markup-compatibility/2006'],
]
  .map(([prefix, uri]) => `xmlns:${prefix}="${uri}"`)
  .join(' ')

/** a document of this body, whose lists count parts, then rules that go on through all parts, then items */
export const docx = (
  body: string,
  over: { readonly picture?: Uint8Array; readonly document?: string } = {},
): Uint8Array =>
  zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'word/document.xml': strToU8(
      over.document ??
        `<?xml version="1.0"?><w:document ${NAMESPACES}><w:body>${body}<w:sectPr/></w:body></w:document>`,
    ),
    'word/numbering.xml': strToU8(
      `<w:numbering ${NAMESPACES}><w:abstractNum w:abstractNumId="7">${level(0, 'upperRoman', 'Part %1')}${level(1, 'chineseCountingThousand', '第%2条', true)}${level(2, 'lowerLetter', '(%3)')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="7"/></w:num></w:numbering>`,
    ),
    'word/styles.xml': strToU8(
      `<w:styles ${NAMESPACES}><w:style w:styleId="Head"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style><w:style w:styleId="Under"><w:name w:val="under"/><w:basedOn w:val="Head"/></w:style><w:style w:styleId="Contents"><w:name w:val="toc 1"/></w:style></w:styles>`,
    ),
    'word/footnotes.xml': strToU8(
      `<w:footnotes ${NAMESPACES}><w:footnote w:id="2"><w:p>${run('decided by the office')}</w:p></w:footnote></w:footnotes>`,
    ),
    'word/_rels/document.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId5" Target="media/one.png"/><Relationship Id="rId6" Target="http://elsewhere.test/a.png" TargetMode="External"/></Relationships>',
    ),
    'word/media/one.png': over.picture ?? png(40, 20),
  })

// ---------------------------------------------------------------------------
// slides
// ---------------------------------------------------------------------------

const DRAWN = [
  ['p', 'http://schemas.openxmlformats.org/presentationml/2006/main'],
  ['a', 'http://schemas.openxmlformats.org/drawingml/2006/main'],
  ['r', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'],
]
  .map(([prefix, uri]) => `xmlns:${prefix}="${uri}"`)
  .join(' ')

export const said = (
  text: string,
  over: { readonly properties?: string; readonly run?: string } = {},
) => `<a:p>${over.properties ?? ''}<a:r><a:rPr ${over.run ?? ''}/><a:t>${text}</a:t></a:r></a:p>`

/** a box on a slide, with where it stands and what it is there for */
export const box = (
  paragraphs: string,
  {
    top = 0,
    left = 0,
    role,
  }: { readonly top?: number; readonly left?: number; readonly role?: string },
) =>
  `<p:sp><p:nvSpPr><p:nvPr>${role ? `<p:ph type="${role}"/>` : ''}</p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${left}" y="${top}"/></a:xfrm></p:spPr><p:txBody>${paragraphs}</p:txBody></p:sp>`

export interface Slide {
  readonly boxes: string
  readonly hidden?: boolean
  readonly notes?: string
}

export const pptx = (slides: readonly Slide[]): Uint8Array =>
  zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'ppt/presentation.xml': strToU8(
      `<p:presentation ${DRAWN}><p:sldIdLst>${slides.map((_, n) => `<p:sldId id="${256 + n}" r:id="rId${n + 1}"/>`).join('')}</p:sldIdLst></p:presentation>`,
    ),
    'ppt/_rels/presentation.xml.rels': strToU8(
      `<Relationships>${slides.map((_, n) => `<Relationship Id="rId${n + 1}" Target="slides/slide${n + 1}.xml"/>`).join('')}</Relationships>`,
    ),
    'ppt/media/one.png': png(40, 20),
    ...Object.fromEntries(
      slides.flatMap(({ boxes, hidden, notes }, n) => [
        [
          `ppt/slides/slide${n + 1}.xml`,
          strToU8(
            `<p:sld ${DRAWN}${hidden ? ' show="0"' : ''}><p:cSld><p:spTree>${boxes}</p:spTree></p:cSld></p:sld>`,
          ),
        ],
        [
          `ppt/slides/_rels/slide${n + 1}.xml.rels`,
          strToU8(
            `<Relationships><Relationship Id="rId9" Target="../media/one.png"/>${notes ? `<Relationship Id="rId8" Target="../notesSlides/notesSlide${n + 1}.xml"/>` : ''}</Relationships>`,
          ),
        ],
        ...(notes
          ? [
              [
                `ppt/notesSlides/notesSlide${n + 1}.xml`,
                strToU8(
                  `<p:notes ${DRAWN}><p:cSld><p:spTree>${notes}</p:spTree></p:cSld></p:notes>`,
                ),
              ],
            ]
          : []),
      ]),
    ),
  })

// ---------------------------------------------------------------------------
// workbooks
// ---------------------------------------------------------------------------

export interface Sheet {
  readonly name: string
  /** rows as they are written in the part */
  readonly rows: string
  readonly after?: string
  readonly before?: string
  readonly state?: string
}

/** cells may show their numbers as they are, as a day, as a share or in a format of the file's own */
export const xlsx = (sheets: readonly Sheet[], strings: readonly string[] = []): Uint8Array =>
  zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'xl/workbook.xml': strToU8(
      `<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map(({ name, state }, n) => `<sheet name="${name}" sheetId="${n + 1}"${state ? ` state="${state}"` : ''} r:id="rId${n + 1}"/>`).join('')}</sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<Relationships>${sheets.map((_, n) => `<Relationship Id="rId${n + 1}" Target="worksheets/sheet${n + 1}.xml"/>`).join('')}</Relationships>`,
    ),
    'xl/sharedStrings.xml': strToU8(
      `<sst>${strings.map((one) => `<si><t xml:space="preserve">${one}</t></si>`).join('')}<si><r><t>half </t></r><r><rPr><b/></rPr><t>bold</t></r><rPh sb="0" eb="1"><t>unread</t></rPh></si></sst>`,
    ),
    'xl/styles.xml': strToU8(
      '<styleSheet><numFmts><numFmt numFmtId="170" formatCode="yyyy&quot;年&quot;m&quot;月&quot;d&quot;日&quot;"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="10"/><xf numFmtId="170"/></cellXfs></styleSheet>',
    ),
    ...Object.fromEntries(
      sheets.map(({ rows, before = '', after = '' }, n) => [
        `xl/worksheets/sheet${n + 1}.xml`,
        strToU8(`<worksheet>${before}<sheetData>${rows}</sheetData>${after}</worksheet>`),
      ]),
    ),
  })
