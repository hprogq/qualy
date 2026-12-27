import * as stylex from '@stylexjs/stylex'
import { Mark } from '@qualy/brand/mark'
import { Wordmark } from '@qualy/brand/wordmark'
import type { LoginMethod } from '@qualy/auth-contract/login'
import { SchemeScope } from '@qualy/ui/scheme-scope'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Home } from '../../sign-in/Home.tsx'
import type { Door } from './doors.ts'
import * as m from '#messages'

// The sign-in page as the doors on it stand now, drawn small: on a desk or in
// the hand, in either scheme whatever this page is in. What a visitor chooses
// from is the page's own first view, so what is seen here is what they see.

const DESK = { wide: 1040, tall: 680 } as const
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
    display: 'flex',
    transformOrigin: '0 0',
    color: tokens.foreground,
    backgroundColor: tokens.background,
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
    flexDirection: 'column',
    transform: `scale(tan(atan2(100cqw, ${HAND.wide}px)))`,
  },
  product: {
    position: 'relative',
    flex: '0 0 40%',
    boxSizing: 'border-box',
    overflow: 'hidden',
    paddingBlock: 40,
    paddingInline: 48,
    backgroundColor: tokens.surfaceInset,
    borderInlineEndWidth: 1,
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: tokens.divider,
  },
  ghost: {
    position: 'absolute',
    right: -150,
    bottom: -170,
    color: `color-mix(in oklab, ${tokens.foreground} 5%, transparent)`,
  },
  column: { display: 'flex', minWidth: 0, flex: 1, alignItems: 'center', justifyContent: 'center' },
  columnHand: { alignItems: 'flex-start', paddingInline: 24, paddingBlockStart: 16 },
  bar: { display: 'flex', height: 72, alignItems: 'center', paddingInline: 20 },
  doors: { width: '100%', maxWidth: 400 },
  tenant: { fontSize: 13.5, fontWeight: 500, color: tokens.mutedForeground },
  title: {
    margin: 0,
    marginTop: 6,
    fontSize: 28,
    fontWeight: 600,
    letterSpacing: '-0.025em',
    lineHeight: 1.2,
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
          {hand ? (
            <div {...stylex.props(styles.bar)}>
              <Wordmark height={16} />
            </div>
          ) : (
            <div {...stylex.props(styles.product)}>
              <Mark size={640} xstyle={styles.ghost} />
              <Wordmark height={20} />
            </div>
          )}
          <div {...stylex.props(styles.column, hand && styles.columnHand)}>
            <div {...stylex.props(styles.doors)}>
              <Home
                last={null}
                header={
                  <>
                    {tenant !== null && <span {...stylex.props(styles.tenant)}>{tenant}</span>}
                    <p {...stylex.props(styles.title)}>{m.login_title()}</p>
                  </>
                }
                methods={doors.map(methodOf)}
                failed={undefined}
                demoAccounts={[]}
                onDismiss={nothing}
                onChoose={nothing}
                onMore={nothing}
                onDemo={nothing}
              />
            </div>
          </div>
        </div>
      </SchemeScope>
    </div>
  )
}
