import { SECTION, leb, sectionsOf } from './sections.ts'

/**
 * The same module with its memory pinned to one size.
 *
 * For a language whose own linker only knows memory that grows. A program
 * asks for more when it runs out; pinned, that answer is no, and the program
 * stops itself the way it does whenever its memory is not enough.
 */
export const withFixedMemory = (bytes: Uint8Array, pages: number): Uint8Array => {
  const memory = sectionsOf(bytes).find((section) => section.id === SECTION.memory)
  if (memory === undefined) throw new TypeError('the module has no memory of its own')
  const size = leb(pages)
  const body = [1, 1, ...size, ...size]
  const pinned = Uint8Array.of(SECTION.memory, ...leb(body.length), ...body)
  const out = new Uint8Array(bytes.length - (memory.end - memory.at) + pinned.length)
  out.set(bytes.subarray(0, memory.at))
  out.set(pinned, memory.at)
  out.set(bytes.subarray(memory.end), memory.at + pinned.length)
  return out
}
