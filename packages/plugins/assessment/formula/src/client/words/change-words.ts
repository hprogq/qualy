import type { FormulaChanges, Tally } from '../../changes.ts'
import * as m from '#messages'

// What one state of a formula changes in another, in a few words.

/** how many of a kind came, changed and went; null where none did */
export const tallyWords = (
  { added, changed, removed }: Tally,
  words: {
    readonly added: (told: { count: number }) => string
    readonly changed: (told: { count: number }) => string
    readonly removed: (told: { count: number }) => string
  },
): string | null => {
  const said = [
    added > 0 ? words.added({ count: added }) : null,
    changed > 0 ? words.changed({ count: changed }) : null,
    removed > 0 ? words.removed({ count: removed }) : null,
  ].filter((one) => one !== null)
  return said.length === 0 ? null : said.join(m.words_and())
}

const COUNT = {
  added: m.change_added,
  changed: m.change_changed,
  removed: m.change_removed,
} as const
const LINES = {
  added: m.change_linesAdded,
  changed: m.change_linesChanged,
  removed: m.change_linesRemoved,
} as const
const PARAMETERS = {
  added: m.change_parametersAdded,
  changed: m.change_parametersChanged,
  removed: m.change_parametersRemoved,
} as const
const EXAMPLES = {
  added: m.change_examplesAdded,
  changed: m.change_examplesChanged,
  removed: m.change_examplesRemoved,
} as const

/** each part by itself, under the name of the part */
export const partWords = (changes: FormulaChanges) => ({
  code: changes.code === 0 ? null : m.change_places({ count: changes.code }),
  parameters:
    tallyWords(changes.parameters, COUNT) ?? (changes.parametersMoved ? m.change_moved() : null),
  examples: tallyWords(changes.examples, LINES),
})

/** all of it in one line; null where nothing differs */
export const changeWords = (changes: FormulaChanges): string | null => {
  const said = [
    changes.code === 0 ? null : m.change_code({ count: changes.code }),
    tallyWords(changes.parameters, PARAMETERS) ??
      (changes.parametersMoved ? m.change_parametersMoved() : null),
    tallyWords(changes.examples, EXAMPLES),
  ].filter((one) => one !== null)
  return said.length === 0 ? null : said.join(m.words_and())
}
