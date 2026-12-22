/**
 * The formula source editors: the draft, editable, and a frozen source,
 * read-only - both Monaco over an editor session (editor-session.ts), with
 * the language service's hovers and signatures on either.
 *
 * The editable one is strictly semi-controlled against React state. The
 * model is the editing buffer, never the persistence authority; ordinary
 * rerenders never write to it, and only a moved `seed` - a real adoption
 * from outside (a restore, loading the example, discarding local edits) -
 * replaces its text, as one undoable step.
 *
 * The language service is assistance, not authority: with the connection
 * down the editor still edits, and saving and publishing never depend on
 * it. The status line says connecting / ready / unavailable, and when the
 * server turned a session away because this person holds too many, says
 * that instead - closing another window is what fixes it.
 */

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react'
import * as stylex from '@stylexjs/stylex'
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
import { Tooltip, TooltipContent, TooltipTrigger } from '@qualy/ui/tooltip'
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CodeXmlIcon,
  Columns2Icon,
  FileCodeIcon,
  FileTextIcon,
  Rows2Icon,
  WandSparklesIcon,
} from 'lucide-react'
import { monaco } from './monaco-setup.ts'
import { holdEditorLease } from './editor-lease.ts'
import { editorSession, type EditorSession, type SessionState } from './editor-session.ts'
import { FORMULA_URI } from './formula-lsp/protocol.ts'
import * as m from '#messages'

// A pane rather than a boxed field: a head naming what is below it and how
// the language connection stands, and the editor taking every pixel the
// pane is given. Whoever places it decides the pane's height; standing on
// its own it keeps a floor, so it is never a line tall.
const styles = stylex.create({
  frame: {
    containerType: 'inline-size',
    display: 'flex',
    height: '100%',
    minHeight: 0,
    flexDirection: 'column',
    backgroundColor: tokens.surface,
  },
  head: {
    display: 'flex',
    height: 38,
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    paddingInline: 16,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  // named like the columns beside it, so the three heads read as one row
  label: { flexShrink: 0, fontSize: 13, fontWeight: 600, color: tokens.foreground },
  labelIcon: { display: 'inline-flex', flexShrink: 0, color: tokens.mutedForeground },
  tipHost: { display: 'inline-flex' },
  readOnly: {
    flexShrink: 0,
    paddingInline: 6,
    height: 18,
    display: 'inline-flex',
    alignItems: 'center',
    borderRadius: 4,
    backgroundColor: tokens.surfaceMuted,
    fontSize: 11,
    color: tokens.mutedForeground,
  },
  spring: { flexGrow: 1 },
  editor: {
    flexGrow: 1,
    minHeight: 240,
    overflow: 'hidden',
  },
  status: {
    display: 'inline-flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
    margin: 0,
    fontSize: 11,
    color: tokens.mutedForeground,
  },
  // the dot alone, with its words on pointing, where the keys need the room
  statusWords: {
    display: { default: null, '@container (max-width: 370px)': 'none' },
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  dot: {
    width: 6,
    height: 6,
    flexShrink: 0,
    borderRadius: '9999px',
    backgroundColor: `color-mix(in oklab, ${tokens.mutedForeground} 45%, transparent)`,
  },
  dotReady: { backgroundColor: tokens.success },
  dotDown: { backgroundColor: tokens.warning },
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

const EDITOR_OPTIONS = {
  automaticLayout: true,
  minimap: { enabled: false },
  // Off, because it has nothing to sit on. The editor's own background is
  // transparent on purpose - the product draws the pane and its colour
  // shows through - and the stacked-scope strip takes its background from
  // that same colour, so it drew the enclosing braces straight over the
  // code under them. Turning it back on means giving the strip an opaque
  // colour of its own first (`editorStickyScroll.background`), which the
  // theme cannot state while it is following a CSS variable.
  stickyScroll: { enabled: false },
  // the page owns the wheel once the editor has nothing left to scroll;
  // without this the editor pins the page under the cursor
  scrollbar: { alwaysConsumeMouseWheel: false },
  // 16px on a touch screen, because anything smaller makes iOS Safari zoom
  // the page the moment the editor takes focus - and the page it zooms has
  // a fixed workbench in it, which never comes back. On a pointer device
  // the smaller size fits more of the formula on screen.
  fontSize: 13,
  // Room for four digits. The gutter reserves this much and right-aligns
  // the number in it, so a formula that runs past line 99 had its leading
  // digits pushed off the left edge of the pane rather than widening it.
  lineNumbersMinChars: 4,
  scrollBeyondLastLine: false,
  fixedOverflowWidgets: true,
} as const

const silent = () => () => {}
const connecting = (): SessionState => 'connecting'

/** how the language connection stands, in the head of either pane */
function LanguageStatus({ session }: { readonly session: EditorSession | null }) {
  const raw = useSyncExternalStore(session?.subscribe ?? silent, session?.state ?? connecting)
  // no session asked for yet reads as about to connect
  const state = raw === 'idle' ? 'connecting' : raw
  const words =
    state === 'ready'
      ? m.editor_lspReady()
      : state === 'connecting'
        ? m.editor_lspConnecting()
        : state === 'limited'
          ? m.editor_lspLimited()
          : m.editor_lspUnavailable()
  return (
    <p
      {...stylex.props(styles.status)}
      data-testid="formula-lsp-status"
      data-state={state}
      title={words}
    >
      <span
        aria-hidden
        {...stylex.props(
          styles.dot,
          state === 'ready' && styles.dotReady,
          state !== 'ready' && state !== 'connecting' && styles.dotDown,
        )}
      />
      <span {...stylex.props(styles.statusWords)}>{words}</span>
    </p>
  )
}

/**
 * Formats the whole source through the language service - the same thing the
 * editor's context menu offers, where few people look for it.
 */
/**
 * Formatting well-written code changes nothing on screen, which reads as a
 * button that did nothing. The mark answers for a moment so the press is
 * always acknowledged.
 */
function FormatButton({
  ready,
  onFormat,
}: {
  readonly ready: boolean
  readonly onFormat: () => Promise<void> | void
}) {
  const [done, setDone] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    [],
  )
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={ready ? -1 : 0} {...stylex.props(styles.tipHost)}>
          <Button
            variant="ghost"
            size="xs"
            data-testid="formula-format"
            data-done={done ? true : undefined}
            disabled={!ready}
            onClick={() => {
              void Promise.resolve(onFormat()).then(() => {
                setDone(true)
                if (timer.current !== null) clearTimeout(timer.current)
                timer.current = setTimeout(() => setDone(false), 1200)
              })
            }}
          >
            {done ? <CheckIcon aria-hidden /> : <WandSparklesIcon aria-hidden />}
            {m.editor_formatCode()}
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {(ready ? m.editor_formatCodeHint : m.editor_formatCodeWaiting)()}
      </TooltipContent>
    </Tooltip>
  )
}

/**
 * Draws a session's model in a container for as long as it is mounted; the
 * session itself outlives it. Returns the session once it exists.
 */
const useSessionView = (
  containerRef: RefObject<HTMLDivElement | null>,
  open: () => EditorSession,
  key: string,
  editorOptions: monaco.editor.IStandaloneEditorConstructionOptions,
) => {
  const [session, setSession] = useState<EditorSession | null>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const openRef = useRef(open)
  openRef.current = open
  const optionsRef = useRef(editorOptions)
  optionsRef.current = editorOptions

  useEffect(() => {
    const container = containerRef.current
    if (container === null) return
    const opened = openRef.current()
    setSession(opened)
    const editor = monaco.editor.create(container, {
      ...EDITOR_OPTIONS,
      ...(window.matchMedia('(pointer: coarse)').matches ? { fontSize: 16 } : {}),
      ...optionsRef.current,
      model: opened.model,
    })
    if (opened.viewState !== null) editor.restoreViewState(opened.viewState)
    editorRef.current = editor
    const detach = opened.attach()
    return () => {
      opened.viewState = editor.saveViewState()
      detach()
      editor.dispose()
      editorRef.current = null
    }
    // the view belongs to one session; everything else flows through refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return { session, editorRef }
}

export interface FormulaCodeEditorProps {
  /** what else the pane's head offers, before formatting */
  readonly tools?: ReactNode
  readonly functionId: string
  readonly value: string
  readonly onChange: (value: string) => void
  /**
   * The reseed signal: increment it and the buffer adopts `value`. An
   * unchanged seed means the buffer is the authority - ordinary rerenders
   * and value echoes NEVER touch it. Inferring a reseed from value diffs
   * was a real bug: an IME composition emits several model changes per
   * keystroke, React's echo lags the model, and the diff heuristic wrote a
   * stale value back mid-composition - teleporting the cursor, breaking
   * the composition and resetting the undo stack.
   */
  readonly seed: number
  readonly readOnly: boolean
  readonly ariaLabel: string
  /** the pane's own name in its head; the accessible name when not given */
  readonly label?: string
  /**
   * The page's editor lease. With one, the buffer and its undo history
   * outlive this component; without one, the editor owns them and ends them
   * when it unmounts.
   */
  readonly lease?: string
}

export default function FormulaCodeEditor(props: FormulaCodeEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [ownLease] = useState(() => `formula-editor-${Math.random().toString(36).slice(2)}`)
  const lease = props.lease ?? ownLease
  const onChangeRef = useRef(props.onChange)
  onChangeRef.current = props.onChange
  const valueRef = useRef(props.value)
  valueRef.current = props.value

  const { session, editorRef } = useSessionView(
    containerRef,
    () => {
      const opened = editorSession({
        key: `${lease}/draft`,
        lease,
        functionId: props.functionId,
        value: valueRef.current,
        frozen: false,
        // a lone editor keeps the historical address its tests know it by
        uri: props.lease === undefined ? FORMULA_URI : `qualy-formula:///${lease}/draft/formula.ts`,
      })
      opened.onChange = (value) => onChangeRef.current(value)
      return opened
    },
    `${lease}/${props.functionId}`,
    { readOnly: props.readOnly, ariaLabel: props.ariaLabel },
  )

  // after the view effect on purpose: on unmount the view lets go of the
  // model before a lone editor's own lease ends it
  useEffect(() => {
    if (props.lease !== undefined) return
    return holdEditorLease(ownLease, { immediate: true })
  }, [props.lease, ownLease])

  // the buffer follows `value` ONLY when the seed moves - an explicit
  // adoption, never a diff guess. It also runs when a view is drawn again
  // over a session whose text moved while nothing was drawing it.
  useEffect(() => {
    if (session === null) return
    if (valueRef.current === session.model.getValue()) return
    session.replace(valueRef.current)
  }, [props.seed, session])

  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly: props.readOnly })
  }, [props.readOnly, editorRef, session])

  const state = useSyncExternalStore(session?.subscribe ?? silent, session?.state ?? connecting)

  return (
    <div {...stylex.props(styles.frame)}>
      <div {...stylex.props(styles.head)}>
        <span {...stylex.props(styles.labelIcon)}>
          <CodeXmlIcon size={14} aria-hidden />
        </span>
        <span {...stylex.props(styles.label)}>{props.label ?? props.ariaLabel}</span>
        <span {...stylex.props(styles.spring)} />
        <LanguageStatus session={session} />
        {props.tools}
        {props.readOnly ? null : (
          <FormatButton
            ready={session !== null && state === 'ready'}
            onFormat={async () => {
              const editor = editorRef.current
              if (editor === null) return
              editor.focus()
              await editor.getAction('editor.action.formatDocument')?.run()
            }}
          />
        )}
      </div>
      <div ref={containerRef} {...stylex.props(styles.editor)} data-testid="formula-code-editor" />
    </div>
  )
}

export interface FormulaSourceViewerProps {
  readonly functionId: string
  /** the page's editor lease */
  readonly lease: string
  /** which frozen source, unique on the page: `release-3`, `revision-18` */
  readonly name: string
  readonly source: string
  readonly label: string
  readonly readOnlyLabel: string
  readonly 'data-testid'?: string
}

/** a frozen source in Monaco: read-only, with hovers and signatures from the language service */
export function FormulaSourceViewer(props: FormulaSourceViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const { session } = useSessionView(
    containerRef,
    () =>
      editorSession({
        key: `${props.lease}/${props.name}`,
        lease: props.lease,
        functionId: props.functionId,
        value: props.source,
        frozen: true,
        uri: `qualy-formula:///${props.lease}/${props.name}/formula.ts`,
      }),
    `${props.lease}/${props.name}`,
    { readOnly: true, domReadOnly: true, ariaLabel: props.label },
  )
  return (
    <div {...stylex.props(styles.frame)}>
      <div {...stylex.props(styles.head)}>
        <span {...stylex.props(styles.labelIcon)}>
          <CodeXmlIcon size={14} aria-hidden />
        </span>
        <span {...stylex.props(styles.label)}>{props.label}</span>
        <span {...stylex.props(styles.readOnly)}>{props.readOnlyLabel}</span>
        <span {...stylex.props(styles.spring)} />
        <LanguageStatus session={session} />
      </div>
      <div
        ref={containerRef}
        {...stylex.props(styles.editor)}
        data-testid={props['data-testid'] ?? 'formula-source-viewer'}
      />
    </div>
  )
}

export interface FormulaDiffViewerProps {
  /** what the proposal was made from */
  readonly original: string
  /** what is proposed in its place */
  readonly modified: string
  readonly label: string
  /** whose proposal it is, beside the label */
  readonly badge?: ReactNode
  /** a place in the proposed source to bring into view, and a stamp that moves each time it is asked for */
  readonly reveal?: {
    readonly place: { readonly line: number; readonly column: number } | { readonly word: string }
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
export function FormulaDiffViewer(props: FormulaDiffViewerProps) {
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
      'typescript',
      monaco.Uri.parse(`qualy-formula-diff:///${id}/original.ts`),
    )
    const modified = monaco.editor.createModel(
      props.modified,
      'typescript',
      monaco.Uri.parse(`qualy-formula-diff:///${id}/modified.ts`),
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
    const range =
      'word' in place
        ? pane
            .getModel()
            ?.findNextMatch(place.word, { lineNumber: 1, column: 1 }, false, true, null, false)
            ?.range
        : new monaco.Range(place.line, place.column, place.line, place.column)
    if (range === undefined) return
    setChoice((current) => (current === 'modified' || current === 'original' ? null : current))
    pane.setSelection(range)
    pane.revealRangeInCenter(range)
    // only a new asking moves the view
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, ready])

  const unchanged = counts !== null && counts.added === 0 && counts.removed === 0
  return (
    <div {...stylex.props(styles.frame, styles.diffFrame)} data-testid="formula-diff">
      <div {...stylex.props(styles.head, styles.diffHead)}>
        <span {...stylex.props(styles.labelIcon, styles.diffDetail)}>
          <CodeXmlIcon size={14} aria-hidden />
        </span>
        <span {...stylex.props(styles.label)}>{props.label}</span>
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
        <span {...stylex.props(styles.spring)} />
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
