import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { phoneStyles } from './phone-styles.ts'
import { workbenchStyles as w } from './workbench-styles.ts'

/** what can be done with a whole part, over it */
export function PhoneStrip({ children }: { readonly children: ReactNode }) {
  if (children === null || children === undefined) return null
  return (
    <div {...stylex.props(phoneStyles.strip)}>
      <span {...stylex.props(w.spring)} />
      {children}
    </div>
  )
}
