import type { SandboxModule } from '@qualy/sandbox/module'

export default {
  tool: async () => (await import('./tool.ts')).open,
  // files come in by the hundred on the evening of a deadline, and nobody waits
  toolProcess: { waiting: 64 },
} satisfies SandboxModule
