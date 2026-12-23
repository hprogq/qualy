/**
 * Fetches the native tools the editor's help comes from, for this machine.
 *
 *   pnpm --filter @qualy/plugin-assessment-formula-moonbit toolchain
 *
 * Formulas are compiled without them, by the compiler from npm. They are what
 * completes, explains and renames while somebody writes: the language server,
 * and the two programs it calls. Neither they nor the archive they come from
 * are kept in the repository; an image build and a developer run this once,
 * and without them the editor only lacks its help.
 *
 * Beside them go the sources of the same standard library formulas are
 * compiled with. The sandbox copies those and has the tools prepare them when
 * it starts: what they prepare is only good with the exact file times it was
 * made with, which an image does not keep.
 */

import fs from 'node:fs'
import path from 'node:path'
import { BUILD, SOURCES, TOOLS, download, inScratch, unpack } from './official.ts'
import { officialPackages, oursSha256, ourPackages, type Package } from './packages.ts'

const TOOLCHAIN = path.join(import.meta.dirname, '..', 'toolchain')
const PROGRAMS = ['moon', 'moonc', 'moon-lsp']

/** what the tools want to read about a package */
const manifestOf = ({ needs }: Package): string =>
  needs.length === 0
    ? ''
    : `import {\n${needs.map(({ name, alias }) => `  "${name}" @${alias},\n`).join('')}}\n`

/**
 * The examples in the official documentation are checked against names a
 * formula does not have; left alone, the tools find them wrong and check the
 * whole library again for every question.
 */
const unchecked = (text: string): string => {
  const plain = text.replace(/^(\s*\/\/\/\s*```\w*) check\b.*$/gm, '$1')
  return plain === text
    ? text
    : `// Changed for Qualy: the examples below are not marked to be checked.\n${plain}`
}

const layOut = (packages: readonly Package[], into: string): void => {
  const write = (name: string, text: string): void => {
    fs.mkdirSync(path.dirname(path.join(into, name)), { recursive: true })
    fs.writeFileSync(path.join(into, name), text)
  }
  const home = 'moonbitlang/core'
  for (const one of packages) {
    if (!one.name.startsWith(`${home}/`)) continue
    const directory = one.name.slice(home.length + 1)
    write(`${directory}/moon.pkg`, manifestOf(one))
    for (const [file, text] of one.files) {
      // only the files for this target are here, so none has to say it is
      write(`${directory}/${file.replace(/\.wasm\.mbt$/, '.mbt')}`, unchecked(text))
    }
  }
  write(
    'moon.mod',
    `name = "${home}"\n\nversion = "${BUILD}"\n\npreferred_target = "wasm"\n\nsupported_targets = "wasm"\n`,
  )
}

const main = async (): Promise<void> => {
  const platform = `${process.platform}-${process.arch}`
  const tools = TOOLS[platform]
  if (tools === undefined) {
    console.log(`the makers publish no tools for ${platform}: the editor goes without its help`)
    return
  }
  const made = JSON.stringify({ build: BUILD, platform, tools: tools.sha256, ours: oursSha256() })
  const stamp = path.join(TOOLCHAIN, 'made.json')
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === made) {
    console.log(`the tools of ${BUILD} are here already`)
    return
  }
  const [archive, sources] = await Promise.all([download(tools), download(SOURCES)])
  await inScratch(async (scratch) => {
    unpack(sources, scratch)
    fs.rmSync(TOOLCHAIN, { recursive: true, force: true })
    unpack(
      archive,
      TOOLCHAIN,
      PROGRAMS.map((name) => `bin/${name}`),
    )
    for (const name of PROGRAMS) fs.chmodSync(path.join(TOOLCHAIN, 'bin', name), 0o755)
    layOut(
      [...officialPackages(path.join(scratch, 'core')), ...ourPackages()],
      path.join(TOOLCHAIN, 'library'),
    )
  })
  // last: without it the directory is not whole, and is made again
  fs.writeFileSync(stamp, made)
  console.log(`the tools of ${BUILD} for ${platform} are in ${TOOLCHAIN}`)
}

if (process.argv[1] === import.meta.filename) await main()
