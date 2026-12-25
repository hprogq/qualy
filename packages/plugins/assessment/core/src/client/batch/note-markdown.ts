// The batch note's markup: the few things a notice to students is written
// with, and nothing that could run or reach out.
//
// Paragraphs and their line breaks, bulleted and numbered lists, bold, and
// links - written `[text](address)`, or an address on its own - to http,
// https or mailto only. That is what a round's notice is made of: what to
// bring, by when, and the school's own document to read. Everything else is
// text as it was typed: an image is its source, a heading its hashes, and
// markup somebody pasted is shown, never read, because what this returns is
// data the page renders as text nodes and elements it chooses itself.
//
// It is written by the editor of the round's settings, through the writer at
// the end of this module; what that writes, this reads back as it was.

export type Inline =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'strong'; readonly children: readonly Inline[] }
  | { readonly kind: 'link'; readonly href: string; readonly children: readonly Inline[] }

export type Block =
  | { readonly kind: 'paragraph'; readonly lines: readonly (readonly Inline[])[] }
  | {
      readonly kind: 'list'
      readonly ordered: boolean
      readonly start: number
      readonly items: readonly (readonly (readonly Inline[])[])[]
    }

/** the only places a link may lead */
const SAFE_ADDRESS = /^(?:https?:\/\/[^\s]+|mailto:[^\s]+)$/i

/** an address a note may lead to, as it is; null for any other */
export const leadsOut = (href: string): string | null =>
  SAFE_ADDRESS.test(href.trim()) ? href.trim() : null

const BULLET = /^ {0,3}[-*+][ \t]+(.*)$/
const NUMBERED = /^ {0,3}(\d{1,9})[.)][ \t]+(.*)$/
/** a line that carries on the list item above it */
const CONTINUED = /^(?: {2,}|\t)\S/

/** what a backslash before it keeps as the character itself */
const ESCAPABLE = '\\*[]()!-+.'

/** where the mark that closes a bold run stands, past any that are text; -1 for none */
const closingBold = (line: string, from: number): number => {
  for (let at = from; at < line.length; at += 1) {
    if (line[at] === '\\' && ESCAPABLE.includes(line[at + 1] ?? ' ')) at += 1
    else if (line.startsWith('**', at)) return at
  }
  return -1
}

/** an address typed on its own, up to the space or bracket after it */
const BARE_ADDRESS = /https?:\/\/[^\s<>()[\]{}"'，。；：！？、（）《》「」]+/iy
/** what a sentence may end on right after an address, and is not part of it */
const TRAILING = /[.,;:!?)\]'"]+$/

const text = (value: string): Inline => ({ kind: 'text', text: value })

/** adjacent text runs made one, so the page renders one node for them */
const merged = (parts: readonly Inline[]): Inline[] => {
  const out: Inline[] = []
  for (const part of parts) {
    const last = out[out.length - 1]
    if (part.kind === 'text' && last?.kind === 'text') {
      out[out.length - 1] = text(last.text + part.text)
    } else if (part.kind !== 'text' || part.text !== '') {
      out.push(part)
    }
  }
  return out
}

/** one line's inline markup */
export const parseInline = (line: string): Inline[] => {
  const parts: Inline[] = []
  let plain = ''
  let at = 0
  const flush = () => {
    if (plain !== '') parts.push(text(plain))
    plain = ''
  }
  while (at < line.length) {
    const char = line[at]!
    // an escaped mark is the mark as text
    if (char === '\\' && at + 1 < line.length && ESCAPABLE.includes(line[at + 1]!)) {
      plain += line[at + 1]
      at += 2
      continue
    }
    if (line.startsWith('**', at)) {
      const close = closingBold(line, at + 2)
      if (close > at + 2) {
        flush()
        parts.push({ kind: 'strong', children: parseInline(line.slice(at + 2, close)) })
        at = close + 2
        continue
      }
    }
    // an image is not shown: its markup stays as it was typed
    if (char === '!' && line[at + 1] === '[') {
      const image = /^!\[[^\]]*\]\([^\s)]*\)/.exec(line.slice(at))
      if (image !== null) {
        plain += image[0]
        at += image[0].length
        continue
      }
    }
    if (char === '[') {
      const link = /^\[((?:\\.|[^\]\\])+)\]\(([^\s)]+)\)/.exec(line.slice(at))
      if (link !== null) {
        if (SAFE_ADDRESS.test(link[2]!)) {
          flush()
          parts.push({ kind: 'link', href: link[2]!, children: parseInline(link[1]!) })
        } else {
          // an address this page will not lead to: its words, as typed
          plain += link[0]
        }
        at += link[0].length
        continue
      }
    }
    if (char === 'h' || char === 'H') {
      BARE_ADDRESS.lastIndex = at
      const bare = BARE_ADDRESS.exec(line)
      if (bare !== null) {
        const address = bare[0].replace(TRAILING, '')
        flush()
        parts.push({ kind: 'link', href: address, children: [text(address)] })
        at += address.length
        continue
      }
    }
    plain += char
    at += 1
  }
  flush()
  return merged(parts)
}

/** the note, as blocks of lines */
export const parseNote = (source: string): Block[] => {
  const blocks: Block[] = []
  let paragraph: string[] | undefined
  let list: { ordered: boolean; start: number; items: string[][] } | undefined
  const close = () => {
    if (paragraph !== undefined) {
      blocks.push({ kind: 'paragraph', lines: paragraph.map(parseInline) })
    }
    if (list !== undefined) {
      blocks.push({
        kind: 'list',
        ordered: list.ordered,
        start: list.start,
        items: list.items.map((lines) => lines.map(parseInline)),
      })
    }
    paragraph = undefined
    list = undefined
  }
  for (const line of source.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n')) {
    if (line.trim() === '') {
      close()
      continue
    }
    const bullet = BULLET.exec(line)
    const numbered = bullet === null ? NUMBERED.exec(line) : null
    if (bullet !== null || numbered !== null) {
      const ordered = numbered !== null
      if (list === undefined || list.ordered !== ordered) {
        close()
        list = { ordered, start: numbered === null ? 1 : Number(numbered[1]), items: [] }
      }
      list.items.push([(bullet ?? numbered)![bullet === null ? 2 : 1]!])
      continue
    }
    if (list !== undefined && CONTINUED.test(line)) {
      list.items[list.items.length - 1]!.push(line.trim())
      continue
    }
    if (list !== undefined) close()
    paragraph = [...(paragraph ?? []), line]
  }
  close()
  return blocks
}

// ---- writing it down ----

/** the text of a run, with whatever would read as markup held as the characters they are */
const plain = (value: string): string => {
  let out = ''
  for (let at = 0; at < value.length; at += 1) {
    const char = value[at]!
    const next = value[at + 1] ?? ''
    if (char === '\\' && next !== '' && ESCAPABLE.includes(next)) out += '\\\\'
    // a star beside another, or at an edge where a bold mark may come to stand
    else if (char === '*' && (next === '*' || value[at - 1] === '*' || next === '' || at === 0)) {
      out += '\\*'
    } else if (char === '[' || char === ']') out += `\\${char}`
    // at the end, a backslash would hold on to whatever the next run begins
    // with, and an exclamation mark would make a picture of a link
    else if ((char === '\\' || char === '!') && next === '') out += `\\${char}`
    else out += char
  }
  return out
}

/** an address as it can stand between the brackets of a link */
const addressed = (href: string): string =>
  href.replace(/[\s()]/gu, (char) =>
    char === '(' ? '%28' : char === ')' ? '%29' : encodeURIComponent(char),
  )

const written = (parts: readonly Inline[]): string =>
  parts
    .map((part) => {
      if (part.kind === 'text') return plain(part.text)
      if (part.kind === 'strong') return `**${written(part.children)}**`
      // an address that is its own words is read as a link where it stands
      const [only, ...more] = part.children
      if (more.length === 0 && only?.kind === 'text' && only.text === part.href) {
        const read = parseInline(part.href)
        if (read.length === 1 && read[0]?.kind === 'link' && read[0].href === part.href) {
          return part.href
        }
      }
      return `[${written(part.children)}](${addressed(part.href)})`
    })
    .join('')

/** a line that would open a list, held as the words it is */
const heldOpen = (line: string): string =>
  line
    .replace(/^( {0,3})([-+*])([ \t])/, '$1\\$2$3')
    .replace(/^( {0,3}\d{1,9})([.)])([ \t])/, '$1\\$2$3')

const blank = (line: string): boolean => line.trim() === ''

/** the note as it is stored; reading it gives back these blocks */
export const writeNote = (blocks: readonly Block[]): string =>
  blocks
    .flatMap((block): readonly string[] => {
      if (block.kind === 'paragraph') {
        // an empty line ends a paragraph wherever it stands
        const paragraphs: string[][] = [[]]
        for (const line of block.lines) {
          const said = written(line)
          if (blank(said)) paragraphs.push([])
          else paragraphs[paragraphs.length - 1]!.push(heldOpen(said))
        }
        return paragraphs.filter((lines) => lines.length > 0).map((lines) => lines.join('\n'))
      }
      const items = block.items
        .map((lines) => lines.map(written).filter((line) => !blank(line)))
        .filter((lines) => lines.length > 0)
      if (items.length === 0) return []
      return [
        items
          .map((lines, index) =>
            [
              `${block.ordered ? `${block.start + index}.` : '-'} ${lines[0]!.trimStart()}`,
              ...lines.slice(1).map((line) => `  ${line.trim()}`),
            ].join('\n'),
          )
          .join('\n'),
      ]
    })
    .join('\n\n')
