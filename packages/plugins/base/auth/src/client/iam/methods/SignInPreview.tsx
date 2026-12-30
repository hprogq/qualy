import * as stylex from '@stylexjs/stylex'
import type { LoginMethod } from '@qualy/auth-contract/login'
import { SchemeScope } from '@qualy/ui/scheme-scope'
import { Sheaf } from '@qualy/ui/sheaf'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Home } from '../../sign-in/Home.tsx'
import { SignInHeader } from '../../sign-in/parts.tsx'
import type { Door } from './doors.ts'
import * as m from '#messages'

// The sign-in page as the doors on it stand now, drawn small: on a desk or in
// the hand, in either scheme whatever this page is in. What a visitor chooses
// from is the page's own first view, so what is seen here is what they see.

const DESK = { wide: 1120, tall: 732 } as const
const HAND = { wide: 390, tall: 720 } as const

const styles = stylex.create({
  // how much smaller it is drawn follows from the room there is for it
  frame: {
    position: 'relative',
    containerType: 'inline-size',
    overflow: 'hidden',
    marginInline: 'auto',
    borderRadius: 12,
    boxShadow: tokens.elevation2,
  },
  desk: { width: '100%', aspectRatio: `${DESK.wide} / ${DESK.tall}` },
  hand: { width: 264, aspectRatio: `${HAND.wide} / ${HAND.tall}` },
  page: {
    position: 'absolute',
    insetBlockStart: 0,
    insetInlineStart: 0,
    transformOrigin: '0 0',
    userSelect: 'none',
  },
  pageDesk: {
    width: DESK.wide,
    height: DESK.tall,
    transform: `scale(tan(atan2(100cqw, ${DESK.wide}px)))`,
  },
  pageHand: {
    width: HAND.wide,
    height: HAND.tall,
    transform: `scale(tan(atan2(100cqw, ${HAND.wide}px)))`,
  },
})

const nothing = () => {}

const methodOf = (door: Door): LoginMethod => ({
  mode: 'component',
  code: door.code,
  type: door.type,
  name: door.name,
  prominence: door.prominence,
  recommended: door.recommended,
  icon: door.icon,
})

export function SignInPreview({
  tenant,
  doors,
  hand,
  dark,
}: {
  tenant: string | null
  /** the doors in service, in the order and the groups they stand in */
  doors: readonly Door[]
  hand: boolean
  dark: boolean
}) {
  return (
    <div
      role="img"
      aria-label={m.doors_previewSays()}
      data-testid="sign-in-preview"
      data-shape={hand ? 'hand' : 'desk'}
      data-scheme={dark ? 'dark' : 'light'}
      {...stylex.props(styles.frame, hand ? styles.hand : styles.desk)}
    >
      <SchemeScope dark={dark}>
        {/* a picture: nothing in it can be pressed or reached */}
        <div inert {...stylex.props(styles.page, hand ? styles.pageHand : styles.pageDesk)}>
          <Sheaf drawn={(hand ? HAND : DESK).tall}>
            <Home
              last={null}
              header={<SignInHeader tenant={tenant} picture />}
              methods={doors.map(methodOf)}
              failed={undefined}
              demoAccounts={[]}
              onDismiss={nothing}
              onChoose={nothing}
              onMore={nothing}
              onDemo={nothing}
            />
          </Sheaf>
        </div>
      </SchemeScope>
    </div>
  )
}
