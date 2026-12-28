import type { Look, Opened, Piece, Remark } from '../document.ts'
import { archiveOf } from './archive.ts'
import { written } from './numbering.ts'
import { Album, even, type Pictures, targetsOf } from './office.ts'
import { allOf, childOf, childrenOf, elementsOf, wordsIn, type Element } from './xml.ts'

// Slides as the words on them, one slide after the other, each from its title
// down. A slide has no lines and no order but where its boxes stand.

/** the numbers a paragraph of a slide may be told to count with, by the names the standard has for them */
const COUNTS: Readonly<Record<string, readonly [format: string, around: string]>> = {
  arabicPeriod: ['decimal', '%.'],
  arabicParenR: ['decimal', '%)'],
  arabicParenBoth: ['decimal', '(%)'],
  arabicPlain: ['decimal', '%'],
  alphaLcPeriod: ['lowerLetter', '%.'],
  alphaLcParenR: ['lowerLetter', '%)'],
  alphaLcParenBoth: ['lowerLetter', '(%)'],
  alphaUcPeriod: ['upperLetter', '%.'],
  alphaUcParenR: ['upperLetter', '%)'],
  alphaUcParenBoth: ['upperLetter', '(%)'],
  romanLcPeriod: ['lowerRoman', '%.'],
  romanLcParenR: ['lowerRoman', '%)'],
  romanUcPeriod: ['upperRoman', '%.'],
  romanUcParenR: ['upperRoman', '%)'],
  circleNumDbPlain: ['decimalEnclosedCircle', '%'],
  circleNumWdWhitePlain: ['decimalEnclosedCircle', '%'],
  ea1ChsPeriod: ['chineseCounting', '%、'],
  ea1ChsPlain: ['chineseCounting', '%'],
  ea1ChtPeriod: ['chineseCounting', '%、'],
  ea1JpnChsDbPeriod: ['chineseCounting', '%、'],
}

const sizeOf = (properties: Element | undefined): number | undefined => {
  const size = Number(properties?.attributes['sz'])
  return Number.isFinite(size) && size > 0 ? size / 100 : undefined
}

/** the words of a paragraph, with the breaks inside it */
const wordsOf = (paragraph: Element): string =>
  childrenOf(paragraph)
    .map((child) =>
      child.name === 'a:br'
        ? '\n'
        : child.name === 'a:r' || child.name === 'a:fld'
          ? wordsIn(childOf(child, 'a:t'))
          : '',
    )
    .join('')

/** the letters a run is set in, and whether they lean or have a line under them */
const faceOf = (properties: Element | undefined): string => {
  const name =
    childOf(properties, 'a:ea')?.attributes['typeface'] ??
    childOf(properties, 'a:latin')?.attributes['typeface'] ??
    ''
  const leans = properties?.attributes['i'] === '1' ? ['i'] : []
  const lined = (properties?.attributes['u'] ?? 'none') === 'none' ? [] : ['u']
  return [name, ...leans, ...lined].join(' ').trim()
}

const lookOf = (paragraph: Element): Look | undefined => {
  const runs = childrenOf(paragraph).filter(
    (child) => child.name === 'a:r' && wordsIn(childOf(child, 'a:t')).trim() !== '',
  )
  const properties = runs.map((run) => childOf(run, 'a:rPr'))
  const size = Math.max(0, ...properties.map((one) => sizeOf(one) ?? 0))
  const bold = runs.length > 0 && properties.every((one) => one?.attributes['b'] === '1')
  const centred = childOf(paragraph, 'a:pPr')?.attributes['algn'] === 'ctr'
  const faces = new Set(properties.map(faceOf))
  const [face = ''] = faces
  return size > 0 || bold || centred || (faces.size === 1 && face !== '')
    ? {
        ...(size > 0 ? { size } : {}),
        ...(faces.size === 1 && face !== '' ? { face } : {}),
        ...(bold ? { bold } : {}),
        ...(centred ? { centred } : {}),
      }
    : undefined
}

interface Box {
  readonly element: Element
  readonly title: boolean
  readonly top: number
  readonly left: number
}

/** everything on a slide that stands somewhere, those of a group where the group stands */
const boxesOf = (tree: Element | undefined): readonly Box[] =>
  childrenOf(tree).flatMap((element): readonly Box[] => {
    if (element.name === 'p:grpSp') return boxesOf(element)
    if (!['p:sp', 'p:pic', 'p:graphicFrame'].includes(element.name)) return []
    const place = allOf([element], 'a:off')[0]?.attributes
    const role = allOf([element], 'p:ph')[0]?.attributes['type'] ?? ''
    // the date, the number and the foot of a slide are no words of it
    if (['dt', 'sldNum', 'ftr'].includes(role)) return []
    return [
      {
        element,
        title: role === 'title' || role === 'ctrTitle',
        top: Number(place?.['y'] ?? 0),
        left: Number(place?.['x'] ?? 0),
      },
    ]
  })

export const openSlides = async (file: Uint8Array, picture: Pictures): Promise<Opened> => {
  const archive = archiveOf(file)
  const remarks = new Set<Remark>()
  const album = new Album(archive, picture, remarks)
  const show = 'ppt/presentation.xml'
  const places = targetsOf(archive, show)
  const order = allOf(elementsOf(archive.text(show)), 'p:sldId')
  if (order.length === 0) return { _tag: 'broken' }
  const pieces: Piece[] = []
  for (const [n, { attributes }] of order.entries()) {
    const part = places.get(attributes['r:id'] ?? '')
    const slide = part === undefined ? undefined : elementsOf(archive.text(part))[0]
    if (part === undefined || slide === undefined) continue
    if (slide.attributes['show'] === '0') {
      remarks.add('hidden-parts-left-out')
      continue
    }
    let at = 0
    const add = (piece: Omit<Piece, 'part' | 'at'>) => {
      at += 1
      pieces.push({ part: n + 1, at, ...piece })
    }
    const targets = targetsOf(archive, part)
    const boxes = boxesOf(childOf(childOf(slide, 'p:cSld'), 'p:spTree')).toSorted(
      (a, b) => Number(b.title) - Number(a.title) || a.top - b.top || a.left - b.left,
    )
    for (const { element, title } of boxes) {
      const table = allOf([element], 'a:tbl')[0]
      if (table !== undefined) {
        const rows = even(tableOf(table)).filter((row) => row.some((cell) => cell !== ''))
        if (rows.length > 0) add({ text: '', rows })
        continue
      }
      if (element.name === 'p:pic') {
        const made = await album.take(
          targets.get(allOf([element], 'a:blip')[0]?.attributes['r:embed'] ?? ''),
        )
        if (made !== null) add({ text: '', picture: made })
        continue
      }
      const counts = new Map<string, number>()
      for (const paragraph of childrenOf(childOf(element, 'p:txBody')).filter(
        ({ name }) => name === 'a:p',
      )) {
        const words = wordsOf(paragraph).trim()
        const properties = childOf(paragraph, 'a:pPr')
        const depth = Number(properties?.attributes['lvl'] ?? 0)
        const counting = childOf(properties, 'a:buAutoNum')?.attributes
        for (const key of counts.keys()) {
          const [of] = key.split(' ')
          // a deeper list begins anew under what comes next
          if (Number(of) > depth || (counting === undefined && Number(of) === depth))
            counts.delete(key)
        }
        if (words === '') continue
        const look = lookOf(paragraph)
        add({
          text: numberOf(counts, depth, counting) + words,
          ...(title ? { level: 1 } : {}),
          ...(look ? { look } : {}),
        })
      }
    }
    const notes = [...targets.values()].find((target) => target.includes('notesSlide'))
    const said = notes === undefined ? [] : notesOf(elementsOf(archive.text(notes))[0])
    const first = pieces.findIndex((piece) => piece.part === n + 1)
    if (said.length > 0 && first !== -1) pieces[first] = { ...pieces[first]!, notes: said }
  }
  return { _tag: 'flow', pieces, remarks: [...remarks] }
}

const numberOf = (
  counts: Map<string, number>,
  depth: number,
  counting: Readonly<Record<string, string>> | undefined,
): string => {
  if (counting === undefined) return ''
  const kind = counting['type'] ?? 'arabicPeriod'
  const key = `${String(depth)} ${kind}`
  const value = (counts.get(key) ?? Number(counting['startAt'] ?? 1) - 1) + 1
  counts.set(key, value)
  const [format, around] = COUNTS[kind] ?? ['decimal', '%.']
  return `${around.replace('%', written(format, value))} `
}

/** a cell that spans several stands in each of them, across and down */
const tableOf = (table: Element): string[][] => {
  const above: string[] = []
  return allOf([table], 'a:tr').map((row) => {
    const cells: string[] = []
    for (const cell of childrenOf(row).filter(({ name }) => name === 'a:tc')) {
      const at = cells.length
      const own = allOf([cell], 'a:p')
        .map((one) => wordsOf(one).trim())
        .filter((one) => one !== '')
        .join('\n')
      const shown =
        cell.attributes['hMerge'] === '1'
          ? (cells[at - 1] ?? '')
          : cell.attributes['vMerge'] === '1'
            ? (above[at] ?? '')
            : own
      above[at] = shown
      cells.push(shown)
    }
    return cells
  })
}

/** what whoever shows the slides says to them, which stands under each */
const notesOf = (notes: Element | undefined): readonly string[] =>
  boxesOf(childOf(childOf(notes, 'p:cSld'), 'p:spTree'))
    .flatMap(({ element }) => allOf([element], 'a:p'))
    .map((one) => wordsOf(one).trim())
    .filter((one) => one !== '')
