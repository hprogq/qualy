import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { build, type Plugin } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { qualyScriptFunctions } from '../src/script-function.ts'

// A project of its own, with one installed package that is a script of the old
// kind: it keeps count of what it was asked, looks around itself, and has the
// spelling a minifier would not leave alone.

const SCRIPT = `// Generated, and   spaced by hand
var asked = 0 ;
module.exports.ask = function ( ) { asked = asked + 1 ; console.log( asked ) ; return [ asked , typeof process , globalThis.name ] }
`

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-script-function-'))
const write = (file: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  fs.writeFileSync(path.join(root, file), text)
}

/** what a build of `entry` writes, by file name */
const built = async (entry: string): Promise<ReadonlyMap<string, string>> => {
  const plugins = (): Plugin[] => [qualyScriptFunctions()]
  await build({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: plugins(),
    worker: { format: 'es', plugins },
    build: { outDir: `dist-${entry}`, rolldownOptions: { input: path.join(root, `${entry}.js`) } },
  })
  const directory = path.join(root, `dist-${entry}`, 'assets')
  return new Map(
    fs.readdirSync(directory).map((name) => {
      const file = path.join(directory, name)
      return [file, fs.readFileSync(file, 'utf8')]
    }),
  )
}

beforeAll(() => {
  write('package.json', '{ "name": "project", "type": "module" }')
  write('node_modules/counter/package.json', '{ "name": "counter", "main": "./counter.cjs" }')
  write('node_modules/counter/counter.cjs', SCRIPT)
  write('page.js', `import load from 'counter?as-function'\nload().then(console.log)\n`)
  write(
    'opener.js',
    `new Worker(new URL('./inside.worker.js', import.meta.url), { type: 'module' })\n`,
  )
  write('inside.worker.js', `import load from 'counter?as-function'\nload().then(postMessage)\n`)
})
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

describe('a script as a function', () => {
  it.each(['page', 'opener'])('leaves its bytes alone, whoever asks for it: %s', async (entry) => {
    const files = await built(entry)
    const [file] = [...files].filter(([, text]) => text.includes('module.exports')).flat()
    expect(files.get(file!)).toContain(SCRIPT)

    type Asked = readonly [asked: number, process: string, name: string]
    const { default: run } = (await import(pathToFileURL(file!).href)) as {
      default: (module: { exports: { ask?: () => Asked } }, around: object, console: object) => void
    }
    const said: unknown[] = []
    const started = () => {
      const module: { exports: { ask?: () => Asked } } = { exports: {} }
      run(module, { name: 'given' }, { log: (words: unknown) => said.push(words) })
      return module.exports.ask!
    }
    // each copy counts for itself and sees what it is given
    const one = started()
    expect(one()).toEqual([1, 'undefined', 'given'])
    expect(one()).toEqual([2, 'undefined', 'given'])
    expect(started()()).toEqual([1, 'undefined', 'given'])
    expect(said).toEqual([1, 2, 1])
  })
})
