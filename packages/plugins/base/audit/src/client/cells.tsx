import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useList } from '@qualy/web-i18n'
import { useWhen } from '@qualy/web-runtime/when'
import { Marked } from '@qualy/web-table/marked'
import type { AuditActView } from '../api.ts'
import { endedOf, endedWord } from './words.ts'
import * as m from '#messages'

// What a row of the trail says in its cells, the same in a table, in the hand
// and beside another act.

const styles = stylex.create({
  many: {
    flexShrink: 0,
    paddingInline: 6,
    borderRadius: 9,
    fontSize: 12,
    lineHeight: '18px',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  targets: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 8 },
  words: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
  went: { color: tokens.mutedForeground },
  failed: { color: tokens.warningForeground },
})

/** the first few things an act was done to, and how many there are */
export function Targets({ act, sought }: { act: AuditActView; sought: string }) {
  const listed = useList()
  const words = listed(act.targets)
  return (
    <span {...stylex.props(styles.targets)}>
      <span title={words} {...stylex.props(styles.words)}>
        <Marked text={words} sought={sought} />
      </span>
      {act.many > 1 && (
        <span {...stylex.props(styles.many)}>{m.trail_many({ count: act.many })}</span>
      )}
    </span>
  )
}

/** how it ended: said quietly where it went through */
export function Ended({
  of,
}: {
  of: { readonly outcome: AuditActView['outcome']; readonly reasonCode: string | null }
}) {
  return (
    <span {...stylex.props(of.outcome === 'success' ? styles.went : styles.failed)}>
      {endedWord(endedOf(of))}
    </span>
  )
}

export function Moment({ at }: { at: string }) {
  const { moment } = useWhen()
  return <time dateTime={at}>{moment(Date.parse(at))}</time>
}
