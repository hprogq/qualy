import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { PluginDescriptor } from '@qualy/plugin-kit'
import { walkSources } from '../lib/walk.ts'

// Many institutions in one deployment, each its own.
//
// What is checked here is what no single plugin's suite can see: that a limit
// somebody was given reaches everybody who holds them to it.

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
