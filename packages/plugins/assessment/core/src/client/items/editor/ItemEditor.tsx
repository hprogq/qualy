import { PageContainer } from '@qualy/ui/page-container'
import {
  formatDateTime,
  assertNever,
  formatPlatformFailure as formatError,
  useLocale,
  useList,
} from '@qualy/web-i18n'
import {
  UiSlot,
  useApiMutation,
  useApi,
  useApiQuery,
  useLeaveGuard,
  useRunApi,
  usePageQueryState,
  useUiCollection,
} from '@qualy/web-runtime'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, type Path } from 'react-router'
import { keepPreviousData } from '@tanstack/react-query'
import { useQuery, useQueries } from '@qualy/web-runtime/query'
import * as stylex from '@stylexjs/stylex'
import { EllipsisVerticalIcon, EyeIcon } from 'lucide-react'

import { kindOf, type AtomicSchema, type ChoiceSchema } from '@qualy/value-schema'
import { coverageRequestsOf, coverageKeyOf } from './coverage.ts'
import { type FieldDraft as ValueDraft } from '@qualy/web-value-form/model'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { BannerBack, ConfirmDialog, PageHeader } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@qualy/ui/dropdown-menu'
import { Tabs, TabsList, TabsTrigger } from '@qualy/ui/tabs'
import { toast } from '@qualy/ui/toast'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { useSettled } from '@qualy/ui/use-settled'
import { AtWidth } from '@qualy/ui/at-width'
import {
  calculatorAuthoringOptions,
  itemDraftSourceSlot,
  itemOriginSlot,
  type ExternalDraftPatch,
  type ExternalDraftSeed,
  type ExternalPolicyDecision,
  type ExternalSessionConflict,
} from '../../../surfaces.ts'
import { assessmentApi } from '../../api.ts'

import { dayKeyOf, useBatchZone } from '../../batch/zone.ts'
import { BatchBand } from '../../batch/BatchScreen.tsx'
import { type ItemDto } from '../../entry/model.ts'
import { ImpactDialog, type ChangeEffects, type ChangeImpact } from '../ImpactDialog.tsx'
import { ReasonDialog } from '../ReasonDialog.tsx'
import { StageSheet, type StageDraft } from '../StageSheet.tsx'
import { type ItemOptions } from '../options.ts'
import { type Placement } from '../paper.ts'
import { AddFieldDialog } from './AddFieldDialog.tsx'
import { BasicsTab } from './BasicsTab.tsx'
import { ChoiceMappingDialog } from './ChoiceMappingDialog.tsx'
import { FieldSheet } from './FieldSheet.tsx'
import { PendingList } from './PendingList.tsx'
import { PreviewSheet } from './PreviewSheet.tsx'
import { RecognitionSheet } from './RecognitionSheet.tsx'
import { Dot, Tag } from './Rows.tsx'
import { RulesTab } from './RulesTab.tsx'
import { QuestionTrail } from './Trail.tsx'
import { FailureList, FailureNotice } from './SaveFailure.tsx'
import { ScoringTab, type ContractState } from './ScoringTab.tsx'
import {
  admittedSchemaOf,
  blankField,
  blankStage,
  channelsOf,
  configOf,
  copyReviewRouteFromItem,
  describedRefinement,
  draftFromExternalSeed,
  draftOf,
  fieldFromSchema,
  fieldSchemaOf,
  fieldTypeOf,
  freshRecognition,
  handleFor,
  itemTypeOf,
  linkOf,
  maxEntriesOf,
  mergedProblems,
  nextKey,
  nextOptionKey,
  parameterSchemaOf,
  parameterTitle,
  problemsFromIssues,
  problemsOf,
  recognitionRows,
  stated,
  stagesOn,
  withStageAt,
  type Contract,
  type Draft,
  type EditorArea,
  type EditorProblem,
  type FieldDraft,
  type FieldType,
  type Mode,
  type RecognitionDraft,
  type ScoringDraft,
  type ServerIssue,
  type Standing,
  withMintedIds,
} from './model.ts'
import { boundsWords, type LinkVerdict } from './words.ts'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'

// One question, composed rather than typed. The editor holds the draft and
// the contract; the three tabs render it; the panels edit one thing at a
// time; and the list of what is left is computed from the draft, never
// kept. Every dialog here says three things: what cannot be done or what
// will happen, why, and where to go next.

const styles = stylex.create({
  editorInset: { paddingBlockStart: 24 },
  root: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
  // The band is the section heading's own shape: the question's name with
  // its standing beside it, the way back on the line under it, and what can
  // be done at the far end. Navigation belongs in the body rather than
  // another row of the band, so opening a question keeps the heading's height.
  bandHead: { flexWrap: 'nowrap', alignItems: 'center' },
  titleWord: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  titleUnset: { color: tokens.mutedForeground },
  // the handling is said again in the first view, where it is changed; a
  // phone keeps the room for the name
  modeSeat: { display: { default: 'inline-flex', [breakpoints.phone]: 'none' }, flexShrink: 0 },
  // the way back keeps its words; what gives way on a short line is the path
  backSeat: { display: 'inline-flex', minWidth: 0, flexShrink: 0 },
  // On a short line, which version this is and when it was saved give way
  // once the path has folded its outer groups and before the group the
  // question is in is cut short (the path decides when, see Trail.tsx).
  // Each goes whole or not at all: the time first, then the version, onto a
  // second line nobody sees - held open by an anchor with no width, so even
  // the first of them can go. That changes are unsaved is never given up.
  meta: {
    display: 'inline-flex',
    minWidth: 0,
    height: '1.25rem',
    flexShrink: 1,
    flexWrap: 'wrap',
    alignItems: 'center',
    alignContent: 'flex-start',
    columnGap: 10,
    marginLeft: -4,
    overflow: 'hidden',
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
  },
  metaAnchor: { width: 0, height: '1.25rem' },
  metaPart: {
    display: { default: 'inline-flex', [breakpoints.phone]: 'none' },
    flexShrink: 0,
    height: '1.25rem',
    alignItems: 'center',
    gap: 10,
  },
  metaRule: { width: 1, height: 10, flexShrink: 0, backgroundColor: tokens.border },
  metaUnsaved: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 10,
    marginLeft: { default: 4, [breakpoints.phone]: 0 },
    fontSize: 12,
    whiteSpace: 'nowrap',
    color: tokens.foreground,
  },
  metaUnsavedWords: { display: 'inline-flex', alignItems: 'center', gap: 6 },
  // A phone's second line holds the way back, the path and the keys: the
  // words would run under the keys in a longer language, so there the dot
  // says it and the words are left to whoever reads the page aloud.
  metaUnsavedText: {
    position: { default: null, [breakpoints.phone]: 'absolute' },
    width: { default: null, [breakpoints.phone]: 1 },
    height: { default: null, [breakpoints.phone]: 1 },
    overflow: { default: null, [breakpoints.phone]: 'hidden' },
    clipPath: { default: null, [breakpoints.phone]: 'inset(50%)' },
    whiteSpace: 'nowrap',
  },
  wideOnly: { display: { default: 'inline-flex', [breakpoints.phone]: 'none' } },
  // A narrow editor keeps its views on one compact row. With room beside
  // the form, the same tabs become a sticky column without adding a band.
  tabStrip: {
    position: { default: 'sticky', [breakpoints.phone]: 'static' },
    top: 0,
    zIndex: 3,
    display: 'flex',
    minWidth: 0,
    alignItems: 'flex-end',
    gap: { default: 24, [breakpoints.phone]: 12 },
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
    backgroundColor: tokens.background,
  },
  horizontalShade: {
    // Cards cast their border one pixel outside the form. Cover that edge
    // too as they pass beneath the sticky navigation.
    '::before': {
      content: { default: '""', [breakpoints.phone]: 'none' },
      position: 'absolute',
      zIndex: -1,
      insetInline: -2,
      top: -2,
      bottom: 0,
      backgroundColor: tokens.background,
      pointerEvents: 'none',
    },
  },
  // the views take the row, and what is left before a save sits at its end
  tabsSeat: { minWidth: 0, flexGrow: 1, overflowX: 'auto', scrollbarWidth: 'none' },
  // A phone holds all three views on one line, in either language: a name
  // that does not fit is shortened where it can be seen, never pushed past
  // the edge behind a scroll nobody can see.
  tabList: { gap: { default: 24, [breakpoints.phone]: 14 } },
  tab: {
    height: 38,
    minWidth: { default: null, [breakpoints.phone]: 0 },
    flexShrink: { default: 0, [breakpoints.phone]: 1 },
    paddingInline: { default: 2, [breakpoints.phone]: 0 },
    fontSize: { default: null, [breakpoints.phone]: 13 },
  },
  shortTab: { flexShrink: 0 },
  tabLabel: {
    display: 'inline-flex',
    minWidth: 0,
    alignItems: 'center',
    gap: { default: 7, [breakpoints.phone]: 5 },
  },
  tabInnerLabel: { display: 'flex', minWidth: 0, width: '100%', maxWidth: '100%' },
  tabWord: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  body: {
    display: 'grid',
    minWidth: 0,
    gap: 24,
    paddingBottom: 40,
    alignItems: 'start',
    gridTemplateColumns: {
      default: '192px minmax(0, 1fr)',
      '@media (max-width: 1199.98px)': 'minmax(0, 1fr)',
    },
  },
  sidebar: {
    top: 12,
    alignSelf: 'start',
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 24,
    borderBottomWidth: 0,
    backgroundColor: 'transparent',
  },
  sidebarTabs: { width: '100%', flexGrow: 0, overflow: 'visible' },
  sidebarStatus: { display: 'flex', alignItems: 'flex-start', minWidth: 0 },
  tabsRoot: { width: '100%' },
  verticalList: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 4,
    height: 'auto',
    width: '100%',
    padding: 0,
    backgroundColor: 'transparent',
    overflow: 'visible',
  },
  verticalTab: {
    width: '100%',
    maxWidth: '100%',
    minWidth: 0,
    alignSelf: 'stretch',
    boxSizing: 'border-box',
    height: 38,
    justifyContent: 'flex-start',
    paddingInline: 10,
    fontSize: 13,
    boxShadow: {
      default: 'none',
      ':focus-visible': `0 0 0 3px color-mix(in oklab, ${tokens.focusRing} 50%, transparent)`,
    },
  },
  verticalSelected: { backgroundColor: tokens.surfaceMuted },
  verticalLabel: { display: 'flex', width: '100%' },
  panel: { display: 'flex', flexDirection: 'column', minWidth: 0, gap: 24 },
  menu: { width: 176 },
})

const AREAS: readonly EditorArea[] = ['basics', 'scoring', 'rules']

const NO_STANDING: readonly Standing[] = []

const REFUSED_TITLE = {
  conflict: m.items_failConflictTitle,
  voided: m.items_failVoidedTitle,
  'read-only': m.items_failReadOnlyTitle,
  denied: m.items_failDeniedTitle,
  gone: m.items_failGoneTitle,
  full: m.items_failFullTitle,
  scoring: m.items_failScoringTitle,
  incompatible: m.items_failIncompatibleTitle,
  other: m.items_failOtherTitle,
} as const

const REFUSED_HINT = {
  conflict: m.items_failConflictHint,
  voided: m.items_failVoidedHint,
  'read-only': m.items_failReadOnlyHint,
  denied: m.items_failDeniedHint,
  gone: m.items_failGoneHint,
  full: m.items_failFullHint,
  scoring: m.items_failScoringHint,
  loose: m.items_failLooseHint,
} as const

type OpenSheet =
  | { kind: 'recognition'; handle: string }
  | { kind: 'field'; key: string }
  // `fresh` is a step being composed: it is not in the chain until it is
  // whole, and `at` is the place in its route it was asked for
  | { kind: 'stage'; key: string; fresh?: StageDraft; at?: number }
  | { kind: 'preview' }

type Ask =
  | { kind: 'unlink'; handle: string }
  | { kind: 'delete-field'; key: string }
  | { kind: 'delete-blocked'; key: string; handle: string }
  | { kind: 'disable-option'; key: string; optionId: string }
  | { kind: 'to-direct'; handles: readonly string[] }
  | { kind: 'to-automatic'; parameters: readonly string[] }
  | { kind: 'adjust'; handle: string; fieldId: string }
  | { kind: 'mapping'; handle: string; fieldId: string }

type Issue = ServerIssue

/** what a question is besides its configuration, which the revision check does not cover */
interface Plain {
  readonly title: string
  readonly scoreGroupId: string
  readonly maxEntries: number | null
}

const plainOf = (item: ItemDto | null): Plain | null =>
  item === null
    ? null
    : { title: item.title, scoreGroupId: item.scoreGroupId, maxEntries: item.maxEntries }

/** a save the page has no row to pin on: what happened, in the words it has */
type Refused =
  | { kind: 'conflict' | 'voided' | 'read-only' | 'denied' | 'gone' | 'full' | 'scoring' }
  | { kind: 'incompatible' | 'other'; words: string }
  | {
      kind: 'external-conflict'
      words: string
      existingItemId: string | null
      existingItemOpenable: boolean
    }
  | { kind: 'loose'; reasons: readonly string[] }

const noop = () => {}

/** checks whether an explicit external policy decision still matches the live editor draft */
const decisionMatchesLiveDraft = (decision: ExternalPolicyDecision, draft: Draft): boolean => {
  switch (decision.kind) {
    case 'entry-policy': {
      const entries = maxEntriesOf(draft)
      switch (decision.choice) {
        case 'single-entry':
          return entries === 1
        case 'multi-max':
          return (entries === null || entries > 1) && draft.folding === 'max'
        case 'multi-sum':
          return (entries === null || entries > 1) && draft.folding === 'sum'
        case 'multi-top-n': {
          const n = Number(draft.topN)
          return (
            (entries === null || entries > 1) &&
            draft.folding === 'top-n' &&
            Number.isInteger(n) &&
            n >= 1
          )
        }
      }
    }
    case 'score-group':
      return draft.scoreGroupId !== '' && decision.scoreGroupId === draft.scoreGroupId
    case 'entry-channel': {
      const want = [...new Set(decision.channels)].sort().join(',')
      const got = [...new Set(channelsOf(draft))].sort().join(',')
      return want.length > 0 && want === got
    }
    case 'fixed-score': {
      if (draft.scoring.language === 'v1') {
        return draft.fixedValue.trim() === decision.value.trim()
      }
      if (draft.scoring.language === 'v2' && draft.scoring.calculator.ref === 'fixed@1') {
        const val = (draft.scoring.calculator.config as { value?: unknown } | null)?.value
        return typeof val === 'string' && val.trim() === decision.value.trim()
      }
      return false
    }
  }
}

export function ItemEditor({
  batchId,
  batchStatus,
  materialRange,
  item: given,
  groups,
  defaultGroupId,
  options,
  menu,
  trail,
  placement,
  held,
  onHold,
  onDirty,
  panelHeld,
  externalSeed,
  externalSessionConflict,
  copyableItems,
  onOpenExistingItem,
  onCancel,
  onReload,
  onSaved,
}: {
  batchId: string
  batchStatus: string
  /** the round's own window; a date field can only narrow it, never widen it */
  materialRange: { start: string; end: string }
  participantCount: number
  /** null while a question is being composed and has never been saved */
  item: ItemDto | null
  groups: readonly { id: string; name: string }[]
  /** the group a new question was opened inside */
  defaultGroupId?: string | undefined
  options: ItemOptions
  /** what else can be done to the question, as the rows of its own menu */
  menu?: React.ReactNode
  /** where this sits in the paper, outermost group first */
  trail: readonly string[]
  /** the limits this question's score has to pass through */
  placement: Placement
  paper: readonly { id: string; title: string }[]
  /** what was being composed when this last unmounted, if anything */
  held?: Draft | undefined
  /** every keystroke, so the page can hand the same composition back later */
  onHold?: ((draft: Draft) => void) | undefined
  /** whether the pane holds edits the round has not been told about yet */
  onDirty?: ((dirty: boolean) => void) | undefined
  /**
   * The tab to show while the page holds this question after the address
   * moved on: the address no longer says which one it was.
   */
  panelHeld?: string | undefined
  /** optional seed from another plugin (e.g. AI item draft) saved atomically through the editor */
  externalSeed?: ExternalDraftSeed | undefined
  /** non-destructive conflict noticed by the external draft bridge after editing started */
  externalSessionConflict?: ExternalSessionConflict | null | undefined
  /** existing questions whose review route can be copied as an editable snapshot */
  copyableItems?: readonly ItemDto[] | undefined
  /** navigate to an already-existing question (for example on an external adoption conflict) */
  onOpenExistingItem?: ((itemId: string) => void) | undefined
  onCancel: () => void
  /** read the question again, because somebody else has changed it */
  onReload?: (() => Promise<unknown>) | undefined
  onSaved: (itemId: string) => void
}) {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const query = useApiQuery(assessmentApi)
  const locale = useLocale()
  const zone = useBatchZone()
  // At 1200px the workspace rail leaves enough room for this navigation
  // and a 700px form. Below it, keep the form's full width.
  const listJoin = useList()
  // What the last save here answered with, until the page's own read of the
  // question catches up. Until then it IS the question: the next save names
  // its revision, and the pane compares against it to say what is unsaved.
  const [answered, setAnswered] = useState<ItemDto | null>(null)
  useEffect(() => setAnswered(null), [given])
  const item = answered ?? given
  // The plain facts - title, section, how many entries - as the composition
  // found them. A save names only the ones changed here: the revision check
  // guards the configuration, not these, and sending all three back would
  // quietly undo a rename or a move somebody else made meanwhile.
  const [origin, setOrigin] = useState(() => plainOf(item))
  const [draft, setDraft] = useState<Draft>(() => {
    if (held !== undefined) return held
    if (item === null && externalSeed !== undefined) {
      return draftFromExternalSeed(externalSeed, groups, options)
    }
    const seeded = draftOf(item, groups, options)
    return defaultGroupId === undefined ? seeded : { ...seeded, scoreGroupId: defaultGroupId }
  })
  useEffect(() => {
    onHold?.(draft)
  }, [draft, onHold])

  // the band's own box, which is what the question's path measures its room by
  const [band, setBand] = useState<HTMLDivElement | null>(null)
  const [panelParam, setPanelParam] = usePageQueryState('panel', 'basics', { history: 'replace' })
  const panelShown = panelHeld ?? panelParam
  const area: EditorArea = AREAS.includes(panelShown as EditorArea)
    ? (panelShown as EditorArea)
    : 'basics'
  const [sheet, setSheet] = useState<OpenSheet | null>(null)
  const lingeringSheet = useLingering(sheet)
  const [adding, setAdding] = useState<{ open: true } | null>(null)
  const askedAdding = useLingering(adding)
  const [ask, setAsk] = useState<Ask | null>(null)
  const lingeringAsk = useLingering(ask)
  // what a save was refused for, and the composition it was refused on
  const [refusal, setRefusal] = useState<{
    at: string
    when: number
    issues: readonly Issue[]
  } | null>(null)
  const [refused, setRefused] = useState<Refused | null>(null)
  const [failed, setFailed] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [reloading, setReloading] = useState(false)
  const [savingExternal, setSavingExternal] = useState(false)
  const [askingReason, setAskingReason] = useState(false)
  const askedOnce = useLingering(askingReason ? true : null) === true
  const [impact, setImpact] = useState<ChangeImpact | null>(null)
  const [draftReason, setDraftReason] = useState<string | null>(null)
  const lingeringImpact = useLingering(impact)
  const [policyDecisions, setPolicyDecisions] = useState<
    Readonly<Record<string, ExternalPolicyDecision>>
  >({})

  const activePolicyDecisions = useMemo(() => {
    const valid: Record<string, ExternalPolicyDecision> = {}
    for (const [id, decision] of Object.entries(policyDecisions)) {
      if (decisionMatchesLiveDraft(decision, draft)) valid[id] = decision
    }
    return valid
  }, [policyDecisions, draft])

  const applyPolicyDecision = (
    decision: ExternalPolicyDecision,
    draftPatch: ExternalDraftPatch,
  ) => {
    setDraft((previous) => {
      const next: Draft = { ...previous, ...draftPatch }
      if (
        draftPatch.fixedValue !== undefined &&
        next.scoring.language === 'v2' &&
        next.scoring.calculator.ref === 'fixed@1'
      ) {
        return {
          ...next,
          scoring: {
            ...next.scoring,
            calculator: { ref: 'fixed@1', config: { value: draftPatch.fixedValue } },
            touched: true,
          },
        }
      }
      return next
    })
    setPolicyDecisions((previous) => ({ ...previous, [decision.questionId]: decision }))
  }

  const patch = (next: Partial<Draft>) => {
    setDraft((previous) => ({ ...previous, ...next }))
    if (
      next.scoreGroupId !== undefined &&
      next.scoreGroupId !== '' &&
      externalSeed?.policyQuestions !== undefined
    ) {
      const groupQuestions = externalSeed.policyQuestions.filter(
        (q) => q.expressible && q.kind === 'score-group',
      )
      if (groupQuestions.length > 0) {
        const chosenGroup = next.scoreGroupId
        setPolicyDecisions((previous) => {
          const updated = { ...previous }
          for (const q of groupQuestions) {
            updated[q.id] = { questionId: q.id, kind: 'score-group', scoreGroupId: chosenGroup }
          }
          return updated
        })
      }
    }
  }
  const patchScoring = (
    next: (
      scoring: Extract<ScoringDraft, { language: 'v2' }>,
    ) => Partial<Extract<ScoringDraft, { language: 'v2' }>>,
  ) =>
    setDraft((previous) =>
      previous.scoring.language === 'v2'
        ? {
            ...previous,
            scoring: { ...previous.scoring, ...next(previous.scoring), touched: true },
          }
        : previous,
    )

  // ---- the arithmetic and its contract ------------------------------------
  const calculators = useUiCollection(calculatorAuthoringOptions)
  const chosenCalculator =
    draft.scoring.language === 'v2'
      ? draft.scoring.calculator
      : { ref: 'fixed@1', config: { value: draft.fixedValue } }
  const calculatorDrafts = useRef({
    itemId: item?.id ?? null,
    methods: new Map<string, Exclude<ScoringDraft, { language: 'unsupported' }>>(),
  })
  const onCalculatorSelect = (ref: string) => {
    if (
      save.isPending ||
      reloading ||
      draft.scoring.language === 'unsupported' ||
      ref === chosenCalculator.ref
    )
      return
    if (calculatorDrafts.current.itemId !== (item?.id ?? null)) {
      calculatorDrafts.current = { itemId: item?.id ?? null, methods: new Map() }
    }
    const remembered = calculatorDrafts.current.methods
    remembered.set(chosenCalculator.ref, draft.scoring)
    const prior = remembered.get(ref)
    setDraft((previous) => ({
      ...previous,
      scoring:
        prior !== undefined
          ? ref === 'fixed@1' &&
            prior.language === 'v2' &&
            (prior.calculator.config as { value?: unknown } | null)?.value !== previous.fixedValue
            ? {
                ...prior,
                calculator: { ref, config: { value: previous.fixedValue } },
                touched: true,
              }
            : prior
          : {
              language: 'v2',
              original: null,
              calculator: {
                ref,
                config: ref === 'fixed@1' ? { value: previous.fixedValue } : {},
              },
              recognitions: {},
              bindings: {},
              touched: true,
              configured: ref === 'fixed@1',
            },
    }))
  }
  /**
   * The arithmetic chosen and configured in one act.
   *
   * The legacy language keeps its own amount for as long as the method is
   * the fixed one; anything else moves the question into the versioned
   * language. The method selector can restore an earlier unsaved draft;
   * a stored versioned composition always stays versioned. A different
   * reference clears facts and bindings that answered the old contract.
   */
  const onCalculatorApply = (next: { ref: string; config: unknown }) =>
    setDraft((previous) => {
      if (previous.scoring.language === 'unsupported') return previous
      const amount = String((next.config as { value?: unknown } | null)?.value ?? '')
      if (previous.scoring.language === 'v1') {
        if (next.ref === 'fixed@1') return { ...previous, fixedValue: amount }
        return {
          ...previous,
          scoring: {
            language: 'v2',
            original: null,
            calculator: next,
            recognitions: {},
            bindings: {},
            touched: true,
            configured: true,
          },
        }
      }
      const rebound = next.ref !== previous.scoring.calculator.ref
      return {
        ...previous,
        ...(next.ref === 'fixed@1' ? { fixedValue: amount } : {}),
        scoring: {
          ...previous.scoring,
          calculator: next,
          ...(rebound ? { recognitions: {}, bindings: {} } : {}),
          touched: true,
          configured: true,
        },
      }
    })

  // asked a beat after the typing stops: the form only decides which
  // fields may feed a parameter, and re-asking on every letter rebuilt the
  // parameter list under the hand that was typing
  const formConfigNow = configOf(draft, item, null, locale).formConfig
  const askedForm = useSettled(JSON.stringify(formConfigNow), 500)
  const contractQuery = useQuery({
    queryKey: [
      'assessment',
      'scoring-preview',
      batchId,
      item?.id ?? 'new',
      itemTypeOf(draft, item),
      askedForm,
      chosenCalculator.ref,
      JSON.stringify(chosenCalculator.config),
    ],
    queryFn: () =>
      run(
        api.assessment.previewScoring({
          params: { batchId },
          payload: {
            itemType: itemTypeOf(draft, item),
            formConfig: formConfigNow,
            calculator: chosenCalculator,
            ...(item === null ? {} : { itemId: item.id }),
          },
        }),
      ),
    enabled: draft.scoring.language === 'v2' && draft.scoring.configured,
    placeholderData: keepPreviousData,
  })
  const calculatorConfigured = draft.scoring.language !== 'v2' || draft.scoring.configured
  const contract = calculatorConfigured
    ? ((contractQuery.data as Contract | undefined) ?? null)
    : null
  const contractRefused =
    contractQuery.isError &&
    (contractQuery.error as { _tag?: string } | null)?._tag === 'ASSESSMENT_ITEM_CONFIG_INVALID'
  const contractState: ContractState =
    draft.scoring.language !== 'v2' || !draft.scoring.configured
      ? { kind: 'idle' }
      : contractQuery.isError
        ? { kind: contractRefused ? 'refused' : 'unavailable' }
        : contractQuery.isSuccess
          ? { kind: 'ready' }
          : { kind: 'pending' }

  const local = useMemo(
    () => problemsOf({ draft, options, contract, contractRefused: contractQuery.isError, locale }),
    [draft, options, contract, contractQuery.isError, locale],
  )

  // The server reads the composition as it is typed, a beat after the typing
  // stops: the same reading a save would get, with nothing written. It is
  // what knows whether a narrowing can still be met, whether a linked field
  // can carry its determination, whether a fixed value fits its parameter.
  const configNow = configOf(draft, item, contract, locale)
  const checkKey = JSON.stringify([itemTypeOf(draft, item), draft.scoreGroupId, configNow])
  const askedCheck = useSettled(checkKey, 600)
  const checkQuery = useQuery({
    queryKey: ['assessment', 'item-check', batchId, item?.id ?? 'new', askedCheck],
    queryFn: () =>
      run(
        api.assessment.checkItem({
          params: { batchId },
          payload: {
            itemType: itemTypeOf(draft, item),
            scoreGroupId: draft.scoreGroupId,
            config: configNow,
            ...(item === null ? {} : { itemId: item.id }),
          },
        }),
      ),
    enabled:
      draft.scoreGroupId !== '' &&
      draft.scoring.language !== 'unsupported' &&
      calculatorConfigured &&
      contractState.kind !== 'pending',
    placeholderData: keepPreviousData,
    retry: false,
  })
  // what stands under the question does not depend on what is being typed,
  // so the last answer is good until a newer one replaces it
  const standing =
    (checkQuery.data as { standing?: readonly Standing[] } | undefined)?.standing ?? NO_STANDING
  const serverIssues = ((): readonly Issue[] => {
    if (!calculatorConfigured) return []
    const checked = (checkQuery.data as { issues: readonly Issue[] } | undefined)?.issues
    const fresh = checkQuery.isSuccess && !checkQuery.isPlaceholderData && askedCheck === checkKey
    if (refusal !== null && refusal.at === checkKey) {
      // nothing has changed since the save was refused, so the save's word
      // stands; a reading taken since adds the handles a save cannot name
      const since = fresh && checkQuery.dataUpdatedAt >= refusal.when ? (checked ?? []) : []
      const said = new Set(since.map((one) => `${one.path}\n${one.reason}`))
      return [...since, ...refusal.issues.filter((one) => !said.has(`${one.path}\n${one.reason}`))]
    }
    // the newest word on exactly what is on screen
    if (fresh) return checked ?? []
    // the reading cannot be had: what was said of another composition is dropped
    if (checkQuery.isError) return []
    // a newer answer is on its way; until it lands, what was last said stands
    return checked ?? refusal?.issues ?? []
  })()
  const server = useMemo(
    () => problemsFromIssues({ draft, contract, locale, issues: serverIssues }),
    // the issues are compared by what they say, not by which array holds them
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, contract, locale, JSON.stringify(serverIssues)],
  )
  const coverageRequests = coverageRequestsOf(batchId, draft.stages)
  const coverage = useQueries({
    queries: coverageRequests.map(({ input }) => ({
      ...query.assessment.reviewCoverage.queryOptions(input),
      refetchInterval: 60_000,
    })),
  })
  const staffingProblems = draft.stages.flatMap((stage): EditorProblem[] => {
    const key = coverageKeyOf(stage)
    const answer =
      key === null ? undefined : coverage[coverageRequests.findIndex((one) => one.key === key)]
    const count = (answer?.data?.nodes ?? []).filter((node) => node.reviewers === 0).length
    return count === 0
      ? []
      : [
          {
            area: 'rules',
            block: stage.chain === 'normal' ? 'review' : 'escalation',
            code: 'stage-uncovered',
            entity: { kind: 'stage', key: stage.key },
            subject: stage.label,
            tone: 'pending',
            values: { count },
          },
        ]
  })
  const policyProblems = useMemo((): readonly EditorProblem[] => {
    if (item !== null || externalSeed === undefined) return []
    return (externalSeed.policyQuestions ?? []).flatMap((question): EditorProblem[] => {
      if (!question.expressible) {
        return [
          {
            area: 'basics',
            block: 'policy',
            code: 'policy-decision-unsupported',
            subject: question.topic,
            tone: 'error',
          },
        ]
      }
      if (activePolicyDecisions[question.id] === undefined) {
        return [
          {
            area: 'basics',
            block: 'policy',
            code: 'policy-decision-required',
            subject: question.topic,
            tone: 'pending',
          },
        ]
      }
      return []
    })
  }, [item, externalSeed, activePolicyDecisions])
  const problems = mergedProblems(
    mergedProblems(mergedProblems(local, server.placed), staffingProblems),
    policyProblems,
  )
  const wrong = problems.some((one) => one.tone === 'error')
  const effectiveRefused: Refused | null =
    refused ??
    (externalSessionConflict != null
      ? {
          kind: 'external-conflict',
          words: externalSessionConflict.message,
          existingItemId: externalSessionConflict.existingItemId ?? null,
          existingItemOpenable: externalSessionConflict.existingItemOpenable === true,
        }
      : null)
  const candidateInvalidated =
    item === null &&
    externalSeed !== undefined &&
    (effectiveRefused?.kind === 'external-conflict' || externalSessionConflict != null)
  const toneOf = (one: EditorArea): 'ok' | 'pending' | 'error' => {
    const here = problems.filter((candidate) => candidate.area === one)
    return here.some((candidate) => candidate.tone === 'error')
      ? 'error'
      : here.length > 0
        ? 'pending'
        : 'ok'
  }
  // a refused save is over once everything it was refused for is corrected
  useEffect(() => {
    if (failed && problems.length === 0) setFailed(false)
  }, [failed, problems.length])

  // ---- dirtiness and the reason a live change needs -----------------------
  const wasSaid = useMemo(
    () => (item === null ? null : stated(draftOf(item, groups, options), item, contract, locale)),
    [item, groups, options, contract, locale],
  )
  const dirty = wasSaid !== null && stated(draft, item, contract, locale) !== wasSaid
  // a new question as it first opened, so leaving it can tell written from
  // blank; one resumed from earlier is measured against a fresh page
  const [opening] = useState<Draft>(() => {
    if (held === undefined) return draft
    const seeded = draftOf(null, groups, options)
    return defaultGroupId === undefined ? seeded : { ...seeded, scoreGroupId: defaultGroupId }
  })
  const composedHere =
    item === null &&
    (stated(draft, null, contract, locale) !== stated(opening, null, contract, locale) ||
      Object.keys(activePolicyDecisions).length > 0)
  const externalDirty = item === null && externalSeed !== undefined && composedHere
  useEffect(() => {
    onDirty?.(dirty || externalDirty)
  }, [dirty, externalDirty, onDirty])
  const [leaving, setLeaving] = useState(false)
  const leave = () => {
    if (dirty || composedHere) setLeaving(true)
    else onCancel()
  }
  const scoringMoved =
    item?.currentRevision !== null &&
    item?.currentRevision !== undefined &&
    JSON.stringify(configOf(draft, item, contract, locale).scoringConfig) !==
      JSON.stringify(item.currentRevision.scoringConfig)
  const placementMoved =
    item !== null && draft.scoreGroupId !== (origin?.scoreGroupId ?? item.scoreGroupId)
  const needsReason =
    item !== null &&
    item.status === 'active' &&
    batchStatus === 'active' &&
    (scoringMoved || placementMoved)

  // ---- fields -------------------------------------------------------------
  const patchField = (key: string, next: FieldDraft) =>
    setDraft((previous) => ({
      ...previous,
      fields: previous.fields.map((field) => (field.key === key ? next : field)),
    }))
  /** a different type is a different field: nothing filed carries over */
  const retypeField = (key: string, type: FieldType) => {
    const minted = nextKey()
    setDraft((previous) => ({
      ...previous,
      fields: previous.fields.map((field) =>
        field.key === key
          ? {
              ...blankField(type, minted),
              label: field.label,
              description: field.description,
              required: field.required,
            }
          : field,
      ),
    }))
    setSheet((open) =>
      open?.kind === 'field' && open.key === key ? { kind: 'field', key: minted } : open,
    )
  }
  const storedOptionIds = useMemo(() => {
    const ids = new Set<string>()
    if (item?.status !== 'active') return ids
    const fields = (item.currentRevision?.formConfig as { fields?: unknown } | null)?.fields
    if (!Array.isArray(fields)) return ids
    for (const field of fields as { options?: { id?: string; value?: string }[] }[]) {
      for (const option of field.options ?? []) ids.add(String(option.id ?? option.value ?? ''))
    }
    return ids
  }, [item])

  // ---- determinations and their filing side -------------------------------
  const recognitionOf = (handle: string): RecognitionDraft | undefined =>
    draft.scoring.language === 'v2' ? draft.scoring.recognitions[handle] : undefined
  const parameterOf = (handle: string): { parameter: string; schema: AtomicSchema } | undefined => {
    if (draft.scoring.language !== 'v2') return undefined
    const parameter = Object.entries(draft.scoring.bindings).find(
      ([, binding]) => binding.kind === 'recognition' && binding.handle === handle,
    )?.[0]
    const schema = parameter === undefined ? undefined : parameterSchemaOf(contract, parameter)
    return parameter === undefined || schema === undefined ? undefined : { parameter, schema }
  }
  const patchRecognition = (handle: string, next: Partial<RecognitionDraft>) =>
    patchScoring((scoring) => {
      const current = scoring.recognitions[handle]
      if (current === undefined) return {}
      const merged = { ...current, ...next }
      const seat = parameterOf(handle)
      // the words follow the narrowing wherever it lives
      const refinement =
        next.description !== undefined && seat !== undefined
          ? describedRefinement(seat.schema, merged.refinement, merged.description)
          : merged.refinement
      return { recognitions: { ...scoring.recognitions, [handle]: { ...merged, refinement } } }
    })
  const setRefinement = (handle: string, refinement: AtomicSchema | null) =>
    patchScoring((scoring) => {
      const current = scoring.recognitions[handle]
      return current === undefined
        ? {}
        : { recognitions: { ...scoring.recognitions, [handle]: { ...current, refinement } } }
    })

  /** the shape a linked field would keep if it stood alone */
  const standaloneField = (
    field: FieldDraft,
    recognition: RecognitionDraft,
    parameter: AtomicSchema,
  ): FieldDraft => {
    const admitted = admittedSchemaOf(recognition, parameter)
    // its own name and hint stay: a linked field was never called by the
    // determination's name, so there is nothing to give back
    return {
      ...fieldFromSchema(
        admitted,
        field,
        locale,
        (value) => field.options.find((one) => one.value === value)?.id,
      ),
      label: field.label.trim() === '' ? recognition.label : field.label,
      description: field.description.trim() === '' ? recognition.description : field.description,
    }
  }
  const linkNewField = (handle: string) => {
    const recognition = recognitionOf(handle)
    const seat = parameterOf(handle)
    if (recognition === undefined || seat === undefined) return
    const admitted = admittedSchemaOf(recognition, seat.schema)
    const key = nextKey()
    const field: FieldDraft = {
      ...fieldFromSchema(admitted, blankField(fieldTypeOf(kindOf(admitted)), key), locale),
      label: recognition.label,
      description: recognition.description,
      required: true,
    }
    setDraft((previous) => ({ ...previous, fields: [...previous.fields, field] }))
    patchRecognition(handle, { fieldId: field.id })
  }
  const linkField = (handle: string, fieldId: string) => {
    patchRecognition(handle, { fieldId })
    if (draft.mode === 'direct') {
      setDraft((previous) => ({
        ...previous,
        fields: previous.fields.map((one) =>
          one.id === fieldId ? { ...one, required: true } : one,
        ),
      }))
    }
  }
  const linkExisting = (handle: string, fieldId: string, verdict: LinkVerdict) => {
    const field = draft.fields.find((one) => one.id === fieldId)
    if (field === undefined) return
    if (verdict.kind === 'fits') {
      linkField(handle, fieldId)
      return
    }
    if (field.type === 'choice') setAsk({ kind: 'mapping', handle, fieldId })
    else setAsk({ kind: 'adjust', handle, fieldId })
  }
  const applyMapping = (
    handle: string,
    fieldId: string,
    mapping: Readonly<Record<string, string>>,
  ) => {
    const recognition = recognitionOf(handle)
    const seat = parameterOf(handle)
    if (recognition === undefined || seat === undefined) return
    const admitted = admittedSchemaOf(recognition, seat.schema) as ChoiceSchema
    setDraft((previous) => ({
      ...previous,
      fields: previous.fields.map((field) => {
        if (field.id !== fieldId) return field
        // each admitted value keeps the identity of the option that stood for it
        const options = admitted.enum.map((value) => {
          const stood = Object.entries(mapping).find(([, mapped]) => mapped === value)?.[0]
          const before = field.options.find((one) => one.id === stood)
          return {
            id: before?.id ?? nextOptionKey(),
            value,
            label: admitted['x-qualy-enumLabels']?.[value] ?? value,
            enabled: true,
          }
        })
        return { ...field, options }
      }),
    }))
    linkField(handle, fieldId)
    setAsk(null)
  }
  const unlink = (handle: string) => {
    const recognition = recognitionOf(handle)
    const seat = parameterOf(handle)
    if (recognition === undefined || seat === undefined) return
    setDraft((previous) => ({
      ...previous,
      fields: previous.fields.map((field) =>
        field.id === recognition.fieldId ? standaloneField(field, recognition, seat.schema) : field,
      ),
    }))
    patchRecognition(handle, { fieldId: null })
  }
  const removeField = (key: string) => {
    setDraft((previous) => ({
      ...previous,
      fields: previous.fields.filter((one) => one.key !== key),
      summaryFieldIds: previous.summaryFieldIds.filter((id) =>
        previous.fields.some((one) => one.key !== key && one.id === id),
      ),
    }))
    setSheet((open) => (open?.kind === 'field' && open.key === key ? null : open))
  }
  const disableOption = (key: string, optionId: string) =>
    setDraft((previous) => ({
      ...previous,
      fields: previous.fields.map((field) =>
        field.key === key
          ? {
              ...field,
              options: field.options.map((one) =>
                one.id === optionId ? { ...one, enabled: false } : one,
              ),
            }
          : field,
      ),
    }))

  /** what feeds a parameter, chosen in its row */
  const onSource = (parameter: string, source: 'recognition' | 'constant' | 'filed') => {
    if (draft.scoring.language !== 'v2') return
    const binding = draft.scoring.bindings[parameter]
    if (source === 'constant') {
      if (binding?.kind === 'constant') return
      const handle = binding?.kind === 'recognition' ? binding.handle : null
      const recognition = handle === null ? undefined : recognitionOf(handle)
      const seat = handle === null ? undefined : parameterOf(handle)
      // the filing side stays on the form as a field of its own
      if (recognition !== undefined && seat !== undefined && recognition.fieldId !== null) {
        setDraft((previous) => ({
          ...previous,
          fields: previous.fields.map((field) =>
            field.id === recognition.fieldId
              ? standaloneField(field, recognition, seat.schema)
              : field,
          ),
        }))
      }
      patchScoring((scoring) => {
        const recognitions = { ...scoring.recognitions }
        if (handle !== null) delete recognitions[handle]
        return {
          recognitions,
          bindings: { ...scoring.bindings, [parameter]: { kind: 'constant', value: undefined } },
        }
      })
      return
    }
    if (binding?.kind === 'recognition') return
    const handle = handleFor(parameter)
    patchScoring((scoring) => ({
      recognitions: {
        ...scoring.recognitions,
        [handle]: freshRecognition(contract, parameter, locale),
      },
      bindings: { ...scoring.bindings, [parameter]: { kind: 'recognition', handle } },
    }))
    if (source === 'filed') {
      // under direct handling the form IS the determination's source, so
      // the field is minted with it; the state update above has not landed
      // yet, so the field is shaped from the same contract directly
      const schema = parameterSchemaOf(contract, parameter)
      if (schema === undefined) return
      const key = nextKey()
      const fresh = freshRecognition(contract, parameter, locale)
      const field: FieldDraft = {
        ...fieldFromSchema(schema, blankField(fieldTypeOf(kindOf(schema)), key), locale),
        label: fresh.label,
        description: fresh.description,
        required: true,
      }
      setDraft((previous) => ({ ...previous, fields: [...previous.fields, field] }))
      patchScoring((scoring) => {
        const current = scoring.recognitions[handle]
        return current === undefined
          ? {}
          : {
              recognitions: {
                ...scoring.recognitions,
                [handle]: { ...current, fieldId: field.id },
              },
            }
      })
    }
  }
  const onConstant = (parameter: string, value: ValueDraft) =>
    patchScoring((scoring) => {
      const binding = scoring.bindings[parameter]
      return binding?.kind === 'constant'
        ? { bindings: { ...scoring.bindings, [parameter]: { ...binding, draft: value } } }
        : {}
    })

  // ---- the handling, and the migrations a change of it asks first ---------
  const setMode = (next: Mode) => {
    if (next === draft.mode) return
    if (next === 'automatic') {
      const determined = recognitionRows(draft, contract).map((row) => row.parameter)
      if (determined.length > 0) {
        setAsk({ kind: 'to-automatic', parameters: determined })
        return
      }
      patch({ mode: 'automatic' })
      return
    }
    const doors = draft.participant || draft.administrative ? {} : { participant: true }
    if (next === 'direct') {
      const unlinked = recognitionRows(draft, contract).filter(
        (row) => row.recognition.fieldId === null,
      )
      if (unlinked.length > 0) {
        setAsk({ kind: 'to-direct', handles: unlinked.map((row) => row.handle) })
        return
      }
      const linkedIds = new Set(
        recognitionRows(draft, contract).map((row) => row.recognition.fieldId),
      )
      setDraft((previous) => ({
        ...previous,
        ...doors,
        mode: 'direct',
        fields: previous.fields.map((field) =>
          linkedIds.has(field.id) ? { ...field, required: true } : field,
        ),
      }))
      return
    }
    patch({ ...doors, mode: next })
  }

  // ---- review steps -------------------------------------------------------
  /** a new step is composed in its panel; the chain does not hold it yet */
  const addStage = (chain: 'normal' | 'escalation', at?: number) => {
    const stage = blankStage(options, chain)
    setSheet({
      kind: 'stage',
      key: stage.key,
      fresh: stage,
      at: at ?? stagesOn(draft, chain).length,
    })
  }
  /** a whole step, put at the place chosen for it in its own route */
  const applyStage = (next: StageDraft, at: number) =>
    setDraft((previous) => ({ ...previous, stages: withStageAt(previous.stages, next, at) }))
  /**
   * The chain's own card for a step just added, once the panel has let go.
   * The panel hands the focus back to whatever opened it - here the place
   * the step was inserted at, which the step now fills.
   */
  const focusStepSoon = (key: string) =>
    window.setTimeout(() => {
      document.querySelector<HTMLElement>(`[data-stage-key="${CSS.escape(key)}"]`)?.focus()
    }, 260)
  const removeStage = (key: string) =>
    setDraft((previous) => ({
      ...previous,
      stages: previous.stages.filter((one) => one.key !== key),
    }))

  // ---- going to what is unfinished ---------------------------------------
  const jumpTo = (target: EditorProblem) => {
    if (target.block === 'policy') {
      requestAnimationFrame(() => {
        const found = document.querySelector('[data-testid="assist-policy-decisions"]')
        found?.scrollIntoView({ block: 'center', behavior: 'smooth' })
        const control = found?.querySelector<HTMLElement>('button, input, [role="combobox"]')
        control?.focus({ preventScroll: true })
      })
      return
    }
    setPanelParam(target.area)
    const entity = target.entity
    if (entity?.kind === 'recognition') setSheet({ kind: 'recognition', handle: entity.handle })
    else if (entity?.kind === 'field') setSheet({ kind: 'field', key: entity.key })
    else if (entity?.kind === 'stage') setSheet({ kind: 'stage', key: entity.key })
    if (entity !== undefined && entity.kind !== 'parameter') return
    const seat =
      entity !== undefined
        ? `[data-parameter-row="${CSS.escape(entity.parameter)}"]`
        : target.block === undefined
          ? null
          : `[data-block="${target.block}"]`
    if (seat === null) return
    // the tab has to be on screen before anything in it can be found
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const found = document.querySelector(seat)
        found?.scrollIntoView({ block: 'center', behavior: 'smooth' })
        const control =
          found?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
          found?.querySelector<HTMLElement>('input, textarea, [role="combobox"]')
        control?.focus({ preventScroll: true })
      }),
    )
  }

  // ---- saving -------------------------------------------------------------
  /** a save made on the way out of the page, which stays where the reader is going */
  const leavingNow = useRef(false)
  /**
   * Where the reader was going when a save on the way out had first to ask
   * something - a reason, what the change does to what stands - and so
   * could not go straight through: once that save does, the reader goes on.
   */
  const leaveAfter = useRef<Path | null>(null)
  /** the move the page was last held on, which is where "save and leave" leaves for */
  const heldFor = useRef<Path | null>(null)
  const navigate = useNavigate()
  const save = useApiMutation({
    mutationFn: ({
      reason,
      effects,
      over,
    }: {
      reason: string | null
      effects?: ChangeEffects
      /** the revision to save over, when somebody else's has been read and is to be replaced */
      over?: string | null
    }) => {
      const config = configOf(draft, item, contract, locale)
      const maxEntries = maxEntriesOf(draft)
      const itemType = itemTypeOf(draft, item)
      if (item === null) {
        return api.assessment.createItem({
          params: { batchId },
          payload: {
            itemType,
            title: draft.title.trim(),
            scoreGroupId: draft.scoreGroupId,
            maxEntries,
            config: config,
          },
        })
      }
      // saving over somebody else's version states the whole composition
      const moved = <K extends keyof Plain>(key: K, now: Plain[K]) =>
        over !== undefined || origin === null || origin[key] !== now
      const title = draft.title.trim()
      return api.assessment.updateItem({
        params: { itemId: item.id },
        payload: {
          ...(moved('title', title) ? { title } : {}),
          ...(moved('scoreGroupId', draft.scoreGroupId)
            ? { scoreGroupId: draft.scoreGroupId }
            : {}),
          ...(moved('maxEntries', maxEntries) ? { maxEntries } : {}),
          ...(itemType === item.itemType ? {} : { itemType }),
          config: config,
          expectedRevisionId: over === undefined ? (item.currentRevision?.id ?? null) : over,
          ...(reason === null ? {} : { reason }),
          ...(effects === undefined ? {} : { effects }),
        },
      })
    },
    onMutate: ({ reason }) => {
      setRefused(null)
      setDismissed(false)
      setDraftReason(reason)
      return { sent: draft }
    },
    onSuccess: (result: { item: ItemDto }, _input, mutated) => {
      // A saved method may remove old determination identities. Only restore
      // alternatives composed since that save, never a stale stored identity.
      calculatorDrafts.current = { itemId: result.item.id, methods: new Map() }
      toast.success(m.items_saved())
      setAskingReason(false)
      setImpact(null)
      setRefusal(null)
      setFailed(false)
      if (item !== null) {
        // The composition becomes what was saved, in the server's own words:
        // determinations it minted ids for, values it normalised. Left as
        // written, the next save would mint those determinations afresh and
        // the pane would go on calling a saved question unsaved. What was
        // typed while the save was out stays as typed - but the ids it
        // minted are taken on even then, or the next save would replace
        // the determinations it just created with new ones.
        const saved = result.item
        setAnswered(saved)
        setOrigin(plainOf(saved))
        setDraft((current) =>
          current === mutated.sent
            ? draftOf(saved, groups, options)
            : withMintedIds(current, mutated.sent, saved.currentRevision?.scoringConfig),
        )
        setSheet(null)
      }
      // saved on the way out of the page: opening the question again would
      // move the address back to this page under the reader who is leaving
      const going = leaveAfter.current
      leaveAfter.current = null
      if (going !== null) {
        void onReload?.()
        bypass(() => void navigate(going))
      } else if (leavingNow.current) void onReload?.()
      else onSaved(result.item.id)
    },
    onError: (error) => {
      let failure: string
      switch (error._tag) {
        case 'ASSESSMENT_BATCH_NOT_FOUND':
          failure = m.error_batchNotFound()
          break
        case 'ASSESSMENT_BATCH_READ_ONLY':
          failure = m.error_batchReadOnly()
          break
        case 'ASSESSMENT_ITEM_CHANGE_DECISION_REQUIRED':
          failure = m.error_itemChangeDecisionRequired()
          break
        case 'ASSESSMENT_ITEM_CONFIG_INVALID':
          failure = m.error_itemConfigInvalid()
          break
        case 'ASSESSMENT_ITEM_NOT_FOUND':
          failure = m.error_itemNotFound()
          break
        case 'ASSESSMENT_ITEM_SCORING_INCOMPATIBLE':
          failure = m.error_itemScoringIncompatible(
            ((data: typeof error) => {
              const refused = data.approved.refused + (data.derived?.refused === true ? 1 : 0)
              const executionFailed =
                data.approved.executionFailed + (data.derived?.executionFailed === true ? 1 : 0)
              return {
                // a question nobody files has no determinations in force: what
                // failed is its own rule, tried as it is published or restored
                case: data.derived !== null && data.approved.total === 0 ? 'derived' : 'standing',
                affected: refused + executionFailed,
                refused,
                executionFailed,
              }
            })(error),
          )
          break
        case 'ASSESSMENT_SCORING_UNAVAILABLE':
          failure = m.error_scoringUnavailable()
          break
        default:
          assertNever(error)
      }
      const said = error as { _tag?: string; issues?: readonly Issue[] } & ChangeImpact
      // Asked for a reason or for what the change does, the save on the way
      // out is still going; refused outright, the reader stays to read why.
      const stillAsking =
        said?._tag === 'ASSESSMENT_ITEM_CHANGE_DECISION_REQUIRED' ||
        (said?._tag === 'ASSESSMENT_ITEM_CONFIG_INVALID' &&
          (said.issues ?? []).some((one) => one.reason === 'reason-required'))
      if (!stillAsking) leaveAfter.current = null
      if (said?._tag === 'ASSESSMENT_ITEM_CHANGE_DECISION_REQUIRED') {
        setAskingReason(false)
        setImpact({
          impactToken: said.impactToken,
          form: said.form,
          review: said.review,
          scoring: said.scoring,
        })
        return
      }
      setImpact(null)
      if (said?._tag !== 'ASSESSMENT_ITEM_CONFIG_INVALID') {
        setAskingReason(false)
        setRefused(
          said?._tag === 'ASSESSMENT_BATCH_READ_ONLY'
            ? { kind: 'read-only' }
            : said?._tag === 'ACCESS_DENIED'
              ? { kind: 'denied' }
              : said?._tag === 'ASSESSMENT_ITEM_NOT_FOUND'
                ? { kind: 'gone' }
                : said?._tag === 'ASSESSMENT_SCORING_UNAVAILABLE'
                  ? { kind: 'scoring' }
                  : {
                      kind:
                        said?._tag === 'ASSESSMENT_ITEM_SCORING_INCOMPATIBLE'
                          ? 'incompatible'
                          : 'other',
                      words: failure,
                    },
        )
        return
      }
      const issues = said.issues ?? []
      // a live change with no reason given is asked for one, not told off
      if (issues.some((one) => one.reason === 'reason-required')) {
        setAskingReason(true)
        return
      }
      setAskingReason(false)
      if (issues.some((one) => one.reason === 'item-revision-conflict')) {
        setRefused({ kind: 'conflict' })
        return
      }
      if (issues.some((one) => one.reason === 'item-voided')) {
        setRefused({ kind: 'voided' })
        return
      }
      if (issues.some((one) => one.reason === 'too-many-items')) {
        setRefused({ kind: 'full' })
        return
      }
      const read = problemsFromIssues({ draft, contract, locale, issues })
      if (read.placed.length > 0) {
        setRefusal({ at: checkKey, when: Date.now(), issues })
        setFailed(true)
        // the live reading names a new determination by the handle this
        // screen holds it under; a save names it by an id nobody here has
        void checkQuery.refetch()
        const first = read.placed[0]
        if (first !== undefined) setPanelParam(first.area)
      }
      if (read.loose.length > 0) {
        setRefused({
          kind: 'loose',
          reasons: read.loose.map((one) => `${one.path}: ${one.reason}`),
        })
      }
    },
  })
  const isSaving = save.isPending || savingExternal

  const runExternalSave = async (): Promise<boolean> => {
    if (externalSeed === undefined || candidateInvalidated) return false
    setSavingExternal(true)
    setRefused(null)
    setDismissed(false)
    try {
      const config = configOf(draft, null, contract, locale)
      const maxEntries = maxEntriesOf(draft)
      const itemType = itemTypeOf(draft, null)
      const outcome = await externalSeed.saveDraft({
        itemType,
        title: draft.title.trim(),
        scoreGroupId: draft.scoreGroupId,
        maxEntries,
        config,
        policyDecisions: Object.values(activePolicyDecisions),
      })
      if (outcome.ok) {
        calculatorDrafts.current = { itemId: outcome.itemId, methods: new Map() }
        toast.success(m.items_saved())
        setRefusal(null)
        setFailed(false)
        onDirty?.(false)
        const going = leaveAfter.current
        leaveAfter.current = null
        if (going !== null) {
          void onReload?.()
          bypass(() => void navigate(going))
        } else if (leavingNow.current) {
          void onReload?.()
        } else {
          onSaved(outcome.itemId)
        }
        return true
      }
      leaveAfter.current = null
      if (outcome.kind === 'config-invalid') {
        const read = problemsFromIssues({ draft, contract, locale, issues: outcome.issues })
        if (read.placed.length > 0) {
          setRefusal({ at: checkKey, when: Date.now(), issues: outcome.issues })
          setFailed(true)
          void checkQuery.refetch()
          const first = read.placed[0]
          if (first !== undefined) setPanelParam(first.area)
        }
        if (read.loose.length > 0) {
          setRefused({
            kind: 'loose',
            reasons: read.loose.map((one) => `${one.path}: ${one.reason}`),
          })
        }
        return false
      }
      if (outcome.kind === 'conflict') {
        setRefused({
          kind: 'external-conflict',
          words: outcome.message,
          existingItemId: outcome.existingItemId ?? null,
          existingItemOpenable: outcome.existingItemOpenable === true,
        })
        return false
      }
      setRefused({ kind: 'other', words: outcome.message })
      return false
    } catch (error) {
      leaveAfter.current = null
      setRefused({ kind: 'other', words: formatError(error) })
      return false
    } finally {
      setSavingExternal(false)
    }
  }

  const onSave = () => {
    if (candidateInvalidated) return
    setAttempted(true)
    const first = problems[0]
    if (first !== undefined) {
      jumpTo(first)
      return
    }
    setRefused(null)
    if (item === null && externalSeed !== undefined) {
      void runExternalSave()
      return
    }
    if (needsReason) setAskingReason(true)
    else save.mutate({ reason: null })
  }

  // Leaving the page - another page of the round, the rail, the browser's
  // back to somewhere else - with changes here asks first, with a way to
  // save on the way out; a reload or a closed tab asks in the browser's own
  // words. Moving between questions is a move inside this page, which the
  // page holds itself. A save that cannot go through - something left
  // unfinished, somebody else's version - stays, and says why here. One that
  // needs a reason first asks for it here, and once the reason is given and
  // the save goes through, the reader is taken on to where they were going:
  // the button said "save and leave".
  const { bypass } = useLeaveGuard({
    when: dirty || composedHere,
    blocks: (from, to) => {
      const leaves = from.pathname !== to.pathname
      if (leaves) heldFor.current = to
      return leaves
    },
    onSave: async () => {
      if (candidateInvalidated) return false
      setAttempted(true)
      const first = problems[0]
      if (first !== undefined) {
        jumpTo(first)
        return false
      }
      setRefused(null)
      if (needsReason) {
        leaveAfter.current = heldFor.current
        setAskingReason(true)
        return false
      }
      leavingNow.current = true
      try {
        if (item === null && externalSeed !== undefined) {
          return await runExternalSave()
        }
        await save.mutateAsync({ reason: null })
        return true
      } catch {
        return false
      } finally {
        leavingNow.current = false
      }
    },
  })

  /** the question as the server holds it now, read past every cache */
  const readAgain = async (): Promise<ItemDto | null> => {
    if (item === null) return null
    const listed = (await run(api.assessment.listItems({ params: { batchId } }))) as {
      items: readonly ItemDto[]
    }
    return listed.items.find((one) => one.id === item.id) ?? null
  }
  /** drop what was composed here and take what the server holds */
  const reload = async () => {
    setReloading(true)
    try {
      const fresh = await readAgain()
      if (fresh === null) {
        setRefused({ kind: 'gone' })
        return
      }
      calculatorDrafts.current = { itemId: fresh.id, methods: new Map() }
      setDraft(draftOf(fresh, groups, options))
      setOrigin(plainOf(fresh))
      setRefused(null)
      setRefusal(null)
      setFailed(false)
      setAttempted(false)
      await onReload?.()
    } catch (error) {
      setRefused({ kind: 'other', words: formatError(error) })
    } finally {
      setReloading(false)
    }
  }
  /** keep what was composed here, over what somebody else has saved meanwhile */
  const overwrite = async () => {
    setReloading(true)
    try {
      const fresh = await readAgain()
      if (fresh === null) {
        setRefused({ kind: 'gone' })
        return
      }
      save.mutate({ reason: draftReason, over: fresh.currentRevision?.id ?? null })
    } catch (error) {
      setRefused({ kind: 'other', words: formatError(error) })
    } finally {
      setReloading(false)
    }
  }
  const retry = () => {
    if (item === null && externalSeed !== undefined) {
      void runExternalSave()
      return
    }
    save.mutate({ reason: draftReason })
  }

  // ---- what the band says --------------------------------------------------
  const revision = item?.currentRevision ?? null
  const heading = draft.title.trim() === '' ? m.items_untitled() : draft.title
  const modeChip = (
    draft.mode === 'automatic'
      ? m.items_modeAutomatic
      : draft.mode === 'direct'
        ? m.items_modeDirect
        : m.items_modeReview
  )()
  const savedWhen = ((): string | null => {
    if (revision === null) return null
    const at = new Date(revision.createdAt)
    const time = formatDateTime(at, locale, 'clock-local', zone)
    return dayKeyOf(at.getTime(), zone) === dayKeyOf(Date.now(), zone)
      ? m.items_todayAt({ time })
      : formatDateTime(at, locale, 'month-day-time', zone)
  })()
  const versionWords =
    revision === null ? m.items_versionNew() : m.items_versionNo({ no: revision.revisionNo })
  const savedWords = dirty || savedWhen === null ? null : m.items_savedAt({ when: savedWhen })
  // everything else on the path's line, so the path is measured afresh when it changes
  const metaWords = [versionWords, dirty ? m.items_unsaved() : (savedWords ?? '')].join('\n')
  const recognitionHandles = recognitionRows(draft, contract).map((row) => row.handle)
  const methodLabel = calculators.find((one) => one.ref === chosenCalculator.ref)?.label ?? null
  const automaticLocked = item !== null && item.status !== 'draft'

  const askWords = (asked: Ask) => {
    switch (asked.kind) {
      case 'unlink': {
        const name = recognitionOf(asked.handle)?.label ?? ''
        return {
          title: m.items_unlinkTitle(),
          body: m.items_unlinkHint({ field: name }),
          confirm: m.items_unlink(),
        }
      }
      case 'delete-field': {
        const field = draft.fields.find((one) => one.key === asked.key)
        return {
          title: m.items_deleteFieldTitle({ name: field?.label ?? '' }),
          body: m.items_deleteFieldHint(),
          confirm: m.items_delete(),
          tone: 'destructive' as const,
        }
      }
      case 'delete-blocked': {
        const name = recognitionOf(asked.handle)?.label ?? ''
        return {
          title: m.items_deleteBlockedTitle({ name }),
          body: m.items_deleteBlockedHint({ recognition: name }),
          confirm: m.items_goToRecognition(),
        }
      }
      case 'disable-option': {
        const field = draft.fields.find((one) => one.key === asked.key)
        const option = field?.options.find((one) => one.id === asked.optionId)
        return {
          title: m.items_disableOptionTitle({ name: option?.label ?? '' }),
          body: m.items_disableOptionHint(),
          confirm: m.items_disable(),
        }
      }
      case 'to-direct':
        return {
          title: m.items_toDirectTitle(),
          body: m.items_toDirectHint({
            count: asked.handles.length,
            names: listJoin(asked.handles.map((handle) => recognitionOf(handle)?.label ?? '')),
          }),
          confirm: m.items_toDirectConfirm(),
        }
      case 'to-automatic':
        return {
          title: m.items_toAutomaticTitle(),
          body: m.items_toAutomaticHint({
            count: asked.parameters.length,
            names: listJoin(
              asked.parameters.map((parameter) => parameterTitle(contract, parameter, locale)),
            ),
          }),
          confirm: m.items_goToScoring(),
        }
      case 'adjust': {
        const recognition = recognitionOf(asked.handle)
        const seat = parameterOf(asked.handle)
        const field = draft.fields.find((one) => one.id === asked.fieldId)
        const admitted =
          recognition === undefined || seat === undefined
            ? null
            : admittedSchemaOf(recognition, seat.schema)
        return {
          title: m.items_adjustTitle(),
          body: m.items_adjustHint({
            field: field?.label ?? '',
            current: field === undefined ? '' : fieldWords(field),
            next: admitted === null ? '' : boundsWords(admitted, locale, listJoin),
          }),
          confirm: m.items_linkAdjustAction(),
        }
      }
      case 'mapping':
        return null
    }
  }
  const fieldWords = (field: FieldDraft) => {
    const schema = fieldSchemaOf(field)
    return schema === null ? '' : boundsWords(schema, locale, listJoin)
  }
  const onAskConfirm = (asked: Ask) => {
    switch (asked.kind) {
      case 'unlink':
        unlink(asked.handle)
        break
      case 'delete-field':
        removeField(asked.key)
        break
      case 'delete-blocked':
        setSheet({ kind: 'recognition', handle: asked.handle })
        setPanelParam('scoring')
        break
      case 'disable-option':
        disableOption(asked.key, asked.optionId)
        break
      case 'to-direct': {
        for (const handle of asked.handles) linkNewField(handle)
        const linkedIds = new Set(
          recognitionRows(draft, contract).map((row) => row.recognition.fieldId),
        )
        setDraft((previous) => ({
          ...previous,
          mode: 'direct',
          ...(previous.participant || previous.administrative ? {} : { participant: true }),
          fields: previous.fields.map((field) =>
            linkedIds.has(field.id) ? { ...field, required: true } : field,
          ),
        }))
        break
      }
      case 'to-automatic':
        setPanelParam('scoring')
        break
      case 'adjust':
        linkField(asked.handle, asked.fieldId)
        break
      case 'mapping':
        break
    }
    setAsk(null)
  }

  const navigation = (navigationBeside: boolean) => (
    <div
      {...stylex.props(styles.tabStrip, navigationBeside ? styles.sidebar : styles.horizontalShade)}
      data-testid="item-tabs"
    >
      <div {...stylex.props(styles.tabsSeat, navigationBeside && styles.sidebarTabs)}>
        <Tabs
          value={area}
          onValueChange={(next) => setPanelParam(next)}
          orientation={navigationBeside ? 'vertical' : 'horizontal'}
          variant={navigationBeside ? 'segmented' : 'line'}
          xstyle={styles.tabsRoot}
        >
          <TabsList xstyle={[styles.tabList, navigationBeside && styles.verticalList]}>
            {AREAS.filter((one) => one !== 'rules' || draft.mode !== 'automatic').map((one) => {
              const name = (
                one === 'basics'
                  ? m.items_tabBasics
                  : one === 'scoring'
                    ? draft.mode === 'automatic'
                      ? m.items_tabScoring
                      : m.items_tabForm
                    : m.items_tabRules
              )()
              return (
                <TabsTrigger
                  key={one}
                  value={one}
                  labelXstyle={styles.tabInnerLabel}
                  xstyle={[
                    styles.tab,
                    one === 'basics' && styles.shortTab,
                    navigationBeside && styles.verticalTab,
                    navigationBeside && area === one && styles.verticalSelected,
                  ]}
                  data-area={one}
                  data-pending={toneOf(one) !== 'ok'}
                  data-tone={toneOf(one)}
                >
                  <span
                    {...stylex.props(styles.tabLabel, navigationBeside && styles.verticalLabel)}
                  >
                    <Dot tone={toneOf(one)} />
                    <span {...stylex.props(styles.tabWord)} title={name}>
                      {name}
                    </span>
                  </span>
                </TabsTrigger>
              )
            })}
          </TabsList>
        </Tabs>
      </div>
      {navigationBeside ? (
        problems.length > 0 && (
          <div {...stylex.props(styles.sidebarStatus)}>
            <PendingList problems={problems} failed={failed} onGo={jumpTo} sidebar />
          </div>
        )
      ) : (
        <PendingList problems={problems} failed={failed} onGo={jumpTo} />
      )}
    </div>
  )

  return (
    <div
      {...stylex.props(styles.root)}
      data-testid="item-editor"
      data-mode={draft.mode}
      data-panel={area}
    >
      <BatchBand state="open">
        <div ref={setBand} data-testid="item-band">
          <PageHeader
            variant="banner"
            xstyle={styles.bandHead}
            title={
              <>
                <span
                  {...stylex.props(
                    styles.titleWord,
                    draft.title.trim() === '' && styles.titleUnset,
                  )}
                  title={heading}
                >
                  {heading}
                </span>
                <Tag tall testId="item-standing">
                  {item === null || item.status === 'draft'
                    ? m.items_statusComposing()
                    : item.status === 'voided'
                      ? m.items_statusVoided()
                      : m.items_structureStatusLive()}
                </Tag>
                {/* said, not offered: the handling is changed where its consequences are laid out */}
                <span {...stylex.props(styles.modeSeat)}>
                  <Tag tall outline testId="item-mode">
                    {modeChip}
                  </Tag>
                </span>
              </>
            }
            description={
              <>
                <span {...stylex.props(styles.backSeat)}>
                  <BannerBack label={m.items_back()} onBack={leave}>
                    {m.items_crumbRoot()}
                  </BannerBack>
                </span>
                {/* where the question sits, beside the way back rather than
                    inside it: the button is named for where it goes, and a
                    path inside it was never read out */}
                <QuestionTrail
                  key={trail.join('\n')}
                  groups={trail}
                  room={band}
                  besides={metaWords}
                  after={
                    <span
                      {...stylex.props(styles.meta)}
                      data-testid="item-meta"
                      data-revision={revision?.revisionNo ?? 0}
                      data-standing={item?.status ?? 'new'}
                    >
                      <span aria-hidden {...stylex.props(styles.metaAnchor)} />
                      <span {...stylex.props(styles.metaPart)} data-testid="item-version">
                        <span aria-hidden {...stylex.props(styles.metaRule)} />
                        {versionWords}
                      </span>
                      {savedWords !== null && (
                        <span {...stylex.props(styles.metaPart)} data-testid="item-saved-at">
                          <span aria-hidden {...stylex.props(styles.metaRule)} />
                          {savedWords}
                        </span>
                      )}
                    </span>
                  }
                />
                {dirty && (
                  <span {...stylex.props(styles.metaUnsaved)} data-testid="item-unsaved">
                    <span aria-hidden {...stylex.props(styles.metaRule, styles.wideOnly)} />
                    <span {...stylex.props(styles.metaUnsavedWords)}>
                      <Dot tone="pending" />
                      <span {...stylex.props(styles.metaUnsavedText)}>{m.items_unsaved()}</span>
                    </span>
                  </span>
                )}
              </>
            }
            actions={
              <>
                <Button
                  variant="outline"
                  aria-label={m.items_preview()}
                  onClick={() => setSheet({ kind: 'preview' })}
                >
                  <EyeIcon aria-hidden />
                  <span {...stylex.props(styles.wideOnly)}>{m.items_preview()}</span>
                </Button>
                <Button
                  disabled={isSaving || reloading || wrong || candidateInvalidated}
                  onClick={onSave}
                  data-testid="item-save"
                  data-blocked={wrong || candidateInvalidated}
                >
                  {m.entry_save()}
                </Button>
                {menu !== undefined && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="icon" aria-label={m.items_moreActions()}>
                        <EllipsisVerticalIcon aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      className={stylex.props(styles.menu).className}
                    >
                      {menu}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </>
            }
          />
        </div>
      </BatchBand>

      <PageContainer xstyle={[styles.body, styles.editorInset]}>
        <AtWidth from={1200}>{navigation(true)}</AtWidth>
        <AtWidth below={1200}>{navigation(false)}</AtWidth>
        <div {...stylex.props(styles.panel)} data-testid="item-editor-panel">
          {item === null && externalSeed !== undefined && (
            <UiSlot
              token={itemDraftSourceSlot}
              context={{
                batchId,
                sourceKey: externalSeed.sourceKey,
                phase: 'banner',
                onReady: noop,
                onError: noop,
                onClose: onCancel,
                groups,
                liveDraft: {
                  scoreGroupId: draft.scoreGroupId,
                  maxEntries: draft.maxEntries,
                  folding: draft.folding,
                  topN: draft.topN,
                  participant: draft.participant,
                  administrative: draft.administrative,
                  fixedValue: draft.fixedValue,
                },
                policyDecisions: Object.values(activePolicyDecisions),
                onApplyPolicyDecision: applyPolicyDecision,
                disabled: isSaving || candidateInvalidated,
              }}
            />
          )}
          {item !== null && (
            <UiSlot token={itemOriginSlot} context={{ batchId, itemId: item.id }} />
          )}
          {failed && !dismissed && (
            <FailureList problems={problems} onGo={jumpTo} onDismiss={() => setDismissed(true)} />
          )}
          {effectiveRefused !== null && (
            <FailureNotice
              kind={
                effectiveRefused.kind === 'external-conflict' ? 'conflict' : effectiveRefused.kind
              }
              title={
                effectiveRefused.kind === 'loose'
                  ? m.items_failLooseTitle({ count: effectiveRefused.reasons.length })
                  : effectiveRefused.kind === 'external-conflict'
                    ? m.items_failConflictTitle()
                    : REFUSED_TITLE[effectiveRefused.kind]()
              }
              hint={
                effectiveRefused.kind === 'incompatible' ||
                effectiveRefused.kind === 'other' ||
                effectiveRefused.kind === 'external-conflict'
                  ? effectiveRefused.words
                  : REFUSED_HINT[effectiveRefused.kind]()
              }
              reasons={effectiveRefused.kind === 'loose' ? effectiveRefused.reasons : undefined}
              actions={
                effectiveRefused.kind === 'conflict' ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={reloading || isSaving}
                      onClick={() => void reload()}
                    >
                      {m.items_failReload()}
                    </Button>
                    <Button
                      size="sm"
                      disabled={reloading || isSaving || wrong}
                      onClick={() => void overwrite()}
                    >
                      {m.items_failOverwrite()}
                    </Button>
                  </>
                ) : effectiveRefused.kind === 'external-conflict' ? (
                  effectiveRefused.existingItemOpenable &&
                  effectiveRefused.existingItemId !== null &&
                  onOpenExistingItem !== undefined ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onOpenExistingItem(effectiveRefused.existingItemId!)}
                    >
                      {m.items_openExisting()}
                    </Button>
                  ) : undefined
                ) : effectiveRefused.kind === 'loose' && item !== null ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={reloading}
                    onClick={() => void reload()}
                  >
                    {m.items_failReload()}
                  </Button>
                ) : effectiveRefused.kind === 'scoring' || effectiveRefused.kind === 'other' ? (
                  <Button variant="outline" size="sm" disabled={isSaving || wrong} onClick={retry}>
                    {m.items_failRetry()}
                  </Button>
                ) : undefined
              }
            />
          )}
          {area === 'basics' && (
            <BasicsTab
              draft={draft}
              groups={groups}
              automaticLocked={automaticLocked}
              problems={problems}
              attempted={attempted}
              onPatch={patch}
              onMode={setMode}
            />
          )}
          {area === 'scoring' && (
            <ScoringTab
              draft={draft}
              batchId={batchId}
              itemId={item?.id ?? null}
              contract={contract}
              contractState={contractState}
              calculators={calculators}
              chosenCalculator={chosenCalculator}
              placement={placement}
              problems={problems}
              methodLocked={save.isPending || reloading}
              onCalculatorSelect={onCalculatorSelect}
              onCalculatorApply={onCalculatorApply}
              onSource={onSource}
              onConstant={onConstant}
              onOpenRecognition={(handle) => setSheet({ kind: 'recognition', handle })}
              onOpenField={(key) => setSheet({ kind: 'field', key })}
              onAddField={() => setAdding({ open: true })}
              onReorderFields={(orderedKeys) =>
                setDraft((previous) => ({
                  ...previous,
                  fields: orderedKeys.flatMap((key) => {
                    const found = previous.fields.find((one) => one.key === key)
                    return found === undefined ? [] : [found]
                  }),
                }))
              }
              onSummary={(summaryFieldIds) => patch({ summaryFieldIds })}
            />
          )}
          {area === 'rules' && draft.mode !== 'automatic' && (
            <RulesTab
              draft={draft}
              batchId={batchId}
              options={options}
              placement={placement}
              method={{ ref: chosenCalculator.ref, label: methodLabel }}
              problems={problems}
              copyableItems={copyableItems}
              onCopyRoute={(source) =>
                setDraft((previous) => copyReviewRouteFromItem(previous, source, options))
              }
              onPatch={patch}
              onOpenStage={(key) => setSheet({ kind: 'stage', key })}
              onAddStage={addStage}
            />
          )}
        </div>
      </PageContainer>

      {/* kept mounted while they shut, or they would vanish rather than close */}
      {lingeringSheet?.kind === 'recognition' && (
        <RecognitionSheet
          open={sheet?.kind === 'recognition'}
          draft={draft}
          contract={contract}
          handle={lingeringSheet.handle}
          siblings={recognitionHandles}
          standing={standing}
          onPatch={(next) => patchRecognition(lingeringSheet.handle, next)}
          onRefinement={(next) => setRefinement(lingeringSheet.handle, next)}
          onLinkRequired={(required) => {
            const fieldId = recognitionOf(lingeringSheet.handle)?.fieldId
            setDraft((previous) => ({
              ...previous,
              fields: previous.fields.map((one) =>
                one.id === fieldId ? { ...one, required } : one,
              ),
            }))
          }}
          onUnlink={() => setAsk({ kind: 'unlink', handle: lingeringSheet.handle })}
          onLinkNew={() => linkNewField(lingeringSheet.handle)}
          onLinkExisting={(fieldId, verdict) =>
            linkExisting(lingeringSheet.handle, fieldId, verdict)
          }
          onPage={(handle) => setSheet({ kind: 'recognition', handle })}
          onClose={() => setSheet(null)}
        />
      )}
      {lingeringSheet?.kind === 'field' && (
        <FieldSheet
          open={sheet?.kind === 'field'}
          draft={draft}
          contract={contract}
          fieldKey={lingeringSheet.key}
          materialRange={materialRange}
          storedOptionIds={storedOptionIds}
          standing={standing}
          onChange={(next) => patchField(lingeringSheet.key, next)}
          onRetype={(type) => retypeField(lingeringSheet.key, type)}
          onRecognition={patchRecognition}
          onRefinement={setRefinement}
          onDisableOption={(optionId) =>
            setAsk({ kind: 'disable-option', key: lingeringSheet.key, optionId })
          }
          onDelete={() => {
            const field = draft.fields.find((one) => one.key === lingeringSheet.key)
            const link = field === undefined ? undefined : linkOf(draft, contract, field.id)
            setAsk(
              link === undefined
                ? { kind: 'delete-field', key: lingeringSheet.key }
                : { kind: 'delete-blocked', key: lingeringSheet.key, handle: link.handle },
            )
          }}
          onGoToRecognition={(handle) => setSheet({ kind: 'recognition', handle })}
          onPage={(key) => setSheet({ kind: 'field', key })}
          onClose={() => setSheet(null)}
        />
      )}
      {lingeringSheet?.kind === 'stage' &&
        (() => {
          const composing = lingeringSheet.fresh
          const stage = composing ?? draft.stages.find((one) => one.key === lingeringSheet.key)
          if (stage === undefined) return null
          const route = stagesOn(draft, stage.chain)
          const at =
            composing === undefined ? route.indexOf(stage) : (lingeringSheet.at ?? route.length)
          return (
            <StageSheet
              // the panel edits a copy, and a copy belongs to one step
              key={stage.key}
              open={sheet?.kind === 'stage'}
              batchId={batchId}
              stage={stage}
              fresh={composing !== undefined}
              route={route}
              at={at}
              options={options}
              removable={stage.chain === 'escalation' || route.length > 1}
              onApply={(next, place) => {
                applyStage(next, place)
                setSheet(null)
                if (composing !== undefined) focusStepSoon(next.key)
              }}
              onApplyAndAdd={(next, place) => {
                applyStage(next, place)
                addStage(next.chain, place + 1)
              }}
              onRemove={() => {
                removeStage(stage.key)
                setSheet(null)
              }}
              onClose={() => setSheet(null)}
            />
          )
        })()}
      {lingeringSheet?.kind === 'preview' && (
        <PreviewSheet
          open={sheet?.kind === 'preview'}
          draft={draft}
          onClose={() => setSheet(null)}
        />
      )}

      {askedAdding !== null && (
        <AddFieldDialog
          open={adding !== null}
          materialRange={materialRange}
          onAdd={(field) => {
            setDraft((previous) => ({ ...previous, fields: [...previous.fields, field] }))
            setAdding(null)
          }}
          onClose={() => setAdding(null)}
        />
      )}

      {lingeringAsk !== null &&
        lingeringAsk.kind === 'mapping' &&
        (() => {
          const recognition = recognitionOf(lingeringAsk.handle)
          const seat = parameterOf(lingeringAsk.handle)
          const field = draft.fields.find((one) => one.id === lingeringAsk.fieldId)
          if (recognition === undefined || seat === undefined || field === undefined) return null
          const admitted = admittedSchemaOf(recognition, seat.schema) as ChoiceSchema
          const labels = admitted['x-qualy-enumLabels'] ?? {}
          return (
            <ChoiceMappingDialog
              open={ask?.kind === 'mapping'}
              fieldName={field.label}
              recognitionName={recognition.label}
              fieldOptions={field.options
                .filter((one) => one.enabled)
                .map((one) => ({ id: one.id, label: one.label }))}
              recognitionOptions={admitted.enum.map((value) => ({
                value,
                label: labels[value] ?? value,
              }))}
              onConfirm={(mapping) =>
                applyMapping(lingeringAsk.handle, lingeringAsk.fieldId, mapping)
              }
              onClose={() => setAsk(null)}
            />
          )
        })()}
      {lingeringAsk !== null &&
        lingeringAsk.kind !== 'mapping' &&
        (() => {
          const words = askWords(lingeringAsk)
          if (words === null) return null
          return (
            <ConfirmDialog
              open={ask !== null && ask.kind !== 'mapping'}
              title={words.title}
              description={words.body}
              confirmLabel={words.confirm}
              cancelLabel={commonMessages.action_cancel()}
              tone={words.tone ?? 'default'}
              onConfirm={() => onAskConfirm(lingeringAsk)}
              onCancel={() => setAsk(null)}
            />
          )
        })()}

      <ConfirmDialog
        open={leaving}
        title={m.items_leaveUnsaved()}
        confirmLabel={m.plan_discard()}
        cancelLabel={commonMessages.action_cancel()}
        tone="destructive"
        onConfirm={() => {
          setLeaving(false)
          onCancel()
        }}
        onCancel={() => setLeaving(false)}
      />
      {askedOnce && (
        <ReasonDialog
          open={askingReason}
          title={m.items_reasonTitle()}
          description={m.items_reasonHint()}
          busy={save.isPending}
          onConfirm={(reason) => save.mutate({ reason })}
          onClose={() => {
            leaveAfter.current = null
            setAskingReason(false)
          }}
        />
      )}
      {lingeringImpact !== null && (
        <ImpactDialog
          open={impact !== null}
          impact={lingeringImpact}
          busy={save.isPending}
          onConfirm={(effects) => save.mutate({ reason: draftReason, effects })}
          onClose={() => {
            leaveAfter.current = null
            setImpact(null)
          }}
        />
      )}
    </div>
  )
}
