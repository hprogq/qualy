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

const loadEditors = () => withEditorLanguage(() => import('./FormulaCodeEditor.tsx'))
// A jump from a diagnostic can be the first thing to open the editor.
export const loadEditorSession = () => withEditorLanguage(() => import('./editor-session.ts'))

export const LazyFormulaCodeEditor = lazy(loadEditors)

export const LazyFormulaSourceViewer = lazy(() =>
  loadEditors().then((module) => ({ default: module.FormulaSourceViewer })),
)

export const LazyFormulaDiffViewer = lazy(() =>
  loadEditors().then((module) => ({ default: module.FormulaDiffViewer })),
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
