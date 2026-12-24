import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'
import { ClockIcon, PlusIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { Filing } from './model.ts'
import { paneStyles } from './pane-styles.ts'

const styles = stylex.create({
  addRow: {
    display: 'flex',
    width: '100%',
    alignItems: 'center',
    gap: 12,
    borderWidth: 0,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    backgroundColor: {
      default: tokens.background,
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 55%, ${tokens.background})`,
    },
    paddingBlock: 12,
    textAlign: 'left',
    cursor: 'pointer',
  },
  addMark: {
    display: 'inline-flex',
    width: 28,
    height: 28,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${tokens.foreground} 14%, transparent)`,
  },
  addIcon: { width: 14, height: 14 },
  addWord: { fontSize: 14, fontWeight: 500 },
  addRoom: {
    flexShrink: 0,
    fontSize: 12.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

/**
 * Where another claim would start, the way in - or, while the stage has shut
 * it, why, in the words the way in would have had: a key that only says it is
 * unavailable sends the reader looking for the reason. A question with no
 * claims at all says both in its empty tray instead.
 */
export function AddRow({
  filing,
  label,
  busy,
  inset,
  onFile,
}: {
  filing: Filing
  label: string
  busy: boolean
  inset: StyleXStyles
  onFile: () => void
}) {
  return filing.shut ? (
    <p
      data-testid="filing-held"
      data-reason={filing.reason ?? ''}
      data-said={filing.why?.said ?? ''}
      {...stylex.props(paneStyles.heldRow, inset)}
    >
      <ClockIcon aria-hidden {...stylex.props(paneStyles.heldIcon)} />
      {filing.why === null ? null : filing.why.message(filing.why.values)}
    </p>
  ) : (
    <button
      type="button"
      data-testid="file-claim"
      data-gate={filing.gate}
      disabled={busy}
      onClick={onFile}
      {...stylex.props(styles.addRow, inset)}
    >
      <span aria-hidden {...stylex.props(styles.addMark)}>
        <PlusIcon {...stylex.props(styles.addIcon)} />
      </span>
      <span {...stylex.props(styles.addWord)}>{label}</span>
      <span {...stylex.props(paneStyles.spacer)} />
      {filing.room !== null && (
        <span {...stylex.props(styles.addRoom)}>{m.entries_roomLeft({ count: filing.room })}</span>
      )}
    </button>
  )
}
