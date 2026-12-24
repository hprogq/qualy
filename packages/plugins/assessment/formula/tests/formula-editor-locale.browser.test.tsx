import { Suspense } from 'react'
import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { UiProvider } from '@qualy/ui/provider'
import { LazyDiffViewer } from '../src/client/code/lazy-editors.ts'

// This document must start without a prior static import of the editor.
it('registers actions and draws folded lines in the document language', async () => {
  document.documentElement.dataset['locale'] = 'zh-CN'
  const rest = Array.from({ length: 36 }, (_, i) => `// line ${i}`).join('\n')
  await render(
    <UiProvider scheme="dark">
      <div style={{ width: 960, height: 480 }}>
        <Suspense>
          <LazyDiffViewer
            language={{ id: 'plain', client: null }}
            original={`const score = 1\n${rest}`}
            modified={`const score = 2\n${rest}`}
            label="Changes"
          />
        </Suspense>
      </div>
    </UiProvider>,
  )
  const viewer = page.getByTestId('formula-diff-viewer')
  await expect.element(viewer).toBeVisible()
  await vi.waitFor(() => expect(viewer.element().textContent).toMatch(/隐藏/))
  const { monaco } = await import('../src/client/code/monaco-setup.ts')
  // A late translation can still affect dynamic fold labels. Find, in
  // contrast, captures its title once when its module first runs.
  expect(monaco.editor.getEditors()[0]?.getAction('actions.find')?.label).toBe('查找')
})
