import { defineConfig } from 'vitest/config'
import base from './vitest.browser.config.ts'

// Engine-sensitive loading feedback, shared keyboard controls, areas that are
// scrolled as they open and pages that cross over also run in WebKit. Pointer
// focus, text selection, the pictures of a crossing and what a scroller does on
// a change of overflow differ from Chromium; these tests guard the regressions
// actually found there.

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
      'tests/link-intent.browser.test.tsx',
      'tests/overlay-widgets.browser.test.tsx',
      'tests/page-edge.browser.test.tsx',
      'tests/scroll-area.browser.test.tsx',
    ],
    browser: {
      ...test.browser!,
      instances: [{ browser: 'webkit' }],
    },
  },
})
