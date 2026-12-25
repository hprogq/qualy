import { describe, expect, it } from 'vitest'
import { bundle, inspectArchive, makeWorkbook } from '../src/index.ts'

// Several workbooks as one file.

const words = new TextEncoder()

/** what is in an archive that holds its files as they are, read by its own list */
const contents = (archive: Uint8Array): readonly (readonly [string, Uint8Array])[] => {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength)
  const end = archive.byteLength - 22
  expect(view.getUint32(end, true)).toBe(0x06054b50)
  const many = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  return Array.from({ length: many }, () => {
    const size = view.getUint32(at + 24, true)
    const named = view.getUint16(at + 28, true)
    const from = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(archive.subarray(at + 46, at + 46 + named))
    at += 46 + named
    const data = from + 30 + view.getUint16(from + 26, true) + view.getUint16(from + 28, true)
    return [name, archive.subarray(data, data + size)] as const
  })
}

describe('a bundle of files', () => {
  it('holds each as it was given, by a name any system can keep and none twice', () => {
    const files = [
      { name: '软件9班.xlsx', bytes: words.encode('nine') },
      { name: '软件9班.xlsx', bytes: words.encode('nine again') },
      { name: 'a/b:c?.xlsx', bytes: words.encode('') },
    ]
    const held = contents(bundle(files))
    expect(held.map(([name]) => name)).toEqual(['软件9班.xlsx', '软件9班 (2).xlsx', 'a b c.xlsx'])
    expect(held.map(([, bytes]) => new TextDecoder().decode(bytes))).toEqual([
      'nine',
      'nine again',
      '',
    ])
  })

  it('leaves a workbook the workbook it was', async () => {
    const book = makeWorkbook()
    const sheet = book.sheet('People', [{ header: 'Name', kind: 'text', width: 12 }])
    sheet.row(['Anna'])
    sheet.close()
    const bytes = await book.finish()
    const [[, held]] = contents(bundle([{ name: 'people.xlsx', bytes }])) as [
      readonly [string, Uint8Array],
    ]
    expect(held).toEqual(bytes)
    expect(() => inspectArchive(held)).not.toThrow()
  })
})
