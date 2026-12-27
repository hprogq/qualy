'use client'
import * as stylex from '@stylexjs/stylex'
import { UserRoundIcon } from 'lucide-react'
import { rail as at } from '@qualy/ui/rail/widths.stylex'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { authApi } from '../api.ts'
import { PersonFigure } from './PersonFigure.tsx'
import * as m from '#messages'

// Who is signed in, at the head of the sections of their own account: the
// name, their number and the unit they stand at. In a rail that has folded
// there is room for the round alone.

const FACE = 44
/** a name, a number and a unit, which it stands as high as whether or not it has them all */
const LINES = 62

const styles = stylex.create({
  who: {
    display: 'flex',
    minHeight: LINES,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: { default: 'flex-start', [at.slim]: 'center' },
    gap: 12,
    paddingBlock: '24px 10px',
    paddingInlineStart: { default: 20, [at.slim]: 0 },
    paddingInlineEnd: { default: 14, [at.slim]: 0 },
  },
  face: { display: 'inline-grid', flexShrink: 0 },
  words: { minWidth: 0, display: { default: 'block', [at.slim]: 'none' } },
  name: {
    margin: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 16,
    lineHeight: '24px',
    fontWeight: 600,
    letterSpacing: '-0.01em',
  },
  under: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  unread: {
    display: 'grid',
    width: FACE,
    height: FACE,
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: '50%',
    color: tokens.mutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  bones: { display: 'grid', gap: 8 },
})

export default function AccountHeader() {
  const query = useApiQuery(authApi)
  const self = useQuery(query.self.getSelf.queryOptions())
  const own = self.data
  // The page beside it reads the same, and says what went wrong with the one
  // key there is to try again.
  if (own === undefined && self.isError) {
    return (
      <div data-testid="account-header" data-state="unread" {...stylex.props(styles.who)}>
        <span {...stylex.props(styles.unread)}>
          <UserRoundIcon aria-hidden size={20} />
        </span>
        <span {...stylex.props(styles.words, styles.under)}>{m.account_headerUnread()}</span>
      </div>
    )
  }
  if (own === undefined) {
    return (
      <div aria-hidden data-testid="account-header" {...stylex.props(styles.who)}>
        <Skeleton width={FACE} height={FACE} radius={FACE / 2} />
        <span {...stylex.props(styles.words)}>
          <span {...stylex.props(styles.bones)}>
            <Skeleton height={15} width={72} radius={4} />
            <Skeleton height={11} width={116} radius={4} />
          </span>
        </span>
      </div>
    )
  }
  return (
    <div data-testid="account-header" {...stylex.props(styles.who)}>
      <span data-rail-part="" {...stylex.props(styles.face)}>
        <PersonFigure name={own.displayName} size={FACE} />
      </span>
      <div data-rail-part="" {...stylex.props(styles.words)}>
        <p {...stylex.props(styles.name)}>{own.displayName}</p>
        {own.businessNo !== null && <span {...stylex.props(styles.under)}>{own.businessNo}</span>}
        {own.unit !== null && (
          <span
            title={own.unitLineage.map(({ name }) => name).join(' / ')}
            {...stylex.props(styles.under)}
          >
            {own.unit.name}
          </span>
        )}
      </div>
    </div>
  )
}
