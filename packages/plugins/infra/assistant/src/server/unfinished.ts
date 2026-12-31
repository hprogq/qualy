// A JSON text that is still being written, as far as it can be read.
//
// What a model calls a tool with comes piece by piece, and the longest part of
// a turn can be the time it takes to write it. This reads what is there: every
// value that has begun, a string as long as it is by now, and nothing of a
// key, a number or a word that is cut off in the middle. It is for showing how
// far a call has got. Nothing is ever done with it, and it says nothing about
// whether the whole will be right.

/** deeper than this nobody nests what a tool takes, and a text nested without end is not followed */
const DEEPEST = 32
const NOTHING = Symbol('nothing yet')

const ESCAPED: Readonly<Record<string, string>> = {
  '"': '"',
  '\\': '\\',
  '/': '/',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
}

export const unfinished = (text: string): unknown => {
  let at = 0
  /** the text ended inside what was being read, or is no JSON from here on */
  let cut = false
  const blank = () => {
    while (at < text.length && ' \t\n\r'.includes(text[at]!)) at++
  }
  const stop = (): typeof NOTHING => {
    cut = true
    return NOTHING
  }

  const string = (): string => {
    let said = ''
    at++
    while (at < text.length) {
      const next = text[at]!
      if (next === '"') {
        at++
        return said
      }
      if (next !== '\\') {
        said += next
        at++
        continue
      }
      const kind = text[at + 1]
      if (kind === 'u') {
        const code = text.slice(at + 2, at + 6)
        if (!/^[0-9a-fA-F]{4}$/.test(code)) break
        said += String.fromCharCode(parseInt(code, 16))
        at += 6
        continue
      }
      const meant = kind === undefined ? undefined : ESCAPED[kind]
      if (meant === undefined) break
      said += meant
      at += 2
    }
    cut = true
    return said
  }

  const bare = (): unknown => {
    const said = /^[^\s,\]}]+/.exec(text.slice(at, at + 64))?.[0] ?? ''
    at += said.length
    // with nothing after it, there may be more of it to come
    if (said === '' || at >= text.length) return stop()
    try {
      return JSON.parse(said) as unknown
    } catch {
      return stop()
    }
  }

  const value = (depth: number): unknown => {
    blank()
    if (at >= text.length || depth > DEEPEST) return stop()
    if (text[at] === '"') return string()
    if (text[at] === '[') {
      const items: unknown[] = []
      at++
      for (;;) {
        blank()
        if (text[at] === ']') {
          at++
          return items
        }
        if (text[at] === ',') at++
        const one = value(depth + 1)
        if (one !== NOTHING) items.push(one)
        if (cut) return items
      }
    }
    if (text[at] !== '{') return bare()
    const fields: Record<string, unknown> = {}
    at++
    for (;;) {
      blank()
      if (text[at] === '}') {
        at++
        return fields
      }
      if (text[at] === ',') at++
      blank()
      if (text[at] !== '"') {
        cut = true
        return fields
      }
      const key = string()
      blank()
      if (cut || text[at] !== ':') {
        cut = true
        return fields
      }
      at++
      const one = value(depth + 1)
      if (one !== NOTHING)
        Object.defineProperty(fields, key, {
          value: one,
          enumerable: true,
          configurable: true,
          writable: true,
        })
      if (cut) return fields
    }
  }

  const read = value(0)
  return read === NOTHING ? undefined : read
}
