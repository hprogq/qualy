import * as stylex from '@stylexjs/stylex'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { Spinner } from '@qualy/ui/spinner'
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CodeXmlIcon,
  Columns2Icon,
  FileCodeIcon,
  FileTextIcon,
  Rows2Icon,
} from 'lucide-react'
import { languageOf, type CodeLanguage } from './code-language.ts'
import { editorStyles } from './editor-styles.ts'
import { EDITOR_OPTIONS } from './editor-view.ts'
import { monaco } from './monaco-setup.ts'
import * as m from '#messages'

const styles = stylex.create({
  // how much a proposal changes, in the pane's head
  diffCount: {
    display: 'inline-flex',
    flexShrink: 0,
    gap: 6,
    fontFamily: 'ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Consolas, monospace',
    fontSize: 11.5,
    fontVariantNumeric: 'tabular-nums',
  },
  diffAdded: { color: tokens.successForeground },
  diffRemoved: { color: tokens.danger },
  diffNote: {
    minWidth: 0,
    fontSize: 11.5,
    color: tokens.mutedForeground,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  headRule: { width: 1, height: 14, flexShrink: 0, backgroundColor: tokens.border },
  diffFrame: { containerType: 'inline-size' },
  diffHead: {
    paddingInline: { default: 16, '@container (max-width: 520px)': 8 },
    gap: { default: 8, '@container (max-width: 520px)': 4 },
  },
  diffDetail: { display: { default: 'contents', '@container (max-width: 520px)': 'none' } },
  modeText: { display: { default: 'inline', '@container (max-width: 370px)': 'none' } },
  views: { position: 'relative', flexGrow: 1, minHeight: 0, overflow: 'hidden' },
  pane: { position: 'absolute', inset: 0 },
  // Keep Monaco measurable even before its first decorated frame.
  away: { visibility: 'hidden', opacity: 0, pointerEvents: 'none' },
  comparing: {
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    color: tokens.mutedForeground,
    fontSize: 12,
  },
})

export interface DiffViewerProps {
  readonly language: CodeLanguage
  /** what the proposal was made from */
  readonly original: string
  /** what is proposed in its place */
  readonly modified: string
  readonly label: string
  /** whose proposal it is, beside the label */
  readonly badge?: ReactNode
  /** a place in the proposed source to bring into view, and a stamp that moves each time it is asked for */
  readonly reveal?: {
    readonly place: { readonly line: number; readonly column: number }
    readonly at: number
  }
}

let diffViews = 0
/** the least width, in px, at which two sources stand side by side by default */
const SPLIT_FROM = 1100

const DIFF_SETTINGS = 'qualy.formula-workbench.diff'
const readDiffSettings = () => {
  try {
    const stored = JSON.parse(localStorage.getItem(DIFF_SETTINGS) ?? '{}') as Record<
      string,
      unknown
    >
    return { fold: stored['fold'] !== false, spacing: stored['spacing'] === true }
  } catch {
    return { fold: true, spacing: false }
  }
}

const views = {
  split: { title: m.review_layoutSplit, icon: Columns2Icon },
  inline: { title: m.review_layoutInline, icon: Rows2Icon },
  modified: { title: m.review_showModified, icon: FileCodeIcon },
  original: { title: m.review_showOriginal, icon: FileTextIcon },
}
type View = keyof typeof views

/**
 * A proposed source against what it was made from, read-only: the lines
 * that change and a little around them, the unchanged stretches folded
 * away, side by side where there is room. The reader steps from one change
 * to the next, hides changes of spacing, or looks at either source in full.
 * Its models are its own and go with it; the editor's buffer is never
 * touched.
 */
export function DiffViewer(props: DiffViewerProps) {
  const diffRef = useRef<HTMLDivElement | null>(null)
  const plainRef = useRef<HTMLDivElement | null>(null)
  const editorRef = useRef<monaco.editor.IStandaloneDiffEditor | null>(null)
  const [id] = useState(() => ++diffViews)
  // a formula written from nothing has no original to stand beside
  const fresh = props.original.trim() === ''
  // side by side where each side has room for a line of a formula; the
  // reader's own choice after that
  const [wide, setWide] = useState(false)
  const [choice, setChoice] = useState<View | null>(null)
  const mode = choice ?? (wide && !fresh ? 'split' : 'inline')
  const plain = mode === 'modified' || mode === 'original' ? mode : null
  const { title, icon: Icon } = views[mode]
  const [{ fold, spacing }, setSettings] = useState(readDiffSettings)
  const remember = (next: ReturnType<typeof readDiffSettings>) => {
    setSettings(next)
    try {
      localStorage.setItem(DIFF_SETTINGS, JSON.stringify(next))
    } catch {
      // Blocked site data still lets the reader change this view.
    }
  }
  const [counts, setCounts] = useState<{ added: number; removed: number } | null>(null)

  useLayoutEffect(() => {
    const container = diffRef.current
    if (!container) return
    const measure = () => setWide(container.clientWidth >= SPLIT_FROM)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const container = diffRef.current
    if (container === null) return
    const original = monaco.editor.createModel(
      props.original,
      languageOf(props.language),
      monaco.Uri.parse(`qualy-formula-diff:///${id}/original`),
    )
    const modified = monaco.editor.createModel(
      props.modified,
      languageOf(props.language),
      monaco.Uri.parse(`qualy-formula-diff:///${id}/modified`),
    )
    const editor = monaco.editor.createDiffEditor(container, {
      ...EDITOR_OPTIONS,
      readOnly: true,
      originalEditable: false,
      domReadOnly: true,
      renderSideBySide: !fresh && container.clientWidth >= SPLIT_FROM,
      // which of the two it is is the reader's to say, not the width's
      useInlineViewWhenSpaceIsLimited: false,
      // The change gutter offers edits on a read-only pair, and its menu
      // can still query a disposed context when swapping two proposals.
      renderGutterMenu: false,
      renderMarginRevertIcon: false,
      ignoreTrimWhitespace: !spacing,
      hideUnchangedRegions: { enabled: !fresh && fold, contextLineCount: 3, minimumLineCount: 5 },
      ariaLabel: props.label,
    })
    editorRef.current = editor
    let frame = 0
    let first = true
    const counted = editor.onDidUpdateDiff(() => {
      const changes = editor.getLineChanges()
      if (changes === null) return
      const lines = (from: number, to: number) => (to === 0 || to < from ? 0 : to - from + 1)
      const next = {
        added: changes.reduce(
          (sum, one) => sum + lines(one.modifiedStartLineNumber, one.modifiedEndLineNumber),
          0,
        ),
        removed: changes.reduce(
          (sum, one) => sum + lines(one.originalStartLineNumber, one.originalEndLineNumber),
          0,
        ),
      }
      if (first) {
        first = false
        editor.revealFirstDiff()
      }
      // The worker's answer precedes Monaco laying out the hidden regions.
      // Never show the unhighlighted pair while switching proposals.
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => setCounts(next))
      })
    })
    // The comparison is ours to dispose. One the editor makes from a bare
    // pair keeps a reference it never lets go of, so a diff still being
    // worked out at close was never cancelled, and came back for models no
    // longer there.
    const pair = editor.createViewModel({ original, modified })
    editor.setModel(pair)
    return () => {
      cancelAnimationFrame(frame)
      counted.dispose()
      editor.setModel(null)
      pair.dispose()
      editor.dispose()
      original.dispose()
      modified.dispose()
      editorRef.current = null
    }
    // the models are made once per proposal; the owner keys this view by it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (plain !== null) return
    editorRef.current?.updateOptions({
      renderSideBySide: mode === 'split',
      ignoreTrimWhitespace: !spacing,
      hideUnchangedRegions: { enabled: !fresh && fold, contextLineCount: 3, minimumLineCount: 5 },
    })
  }, [mode, plain, spacing, fold, fresh])

  // Share the two read-only models. A third Monaco instance is needed only
  // while inspecting one source on its own. Detach before model disposal.
  useLayoutEffect(() => {
    const container = plainRef.current
    const models = editorRef.current?.getModel()
    if (!container || !models || !plain) return
    const viewer = monaco.editor.create(container, {
      ...EDITOR_OPTIONS,
      model: models[plain],
      readOnly: true,
      domReadOnly: true,
      ariaLabel: views[plain].title(),
    })
    return () => viewer.dispose()
  }, [plain])

  const asked = props.reveal?.at
  const ready = counts !== null
  useEffect(() => {
    const editor = editorRef.current
    const place = props.reveal?.place
    if (!ready || editor === null || place === undefined) return
    const pane = editor.getModifiedEditor()
    const range = new monaco.Range(place.line, place.column, place.line, place.column)
    setChoice((current) => (current === 'modified' || current === 'original' ? null : current))
    pane.setSelection(range)
    pane.revealRangeInCenter(range)
    // only a new asking moves the view
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, ready])

  const unchanged = counts !== null && counts.added === 0 && counts.removed === 0
  return (
    <div {...stylex.props(editorStyles.frame, styles.diffFrame)} data-testid="formula-diff">
      <div {...stylex.props(editorStyles.head, styles.diffHead)}>
        <span {...stylex.props(editorStyles.labelIcon, styles.diffDetail)}>
          <CodeXmlIcon size={14} aria-hidden />
        </span>
        <span {...stylex.props(editorStyles.label)}>{props.label}</span>
        <span {...stylex.props(styles.diffDetail)}>{props.badge}</span>
        {counts === null ? null : unchanged ? (
          <span {...stylex.props(styles.diffNote)}>
            {!spacing && props.original !== props.modified
              ? m.review_spacingOnly()
              : m.review_noCodeChange()}
          </span>
        ) : (
          <span {...stylex.props(styles.diffCount)} data-testid="formula-diff-count">
            <span {...stylex.props(styles.diffAdded)}>+{counts.added}</span>
            <span {...stylex.props(styles.diffRemoved)}>−{counts.removed}</span>
          </span>
        )}
        <span {...stylex.props(editorStyles.spring)} />
        {fresh || plain !== null || unchanged ? null : (
          <>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={m.review_previousChange()}
              title={m.review_previousChange()}
              disabled={!ready}
              onClick={() => editorRef.current?.goToDiff('previous')}
            >
              <ChevronUpIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={m.review_nextChange()}
              title={m.review_nextChange()}
              disabled={!ready}
              onClick={() => editorRef.current?.goToDiff('next')}
            >
              <ChevronDownIcon />
            </Button>
            <span aria-hidden {...stylex.props(styles.headRule)} />
          </>
        )}
        {!fresh && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="xs"
                aria-label={title()}
                title={title()}
                data-testid="formula-diff-mode"
              >
                <Icon aria-hidden />
                <span {...stylex.props(styles.modeText)}>{title()}</span>
                <ChevronDownIcon aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                value={mode}
                onValueChange={(value) => setChoice(value as View)}
              >
                {Object.entries(views).map(([value, option]) => (
                  <DropdownMenuRadioItem
                    key={value}
                    value={value}
                    data-testid={`formula-diff-${value}`}
                  >
                    <option.icon aria-hidden />
                    {option.title()}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem
                checked={fold}
                disabled={plain !== null}
                onCheckedChange={(value) => remember({ fold: value, spacing })}
                data-testid="formula-diff-fold"
              >
                {m.review_foldUnchanged()}
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem
                checked={spacing}
                disabled={plain !== null}
                onCheckedChange={(value) => remember({ fold, spacing: value })}
                data-testid="formula-diff-spacing"
              >
                {m.review_showSpacing()}
              </DropdownMenuCheckboxItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <div {...stylex.props(styles.views)}>
        <div
          ref={diffRef}
          inert={!ready || plain !== null}
          {...stylex.props(styles.pane, (!ready || plain !== null) && styles.away)}
          data-testid="formula-diff-viewer"
        />
        <div
          ref={plainRef}
          inert={plain === null}
          {...stylex.props(styles.pane, plain === null && styles.away)}
          data-testid="formula-diff-full"
        />
        {!ready && plain === null && (
          <div {...stylex.props(styles.pane, styles.comparing)}>
            <Spinner aria-label={m.review_comparing()} />
            <span aria-hidden>{m.review_comparing()}</span>
          </div>
        )}
      </div>
    </div>
  )
}
