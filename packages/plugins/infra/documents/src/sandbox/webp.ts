import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import decode, { init } from '@jsquash/webp/decode.js'

let ready: Promise<unknown> | undefined

/** its size as the header has it, for the three ways of writing one; null for none of them */
export const webpSize = (file: Uint8Array): readonly [number, number] | null => {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  if (file.byteLength < 30) return null
  const way = Buffer.from(file.subarray(12, 16)).toString('latin1')
  if (way === 'VP8X') {
    const at = (from: number) => file[from]! + (file[from + 1]! << 8) + (file[from + 2]! << 16) + 1
    return [at(24), at(27)]
  }
  if (way === 'VP8 ') return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff]
  if (way !== 'VP8L') return null
  const bits = view.getUint32(21, true)
  return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]
}

/** the picture as the decoder hands it over: four bytes a pixel, the last for how see-through it is */
class Pixels {
  readonly data: Uint8ClampedArray
  readonly width: number
  readonly height: number
  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data
    this.width = width
    this.height = height
  }
}

/** made for browsers, it looks for two things of theirs by name, and node's types know neither */
const surroundings = globalThis as unknown as {
  ImageData?: typeof Pixels
  readonly WebAssembly: { readonly compile: (file: Uint8Array) => Promise<never> }
}

/** null where it would come to more pixels than allowed */
export const decodedWebp = async (file: Uint8Array, most: number): Promise<Pixels | null> => {
  const size = webpSize(file)
  if (size === null || size[0] * size[1] > most) return null
  surroundings.ImageData ??= Pixels
  const codec = fileURLToPath(import.meta.resolve('@jsquash/webp/codec/dec/webp_dec.wasm'))
  ready ??= init(await surroundings.WebAssembly.compile(fs.readFileSync(codec)))
  await ready
  return (await decode(file.slice().buffer)) as unknown as Pixels
}
