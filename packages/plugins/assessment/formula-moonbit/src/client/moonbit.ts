import {
  compilerIn,
  type FormulaLanguageClient,
} from '@qualy/plugin-assessment-formula/language/client'
import { fieldName } from '../compiler/names.ts'
import { BARE, demonstrationSource } from '../compiler/starter.ts'
import { argumentOf, renamedIn } from '../compiler/uses.ts'
import { helpWords } from './help-words.ts'
import { problemWords } from './problem-words.ts'
import * as m from '#messages'

export const moonbit: FormulaLanguageClient = {
  compile: compilerIn(
    () => new Worker(new URL('./compile.worker.ts', import.meta.url), { type: 'module' }),
  ),
  bare: BARE,
  demonstration: () =>
    demonstrationSource({ worth: m.demonstration_worth(), most: m.demonstration_most() }),
  extension: 'mbt',
  given: (parameter, source) => `${argumentOf(source)}.${fieldName(parameter)}`,
  renamed: renamedIn,
  grammar: async () => (await import('@shikijs/langs/moonbit')).default[0]!,
  editing: {
    comments: { lineComment: '//' },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
    ],
    autoClosingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"', notIn: ['string', 'comment'] },
    ],
    surroundingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"' },
    ],
  },
  problemWords,
  helpWords,
}
