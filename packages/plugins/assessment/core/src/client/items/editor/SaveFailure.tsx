import * as stylex from '@stylexjs/stylex'
import { CircleAlertIcon, XIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'

import { ProblemRows } from './PendingList.tsx'
import type { EditorProblem } from './draft/problem.ts'
import type { Refused } from './refusals.ts'
import type { Verb } from './use-question-saving.ts'
import * as m from '#messages'

// What a refused save says, at the top of the page it was refused on.
//
// Two cards, never a banner that could be about anything. The first lists
// what the page has a place for - each line is where, what, and the way
// there - and it thins as things are corrected until it is gone. The second
// is for what the page has no place for: somebody else saved first, the
// round was archived, the scoring service is down. It says what happened,
// what that means for what was typed, and what can be done about it.
//
// White ground, a red mark, black words: the fault is in the sentence, not
// in a colour that has to be read around.

const styles = stylex.create({
  card: {
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    borderRadius: 10,
    backgroundColor: tokens.background,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    boxSizing: 'border-box',
  },
  head: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    paddingInline: 14,
    paddingBlock: 12,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    flexWrap: 'wrap',
  },
  mark: { display: 'inline-flex', flexShrink: 0, color: tokens.danger },
  markIcon: { width: 15, height: 15 },
  title: { fontSize: 13.5, fontWeight: 600 },
  hint: { fontSize: 12, color: tokens.mutedForeground },
  spacer: { flexGrow: 1 },
  close: { color: tokens.mutedForeground },
  loose: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    paddingInline: 14,
    paddingBlock: 12,
    flexWrap: 'wrap',
  },
  looseWords: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '16rem',
    flexDirection: 'column',
    gap: 2,
  },
  actions: { display: 'flex', flexShrink: 0, alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  reasons: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 6,
    paddingTop: 4,
  },
  reason: {
    display: 'inline-flex',
    alignItems: 'center',
    height: 20,
    paddingInline: 7,
    borderRadius: 5,
    backgroundColor: tokens.surfaceMuted,
    fontFamily: "'SFMono-Regular', ui-monospace, Menlo, Consolas, monospace",
    fontSize: 11,
    color: tokens.mutedForeground,
  },
})

/** what the page has a place for: one line each, thinning as they are corrected */
export function FailureList({
  verb,
  problems,
  onGo,
  onDismiss,
}: {
  /** what was refused: the save, or putting a saved question to use */
  verb: Verb
  problems: readonly EditorProblem[]
  onGo: (problem: EditorProblem) => void
  onDismiss: () => void
}) {
  if (problems.length === 0) return null
  return (
    <div
      {...stylex.props(styles.card)}
      role="alert"
      data-testid="save-failure"
      data-count={problems.length}
    >
      <div {...stylex.props(styles.head)}>
        <span {...stylex.props(styles.mark)}>
          <CircleAlertIcon aria-hidden {...stylex.props(styles.markIcon)} />
        </span>
        <span {...stylex.props(styles.title)}>
          {(verb === 'save' ? m.items_saveFailedCount : m.items_publishFailedCount)({
            count: problems.length,
          })}
        </span>
        <span {...stylex.props(styles.hint)}>
          {(verb === 'save' ? m.items_saveFailedHint : m.items_publishFailedHint)()}
        </span>
        <span {...stylex.props(styles.spacer)} />
        <Button
          variant="ghost"
          size="icon-xs"
          className={stylex.props(styles.close).className}
          onClick={onDismiss}
          aria-label={m.items_dismiss()}
        >
          <XIcon aria-hidden />
        </Button>
      </div>
      <ProblemRows problems={problems} onGo={onGo} />
    </div>
  )
}

const REFUSED_TITLE = {
  conflict: m.items_failConflictTitle,
  voided: m.items_failVoidedTitle,
  'read-only': m.items_failReadOnlyTitle,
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
  gone: m.items_failGoneHint,
  full: m.items_failFullHint,
  scoring: m.items_failScoringHint,
  loose: m.items_failLooseHint,
} as const

/** what the page has no place for: what happened, what it means, what can be done */
export function FailureNotice({
  refused,
  saved,
  busy,
  blocked,
  onReload,
  onOverwrite,
  onRetry,
}: {
  refused: Refused
  /** the question has been saved before, so there is something to read again */
  saved: boolean
  busy: boolean
  /** something set is wrong, so the same save would be refused again */
  blocked: boolean
  onReload: () => void
  onOverwrite: () => void
  onRetry: () => void
}) {
  const { kind } = refused
  const reload = (
    <Button variant="outline" size="sm" disabled={busy} onClick={onReload}>
      {m.items_failReload()}
    </Button>
  )
  const actions =
    kind === 'conflict' ? (
      <>
        {reload}
        <Button size="sm" disabled={busy || blocked} onClick={onOverwrite}>
          {m.items_failOverwrite()}
        </Button>
      </>
    ) : kind === 'loose' ? (
      saved && reload
    ) : (
      (kind === 'scoring' || kind === 'other') && (
        <Button variant="outline" size="sm" disabled={busy || blocked} onClick={onRetry}>
          {m.items_failRetry()}
        </Button>
      )
    )
  return (
    <div {...stylex.props(styles.card)} role="alert" data-testid="save-refused" data-kind={kind}>
      <div {...stylex.props(styles.loose)}>
        <span {...stylex.props(styles.mark)}>
          <CircleAlertIcon aria-hidden {...stylex.props(styles.markIcon)} />
        </span>
        <span {...stylex.props(styles.looseWords)}>
          <span {...stylex.props(styles.title)}>
            {kind === 'loose'
              ? m.items_failLooseTitle({ count: refused.reasons.length })
              : REFUSED_TITLE[kind]()}
          </span>
          <span {...stylex.props(styles.hint)}>
            {kind === 'incompatible' || kind === 'other' ? refused.words : REFUSED_HINT[kind]()}
          </span>
          {/* the server's own reason words, where nobody has written a sentence for them */}
          {kind === 'loose' && (
            <span {...stylex.props(styles.reasons)}>
              {refused.reasons.map((reason) => (
                <span key={reason} {...stylex.props(styles.reason)}>
                  {reason}
                </span>
              ))}
            </span>
          )}
        </span>
        {actions !== false && <span {...stylex.props(styles.actions)}>{actions}</span>}
      </div>
    </div>
  )
}
