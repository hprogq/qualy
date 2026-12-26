import { describe, expect, it } from 'vitest'
import { Plugin } from '@qualy/plugin-kit'
import { UiSurfaceDeclarations } from '@qualy/plugin-ui-registry/plugin'
import core from '@qualy/plugin-assessment'
import publication from '@qualy/plugin-assessment-publication'

// Who may see a page of a round is decided for that round, by the reads behind
// it, and the page says so to anybody else. One kept back by a permission of
// the whole tenant would answer the same reader with an address that is not
// there, beside others that say whom to ask.

describe('the pages of a round', () => {
  it('are anybody’s to open who is signed in', () => {
    const pages = [core, publication]
      .flatMap((plugin) => Plugin.contributionsOf(plugin, UiSurfaceDeclarations))
      .flatMap(({ pages: declared }) => declared ?? [])
      .filter(({ page }) => page.path.startsWith('/assessment/batches/:batchId'))
    expect(pages.length).toBeGreaterThan(10)
    expect(
      pages
        .filter(({ visibility }) => visibility.kind !== 'authenticated')
        .map(({ page }) => page.id),
    ).toEqual([])
  })
})
