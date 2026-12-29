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
  // the names of the faces, one of which is there at a time
  faces: {
    display: { default: 'none', [breakpoints.phone]: 'flex' },
    boxSizing: 'border-box',
    height: 47,
    flexShrink: 0,
    alignItems: 'center',
    gap: 22,
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  head: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 46,
    flexShrink: 0,
    alignItems: 'center',
    gap: 22,
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  papersHead: { paddingInline: 18 },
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
    backgroundColor: tokens.surface,
  },
  line: {
    display: 'flex',
    boxSizing: 'border-box',
    flexShrink: 0,
    alignItems: 'center',
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  // what the columns are called
  called: { display: { default: 'flex', [breakpoints.phone]: 'none' }, height: 34 },
  row: { height: { default: 49, [breakpoints.phone]: 54 } },
  name: { display: 'flex', width: { default: 114, [breakpoints.phone]: 102 }, flexShrink: 0 },
  value: { display: 'flex', minWidth: 0, flexGrow: 1 },
  // what it comes to stands at the foot of its column
  worth: {
    minHeight: { default: 54, [breakpoints.phone]: 56 },
    marginBlockStart: 'auto',
    borderBlockEndWidth: 0,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  papers: {
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    minWidth: 0,
    flexGrow: 1,
    flexDirection: 'column',
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 5%, ${tokens.background})`,
  },
  lie: { display: 'flex', flexDirection: 'column', gap: 12, paddingBlock: 23, paddingInline: 18 },
  // a sheet of paper is there whatever is on it
  paper: {
    aspectRatio: '1.414',
    borderRadius: 6,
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
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    backgroundColor: tokens.background,
  },
  // what the claim is judged by: a mark, and the words of it
  basis: { display: 'flex', flexDirection: 'column', gap: 20, paddingBlock: 18, paddingInline: 24 },
  point: { display: 'flex', gap: 10 },
  told: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', gap: 9 },
  foot: {
    display: 'grid',
    boxSizing: 'border-box',
    minHeight: { default: 62, [breakpoints.phone]: 118 },
    flexShrink: 0,
    gridTemplateColumns: {
      default: '136px 108px minmax(0, 1fr) 158px 158px',
      [breakpoints.phone]: 'minmax(0, 1fr) minmax(0, 1fr)',
    },
    alignItems: 'center',
    gap: 8,
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    backgroundColor: tokens.surface,
  },
  room: { display: { default: 'block', [breakpoints.phone]: 'none' } },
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
      <div {...stylex.props(styles.faces)}>
        {[0, 1, 2, 3].map((face) => (
          <Bone key={face} w={60} h={14} />
        ))}
      </div>
      <div {...stylex.props(styles.body)}>
        <div {...stylex.props(styles.filed)}>
          <div {...stylex.props(styles.head)}>
            <Bone w={56} h={13} />
          </div>
          <div {...stylex.props(styles.line, styles.called)}>
            <span {...stylex.props(styles.name)} />
            <Bone w={26} h={10} />
          </div>
          {[56, 46, 38, 10, 14, 34].map((wide, row) => (
            <Wave key={wide} at={row} xstyle={[styles.line, styles.row]}>
              <span {...stylex.props(styles.name)}>
                <Bone w={58} />
              </span>
              <span {...stylex.props(styles.value)}>
                <Bone w={`${String(wide)}%`} />
              </span>
            </Wave>
          ))}
          <div {...stylex.props(styles.line, styles.worth)}>
            <span {...stylex.props(styles.name)}>
              <Bone w={28} h={13} />
            </span>
            <Bone w={46} h={18} />
          </div>
        </div>
        <div {...stylex.props(styles.papers)}>
          <div {...stylex.props(styles.head, styles.papersHead)}>
            <Bone w={28} h={13} />
            <Bone w={128} h={13} end />
          </div>
          <div {...stylex.props(styles.lie)}>
            <Bone w={176} h={12} />
            <div {...stylex.props(styles.paper)} />
          </div>
        </div>
        <div {...stylex.props(styles.side)}>
          <div {...stylex.props(styles.head)}>
            {[56, 56, 56].map((wide, at) => (
              <Bone key={at} w={wide} h={13} />
            ))}
          </div>
          <div {...stylex.props(styles.basis)}>
            <Bone w={52} h={11} />
            {[72, 88, 64, 80, 58].map((wide, row) => (
              <Wave key={wide} at={row} xstyle={styles.point}>
                <Bone w={14} h={14} round />
                <span {...stylex.props(styles.told)}>
                  <Bone w="100%" h={12} />
                  <Bone w={`${String(wide)}%`} h={12} />
                </span>
              </Wave>
            ))}
          </div>
        </div>
      </div>
      <div {...stylex.props(styles.foot)}>
        <Bone w="100%" h={40} />
        <Bone w="100%" h={40} />
        <span {...stylex.props(styles.room)} />
        <Bone w="100%" h={40} />
        <Bone w="100%" h={40} />
      </div>
    </Outline>
  )
}
