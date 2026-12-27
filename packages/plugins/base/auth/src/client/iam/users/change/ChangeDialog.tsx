import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { ToldNote } from '@qualy/ui/folio'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useLoadFailure } from '@qualy/web-runtime'
import { MAX_CHANGED } from '../../../../api/people.ts'
import type { Change } from './use-change.ts'
import { refusalWords } from './words.ts'
import * as m from '#messages'

// The window some people are changed in: what is to become of them, what that
// comes to, and who of them it cannot be done to.

/** as many of the ones who cannot be changed as are named */
const NAMED = 6

const styles = stylex.create({
  effects: {
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr)',
    columnGap: 18,
    rowGap: 10,
    margin: 0,
    fontSize: 14,
    lineHeight: '21px',
  },
  // under the fields it is about
  under: {
    paddingBlockStart: 14,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  effect: { display: 'contents' },
  name: { color: tokens.mutedForeground },
  says: { minWidth: 0, margin: 0 },
  due: { color: tokens.warningForeground },
  refused: { display: 'block' },
  why: { color: tokens.mutedForeground },
})

export function Effects({
  change,
  under = false,
  children,
}: {
  change: Change
  /** it stands under fields of the same window */
  under?: boolean
  /** a line of the window's own among them */
  children?: ReactNode
}) {
  if (change.effects.length === 0 && !change.asking && children === undefined) return null
  return (
    <dl
      data-testid="change-effects"
      aria-busy={change.asking}
      {...stylex.props(styles.effects, under && styles.under)}
    >
      {change.effects.map(({ key, label, says, due }) => (
        <div key={key} data-effect={key} {...stylex.props(styles.effect)}>
          <dt {...stylex.props(styles.name)}>{label}</dt>
          <dd {...stylex.props(styles.says, due && styles.due)}>{says}</dd>
        </div>
      ))}
      {children}
      {change.effects.length === 0 && change.asking && (
        <div {...stylex.props(styles.effect)}>
          <dt>
            <Skeleton height={16} width={56} />
          </dt>
          <dd {...stylex.props(styles.says)}>
            <Skeleton height={16} width="60%" />
          </dd>
        </div>
      )}
    </dl>
  )
}

/** one line among the effects, for a choice that goes with them */
export function EffectLine({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div {...stylex.props(styles.effect)}>
      <dt {...stylex.props(styles.name)}>{name}</dt>
      <dd {...stylex.props(styles.says)}>{children}</dd>
    </div>
  )
}

export function ChangeDialog({
  open,
  title,
  description,
  act,
  danger = false,
  wide = false,
  change,
  wants = false,
  people,
  onClose,
  children,
}: {
  open: boolean
  title: string
  description?: ReactNode
  /** what is done, on its key */
  act: string
  danger?: boolean
  wide?: boolean
  change: Change
  /** something has still to be chosen */
  wants?: boolean
  /** how many it was asked for */
  people: number
  onClose: () => void
  children?: ReactNode
}) {
  const failures = useLoadFailure()
  const { refusals, left, over, failed } = change
  return (
    <FormDialog
      open={open}
      restfulFocus
      size={wide ? 'medium' : 'default'}
      title={title}
      {...(description === undefined ? {} : { description })}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            variant={danger ? 'destructive' : 'default'}
            data-testid="change-act"
            disabled={wants || !change.ready || change.pending}
            onClick={change.act}
          >
            {refusals.length > 0 && left.length > 0
              ? m.change_rest({ act, count: left.length })
              : act}
          </Button>
        </>
      }
    >
      {children}
      {over && <ToldNote due>{m.change_over({ count: MAX_CHANGED })}</ToldNote>}
      {failed !== null && <ToldNote due>{failures.of(failed).title}</ToldNote>}
      {refusals.length > 0 && (
        <ToldNote due data-testid="change-refused">
          {people === 1
            ? refusalWords(refusals[0]!.refusal)
            : m.change_refused({ count: refusals.length })}
          {people > 1 &&
            refusals.slice(0, NAMED).map((one) => (
              <span key={one.userId} {...stylex.props(styles.refused)}>
                {one.displayName}{' '}
                <span {...stylex.props(styles.why)}>{refusalWords(one.refusal)}</span>
              </span>
            ))}
          {refusals.length > NAMED && (
            <span {...stylex.props(styles.refused, styles.why)}>
              {m.change_refusedMore({ count: refusals.length - NAMED })}
            </span>
          )}
        </ToldNote>
      )}
    </FormDialog>
  )
}
