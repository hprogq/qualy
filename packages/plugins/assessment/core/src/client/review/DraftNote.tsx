import { formatDateTime, useLocale } from '@qualy/web-i18n'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import { useClockZone } from '@qualy/web-runtime/when'
import { type DraftKeeper } from './use-draft.ts'
import * as m from '#messages'

// Said where a panel opened with words already in it: whose they are, when
// they were written, and the way to be rid of them. Without this line the
// reviewer meets a half-written refusal with no account of where it came
// from - which reads as the system having written it.

const styles = stylex.create({
  bar: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    borderRadius: tokens.radiusLg,
    paddingInline: 12,
    paddingBlock: 8,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `inset 0 0 0 1px ${tokens.divider}`,
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  words: { minWidth: 0, flexGrow: 1 },
  again: {
    flexShrink: 0,
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 12.5,
    color: tokens.foreground,
    cursor: 'pointer',
    textDecorationLine: 'underline',
    textUnderlineOffset: 2,
  },
})

export function DraftNote({ draft, onDiscard }: { draft: DraftKeeper; onDiscard: () => void }) {
  const locale = useLocale()
  const zone = useClockZone()
  if (draft.conflicts.length > 0)
    return (
      <div {...stylex.props(styles.bar)} data-testid="draft-conflict" role="status">
        <span {...stylex.props(styles.words)}>{m.review_draftConflict()}</span>
        <button
          type="button"
          {...stylex.props(styles.again)}
          data-testid="draft-conflict-keep"
          onClick={() => draft.choose(null)}
        >
          {m.review_draftKeepHere()}
        </button>
        {draft.conflicts.map((copy) => (
          <button
            key={copy.revision}
            type="button"
            {...stylex.props(styles.again)}
            data-testid="draft-conflict-load"
            onClick={() => draft.choose(copy.revision)}
          >
            {m.review_draftLoadCopy({
              when: formatDateTime(new Date(copy.at), locale, 'month-day-long-clock', zone),
            })}
          </button>
        ))}
      </div>
    )
  if (!draft.restored) return null
  const when =
    draft.at === null
      ? ''
      : formatDateTime(new Date(draft.at), locale, 'month-day-long-clock', zone)
  return (
    <div {...stylex.props(styles.bar)} data-testid="draft-note">
      <span {...stylex.props(styles.words)}>{m.review_draftRestored({ when })}</span>
      <button
        type="button"
        data-testid="draft-discard"
        {...stylex.props(styles.again)}
        onClick={() => {
          draft.discard()
          onDiscard()
        }}
      >
        {m.review_draftDiscard()}
      </button>
    </div>
  )
}
