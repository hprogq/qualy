import { soundsLikeHeading, widthOf } from './lines.ts'
import { recordsIn } from './records.ts'

// What is left between the numbers, put together as it belongs.

/** a piece while it is still being put together */
export interface Making {
  parent: number | null
  kind: 'heading' | 'item' | 'passage' | 'table'
  /** which kind of number it has; null for what has none */
  shape: string | null
  marker: string
  /** what a line of its own right above it says it is about */
  about: string
  text: string
  rows: string[][] | null
  /** which lines each of the rows is on */
  rowLines: string[][] | null
  lines: string[]
  gap: boolean
}

/**
 * How long a passage may be before it is cut where a sentence ends, counted
 * by how wide it is set: a word in letters of an alphabet takes as much room
 * as two or three that stand for a word each, and says no more.
 */
export const PASSAGE_MOST = 1_000
/** and as long as a piece of it is to be */
const PASSAGE_LEAST = 400

/** a point ends a sentence where another begins after it, and not within a number or an address */
const SENTENCE =
  /(?:[^。！？!?；;.\n]|[.](?!["”’)]*(?:\s+["“‘(]*[^\p{Ll}\s\d]|\s*$)))*(?:[。！？!?；;]+["”’」』）)]*|[.]["”’)]*|\n|$)\s*/gu

/** a long passage in pieces that end where a sentence does */
export const inPieces = (text: string, most = PASSAGE_MOST): readonly string[] => {
  if (widthOf(text) <= most) return [text]
  const sentences = [...text.matchAll(SENTENCE)].map(([one]) => one).filter((one) => one !== '')
  const pieces: string[] = []
  let open = ''
  const close = () => {
    if (open.trim() !== '') pieces.push(open.trim())
    open = ''
  }
  for (const sentence of sentences) {
    if (widthOf(open) >= PASSAGE_LEAST && widthOf(open) + widthOf(sentence) > most) close()
    open += sentence
    // words nobody ever put an end to are cut where they are
    while (widthOf(open) > most * 1.5) {
      const letters = [...open]
      const many = Math.floor((letters.length * most) / widthOf(open))
      const room = letters.slice(0, many).findLastIndex((letter) => /[\s，,、]/u.test(letter))
      const end = room > many * 0.4 ? room + 1 : many
      pieces.push(letters.slice(0, end).join('').trim())
      open = letters.slice(end).join('')
    }
  }
  close()
  // a short rest belongs to what it ends
  if (pieces.length > 1 && widthOf(pieces.at(-1)!) < PASSAGE_LEAST / 2) {
    pieces.push(`${pieces.splice(-2, 1)[0]!}\n${pieces.pop()!}`)
  }
  return pieces
}

/**
 * Passages as they belong together: what begins alike each by itself with the
 * lines that follow it, what stands under few words of its own under them, and
 * what is too long for one piece in several.
 */
export const gather = (
  blocks: readonly Making[],
  /** whether the file says how its lines are set, and few words alone say nothing more */
  told: boolean,
  /** the lines that head nothing, whatever their words are */
  aside: ReadonlySet<string>,
): readonly Making[] => {
  const seats = blocks.flatMap(({ kind }, at) => (kind === 'passage' ? [at] : []))
  const records = recordsIn(seats.map((at) => blocks[at]!.text))
  const first = new Set([...records].map((n) => seats[n]!))
  const kept: Making[] = []
  const moved = new Map<number, number>()
  let open: Making | null = null
  const under: { at: number; parent: number | null }[] = []

  for (const [at, block] of blocks.entries()) {
    const plain = block.kind === 'passage'
    if (plain && open !== null && !first.has(at) && open.parent === block.parent) {
      open.text = `${open.text}\n${block.text}`
      open.lines.push(...block.lines)
      moved.set(at, kept.length - 1)
      continue
    }
    if (block.parent !== under.at(-1)?.parent || (!plain && block.kind !== 'table'))
      under.length = 0
    const next = blocks[at + 1]
    const heads =
      plain &&
      !told &&
      at > 0 &&
      first.size === 0 &&
      soundsLikeHeading(block.text) &&
      !aside.has(block.lines[0]!) &&
      next?.parent === block.parent &&
      (next.kind === 'table' || (next.kind === 'passage' && !soundsLikeHeading(next.text)))
    const pieces = plain && !first.has(at) ? inPieces(block.text) : [block.text]
    for (const text of pieces) {
      kept.push({ ...block, text, lines: [...block.lines], kind: heads ? 'heading' : block.kind })
      const made = kept.at(-1)!
      // what the block was under may itself have moved
      made.parent =
        under.length > 0 && !heads
          ? under.at(-1)!.at
          : block.parent === null
            ? null
            : moved.get(block.parent)!
    }
    if (heads) under.splice(0, under.length, { at: kept.length - 1, parent: block.parent })
    moved.set(at, kept.length - 1)
    open = plain && first.has(at) ? kept.at(-1)! : null
    if (open !== null) open.parent = block.parent
  }
  for (const [at, block] of blocks.entries()) {
    if (first.has(at) && block.parent !== null)
      kept[moved.get(at)!]!.parent = moved.get(block.parent)!
  }
  return kept
}
