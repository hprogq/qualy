import { Suspense } from 'react'
import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { UiProvider } from '@qualy/ui/provider'
import { LazyCodeEditor } from '../src/client/code/lazy-editors.ts'

// This document must start without a prior static import of the editor.
it('registers its actions in the language of the document', async () => {
  document.documentElement.dataset['locale'] = 'zh-CN'
  await render(
    <UiProvider scheme="dark">
      <div style={{ display: 'flex', width: 960, height: 480 }}>
        <Suspense>
          <LazyCodeEditor
            lease="locale"
            language={{ id: 'plain', client: null }}
            value={'const score = 1\n'}
            onChange={() => {}}
            seed={0}
            readOnly={false}
            label="Code"
            problems={[]}
            lit={[]}
            ask={() => Promise.resolve(null)}
          />
        </Suspense>
      </div>
    </UiProvider>,
  )
  await expect.element(page.getByTestId('formula-code-editor')).toBeVisible()
  const { monaco } = await import('../src/client/code/monaco-setup.ts')
  // A late translation can still affect what is written out later. This action,
  // in contrast, takes its title once when its module first runs.
  await vi.waitFor(() =>
    expect(monaco.editor.getEditors()[0]?.getAction('actions.find')?.label).toBe('查找'),
  )
})
