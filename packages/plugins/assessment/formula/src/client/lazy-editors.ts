import { lazy } from 'react'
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
