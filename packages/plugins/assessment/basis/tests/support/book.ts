import { crc32 } from 'node:zlib'

// A workbook with the sheets a test asks for, made here: the few parts a
// reader needs, stored one after the other in an archive.

const archive = (parts: Readonly<Record<string, string>>): Uint8Array => {
  const files: Buffer[] = []
  const index: Buffer[] = []
  let at = 0
  for (const [path, text] of Object.entries(parts)) {
    const name = Buffer.from(path)
    const body = Buffer.from(text)
    const about = Buffer.alloc(26)
    about.writeUInt16LE(20, 0)
    about.writeUInt16LE(0x0800, 2)
    about.writeUInt32LE(crc32(body), 10)
    about.writeUInt32LE(body.length, 14)
    about.writeUInt32LE(body.length, 18)
    about.writeUInt16LE(name.length, 22)
    const local = Buffer.concat([Buffer.from('PK\u0003\u0004', 'latin1'), about, name, body])
    const entry = Buffer.alloc(14)
    entry.writeUInt32LE(at, 10)
    index.push(
      Buffer.concat([Buffer.from('PK\u0001\u0002\u0014\u0000', 'latin1'), about, entry, name]),
    )
    files.push(local)
    at += local.length
  }
  const listed = Buffer.concat(index)
  const end = Buffer.alloc(18)
  end.writeUInt16LE(files.length, 4)
  end.writeUInt16LE(files.length, 6)
  end.writeUInt32LE(listed.length, 8)
  end.writeUInt32LE(at, 12)
  return new Uint8Array(
    Buffer.concat([...files, listed, Buffer.from('PK\u0005\u0006', 'latin1'), end]),
  )
}

const OFFICE = 'http://schemas.openxmlformats.org'
const SHEETS = `${OFFICE}/spreadsheetml/2006/main`
const RELATIONS = `${OFFICE}/officeDocument/2006/relationships`

const related = (all: readonly (readonly [kind: string, target: string])[]) =>
  `<Relationships xmlns="${OFFICE}/package/2006/relationships">${all
    .map(
      ([kind, target], n) =>
        `<Relationship Id="r${String(n + 1)}" Type="${RELATIONS}/${kind}" Target="${target}"/>`,
    )
    .join('')}</Relationships>`

const sheet = (rows: readonly (readonly string[])[]) =>
  `<worksheet xmlns="${SHEETS}"><sheetData>${rows
    .map(
      (row, r) =>
        `<row r="${String(r + 1)}">${row
          .map(
            (cell, c) =>
              `<c r="${String.fromCharCode(65 + c)}${String(r + 1)}" t="inlineStr"><is><t>${cell}</t></is></c>`,
          )
          .join('')}</row>`,
    )
    .join('')}</sheetData></worksheet>`

/** a workbook of sheets of words, no wider than the letters go */
export const workbook = (
  sheets: Readonly<Record<string, readonly (readonly string[])[]>>,
): Uint8Array => {
  const names = Object.keys(sheets)
  return archive({
    '[Content_Types].xml': `<Types xmlns="${OFFICE}/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>`,
    '_rels/.rels': related([['officeDocument', 'xl/workbook.xml']]),
    'xl/_rels/workbook.xml.rels': related(
      names.map((_, n) => ['worksheet', `worksheets/sheet${String(n + 1)}.xml`] as const),
    ),
    'xl/workbook.xml': `<workbook xmlns="${SHEETS}" xmlns:r="${RELATIONS}"><sheets>${names
      .map(
        (name, n) => `<sheet name="${name}" sheetId="${String(n + 1)}" r:id="r${String(n + 1)}"/>`,
      )
      .join('')}</sheets></workbook>`,
    ...Object.fromEntries(
      Object.values(sheets).map((rows, n) => [
        `xl/worksheets/sheet${String(n + 1)}.xml`,
        sheet(rows),
      ]),
    ),
  })
}
