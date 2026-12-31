import * as stylex from '@stylexjs/stylex'
import { Folded } from '@qualy/ui/folded'
import { hasTable, Passage } from '@qualy/ui/passage'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import type { ProposedQuestion } from '../../../surfaces.ts'
import { Part } from './Part.tsx'
import * as m from '#messages'

// What a proposed question was made from, for whoever holds the two against
// each other: every passage word for word, under what it was found in.

const styles = stylex.create({
  list: { margin: 0, padding: 0, listStyle: 'none' },
  one: { marginBlockStart: { default: 18, ':first-child': 0 } },
  from: {
    margin: 0,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
  },
  name: { margin: 0, fontWeight: 600, overflowWrap: 'anywhere' },
  words: {
    marginBlockStart: 3,
    color: tokens.surfaceMutedForeground,
    lineHeight: { default: '23px', [breakpoints.phone]: '26px' },
  },
})

export function Grounds({ grounds }: Pick<ProposedQuestion, 'grounds'>) {
  return (
    <ul {...stylex.props(styles.list)}>
      {grounds.map(({ name, from, text }, at) => {
        const before = grounds[at - 1]
        // said once for all that stand in the same
        const same = before !== undefined && before.from === from && before.name === name
        return (
          <li key={at} {...stylex.props(styles.one)}>
            {from !== null && from !== before?.from && <p {...stylex.props(styles.from)}>{from}</p>}
            {!same && <p {...stylex.props(styles.name)}>{name ?? m.question_groundsOwn()}</p>}
            {hasTable(text) ? (
              <div {...stylex.props(styles.words)}>
                <Passage narrow text={text} />
              </div>
            ) : (
              <Folded
                keyed
                text={text}
                lines={8}
                room={38}
                words={{ more: commonMessages.action_unfold(), less: commonMessages.action_fold() }}
                xstyle={styles.words}
              />
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function GroundsPart({ grounds }: Pick<ProposedQuestion, 'grounds'>) {
  if (grounds.length === 0) return null
  return (
    <Part name={m.question_grounds()} data-testid="question-grounds">
      <Grounds grounds={grounds} />
    </Part>
  )
}
