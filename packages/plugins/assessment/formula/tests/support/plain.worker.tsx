import { serveCompiler } from '@qualy/plugin-assessment-formula/language/worker'
import { compilePlain } from '../../src/testkit/plain.ts'

// The language of these tests as a page has it, with two sources more: one
// it never comes to an end with, and one it falls over.
serveCompiler(async () => (formula) => {
  if (formula.source === 'compile forever') for (;;);
  if (formula.source === 'compile badly') throw new Error('on purpose')
  return compilePlain(formula)
})
