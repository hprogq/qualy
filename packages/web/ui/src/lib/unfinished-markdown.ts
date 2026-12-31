// Markdown that is still being written, as it can be read by then.
//
// Half a mark is no mark yet: two asterisks that have only been opened would
// stand on the screen as two asterisks until their pair came, and a table as
// a row of bars. What has begun counts as begun, what cannot be read by halves
// is left out until it is whole, and nothing is ever added that is not taken
// back by what comes next.

const FENCE = /^ {0,3}(`{3,}|~{3,})/
const MARKER = /^\s*(?:[-*+]|\d+[.)]|#{1,6}|>)?\s*$/
const LIST = /^\s*(?:[-*+]|\d+[.)])\s/
/** a table may stand right under the sentence that leads to it */
const ROW = /^ {0,3}\|/

interface Lines {
  /** the lines of one block, and whether it is code whose end has not come */
  readonly lines: string[]
  readonly open: boolean
}

/**
 * The blocks of a text, each to be drawn by itself: what is before the last
 * one is finished and never drawn again. The points of one list stay together,
 * for they are counted together.
 */
const parted = (text: string): readonly Lines[] => {
  const blocks: { lines: string[]; open: boolean }[] = []
  let fence: string | null = null
  let blank = true
  for (const line of text.split('\n')) {
    const mark = FENCE.exec(line)?.[1]
    const inside = fence !== null
    if (mark !== undefined && (fence === null || mark.startsWith(fence)))
      fence = fence === null ? mark : null
    if (!inside && line.trim() === '') {
      blank = true
      continue
    }
    const last = blocks.at(-1)
    const begins = last !== undefined && ROW.test(line) && !ROW.test(last.lines[0]!)
    const goesOn =
      last !== undefined &&
      !(begins && !inside && !LIST.test(last.lines[0]!)) &&
      (!blank || inside || (LIST.test(last.lines[0]!) && (LIST.test(line) || /^\s+\S/.test(line))))
    if (goesOn) {
      if (blank && !inside) last.lines.push('')
      last.lines.push(line)
      last.open = fence !== null
    } else blocks.push({ lines: [line], open: fence !== null })
    blank = false
  }
  return blocks
}

/** a mark that comes in pairs: closed where there is something in it, and left out where there is not */
const closed = (text: string, mark: string): string => {
  if (text.split(mark).length % 2 === 1) return text
  const at = text.lastIndexOf(mark)
  return text.slice(at + mark.length).trim() === '' ? text.slice(0, at) : text.trimEnd() + mark
}

const finished = ({ lines, open }: Lines, whole: boolean): string => {
  // code comes line by line, and its first line says that it is code
  if (open) return whole ? lines.join('\n') : lines.slice(0, -1).join('\n')
  if (lines[0]!.trimStart().startsWith('|')) {
    const rows = whole ? lines : lines.slice(0, -1)
    // before the line under its head there is no table
    return rows.length > 1 && /^[\s|:-]+$/.test(rows[1]!) ? rows.join('\n') : ''
  }
  const kept = [...lines]
  if (MARKER.test(kept.at(-1)!)) kept.pop()
  let text = kept.join('\n')
  // a link is its words until it is known where it leads
  text = text.replace(/\[([^\]]*)\]\([^)]*$/, '$1').replace(/\[([^\][]*)\]?$/, '$1')
  text = closed(closed(text, '`'), '**')
  text = closed(text, '~~')
  return text.replace(/(?<!\*)\*$/, '')
}

/** as many blocks as can be read by now; only the last of them can still change */
export const readableBlocks = (text: string): readonly string[] => {
  const blocks = parted(text)
  return blocks
    .map((block, at) =>
      at < blocks.length - 1 ? block.lines.join('\n') : finished(block, text.endsWith('\n')),
    )
    .filter((block) => block !== '')
}
