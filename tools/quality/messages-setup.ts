import { compileMessages } from '../../packages/build/messages/src/compile.ts'

// The node suite's global setup: code under test imports #messages, which is
// generated from the packages' messages/*.json.
//
// In the layout a backend in development writes, because some suites start a
// real one: it compiles into this same tree, and a tree in the other layout
// would lose its five thousand message modules under whichever test was
// loading them. A dev server beside the suite keeps its files for the same
// reason.
export default async function setup(): Promise<void> {
  await compileMessages({ all: true, outputStructure: 'locale-modules' })
}
