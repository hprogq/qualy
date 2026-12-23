import type { SandboxModule } from '../../src/module.ts'

/** a plugin whose server this machine does not have, and that has no tool */
const brought: SandboxModule = { languageServer: () => Promise.resolve(null) }

export default brought
