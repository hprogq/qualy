import { XMLParser } from 'fast-xml-parser'

// A little of xml: elements in their order, which is what office files are
// about and what most readers of xml throw away.

export interface Element {
  readonly name: string
  readonly attributes: Readonly<Record<string, string>>
  readonly children: readonly (Element | string)[]
}

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '',
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
})

type Raw = Record<string, unknown>

const elementOf = (raw: Raw): Element | string | null => {
  if ('#text' in raw) return String(raw['#text'])
  const name = Object.keys(raw).find((key) => key !== ':@')
  if (name === undefined || name.startsWith('?')) return null
  return {
    name,
    attributes: (raw[':@'] ?? {}) as Record<string, string>,
    children: (raw[name] as Raw[]).flatMap((child) => elementOf(child) ?? []),
  }
}

/**
 * What stands at the top of a part; nothing where there is no such part.
 *
 * No program writes a document type into one. A file that has it wants
 * something of the reader, and is not read.
 */
export const elementsOf = (text: string | null): readonly Element[] => {
  if (text === null) return []
  if (/<!DOCTYPE/i.test(text)) throw new Error('a part declares a document type')
  return (parser.parse(text) as Raw[]).flatMap((raw) => {
    const element = elementOf(raw)
    return element === null || typeof element === 'string' ? [] : [element]
  })
}

export const childrenOf = (element: Element | undefined): readonly Element[] =>
  (element?.children ?? []).filter((child) => typeof child !== 'string')

export const childOf = (element: Element | undefined, name: string): Element | undefined =>
  childrenOf(element).find((child) => child.name === name)

/** every one of that name below, those inside one another excepted */
export const allOf = (within: readonly Element[], name: string): readonly Element[] =>
  within.flatMap((element) =>
    element.name === name ? [element] : allOf(childrenOf(element), name),
  )

export const wordsIn = (element: Element | undefined): string =>
  (element?.children ?? []).filter((child) => typeof child === 'string').join('')
