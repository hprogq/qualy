import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { appDock, overPage } from '@qualy/ui-contract'
import { UiSlot } from '@qualy/web-runtime'
const styles = stylex.create({
  root: { display: 'flex', height: '100dvh', overflow: 'hidden' },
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
