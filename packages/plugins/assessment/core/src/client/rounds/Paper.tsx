import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ScreenFill } from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { paper } from './rounds.stylex.ts'

// The sheet the page lies on. The other pages of the product are laid on one
// by the shell, which puts it beside their sections; an application with a
// single page has none there, and this page brings its own, with the same
// edge at the same place.
const styles = stylex.create({
  sheet: {
    containerType: 'size',
    containerName: 'rounds',
    position: 'relative',
    display: 'flex',
    boxSizing: 'border-box',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    marginInline: 16,
    borderWidth: '1px 1px 0',
    borderStyle: 'solid',
    borderColor: paper.edge,
    borderRadius: '16px 16px 0 0',
    overflow: 'hidden',
    backgroundColor: tokens.surface,
  },
  // what lies on it is a sheet of its own
  ground: { backgroundColor: tokens.surfaceInset },
})

export function Paper({ ground = false, children }: { ground?: boolean; children: ReactNode }) {
  return (
    <>
      <ScreenFill />
      <div data-slot="paper" {...stylex.props(styles.sheet, ground && styles.ground)}>
        {children}
      </div>
    </>
  )
}
