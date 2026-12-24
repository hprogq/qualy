import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon, MegaphoneIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// One card over the things that wait for a reader on a round's overview: what
// is so about its publications, and the way to it.

const styles = stylex.create({
  card: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 14,
    rowGap: 10,
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surface,
    boxShadow: tokens.elevation1,
    paddingInline: 16,
    paddingBlock: 13,
  },
  mark: {
    display: 'flex',
    width: 32,
    height: 32,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9999,
    backgroundColor: tokens.surfaceMuted,
    color: tokens.surfaceMutedForeground,
  },
  icon: { width: 16, height: 16 },
  words: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '14rem',
    flexDirection: 'column',
    gap: 2,
  },
  title: { margin: 0, fontSize: 14, fontWeight: 600, overflowWrap: 'anywhere' },
  hint: { margin: 0, fontSize: 13, color: tokens.mutedForeground },
  small: { width: 14, height: 14 },
})

export function NoticeCard({
  kind,
  title,
  hint,
  action,
  onAction,
}: {
  kind: string
  title: string
  hint: string
  action?: string
  onAction?: () => void
}) {
  return (
    <section
      data-testid="publication-notice"
      data-kind={kind}
      aria-label={title}
      {...stylex.props(styles.card)}
    >
      <span aria-hidden {...stylex.props(styles.mark)}>
        <MegaphoneIcon {...stylex.props(styles.icon)} />
      </span>
      <div {...stylex.props(styles.words)}>
        <h2 {...stylex.props(styles.title)}>{title}</h2>
        <p {...stylex.props(styles.hint)}>{hint}</p>
      </div>
      {action !== undefined && (
        <Button size="sm" variant="outline" onClick={onAction}>
          {action}
          <ArrowRightIcon aria-hidden {...stylex.props(styles.small)} />
        </Button>
      )}
    </section>
  )
}
