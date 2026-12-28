import type { Place } from '@qualy/plugin-documents/document'

// The material as it is worked with: one sheet after another, each a page or
// a picture, with its words in lines that can be named.

export type Clear = 'all' | 'part' | 'none'

export interface SheetLine {
  readonly text: string
  /** where it stands; null where only the sheet is known */
  readonly place: Place | null
}

/** something on a sheet that is no line of words: a stamp, a signature, a correction */
export interface SheetMark {
  readonly kind: string
  readonly text: string
  readonly look: string
  readonly place: Place | null
}

export interface Sheet {
  readonly attachmentId: string
  /** which of the files it is of, from 1, in the order whoever judges sees them */
  readonly file: number
  readonly page: number
  /** how many pages that file has */
  readonly pages: number
  readonly clear: Clear
  readonly lines: readonly SheetLine[]
  readonly marks: readonly SheetMark[]
  /** a jpeg in base64; null for words that have no look of their own */
  readonly picture: string | null
}

/** a line's name: the sheet's place among all of them, and the line's on it, each from 1 */
export const lineId = (sheet: number, line: number) => `${sheet + 1}-${line + 1}`

export interface Located {
  readonly sheet: Sheet
  readonly line: SheetLine
}

/** the lines somebody named, those there are */
export const named = (sheets: readonly Sheet[], ids: readonly string[]): readonly Located[] =>
  ids.flatMap((id) => {
    const [, sheet, line] = /^\s*(\d+)\s*[-–—]\s*(\d+)\s*$/.exec(id) ?? []
    const found = sheets[Number(sheet) - 1]
    const at = found?.lines[Number(line) - 1]
    return found && at ? [{ sheet: found, line: at }] : []
  })

export const allWords = (sheets: readonly Sheet[]): string =>
  sheets.flatMap(({ lines, marks }) => [...lines, ...marks].map(({ text }) => text)).join('\n')

/** long runs of figures are miscounted by whoever reads them at a glance */
const LONG_FIGURES = /\d{9,}/g
const MOST_FIGURES = 6

/** the material as a question carries it: every sheet's lines by their names, then what is on it besides */
export const written = (sheets: readonly Sheet[]): string =>
  sheets
    .map((sheet, n) => {
      const { file, page, pages, lines, marks } = sheet
      const head =
        pages > 1 ? `### 材料 ${n + 1}（文件 ${file} 的第 ${page} 页）` : `### 材料 ${n + 1}`
      const figures = [
        ...new Set(
          lines
            .map(({ text }) => text)
            .join('\n')
            .match(LONG_FIGURES) ?? [],
        ),
      ].slice(0, MOST_FIGURES)
      return [
        head,
        lines.map(({ text }, at) => `${lineId(n, at)} ${text}`).join('\n') || '（没有文字）',
        ...(marks.length > 0
          ? [
              `文字以外：${marks
                .map(({ kind, text, look }) => `${kind}${text ? `「${text}」` : ''}（${look}）`)
                .join('；')}`,
            ]
          : []),
        ...(figures.length > 0
          ? [
              `编号逐位：${figures
                .map(
                  (one) => `${one}＝${[...one].map((digit, at) => `${at + 1}:${digit}`).join(' ')}`,
                )
                .join('；')}`,
            ]
          : []),
      ].join('\n')
    })
    .join('\n\n')
