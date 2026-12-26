'use client'

import * as stylex from '@stylexjs/stylex'
import { state_loading } from '@qualy/web-i18n/messages'
import { ScreenFill } from '@qualy/web-runtime'
import { Bone, Outline, OutlineStrip } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { BenchSkeleton } from './BenchSkeleton.tsx'

// The whole bench before even its run is known. It takes the window from the
// start, as the bench does: the bars around it standing down only as the
// claim comes would move everything there is.

const styles = stylex.create({
  whole: { flexBasis: '0%' },
  bar: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 52,
    flexShrink: 0,
    alignItems: 'center',
    gap: 18,
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  run: { width: 74, marginInlineStart: 'auto' },
})

export function BenchOutline() {
  return (
    <Outline label={state_loading()} xstyle={styles.whole}>
      <ScreenFill cover />
      <div {...stylex.props(styles.bar)}>
        <Bone w={78} h={13} />
        <Bone w={208} h={11} />
        <span {...stylex.props(styles.run)}>
          <OutlineStrip legend={0} pieces={6} />
        </span>
        <Bone w={96} h={13} />
      </div>
      <BenchSkeleton />
    </Outline>
  )
}
