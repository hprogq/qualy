import {
  compilerIn,
  type FormulaLanguageClient,
} from '@qualy/plugin-assessment-formula/language/client'
import { starterSource } from '../compiler/starter.ts'
import { helpWords } from './help-words.ts'
import { problemWords } from './problem-words.ts'

export const moonbit: FormulaLanguageClient = {
  compile: compilerIn(
    () => new Worker(new URL('./compile.worker.ts', import.meta.url), { type: 'module' }),
  ),
  starter: starterSource,
  extension: 'mbt',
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
