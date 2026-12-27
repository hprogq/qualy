import type { SupportedLocale } from '@qualy/i18n-contract'
import type { ApiResult } from '@qualy/web-runtime/api'
import { orgTypesInOrder } from '@qualy/org-contract'
import type { directoryApi } from '../api.ts'

// One import while it is being put together: which columns say what, and what
// kinds of unit the rows name on the way down from the one they stand under.

export type Options = ApiResult<typeof directoryApi, 'directory', 'getUserImportOptions'>
export type Workbook = ApiResult<typeof directoryApi, 'directory', 'inspectUserImportUpload'>
export type Preview = ApiResult<typeof directoryApi, 'directory', 'previewUserImport'>
export type Header = Workbook['table']['headers'][number]

export interface Uploaded {
  readonly attachmentId: string
  readonly filename: string
}

/** what a column may hold: who somebody is, or a level of where they stand */
export const NAME = 'name'
export const NUMBER = 'number'

/** the kinds of unit that may stand below one of this kind, from the top down */
export const levelsBelow = (
  { orgTypes, rules }: Pick<Options, 'orgTypes' | 'rules'>,
  orgTypeId: string | undefined,
): Options['orgTypes'] => {
  const below = new Set<string>()
  const open = orgTypeId === undefined ? [] : [orgTypeId]
  while (open.length > 0) {
    const from = open.pop()!
    for (const { parentTypeId, childTypeId } of rules) {
      if (parentTypeId !== from || below.has(childTypeId)) continue
      below.add(childTypeId)
      open.push(childTypeId)
    }
  }
  return orgTypesInOrder(orgTypes, rules).filter(({ id }) => below.has(id))
}

const plain = (words: string) => words.trim().toLowerCase()

/**
 * Which column says what, as far as its heading tells: the heading that is one
 * of the words, or else the first that has one in it, the words in the order
 * they are given.
 */
export const readColumns = (
  headers: readonly Header[],
  wanted: readonly { readonly key: string; readonly words: readonly string[] }[],
): ReadonlyMap<string, string> => {
  const found = new Map<string, string>()
  const taken = new Set<string>()
  const pass = (fits: (heading: string, word: string) => boolean) => {
    for (const { key, words } of wanted) {
      if (found.has(key)) continue
      const at = words
        .filter((word) => word !== '')
        .map((word) =>
          headers.find(({ column, text }) => !taken.has(column) && fits(plain(text), plain(word))),
        )
        .find((header) => header !== undefined)
      if (at === undefined) continue
      found.set(key, at.column)
      taken.add(at.column)
    }
  }
  pass((heading, word) => heading === word)
  pass((heading, word) => heading.includes(word))
  return found
}

/**
 * What a heading may call somebody's name and number, whatever language the
 * page is in and whatever the tenant calls the number itself.
 */
export const NAME_WORDS = ['姓名', '名字', 'name']
export const NUMBER_WORDS = ['学号', '工号', '编号', 'student id', 'staff id', 'number']

/** the letters a spreadsheet heads its columns with, as far as the last that is used */
export const lettersTo = (last: string): readonly string[] => {
  const letters: string[] = []
  for (let at = 1; ; at += 1) {
    let name = ''
    for (let rest = at; rest > 0; rest = Math.floor((rest - 1) / 26)) {
      name = String.fromCharCode(65 + ((rest - 1) % 26)) + name
    }
    letters.push(name)
    if (name === last || letters.length >= 200) return letters
  }
}

export type Locale = SupportedLocale
