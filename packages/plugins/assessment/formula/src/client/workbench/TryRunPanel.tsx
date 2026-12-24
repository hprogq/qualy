import { useLocale } from '@qualy/web-i18n'
import * as stylex from '@stylexjs/stylex'
import { useCallback, useEffect, useState, type ReactNode } from 'react'

import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Spinner } from '@qualy/ui/spinner'
import { CheckIcon, HistoryIcon, PlayIcon, TriangleAlertIcon, XIcon } from 'lucide-react'
import { inputOrder, type AtomicSchema } from '@qualy/value-schema'
import { InputValueForm } from '@qualy/web-value-form/InputValueForm'
import { usePickerWords } from '@qualy/web-i18n/picker-words'

import { fieldIssueWords, outcomeWords } from '../words/report-words.ts'
import { constraintNote } from '../words/constraint-words.ts'
import { shortTime } from '../library/library-styles.ts'
import type { Trial } from './use-trial.ts'
import { ColumnHead } from './workbench-parts.tsx'
import { workbenchStyles as w } from './workbench-styles.ts'
import * as m from '#messages'

// One try-run: a field for every parameter, a run, and what came of it.
//
// It keeps the run, the result and what may be kept from it standing at the
// foot of the column, so none of them moves as the form scrolls. The tries
// this browser remembers are one press away rather than under the form.
//
// The same panel serves a draft, a proposal, a saved revision and a
// publication; what runs is the caller's (`use-trial.ts`). Only the draft
// offers to keep a try as an example.

const styles = stylex.create({
  column: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  // a phone has no column head; the same two facts ride one quiet strip
  strip: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    minHeight: 34,
    paddingBlock: 6,
    paddingInline: 16,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    backgroundColor: tokens.surfaceInset,
    fontSize: 11,
    color: tokens.mutedForeground,
  },
  body: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    gap: 12,
    overflowY: 'auto',
    paddingBlock: 12,
    paddingInline: 16,
  },
  bodyPhone: { paddingTop: 14, paddingBottom: 16, gap: 14 },
  // a formula that is told nothing has no form, and can be run all the same
  none: { margin: 'auto', fontSize: 12, textAlign: 'center', color: tokens.mutedForeground },
  foot: {
    display: 'flex',
    flexShrink: 0,
    flexDirection: 'column',
    gap: 8,
    paddingBlock: 12,
    paddingInline: 16,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
  },
  footPhone: { gap: 10 },
  runRow: { display: 'flex', alignItems: 'center', gap: 12 },
  run: {
    display: 'inline-flex',
    flexGrow: 1,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 32,
    paddingInline: 14,
    borderWidth: 0,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.primary,
    fontFamily: 'inherit',
    fontSize: 13,
    fontWeight: 500,
    color: tokens.primaryForeground,
    cursor: { default: 'pointer', ':disabled': 'default' },
    opacity: { default: 1, ':disabled': 0.55 },
  },
  runPhone: { height: 44, fontSize: 14, borderRadius: tokens.radiusLg },
  // The press answers itself for a moment before going back to being a
  // press. A run whose only sign was a field turning red somewhere further
  // up the pane read, on a long contract, as a button that did nothing.
  // The verdict as a tint with the verdict's own ink on it, which is how
  // the example rows already say the same three things. Filled solid, the
  // success green and its foreground - a green meant for ink on a pale
  // ground - sat on top of each other and the word went unreadable.
  runGood: {
    backgroundColor: `color-mix(in oklab, ${tokens.success} 16%, ${tokens.surface})`,
    boxShadow: `inset 0 0 0 1px ${tokens.success}`,
    color: { default: tokens.successForeground, ':disabled': tokens.successForeground },
    opacity: { default: 1, ':disabled': 1 },
  },
  runBad: {
    backgroundColor: `color-mix(in oklab, ${tokens.danger} 12%, ${tokens.surface})`,
    boxShadow: `inset 0 0 0 1px ${tokens.danger}`,
    color: { default: tokens.danger, ':disabled': tokens.danger },
    opacity: { default: 1, ':disabled': 1 },
  },
  runSpinner: { width: 13, height: 13 },
  result: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    alignItems: 'baseline',
    gap: 8,
    fontSize: 13,
  },
  resultLabel: { flexShrink: 0, color: tokens.mutedForeground },
  resultValue: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 16,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.foreground,
  },
  resultValuePhone: { fontSize: 20 },
  resultBad: { fontSize: 13, fontWeight: 500, color: tokens.danger, whiteSpace: 'normal' },
  resultWhen: {
    flexShrink: 0,
    fontSize: 11,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  resultStale: { color: tokens.warningForeground },
  resultNone: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  keepRow: { display: 'flex', alignItems: 'center', gap: 8 },
  keep: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 5,
    height: 30,
    paddingInline: 10,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: tokens.radiusMd,
    backgroundColor: { default: tokens.surface, ':hover': tokens.surfaceMuted },
    fontFamily: 'inherit',
    fontSize: 12,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: { default: tokens.foreground, ':disabled': tokens.mutedForeground },
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  keepPhone: { height: 44, paddingInline: 12, fontSize: 13, borderRadius: tokens.radiusLg },
  records: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    height: 30,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: tokens.radiusMd,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    fontFamily: 'inherit',
    fontSize: 12,
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
  },
  recordsStrip: { height: 22, paddingInline: 0, fontSize: 11, fontWeight: 500 },
  recordsCount: {
    display: 'inline-flex',
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingInline: 5,
    borderRadius: '9999px',
    backgroundColor: tokens.surfaceMuted,
    fontSize: 11,
    fontVariantNumeric: 'tabular-nums',
  },
})

export function TryRunPanel({
  title,
  narrow = false,
  note,
  trial,
  disabled = false,
  onKeep,
  recordCount = 0,
  onOpenRecords,
}: {
  readonly title: string
  /** a phone has no column of its own, so the head becomes a strip */
  readonly narrow?: boolean
  /** said once at the head: which formula it is, where that is not the draft */
  readonly note?: ReactNode
  readonly trial: Trial
  readonly disabled?: boolean
  /** keeps the try as an example, expecting the given value ('' for none yet) */
  readonly onKeep?: (expected: string) => void
  /** a trial of a formula that is only proposed is not remembered */
  readonly recordCount?: number
  readonly onOpenRecords?: () => void
}) {
  const locale = useLocale()
  const words = usePickerWords()
  // the live check is the form's; the words for what it finds are this
  // screen's, and they are the same ones a run reports
  const explain = useCallback(
    (schema: AtomicSchema, _id: string, reason: string) => fieldIssueWords(schema, reason),
    [],
  )
  const { parameters, result, running, verdict } = trial

  const recordsButton =
    onOpenRecords === undefined ? null : (
      <button
        type="button"
        data-testid="formula-try-records-open"
        onClick={onOpenRecords}
        {...stylex.props(styles.records, narrow && styles.recordsStrip)}
      >
        <HistoryIcon size={narrow ? 12 : 13} aria-hidden />
        {m.try_recordsTitle()}
        {recordCount === 0 ? null : (
          <span {...stylex.props(!narrow && styles.recordsCount)}>{recordCount}</span>
        )}
      </button>
    )

  const head = !narrow ? (
    <ColumnHead title={title} note={note} />
  ) : note === undefined && recordsButton === null ? null : (
    <div {...stylex.props(styles.strip)}>
      {note}
      <span {...stylex.props(w.spring)} />
      {recordsButton}
    </div>
  )

  const body =
    inputOrder(parameters).length === 0 ? (
      <p {...stylex.props(styles.none)}>{m.try_noParameters()}</p>
    ) : (
      <InputValueForm
        explain={explain}
        words={words}
        schema={parameters}
        drafts={trial.drafts}
        onDraft={trial.fill}
        locale={locale}
        disabled={disabled || running}
        problems={trial.issues}
        scope="try"
        authoring={{
          unnamedLabel: m.editor_fieldUnnamed(),
          noteOf: (field) => constraintNote(field, locale),
          ...(narrow ? { notePlacement: 'below' as const } : {}),
        }}
      />
    )

  // worn for a beat and then let go; keyed on the stamp, so two presses in
  // a row each get their own beat
  const [shown, setShown] = useState<'refused' | 'ran' | 'failed' | null>(null)
  const stamp = verdict?.at ?? 0
  const kind = verdict?.kind
  useEffect(() => {
    if (stamp === 0 || kind === undefined) return
    setShown(kind)
    const timer = setTimeout(() => setShown(null), 1_400)
    return () => clearTimeout(timer)
  }, [stamp, kind])

  const problem = result === null ? null : outcomeWords(result.outcome, parameters, locale)
  const amount = result?.outcome.outcome === 'amount' ? result.outcome.amount : undefined
  const resultLine =
    result === null ? (
      <span data-testid="formula-try-idle" {...stylex.props(styles.result)}>
        <span {...stylex.props(styles.resultNone)}>{m.editor_resultNotRun()}</span>
      </span>
    ) : (
      <span
        data-testid="formula-try-result"
        data-stale={result.fresh ? undefined : true}
        aria-live="polite"
        {...stylex.props(styles.result)}
      >
        <span {...stylex.props(styles.resultLabel)}>{m.editor_resultLabel()}</span>
        {problem === null ? (
          <span {...stylex.props(styles.resultValue, narrow && styles.resultValuePhone)}>
            {amount}
          </span>
        ) : (
          <span {...stylex.props(styles.resultValue, styles.resultBad)}>{problem}</span>
        )}
        <span {...stylex.props(styles.resultWhen, !result.fresh && styles.resultStale)}>
          {result.fresh
            ? m.editor_resultRanAt({ when: shortTime(new Date(result.at).toISOString(), locale) })
            : m.editor_resultStale()}
        </span>
      </span>
    )

  const runButton = (
    <button
      type="button"
      data-testid="formula-try-run"
      data-state={running ? 'running' : (shown ?? 'idle')}
      disabled={disabled || running}
      onClick={trial.run}
      {...stylex.props(
        styles.run,
        narrow && styles.runPhone,
        shown === 'ran' && styles.runGood,
        (shown === 'failed' || shown === 'refused') && styles.runBad,
      )}
    >
      {running ? (
        <Spinner aria-hidden xstyle={styles.runSpinner} />
      ) : shown === 'ran' ? (
        <CheckIcon size={narrow ? 15 : 13} aria-hidden />
      ) : shown === 'refused' ? (
        <TriangleAlertIcon size={narrow ? 15 : 13} aria-hidden />
      ) : shown === 'failed' ? (
        <XIcon size={narrow ? 15 : 13} aria-hidden />
      ) : (
        <PlayIcon size={narrow ? 15 : 13} aria-hidden />
      )}
      {(running
        ? m.editor_running
        : shown === 'ran'
          ? m.editor_runDone
          : shown === 'refused'
            ? m.editor_runRefused
            : shown === 'failed'
              ? m.editor_runFailed
              : m.editor_run)()}
    </button>
  )

  const kept = result?.fresh === true ? amount : undefined
  const keepButton =
    onKeep === undefined ? null : (
      <button
        type="button"
        data-testid={kept === undefined ? 'formula-try-keep' : 'formula-try-adopt'}
        disabled={disabled || running}
        onClick={() => onKeep(kept ?? '')}
        {...stylex.props(styles.keep, narrow && styles.keepPhone)}
      >
        {m.editor_trySave()}
      </button>
    )

  return (
    <div {...stylex.props(styles.column)}>
      {head}
      <div {...stylex.props(styles.body, narrow && styles.bodyPhone)}>{body}</div>
      <div {...stylex.props(styles.foot, narrow && styles.footPhone)}>
        <div {...stylex.props(styles.runRow)}>
          {resultLine}
          {narrow ? null : recordsButton}
        </div>
        <div {...stylex.props(styles.keepRow)}>
          {runButton}
          {keepButton}
        </div>
      </div>
    </div>
  )
}
