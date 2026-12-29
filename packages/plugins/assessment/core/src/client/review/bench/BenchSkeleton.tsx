import * as stylex from '@stylexjs/stylex'
import { Bone, Outline, OutlineRing, Wave } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { bench, columns } from './widths.stylex.ts'

// A claim before it is known: its head, its fields, the room its papers take
// and what is beside them, and the bar it is decided from, each where it is
// going to stand.

const styles = stylex.create({
  // in the bar on a desk, and a line of its own in the hand
  title: { display: 'flex', alignItems: 'center', gap: 15 },
  hand: {
    display: { default: 'none', [breakpoints.phone]: 'flex' },
    minHeight: 60,
    flexShrink: 0,
    alignItems: 'center',
    paddingInline: layout.pageGutter,
  },
  names: { display: 'flex', width: 148, flexDirection: 'column', gap: 9 },
  filedHead: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 46,
    flexShrink: 0,
    alignItems: 'center',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  body: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    overflow: 'hidden',
  },
  filed: {
    boxSizing: 'border-box',
    display: 'flex',
    width: { default: columns.filed, [breakpoints.phone]: '100%' },
    minWidth: { default: 320, [breakpoints.phone]: 0 },
    maxWidth: {
      default: `calc(100% - ${columns.side} - ${columns.papers})`,
      [bench.narrow]: `calc(100% - ${columns.papers})`,
      [breakpoints.phone]: 'none',
    },
    flexShrink: 0,
    flexDirection: 'column',
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    backgroundColor: tokens.surface,
  },
  row: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 49,
    alignItems: 'center',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  name: { display: 'flex', width: 114, flexShrink: 0 },
  value: { display: 'flex', minWidth: 0, flexGrow: 1 },
  papers: {
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    minWidth: 0,
    flexGrow: 1,
    flexDirection: 'column',
    gap: 18,
    paddingBlock: 18,
    paddingInline: 18,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 5%, ${tokens.background})`,
  },
  paperHead: { display: 'flex', gap: 14 },
  // a sheet of paper is there whatever is on it
  paper: {
    flexGrow: 1,
    borderRadius: 8,
    backgroundColor: tokens.surface,
    boxShadow: `0 1px 2px color-mix(in oklab, ${tokens.foreground} 10%, transparent)`,
  },
  side: {
    display: { default: 'flex', [bench.narrow]: 'none' },
    boxSizing: 'border-box',
    width: columns.side,
    minWidth: 280,
    flexShrink: 0,
    flexDirection: 'column',
    gap: 26,
    paddingBlock: 18,
    paddingInline: 24,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    backgroundColor: tokens.background,
  },
  sideHead: { display: 'flex', gap: 22, paddingBlockEnd: 8 },
  step: { display: 'flex', gap: 14 },
  told: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', gap: 11 },
  foot: {
    display: 'flex',
    boxSizing: 'border-box',
    height: { default: 61, [breakpoints.phone]: 72 },
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    backgroundColor: tokens.surface,
  },
})

/** which claim it is, before it is known */
export function BenchTitleOutline() {
  return (
    <div {...stylex.props(styles.title)}>
      <OutlineRing size={38} thick={6} />
      <div {...stylex.props(styles.names)}>
        <Bone w={92} h={14} />
        <Bone w={132} h={11} />
      </div>
    </div>
  )
}

/** the claim, under the bar of the run it is one of */
export function BenchSkeleton() {
  return (
    <Outline>
      <div {...stylex.props(styles.hand)}>
        <BenchTitleOutline />
      </div>
      <div {...stylex.props(styles.body)}>
        <div {...stylex.props(styles.filed)}>
          <div {...stylex.props(styles.filedHead)}>
            <Bone w={56} h={13} />
          </div>
          {[44, 46, 22, 10, 14, 34].map((wide, row) => (
            <Wave key={wide} at={row} xstyle={styles.row}>
              <span {...stylex.props(styles.name)}>
                <Bone w={58} />
              </span>
              <span {...stylex.props(styles.value)}>
                <Bone w={`${String(wide)}%`} />
              </span>
            </Wave>
          ))}
        </div>
        <div {...stylex.props(styles.papers)}>
          <div {...stylex.props(styles.paperHead)}>
            <Bone w={52} h={13} />
            <Bone w={128} h={13} end />
          </div>
          <div {...stylex.props(styles.paper)} />
        </div>
        <div {...stylex.props(styles.side)}>
          <div {...stylex.props(styles.sideHead)}>
            {[56, 56, 56].map((wide, at) => (
              <Bone key={at} w={wide} h={13} />
            ))}
          </div>
          {[86, 74, 98].map((wide, row) => (
            <Wave key={wide} at={row} xstyle={styles.step}>
              <Bone w={18} h={18} round />
              <span {...stylex.props(styles.told)}>
                <Bone w={wide} h={13} />
                <Bone w={44} h={10} />
              </span>
              <Bone w={78} h={10} />
            </Wave>
          ))}
        </div>
      </div>
      <div {...stylex.props(styles.foot)}>
        <Bone w={118} h={38} />
        <Bone w={92} h={38} />
        <Bone w={136} h={38} end />
        <Bone w={136} h={38} />
      </div>
    </Outline>
  )
}
