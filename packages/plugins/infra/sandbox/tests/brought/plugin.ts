import type { SandboxModule } from '@qualy/sandbox/module'

const brought: SandboxModule = {
  tool: () =>
    Promise.resolve((request) => {
      if (request === 'hang') for (;;) continue
      return { heard: request }
    }),
}

export default brought
