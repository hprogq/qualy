import { crc32 } from 'node:zlib'

// Several workbooks as one file: a zip that only holds them. Each is a zip
// itself, so nothing here is worth squeezing a second time.

export interface BundledFile {
  readonly name: string
  readonly bytes: Uint8Array
}

/** the names inside are utf-8 */
const NAMED_IN_UTF8 = 0x0800
/** the first day the format can write: the files carry no time of their own */
const DAY = (1 << 5) | 1

const header = (size: number, fill: (view: DataView) => void): Uint8Array => {
  const bytes = new Uint8Array(size)
  fill(new DataView(bytes.buffer))
  return bytes
}

/** a name as a file may have it on whichever system it is opened, and none twice */
const nameOf = (name: string, taken: Set<string>): string => {
  const dot = name.lastIndexOf('.')
  const [stem, end] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  const plain = stem.replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ').trim() || 'file'
  let said = `${plain}${end}`
  for (let more = 2; taken.has(said.toLowerCase()); more += 1)
    said = `${plain} (${String(more)})${end}`
  taken.add(said.toLowerCase())
  return said
}

export const bundle = (files: readonly BundledFile[]): Uint8Array => {
  const words = new TextEncoder()
  const taken = new Set<string>()
  const parts: Uint8Array[] = []
  const listed: Uint8Array[] = []
  let at = 0
  for (const file of files) {
    const name = words.encode(nameOf(file.name, taken))
    const size = file.bytes.byteLength
    const sum = crc32(file.bytes)
    const local = header(30, (view) => {
      view.setUint32(0, 0x04034b50, true)
      view.setUint16(4, 20, true)
      view.setUint16(6, NAMED_IN_UTF8, true)
      view.setUint16(12, DAY, true)
      view.setUint32(14, sum, true)
      view.setUint32(18, size, true)
      view.setUint32(22, size, true)
      view.setUint16(26, name.byteLength, true)
    })
    const from = at
    listed.push(
      header(46, (view) => {
        view.setUint32(0, 0x02014b50, true)
        view.setUint16(4, 20, true)
        view.setUint16(6, 20, true)
        view.setUint16(8, NAMED_IN_UTF8, true)
        view.setUint16(14, DAY, true)
        view.setUint32(16, sum, true)
        view.setUint32(20, size, true)
        view.setUint32(24, size, true)
        view.setUint16(28, name.byteLength, true)
        view.setUint32(42, from, true)
      }),
      name,
    )
    parts.push(local, name, file.bytes)
    at += local.byteLength + name.byteLength + size
  }
  const list = listed.reduce((sum, one) => sum + one.byteLength, 0)
  const end = header(22, (view) => {
    view.setUint32(0, 0x06054b50, true)
    view.setUint16(8, files.length, true)
    view.setUint16(10, files.length, true)
    view.setUint32(12, list, true)
    view.setUint32(16, at, true)
  })
  return new Uint8Array(Buffer.concat([...parts, ...listed, end]))
}
