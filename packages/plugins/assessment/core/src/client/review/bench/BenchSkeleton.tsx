import * as stylex from '@stylexjs/stylex'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { bench } from './widths.stylex.ts'

// A claim before it is known: its head, its fields and the room its papers
// and rules will take, each where it is going to stand.

const styles = stylex.create({
  head: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 18,
    paddingBlock: { default: 14, [breakpoints.phone]: 6 },
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  names: { display: 'flex', width: 260, maxWidth: '60%', flexDirection: 'column', gap: 12 },
  body: { display: 'flex', minHeight: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  filed: {
    boxSizing: 'border-box',
    display: 'flex',
    width: { default: 'clamp(440px, 35%, 560px)', [breakpoints.phone]: '100%' },
    flexShrink: 0,
    flexDirection: 'column',
    gap: 24,
    paddingBlock: 26,
    paddingInlineStart: { default: 28, [breakpoints.phone]: layout.pageGutter },
    paddingInlineEnd: { default: 20, [breakpoints.phone]: layout.pageGutter },
  },
  row: { display: 'flex', gap: 24 },
  papers: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    flexGrow: 1,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 5%, ${tokens.background})`,
  },
  side: {
    display: { default: 'block', [bench.narrow]: 'none' },
    width: 372,
    flexShrink: 0,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    backgroundColor: tokens.background,
  },
})

export function BenchSkeleton() {
  return (
    <>
      <div {...stylex.props(styles.head)}>
        <Skeleton height={52} width={52} radius={26} />
        <div {...stylex.props(styles.names)}>
          <Skeleton height={18} width="90%" />
          <Skeleton height={12} width="55%" />
        </div>
      </div>
      <div {...stylex.props(styles.body)}>
        <div {...stylex.props(styles.filed)}>
          {[56, 38, 24, 46, 30, 52].map((wide) => (
            <div key={wide} {...stylex.props(styles.row)}>
              <Skeleton height={14} width={76} />
              <Skeleton height={14} width={`${String(wide)}%`} />
            </div>
          ))}
        </div>
        <div {...stylex.props(styles.papers)} />
        <div {...stylex.props(styles.side)} />
      </div>
    </>
  )
}
