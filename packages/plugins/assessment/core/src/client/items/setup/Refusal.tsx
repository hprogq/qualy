import * as stylex from '@stylexjs/stylex'
import { CircleAlertIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Setup } from './setup.ts'
import * as m from '#messages'

// A save that was refused for something no page of the question has a place
// for: what happened, what that means for what was written, and what can be
// done about it.

const styles = stylex.create({
  line: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 8,
    paddingBlock: 11,
    paddingInline: '28px 24px',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: 13.5,
    lineHeight: '21px',
  },
  mark: { width: 16, height: 16, flexShrink: 0, color: tokens.danger },
  words: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: 280, overflowWrap: 'anywhere' },
  title: { marginInlineEnd: 10, fontWeight: 600 },
  hint: { color: tokens.mutedForeground },
  reason: {
    marginInlineStart: 6,
    paddingInline: 6,
    borderRadius: 5,
    fontFamily: "'SFMono-Regular', ui-monospace, Menlo, Consolas, monospace",
    fontSize: 12,
    backgroundColor: tokens.surfaceMuted,
    color: tokens.surfaceMutedForeground,
  },
  keys: { display: 'flex', flexShrink: 0, gap: 8 },
})

const TITLE = {
  conflict: m.items_failConflictTitle,
  voided: m.items_failVoidedTitle,
  'read-only': m.items_failReadOnlyTitle,
  gone: m.items_failGoneTitle,
  full: m.items_failFullTitle,
  scoring: m.items_failScoringTitle,
  incompatible: m.items_failIncompatibleTitle,
  other: m.items_failOtherTitle,
} as const

const HINT = {
  conflict: m.items_failConflictHint,
  voided: m.items_failVoidedHint,
  'read-only': m.items_failReadOnlyHint,
  gone: m.items_failGoneHint,
  full: m.items_failFullHint,
  scoring: m.items_failScoringHint,
  loose: m.items_failLooseHint,
} as const

export function Refusal({ setup: { saving, question } }: { setup: Setup }) {
  const { refused, busy } = saving
  if (refused === null) return null
  const { kind } = refused
  const again = (kind === 'loose' && question.item !== null) || kind === 'conflict'
  const retries = kind === 'scoring' || kind === 'other'
  return (
    <div role="alert" data-testid="setup-refused" data-kind={kind} {...stylex.props(styles.line)}>
      <CircleAlertIcon aria-hidden {...stylex.props(styles.mark)} />
      <span {...stylex.props(styles.words)}>
        <span {...stylex.props(styles.title)}>
          {kind === 'loose'
            ? m.items_failLooseTitle({ count: refused.reasons.length })
            : TITLE[kind]()}
        </span>
        <span {...stylex.props(styles.hint)}>
          {kind === 'incompatible' || kind === 'other' ? refused.words : HINT[kind]()}
        </span>
        {/* the server's own word for it, where nobody has written a sentence */}
        {kind === 'loose' &&
          refused.reasons.map((reason) => (
            <span key={reason} {...stylex.props(styles.reason)}>
              {reason}
            </span>
          ))}
      </span>
      {(again || retries) && (
        <span {...stylex.props(styles.keys)}>
          {again && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void saving.reload()}
            >
              {m.items_failReload()}
            </Button>
          )}
          {kind === 'conflict' && (
            <Button size="sm" disabled={busy} onClick={() => void saving.overwrite()}>
              {m.items_failOverwrite()}
            </Button>
          )}
          {retries && (
            <Button variant="outline" size="sm" disabled={busy} onClick={saving.retry}>
              {m.items_failRetry()}
            </Button>
          )}
        </span>
      )}
    </div>
  )
}
