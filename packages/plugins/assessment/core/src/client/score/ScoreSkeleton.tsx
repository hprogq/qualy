import * as stylex from '@stylexjs/stylex'
import { AtWidth } from '@qualy/ui/at-width'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// The result before it has been read: the total, a few lines, and the line
// of the total beside them, where each of them is about to stand.

const styles = stylex.create({
  room: { width: '100%', maxWidth: 1240, marginInline: 'auto' },
  sheet: {
    display: 'flex',
    flexDirection: 'column',
    gap: 20,
    paddingBlockStart: { default: 32, [breakpoints.phone]: 20 },
    paddingInline: { default: 40, [breakpoints.phone]: layout.pageGutter },
  },
  rows: { display: 'flex', flexDirection: 'column', paddingBlockStart: 20 },
  row: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 24,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  beside: {
    display: 'flex',
    width: 340,
    flexShrink: 0,
    flexDirection: 'column',
    gap: 20,
    boxSizing: 'border-box',
    marginInlineEnd: 16,
    paddingBlockStart: 50,
    paddingInlineStart: 20,
  },
})

export function ScoreSkeleton() {
  return (
    <Folio xstyle={styles.room}>
      <FolioSheet alone>
        <FolioBody>
          <div data-testid="score-skeleton" {...stylex.props(styles.sheet)}>
            <Skeleton height={26} width={112} />
            <Skeleton height={34} width={186} />
            <Skeleton height={14} />
            <div {...stylex.props(styles.rows)}>
              {[34, 46, 28, 52, 40, 31].map((wide) => (
                <div key={wide} {...stylex.props(styles.row)}>
                  <Skeleton height={15} width={`${String(wide)}%`} />
                  <Skeleton height={15} width={58} />
                </div>
              ))}
            </div>
          </div>
        </FolioBody>
      </FolioSheet>
      <AtWidth from={1200}>
        <div {...stylex.props(styles.beside)}>
          <Skeleton height={16} width={84} />
          <Skeleton height={112} />
          {[72, 58, 66].map((wide) => (
            <Skeleton key={wide} height={18} width={`${String(wide)}%`} />
          ))}
        </div>
      </AtWidth>
    </Folio>
  )
}
