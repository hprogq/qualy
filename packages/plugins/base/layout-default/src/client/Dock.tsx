import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { appDock, overPage } from '@qualy/ui-contract'
import { UiSlot } from '@qualy/web-runtime'
const styles = stylex.create({
  root: {
    display: 'flex',
    height: '100dvh',
    overflow: 'hidden',
    // What stands beside the page begins under the bar, which goes across the
    // window over both; where a screen has the window to itself, near its head.
    '--q-dock-top': { default: layout.topBarHeight, ':has([data-screen-cover])': '12px' },
  },
  content: { minWidth: 0, flexGrow: 1, position: 'relative' },
})
export function Dock({ children }: { children: ReactNode }) {
  return (
    <div {...stylex.props(styles.root)}>
      <div {...stylex.props(styles.content)}>{children}</div>
      <UiSlot token={appDock} />
      <UiSlot token={overPage} />
    </div>
  )
}
