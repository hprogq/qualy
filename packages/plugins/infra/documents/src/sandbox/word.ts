import type { Opened, Piece, Remark } from '../document.ts'
import { archiveOf } from './archive.ts'
import { Numbering, numberedOf, type Numbered } from './numbering.ts'
import { allOf, childOf, childrenOf, elementsOf, wordsIn, type Element } from './xml.ts'

// A text document as the words a reader sees, in their order.
//
// Not everything in the file is such a word. Some were taken out by a change
// nobody accepted, some are hidden, a text box is written twice for programs
// of two ages, and the head and foot of a page belong to no place in the
// text. What is left out on somebody's behalf is said.

/** a document is not a photo album: past these, whoever reads on has enough */
const MOST_PICTURES = 8

interface Style {
  readonly name: string
  readonly basedOn: string | undefined
  readonly numbered: Numbered | undefined
  readonly outline: number | undefined
}

/** what a paragraph came to, with what hangs on it and has no place of its own in the words */
interface Read {
  words: string
  notes: string[]
  boxes: Element[]
  pictures: string[]
}

export const openWord = async (
  file: Uint8Array,
  /** a picture as one that can be sent, or null where it is none that can be read */
  picture: (file: Uint8Array) => Promise<string | null>,
): Promise<Opened> => {
  const archive = archiveOf(file)
  const remarks = new Set<Remark>()
  const document = elementsOf(archive.text('word/document.xml'))
  const body = childOf(
    document.find(({ name }) => name === 'w:document'),
    'w:body',
  )
  if (!body) return { _tag: 'broken' }

  const numbering = new Numbering(elementsOf(archive.text('word/numbering.xml')))
  const styles = new Map(
    allOf(elementsOf(archive.text('word/styles.xml')), 'w:style').map((style) => {
      const properties = childOf(style, 'w:pPr')
      const outline = childOf(properties, 'w:outlineLvl')?.attributes['w:val']
      return [
        style.attributes['w:styleId'] ?? '',
        {
          name: childOf(style, 'w:name')?.attributes['w:val'] ?? '',
          basedOn: childOf(style, 'w:basedOn')?.attributes['w:val'],
          numbered: numberedOf(properties),
          outline: outline === undefined ? undefined : Number(outline),
        } satisfies Style,
      ]
    }),
  )
  const notes = new Map(
    ['footnotes', 'endnotes'].flatMap((kind) =>
      allOf(elementsOf(archive.text(`word/${kind}.xml`)), `w:${kind.slice(0, -1)}`).map(
        (note) =>
          [
            `${kind}:${note.attributes['w:id'] ?? ''}`,
            allOf([note], 'w:t').map(wordsIn).join('').trim(),
          ] as const,
      ),
    ),
  )
  const targets = new Map(
    allOf(elementsOf(archive.text('word/_rels/document.xml.rels')), 'Relationship').map((to) => [
      to.attributes['Id'] ?? '',
      to.attributes['TargetMode'] === 'External' ? '' : (to.attributes['Target'] ?? ''),
    ]),
  )

  const inherited = <A>(id: string | undefined, of: (style: Style) => A | undefined) => {
    let style = id === undefined ? undefined : styles.get(id)
    // a style based on itself is a file that lies, and not one to wait for
    for (let depth = 0; style && depth < 20; depth++) {
      const found = of(style)
      if (found !== undefined) return found
      style = style.basedOn === undefined ? undefined : styles.get(style.basedOn)
    }
    return undefined
  }

  const read = (element: Element, into: Read): Read => {
    for (const child of childrenOf(element)) {
      switch (child.name) {
        case 'w:pPr':
        case 'w:rPr':
        case 'w:instrText':
        case 'mc:Fallback':
          break
        case 'w:r':
          if (childOf(childOf(child, 'w:rPr'), 'w:vanish')) remarks.add('hidden-words-left-out')
          else read(child, into)
          break
        case 'w:t':
          into.words += wordsIn(child)
          break
        case 'w:tab':
          into.words += '\t'
          break
        case 'w:br':
        case 'w:cr':
          into.words += '\n'
          break
        case 'w:noBreakHyphen':
          into.words += '-'
          break
        case 'w:del':
        case 'w:moveFrom':
          remarks.add('changes-taken-as-accepted')
          break
        case 'w:ins':
        case 'w:moveTo':
          remarks.add('changes-taken-as-accepted')
          read(child, into)
          break
        case 'w:footnoteReference':
        case 'w:endnoteReference': {
          const kind = child.name === 'w:footnoteReference' ? 'footnotes' : 'endnotes'
          const note = notes.get(`${kind}:${child.attributes['w:id'] ?? ''}`)
          if (note) into.notes.push(note)
          break
        }
        case 'w:txbxContent':
          into.boxes.push(child)
          break
        case 'a:blip':
          into.pictures.push(child.attributes['r:embed'] ?? '')
          break
        case 'v:imagedata':
          into.pictures.push(child.attributes['r:id'] ?? '')
          break
        default:
          read(child, into)
      }
    }
    return into
  }
  const readAll = (element: Element) =>
    read(element, { words: '', notes: [], boxes: [], pictures: [] })

  const pieces: Piece[] = []
  let at = 0
  let pictures = 0
  const add = (piece: Omit<Piece, 'part' | 'at'>) => {
    at += 1
    pieces.push({ part: 1, at, ...piece })
  }

  const hangingOn = async ({ boxes, pictures: ids }: Read) => {
    for (const id of ids) {
      const target = targets.get(id)
      const bytes = target ? archive.part(withinWord(target)) : null
      const made = bytes === null ? null : pictures < MOST_PICTURES ? await picture(bytes) : null
      if (made === null) {
        // one that is only linked to is nowhere in the file, and is no loss of ours
        if (bytes !== null) remarks.add('some-pictures-left-out')
        continue
      }
      pictures += 1
      add({ text: '', picture: made })
    }
    for (const box of boxes) await flow(box)
  }

  const paragraph = async (element: Element) => {
    const properties = childOf(element, 'w:pPr')
    const style = childOf(properties, 'w:pStyle')?.attributes['w:val']
    // the list of what is in it, which the program made and would make again
    if (/^toc\b/i.test(inherited(style, ({ name }) => name || undefined) ?? '')) return
    const found = readAll(element)
    const words = found.words.trim()
    if (words !== '') {
      const numbered = numberedOf(properties) ?? inherited(style, (one) => one.numbered)
      const number = numbered && numbered.list !== '0' ? numbering.next(numbered) : ''
      const outline =
        childOf(properties, 'w:outlineLvl')?.attributes['w:val'] ??
        inherited(style, (one) => one.outline)
      const level = outline === undefined ? undefined : Number(outline) + 1
      add({
        text: number === '' ? words : `${number} ${words}`,
        // nine is what the program calls the body of the text
        ...(level !== undefined && level < 10 ? { level } : {}),
        ...(found.notes.length > 0 ? { notes: found.notes } : {}),
      })
    }
    await hangingOn(found)
  }

  /** rows as they are seen: a cell that spans several stands in each of them */
  const table = async (element: Element) => {
    const above: string[] = []
    const hanging: Read[] = []
    const rows = childrenOf(element)
      .filter(({ name }) => name === 'w:tr')
      .map((row) => {
        const cells: string[] = []
        for (const cell of childrenOf(row).filter(({ name }) => name === 'w:tc')) {
          const properties = childOf(cell, 'w:tcPr')
          const across = Number(childOf(properties, 'w:gridSpan')?.attributes['w:val'] ?? 1)
          const down = childOf(properties, 'w:vMerge')
          const found = readAll(cell)
          hanging.push(found)
          const words = allOf(childrenOf(cell), 'w:p')
            .map((one) => readAll(one).words.trim())
            .filter((one) => one !== '')
            .join('\n')
          const goesOn = down !== undefined && down.attributes['w:val'] !== 'restart'
          const shown = goesOn ? (above[cells.length] ?? '') : words
          for (let n = 0; n < Math.min(across, 100); n++) {
            above[cells.length] = shown
            cells.push(shown)
          }
        }
        return cells
      })
      .filter((row) => row.some((cell) => cell !== ''))
    if (rows.length > 0) {
      const widest = Math.max(...rows.map((row) => row.length))
      add({
        text: '',
        rows: rows.map((row) => [...row, ...Array<string>(widest - row.length).fill('')]),
      })
    }
    for (const found of hanging) await hangingOn(found)
  }

  const flow = async (within: Element): Promise<void> => {
    for (const element of childrenOf(within)) {
      if (element.name === 'w:p') await paragraph(element)
      else if (element.name === 'w:tbl') await table(element)
      else if (element.name === 'w:sdt') {
        const content = childOf(element, 'w:sdtContent')
        if (content) await flow(content)
      } else if (['w:ins', 'w:moveTo', 'w:customXml', 'w:smartTag'].includes(element.name)) {
        await flow(element)
      }
    }
  }
  await flow(body)
  return { _tag: 'flow', pieces, remarks: [...remarks] }
}

/** a target is written from where the document is, or from the top */
const withinWord = (target: string) =>
  target.startsWith('/') ? target.slice(1) : `word/${target}`.replace(/word\/\.\.\//, '')
