import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { packageOf, reachedFrom } from '../lib/imports.ts'
import { walkSources } from '../lib/walk.ts'

// What a suite that runs in a browser may load.
//
// The dev server behind these suites prepares a package the first time it
// meets it, and then reloads whatever is open. One suite took a helper from a
// facade that reaches the database four imports further on; the driver was
// prepared in the middle of the run, and every suite still open or not yet
// begun failed to load: 85 files of 112, none of them the one at fault.

const ROOT = path.resolve(import.meta.dirname, '../..')
/** what opens a database, and has nothing to do in a browser */
const DATABASE = ['pg', 'kysely', '@mikro-orm/core', '@mikro-orm/postgresql']

const suites = ['apps', 'packages'].flatMap((family) =>
  walkSources(path.join(ROOT, family)).filter((file) => file.endsWith('.browser.test.tsx')),
)
const opensDatabase = (imports: readonly string[]) =>
  imports.some((specifier) => DATABASE.includes(packageOf(specifier)))

describe('the suites that run in a browser', () => {
  it('were found', () => {
    expect(suites.length).toBeGreaterThan(100)
  })

  it('reach no database, however many imports away', () => {
    const all = [...reachedFrom(ROOT, suites).values()]
    const offenders = !all.some(opensDatabase)
      ? []
      : suites
          .filter((suite) => [...reachedFrom(ROOT, [suite]).values()].some(opensDatabase))
          .map((suite) => path.relative(ROOT, suite))
    expect(offenders).toEqual([])
  })
})
