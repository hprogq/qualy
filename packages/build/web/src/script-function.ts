import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import type { Plugin } from 'vite'

// Somebody else's script, to be run more than once.
//
// A package asked for with `?as-function` behind its name is the file it names
// for `require`, as a function of everything that file looks for around itself -
// what node makes of it. Whoever calls it decides what the script gets to
// see, and every call is a copy that knows nothing of the one before, which a
// module, evaluated once for as long as a page is open, cannot give. The
// script runs as strict code, being inside a module.
//
// Its bytes stay the ones its authors published: written out between a head
// and a tail and served as a file of their own, past the bundler and the
// minifier. What runs is what was installed.

const QUERY = '?as-function'
const HEAD = 'export default function (module, globalThis, console, process, require) {\n'
const TAIL = '\n}\n'

/** `load()` resolves to the function; a build needs this among its worker plugins as well */
export const qualyScriptFunctions = (): Plugin => {
  let directory = ''
  return {
    name: 'qualy-script-functions',
    enforce: 'pre',
    configResolved(config) {
      directory = path.join(config.cacheDir, 'qualy-script-functions')
    },
    resolveId(id, importer) {
      if (!id.endsWith(QUERY) || importer === undefined) return undefined
      return `\0${createRequire(importer).resolve(id.slice(0, -QUERY.length))}${QUERY}`
    },
    load(id) {
      if (!id.startsWith('\0') || !id.endsWith(QUERY)) return undefined
      const whole = HEAD + fs.readFileSync(id.slice(1, -QUERY.length), 'utf8') + TAIL
      const name = createHash('sha256').update(whole).digest('hex').slice(0, 16)
      const file = path.join(directory, `${name}.js`)
      if (!fs.existsSync(file)) {
        fs.mkdirSync(directory, { recursive: true })
        fs.writeFileSync(file, whole)
      }
      return [
        `import address from ${JSON.stringify(`${file.replaceAll('\\', '/')}?url&no-inline`)}`,
        'export default () => import(/* @vite-ignore */ address).then((script) => script.default)',
        '',
      ].join('\n')
    },
  }
}
