import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { exportedFile, packageOf, reachedFrom, workspacePackages } from '../lib/imports.ts'

// The line between the server and the sandbox (docs/architecture/sandbox.md).
//
// They are two processes of one image, so what keeps them apart is not what
// is installed but what each one loads: the server never compiles or runs
// what people wrote, and the sandbox has no way to anything worth taking.
// Asked of every module either could reach, whatever it is called.

const ROOT = path.resolve(import.meta.dirname, '../..')
const at = (file: string) => path.relative(ROOT, file)

const packages = [...workspacePackages(ROOT).values()]
const plugins = packages.filter(({ dir }) => at(dir).startsWith('packages/plugins/'))
const published = (subpath: string) =>
  plugins.flatMap((plugin) => exportedFile(plugin, subpath) ?? [])

describe('the server', () => {
  const reached = reachedFrom(ROOT, [
    ...['apps/server/src/run.ts', 'apps/server/src/main.ts', 'apps/cli/src/main.ts'].map((file) =>
      path.join(ROOT, file),
    ),
    ...published('.'),
  ])

  it('was looked at', () => {
    expect(plugins.length).toBeGreaterThan(10)
    expect(reached.size).toBeGreaterThan(300)
  })

  it('loads nothing of the sandbox: not what it is made of, not what plugins bring it', () => {
    const inside = [
      ...published('./sandbox'),
      path.join(ROOT, 'packages/core/sandbox/src/server/index.ts'),
    ]
    expect(inside.length).toBeGreaterThan(1)
    expect(inside.filter((file) => reached.has(file)).map(at)).toEqual([])
  })

  it('looks at programs and never runs one', () => {
    const running = [...reached.keys()]
      .filter((file) => !at(file).startsWith('packages/core/program/'))
      .filter((file) =>
        /\b(?:loadProgram|callProgram|WebAssembly|node:vm)\b/.test(
          fs.readFileSync(file, 'utf8').replace(/^\s*(?:\/\/|\/?\*).*$/gm, ''),
        ),
      )
    expect(running.map(at)).toEqual([])
  })
})

describe('the sandbox', () => {
  const reached = reachedFrom(ROOT, [
    path.join(ROOT, 'apps/sandbox/src/main.ts'),
    path.join(ROOT, 'packages/core/sandbox/src/server/tool-worker.ts'),
    path.join(ROOT, 'packages/core/sandbox/src/server/program-worker.ts'),
    ...published('./sandbox'),
  ])

  it('was looked at', () => {
    expect(published('./sandbox').length).toBeGreaterThan(0)
    expect(reached.size).toBeGreaterThan(20)
  })

  it('reaches no database, no store, no secret and no service of a plugin', () => {
    const wrong = [...reached].flatMap(([file, imports]) =>
      imports
        .filter(
          (specifier) =>
            ['pg', 'kysely'].includes(specifier) ||
            specifier.startsWith('@mikro-orm/') ||
            // another plugin's module, unless it is about what is brought here
            (packageOf(specifier).startsWith('@qualy/plugin-') &&
              !/^@qualy\/plugin-(?:kit(?:\/|$)|.*\/sandbox$)/.test(specifier) &&
              !specifier.endsWith('/language')),
        )
        .map((specifier) => `${at(file)} imports ${specifier}`),
    )
    expect(wrong).toEqual([])
  })

  it('reads nothing of its surroundings but where it listens and what it is', () => {
    const read = new Set(
      // what finds the manifest and reads it is shared with everything
      [...reached.keys()]
        .filter((file) => !at(file).startsWith('packages/core/assembly/'))
        .flatMap((file) =>
          [
            ...fs
              .readFileSync(file, 'utf8')
              .matchAll(/process\.env(?:\.(\w+)|\[['"](\w+)['"]\]|\b)/g),
          ].map((match) => `${at(file)}: ${match[1] ?? match[2] ?? 'all of it'}`),
        ),
    )
    expect([...read].sort()).toEqual([
      // where the manifest is, asked of what is shared with everything
      'apps/sandbox/src/main.ts: all of it',
      'packages/core/sandbox/src/whereabouts.ts: QUALY_SANDBOX_SOCKET',
      'packages/core/sandbox/src/whereabouts.ts: QUALY_VERSION',
    ])
  })
})
