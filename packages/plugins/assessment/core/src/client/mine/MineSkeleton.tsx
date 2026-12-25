import * as stylex from '@stylexjs/stylex'
import { AtWidth } from '@qualy/ui/at-width'
import { ContentsHead, Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// The page of claims before its claims are there: the contents, the head and
// a few lines, where each of them is about to stand.

const styles = stylex.create({
  lines: { display: 'flex', flexDirection: 'column', gap: 18, paddingInline: 20, paddingBlock: 8 },
  head: {
    display: 'flex',
    flexDirection: 'column',
    gap: 18,
    paddingBlock: 22,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  rows: {
    display: 'flex',
    flexDirection: 'column',
    gap: 30,
    paddingBlock: 28,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
  },
  row: { display: 'flex', alignItems: 'center', gap: 14 },
  words: { display: 'flex', flexGrow: 1, flexDirection: 'column', gap: 8 },
})

const sheet = (
  <FolioSheet>
    <div {...stylex.props(styles.head)}>
      <Skeleton height={24} width={148} />
      <Skeleton height={20} width="58%" />
    </div>
    <FolioBody>
      <div {...stylex.props(styles.rows)}>
        {[46, 38, 52, 34, 44].map((wide) => (
          <div key={wide} {...stylex.props(styles.row)}>
            <Skeleton height={22} width={22} radius="50%" />
            <div {...stylex.props(styles.words)}>
              <Skeleton height={14} width={`${String(wide)}%`} />
              <Skeleton height={12} width={`${String(wide - 14)}%`} />
            </div>
          </div>
        ))}
      </div>
    </FolioBody>
  </FolioSheet>
)

export function MineSkeleton() {
  return (
    <>
      <AtWidth from={768}>
        <Folio
          wide
          contents={
            <>
              <ContentsHead title={m.entry_tab()} />
              <div {...stylex.props(styles.lines)}>
                {[60, 48, 72, 54, 66, 40, 58].map((wide) => (
                  <Skeleton key={wide} height={16} width={`${String(wide)}%`} />
                ))}
              </div>
            </>
          }
        >
          {sheet}
        </Folio>
      </AtWidth>
      <AtWidth below={768}>{sheet}</AtWidth>
    </>
  )
}
