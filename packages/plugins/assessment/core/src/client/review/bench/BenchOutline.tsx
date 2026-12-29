'use client'

import * as stylex from '@stylexjs/stylex'
import { state_loading } from '@qualy/web-i18n/messages'
import { ScreenFill } from '@qualy/web-runtime'
import { Bone, Outline, OutlineStrip } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { BenchSkeleton, BenchTitleOutline } from './BenchSkeleton.tsx'

// The whole bench before even its run is known. It takes the window from the
// start, as the bench does: the bars around it standing down only as the
// claim comes would move everything there is.

const styles = stylex.create({
  whole: { flexBasis: '0%' },
  bar: {
    display: 'flex',
    boxSizing: 'border-box',
    height: { default: 64, [breakpoints.phone]: 52 },
    flexShrink: 0,
    alignItems: 'center',
    gap: 18,
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: { default: 1, [breakpoints.phone]: 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  // in the bar on a desk; in the hand it has a line of its own under it
  claim: {
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    marginInlineStart: 24,
  },
  waits: {
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: 9,
    marginInlineStart: 'auto',
  },
  run: {
    width: { default: 150, [breakpoints.phone]: 190 },
    marginInlineStart: { default: 14, [breakpoints.phone]: 'auto' },
  },
  keys: { display: 'flex', gap: 20, marginInlineStart: 6 },
})

export function BenchOutline() {
  return (
    <Outline label={state_loading()} xstyle={styles.whole}>
      <ScreenFill cover />
      <div {...stylex.props(styles.bar)}>
        <Bone w={78} h={13} />
        <span {...stylex.props(styles.claim)}>
          <BenchTitleOutline />
        </span>
        <span {...stylex.props(styles.waits)}>
          <Bone w={116} h={12} />
          <Bone w={132} h={11} />
        </span>
        <span {...stylex.props(styles.run)}>
          <OutlineStrip legend={0} pieces={12} />
        </span>
        <Bone w={48} h={13} />
        <span {...stylex.props(styles.keys)}>
          <Bone w={16} h={12} />
          <Bone w={16} h={12} />
        </span>
      </div>
      <BenchSkeleton />
    </Outline>
  )
}
