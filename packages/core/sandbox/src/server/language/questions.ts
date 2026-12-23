/**
 * An editor's question put to a language server, and its answer read.
 *
 * The protocol leaves a server many ways to say one thing; here is where they
 * become one. A server's answer is somebody else's data: what is not as it
 * should be is left out, not passed on.
 */

import { fileURLToPath } from 'node:url'
import type {
  AnswerTo,
  Completion,
  LanguageAnswer,
  LanguageQuestion,
  TextEdit,
  TextPlace,
  TextRange,
} from '../../language.ts'
import type { LanguageConversation } from '../../module.ts'
import { NothingToSay, type LanguageServerProcess } from './server.ts'

/** as the protocol has them, counted from 0 */
interface Position {
  readonly line: number
  readonly character: number
}
interface Range {
  readonly start: Position
  readonly end: Position
}
interface Edit {
  readonly range: Range
  readonly newText: string
}
interface Location {
  readonly uri?: string
  readonly range?: Range
  /** a link instead */
  readonly targetUri?: string
  readonly targetSelectionRange?: Range
}
type Words = string | { readonly value: string } | null | undefined

/** suggestions beyond these are no help to anybody */
const SUGGESTIONS = 500

const positionOf = ({ line, column }: TextPlace): Position => ({
  line: line - 1,
  character: column - 1,
})
const rangeOf = ({ start, end }: Range): TextRange => ({
  line: start.line + 1,
  column: start.character + 1,
  endLine: end.line + 1,
  endColumn: end.character + 1,
})
const wordsOf = (words: Words): string =>
  (typeof words === 'string' ? words : (words?.value ?? '')).trim()

const DEPRECATED = 1
const SNIPPET = 2

interface Suggestion {
  readonly label: string
  readonly kind?: number
  readonly detail?: string
  readonly documentation?: Words
  readonly insertText?: string
  readonly insertTextFormat?: number
  readonly textEdit?: { readonly newText: string; readonly range?: Range; readonly replace?: Range }
  readonly sortText?: string
  readonly deprecated?: boolean
  readonly tags?: readonly number[]
}

const completionOf = (one: Suggestion, say: (words: string) => string): Completion => {
  const text = one.textEdit?.newText ?? one.insertText ?? one.label
  const range = one.textEdit?.range ?? one.textEdit?.replace
  const words = say(wordsOf(one.documentation))
  return {
    label: one.label,
    kind: one.kind ?? 1,
    ...(one.detail === undefined ? {} : { detail: say(one.detail) }),
    ...(words === '' ? {} : { words }),
    ...(text === one.label ? {} : { text }),
    ...(one.insertTextFormat === SNIPPET ? { snippet: true } : {}),
    ...(range === undefined ? {} : { range: rangeOf(range) }),
    ...(one.sortText === undefined ? {} : { sort: one.sortText }),
  }
}

interface Signatures {
  readonly signatures: readonly {
    readonly label: string
    readonly documentation?: Words
    readonly parameters?: readonly { readonly label: string | readonly [number, number] }[]
    readonly activeParameter?: number
  }[]
  readonly activeSignature?: number
  readonly activeParameter?: number
}

const signatureOf = (
  { signatures, activeSignature, activeParameter }: Signatures,
  say: (words: string) => string,
): AnswerTo<'signature'>['found'] => {
  const one = signatures[activeSignature ?? 0]
  if (one === undefined) return null
  // the parameters are places in the label, which move with every word before
  // them that is said otherwise: so it is said piece by piece
  let label = ''
  let read = 0
  const parameters = (one.parameters ?? []).flatMap(({ label: at }) => {
    const start = typeof at === 'string' ? one.label.indexOf(at, read) : at[0]
    const end = typeof at === 'string' ? start + at.length : at[1]
    if (start < read || end < start) return []
    label += say(one.label.slice(read, start))
    const from = label.length
    label += say(one.label.slice(start, end))
    read = end
    return [[from, label.length] as const]
  })
  label += say(one.label.slice(read))
  const words = say(wordsOf(one.documentation))
  return {
    label,
    parameters,
    active: one.activeParameter ?? activeParameter ?? 0,
    ...(words === '' ? {} : { words }),
  }
}

/** the text with the edits made in it, all of them speaking of it as it is */
const edited = (text: string, edits: readonly Edit[]): string => {
  const starts = [0]
  for (const { index, 0: end } of text.matchAll(/\r\n|\r|\n/g)) starts.push(index + end.length)
  const offset = ({ line, character }: Position): number =>
    Math.min((starts[line] ?? text.length) + character, starts[line + 1] ?? text.length)
  let out = ''
  let read = 0
  const inOrder = edits
    .map(({ range, newText }) => ({ from: offset(range.start), to: offset(range.end), newText }))
    .sort((a, b) => a.from - b.from)
  for (const { from, to, newText } of inOrder) {
    out += text.slice(read, from) + newText
    read = Math.max(read, to)
  }
  return out + text.slice(read)
}

export const answerFrom = async (
  server: LanguageServerProcess,
  { say = (words) => words, laidOut = (text) => text }: LanguageConversation,
  text: string,
  question: LanguageQuestion,
): Promise<LanguageAnswer> => {
  const textDocument = { uri: server.document.uri }
  const here = (uri: string | undefined): boolean => {
    try {
      return uri !== undefined && fileURLToPath(uri) === server.document.path
    } catch {
      return false
    }
  }
  const request = async (method: string, params: object = {}): Promise<unknown> => {
    try {
      return await server.request(`textDocument/${method}`, { textDocument, ...params })
    } catch (error) {
      if (error instanceof NothingToSay) return null
      throw error
    }
  }

  switch (question.ask) {
    case 'complete': {
      const answer = (await request('completion', { position: positionOf(question.at) })) as
        | readonly Suggestion[]
        | { readonly items?: readonly Suggestion[] }
        | null
      const all = Array.isArray(answer)
        ? (answer as readonly Suggestion[])
        : ((answer as { readonly items?: readonly Suggestion[] } | null)?.items ?? [])
      const found = all
        .filter((one) => one.deprecated !== true && one.tags?.includes(DEPRECATED) !== true)
        .slice(0, SUGGESTIONS)
        .map((one) => completionOf(one, say))
      return { ask: 'complete', found }
    }
    case 'explain': {
      const answer = (await request('hover', { position: positionOf(question.at) })) as {
        readonly contents: Words | readonly Words[]
        readonly range?: Range
      } | null
      if (answer === null) return { ask: 'explain', found: null }
      const words = [answer.contents]
        .flat()
        .map((part) => say(wordsOf(part)))
        .filter((part) => part !== '')
        .join('\n\n')
      if (words === '') return { ask: 'explain', found: null }
      const { line, column } = question.at
      const range =
        answer.range === undefined
          ? { line, column, endLine: line, endColumn: column }
          : rangeOf(answer.range)
      return { ask: 'explain', found: { words, range } }
    }
    case 'signature': {
      const answer = (await request('signatureHelp', {
        position: positionOf(question.at),
      })) as Signatures | null
      return { ask: 'signature', found: answer === null ? null : signatureOf(answer, say) }
    }
    case 'define': {
      const answer = await request('definition', { position: positionOf(question.at) })
      const found = ([answer].flat() as readonly (Location | null)[]).find((one) =>
        here(one?.uri ?? one?.targetUri),
      )
      const range = found?.range ?? found?.targetSelectionRange
      return { ask: 'define', found: range === undefined ? null : rangeOf(range) }
    }
    case 'rename': {
      const answer = (await request('rename', {
        position: positionOf(question.at),
        newName: question.to,
      })) as {
        readonly changes?: Readonly<Record<string, readonly Edit[]>>
        readonly documentChanges?: readonly {
          readonly textDocument?: { readonly uri: string }
          readonly edits?: readonly Edit[]
        }[]
      } | null
      const changed: readonly (readonly [string | undefined, readonly Edit[]])[] =
        answer?.documentChanges?.map((one) => [one.textDocument?.uri, one.edits ?? []]) ??
        Object.entries(answer?.changes ?? {})
      // a name that is also written elsewhere is not this text's to change
      const found =
        changed.length > 0 && changed.every(([uri]) => here(uri))
          ? changed.flatMap(([, edits]) =>
              edits.map(({ range, newText }): TextEdit => ({
                range: rangeOf(range),
                text: newText,
              })),
            )
          : null
      return { ask: 'rename', found }
    }
    case 'format': {
      const answer = (await request('formatting', {
        options: { tabSize: 2, insertSpaces: true },
      })) as readonly Edit[] | null
      return { ask: 'format', found: answer === null ? null : laidOut(edited(text, answer)) }
    }
  }
}
