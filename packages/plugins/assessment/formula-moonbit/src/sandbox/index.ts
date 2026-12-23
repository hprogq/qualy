import { languageInSandbox } from '@qualy/plugin-assessment-formula/language/sandbox'

export default languageInSandbox({
  compiler: async () => (await import('./compiler.ts')).compile,
  languageServer: async () => (await import('./language-server.ts')).languageServer(),
})
