import load from '@moonbit/moonc-worker?as-function'
import { serveCompiler } from '@qualy/plugin-assessment-formula/language/worker'
import { compileFormula, libraryFrom, startedCompiler, type Library } from '../compiler/index.ts'

const library = async (): Promise<Library> => {
  const { ok, status, body } = await fetch(
    new URL('../../library/compiler.library.gzip', import.meta.url),
  )
  if (!ok || body === null) throw new Error(`the library was answered with ${String(status)}`)
  const unpacked = new Response(body.pipeThrough(new DecompressionStream('gzip')))
  return libraryFrom(new Uint8Array(await unpacked.arrayBuffer()))
}

serveCompiler(async () => {
  const [script, known] = await Promise.all([load(), library()])
  return (formula) => compileFormula(startedCompiler(script), known, formula)
})
