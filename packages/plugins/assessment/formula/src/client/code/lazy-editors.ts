import { Suspense, createElement, lazy, type ReactNode } from 'react'
import { useHydrating } from '@qualy/ui/use-hydrating'
import { resolveInitialLocale } from '@qualy/web-i18n'

// Monaco rides its own chunk: the list page, the app shell and even a formula
// page's first paint stay free of it - an editor arrives when its pane does.
// Monaco registers actions with their titles at module evaluation. Its
// bundled translation must run before that import, in the document's locale.
const withEditorLanguage = async <T>(load: () => Promise<T>): Promise<T> => {
  if (resolveInitialLocale() === 'zh-CN') await import('monaco-editor/nls/lang/zh-cn')
  return load()
}

const loadEditors = () => withEditorLanguage(() => import('./editors.ts'))

/** takes the caret to a place of the draft's source, whether or not an editor draws it yet */
export const revealInDraft = async (lease: string, line: number, column: number) => {
  const { revealInSession } = await withEditorLanguage(() => import('./editor-session.ts'))
  revealInSession(`${lease}/draft`, line, column)
}

export const LazyCodeEditor = lazy(() =>
  loadEditors().then(({ CodeEditor }) => ({ default: CodeEditor })),
)

export const LazySourceViewer = lazy(() =>
  loadEditors().then(({ SourceViewer }) => ({ default: SourceViewer })),
)

export const LazyDiffViewer = lazy(() =>
  loadEditors().then(({ DiffViewer }) => ({ default: DiffViewer })),
)

/**
 * Where an editor stands while it arrives. Monaco needs a window, so the
 * server draws the waiting state and leaves the import to the browser,
 * rather than failing on it and handing over the same words with an error.
 */
export const EditorArrival = ({
  fallback,
  children,
}: {
  readonly fallback: ReactNode
  readonly children: ReactNode
}): ReactNode => (useHydrating() ? fallback : createElement(Suspense, { fallback }, children))
