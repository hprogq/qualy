import { serveCompiler } from '@qualy/plugin-assessment-formula/language/worker'
import { compilePlain } from '@qualy/plugin-assessment-formula/testkit/plain'

// The language these tests write formulas in, compiled where a page has it.
serveCompiler(async () => compilePlain)
