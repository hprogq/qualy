import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { PluginDescriptor } from '@qualy/plugin-kit'
import { walkFiles, walkSources } from '../lib/walk.ts'

// Many institutions in one deployment, each its own.
//
// What is checked here is what no single plugin's suite can see: that a limit
// somebody was given reaches everybody who holds them to it, and that nothing
// anywhere takes one institution for granted.

const root = path.resolve(import.meta.dirname, '../..')

const plugins = fs
  .readdirSync(path.join(root, 'packages/plugins'), { withFileTypes: true })
  .filter((group) => group.isDirectory())
  .flatMap((group) =>
    fs
      .readdirSync(path.join(root, 'packages/plugins', group.name))
      .map((name) => path.join(root, 'packages/plugins', group.name, name)),
  )
  .filter((dir) => fs.existsSync(path.join(dir, 'src/index.ts')))

describe('limits', () => {
  // Asked where nobody answers, the deployment's own amount is the answer: a
  // plugin built beneath the one that keeps the limits of institutions would
  // never hold anybody to them, and say nothing.
  it('are asked of the plugin that keeps them, by everybody who holds somebody to one', async () => {
    const asking = plugins.filter((dir) =>
      walkSources(path.join(dir, 'src'), ['client']).some((file) =>
        /\ballowanceOf\b/.test(fs.readFileSync(file, 'utf8')),
      ),
    )
    expect(asking.length).toBeGreaterThan(0)
    const without: string[] = []
    for (const dir of asking) {
      const { default: descriptor } = (await import(
        pathToFileURL(path.join(dir, 'src/index.ts')).href
      )) as { default: PluginDescriptor }
      if (!descriptor.dependsOn.includes('@qualy/plugin-allowances')) without.push(descriptor.id)
    }
    expect(without).toEqual([])
  })
})

// Which institution is meant comes from the address somebody came to, from
// their session, or from whoever typed a command. While a deployment had only
// one, code could take it for granted and be right every time; with two it
// would show one of them what is the other's, and no suite with a single
// institution in it would notice.
describe('an institution', () => {
  const relative = (file: string) => path.relative(root, file)
  const trees = ['apps', 'packages', 'tools', 'deploy', 'ops', '.github'].map((tree) =>
    path.join(root, tree),
  )

  /** the ones that mean every institution there is, and what for */
  const EVERY: Readonly<Record<string, string>> = {
    'packages/plugins/base/auth/src/server/tenancy.ts':
      'the list of them the chooser shows, and the open ones the boot looks after',
    'packages/plugins/base/tenancy/src/server/db.ts': 'the list whoever runs the deployment reads',
    'tools/demo/target.ts': 'counts them, to refuse a database that holds any',
  }

  it('is looked up by its id or its slug, and never as whichever comes first', () => {
    const sources = trees
      .flatMap((tree) => walkSources(tree))
      .filter(
        (file) => !file.includes(`${path.sep}tests${path.sep}`) && !/\.test\.tsx?$/.test(file),
      )
    let asked = 0
    const offenders = sources.flatMap((file) => {
      // a comment asks nothing
      const text = fs.readFileSync(file, 'utf8').replace(/^\s*(?:\/\/|\*).*$/gm, '')
      const queries = [
        // from the table to where the query is sent, or the sql ends
        ...text.matchAll(/selectFrom\(['"]Tenant(?: as \w+)?['"]\)[\s\S]*?\.execute/g),
        ...text.matchAll(/\bfrom tenants\b[^`;]*/g),
      ].map(([query]) => query)
      asked += queries.length
      return queries.some((query) => !/\bwhere\b/.test(query)) && !(relative(file) in EVERY)
        ? [relative(file)]
        : []
    })
    expect(asked).toBeGreaterThan(20)
    expect(offenders).toEqual([])
  })

  it('is nowhere the default one', () => {
    const named =
      /DEFAULT_TENANT|defaultTenant|servedAt\(['"]default['"]\)|\bslug\b[^\n]{0,24}['"`]default['"`]|values \(['"]default['"]/
    const offenders = trees
      .flatMap((tree) => walkFiles(tree, ['dist', '.qualy']))
      .filter((file) => /\.(?:tsx?|sh|ya?ml|example)$/.test(file) && file !== import.meta.filename)
      .filter((file) => named.test(fs.readFileSync(file, 'utf8')))
    expect(offenders.map(relative)).toEqual([])
  })
})
