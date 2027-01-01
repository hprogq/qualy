import type { SupportedLocale } from '@qualy/i18n-contract'
import { isText, render, type Text } from '@qualy/text'
import type { ResultCard } from '../capability.ts'
import type { Shown } from '../view.ts'
import type { Message } from './db.ts'
import { cardNumberOf } from './log.ts'

// What a read found, to be looked at (docs/architecture/assistant.md, 7.6).
//
// The ability says what there is to see of its result, and the number is the
// platform's: a model puts `[its title](card:3)` on a line of its own, and
// the card stands there. It is worked out again from the kept result whenever
// the conversation is read, in the language it is read in.

/** rows and things beyond this are on the page that has all of them */
const MOST = 8

export const cardAddress = (card: number) => `card:${String(card)}`
export const nextCard = (rows: readonly Pick<Message, 'artifact'>[]) =>
  rows.reduce((last, row) => Math.max(last, cardNumberOf(row) ?? 0), 0) + 1

export const shownAs = (
  number: number,
  { title, note, blocks, page }: ResultCard,
  locale: SupportedLocale,
): Shown => {
  const say = (words: Text | string | number) =>
    isText(words) ? render(words, { locale }) : String(words)
  const maybe = (words: Text | string | number | undefined) =>
    words === undefined ? null : say(words)
  /** how many there are in all, where not all of them stand here */
  const beyond = (many: number, total = many) => (total > Math.min(many, MOST) ? total : null)
  return {
    number,
    title: say(title),
    note: maybe(note),
    blocks: blocks.map((block) => {
      switch (block.kind) {
        case 'figures':
          return {
            kind: 'figures',
            items: block.items.map(({ label, value, note }) => ({
              label: say(label),
              value: say(value),
              note: maybe(note),
            })),
          }
        case 'parts':
          return {
            kind: 'parts',
            items: block.items.map(({ label, count, tone }) => ({
              label: say(label),
              count,
              tone,
            })),
          }
        case 'things':
          return {
            kind: 'things',
            items: block.items.slice(0, MOST).map(({ name, about, end, due = false, object }) => ({
              name: say(name),
              about: maybe(about),
              end: maybe(end),
              due,
              object:
                object?.id === undefined
                  ? null
                  : { type: object.type, id: object.id, within: object.within ?? null },
            })),
            total: beyond(block.items.length, block.total),
          }
        case 'table':
          return {
            kind: 'table',
            columns: block.columns.map(say),
            rows: block.rows.slice(0, MOST).map((row) => row.map(say)),
            total: beyond(block.rows.length, block.total),
          }
      }
    }),
    page: page
      ? {
          id: page.id,
          object: page.object ?? null,
          within: page.within ?? null,
          view: page.view ?? null,
        }
      : null,
  }
}
