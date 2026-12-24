declare module '@moonbit/moonc-worker?as-function' {
  import type { CompilerScript } from '../compiler/start.ts'

  const load: () => Promise<CompilerScript>
  export default load
}
