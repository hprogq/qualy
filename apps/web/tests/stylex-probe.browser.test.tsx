import { describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { StyleXProbe } from '@qualy/ui/stylex-probe'
import '../src/app.css'

// The StyleX compiler runs at build time and its CSS is aggregated outside
// the module graph, so a broken pipeline fails silently: components keep
// their generated class names and render unstyled. This asserts the compiled
// effect on a probe from a symlinked workspace package - if the compiler
// stops transforming workspace sources, the computed style falls back to the
// browser default and this goes red. The dev runtime import stands in for
// the index.html injection the plugin does in the real app, which the vitest
// browser page does not go through.
//
// This file also held the migration window's cascade contract - that a
// caller's legacy utility beat the compiled value, guarded by the utility
// layer sitting last. That layer is gone, and the case with it.
describe('the StyleX pipeline actually styles', () => {
  it('a probe from a symlinked workspace package gets its compiled style', async () => {
    await import('virtual:stylex:runtime')
    await render(<StyleXProbe />)
    const probe = page.getByTestId('stylex-probe-ui')
    await expect.element(probe).toBeInTheDocument()
    // #0b1621, the sentinel in packages/web/ui/src/components/stylex-probe.tsx
    await expect
      .poll(() => getComputedStyle(probe.element()).backgroundColor)
      .toBe('rgb(11, 22, 33)')
    expect(getComputedStyle(probe.element()).borderRadius).toBe('7px')
  })
})

// A module the page asks for after it has loaded - a route's code on a first
// visit - brings rules the live sheet does not hold yet. In dev it waits for
// a sheet that does before its importer gets it, so whatever it draws is
// styled from its first frame instead of repainting when the next update
// lands.
describe('a module that arrives after the page', () => {
  it('is styled the moment its import resolves', async () => {
    await import('virtual:stylex:runtime')
    // the live sheet has taken over from the page's link
    await expect
      .poll(() => document.getElementById('__stylex_virtual__')?.textContent ?? '')
      .not.toBe('')
    const { lateClassName } = await import('./support/late-styles.ts')
    const probe = document.createElement('div')
    probe.className = lateClassName
    document.body.append(probe)
    try {
      // read at once: no frame has passed since the import resolved
      expect(getComputedStyle(probe).color).toBe('rgb(12, 23, 35)')
      expect(getComputedStyle(probe).outlineOffset).toBe('13px')
    } finally {
      probe.remove()
    }
  })
})
