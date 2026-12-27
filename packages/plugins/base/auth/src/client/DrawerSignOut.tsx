'use client'
import { LogOutIcon } from 'lucide-react'
import { type DrawerSignOutContext } from '@qualy/ui-contract'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useSignOut } from './account/use-sign-out.tsx'
import { useIdentity } from './identity.ts'
import * as m from '#messages'

// The way out, at the end of the drawer's last row. Only for somebody who is
// actually in: an anonymous visitor gets the sign-in link at the drawer's
// head instead, and a second control here would say it twice.
const styles = stylex.create({
  wayOut: {
    display: 'flex',
    flexShrink: 0,
    cursor: 'pointer',
    alignItems: 'center',
    gap: 6,
    fontSize: '0.75rem',
    lineHeight: '1rem',
    whiteSpace: 'nowrap',
    transitionProperty: 'color',
    transitionDuration: '150ms',
    transitionTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
    color: {
      default: tokens.mutedForeground,
      ':hover': tokens.danger,
    },
  },
  glyph: {
    width: 14,
    height: 14,
  },
})

// the slot hands its context over as one prop; the drawer gives none
export default function DrawerSignOut({ context }: { context?: DrawerSignOutContext }) {
  const me = useIdentity()
  const { ask, confirmation } = useSignOut()
  if (!me.isSuccess) return null
  // the one thing left to do on a screen with nothing else: its action,
  // drawn as every other screen's is
  if (context?.standalone === true) {
    return (
      <>
        <Button onClick={ask}>
          <LogOutIcon aria-hidden />
          {m.action_signOut()}
        </Button>
        {confirmation}
      </>
    )
  }
  return (
    <>
      <button type="button" {...stylex.props(styles.wayOut)} onClick={ask}>
        <LogOutIcon aria-hidden className={stylex.props(styles.glyph).className} />
        {m.action_signOut()}
      </button>
      {confirmation}
    </>
  )
}
