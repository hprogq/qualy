import type { Look, Opened, Piece, Remark } from '../document.ts'
import { archiveOf } from './archive.ts'
import { Numbering, numberedOf, type Numbered } from './numbering.ts'
import { Album, even, type Pictures, targetsOf } from './office.ts'
import { allOf, childOf, childrenOf, elementsOf, wordsIn, type Element } from './xml.ts'

// A text document as the words a reader sees, in their order.
//
// Not everything in the file is such a word. Some were taken out by a change
// nobody accepted, some are hidden, a text box is written twice for programs
// of two ages, and the head and foot of a page belong to no place in the
// text. What is left out on somebody's behalf is said.

interface Style {
  readonly name: string
  readonly basedOn: string | undefined
  readonly numbered: Numbered | undefined
  readonly outline: number | undefined
  readonly size: number | undefined
  readonly face: string | undefined
  readonly bold: boolean | undefined
  readonly centred: boolean | undefined
}

/** the letters words are set in, and whether they lean or have a line under them */
const faceOf = (properties: Element | undefined): string | undefined => {
  const letters = childOf(properties, 'w:rFonts')?.attributes ?? {}
  const name = ['w:eastAsia', 'w:ascii', 'w:hAnsi', 'w:eastAsiaTheme', 'w:asciiTheme']
    .flatMap((kind) => letters[kind] ?? [])
    .at(0)
  const done = ['w:i', 'w:u'].filter((kind) => {
    const one = childOf(properties, kind)
    return one !== undefined && !['0', 'false', 'none'].includes(one.attributes['w:val'] ?? '1')
  })
  return name === undefined && done.length === 0 ? undefined : [name ?? '', ...done].join(' ')
}

/** how a run or a style sets its words: sizes are counted in halves of a point */
const setOf = (properties: Element | undefined) => {
  const size = Number(childOf(properties, 'w:sz')?.attributes['w:val'])
  const bold = childOf(properties, 'w:b')
  return {
    size: Number.isFinite(size) && size > 0 ? size / 2 : undefined,
    face: faceOf(properties),
    bold:
      bold === undefined ? undefined : !['0', 'false'].includes(bold.attributes['w:val'] ?? '1'),
  }
}

const centredOf = (properties: Element | undefined): boolean | undefined => {
  const side = childOf(properties, 'w:jc')?.attributes['w:val']
  return side === undefined ? undefined : side === 'center'
}

/** what a paragraph came to, with what hangs on it and has no place of its own in the words */
interface Read {
  words: string
  notes: string[]
  boxes: Element[]
  pictures: string[]
  /** each stretch of words set in one way, and how many letters it has */
  runs: {
    readonly letters: number
    readonly size?: number
    readonly face?: string
    readonly bold?: boolean
  }[]
}

export const openWord = async (file: Uint8Array, picture: Pictures): Promise<Opened> => {
  const archive = archiveOf(file)
  const remarks = new Set<Remark>()
  const album = new Album(archive, picture, remarks)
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
          ...setOf(childOf(style, 'w:rPr')),
          centred: centredOf(properties),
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
  const targets = targetsOf(archive, 'word/document.xml')
  const usual = setOf(
    childOf(allOf(elementsOf(archive.text('word/styles.xml')), 'w:rPrDefault')[0], 'w:rPr'),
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
          else {
            const before = into.words.length
            read(child, into)
            const letters = into.words.slice(before).trim().length
            const { size, face, bold } = setOf(childOf(child, 'w:rPr'))
            if (letters > 0) {
              into.runs.push({
                letters,
                ...(size === undefined ? {} : { size }),
                ...(face === undefined ? {} : { face }),
                ...(bold === undefined ? {} : { bold }),
              })
            }
          }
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
    read(element, { words: '', notes: [], boxes: [], pictures: [], runs: [] })

  /** how a paragraph is set: by its own words first, then by its style, then as all of the file is */
  const lookOf = (
    { runs }: Read,
    style: string | undefined,
    properties: Element | undefined,
  ): Look | undefined => {
    const all = runs.reduce((sum, { letters }) => sum + letters, 0)
    const sizes = new Map<number, number>()
    const own = inherited(style, (one) => one.size) ?? usual.size
    const usually = inherited(style, (one) => one.face) ?? usual.face ?? ''
    const faces = new Set(runs.map(({ face = usually }) => face))
    let heavy = 0
    const plainly = inherited(style, (one) => one.bold) ?? usual.bold ?? false
    for (const { letters, size = own, bold = plainly } of runs) {
      if (size !== undefined) sizes.set(size, (sizes.get(size) ?? 0) + letters)
      if (bold) heavy += letters
    }
    const [size] = [...sizes].toSorted(([, a], [, b]) => b - a)[0] ?? []
    const bold = all > 0 && heavy === all
    const centred = centredOf(properties) ?? inherited(style, (one) => one.centred) ?? false
    return size === undefined && !bold && !centred
      ? undefined
      : {
          ...(size === undefined ? {} : { size }),
          ...(faces.size === 1 && !faces.has('') ? { face: [...faces][0]! } : {}),
          ...(bold ? { bold } : {}),
          ...(centred ? { centred } : {}),
        }
  }

  const pieces: Piece[] = []
  let at = 0
  const add = (piece: Omit<Piece, 'part' | 'at'>) => {
    at += 1
    pieces.push({ part: 1, at, ...piece })
  }

  const hangingOn = async ({ boxes, pictures: ids }: Read) => {
    for (const id of ids) {
      const made = await album.take(targets.get(id))
      if (made !== null) add({ text: '', picture: made })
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
      const look = lookOf(found, style, properties)
      add({
        text: number === '' ? words : `${number} ${words}`,
        // nine is what the program calls the body of the text
        ...(level !== undefined && level < 10 ? { level } : {}),
        ...(look ? { look } : {}),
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
      add({ text: '', rows: even(rows) })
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
