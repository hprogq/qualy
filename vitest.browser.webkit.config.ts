import { defineConfig } from 'vitest/config'
import base from './vitest.browser.config.ts'

// Engine-sensitive loading feedback, shared keyboard controls, areas that are
// scrolled as they open, pages that cross over, the sheets one page leaves for
// the next to come out of and the page that takes the place of a whole document
// also run in WebKit. Pointer focus, text selection,
// the pictures of a crossing, what a scroller does on a change of overflow and
// when a style that asks what is on the page is asked again differ from
// Chromium; these tests guard the regressions actually found there.

const test = base.test!
export default defineConfig({
  ...base,
  test: {
    ...test,
    include: [
      'tests/loading.browser.test.tsx',
      'tests/brand.browser.test.tsx',
      'tests/date-time-picker.browser.test.tsx',
      'tests/form-controls.browser.test.tsx',
      'tests/last-resort.browser.test.tsx',
      'tests/link-intent.browser.test.tsx',
      'tests/overlay-widgets.browser.test.tsx',
      'tests/page-edge.browser.test.tsx',
      'tests/scroll-area.browser.test.tsx',
      'tests/sheaf.browser.test.tsx',
    ],
    browser: {
      ...test.browser!,
      instances: [{ browser: 'webkit' }],
    },
  },
})
