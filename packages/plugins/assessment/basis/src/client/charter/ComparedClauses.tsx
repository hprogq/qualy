import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { HandWaits } from '@qualy/ui/folio'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { ChangeRow } from './ChangeRow.tsx'
import type { Compared } from './use-compared.ts'
import * as m from '#messages'

const styles = stylex.create({
  none: {
    margin: 0,
    paddingBlock: 28,
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
    color: tokens.surfaceMutedForeground,
  },
})

/** the clauses two editions of a charter differ in, or why there are none to be seen */
export function ComparedClauses({
  of: { before, unread, read, same },
  children,
}: {
  readonly of: Compared
  /** what there is to know of them before they are read */
  readonly children?: ReactNode
}) {
  const failure = useLoadFailure()
  const { data, isError, error, refetch, isFetching } = read
  if (unread) return <p {...stylex.props(styles.none)}>{m.version_unread()}</p>
  if (before === undefined) return <p {...stylex.props(styles.none)}>{m.version_first()}</p>
  if (data === undefined) {
    return isError ? (
      <LoadFailure
        size="section"
        failure={failure.of(error)}
        onRetry={() => void refetch()}
        retrying={isFetching}
      />
    ) : (
      <HandWaits end={false} />
    )
  }
  return (
    <>
      {children}
      {same && <p {...stylex.props(styles.none)}>{m.version_same()}</p>}
      {data.changes.map(({ key, how, was, now }) => (
        <ChangeRow key={`${how} ${key}`} how={how} was={was} now={now} />
      ))}
    </>
  )
}
