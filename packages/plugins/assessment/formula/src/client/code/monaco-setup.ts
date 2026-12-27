/**
 * Monaco, loaded once and only here - and only what Qualy uses:
 *
 *   editor     the public API surface (0.56 tree-shakeable entry)
 *   features   the editor's OWN behaviors (find, hover widget, suggest
 *              widget, folding...) - zero language services
 *
 * It knows no language by itself: what formulas are written in arrives with
 * the plugin of the language (`./code-language.ts`), and what is known about
 * a text is asked of the server. The only worker it needs is its own.
 *
 * This module lives inside the lazily-loaded editor chunk: nothing at the
 * app shell or page-shell level may import it.
 */

import * as monaco from 'monaco-editor/editor'
import 'monaco-editor/features/register.all'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import { PALETTE } from './palette.ts'

declare global {
  interface Window {
    MonacoEnvironment?: { getWorker: () => Worker }
  }
}

self.MonacoEnvironment = { getWorker: () => new EditorWorker() }

/**
 * The two faces the editor wears.
 *
 * The product draws the pane around the editor, so its own background is
 * transparent and the page's colour shows through. The words have the colours
 * they have wherever a source is drawn (`./palette.ts`); what floats over them
 * - the menu, what is suggested, what is said of a word - is a sheet like any
 * other of the product's. Monaco takes no CSS colour here, so these are the
 * page's tokens in plain hex.
 */
export const MONACO_THEMES = { light: 'qualy-light', dark: 'qualy-dark' } as const

interface Sheet {
  readonly raised: string
  readonly ink: string
  readonly quiet: string
  readonly number: string
  readonly edge: string
  readonly line: string
  readonly over: string
  /** the letters of a word that were typed, picked or not */
  readonly match: string
  readonly error: string
  readonly warning: string
}

const TRANSPARENT = '#00000000'

const themeOf = (scheme: 0 | 1, sheet: Sheet): monaco.editor.IStandaloneThemeData => ({
  base: scheme === 0 ? 'vs' : 'vs-dark',
  inherit: true,
  rules: Object.entries(PALETTE).map(([ink, colours]) => ({
    // the words nobody has a colour for are all the rest
    token: ink === 'text' ? '' : ink,
    foreground: colours[scheme],
  })),
  colors: {
    'editor.foreground': `#${PALETTE.text[scheme]}`,
    'editor.background': TRANSPARENT,
    'editorGutter.background': TRANSPARENT,
    'minimap.background': TRANSPARENT,
    'editorLineNumber.foreground': sheet.number,
    'editorLineNumber.activeForeground': sheet.quiet,
    'editorCursor.foreground': sheet.ink,
    'editorError.foreground': sheet.error,
    'editorWarning.foreground': sheet.warning,
    'menu.background': sheet.raised,
    'menu.foreground': sheet.ink,
    'menu.border': sheet.edge,
    'menu.separatorBackground': sheet.line,
    'menu.selectionBackground': sheet.over,
    'menu.selectionForeground': sheet.ink,
    'editorWidget.background': sheet.raised,
    'editorWidget.foreground': sheet.ink,
    'editorWidget.border': sheet.edge,
    'editorHoverWidget.background': sheet.raised,
    'editorHoverWidget.border': sheet.edge,
    'editorHoverWidget.statusBarBackground': sheet.raised,
    'editorSuggestWidget.background': sheet.raised,
    'editorSuggestWidget.border': sheet.edge,
    'editorSuggestWidget.foreground': sheet.ink,
    'editorSuggestWidget.selectedBackground': sheet.over,
    'editorSuggestWidget.selectedForeground': sheet.ink,
    'editorSuggestWidget.selectedIconForeground': sheet.ink,
    'editorSuggestWidget.highlightForeground': sheet.match,
    'editorSuggestWidget.focusHighlightForeground': sheet.match,
    'quickInput.background': sheet.raised,
    'quickInput.foreground': sheet.ink,
    'quickInputList.focusBackground': sheet.over,
    'quickInputList.focusForeground': sheet.ink,
    'list.hoverBackground': sheet.over,
    'list.focusBackground': sheet.over,
    'list.focusForeground': sheet.ink,
    'list.highlightForeground': sheet.match,
    'list.focusHighlightForeground': sheet.match,
    // its edge is in the shadow it has from the page (`CodeEditor.tsx`)
    'widget.border': TRANSPARENT,
    'widget.shadow': '#00000024',
    'input.background': sheet.raised,
    'input.foreground': sheet.ink,
    'input.border': sheet.edge,
    'input.placeholderForeground': sheet.quiet,
    'editorIndentGuide.background1': sheet.line,
    'editorIndentGuide.activeBackground1': sheet.edge,
    'editor.rangeHighlightBackground': sheet.line,
    focusBorder: sheet.quiet,
  },
})

monaco.editor.defineTheme(
  MONACO_THEMES.light,
  themeOf(0, {
    raised: '#ffffff',
    ink: '#1a1815',
    quiet: '#6a6967',
    number: '#a9a8a6',
    edge: '#0000001a',
    line: '#0000000f',
    over: '#f1f0ef',
    match: '#0062b1',
    error: '#e7000b',
    warning: '#d97706',
  }),
)
monaco.editor.defineTheme(
  MONACO_THEMES.dark,
  themeOf(1, {
    raised: '#201f1c',
    ink: '#e9e7e5',
    quiet: '#918f8c',
    number: '#5f5d5b',
    edge: '#ffffff1a',
    line: '#ffffff0f',
    over: '#2f2e2b',
    match: '#62b5ff',
    error: '#ff8482',
    warning: '#f59e0b',
  }),
)

/**
 * The editor follows the reader's scheme without being told.
 *
 * Monaco keeps one theme for every editor on the page, so this is a page-level
 * fact rather than a component's prop - and the product already writes the
 * resolved scheme onto the root element before the first paint. Reading it
 * there, and watching it, means no editor has to be inside any provider to
 * come up in the right colours.
 */
const followScheme = () => {
  const root = document.documentElement
  const apply = () =>
    monaco.editor.setTheme(
      root.dataset['mode'] === 'dark' ? MONACO_THEMES.dark : MONACO_THEMES.light,
    )
  apply()
  new MutationObserver(apply).observe(root, { attributeFilter: ['data-mode'] })
}

followScheme()

export { monaco }
