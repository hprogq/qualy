import { describe, expect, it } from 'vitest'
import { checkReferences, type Reference } from '../quality/check-client-components.ts'

// The check of `pnpm typecheck` that a page a plugin names is a page somebody
// can open. On the repository it finds nothing, which is also what a check
// that stopped looking would find - so here it is given what it is there for.

const of = (kind: Reference['kind'], module: string, name = 'default'): Reference => ({
  pluginId: '@qualy/plugin-auth',
  kind,
  module,
  export: name,
})

describe('the check of component references', () => {
  it('lets a page that takes nothing through, and a component that takes something', () => {
    expect(
      checkReferences([
        of('page', './client/account/AccountProfilePage'),
        of('component', './client/iam/OrgNodePicker'),
      ]),
    ).toEqual([])
  })

  it('names every reference nobody could render', () => {
    const wrong = checkReferences([
      of('page', './client/account/AccountProfilePage'),
      of('page', './client/iam/OrgNodePicker'),
      of('component', './client/iam/OrgNodePicker', 'NoSuchPicker'),
      of('component', './client/api'),
      of('page', './client/NoSuchPage'),
    ])
    const found = (module: string) => wrong.filter((one) => one.includes(module)).length
    // needs props a page is never given; and has no export of that name
    expect(found('./client/iam/OrgNodePicker (page)')).toBe(1)
    expect(found('./client/iam/OrgNodePicker (component)')).toBeGreaterThan(0)
    // a module without a default export, and one that is not there
    expect(found('./client/api (component)')).toBeGreaterThan(0)
    expect(found('./client/NoSuchPage')).toBe(1)
    expect(found('AccountProfilePage')).toBe(0)
  })
})
