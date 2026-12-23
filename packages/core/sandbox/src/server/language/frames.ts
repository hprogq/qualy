/** The language server protocol's envelope: a length, an empty line, and that many bytes. */

/** no answer about one text is anywhere near this long, and none longer could be passed on */
const LONGEST = 4 * 1024 * 1024
const HEADER_LONGEST = 1024

export const framed = (message: object): Buffer => {
  const body = Buffer.from(JSON.stringify(message), 'utf8')
  return Buffer.concat([Buffer.from(`Content-Length: ${String(body.length)}\r\n\r\n`), body])
}

/** hands on every whole message of what arrives in pieces; throws at what is no frame */
export const unframer = (onMessage: (message: unknown) => void): ((chunk: Buffer) => void) => {
  let rest: Buffer = Buffer.alloc(0)
  return (chunk) => {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk])
    while (rest.length > 0) {
      const end = rest.subarray(0, HEADER_LONGEST).indexOf('\r\n\r\n')
      if (end === -1) {
        if (rest.length >= HEADER_LONGEST) throw new Error('a language server sent no header')
        return
      }
      const size = Number(/^content-length: *(\d+)/im.exec(rest.toString('latin1', 0, end))?.[1])
      if (!(size <= LONGEST)) throw new Error('a language server sent no length it can have')
      const whole = end + 4 + size
      if (rest.length < whole) return
      const body = rest.toString('utf8', end + 4, whole)
      rest = rest.subarray(whole)
      onMessage(JSON.parse(body))
    }
  }
}
