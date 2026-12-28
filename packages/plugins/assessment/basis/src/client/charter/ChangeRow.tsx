import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Clause } from '../api.ts'
import { ChangeLine, Differs, Now, Was } from '../kit/ChangeLine.tsx'
import { ClauseText } from '../kit/ClauseText.tsx'
import { clauseName } from './clause-names.ts'

// One clause that says something else than it did.

const styles = stylex.create({
  topic: { display: 'block', fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  gone: { color: tokens.mutedForeground },
})

type Said = Pick<Clause, 'label' | 'path' | 'seat' | 'origin' | 'topic' | 'body'>

const labelOf = (was: Said | null, now: Said | null): ReactNode => {
  const [before, after] = [was, now].map((one) => (one === null ? '' : clauseName(one)))
  if (was === null || now === null || before === after) return after || before
  return (
    <>
      <Was>{before}</Was>
      <Now>{after}</Now>
    </>
  )
}

export function ChangeRow({
  was,
  now,
  end,
}: {
  /** null for one that is new */
  readonly was: Said | null
  /** null for one that is gone */
  readonly now: Said | null
  readonly end?: ReactNode
}) {
  return (
    <ChangeLine
      testId="clause-change"
      how={was === null ? 'added' : now === null ? 'removed' : 'changed'}
      name={labelOf(was, now)}
      end={end}
    >
      <span {...stylex.props(styles.topic)}>{now?.topic || was?.topic}</span>
      {was !== null && now !== null ? (
        <Differs was={was.body} now={now.body} />
      ) : (
        <span {...stylex.props(now === null && styles.gone)}>
          <ClauseText body={(now ?? was)?.body ?? ''} />
        </span>
      )}
    </ChangeLine>
  )
}
