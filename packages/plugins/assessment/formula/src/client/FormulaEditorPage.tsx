'use client'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useQuery } from '@qualy/web-runtime/query'
import {
  assertNever,
  isUseCaseApiFailure,
  formatPlatformFailure as formatError,
  useLocale,
} from '@qualy/web-i18n'
import { Effect } from 'effect'

import {
  useApiMutation,
  LoadFailure,
  isRecordId,
  useApi,
  useApiQuery,
  ScreenFill,
  useLoadFailure,
  useHandlePlatformFailure,
  usePageHref,
  usePageNavigate,
  useAssistant,
  useAssistantLocation,
  openAssistant,
  usePageQueryState,
  usePageRouteParams,
  usePageTitle,
  useRunApi,
  UiSlot,
  useUiCollection,
} from '@qualy/web-runtime'
import {
  formulaEditorPanelSlot,
  formulaEditorPanels,
  type FormulaEditorPanelContext,
  type FormulaEditorProposal,
  type FormulaEditorTest,
} from '../surfaces.ts'
import * as stylex from '@stylexjs/stylex'
import { AtWidth } from '@qualy/ui/at-width'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { toast } from '@qualy/ui/toast'
import { ConfirmDialog, Field } from '@qualy/ui/admin'
import { Spinner } from '@qualy/ui/spinner'
import { EmptyRow } from '@qualy/ui/empty-row'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { downloadText, fileNameOf } from '@qualy/ui/download'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@qualy/ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from '@qualy/ui/tooltip'
import {
  CheckIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  CircleXIcon,
  CopyIcon,
  FileCodeIcon,
  HistoryIcon,
  ListChecksIcon,
  MoreHorizontalIcon,
  PanelsTopLeftIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  SaveIcon,
  SigmaIcon,
  Undo2Icon,
  UploadIcon,
} from 'lucide-react'
import { type AtomicSchema } from '@qualy/value-schema'
import { validateValue } from '@qualy/value-schema/validate'
import { formulaApi } from './api.ts'

import { isBlankSource, useDraftPreview, type DraftContract } from './use-draft-preview.ts'
import { appliedTests, reviewedExamples } from './review/candidate-review.ts'
import { useCandidateReview, type ReviewEvaluator } from './review/use-candidate-review.ts'
import { useReviewView } from './review/use-review-view.tsx'
import { ReviewTryRun } from './review/ReviewTryRun.tsx'
import { useDraftEvaluation } from './use-draft-evaluation.ts'
import { ContractTable } from './ContractTable.tsx'
import { contractWordsIssues } from '../contract-words.ts'
import { CASE_NOT_RUN } from '../report-codes.ts'
import { ExampleRow, type Verdict } from './ExampleRow.tsx'
import { exampleStyles } from './example-grid.ts'
import { constraintNote } from './constraint-words.ts'
import {
  contractReasonWords,
  fieldIssueWords,
  inputFactsOf,
  inputIssueWords,
  outcomeWords,
} from './report-words.ts'
import { VersionsDrawer, type HistoryList } from './VersionsDrawer.tsx'
import { VersionInfoDialog } from './VersionInfoDialog.tsx'
import { VersionSharingDialog } from './VersionSharingDialog.tsx'
import { FormulaDetailsDialog } from './FormulaDetailsDialog.tsx'
import { PublishDialog, type PublishCheck } from './PublishDialog.tsx'
import { ReleaseView } from './ReleaseView.tsx'
import { RevisionView } from './RevisionView.tsx'
import {
  ToneDot,
  InPlaceOfShellBar,
  WorkbenchBar,
  WorkbenchLayout,
  WorkbenchSkeleton,
  type Tone,
  type WorkbenchGate,
  type WorkbenchTab,
} from './WorkbenchLayout.tsx'
import { useWorkbenchPlacement } from './workbench-sizes.ts'
import { TryRunPanel, TryStatusNote, type TryStatus } from './TryRunPanel.tsx'
import { TryRecordsDrawer } from './TryRecordsDrawer.tsx'
import { sourceMark, useTryRecords, type TryRecord } from './try-records.ts'
import { NewExampleDialog } from './NewExampleDialog.tsx'
import { EditorArrival, LazyFormulaCodeEditor, loadEditorSession } from './lazy-editors.ts'
import { holdEditorLease } from './editor-lease.ts'
import {
  draftFingerprint,
  forgetLocalDraft,
  keepLocalDraft,
  readLocalDrafts,
  type LocalDraft,
} from './local-draft.ts'
import { EARLIER_KEEPER, forgetFormulaLocally } from './local-store.ts'
import { shortWhen } from './library-styles.ts'
import { workbenchStyles as w } from './workbench-styles.ts'
import { parseView, viewValue, type WorkbenchView } from './workbench-view.ts'
import { MINIMAL_EXAMPLE } from './starter-source.ts'
import { AtomicValueField, InputValueForm } from '@qualy/web-value-form/InputValueForm'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import {
  draftsFromStored,
  materializeField,
  materializeInput,
  type FieldDraft,
} from '@qualy/web-value-form/model'
import * as m from '#messages'

// One formula, laid out like the tool it is.
//
// A formula has one draft that is edited, a revision left behind by every save
// that changed its source or examples, and publications frozen under the names
// their author gave them. This page is the draft: write on the left, try on
// the right, and under both what stands between it and a publication - its
// examples, what the compiler made of it, the structure it takes. Its history
// sits beside the try-run, and opening a piece of it shows that state
// read-only in the same frame, with the way back to the draft always one
// press away. The draft's unsaved edits live here, so they outlive a look at
// the history.

/** the view the panel under the editor shows */
type PanelTab = 'examples' | 'compile' | 'contract'

/** where a restore reads the state it puts back */
type RestoreFrom =
  | { readonly kind: 'published-version'; readonly versionNo: number }
  | { readonly kind: 'draft-revision'; readonly revisionNo: number }

const styles = stylex.create({
  frame: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  // the formula's name, as a title: what it is called is a fact about the
  // formula rather than a field of the draft, and the press beside it opens
  // the one place where that fact and its description are written
  nameLine: { display: 'inline-flex', minWidth: 0, alignItems: 'center', gap: 4 },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    maxWidth: { default: '24rem', [breakpoints.phone]: '100%' },
    fontSize: { default: 15, [breakpoints.phone]: 17 },
    fontWeight: 600,
    letterSpacing: '-0.01em',
    color: tokens.foreground,
  },
  standing: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    whiteSpace: 'nowrap',
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  statusGroup: { display: 'inline-flex', alignItems: 'center', gap: 4 },
  statusDirty: { color: tokens.warningForeground },
  statusLink: {
    borderWidth: 0,
    cursor: 'pointer',
    fontFamily: 'inherit',
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 2,
  },
  statusUndo: {
    textDecorationLine: 'underline',
    textUnderlineOffset: 3,
  },
  provenance: { maxWidth: '18rem', whiteSpace: 'normal', overflowWrap: 'anywhere' },
  nameEdit: {
    display: 'inline-flex',
    width: 24,
    height: 24,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
    borderRadius: 6,
    padding: 0,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
  },
  chipQuiet: { color: tokens.mutedForeground },
  // what a tablet's bar goes without, so the formula keeps its name
  roomy: { display: { default: null, [breakpoints.tablet]: 'none' } },
  // the right half of the capsule, its outer end as round as the whole
  askHalf: { width: 30, borderRadius: '0 999px 999px 0' },
  tipHost: { display: 'inline-flex' },
  tipHostWide: { display: 'flex', width: '100%' },
  wide: { width: '100%' },
  sideNote: {
    minWidth: 0,
    fontSize: 11,
    textAlign: 'right',
    color: tokens.mutedForeground,
  },
  sideNoteOff: { color: tokens.warningForeground },
  notice: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 8,
    paddingInline: { default: 20, [breakpoints.phone]: layout.pageGutter },
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    fontSize: 13,
  },
  // An offer that must be seen and answered, but never at the cost of moving
  // the code under the caret: it floats at the foot of the source, over it.
  floating: {
    position: 'absolute',
    right: { default: 16, [breakpoints.phone]: 12 },
    bottom: { default: 16, [breakpoints.phone]: 12 },
    left: { default: 'auto', [breakpoints.phone]: 12 },
    zIndex: 4,
    display: 'flex',
    maxWidth: { default: '22rem', [breakpoints.phone]: 'none' },
    flexDirection: 'column',
    gap: 8,
    padding: 12,
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px ${tokens.divider}, ${tokens.elevation2}`,
    fontSize: 12.5,
  },
  floatingWords: { display: 'flex', flexDirection: 'column', gap: 2, lineHeight: 1.5 },
  floatingActions: { display: 'flex', alignItems: 'center', gap: 6 },
  noticeDanger: { backgroundColor: tokens.dangerSurface, color: tokens.danger },
  noticeWarning: {
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 12%, ${tokens.surface})`,
    color: tokens.foreground,
  },
  noticeWords: { minWidth: 0 },
  // a line with two ways out: on a phone the ways go under the words rather
  // than being squeezed beside them
  noticeWrapping: { flexWrap: 'wrap', rowGap: 8 },
  noticeWordsWhole: { flexBasis: { default: 'auto', [breakpoints.phone]: '100%' } },
  noticeTitle: { fontWeight: 600, marginRight: 8 },
  editorLoading: {
    display: 'flex',
    flexGrow: 1,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  // A formula nobody has written a line of: the choice of how to begin takes
  // the room the editor would have, so nothing is typed into a page that has
  // not been started
  emptyFill: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  emptyCard: {
    display: 'flex',
    maxWidth: 360,
    flexDirection: 'column',
    alignItems: 'center',
    gap: 10,
    paddingBlock: 22,
    paddingInline: 24,
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surface,
    textAlign: 'center',
  },
  emptyGlyph: { color: tokens.mutedForeground },
  emptyTitle: { margin: 0, fontSize: 15, fontWeight: 600 },
  emptyHint: { margin: 0, fontSize: 13, lineHeight: 1.6, color: tokens.mutedForeground },
  emptyActions: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  tryForm: { paddingInline: 16, paddingBottom: 12 },
  tryPending: {
    display: 'flex',
    minHeight: 150,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginInline: 16,
    marginBottom: 14,
    paddingInline: 16,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surfaceInset,
    fontSize: 12,
    lineHeight: 1.5,
    textAlign: 'center',
    color: tokens.mutedForeground,
  },
  tryPendingOff: { color: tokens.warningForeground },
  tryPendingSpinner: { width: 18, height: 18 },
  tryActions: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    paddingInline: 16,
    paddingBottom: 8,
  },
  tryInline: {
    display: 'inline-flex',
    minWidth: 0,
    alignItems: 'baseline',
    gap: 6,
    fontSize: 13,
  },
  tryInlineLabel: { flexShrink: 0, color: tokens.mutedForeground },
  tryInlineValue: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  tryNote: {
    margin: 0,
    paddingInline: 16,
    paddingBottom: 8,
    fontSize: 12,
    lineHeight: 1.5,
    color: tokens.mutedForeground,
  },
  // What a try can become, as one quiet line under the run: two ways to keep
  // it, side by side rather than wrapped under a button that ran out of room.
  trySaves: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 2,
    paddingLeft: 10,
    paddingRight: 16,
    paddingBottom: 12,
  },
  tryLink: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    height: 26,
    paddingInline: 6,
    borderWidth: 0,
    borderRadius: 6,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    fontFamily: 'inherit',
    fontSize: 12,
    whiteSpace: 'nowrap',
    color: {
      default: tokens.surfaceMutedForeground,
      ':hover': tokens.foreground,
      ':disabled': tokens.mutedForeground,
    },
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  actionCount: {
    display: 'inline-flex',
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingInline: 5,
    borderRadius: '9999px',
    backgroundColor: tokens.surfaceMuted,
    fontSize: 11,
    fontWeight: 400,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.surfaceMutedForeground,
  },
  // a quiet strip over a phone's list or code: what it holds, and one way on
  phoneStrip: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    minHeight: 36,
    paddingBlock: 6,
    paddingInline: 16,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    backgroundColor: tokens.surfaceInset,
    fontSize: 11,
    color: tokens.mutedForeground,
  },
  diagnosticRow: {
    cursor: 'pointer',
    backgroundColor: { default: null, ':hover': tokens.surfaceInset },
  },
  middle: { verticalAlign: 'middle' },
  // a head's own action reads at the head's size, not at the body's
  headAction: { fontSize: 11, fontWeight: 500 },
  monoAction: {
    fontFamily: 'ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Consolas, monospace',
    fontSize: 11.5,
    fontWeight: 400,
  },
  iconAction: {
    display: 'inline-flex',
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
    borderRadius: 6,
    padding: 0,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
  },
  stripBad: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    fontWeight: 500,
    color: tokens.danger,
  },
  stateLine: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    margin: 0,
    paddingBlock: 12,
    paddingInline: 16,
    fontSize: 13,
  },
  issues: {
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
  },
  failTitle: { fontWeight: 500, color: tokens.danger },
  lineGood: { flexShrink: 0, color: tokens.success },
  lineBad: { flexShrink: 0, color: tokens.danger },
  failCount: { fontSize: 12, color: tokens.mutedForeground },
  lineSpinner: { width: 12, height: 12 },
  caseSheet: { width: { default: 420, [breakpoints.phone]: null } },
  caseBody: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    gap: 12,
    overflowY: 'auto',
    paddingInline: 24,
    paddingBottom: 16,
  },
  // the three parts of a case, each under its own heading on its own ground
  casePart: { display: 'flex', flexDirection: 'column', gap: 6 },
  casePartTitle: {
    margin: 0,
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: '0.06em',
    color: tokens.mutedForeground,
  },
  casePartBody: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    padding: 12,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surfaceInset,
  },
  caseVerdict: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    margin: 0,
    paddingBlock: 10,
    paddingInline: 12,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surfaceInset,
    fontSize: 13,
  },
  caseVerdictGood: {
    backgroundColor: `color-mix(in oklab, ${tokens.success} 12%, ${tokens.surface})`,
    color: tokens.successForeground,
  },
  caseVerdictBad: {
    backgroundColor: `color-mix(in oklab, ${tokens.danger} 10%, ${tokens.surface})`,
    color: tokens.danger,
  },
  caseVerdictWords: { minWidth: 0, overflowWrap: 'anywhere' },
  caseFoot: { display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 6 },
  problemLine: { margin: 0, fontSize: 12, color: tokens.danger },
  // a phone's source tab: the editor, under a strip that says what stands against it
  phoneSource: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  phoneEditor: {
    position: 'relative',
    display: 'flex',
    minHeight: '18rem',
    flexGrow: 1,
    flexDirection: 'column',
  },
  phoneExamples: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
})

interface DraftTest {
  /** client-local identity: react keys, drafts, results and clientIds all
   * ride this, so copying or deleting a row can never shift state onto a
   * neighbour. Not persisted (yet) - reloading reseeds fresh keys. */
  key: string
  name: string
  inputText: string
  expected: string
}

const newTestKey = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2)

/** the wire/compare projection: identity is local, never sent or compared */
const bareTests = (tests: readonly DraftTest[]) => tests.map(({ key: _key, ...rest }) => rest)

/**
 * The same rows, spelled one way, for deciding whether anything changed.
 *
 * `inputText` is json a person typed on one side and json the database
 * handed back on the other, and jsonb does not keep the key order it was
 * given. Compared as bytes, a saved example whose parameters came back in a
 * different order read as an edit - so the workbench said unsaved forever,
 * and the only way out was to save again, which changed nothing.
 */
/**
 * A neighbour's change put into the editor and not saved or undone since:
 * what it brought, to tell whether the author changed it before saving,
 * and what the editor held before - the change before it included, if
 * there was one - to take it back out whole.
 */
interface AppliedChange {
  readonly ref: string
  /** what its neighbour called it, for the line that says it is in the editor */
  readonly title: string
  readonly source: string
  readonly tests: string
  readonly before: {
    readonly source: string
    readonly tests: DraftTest[]
    readonly applied: AppliedChange | null
  } | null
}

/** the rows as one string, for telling whether two sets of cases are the same */
const canonicalTests = (tests: readonly DraftTest[]) => JSON.stringify(comparableTests(tests))

/** cases as another plugin speaks of them, as the editor's rows */
const rowsOf = (list: readonly FormulaEditorTest[]): DraftTest[] =>
  list.map((test) => ({
    key: newTestKey(),
    name: test.name,
    inputText: JSON.stringify(test.input),
    expected: test.expected,
  }))

const comparableTests = (tests: readonly DraftTest[]) =>
  bareTests(tests).map((row) => {
    try {
      return {
        ...row,
        inputText: canonicalJson(JSON.parse(row.inputText === '' ? '{}' : row.inputText)),
      }
    } catch {
      // half-typed json is compared as it stands; it is a difference either way
      return row
    }
  })

/** JSON with object keys in a fixed order, so equal values compare equal */
const canonicalJson = (value: unknown): string =>
  JSON.stringify(value, (_key, held: unknown) =>
    held !== null && typeof held === 'object' && !Array.isArray(held)
      ? Object.fromEntries(
          Object.keys(held)
            .sort()
            .map((key) => [key, (held as Record<string, unknown>)[key]]),
        )
      : held,
  )

/** a refusal raised by this screen's own checks, worded here, never generic */
class LocalFinding extends Error {}

interface PublishFindings {
  readonly diagnostics?: readonly {
    line: number
    column: number
    code: string
    message: string
  }[]
  readonly report?: readonly {
    name: string
    passed: boolean
    expected: string
    actual?: string
    problems?: readonly {
      at: 'input' | 'expected' | 'output'
      parameter?: string
      reason: string
      constraint?: string
    }[]
    refusal?: string
    defect?: string
  }[]
  readonly issues?: readonly { path: string; reason: string }[]
  /** the guest's own words when contract extraction itself threw */
  readonly detail?: string
}

/** which refusal an error is, when it is one of the api's */
const tagOf = (error: unknown): string | undefined => {
  const tag = (error as { _tag?: unknown } | null | undefined)?._tag
  return typeof tag === 'string' ? tag : undefined
}

/** the structured data a refused publish carries, whichever refusal it was */
const findingsOf = (error: unknown): PublishFindings => {
  const carried = (error ?? {}) as PublishFindings
  return {
    ...(carried.diagnostics === undefined ? {} : { diagnostics: carried.diagnostics }),
    ...(carried.report === undefined ? {} : { report: carried.report }),
    ...(carried.issues === undefined ? {} : { issues: carried.issues }),
    ...(carried.detail === undefined ? {} : { detail: carried.detail }),
  }
}

/**
 * The parameter a refusal is about, out of the path the validator names.
 *
 * `properties.hours.x-qualy-maxScale` is about `hours`; `.x-qualy-maxScale`
 * is about the whole declaration and names nobody. The rest of the path is
 * the rule, which the words beside it already say.
 */
const parameterOf = (path: string): string | null => {
  const found = /(?:^|\.)properties\.([^.]+)/.exec(path)
  return found?.[1] ?? null
}

/**
 * The word to look for in the source when a refusal is pressed.
 *
 * A parameter's own name where the path names one; otherwise the setting it
 * is about - `.x-qualy-maximum` is written `maximum:` in the declaration, and
 * that is where its author will start reading.
 */
const sourceWordOf = (path: string): string | null => {
  const named = parameterOf(path)
  if (named !== null) return named
  const last = path
    .split('.')
    .filter((part) => part !== '')
    .at(-1)
  if (last === undefined) return null
  return last.replace(/^x-qualy-/, '')
}

/** the session key the page's own editor draws under; the diagnostics jump into it */
const draftSessionKey = (lease: string) => `${lease}/draft`

/** a hint on hover and focus, which a disabled control cannot carry itself */
function Hinted({
  hint,
  wide = false,
  children,
}: {
  readonly hint: string | null
  readonly wide?: boolean
  readonly children: ReactNode
}) {
  if (hint === null) return <>{children}</>
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} {...stylex.props(wide ? styles.tipHostWide : styles.tipHost)}>
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  )
}

// Give the workbench the full height from the first paint. The editor has
// its own way back, and navigation can be restored without leaving a draft.
export default function FormulaEditorPage() {
  const [navigation, setNavigation] = useState(false)
  return (
    <InPlaceOfShellBar value={!navigation}>
      <ScreenFill hideNavigation={!navigation} />
      <FormulaEditor navigation={navigation} onNavigation={setNavigation} />
    </InPlaceOfShellBar>
  )
}

function FormulaEditor({
  navigation,
  onNavigation,
}: {
  navigation: boolean
  onNavigation: (shown: boolean) => void
}) {
  const { functionId } = usePageRouteParams('functionId')
  const api = useApi(formulaApi)
  const run = useRunApi()
  const handlePlatformFailure = useHandlePlatformFailure()
  const query = useApiQuery(formulaApi)
  const queryClient = useQueryClient()
  const locale = useLocale()
  const words = usePickerWords()
  // the live check is the form's; the words for what it finds are this
  // screen's, and they are the same ones a run reports
  const explain = useCallback(
    (schema: AtomicSchema, _id: string, reason: string) => fieldIssueWords(schema, reason),
    [],
  )

  // an address that cannot name a formula is not asked about
  const shaped = isRecordId(functionId)
  const detail = useQuery({
    ...query.assessmentFormula.getFormulaFunction.queryOptions({ params: { functionId } }),
    enabled: shaped,
  })
  const fn = detail.data?.function
  const { available } = useAssistant()
  // Not there, not this reader's, or never read at all: the page says so
  // in place of the workbench. Somebody else's formula answers exactly as a
  // missing one does, so the words do not tell the two apart either.
  const loadFailure = useLoadFailure()
  const gone = { title: m.editor_goneTitle(), description: m.editor_goneHint() }
  const absent = shaped
    ? loadFailure.subject(detail, {
        missing: ['ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND'],
        copy: { missing: gone },
      })
    : loadFailure.missing({ copy: { missing: gone } })
  // Gone while the page was already showing it - deleted from another tab,
  // or no longer the reader's. Only a read that finds it missing or refused
  // is an answer once something was shown; any other failure keeps the page.
  const vanished = absent !== null && fn !== undefined
  const latestNo = fn?.latestVersionNo ?? null
  const latestRelease = useQuery({
    ...query.assessmentFormula.getFormulaVersion.queryOptions({
      params: { functionId, versionNo: String(latestNo ?? 0) },
    }),
    enabled: latestNo !== null,
  })
  // the tries this browser remembers for the draft
  const tryRecords = useTryRecords(functionId, 'draft')
  const versionCount = detail.data?.versionCount ?? 0
  // Where this draft was started from, when it was started from somebody
  // else's. A note about how it came to exist and nothing more: there is
  // no following the source, and no version of it to be behind.
  const copiedFrom = detail.data?.copiedFrom ?? null
  // the shell repeats the formula's name once the bar has scrolled away
  const titleRef = usePageTitle(fn?.name ?? m.list_title())
  // where somebody else's formula can be started from, when this viewer may go there
  const templatesHref = usePageHref('assessment-formula/templates')
  const goto = usePageNavigate()
  // Side by side where there is room, and on a phone the same parts spread
  // over tabs, with the step that comes next standing at the foot.
  const narrow = useIsMobile()
  // the editors' buffers, undo histories and language sessions live as long
  // as this page does, not as long as whatever currently draws them
  const [editorLease] = useState(() => `formula-page-${newTestKey()}`)
  useEffect(() => holdEditorLease(editorLease), [editorLease])
  // what waits behind a drawer: the formula's versions, and the tries this
  // browser remembers
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [recordsOpen, setRecordsOpen] = useState(false)
  // what the formula is called and what it is for, changed in one place
  const [editingDetails, setEditingDetails] = useState(false)
  // whose audience is open for changing; kept while the dialog closes, so
  // its words stay put as it slides away
  const [sharingFor, setSharingFor] = useState<{
    readonly versionNo: number
    readonly name: string
  } | null>(null)
  const [sharingOpen, setSharingOpen] = useState(false)
  // whose name and notes are open for rewriting, kept the same way
  const [infoFor, setInfoFor] = useState<{
    readonly versionNo: number
    readonly releaseName: string | null
    readonly releaseNotes: string | null
    readonly metadataRevision: number
  } | null>(null)
  const [infoOpen, setInfoOpen] = useState(false)
  // an example being written out, and what it starts from when a try opened it
  const [addingExample, setAddingExample] = useState(false)
  const [exampleSeed, setExampleSeed] = useState<{
    readonly drafts?: Readonly<Record<string, FieldDraft>>
    readonly expected?: string
  }>({})

  // which state of the formula is on screen - the draft, or a piece of its
  // history - kept in the address so a reload or back lands on it again
  const [viewParam, setViewParam] = usePageQueryState('view', '', { history: 'push' })
  const view = parseView(viewParam)
  // Only a press inside the page moves anything: arriving on a link straight
  // to a version is simply where the reader is, with nothing to slide in.
  const [motion, setMotion] = useState<'forward' | 'back' | null>(null)
  const showView = (next: WorkbenchView) => {
    setMotion(next.kind === 'draft' ? 'back' : 'forward')
    setViewParam(viewValue(next))
  }
  const [historyList, setHistoryList] = useState<HistoryList>('releases')
  const [phoneTab, setPhoneTab] = useState('source')
  const [publishOpen, setPublishOpen] = useState(false)
  const [publishFailure, setPublishFailure] = useState<string | null>(null)
  const [nameProblem, setNameProblem] = useState<string | null>(null)
  // the one question a replacing action asks first, and what answering yes does
  const [confirming, setConfirming] = useState<{
    readonly title: string
    readonly description: string
    readonly confirmLabel: string
    readonly act: () => void
  } | null>(null)
  // apart from the question, so its words stay put while the dialog closes
  const [confirmOpen, setConfirmOpen] = useState(false)
  const ask = (question: NonNullable<typeof confirming>) => {
    setConfirming(question)
    setConfirmOpen(true)
  }

  const [source, setSource] = useState('')
  const [tests, setTests] = useState<DraftTest[]>([])
  // A neighbour's change put into the editor, not saved or undone since:
  // what it brought, to tell whether the author changed it before saving,
  // and what the editor held before, to take it back out whole. It moves
  // the source and the cases together, so they are saved together.
  const [applied, setApplied] = useState<AppliedChange | null>(null)
  // A save of such a change that is waiting for the new source's contract,
  // and what the editor held when it was asked for: it saves that or nothing.
  const [waitingSave, setWaitingSave] = useState<{
    readonly source: string
    readonly tests: string
  } | null>(null)
  // The column beside the source: the try-run, or a neighbour's panel. A
  // panel is shown once it says it has something to offer on this formula.
  const everyPanel = useUiCollection(formulaEditorPanels).toSorted(
    (a, b) => (a.order ?? 0) - (b.order ?? 0),
  )
  const [panelOffers, setPanelOffers] = useState<Readonly<Record<string, boolean>>>({})
  const panels = everyPanel.filter((panel) => panelOffers[panel.id] === true)
  const [side, setSide] = useState<string | null>(null)
  const pendingPanels = useRef(new Set<string>())
  const { placement, changePlacement } = useWorkbenchPlacement()
  // the panel that put up the proposal under review, for the mark the review wears
  const [reviewBy, setReviewBy] = useState<string | null>(null)
  // where the panel showing puts controls of its own, in the head of the column
  const [sideHead, setSideHead] = useState<HTMLElement | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [findings, setFindings] = useState<PublishFindings>({})

  // Whether the author has begun. A formula whose saved draft is empty opens
  // on the two ways to start instead of on an editor; once one is taken, the
  // editor stays even if every line is deleted again.
  const [started, setStarted] = useState(false)
  const [baseRevision, setBaseRevision] = useState<number | null>(null)
  const [remoteMoved, setRemoteMoved] = useState(false)
  // edits this browser kept from earlier visits and other tabs, newest first,
  // offered one at a time before anything else is kept
  const [offered, setOffered] = useState<readonly LocalDraft[]>([])
  const localDraft = offered[0] ?? null
  // what the draft held at baseRevision, when this page knows it
  const baseFingerprint = useRef<string | null>(null)
  // this page among the tabs that may keep edits for the same formula
  const [keeper] = useState(
    () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
  )
  // bumps exactly when the buffer must ADOPT `source` (discard local, a
  // clean refetch); the editor never infers adoption from value changes
  const [editorSeed, setEditorSeed] = useState(0)

  // ---- the draft contract: what the CURRENT buffer compiles to ---------
  // A review reads the contract of what it changes, which is most often the
  // very draft in the editor: one source is compiled once for both.
  const compiled = useRef<{ source: string; answer: Promise<DraftContract> } | null>(null)
  const fetchPreview = useCallback(
    (sourceTs: string) => {
      if (compiled.current?.source === sourceTs) return compiled.current.answer
      const answer = run(
        api.assessmentFormula.previewFormulaDraft({
          params: { functionId },
          payload: { sourceTs },
        }),
      ) as Promise<DraftContract>
      const kept = { source: sourceTs, answer }
      compiled.current = kept
      // a refusal is not kept: asked again, it may pass
      answer.catch(() => {
        if (compiled.current === kept) compiled.current = null
      })
      return answer
    },
    [api, run, functionId],
  )
  // only the draft is ever compiled here: a publication or a saved revision
  // on screen is read as it was frozen, and asks the compiler nothing
  const preview = useDraftPreview(
    fn === undefined || view.kind !== 'draft' ? null : source,
    fetchPreview,
    formatError,
  )
  // A proposal under review is tried through the same evaluator, on the
  // examples as the author settles them; nothing of it touches the draft.
  const reviewEvaluator = useMemo(
    (): ReviewEvaluator => ({
      evaluate: (sourceTs, cases) =>
        run(
          api.assessmentFormula.evaluateFormulaDraft({
            params: { functionId },
            payload: { sourceTs, cases },
          }),
        ) as ReturnType<ReviewEvaluator['evaluate']>,
      preview: fetchPreview,
    }),
    [api, run, functionId, fetchPreview],
  )
  const { review, open: openReview } = useCandidateReview(reviewEvaluator)
  // nothing written yet - once the server's draft is in the editor, so the
  // empty buffer before it arrives is not mistaken for an empty formula
  const blank = fn !== undefined && baseRevision !== null && isBlankSource(source)
  // screens render from the last contract that compiled; running and saving
  // tests take their authority from preview.current alone. An emptied editor
  // has no structure, whatever it held before.
  const contract = blank ? null : (preview.lastGood?.contract ?? null)

  // per-row form drafts; the row's inputText stays the stored truth and
  // the drafts are the editing view over it. A changed contract identity
  // re-derives every view (legal stored values survive verbatim).
  const [rowDrafts, setRowDrafts] = useState<Record<string, Record<string, FieldDraft>>>({})
  const [rowIssues, setRowIssues] = useState<Record<string, ReadonlyMap<string, string>>>({})
  const [tryDrafts, setTryDrafts] = useState<Record<string, FieldDraft>>({})
  const [tryIssues, setTryIssues] = useState<ReadonlyMap<string, string> | undefined>(undefined)
  // how the last press came out, stamped so two presses in a row each get
  // their own beat on the button
  const [tryVerdict, setTryVerdict] = useState<{
    at: number
    kind: 'refused' | 'ran' | 'failed'
  } | null>(null)
  interface RunOutcome {
    readonly passed?: boolean
    readonly actual?: string
    readonly refusal?: string
    readonly defect?: string
    readonly problems?: unknown
    /** the buffer this ran against */
    readonly forSource: string
    /** the case (input + expectation) this ran; edits make it stale too */
    readonly forCase: string
    /** when it ran, for the try-run's own line */
    readonly at?: number
  }
  const [runResults, setRunResults] = useState<Record<string, RunOutcome>>({})
  /** which lines the run in flight is about, so each answers where it was pressed */
  const [runningKeys, setRunningKeys] = useState<readonly string[]>([])
  const [tryResult, setTryResult] = useState<RunOutcome | null>(null)
  const [running, setRunning] = useState(false)
  // the panel under the editor: which view it shows, and which cases are
  // open for editing there
  const [tab, setTab] = useState<PanelTab>('examples')
  // the case open in the sheet; kept after the sheet closes so its words
  // stay put while it slides away
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const openCase = (key: string) => {
    setEditingKey(key)
    setSheetOpen(true)
  }
  // A refused publish speaks about the source it compiled. Its compiler and
  // contract findings are shown while that is still the source on screen,
  // and not once the author has typed past them.
  const [findingsFor, setFindingsFor] = useState<string | null>(null)
  const publishedSource = useRef('')
  useEffect(() => {
    setRowDrafts({})
    setRowIssues({})
  }, [contract?.contractSha256])

  const fieldIssueText = (schema: AtomicSchema | undefined, reason: string): string =>
    fieldIssueWords(schema, reason)

  const translateIssues = (
    schema: DraftContract['inputSchema'],
    issues: ReadonlyMap<string, string>,
  ): ReadonlyMap<string, string> => inputIssueWords(schema, issues)

  const rowByKey = (key: string): DraftTest | undefined => tests.find((one) => one.key === key)

  const storedInput = (row: DraftTest | undefined): unknown => {
    if (row === undefined) return undefined
    try {
      return JSON.parse(row.inputText === '' ? '{}' : row.inputText)
    } catch {
      return undefined
    }
  }

  /** what a result answered: the exact case content at run time */
  const caseFingerprint = (row: DraftTest): string => JSON.stringify([row.inputText, row.expected])

  /** the row's editing view: live drafts, or the stored value redrawn */
  const draftsOfRow = (row: DraftTest): Record<string, FieldDraft> =>
    rowDrafts[row.key] ??
    (contract === null ? {} : draftsFromStored(contract.inputSchema, storedInput(row)))

  const editRow = (row: DraftTest, name_: string, draft: FieldDraft) => {
    if (contract === null) return
    const next = { ...draftsOfRow(row), [name_]: draft }
    setRowDrafts((previous) => ({ ...previous, [row.key]: next }))
    const materialized = materializeInput(contract.inputSchema, next)
    if (materialized.value !== null) {
      setTests(
        tests.map((one) =>
          one.key === row.key ? { ...one, inputText: JSON.stringify(materialized.value) } : one,
        ),
      )
      setRowIssues((previous) => {
        const { [row.key]: _dropped, ...rest } = previous
        return rest
      })
      return
    }
    setRowIssues((previous) => ({
      ...previous,
      [row.key]: translateIssues(contract.inputSchema, materialized.issues),
    }))
  }

  /** the expected value judged against the output contract; '' = not yet given */
  const expectedIssueOf = (row: DraftTest, against: DraftContract | null): string | null => {
    if (against === null || row.expected === '') return null
    const outcome = materializeField(against.outputSchema, row.expected)
    if (outcome.kind === 'invalid') return fieldIssueText(against.outputSchema, outcome.reason)
    if (outcome.kind === 'empty') return null
    const wrong = validateValue(against.outputSchema, outcome.value)
    return wrong.length === 0 ? null : fieldIssueText(against.outputSchema, wrong[0]!.reason)
  }

  /** whether a row's STORED case satisfies a given contract, output included */
  const rowLegalAgainst = (row: DraftTest, against: DraftContract | null): boolean => {
    if (against === null) return true
    const stored = storedInput(row)
    if (stored === undefined) return false
    if (validateValue(against.inputSchema, stored).length > 0) return false
    return expectedIssueOf(row, against) === null
  }

  const rowLegal = (row: DraftTest): boolean => rowLegalAgainst(row, contract)

  // A case whose fields on screen make no input yet - a required one
  // emptied, a value that does not read - keeps its last whole input as
  // the one stored. What is on screen is then not what a save, a publish or
  // a neighbour would take, so every one of them sees the case as
  // unfinished rather than take the stored value in its place.
  const unfinishedOf = (row: DraftTest): boolean => (rowIssues[row.key]?.size ?? 0) > 0
  const unfinishedRows = (): DraftTest[] => tests.filter(unfinishedOf)
  /** a case as words name it: its name, or its place among the cases */
  const caseLabel = (row: DraftTest): string =>
    row.name.trim() === '' ? `#${tests.indexOf(row) + 1}` : row.name
  /** lets go of what was typed into a case and not finished: its stored input stands */
  const revertCase = (key: string) => {
    setRowDrafts(({ [key]: _dropped, ...rest }) => rest)
    setRowIssues(({ [key]: _dropped, ...rest }) => rest)
  }

  // ---- one evaluator, always against a FROZEN snapshot -----------------
  // ensureFresh may resolve for a newer buffer than the click; the run then
  // uses that newer pair wholesale - schema and source always travel
  // together, and results are stamped with what they actually ran.
  interface RunSnapshot {
    readonly sourceTs: string
    readonly contract: DraftContract
  }
  const freezeForRun = async (): Promise<RunSnapshot | null> => {
    const fresh = await preview.ensureFresh()
    if (fresh.status !== 'ready') {
      // a press that cannot run says why: silence reads as a broken button
      toast.info((isBlankSource(source) ? m.editor_runNeedsSource : m.editor_runNeedsCompile)())
      return null
    }
    return { sourceTs: fresh.source, contract: fresh.contract }
  }

  const evaluation = useDraftEvaluation(setFailure)
  const evaluate = async (
    sourceTs: string,
    cases: readonly { clientId: string; input: unknown; expected?: string }[],
  ) => {
    const outcome = await evaluation.mutateAsync({
      params: { functionId },
      payload: { sourceTs, cases },
    })
    return outcome.cases
  }

  const runRows = async (keys: readonly string[]) => {
    setRunning(true)
    setRunningKeys(keys)
    setFailure(null)
    try {
      const snapshot = await freezeForRun()
      if (snapshot === null) return
      // capture each runnable row's content NOW; later edits mark results
      // stale rather than confusing what actually ran
      const frozen = keys
        .map((key) => rowByKey(key))
        .filter((row): row is DraftTest => row !== undefined)
        .map((row) => ({
          key: row.key,
          fingerprint: caseFingerprint(row),
          input: storedInput(row),
          expected: row.expected,
        }))
        .filter((row) => row.input !== undefined)
      if (frozen.length === 0) return
      const answers = await evaluate(
        snapshot.sourceTs,
        frozen.map((row) => ({
          clientId: row.key,
          input: row.input,
          ...(row.expected === '' ? {} : { expected: row.expected }),
        })),
      )
      const byKey = new Map(frozen.map((row) => [row.key, row]))
      setRunResults((previous) => {
        const next = { ...previous }
        for (const answer of answers) {
          const asked = byKey.get(answer.clientId)
          if (asked === undefined) continue
          next[answer.clientId] = {
            ...answer,
            forSource: snapshot.sourceTs,
            forCase: asked.fingerprint,
          }
        }
        return next
      })
    } catch {
      // The evaluation boundary has already presented the failure.
    } finally {
      setRunning(false)
      setRunningKeys([])
    }
  }

  const runTry = async () => {
    setRunning(true)
    setFailure(null)
    setTryIssues(undefined)
    try {
      const snapshot = await freezeForRun()
      if (snapshot === null) return
      const frozenDrafts = { ...tryDrafts }
      const materialized = materializeInput(snapshot.contract.inputSchema, frozenDrafts)
      if (materialized.value === null) {
        // Said twice on purpose. The fields mark themselves, but on a long
        // contract they mark themselves somewhere the reader is not looking
        // - so the press answers where it was made, and a notice says how
        // much there is to go and find.
        const words = translateIssues(snapshot.contract.inputSchema, materialized.issues)
        setTryIssues(words)
        setTryVerdict({ at: Date.now(), kind: 'refused' })
        toast.error(m.editor_runNeedsFields({ count: words.size }))
        return
      }
      const answers = await evaluate(snapshot.sourceTs, [
        { clientId: 'try', input: materialized.value },
      ])
      const answer = answers[0]!
      tryRecords.add({
        input: materialized.value,
        outcome: {
          ...(answer.actual === undefined ? {} : { actual: answer.actual }),
          ...(answer.refusal === undefined ? {} : { refusal: answer.refusal }),
          ...(answer.defect === undefined ? {} : { defect: answer.defect }),
        },
        mark: sourceMark(snapshot.sourceTs),
      })
      setTryResult({
        ...answers[0]!,
        at: Date.now(),
        forSource: snapshot.sourceTs,
        forCase: JSON.stringify(frozenDrafts),
      })
      // it ran; whether the formula liked its input is the result's to say
      setTryVerdict({
        at: Date.now(),
        kind: answer.actual === undefined ? 'failed' : 'ran',
      })
    } catch {
      // The evaluation boundary has already presented the failure.
      setTryVerdict({ at: Date.now(), kind: 'failed' })
    } finally {
      setRunning(false)
    }
  }

  /** a try result speaks for the current screen only while neither the
   * code nor the inputs moved; a stale actual may NOT become an expected */
  const tryStale = (outcome: RunOutcome): boolean =>
    outcome.forSource !== source || outcome.forCase !== JSON.stringify(tryDrafts)

  /**
   * An example's input, taken over by the try column.
   *
   * It leaves the reader where the values now are: the sheet it may have
   * been pressed in closes, a phone moves to the try tab, and a word says
   * it happened. Pressed from a sheet it used to do all of its work behind
   * that sheet, which read as a button that did nothing.
   */
  const loadIntoTry = (row: DraftTest) => {
    if (contract === null) return
    setTryDrafts(draftsFromStored(contract.inputSchema, storedInput(row)))
    setTryIssues(undefined)
    setTryResult(null)
    setSheetOpen(false)
    setPhoneTab('try')
    toast.success(m.editor_loadedIntoTry())
  }

  const seededTests = (loaded: NonNullable<typeof fn>) =>
    loaded.draftTests.map((test) => ({
      key: newTestKey(),
      name: test.name,
      inputText: JSON.stringify(test.input),
      expected: test.expected,
    }))

  /** what a server draft holds, as the fingerprint a kept edit names its base by */
  const serverFingerprint = (held: {
    readonly draftSourceTs: string
    readonly draftTests: readonly {
      readonly name: string
      readonly input: unknown
      readonly expected: string
    }[]
  }): string =>
    draftFingerprint(
      `${held.draftSourceTs}\u0000${JSON.stringify(
        comparableTests(
          held.draftTests.map((test) => ({
            key: '',
            name: test.name,
            inputText: JSON.stringify(test.input),
            expected: test.expected,
          })),
        ),
      )}`,
    )

  /** takes the server's draft as the editor's, dropping what was held locally */
  const adopt = (loaded: NonNullable<typeof fn>) => {
    baseFingerprint.current = serverFingerprint(loaded)
    setSource(loaded.draftSourceTs)
    if (!isBlankSource(loaded.draftSourceTs)) setStarted(true)
    setTests(seededTests(loaded))
    setBaseRevision(loaded.draftRevision)
    setRemoteMoved(false)
    setEditorSeed((seed) => seed + 1)
  }

  // what the editor holds that the server's draft does not; the name is not
  // among them - it is written straight to the formula, never left unsaved
  const differsFromServer = (
    loaded: NonNullable<typeof fn>,
    held: { readonly source: string; readonly tests: readonly unknown[] },
  ): boolean =>
    held.source !== loaded.draftSourceTs ||
    JSON.stringify(comparableTests(held.tests as readonly DraftTest[])) !==
      JSON.stringify(comparableTests(seededTests(loaded)))

  // The editor follows the server draft only while it holds nothing of its
  // own. The first arrival is adopted; a revision this page saved itself is
  // already the editor's; a revision somebody else saved is followed when
  // there is nothing unsaved here, and otherwise raises the banner and leaves
  // the text alone.
  useEffect(() => {
    if (fn === undefined) return
    if (baseRevision === null) {
      adopt(fn)
      // edits this browser kept, from a visit that ended before they were saved
      const loaded = fn
      void readLocalDrafts(loaded.id).then((kept) => {
        const worth = kept.filter((one) => differsFromServer(loaded, one))
        // what the server already holds is nothing to offer
        for (const one of kept) {
          if (!worth.includes(one)) void forgetLocalDraft(loaded.id, one.keptBy ?? EARLIER_KEEPER)
        }
        setOffered(worth)
      })
      return
    }
    if (fn.draftRevision === baseRevision) return
    // Unsaved is told from the draft this editor started on, not from the one
    // that just arrived, which differs from anything held here by being new.
    // What already equals the new one has nothing to lose either.
    const held = draftFingerprint(`${source}\u0000${JSON.stringify(comparableTests(tests))}`)
    const untouched = unfinishedRows().length === 0 && held === baseFingerprint.current
    if (!untouched && differsFromServer(fn, { source, tests: bareTests(tests) })) {
      setRemoteMoved(true)
      return
    }
    // the text changed under the reader without their doing: said once
    if (differsFromServer(fn, { source, tests: bareTests(tests) }))
      toast.success(m.editor_followed({ revision: fn.draftRevision }))
    adopt(fn)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fn?.id, fn?.draftRevision])

  const discardLocal = () => {
    if (fn === undefined) return
    adopt(fn)
  }

  /**
   * Keep what is written here and carry on from where the draft now stands.
   *
   * The banner used to offer one way out, and it threw the author's work
   * away. Every write this page can make carries the revision it was based
   * on, so while that stays stale each of them is refused and the only
   * offered press was the destructive one. Re-basing changes the token and
   * nothing else: the next save is an ordinary save, over a draft that has
   * moved, which is what the concurrency token is there to let somebody
   * decide about.
   */
  const rebaseOnRemote = () => {
    if (fn === undefined) return
    baseFingerprint.current = serverFingerprint(fn)
    setBaseRevision(fn.draftRevision)
    setRemoteMoved(false)
  }

  /**
   * Puts the edits this browser kept back into the editor, as one undoable
   * step - in place of what is in it, which is asked about first where
   * there is anything unsaved there.
   */
  const takeLocalDraft = () => {
    if (fn === undefined || localDraft === null) return
    if (dirty()) {
      ask({
        title: m.editor_localDraftReplaceTitle(),
        description: m.editor_localDraftReplaceBody(),
        confirmLabel: m.editor_localDraftReplaceConfirm(),
        act: putBackLocal,
      })
      return
    }
    putBackLocal()
  }
  const putBackLocal = () => {
    if (fn === undefined || localDraft === null) return
    // the same number is not yet the same draft: a draft put back from a
    // copy counts its revisions again, so what it held has to match too
    const sameBase =
      localDraft.baseRevision === fn.draftRevision &&
      (localDraft.baseFingerprint === undefined ||
        localDraft.baseFingerprint === serverFingerprint(fn))
    setSource(localDraft.source)
    setTests(localDraft.tests.map((test) => ({ key: newTestKey(), ...test })))
    // a change kept with the edits is still theirs to save, though no longer to undo
    setApplied(
      localDraft.candidate === undefined
        ? null
        : { ...localDraft.candidate, title: localDraft.candidate.title ?? '', before: null },
    )
    baseFingerprint.current = localDraft.baseFingerprint ?? null
    setBaseRevision(localDraft.baseRevision)
    setRemoteMoved(!sameBase)
    setEditorSeed((seed) => seed + 1)
    // the others that were on offer stay kept for another visit to choose
    setOffered([])
    // the taken row is this page's from here on
    void forgetLocalDraft(fn.id, localDraft.keptBy ?? EARLIER_KEEPER)
    void keepLocalDraft({ ...localDraft, keptBy: keeper, keptAt: Date.now() })
  }

  /** lets go of the edits on offer, and offers the next kept ones, if any */
  const dropLocalDraft = () => {
    if (fn !== undefined && localDraft !== null) {
      void forgetLocalDraft(fn.id, localDraft.keptBy ?? EARLIER_KEEPER)
    }
    setOffered((current) => current.slice(1))
  }

  type ParsedTests =
    | { readonly tests: { name: string; input: unknown; expected: string }[] }
    | { readonly invalidLabel: string }

  const parsedTests = (): ParsedTests => {
    const collected: { name: string; input: unknown; expected: string }[] = []
    for (const [index, test] of tests.entries()) {
      try {
        collected.push({
          name: test.name,
          input: JSON.parse(test.inputText === '' ? '{}' : test.inputText) as unknown,
          expected: test.expected,
        })
      } catch {
        return { invalidLabel: test.name === '' ? `#${index + 1}` : test.name }
      }
    }
    return { tests: collected }
  }

  const refresh = () => queryClient.invalidateQueries({ queryKey: query.assessmentFormula.key() })

  // the two dirts, apart on purpose: big code edits may leave cases
  // temporarily broken, and that must never hold the CODE hostage
  const sourceChanged = (): boolean => (fn === undefined ? false : source !== fn.draftSourceTs)
  const sourceDirty = (): boolean => sourceChanged()
  const testsDirty = (): boolean =>
    fn === undefined
      ? false
      : unfinishedRows().length > 0 ||
        JSON.stringify(comparableTests(tests)) !== JSON.stringify(comparableTests(seededTests(fn)))
  const dirty = (): boolean => sourceDirty() || testsDirty()
  useAssistantLocation(fn?.name, fn?.draftRevision.toString(), dirty())

  /** the cases as a neighbour reads them: those whose input is readable json */
  const readableTests = () => {
    const list: FormulaEditorTest[] = []
    let unreadable = 0
    for (const test of tests) {
      try {
        const input: unknown = JSON.parse(test.inputText === '' ? '{}' : test.inputText)
        if (input !== null && typeof input === 'object' && !Array.isArray(input)) {
          list.push({
            name: test.name,
            input: input as Record<string, unknown>,
            expected: test.expected,
          })
        } else unreadable++
      } catch {
        unreadable++
      }
    }
    return { tests: list, unreadable }
  }

  /** a change put into the editor as one edit: its source and its examples together */
  const putIn = (change: {
    readonly ref: string
    readonly title: string
    readonly source: string
    readonly tests: readonly FormulaEditorTest[]
  }) => {
    const rows = rowsOf(change.tests)
    setApplied({
      ref: change.ref,
      title: change.title,
      source: change.source,
      tests: canonicalTests(rows),
      before: { source, tests, applied },
    })
    setSource(change.source)
    setTests(rows)
    setEditorSeed((seed) => seed + 1)
    // a formula written from nothing has been begun
    setStarted(true)
    setWaitingSave(null)
  }

  /** whether the editor still holds what a change was made from: a case half typed over is not that */
  const holds = (base: FormulaEditorProposal['base']) =>
    source === base.source &&
    unfinishedRows().length === 0 &&
    canonicalTests(tests) === canonicalTests(rowsOf(base.tests))

  // The proposal under review, put into the editor as the author settled
  // it - onto what it was made from only. Where the editor has moved since,
  // it would replace what the author wrote meanwhile without their having
  // seen that go, so it does not go in at all. What its neighbour cautions
  // about is agreed to first.
  const reviewStale =
    !!review?.proposal.saveFrom &&
    (fn?.draftRevision !== review.proposal.saveFrom.revision ||
      fn.status === 'archived' ||
      remoteMoved)
  const reviewMoved = reviewStale || (review !== null && !holds(review.proposal.base))
  // what is up as the page stands now, for a confirmation answered later
  const reviewNow = useRef({ review, moved: reviewMoved })
  reviewNow.current = { review, moved: reviewMoved }
  const applyReview = () => {
    if (review === null || reviewMoved || fn === undefined || view.kind !== 'draft') return
    const act = () => {
      // Answered after the question was put: whatever is up now has to be
      // the proposal it was put about, still able to go in.
      const now = reviewNow.current
      if (
        now.review?.proposal.ref !== review.proposal.ref ||
        now.review.proposal.busy !== undefined ||
        now.review.proposal.applyHeld !== undefined ||
        now.review.choices !== review.choices ||
        now.moved
      )
        return
      if (review.proposal.saveFrom) {
        if (save.isPending || dirty()) return
        save.mutate({
          source: review.proposal.source,
          tests: [...appliedTests(review.rows, review.choices)],
          applied: null,
          unfit: 0,
          proposal: review.proposal,
          edited: Object.values(review.choices.decisions).includes('rejected'),
        })
        return
      }
      putIn({
        ref: review.proposal.ref,
        title: review.proposal.title,
        source: review.proposal.source,
        tests: appliedTests(review.rows, review.choices),
      })
      openReview(null)
      toast.success(m.editor_appliedToast())
    }
    const cautions = review.proposal.cautions ?? []
    if (cautions.length === 0) {
      act()
      return
    }
    ask({
      title: m.review_cautionTitle(),
      description: cautions.join(' '),
      confirmLabel: m.review_cautionConfirm(),
      act,
    })
  }

  /**
   * The change last put in, taken back out: its source and its cases
   * together. What the author wrote on top of it would go too, so that is
   * asked about first.
   */
  const undoChange = () => {
    const before = applied?.before
    if (applied === null || before === undefined || before === null) return
    const restore = () => {
      setSource(before.source)
      setTests(before.tests)
      setEditorSeed((seed) => seed + 1)
      // a change put in before this one is the editor's again, still to be saved
      setApplied(before.applied)
      setWaitingSave(null)
    }
    if (source === applied.source && canonicalTests(tests) === applied.tests) {
      restore()
      return
    }
    ask({
      title: m.editor_undoAppliedTitle(),
      description: m.editor_undoAppliedBody(),
      confirmLabel: m.editor_undoAppliedConfirm(),
      act: restore,
    })
  }

  /** every row satisfies a given contract, expectation included */
  const allRowsLegalAgainst = (against: DraftContract): boolean =>
    tests.every((row) => rowLegalAgainst(row, against))

  /** tests may only claim contract-checked when the preview is READY for
   * the exact buffer on screen; the lastGood convenience never qualifies */
  const testsSaveable = (): boolean =>
    preview.current.status === 'ready' &&
    preview.current.source === source &&
    unfinishedRows().length === 0 &&
    allRowsLegalAgainst(preview.current.contract)

  interface SavePatch {
    readonly proposal?: FormulaEditorProposal
    readonly edited?: boolean
    readonly source: string | null
    readonly tests: { name: string; input: unknown; expected: string }[] | null
    /** the neighbour's change this save carries, as the editor held it when asked */
    readonly applied: typeof applied
    /** how many examples the saved source no longer takes, where that was checked */
    readonly unfit: number
  }

  /** what a save answers with: the draft as the server now holds it */
  interface SavedDraft {
    readonly draftRevision: number
    readonly draftSourceTs: string
    readonly draftTests: readonly { name: string; input: unknown; expected: string }[]
  }

  // a real PATCH: only what changed travels, so a clean save is a business
  // no-op instead of a new revision and a new audit row
  const saveEffect = (
    patch: Pick<SavePatch, 'source' | 'tests' | 'applied' | 'proposal' | 'edited'>,
  ) =>
    api.assessmentFormula.updateFormulaDraft({
      params: { functionId },
      payload: {
        expectedDraftRevision: baseRevision ?? fn!.draftRevision,
        ...(patch.source === null ? {} : { draftSourceTs: patch.source }),
        ...(patch.tests === null ? {} : { draftTests: patch.tests }),
        ...(patch.proposal?.saveFrom
          ? { candidate: { ref: patch.proposal.saveFrom.ref, edited: !!patch.edited } }
          : patch.applied === null
            ? {}
            : {
                candidate: {
                  ref: patch.applied.ref,
                  edited:
                    source !== patch.applied.source ||
                    canonicalTests(tests) !== patch.applied.tests,
                },
              }),
      },
    })

  const save = useApiMutation({
    mutationFn: (patch: SavePatch) => saveEffect(patch),
    onMutate: () => setFailure(null),
    onSuccess: async (result: { function: SavedDraft }, patch) => {
      // this page's own save: the revision it made is already the editor's,
      // so the refetch below adopts nothing over what was typed meanwhile
      baseFingerprint.current = serverFingerprint(result.function)
      setBaseRevision(result.function.draftRevision)
      if (patch.proposal) {
        setSource(result.function.draftSourceTs)
        setTests(
          result.function.draftTests.map((t) => ({
            key: newTestKey(),
            name: t.name,
            inputText: JSON.stringify(t.input),
            expected: t.expected,
          })),
        )
        setEditorSeed((n) => n + 1)
        setStarted(true)
        openReview(null)
        patch.proposal.onDecision?.('applied')
      }
      // The change it carried is the draft's history now. One put in while
      // this save was on its way is another change, and stays to be saved.
      setApplied((now) => (now === patch.applied ? null : now))
      if (patch.unfit > 0) toast.warning(m.editor_savedExamplesUnfit({ count: patch.unfit }))
      else toast.success(m.editor_saved())
      await refresh()
    },
    onError: (error) => {
      switch (error._tag) {
        case 'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND':
          setFailure(m.error_functionNotFound())
          return
        case 'ASSESSMENT_FORMULA_FUNCTION_ARCHIVED':
          setFailure(m.error_functionArchived())
          return
        case 'ASSESSMENT_FORMULA_DRAFT_CONFLICT':
          void refresh()
          setFailure(m.error_draftConflict())
          return
        case 'ASSESSMENT_FORMULA_DETAILS_CONFLICT':
          setFailure(m.error_detailsConflict())
          return
        case 'ASSESSMENT_FORMULA_SOURCE_TOO_LARGE':
          setFailure(m.error_sourceTooLarge())
          return
        case 'ASSESSMENT_FORMULA_TESTS_TOO_LARGE':
          setFailure(m.error_testsTooLarge())
          return
        case 'ASSESSMENT_FORMULA_AUTHORING_BUSY':
          setFailure(m.error_authoringBusy())
          return
        default:
          assertNever(error)
      }
    },
  })

  // local validation stays OUT of the mutation: a malformed example is this
  // screen's own finding, named precisely, never blurred into the generic
  // api-failure copy (measured: it read as "something went wrong" with no
  // request ever sent, which explained nothing)
  const saveDraft = () => {
    // nothing to save into: the edits stay on screen to be taken away
    if (view.kind !== 'draft' || vanished) return
    // a proposal is up in the editor's place: what a save would keep is not
    // what is on screen, so it waits until the proposal is applied or put down
    if (review !== null) {
      toast.info(m.review_saveHeld())
      return
    }
    // the draft moved under these edits: saving waits for the choice the
    // notice above offers, rather than writing over it unasked
    if (remoteMoved) {
      setFailure(m.editor_remoteMovedSaveHeld())
      return
    }
    const wantTests = testsDirty()
    const canTests = wantTests && testsSaveable()
    const open = unfinishedRows()[0]
    // A neighbour's change moved the source and the cases together, so what
    // is saved of it is checked together, once the new source's contract is
    // known: the cases it changed go with the source or the save waits to be
    // put right, and the cases it left alone are said if they no longer fit.
    let unfit = 0
    if (applied !== null) {
      if (open !== undefined) {
        setFailure(m.editor_unfinishedSaveHeld({ name: caseLabel(open) }))
        return
      }
      const known = preview.current
      // nothing to compile is an answer too: there is no contract to wait for
      if (known.status === 'blank' && known.source === source) {
        if (wantTests) {
          setFailure(m.editor_appliedBlankHeld())
          return
        }
      } else if (
        (known.status !== 'ready' && known.status !== 'refused') ||
        known.source !== source
      ) {
        setWaitingSave({ source, tests: canonicalTests(tests) })
        toast.info(m.editor_appliedSaveWaiting())
        return
      }
      if (wantTests && !canTests) {
        setFailure(m.editor_appliedTestsHeld())
        return
      }
      if (known.status === 'ready') {
        const against = known.contract
        unfit = tests.filter((row) => !rowLegalAgainst(row, against)).length
      }
    }
    const patchSource = sourceChanged() ? source : null
    if (open !== undefined) {
      // the code is never held for a case: it goes, and the case is said to wait
      if (patchSource === null) {
        setFailure(m.editor_unfinishedSaveHeld({ name: caseLabel(open) }))
        return
      }
      toast.info(m.editor_unfinishedCodeOnly({ name: caseLabel(open) }))
    } else if (wantTests && !canTests) toast.info(m.editor_testsHeldBack())
    if (patchSource === null && !canTests) return
    let collected: SavePatch['tests'] = null
    if (canTests) {
      const parsed = parsedTests()
      if ('invalidLabel' in parsed) {
        setFailure(m.editor_testInputInvalid({ label: parsed.invalidLabel }))
        return
      }
      collected = parsed.tests
    }
    save.mutate({ source: patchSource, tests: collected, applied, unfit })
  }
  // A change's save waited for its source's contract: it goes once that is
  // in, unless the editor was edited meanwhile - the press asked for what
  // was there then, and saves that or nothing. Nothing unsaved left of a
  // change means it was discarded or undone by hand, and it is let go.
  const settleApplied = useRef<() => void>(() => {})
  settleApplied.current = () => {
    if (applied !== null && fn !== undefined && !dirty() && !save.isPending) {
      setApplied(null)
      setWaitingSave(null)
      return
    }
    if (waitingSave === null) return
    if (source !== waitingSave.source || canonicalTests(tests) !== waitingSave.tests) {
      setWaitingSave(null)
      toast.info(m.editor_waitingSaveDropped())
      return
    }
    const known = preview.current
    if (
      (known.status !== 'ready' && known.status !== 'refused' && known.status !== 'blank') ||
      known.source !== source
    )
      return
    setWaitingSave(null)
    saveDraft()
  }
  useEffect(
    () => settleApplied.current(),
    [applied, waitingSave, preview.current, source, tests, fn, save.isPending],
  )
  // Unsaved edits are kept in this browser a moment after they stop, and let
  // go once nothing is unsaved. Each page keeps its own row, so an earlier
  // visit's edits still on offer are neither overwritten by this page's nor
  // stand in the way of keeping them.
  const keepNow = useRef<() => void>(() => {})
  keepNow.current = () => {
    if (fn === undefined || baseRevision === null) return
    if (dirty())
      void keepLocalDraft({
        functionId: fn.id,
        name: fn.name,
        source,
        tests: bareTests(tests),
        baseRevision,
        ...(baseFingerprint.current === null ? {} : { baseFingerprint: baseFingerprint.current }),
        ...(applied === null
          ? {}
          : {
              candidate: {
                ref: applied.ref,
                title: applied.title,
                source: applied.source,
                tests: applied.tests,
              },
            }),
        keptBy: keeper,
        keptAt: Date.now(),
      })
    // only what this page kept: another tab's unsaved edits stay kept
    else void forgetLocalDraft(fn.id, keeper)
  }
  useEffect(() => {
    const timer = setTimeout(() => keepNow.current(), 800)
    return () => clearTimeout(timer)
    // everything the keep reads, and nothing that is not here: `name` used
    // to lead this list and resolved to the DOM global, because no binding
    // by that name exists on this page. The name kept is `fn.name`, which
    // arrives with `fn`.
  }, [source, tests, baseRevision, fn])
  // and at once when the window is put away, which may be the last chance
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') keepNow.current()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onHide)
    }
  }, [])
  // and once more on the way out. Leaving by the bar's way back is in-app
  // navigation: the page unmounts without a visibilitychange and without a
  // pagehide, so whatever was typed inside the debounce window left with it
  // - nothing asked, because the beforeunload guard cannot see an in-app
  // move either, and nothing kept for the next visit.
  useEffect(() => () => keepNow.current(), [])

  const saveDraftRef = useRef(saveDraft)
  saveDraftRef.current = saveDraft
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty

  // the whole page saves on Cmd/Ctrl+S, wherever focus sits - code, name,
  // a test field; capture-phase so Monaco cannot swallow it first
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === 's'
      ) {
        event.preventDefault()
        saveDraftRef.current()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // A hidden panel may still have an unsent reply or a request in flight.
  // Keep the browser guard on the editor, outside the switchable tabs.
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (
        !dirtyRef.current() &&
        reviewNow.current.review === null &&
        pendingPanels.current.size === 0
      )
        return
      event.preventDefault()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  const publish = useMutation<
    Effect.Success<ReturnType<typeof api.assessmentFormula.publishFormulaVersion>>,
    | Effect.Error<ReturnType<typeof saveEffect>>
    | Effect.Error<ReturnType<typeof api.assessmentFormula.publishFormulaVersion>>
    | LocalFinding,
    { readonly name: string; readonly notes: string }
  >({
    // publishing compiles the draft the SERVER holds, so unsaved edits are
    // saved first - otherwise the button quietly proves yesterday's bytes.
    // The dialog says so before it is pressed.
    mutationFn: async (release: { readonly name: string; readonly notes: string }) => {
      publishedSource.current = source
      let revision = baseRevision ?? fn!.draftRevision
      if (dirty()) {
        if (remoteMoved) throw new LocalFinding(m.editor_remoteMovedSaveHeld())
        const open = unfinishedRows()[0]
        if (open !== undefined)
          throw new LocalFinding(m.editor_unfinishedPublishHeld({ name: caseLabel(open) }))
        // publication needs the whole draft coherent: tests that changed
        // must be checkable against the CURRENT buffer's contract
        if (testsDirty() && !testsSaveable()) throw new LocalFinding(m.editor_testsHeldBack())
        const parsed = parsedTests()
        if ('invalidLabel' in parsed)
          throw new LocalFinding(m.editor_testInputInvalid({ label: parsed.invalidLabel }))
        const carried = applied
        const savedNow = await run(
          saveEffect({
            source: sourceChanged() ? source : null,
            tests: testsDirty() ? parsed.tests : null,
            applied: carried,
          }),
        )
        // What is published is what this page just saved. An answer holding
        // anything else is not this save's, and publishing on the strength
        // of it would freeze bytes nobody on this page has seen.
        if (
          serverFingerprint(savedNow.function) !==
          serverFingerprint({ draftSourceTs: source, draftTests: parsed.tests })
        ) {
          await refresh()
          throw new LocalFinding(m.editor_publishSavedOther())
        }
        revision = savedNow.function.draftRevision
        baseFingerprint.current = serverFingerprint(savedNow.function)
        setBaseRevision(revision)
        setApplied((now) => (now === carried ? null : now))
      }
      return run(
        api.assessmentFormula.publishFormulaVersion({
          params: { functionId },
          payload: {
            expectedDraftRevision: revision,
            releaseName: release.name,
            ...(release.notes === '' ? {} : { releaseNotes: release.notes }),
          },
        }),
      )
    },
    onMutate: () => {
      setFailure(null)
      setFindings({})
      setPublishFailure(null)
      setNameProblem(null)
    },
    onSuccess: async (result: { version: { versionNo: number; releaseName: string | null } }) => {
      setPublishOpen(false)
      setHistoryList('releases')
      toast.success(m.editor_publishedAs({ name: result.version.releaseName ?? '' }))
      await refresh()
    },
    onError: async (error) => {
      if (error instanceof LocalFinding) {
        setFailure(error.message)
        setPublishOpen(false)
        return
      }
      let platformMessage: string | null = null
      if (
        handlePlatformFailure(error, {
          notify: (message) => {
            platformMessage = message
          },
        })
      ) {
        if (platformMessage !== null) {
          setPublishOpen(false)
          setFailure(platformMessage)
        }
        // Saving the dirty draft is the first request in this workflow and
        // may already have succeeded. Re-read it even when publication met a
        // platform failure, or the cache keeps calling the saved bytes dirty.
        await refresh()
        return
      }
      const domain = isUseCaseApiFailure(error) ? error : undefined
      let failure: string
      if (domain === undefined) return
      else
        switch (domain._tag) {
          case 'ASSESSMENT_FORMULA_AUTHORING_BUSY':
            failure = m.error_authoringBusy()
            break
          case 'ASSESSMENT_FORMULA_BUNDLE_FAILED':
            failure = m.error_bundleFailed()
            break
          case 'ASSESSMENT_FORMULA_COMPILE_UNAVAILABLE':
            failure = m.error_compileUnavailable()
            break
          case 'ASSESSMENT_FORMULA_CONTRACT_INVALID':
            failure = m.error_contractInvalid()
            break
          case 'ASSESSMENT_FORMULA_DETAILS_CONFLICT':
            failure = m.error_detailsConflict()
            break
          case 'ASSESSMENT_FORMULA_TESTS_TOO_LARGE':
            failure = m.error_testsTooLarge()
            break
          case 'ASSESSMENT_FORMULA_DRAFT_CONFLICT':
            failure = m.error_draftConflict()
            break
          case 'ASSESSMENT_FORMULA_EXECUTION_LIMIT_EXCEEDED':
            failure = m.error_executionLimit()
            break
          case 'ASSESSMENT_FORMULA_FUNCTION_ARCHIVED':
            failure = m.error_functionArchived()
            break
          case 'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND':
            failure = m.error_functionNotFound()
            break
          case 'ASSESSMENT_FORMULA_RELEASE_NAME_TAKEN':
            failure = m.error_releaseNameTaken()
            break
          case 'ASSESSMENT_FORMULA_SOURCE_REFUSED':
            failure = m.error_sourceRefused()
            break
          case 'ASSESSMENT_FORMULA_SOURCE_TOO_LARGE':
            failure = m.error_sourceTooLarge()
            break
          case 'ASSESSMENT_FORMULA_TEST_FAILED':
            failure = m.error_testFailed()
            break
          case 'ASSESSMENT_FORMULA_TYPECHECK_FAILED':
            failure = m.error_typecheckFailed()
            break
          case 'ASSESSMENT_FORMULA_VERSION_UNCHANGED':
            failure = m.error_versionUnchanged({ versionNo: domain.versionNo })
            break
          default:
            assertNever(domain)
        }
      // a name somebody else's publication wears is the dialog's to answer:
      // it stays open on the name to change
      if (tagOf(error) === 'ASSESSMENT_FORMULA_RELEASE_NAME_TAKEN') {
        setNameProblem(failure)
        await refresh()
        return
      }
      setPublishOpen(false)
      setFailure(failure)
      const carried = findingsOf(error)
      setFindings(carried)
      setFindingsFor(publishedSource.current)
      // The examples the server ran are the ones on screen - publishing saved
      // them first - so its verdicts land on their rows, stamped with the
      // source they ran against like any other run. A list that no longer
      // lines up by name is left alone rather than guessed onto.
      const report = carried.report
      if (
        report !== undefined &&
        report.length === tests.length &&
        report.every((row, index) => row.name === tests[index]!.name)
      ) {
        setRunResults((previous) => {
          const next = { ...previous }
          report.forEach((row, index) => {
            const test = tests[index]!
            next[test.key] = {
              passed: row.passed,
              ...(row.actual === undefined ? {} : { actual: row.actual }),
              ...(row.refusal === undefined ? {} : { refusal: row.refusal }),
              ...(row.defect === undefined ? {} : { defect: row.defect }),
              ...(row.problems === undefined ? {} : { problems: row.problems }),
              forSource: publishedSource.current,
              forCase: caseFingerprint(test),
            }
          })
          return next
        })
      }
      // open the view that holds the reason
      if ((carried.diagnostics?.length ?? 0) > 0) {
        setTab('compile')
        setPhoneTab('source')
      } else if ((carried.issues?.length ?? 0) > 0) {
        setTab('contract')
        setPhoneTab('try')
      } else if ((carried.report?.length ?? 0) > 0) {
        setTab('examples')
        setPhoneTab('examples')
      }
      // the auto-save may have landed even though publishing was refused;
      // without a refresh the editor still holds the old revision and the
      // next save would conflict with its own work
      await refresh()
    },
  })

  const restore = useApiMutation({
    mutationFn: (from: RestoreFrom) =>
      api.assessmentFormula.restoreFormulaDraft({
        params: { functionId },
        payload: { expectedDraftRevision: baseRevision ?? fn!.draftRevision, from },
      }),
    onMutate: () => setFailure(null),
    onSuccess: async (result: { function: NonNullable<typeof fn> }) => {
      adopt(result.function)
      showView({ kind: 'draft' })
      setPhoneTab('source')
      toast.success(m.editor_restored())
      await refresh()
    },
    // restoring is pressed from a piece of history, which has no notice
    // line of its own
    onError: (error) => {
      switch (error._tag) {
        case 'ASSESSMENT_FORMULA_AUTHORING_BUSY':
          toast.error(m.error_authoringBusy())
          return
        case 'ASSESSMENT_FORMULA_DRAFT_CONFLICT':
          toast.error(m.error_draftConflict())
          return
        case 'ASSESSMENT_FORMULA_DRAFT_REVISION_NOT_FOUND':
          toast.error(m.error_draftRevisionNotFound())
          return
        case 'ASSESSMENT_FORMULA_FUNCTION_ARCHIVED':
          toast.error(m.error_functionArchived())
          return
        case 'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND':
          toast.error(m.error_functionNotFound())
          return
        case 'ASSESSMENT_FORMULA_SOURCE_TOO_LARGE':
          toast.error(m.error_sourceTooLarge())
          return
        case 'ASSESSMENT_FORMULA_TESTS_TOO_LARGE':
          toast.error(m.error_testsTooLarge())
          return
        case 'ASSESSMENT_FORMULA_VERSION_NOT_FOUND':
          toast.error(m.error_versionNotFound())
          return
        default:
          assertNever(error)
      }
    },
  })

  /**
   * Puts an earlier state back as the draft. Nothing is lost by it - the
   * draft as it stands is already a saved revision - unless there are edits
   * that were never saved, and then it asks first.
   */
  const restoreFrom = (from: RestoreFrom, fromWords: string) => {
    if (!dirty()) {
      restore.mutate(from)
      return
    }
    ask({
      title: m.editor_replaceDraftTitle(),
      description: m.editor_replaceDraftDescription({ name: fromWords }),
      confirmLabel: m.editor_replaceDraftConfirm(),
      act: () => restore.mutate(from),
    })
  }

  /** the smallest example, into the editor only; saving it is the author's call */
  const loadExample = () => {
    const put = () => {
      setSource(MINIMAL_EXAMPLE)
      setEditorSeed((seed) => seed + 1)
      setStarted(true)
      setPhoneTab('source')
    }
    if (isBlankSource(source)) {
      put()
      return
    }
    ask({
      title: m.editor_loadExampleTitle(),
      description: m.editor_loadExampleDescription(),
      confirmLabel: m.editor_loadExampleConfirm(),
      act: put,
    })
  }

  const downloadCurrent = () => {
    const filename = fileNameOf([fn?.name], '.ts')
    downloadText({ filename, text: source, type: 'text/typescript;charset=utf-8' })
    toast.success(m.editor_downloaded({ file: filename }))
  }

  const setStatus = useApiMutation({
    mutationFn: (status: 'active' | 'archived') =>
      api.assessmentFormula.setFormulaFunctionStatus({
        params: { functionId },
        payload: { status },
      }),
    onSuccess: async (_result: unknown, status: 'active' | 'archived') => {
      toast.success((status === 'archived' ? m.editor_archived : m.editor_unarchived)())
      await refresh()
    },
    onError: (error) => {
      switch (error._tag) {
        case 'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND':
          setFailure(m.error_functionNotFound())
          return
        default:
          assertNever(error._tag)
      }
    },
  })

  // A formula nobody has published is the author's own draft and nothing
  // else - a copy taken from a template and thought better of, most often -
  // so it can be taken away. Once a version exists it is what questions are
  // scored by, and archiving is what stops it being used from here on.
  const remove = useApiMutation({
    mutationFn: () =>
      api.assessmentFormula.deleteFormulaFunction({
        params: { functionId },
        // the revision this screen is looking at: deleting takes the draft
        // and its whole history, and must not take a save this tab never saw
        query: { expectedDraftRevision: String(baseRevision ?? fn?.draftRevision ?? 1) },
      }),
    onSuccess: async () => {
      toast.success(m.editor_deleted())
      // the formula is gone for good, so what this browser kept for it goes
      // too: a kept source and the inputs somebody tried are work on this
      // device that nothing can reach any more. After the server agreed,
      // never before - clearing first would take the crash recovery away on
      // a deletion that then failed.
      await forgetFormulaLocally(functionId)
      goto('assessment-formula/list')
      // The editor can stay mounted until the rendered navigation finishes.
      // Only the library changed for this visit: refreshing the editor's
      // own read here would show "not found" over the outgoing workbench.
      void queryClient.invalidateQueries({
        queryKey: query.assessmentFormula.listFormulaFunctions.key(),
      })
    },
    onError: (error) => {
      switch (error._tag) {
        case 'ASSESSMENT_FORMULA_DRAFT_CONFLICT':
          setFailure(m.error_draftConflict())
          return
        case 'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND':
          setFailure(m.error_functionNotFound())
          return
        case 'ASSESSMENT_FORMULA_FUNCTION_PUBLISHED':
          setFailure(m.error_functionPublished())
          return
        default:
          assertNever(error)
      }
    },
  })

  const deleteFormula = () =>
    ask({
      title: m.editor_deleteTitle(),
      description: m.editor_deleteDescription(),
      confirmLabel: m.editor_deleteConfirm(),
      act: () => remove.mutate(),
    })

  /** archiving takes the formula out of new bindings and out of editing, so it asks first */
  const archiveFormula = () =>
    ask({
      title: m.editor_archiveTitle(),
      description: m.editor_archiveDescription(),
      confirmLabel: m.editor_archiveConfirm(),
      act: () => setStatus.mutate('archived'),
    })

  // Escape from a piece of history comes back to the draft, unless a dialog,
  // menu or card above the page, or the editor itself, is what Escape is for.
  // Asked in the capture phase, before any of those has closed itself and
  // left the page to mistake the same press for its own.
  const viewKindRef = useRef(view.kind)
  viewKindRef.current = view.kind
  const backRef = useRef(() => showView({ kind: 'draft' }))
  backRef.current = () => showView({ kind: 'draft' })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (viewKindRef.current === 'draft') return
      if (event.target instanceof Element && event.target.closest('.monaco-editor') !== null) return
      if (document.querySelector('[role="dialog"], [role="menu"], [data-slot="popover-content"]'))
        return
      backRef.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // what the workbench shows in the draft's place while a proposal is under review
  const reviewView = useReviewView({
    review: view.kind === 'draft' ? review : null,
    narrow,
    mark: review?.proposal.mark ?? everyPanel.find((panel) => panel.id === reviewBy)?.icon,
    moved: reviewMoved,
    archived: fn?.status === 'archived',
    saving: !!review?.proposal.saveFrom && save.isPending,
    stale: reviewStale,
    onApply: applyReview,
    onDiscard: () => {
      if (review?.proposal.saveFrom && save.isPending) return
      review?.proposal.onDecision?.(reviewStale ? 'stale' : 'declined')
      openReview(null)
    },
    releaseSource: latestRelease.data?.version.sourceTs,
    phoneTab,
    onPhoneTab: setPhoneTab,
  })

  // A read that fails after the formula arrived keeps the page; one that
  // finds it gone, or a first read that fails, replaces it - unless the
  // page holds edits nobody saved. Those stay where they can still be
  // copied or downloaded, under a line saying the formula is gone, rather
  // than vanishing with the workbench.
  if (absent !== null && !(vanished && dirty())) {
    return (
      <LoadFailure
        failure={absent}
        back={{ page: 'assessment-formula/list', label: m.editor_goneBack() }}
        onRetry={() => void detail.refetch()}
        retrying={detail.isFetching}
      />
    )
  }
  // the outline of both shapes in html a server drew, the stylesheet showing
  // the one the window has room for
  if (fn === undefined)
    return (
      <>
        <AtWidth below={768}>
          <WorkbenchSkeleton narrow />
        </AtWidth>
        <AtWidth from={768}>
          <WorkbenchSkeleton narrow={false} />
        </AtWidth>
      </>
    )

  const archived = fn.status === 'archived'
  const busy = save.isPending || publish.isPending || restore.isPending
  const releaseWords = (release: { versionNo: number; releaseName: string | null }): string =>
    release.releaseName ?? m.history_releaseOrdinal({ number: release.versionNo })

  /** relabelling one publication, from wherever it is offered */
  const editVersionInfo = (release: {
    versionNo: number
    releaseName: string | null
    releaseNotes: string | null
    metadataRevision: number
  }) => {
    setInfoFor({
      versionNo: release.versionNo,
      releaseName: release.releaseName,
      releaseNotes: release.releaseNotes,
      metadataRevision: release.metadataRevision,
    })
    setInfoOpen(true)
  }

  // the versions, wherever the workbench is showing them from
  const versionsDrawer = (
    <VersionsDrawer
      open={versionsOpen}
      onOpenChange={setVersionsOpen}
      narrow={narrow}
      functionId={functionId}
      versionCount={versionCount}
      latestVersionNo={fn.latestVersionNo}
      draftRevision={fn.draftRevision}
      view={view}
      onView={showView}
      list={historyList}
      onList={setHistoryList}
      archived={archived}
      restoring={restore.isPending}
      onRestoreRelease={(release) =>
        restoreFrom({ kind: 'published-version', versionNo: release.versionNo }, release.name)
      }
      onRestoreRevision={(revisionNo) =>
        restoreFrom(
          { kind: 'draft-revision', revisionNo },
          m.history_revisionNumber({ number: revisionNo }),
        )
      }
      onShare={(release) => {
        setSharingFor({ versionNo: release.versionNo, name: releaseWords(release) })
        setSharingOpen(true)
      }}
      onEditInfo={editVersionInfo}
    />
  )

  // relabelling a publication: the same dialog wherever it is reached from,
  // kept mounted through its own closing so its words stay put as it goes
  const versionInfoDialog =
    infoFor === null ? null : (
      <VersionInfoDialog
        open={infoOpen}
        functionId={functionId}
        version={infoFor}
        onClose={() => setInfoOpen(false)}
        onSaved={() => {
          // the drawer's list and the open version both read the new label
          void queryClient.invalidateQueries({
            queryKey: query.assessmentFormula.getFormulaVersion.key({
              params: { functionId, versionNo: String(infoFor.versionNo) },
            }),
          })
          void refresh()
        }}
      />
    )

  // mounted from the first press onwards, and kept through its own closing so
  // its words stay put as it slides away
  const sharingDialog =
    sharingFor === null ? null : (
      <VersionSharingDialog
        open={sharingOpen}
        functionId={functionId}
        version={sharingFor}
        onClose={() => setSharingOpen(false)}
        onSaved={() => void refresh()}
      />
    )

  // While a proposal is up in the draft's place, what the bar offers stays
  // where it is and waits: it acts on the draft, which is not what is on
  // screen, until the proposal is applied or put down.
  const reviewing = reviewView !== null
  /** the bar's way into the versions, which every view carries */
  const versionsButton = (
    <Button
      variant="ghost"
      size={narrow ? 'icon-sm' : 'sm'}
      data-testid="formula-versions-open"
      aria-label={m.history_title()}
      disabled={reviewing}
      onClick={() => setVersionsOpen(true)}
    >
      <HistoryIcon aria-hidden />
      {narrow ? null : <span {...stylex.props(styles.roomy)}>{m.history_title()}</span>}
      {narrow || versionCount === 0 ? null : (
        <span {...stylex.props(styles.actionCount)}>{versionCount}</span>
      )}
    </Button>
  )

  const confirmDialog = (
    <ConfirmDialog
      open={confirmOpen}
      title={confirming?.title ?? ''}
      {...(confirming === null ? {} : { description: confirming.description })}
      confirmLabel={confirming?.confirmLabel ?? ''}
      cancelLabel={m.common_cancel()}
      onConfirm={() => {
        setConfirmOpen(false)
        confirming?.act()
      }}
      onCancel={() => setConfirmOpen(false)}
    />
  )

  // a piece of the history, read-only in the same frame; the draft and its
  // unsaved edits wait here for the way back
  if (view.kind === 'release') {
    return (
      <>
        <ReleaseView
          key={`release-${String(view.versionNo)}`}
          functionId={functionId}
          functionName={fn.name}
          versionNo={view.versionNo}
          latestVersionNo={fn.latestVersionNo}
          archived={archived}
          narrow={narrow}
          titleRef={titleRef}
          lease={editorLease}
          versionsButton={versionsButton}
          drawers={
            <>
              {versionsDrawer}
              {sharingDialog}
              {versionInfoDialog}
            </>
          }
          {...(motion === 'forward' ? { motion: 'forward' as const } : {})}
          onBack={() => showView({ kind: 'draft' })}
          onRestore={(release) =>
            restoreFrom({ kind: 'published-version', versionNo: release.versionNo }, release.name)
          }
          onEditInfo={editVersionInfo}
          restoring={restore.isPending}
        />
        {confirmDialog}
      </>
    )
  }
  if (view.kind === 'revision') {
    return (
      <>
        <RevisionView
          key={`revision-${String(view.revisionNo)}`}
          functionId={functionId}
          functionName={fn.name}
          revisionNo={view.revisionNo}
          draftRevision={fn.draftRevision}
          archived={archived}
          narrow={narrow}
          titleRef={titleRef}
          lease={editorLease}
          versionsButton={versionsButton}
          drawers={
            <>
              {versionsDrawer}
              {sharingDialog}
              {versionInfoDialog}
            </>
          }
          {...(motion === 'forward' ? { motion: 'forward' as const } : {})}
          onBack={() => showView({ kind: 'draft' })}
          onRestore={(revisionNo) =>
            restoreFrom(
              { kind: 'draft-revision', revisionNo },
              m.history_revisionNumber({ number: revisionNo }),
            )
          }
          restoring={restore.isPending}
        />
        {confirmDialog}
      </>
    )
  }

  // What stands against the source on screen: the preview's own refusal,
  // which carries the compiler's findings, and a refused publish of the
  // same source. A contract refusal means the code compiled and its
  // parameters did not pass - the compile view is clean, the parameter
  // view is not.
  const previewCause =
    preview.current.status === 'refused' && preview.current.source === source
      ? preview.current.cause
      : undefined
  const previewFindings = previewCause === undefined ? {} : findingsOf(previewCause)
  const contractRefused = tagOf(previewCause) === 'ASSESSMENT_FORMULA_CONTRACT_INVALID'
  const findingsHeld = findingsFor === source
  const held = (pick: (from: PublishFindings) => readonly unknown[] | undefined) =>
    findingsHeld && (pick(findings)?.length ?? 0) > 0 ? findings : previewFindings
  const diagnostics = held((from) => from.diagnostics).diagnostics ?? []
  const issues = held((from) => from.issues).issues ?? []
  const contractDetail =
    findingsHeld && findings.detail !== undefined ? findings.detail : previewFindings.detail

  // the draft contract, as the try-run and the tabs speak of it
  const structure: 'blank' | 'synced' | 'refused' | 'loading' | 'stale' = blank
    ? 'blank'
    : preview.current.status === 'ready' && preview.current.source === source
      ? 'synced'
      : preview.current.status === 'refused' && preview.current.source === source
        ? 'refused'
        : contract === null
          ? 'loading'
          : 'stale'
  const structureWords = {
    blank: m.editor_compileBlank,
    synced: m.editor_structureSynced,
    // a form drawn from the last structure that compiled says so, and says
    // which of the two checks refused the one on screen
    refused: contractRefused
      ? contract === null
        ? m.editor_structureContractRefused
        : m.editor_structureContractKept
      : contract === null
        ? m.editor_structureRefused
        : m.editor_structureKept,
    loading: m.editor_structureLoading,
    stale: m.editor_structureStale,
  }[structure]()
  const refusalWords = preview.current.status === 'refused' ? preview.current.refusal : null

  const compileState: 'blank' | 'passed' | 'failed' | 'working' = blank
    ? 'blank'
    : diagnostics.length > 0 || (structure === 'refused' && !contractRefused)
      ? 'failed'
      : structure === 'synced' || structure === 'refused'
        ? 'passed'
        : 'working'

  // every case with what it came to, once, for the rows, the tab and the foot
  const cases = tests.map((test, index) => {
    const outcome = runResults[test.key]
    const stale =
      outcome !== undefined &&
      (outcome.forSource !== source || outcome.forCase !== caseFingerprint(test))
    const legal = rowLegal(test)
    const fresh = outcome !== undefined && !stale
    const verdict: Verdict = fresh
      ? outcome.passed === true
        ? 'passed'
        : // held back behind an earlier case that ran out of time: not a failure of its own
          outcome.defect === CASE_NOT_RUN
          ? 'not-run'
          : outcome.passed === false ||
              outcome.refusal !== undefined ||
              outcome.defect !== undefined
            ? 'failed'
            : 'unexpected'
      : legal
        ? 'not-run'
        : 'fix'
    return {
      test,
      index,
      outcome,
      stale,
      legal,
      verdict,
      label: test.name === '' ? `#${String(index + 1)}` : test.name,
    }
  })
  const examplesTone: Tone = cases.some((one) => one.verdict === 'failed' || one.verdict === 'fix')
    ? 'bad'
    : cases.length > 0 && cases.every((one) => one.verdict === 'passed')
      ? 'good'
      : running || cases.some((one) => one.verdict === 'not-run')
        ? 'working'
        : 'quiet'
  // While the compiler is being asked again the answer is unknown, and saying
  // so is steadier than taking the dot away and putting it back.
  const compileTone: Tone =
    compileState === 'failed'
      ? 'bad'
      : compileState === 'passed'
        ? 'good'
        : compileState === 'working'
          ? 'working'
          : 'quiet'
  const contractTone: Tone =
    issues.length > 0
      ? 'bad'
      : structure === 'synced'
        ? 'good'
        : structure === 'blank'
          ? 'quiet'
          : 'working'

  // the foot of the examples: the first thing standing between the draft
  // and a publication, and the one step that settles it when there is one
  const failed = cases.find((one) => one.verdict === 'failed')
  const toFix = cases.find((one) => one.verdict === 'fix')
  const unexpected = cases.find((one) => one.verdict === 'unexpected')
  const notRun = cases.filter((one) => one.verdict === 'not-run').length
  const adoptable =
    failed?.outcome?.actual !== undefined &&
    failed.outcome.passed === false &&
    failed.outcome.refusal === undefined &&
    failed.outcome.defect === undefined
      ? { key: failed.test.key, actual: failed.outcome.actual }
      : unexpected?.outcome?.actual !== undefined
        ? { key: unexpected.test.key, actual: unexpected.outcome.actual }
        : null
  const summary =
    cases.length === 0
      ? m.examples_empty()
      : failed !== undefined
        ? failed.outcome?.actual !== undefined
          ? m.examples_failedActual({ name: failed.label, actual: failed.outcome.actual })
          : m.examples_failed({ name: failed.label })
        : toFix !== undefined
          ? m.examples_needsFixing({ name: toFix.label })
          : unexpected !== undefined
            ? m.examples_noExpectationSummary({ name: unexpected.label })
            : notRun > 0
              ? m.examples_notRunCount({ count: notRun })
              : m.examples_allPassed()

  // Compare the saved draft (both source and examples). Only show this
  // relation while the editor still displays that draft.
  const releaseRelation: 'same' | 'ahead' | 'none' =
    fn.latestVersionNo === null || latestRelease.data === undefined
      ? 'none'
      : latestRelease.data.version.sourceTs === fn.draftSourceTs &&
          canonicalJson(latestRelease.data.version.tests) === canonicalJson(fn.draftTests)
        ? 'same'
        : 'ahead'

  const saveState = publish.isPending
    ? 'publishing'
    : save.isPending
      ? 'saving'
      : dirty()
        ? 'dirty'
        : 'clean'

  const canPublish = !archived && !vanished && !busy && !blank

  const openPublish = () => {
    setPublishFailure(null)
    setNameProblem(null)
    setPublishOpen(true)
  }

  const addCase = () => {
    setExampleSeed({})
    setAddingExample(true)
  }

  const editCase = (key: string, change: Partial<Omit<DraftTest, 'key'>>) =>
    setTests(tests.map((one) => (one.key === key ? { ...one, ...change } : one)))

  /** one part of a case, under its own heading, so the three do not run together */
  const casePart = (title: string, body: ReactNode) => (
    <section {...stylex.props(styles.casePart)}>
      <h3 {...stylex.props(styles.casePartTitle)}>{title}</h3>
      <div {...stylex.props(styles.casePartBody)}>{body}</div>
    </section>
  )

  const caseFields = (test: DraftTest, legal: boolean) => {
    const expectedProblem = expectedIssueOf(test, contract)
    return (
      <>
        {casePart(
          m.editor_testName(),
          <Field label={m.editor_testName()} hideLabel>
            {(id) => (
              <Input
                id={id}
                value={test.name}
                disabled={archived}
                placeholder={m.examples_namePlaceholder()}
                onChange={(event) => editCase(test.key, { name: event.target.value })}
              />
            )}
          </Field>,
        )}
        {casePart(
          m.editor_testInput(),
          contract === null ? (
            <Field label={m.editor_testInput()} hideLabel>
              {(id) => (
                <Input
                  id={id}
                  placeholder={'{"value": "2.34"}'}
                  value={test.inputText}
                  disabled={archived}
                  onChange={(event) => editCase(test.key, { inputText: event.target.value })}
                />
              )}
            </Field>
          ) : (
            <InputValueForm
              explain={explain}
              words={words}
              schema={contract.inputSchema}
              drafts={draftsOfRow(test)}
              onDraft={(name_, draft) => editRow(test, name_, draft)}
              locale={locale}
              disabled={archived}
              problems={rowIssues[test.key]}
              scope={`case-${test.key}`}
              authoring={{
                unnamedLabel: m.editor_fieldUnnamed(),
                noteOf: (field) => constraintNote(field, locale),
              }}
            />
          ),
        )}
        {casePart(
          m.editor_expectedLabel(),
          contract === null ? (
            <Field label={m.editor_expectedLabel()} hideLabel>
              {(id) => (
                <Input
                  id={id}
                  placeholder={m.editor_expectedLabel()}
                  value={test.expected}
                  disabled={archived}
                  onChange={(event) => editCase(test.key, { expected: event.target.value })}
                />
              )}
            </Field>
          ) : (
            // the expectation faces the OUTPUT contract like inputs face the
            // input contract; '' stays legal until publish
            <AtomicValueField
              explain={explain}
              words={words}
              schema={contract.outputSchema}
              name={`expected-${test.key}`}
              label={m.editor_expectedLabel()}
              draft={test.expected}
              onDraft={(draft) =>
                editCase(test.key, { expected: typeof draft === 'string' ? draft : String(draft) })
              }
              locale={locale}
              disabled={archived}
              {...(expectedProblem === null ? {} : { problem: expectedProblem })}
            />
          ),
        )}
        {unfinishedOf(test) ? (
          <p
            {...stylex.props(styles.problemLine)}
            role="alert"
            data-testid="formula-case-unfinished"
          >
            {m.editor_testRowUnfinished()}
          </p>
        ) : legal ? null : (
          <p {...stylex.props(styles.problemLine)} role="alert">
            {m.editor_testRowInvalid()}
          </p>
        )}
      </>
    )
  }

  const editingCase = cases.find((one) => one.test.key === editingKey)

  // ---- the bar ------------------------------------------------------------

  // Things the assistant can be asked about this formula, in words: its mark
  // is the assistant's own key, and nothing else's. A choice is put in the
  // conversation for the author to send. They keep one place in the bar,
  // joined to that key while it stands here and on their own once it has
  // gone up to the shell's bar; a phone finds them in the page's own menu.
  const askable = !archived && !isBlankSource(fn.draftSourceTs) && !review
  const askItems = (
    <>
      {/* the assistant reads the draft as it was last saved */}
      {dirty() ? <DropdownMenuLabel>{m.ask_savedOnly()}</DropdownMenuLabel> : null}
      {(
        [
          ['check', m.ask_check, m.ask_checkPrompt],
          ['examples', m.ask_examples, m.ask_examplesPrompt],
          ['explain', m.ask_explain, m.ask_explainPrompt],
        ] as const
      ).map(([id, label, prompt]) => (
        <DropdownMenuItem
          key={id}
          data-testid={`formula-ask-${id}`}
          disabled={dirty()}
          onSelect={() =>
            openAssistant(prompt(), [
              { type: 'formula', id: functionId, name: fn.name, version: String(fn.draftRevision) },
            ])
          }
        >
          {label()}
        </DropdownMenuItem>
      ))}
    </>
  )
  const askJoined = askable ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          data-testid="formula-ask"
          title={m.ask_menu()}
          aria-label={m.ask_menu()}
          className={stylex.props(styles.askHalf).className}
        >
          <ChevronDownIcon aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{askItems}</DropdownMenuContent>
    </DropdownMenu>
  ) : null
  const askAlone =
    navigation && available && askable ? (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" data-testid="formula-ask">
            {m.ask_menu()}
            <ChevronDownIcon aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">{askItems}</DropdownMenuContent>
      </DropdownMenu>
    ) : null

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          data-testid="formula-more"
          aria-label={m.editor_moreActions()}
          disabled={reviewing}
        >
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {copiedFrom === null ? null : (
          <DropdownMenuLabel {...stylex.props(styles.provenance)}>
            {m.templates_copiedFrom({
              name: copiedFrom.functionName,
              release: releaseWords(copiedFrom),
            })}
          </DropdownMenuLabel>
        )}
        {narrow && available && askable ? (
          <>
            <DropdownMenuLabel>{m.ask_menu()}</DropdownMenuLabel>
            {askItems}
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuItem disabled={archived} onSelect={() => setEditingDetails(true)}>
          {m.editor_detailsOpen()}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={archived} onSelect={loadExample}>
          {m.editor_loadExampleMenu()}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={blank} onSelect={downloadCurrent}>
          {m.editor_downloadCurrent()}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {fn.latestVersionNo === null ? (
          <DropdownMenuItem
            variant="destructive"
            data-testid="formula-delete"
            disabled={remove.isPending}
            onSelect={deleteFormula}
          >
            {m.editor_deleteFormula()}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            disabled={setStatus.isPending}
            onSelect={() => (archived ? setStatus.mutate('active') : archiveFormula())}
          >
            {(archived ? m.editor_restoreFormula : m.editor_archiveFormula)()}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const saveHint = archived
    ? m.editor_saveArchivedHint()
    : reviewing
      ? m.review_held()
      : busy
        ? null
        : dirty()
          ? m.editor_saveShortcutHint()
          : m.editor_saveCleanHint()
  const saveButton = (
    <Hinted hint={saveHint} wide={narrow}>
      <Button
        variant="outline"
        size={narrow ? 'lg' : 'sm'}
        data-testid="formula-save"
        disabled={archived || vanished || busy || reviewing || !dirty()}
        onClick={saveDraft}
        className={narrow ? stylex.props(styles.wide).className : undefined}
      >
        {narrow ? null : <SaveIcon aria-hidden {...stylex.props(styles.roomy)} />}
        {m.editor_save()}
      </Button>
    </Hinted>
  )

  const publishHint = archived
    ? m.editor_saveArchivedHint()
    : reviewing
      ? m.review_held()
      : blank
        ? m.publish_blankHint()
        : m.publish_hint()
  // publishing is what the page is for, so it stands in the bar rather than
  // in a menu, and on a phone beside saving at the foot
  const publishButton = (
    <Hinted hint={publishHint} wide={narrow}>
      <Button
        size={narrow ? 'lg' : 'sm'}
        data-testid="formula-publish-open"
        disabled={!canPublish || reviewing}
        onClick={openPublish}
        className={narrow ? stylex.props(styles.wide).className : undefined}
      >
        {narrow ? null : <UploadIcon aria-hidden {...stylex.props(styles.roomy)} />}
        {m.editor_publishOpen()}
      </Button>
    </Hinted>
  )

  const sideValue = side !== null && panels.some((panel) => panel.id === side) ? side : 'try'
  const layoutMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          data-testid="formula-layout"
          title={m.workbench_layout()}
          aria-label={m.workbench_layout()}
        >
          <PanelsTopLeftIcon aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {panels.length > 0 ? (
          <>
            <DropdownMenuRadioGroup value={placement} onValueChange={changePlacement}>
              <DropdownMenuRadioItem value="auto">{m.workbench_layoutAuto()}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="side">{m.workbench_layoutSide()}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="bottom">
                {m.workbench_layoutBottom()}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuCheckboxItem
          checked={navigation}
          onCheckedChange={onNavigation}
          data-testid="formula-navigation"
        >
          {m.workbench_showNavigation()}
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  /** what a neighbour's panel is given: the editor's content, and its few ways in */
  const panelContext = (panel: string): FormulaEditorPanelContext => ({
    panel,
    functionId,
    draftRevision: baseRevision ?? fn.draftRevision,
    archived,
    narrow,
    current: { source, ...readableTests(), unfinished: unfinishedRows().length },
    review: (proposal) => {
      openReview(proposal)
      // Updating a proposal's status must not take the author out of a trial.
      if (proposal !== null && proposal.ref !== review?.proposal.ref) {
        if (panel !== 'review') setSide(panel)
        setReviewBy(panel)
      }
    },
    reviewing:
      review === null
        ? null
        : {
            ref: review.proposal.ref,
            examples: reviewedExamples(review.rows, review.choices),
            moved: reviewMoved,
          },
    applied: applied === null ? null : { ref: applied.ref },
    offer: (available, state) => {
      if (available && state?.pending) pendingPanels.current.add(panel)
      else pendingPanels.current.delete(panel)
      if (
        available &&
        state?.startOnBlank &&
        !archived &&
        isBlankSource(fn.draftSourceTs) &&
        isBlankSource(source)
      )
        setSide((now) => now ?? panel)
      setPanelOffers((now) => (now[panel] === available ? now : { ...now, [panel]: available }))
    },
    head: sideValue === panel ? sideHead : null,
  })
  const panelSlot = (panel: string) => (
    <UiSlot token={formulaEditorPanelSlot} context={panelContext(panel)} />
  )
  const panelTabs = panels.map((panel) => ({
    value: panel.id,
    label: panel.label,
    content: panelSlot(panel.id),
  }))
  // a panel that has not said it has something to offer is asked out of sight
  const panelsAsked = everyPanel
    .filter((panel) => panelOffers[panel.id] !== true)
    .map((panel) => (
      <div key={panel.id} hidden>
        {panelSlot(panel.id)}
      </div>
    ))

  const publication =
    fn.latestVersionNo === null
      ? null
      : {
          versionNo: fn.latestVersionNo,
          name: releaseWords({ versionNo: fn.latestVersionNo, releaseName: fn.latestReleaseName }),
        }
  const bar = (
    <WorkbenchBar
      narrow={narrow}
      backLabel={m.list_title()}
      titleRef={titleRef}
      title={
        <span {...stylex.props(styles.nameLine)}>
          <span title={fn.name} {...stylex.props(styles.name)}>
            {fn.name}
          </span>
          {archived || reviewView !== null ? null : (
            <button
              type="button"
              data-testid="formula-details-open"
              aria-label={m.editor_detailsOpen()}
              title={m.editor_detailsOpen()}
              onClick={() => setEditingDetails(true)}
              {...stylex.props(styles.nameEdit)}
            >
              <PencilIcon size={13} aria-hidden />
            </button>
          )}
        </span>
      }
      badge={
        review !== null && reviewView !== null ? (
          <span
            data-testid="formula-reviewing"
            title={m.review_statusUnapplied()}
            {...stylex.props(w.standing, w.standingProposal)}
          >
            {review.proposal.title}
          </span>
        ) : (
          <span data-testid="formula-standing" {...stylex.props(styles.standing)}>
            <span
              data-testid="formula-save-state"
              data-state={saveState}
              data-release={releaseRelation}
              role="status"
              {...stylex.props(
                styles.statusGroup,
                saveState === 'dirty' && w.standing,
                saveState === 'dirty' && w.standingQuiet,
                saveState === 'dirty' && styles.statusDirty,
              )}
            >
              {saveState === 'clean' ? (
                <>
                  <CheckIcon size={13} aria-hidden />
                  {narrow ? (
                    <VisuallyHidden>{m.editor_draftClean()}</VisuallyHidden>
                  ) : (
                    m.editor_draftClean()
                  )}
                </>
              ) : (
                {
                  publishing: m.editor_draftPublishing,
                  saving: m.editor_draftSaving,
                  dirty: m.editor_draftDirty,
                }[saveState]()
              )}
            </span>
            {archived ? (
              <span {...stylex.props(w.standing, w.standingOutline)}>{m.status_archived()}</span>
            ) : saveState !== 'clean' ? null : publication === null ? (
              <span {...stylex.props(w.standing, w.standingQuiet)}>{m.list_versionNone()}</span>
            ) : (
              <button
                type="button"
                data-testid="formula-latest-release"
                data-release={releaseRelation}
                title={m.editor_latestReleaseIs({ name: publication.name })}
                aria-description={m.editor_openRelease({ name: publication.name })}
                onClick={() => showView({ kind: 'release', versionNo: publication.versionNo })}
                {...stylex.props(
                  w.standing,
                  releaseRelation === 'same' ? w.standingGood : w.standingQuiet,
                  releaseRelation === 'ahead' && styles.statusDirty,
                  styles.statusLink,
                )}
              >
                {{
                  same: m.editor_draftMatchesRelease,
                  ahead: m.editor_draftUnpublished,
                  none: m.editor_headerPublished,
                }[releaseRelation]()}
              </button>
            )}
            {applied === null ? null : (
              <span
                data-testid="formula-applied"
                data-ref={applied.ref}
                {...stylex.props(styles.statusGroup)}
              >
                {narrow ? (
                  <VisuallyHidden>{m.editor_appliedStateBare()}</VisuallyHidden>
                ) : applied.title === '' ? (
                  m.editor_appliedStateBare()
                ) : (
                  m.editor_appliedState({ title: applied.title })
                )}
                {applied.before === null ? null : (
                  <button
                    type="button"
                    data-testid="formula-applied-undo"
                    onClick={undoChange}
                    {...stylex.props(w.quietAction, styles.statusUndo)}
                  >
                    <Undo2Icon size={12} aria-hidden />
                    {m.editor_appliedUndo()}
                  </button>
                )}
              </span>
            )}
          </span>
        )
      }
      actions={
        <>
          {askAlone}
          {layoutMenu}
          {versionsButton}
          {saveButton}
          {publishButton}
          {menu}
        </>
      }
      // a phone has the panel among its tabs already
      phoneActions={versionsButton}
      phoneMenu={menu}
      shellMenu={askJoined}
    />
  )

  const notices = (
    <>
      {vanished ? (
        <div
          role="alert"
          data-testid="formula-gone"
          {...stylex.props(styles.notice, styles.noticeWarning, styles.noticeWrapping)}
        >
          <span {...stylex.props(styles.noticeWords, styles.noticeWordsWhole)}>
            <span {...stylex.props(styles.noticeTitle)}>{m.editor_goneTitle()}</span>
            {m.editor_goneEditsKept()}
          </span>
          <span {...stylex.props(w.spring)} />
          <Button variant="outline" size="xs" onClick={downloadCurrent}>
            {m.editor_downloadCurrent()}
          </Button>
          <Button variant="outline" size="xs" onClick={() => goto('assessment-formula/list')}>
            {m.editor_goneBack()}
          </Button>
        </div>
      ) : null}
      {failure === null ? null : (
        <div
          role="alert"
          data-testid="formula-failure"
          {...stylex.props(styles.notice, styles.noticeDanger)}
        >
          {failure}
        </div>
      )}
      {remoteMoved ? (
        <div
          data-testid="formula-remote-moved"
          {...stylex.props(styles.notice, styles.noticeWarning)}
        >
          <span {...stylex.props(styles.noticeWords)}>
            <span {...stylex.props(styles.noticeTitle)}>{m.editor_remoteMoved()}</span>
            {m.editor_remoteMovedHint()}
          </span>
          <span {...stylex.props(w.spring)} />
          {/* the destructive way out is not the only way out: what is
              written here can be kept and saved over the draft as it now
              stands, which is the decision the revision token exists for */}
          <Button variant="outline" size="xs" onClick={rebaseOnRemote}>
            {m.editor_keepMineAnyway()}
          </Button>
          <Button variant="outline" size="xs" onClick={discardLocal}>
            {m.editor_discardLocal()}
          </Button>
        </div>
      ) : null}
    </>
  )

  // the edits this browser kept, offered over the source rather than above it
  const keptDraft =
    localDraft === null ? null : (
      <div
        data-testid="formula-local-draft"
        data-kept-at={localDraft.keptAt}
        data-offered={offered.length}
        {...stylex.props(styles.floating)}
      >
        <span {...stylex.props(styles.floatingWords)}>
          <span {...stylex.props(styles.noticeTitle)}>{m.editor_localDraftTitle()}</span>
          <span {...stylex.props(styles.chipQuiet)}>
            {m.editor_localDraftHint({
              when: shortWhen(new Date(localDraft.keptAt).toISOString(), locale),
            })}
          </span>
        </span>
        <span {...stylex.props(styles.floatingActions)}>
          <span {...stylex.props(w.spring)} />
          <Button variant="ghost" size="xs" onClick={dropLocalDraft}>
            {m.editor_localDraftDrop()}
          </Button>
          <Button
            variant="outline"
            size="xs"
            data-testid="formula-local-draft-take"
            onClick={takeLocalDraft}
          >
            {m.editor_localDraftTake()}
          </Button>
        </span>
      </div>
    )

  // ---- the source -----------------------------------------------------------

  const editorLoading = (
    <div {...stylex.props(styles.editorLoading)} role="status">
      <Spinner aria-label={m.editor_loading()} />
      <span>{m.editor_loading()}</span>
    </div>
  )
  const editor = (
    <EditorArrival fallback={editorLoading}>
      <LazyFormulaCodeEditor
        functionId={functionId}
        lease={editorLease}
        value={source}
        onChange={setSource}
        seed={editorSeed}
        readOnly={archived}
        ariaLabel={m.editor_source()}
      />
    </EditorArrival>
  )

  /** leaving the page for somebody else's formula, with unsaved work here */
  const browseTemplates = () => {
    const go = () => goto('assessment-formula/templates')
    if (!dirty()) {
      go()
      return
    }
    ask({
      title: m.editor_leaveForTemplatesTitle(),
      description: m.editor_leaveForTemplatesDescription(),
      confirmLabel: m.editor_leaveForTemplatesConfirm(),
      act: go,
    })
  }

  // Nothing written yet, and nothing written before: the source area is the
  // choice of how to begin rather than an empty editor with a card over it.
  const beginning = blank && !started && !archived
  const emptySource = (
    <div data-testid="formula-empty-source" {...stylex.props(styles.emptyFill)}>
      <div {...stylex.props(styles.emptyCard)}>
        <SigmaIcon size={22} aria-hidden {...stylex.props(styles.emptyGlyph)} />
        <p {...stylex.props(styles.emptyTitle)}>{m.editor_emptySourceTitle()}</p>
        <p {...stylex.props(styles.emptyHint)}>{m.editor_emptySourceHint()}</p>
        <div {...stylex.props(styles.emptyActions)}>
          <Button size="sm" onClick={loadExample}>
            <FileCodeIcon aria-hidden />
            {m.editor_loadExample()}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setStarted(true)}>
            {m.editor_startBlank()}
          </Button>
          {templatesHref === undefined ? null : (
            <Button size="sm" variant="ghost" onClick={browseTemplates}>
              {m.editor_browseTemplates()}
            </Button>
          )}
        </div>
      </div>
    </div>
  )

  /** puts what the compiler said on the clipboard, one finding or all of them */
  const copyWords = (text: string) => {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => toast.success(m.release_copied()))
      .catch(() => toast.error(m.release_copyFailed()))
  }
  const diagnosticWords = (row: { line: number; column: number; code: string; message: string }) =>
    `${String(row.line)}:${String(row.column)} ${row.code} ${row.message}`

  /** takes the caret to a place in the source the compiler named */
  const jumpTo = (line: number, column: number) => {
    setPhoneTab('source')
    void loadEditorSession().then(({ revealInSession }) => {
      revealInSession(draftSessionKey(editorLease), line, column)
    })
  }

  /** a refused parameter has no line, so its name is where to start looking */
  const jumpToWord = (word: string) => {
    setPhoneTab('source')
    void loadEditorSession().then(({ revealWordInSession }) => {
      revealWordInSession(draftSessionKey(editorLease), word)
    })
  }

  const diagnosticsDetail = (
    <>
      {diagnostics.length === 0 ? (
        refusalWords === null || blank ? null : (
          <p {...stylex.props(w.note)}>{refusalWords}</p>
        )
      ) : (
        <table {...stylex.props(w.reportTable)} data-testid="formula-diagnostics">
          <tbody>
            {diagnostics.map((row, index) => (
              // the whole line is the way to the place it names
              <tr
                key={index}
                data-testid="formula-diagnostic"
                title={m.editor_jumpToLine()}
                onClick={() => jumpTo(row.line, row.column)}
                {...stylex.props(styles.diagnosticRow)}
              >
                <td {...stylex.props(w.reportCell, w.mono, w.fit, styles.middle)}>
                  {row.line}:{row.column}
                </td>
                <td {...stylex.props(w.reportCell, w.mono, w.fit, styles.middle)}>{row.code}</td>
                <td {...stylex.props(w.reportCell, styles.middle)}>{row.message}</td>
                <td {...stylex.props(w.reportCell, w.fit, styles.middle)}>
                  <button
                    type="button"
                    data-testid="formula-diagnostic-copy"
                    aria-label={m.release_copyValue()}
                    title={m.release_copyValue()}
                    onClick={(event) => {
                      event.stopPropagation()
                      copyWords(diagnosticWords(row))
                    }}
                    {...stylex.props(styles.iconAction)}
                  >
                    <CopyIcon size={13} aria-hidden />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  )

  const compileBody = (
    <div
      data-testid="formula-compile-state"
      data-state={compileState}
      {...stylex.props(w.panelScroll)}
    >
      {compileState === 'blank' ? (
        <div {...stylex.props(w.verdictBlock)}>
          <span {...stylex.props(w.verdictQuiet)}>{m.editor_compileBlank()}</span>
        </div>
      ) : compileState === 'passed' ? (
        <div {...stylex.props(w.verdictBlock)}>
          <CircleCheckIcon size={30} aria-hidden {...stylex.props(w.verdictGood)} />
          <span {...stylex.props(w.verdictWords)}>{m.editor_compileReady()}</span>
        </div>
      ) : compileState === 'working' ? (
        <div role="status" {...stylex.props(w.verdictBlock)}>
          <Spinner aria-hidden xstyle={w.verdictSpinner} />
          <span {...stylex.props(w.verdictQuiet)}>{structureWords}</span>
        </div>
      ) : (
        <>
          <p {...stylex.props(styles.stateLine)}>
            <ToneDot tone="bad" />
            <span {...stylex.props(styles.failTitle)}>{m.editor_compileFailed()}</span>
            {diagnostics.length === 0 ? null : (
              <span {...stylex.props(styles.failCount)}>
                {m.editor_compileFindings({ count: diagnostics.length })}
              </span>
            )}
          </p>
          {diagnosticsDetail}
        </>
      )}
    </div>
  )

  // A phone shows the code and what the compiler made of it on different
  // tabs, so a strip over the code says how many problems there are and
  // takes the reader to them.
  const compileStrip = (
    <div
      data-testid="formula-compile-strip"
      data-state={compileState}
      {...stylex.props(styles.phoneStrip)}
    >
      <span {...stylex.props(styles.stripBad)}>
        <ToneDot tone="bad" />
        {m.editor_compileFindings({ count: diagnostics.length })}
      </span>
      <span {...stylex.props(w.spring)} />
      <button
        type="button"
        data-testid="formula-see-compile"
        onClick={() => setPhoneTab('compile')}
        {...stylex.props(w.quietAction)}
      >
        {m.editor_seeCompile()}
      </button>
    </div>
  )

  // ---- the try-run and the contract -----------------------------------------

  /** a remembered try, put back into the form so it can be asked again */
  const pickRecord = (record: TryRecord) => {
    if (contract === null) return
    const picked = draftsFromStored(contract.inputSchema, record.input)
    setTryDrafts(picked)
    setTryIssues(undefined)
    setTryResult({
      ...record.outcome,
      at: record.at,
      forSource: record.mark === sourceMark(source) ? source : '',
      forCase: JSON.stringify(picked),
    })
    setRecordsOpen(false)
  }

  // a form drawn from a structure the code no longer has says where to read why
  const structureAction =
    structure === 'refused' ? (
      <button
        type="button"
        data-testid="formula-structure-problems"
        onClick={() => {
          setTab('compile')
          setPhoneTab('compile')
        }}
        {...stylex.props(w.quietAction)}
      >
        {m.editor_seeProblems()}
      </button>
    ) : undefined

  const tryStatus: TryStatus = {
    testId: 'formula-structure',
    state: structure,
    tone:
      structure === 'synced'
        ? 'quiet'
        : structure === 'refused'
          ? 'warn'
          : structure === 'blank'
            ? 'quiet'
            : 'working',
    words: structureWords,
    ...(structureAction === undefined ? {} : { action: structureAction }),
  }
  // where the column holds a neighbour's panel too, its head is the
  // workbench's, and carries the try-run's name and status for it
  const draftTry = (phone: boolean) => (
    <TryRunPanel
      title={m.editor_tryTitle()}
      narrow={phone}
      headless={!phone && panels.length > 0}
      status={tryStatus}
      schema={contract?.inputSchema ?? null}
      pending={{
        state: structure,
        words: structure === 'blank' ? m.editor_tryBlank() : structureWords,
        working: structure !== 'refused' && structure !== 'blank',
        off: structure === 'refused',
      }}
      drafts={tryDrafts}
      onDraft={(field, draft) => setTryDrafts({ ...tryDrafts, [field]: draft })}
      issues={tryIssues}
      disabled={archived}
      running={running}
      result={
        tryResult === null
          ? null
          : {
              outcome: tryResult,
              fresh: !tryStale(tryResult),
              ...(tryResult.at === undefined ? {} : { at: tryResult.at }),
            }
      }
      onRun={() => void runTry()}
      verdict={tryVerdict}
      onKeep={(expected) => {
        setExampleSeed({ drafts: tryDrafts, ...(expected === '' ? {} : { expected }) })
        setAddingExample(true)
      }}
      recordCount={tryRecords.records.length}
      onOpenRecords={() => setRecordsOpen(true)}
    />
  )

  const trialStatus: TryStatus = reviewing
    ? {
        state: 'proposal',
        tone: 'quiet',
        words: m.review_showModified(),
        testId: 'formula-review-try',
      }
    : tryStatus
  const trySection = (phone: boolean) =>
    reviewing && review !== null ? (
      <ReviewTryRun
        key={review.proposal.ref}
        functionId={functionId}
        review={review}
        status={trialStatus}
        narrow={phone}
        headless={!phone && panels.length > 0}
        archived={archived}
      />
    ) : (
      draftTry(phone)
    )

  const contractBody = (
    <>
      {issues.length === 0 ? null : (
        <div {...stylex.props(styles.issues)}>
          <table {...stylex.props(w.reportTable)} data-testid="formula-contract-issues">
            <thead>
              <tr>
                <th {...stylex.props(w.reportHead, w.fit)}>{m.parameters_label()}</th>
                <th {...stylex.props(w.reportHead)}>{m.contract_issueColumn()}</th>
                <th {...stylex.props(w.reportHead, w.fit)}>
                  {/* the guest's own words are about the whole refusal, so the
                      one press that keeps them belongs to the head */}
                  {contractDetail === undefined ? null : (
                    <button
                      type="button"
                      data-testid="formula-contract-copy"
                      onClick={() => copyWords(contractDetail)}
                      {...stylex.props(w.quietAction, styles.headAction)}
                    >
                      <CopyIcon size={13} aria-hidden />
                      {m.editor_copyTechnicalDetail()}
                    </button>
                  )}
                </th>
              </tr>
            </thead>
            <tbody>
              {issues.map((row, index) => (
                <tr key={index} data-reason={row.reason}>
                  <td {...stylex.props(w.reportCell, w.mono, w.fit, styles.middle)}>
                    {sourceWordOf(row.path) === null ? null : (
                      <button
                        type="button"
                        data-testid="formula-issue-jump"
                        title={m.editor_findInSource()}
                        onClick={() => jumpToWord(sourceWordOf(row.path)!)}
                        {...stylex.props(w.quietAction, styles.monoAction)}
                      >
                        {sourceWordOf(row.path)}
                      </button>
                    )}
                  </td>
                  <td {...stylex.props(w.reportCell, styles.middle)}>
                    {contractReasonWords(row.reason)}
                  </td>
                  <td {...stylex.props(w.reportCell, w.fit, styles.middle)} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {contract === null ? (
        <p {...stylex.props(w.note)}>{structureWords}</p>
      ) : (
        <>
          {structure === 'synced' ? null : <p {...stylex.props(w.note)}>{structureWords}</p>}
          <ContractTable inputSchema={contract.inputSchema} outputSchema={contract.outputSchema} />
        </>
      )}
    </>
  )

  // ---- the examples ---------------------------------------------------------

  const compileActions =
    diagnostics.length === 0 ? null : (
      <Button
        variant="ghost"
        size="xs"
        data-testid="formula-diagnostics-copy-all"
        onClick={() => copyWords(diagnostics.map(diagnosticWords).join('\n'))}
      >
        <CopyIcon aria-hidden />
        {m.editor_copyAll()}
      </Button>
    )

  const examplesActions = (
    <>
      <Button
        variant="outline"
        size="xs"
        disabled={archived || running || blank || tests.length === 0}
        onClick={() => {
          setTab('examples')
          void runRows(tests.map((one) => one.key))
        }}
      >
        <ListChecksIcon aria-hidden />
        {(running ? m.editor_running : m.editor_runAll)()}
      </Button>
      <Button variant="ghost" size="xs" disabled={archived} onClick={addCase}>
        <PlusIcon aria-hidden />
        {m.editor_addTest()}
      </Button>
    </>
  )

  const exampleRows = (phone: boolean) =>
    cases.length === 0 ? (
      <div {...stylex.props(w.emptyFill)}>
        <EmptyRow>{m.examples_empty()}</EmptyRow>
      </div>
    ) : (
      cases.map((one) => (
        <ExampleRow
          key={one.test.key}
          index={one.index}
          name={one.test.name}
          narrow={phone}
          facts={inputFactsOf(locale, contract?.inputSchema ?? null, storedInput(one.test))}
          expected={one.test.expected}
          outcome={
            one.outcome === undefined
              ? undefined
              : {
                  ...(one.outcome.passed === undefined ? {} : { passed: one.outcome.passed }),
                  ...(one.outcome.actual === undefined ? {} : { actual: one.outcome.actual }),
                  ...(one.outcome.refusal === undefined ? {} : { refusal: one.outcome.refusal }),
                  ...(one.outcome.defect === undefined ? {} : { defect: one.outcome.defect }),
                  stale: one.stale,
                }
          }
          verdict={one.verdict}
          legal={one.legal && !unfinishedOf(one.test)}
          open={sheetOpen && editingKey === one.test.key}
          onOpen={() => openCase(one.test.key)}
          locked={archived}
          running={running || blank}
          runningHere={runningKeys.includes(one.test.key)}
          onRun={() => void runRows([one.test.key])}
          onLoadIntoTry={() => loadIntoTry(one.test)}
          onDuplicate={() => setTests([...tests, { ...one.test, key: newTestKey() }])}
          onRemove={() => setTests(tests.filter((kept) => kept.key !== one.test.key))}
        />
      ))
    )

  // the table, whose header row is what tells the six columns apart
  const examplesBody = (
    <>
      <div {...stylex.props(exampleStyles.columns, exampleStyles.head)}>
        <span>{m.editor_testName()}</span>
        <span>{m.examples_inputColumn()}</span>
        <span {...stylex.props(exampleStyles.end)}>{m.examples_expectedColumn()}</span>
        <span {...stylex.props(exampleStyles.end)}>{m.report_actualColumn()}</span>
        <span>{m.report_outcome()}</span>
        <span />
      </div>
      <div {...stylex.props(w.panelScroll)}>{exampleRows(false)}</div>
    </>
  )

  // ---- publishing -----------------------------------------------------------

  // The same rule the publish path refuses on, read here so the author meets
  // it while the draft is still in front of them rather than on the one press
  // that cannot be taken back.
  const unworded =
    contract === null
      ? []
      : contractWordsIssues(
          contract.inputSchema,
          (schema, parameter) =>
            (schema as unknown as { properties: Record<string, unknown> }).properties[parameter],
        )

  const publishChecks: readonly PublishCheck[] = [
    {
      key: 'saved',
      tone: dirty() ? 'quiet' : 'good',
      words: (dirty() ? m.publish_checkUnsaved : m.editor_draftClean)(),
    },
    { key: 'examples', tone: examplesTone, words: summary },
    {
      key: 'compile',
      tone: compileTone,
      words:
        compileState === 'failed'
          ? m.editor_compileFailed()
          : compileState === 'passed'
            ? m.editor_compileReady()
            : structureWords,
    },
    {
      key: 'contract',
      tone: contractTone,
      words:
        issues.length > 0
          ? m.editor_contractFailed()
          : structure === 'synced'
            ? m.editor_contractReady()
            : structureWords,
    },
    {
      key: 'words',
      tone: unworded.length > 0 ? 'bad' : contract === null ? 'quiet' : 'good',
      words:
        unworded.length > 0
          ? m.publish_checkUnworded({ count: unworded.length })
          : m.publish_checkWorded(),
    },
  ]

  // The one line at the foot: the first thing standing in the way, in the
  // order a publication would meet it, and the one step that settles it.
  const gate: WorkbenchGate =
    compileState === 'blank' || compileState === 'failed' || compileState === 'working'
      ? {
          label: m.editor_panel(),
          testId: 'formula-gate',
          tone: compileTone,
          words:
            compileState === 'failed'
              ? diagnostics.length === 0
                ? m.editor_compileFailed()
                : m.editor_compileFailedCount({ count: diagnostics.length })
              : compileState === 'blank'
                ? m.editor_compileBlank()
                : structureWords,
          ...(compileState === 'failed'
            ? {
                action: (
                  <button
                    type="button"
                    data-testid="formula-gate-action"
                    onClick={() => {
                      setTab('compile')
                      setPhoneTab('compile')
                    }}
                    {...stylex.props(w.quietAction)}
                  >
                    {m.editor_seeProblems()}
                  </button>
                ),
              }
            : {}),
        }
      : issues.length > 0
        ? {
            label: m.editor_panel(),
            testId: 'formula-gate',
            tone: 'bad',
            words: m.editor_contractFailed(),
            action: (
              <button
                type="button"
                data-testid="formula-gate-action"
                onClick={() => {
                  setTab('contract')
                  setPhoneTab('contract')
                }}
                {...stylex.props(w.quietAction)}
              >
                {m.editor_seeProblems()}
              </button>
            ),
          }
        : {
            label: m.editor_panel(),
            testId: 'formula-gate',
            tone: examplesTone,
            words: summary,
            ...(adoptable !== null && !archived
              ? {
                  action: (
                    <button
                      type="button"
                      data-testid="formula-gate-action"
                      onClick={() => editCase(adoptable.key, { expected: adoptable.actual })}
                      {...stylex.props(w.quietAction)}
                    >
                      {m.editor_adoptActual({ value: adoptable.actual })}
                    </button>
                  ),
                }
              : notRun > 0 && !archived && !blank
                ? {
                    // nothing here runs by itself: a run costs a sandbox, and
                    // "not run yet" is a true thing to say. The one press that
                    // settles it stands where the answer is wanted.
                    action: (
                      <button
                        type="button"
                        data-testid="formula-gate-action"
                        disabled={running}
                        onClick={() => {
                          setTab('examples')
                          setPhoneTab('examples')
                          void runRows(tests.map((one) => one.key))
                        }}
                        {...stylex.props(w.quietAction)}
                      >
                        {(running ? m.editor_running : m.editor_runAll)()}
                      </button>
                    ),
                  }
                : cases.length > 0
                  ? {
                      action: (
                        <button
                          type="button"
                          data-testid="formula-gate-action"
                          onClick={() => {
                            setTab('examples')
                            setPhoneTab('examples')
                          }}
                          {...stylex.props(w.quietAction)}
                        >
                          {m.editor_goExamples()}
                        </button>
                      ),
                    }
                  : {}),
          }

  const draftSource = beginning ? (
    emptySource
  ) : (
    <>
      {editor}
      {keptDraft}
    </>
  )
  // On a phone the source, trial and checks all follow the same proposal.
  const phoneTabs: readonly WorkbenchTab[] =
    reviewView !== null
      ? [
          {
            value: 'source',
            label: m.review_codeChanges(),
            content: (
              <div {...stylex.props(styles.phoneSource)}>
                <div {...stylex.props(styles.phoneEditor)}>{reviewView.source}</div>
              </div>
            ),
          },
          { value: 'try', label: m.editor_tryTitle(), content: trySection(true) },
          ...panelTabs,
          ...reviewView.phoneTabs,
        ]
      : [
          {
            value: 'source',
            label: m.editor_phoneSourceTab(),
            content: (
              <div {...stylex.props(styles.phoneSource)}>
                {beginning ? null : compileState === 'failed' ? compileStrip : null}
                <div {...stylex.props(styles.phoneEditor)}>{draftSource}</div>
              </div>
            ),
          },
          { value: 'try', label: m.editor_tryTitle(), content: trySection(true) },
          ...panelTabs,
          {
            value: 'examples',
            label: m.editor_tests(),
            tone: examplesTone,
            count: tests.length,
            content: (
              <div {...stylex.props(styles.phoneExamples)}>
                <div {...stylex.props(styles.phoneStrip)}>
                  <span>{m.examples_count({ count: cases.length })}</span>
                  <span {...stylex.props(w.spring)} />
                  {examplesActions}
                </div>
                <div {...stylex.props(w.panelScroll)}>{exampleRows(true)}</div>
              </div>
            ),
          },
          {
            value: 'compile',
            label: m.report_diagnostics(),
            tone: compileTone,
            ...(diagnostics.length === 0 ? {} : { count: diagnostics.length }),
            content: compileBody,
          },
          {
            value: 'contract',
            label: m.report_contract(),
            tone: contractTone,
            ...(issues.length === 0 ? {} : { count: issues.length }),
            content: <div {...stylex.props(w.panelScroll)}>{contractBody}</div>,
          },
        ]

  return (
    <WorkbenchLayout
      narrow={narrow}
      testId="formula-editor"
      status={fn.status}
      {...(motion === 'back' ? { motion: 'back' as const } : {})}
      bar={bar}
      notices={notices}
      source={reviewView !== null ? reviewView.source : draftSource}
      tryRun={trySection(false)}
      tryLabel={m.editor_tryTitle()}
      {...(panels.length === 0
        ? {}
        : {
            side: {
              placement,
              tabs: panelTabs,
              value: sideValue,
              onChange: setSide,
              tryNote: <TryStatusNote status={trialStatus} />,
              onHead: setSideHead,
            },
          })}
      panelTabs={
        reviewView?.panelTabs ?? [
          {
            value: 'examples',
            label: m.editor_tests(),
            tone: examplesTone,
            count: tests.length,
            content: examplesBody,
          },
          {
            value: 'compile',
            label: m.report_diagnostics(),
            tone: compileTone,
            ...(diagnostics.length === 0 ? {} : { count: diagnostics.length }),
            content: compileBody,
          },
          {
            value: 'contract',
            label: m.report_contract(),
            tone: contractTone,
            ...(issues.length === 0 ? {} : { count: issues.length }),
            content: <div {...stylex.props(w.panelScroll)}>{contractBody}</div>,
          },
        ]
      }
      panelTab={reviewView?.panelTab ?? tab}
      onPanelTab={reviewView?.onPanelTab ?? ((next) => setTab(next as PanelTab))}
      panelActions={
        reviewView !== null
          ? reviewView.panelActions
          : tab === 'compile'
            ? compileActions
            : tab === 'examples'
              ? examplesActions
              : null
      }
      panelLabel={m.editor_checks()}
      phoneTabs={phoneTabs}
      phoneTab={phoneTabs.some((one) => one.value === phoneTab) ? phoneTab : 'source'}
      onPhoneTab={setPhoneTab}
      // Under a review the line at the foot says where the proposal stands,
      // and what to do with the whole of it floats over the foot of the page
      // - on a phone, it stands where saving and publishing stand otherwise.
      {...(reviewView !== null
        ? {
            reviewing: true,
            ...(review?.proposal.saveFrom ? {} : { gate: reviewView.gate }),
            afloat: reviewView.afloat,
            foot: reviewView.foot,
          }
        : {
            gate,
            foot: (
              <>
                {saveButton}
                {publishButton}
              </>
            ),
          })}
    >
      {reviewView?.dialogs}
      {panelsAsked}
      {baseRevision !== null && view.kind === 'draft' && panelSlot('review')}
      <Sheet
        open={sheetOpen && editingCase !== undefined}
        onOpenChange={(open) => {
          if (!open) setSheetOpen(false)
        }}
      >
        <SheetContent side={narrow ? 'bottom' : 'right'} xstyle={styles.caseSheet}>
          <SheetHeader>
            <SheetTitle>{m.examples_editTitle()}</SheetTitle>
            <SheetDescription>{m.examples_editHint()}</SheetDescription>
          </SheetHeader>
          {editingCase === undefined ? null : (
            <div
              data-testid="formula-case-editor"
              data-legal={editingCase.legal}
              {...stylex.props(styles.caseBody)}
            >
              {caseFields(editingCase.test, editingCase.legal)}
              {/* what the last run made of it, in the same place every time */}
              <p
                data-testid="formula-case-verdict"
                data-verdict={editingCase.verdict}
                aria-live="polite"
                {...stylex.props(
                  styles.caseVerdict,
                  editingCase.verdict === 'passed' && styles.caseVerdictGood,
                  editingCase.verdict === 'failed' && styles.caseVerdictBad,
                )}
              >
                {editingCase.verdict === 'passed' ? (
                  <CircleCheckIcon size={15} aria-hidden />
                ) : editingCase.verdict === 'failed' ? (
                  <CircleXIcon size={15} aria-hidden />
                ) : (
                  <ToneDot tone="quiet" />
                )}
                <span {...stylex.props(styles.caseVerdictWords)}>
                  {editingCase.outcome === undefined || editingCase.stale
                    ? (editingCase.outcome === undefined
                        ? m.examples_notRun
                        : m.editor_resultStale)()
                    : (outcomeWords(editingCase.outcome) ??
                      (editingCase.outcome.actual === undefined
                        ? m.editor_resultPassed()
                        : m.editor_resultActual({ value: editingCase.outcome.actual })))}
                </span>
              </p>
            </div>
          )}
          {editingCase === undefined ? null : (
            <SheetFooter xstyle={styles.caseFoot}>
              <Button
                variant="outline"
                size="sm"
                disabled={archived || running || blank}
                onClick={() => void runRows([editingCase.test.key])}
              >
                <PlayIcon aria-hidden />
                {(running ? m.editor_running : m.editor_run)()}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={archived}
                onClick={() => loadIntoTry(editingCase.test)}
              >
                {m.editor_loadIntoTry()}
              </Button>
              <span {...stylex.props(w.spring)} />
              {unfinishedOf(editingCase.test) ? (
                <Button
                  variant="ghost"
                  size="sm"
                  data-testid="formula-case-revert"
                  onClick={() => revertCase(editingCase.test.key)}
                >
                  {m.editor_caseRevert()}
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="sm"
                disabled={archived}
                onClick={() => {
                  setSheetOpen(false)
                  setTests(tests.filter((one) => one.key !== editingCase.test.key))
                }}
              >
                {m.editor_removeTest()}
              </Button>
              <Button size="sm" onClick={() => setSheetOpen(false)}>
                {m.examples_done()}
              </Button>
            </SheetFooter>
          )}
        </SheetContent>
      </Sheet>
      <NewExampleDialog
        open={addingExample}
        contract={contract}
        initial={exampleSeed}
        expectedProblem={(expected) =>
          expectedIssueOf({ key: '', name: '', inputText: '{}', expected }, contract)
        }
        onClose={() => setAddingExample(false)}
        onAdd={(example) => {
          setTests([...tests, { key: newTestKey(), ...example }])
          setAddingExample(false)
          setTab('examples')
        }}
      />
      <PublishDialog
        open={publishOpen}
        dirty={dirty()}
        checks={publishChecks}
        pending={publish.isPending}
        failure={publishFailure}
        nameProblem={nameProblem}
        onClose={() => setPublishOpen(false)}
        onPublish={(release) => publish.mutate(release)}
      />
      {versionsDrawer}
      {sharingDialog}
      {versionInfoDialog}
      <FormulaDetailsDialog
        open={editingDetails}
        functionId={functionId}
        draftRevision={baseRevision ?? fn.draftRevision}
        detailsRevision={fn.detailsRevision}
        name={fn.name}
        description={fn.description}
        onClose={() => setEditingDetails(false)}
        onSaved={() => void refresh()}
      />
      <TryRecordsDrawer
        open={recordsOpen}
        onOpenChange={setRecordsOpen}
        narrow={narrow}
        records={tryRecords.records}
        schema={contract?.inputSchema ?? null}
        mark={sourceMark(source)}
        onPick={pickRecord}
        onClear={tryRecords.clear}
      />
      {confirmDialog}
    </WorkbenchLayout>
  )
}
