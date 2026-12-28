import { soundsLikeHeading } from './lines.ts'
import { recordsIn } from './records.ts'

// What is left between the numbers, put together as it belongs.

/** a piece while it is still being put together */
export interface Making {
  parent: number | null
  kind: 'heading' | 'item' | 'passage' | 'table'
  /** which kind of number it has; null for what has none */
  shape: string | null
  marker: string
  text: string
  rows: string[][] | null
  lines: string[]
  gap: boolean
}

/** as many letters as a passage may have before it is cut where a sentence ends */
export const PASSAGE_MOST = 500
/** and as few as a piece of it is to have */
const PASSAGE_LEAST = 200

const SENTENCE = /[^。！？!?；;\n]*(?:[。！？!?；;]+["”’」』）)]*|\n|$)|.+?[.](?=\s|$)/gu

/** a long passage in pieces that end where a sentence does */
export const inPieces = (text: string, most = PASSAGE_MOST): readonly string[] => {
  if ([...text].length <= most) return [text]
  const sentences = [...text.matchAll(SENTENCE)].map(([one]) => one).filter((one) => one !== '')
  const pieces: string[] = []
  let open = ''
  const close = () => {
    if (open.trim() !== '') pieces.push(open.trim())
    open = ''
  }
  for (const sentence of sentences) {
    if ([...open].length >= PASSAGE_LEAST && [...open].length + [...sentence].length > most) close()
    open += sentence
    // words nobody ever put an end to are cut where they are
    while ([...open].length > most * 1.5) {
      const letters = [...open]
      const room = letters.slice(0, most).findLastIndex((letter) => /[\s，,、]/u.test(letter))
      const end = room > PASSAGE_LEAST ? room + 1 : most
      pieces.push(letters.slice(0, end).join('').trim())
      open = letters.slice(end).join('')
    }
  }
  close()
  // a short rest belongs to what it ends
  if (pieces.length > 1 && [...pieces.at(-1)!].length < PASSAGE_LEAST / 2) {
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
