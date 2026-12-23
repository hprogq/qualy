import { languageInSandbox } from '../language/sandbox.ts'
import { compilePlain } from './plain.ts'

// what the plugin of the language in `./plain.ts` would have as its `./sandbox`

export default languageInSandbox({ compiler: async () => compilePlain })
