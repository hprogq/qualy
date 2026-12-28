import { fileURLToPath } from 'node:url'
import type { Json, SandboxModule } from '../../src/module.ts'
import { FRAME_BYTES } from '../../src/protocol.ts'

// What a plugin might bring: a tool that does as it is told, and a language
// server that answers by what the text says (./language-server.ts).

const brought: SandboxModule = {
  tool: () =>
    Promise.resolve((request: Json): Json => {
      switch (request) {
        case 'throw':
          throw new Error('a defect of the tool')
        case 'hang':
          for (;;) continue
        case 'long':
          return 'x'.repeat(FRAME_BYTES)
        case 'look around':
          return Object.keys(process.env)
        default:
          return { heard: request }
      }
    }),
  languageServer: () =>
    Promise.resolve({
      conversation: (about: Json) => ({
        command: process.execPath,
        args: [fileURLToPath(new URL('./language-server.ts', import.meta.url))],
        env: { ONLY: 'this' },
        // node sets aside a good deal more than it uses
        memoryMb: 4096,
        language: 'plain',
        document: 'here/text.txt',
        files: { 'here/about.json': JSON.stringify(about) },
        say: (words) => words.replaceAll('@far.', ''),
        laidOut: (text) => text.replaceAll('---\n', ''),
      }),
    }),
}

export default brought
