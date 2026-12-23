import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { Overview as Work } from '../view.ts'
import { ObjectName } from './Steps.tsx'
import { shared } from './shared.styles.ts'

const s = stylex.create({
  terms: { display: 'flex', flexDirection: 'column', gap: 18, margin: 0 },
  term: { display: 'flex', flexDirection: 'column', gap: 4 },
  termName: { fontSize: 12, fontWeight: 500, color: t.mutedForeground },
  termValue: { margin: 0, lineHeight: 1.6 },
  // their own words, which can be a whole document
  goal: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 4,
    overflow: 'hidden',
    whiteSpace: 'pre-line',
    overflowWrap: 'anywhere',
  },
  line: { gap: 8, minHeight: 30, flexWrap: 'wrap' },
  grant: { gap: 12 },
  key: { flexShrink: 0 },
  sectionList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    margin: 0,
    padding: 0,
    listStyle: 'none',
  },
})

// The whole task at a glance: what it is for, what came of it, what was
// decided, what was brought, and what may go on without asking.
export function Overview({
  work,
  revoking,
  onRevoke,
}: {
  work: Work
  revoking: boolean
  onRevoke: (change: number) => void
}) {
  const { goal, results, decisions, sources, grants } = work
  return (
    <div {...stylex.props(shared.scroll)} data-testid="assistant-work">
      <dl {...stylex.props(s.terms)}>
        {goal && (
          <div {...stylex.props(s.term)}>
            <dt {...stylex.props(s.termName)}>{m.workGoal()}</dt>
            <dd {...stylex.props(s.termValue, s.goal)}>{goal}</dd>
          </div>
        )}
        {results.length > 0 && (
          <div {...stylex.props(s.term)}>
            <dt {...stylex.props(s.termName)}>{m.workResults()}</dt>
            {results.map(({ operation, objects, note }, i) => (
              <dd key={i} {...stylex.props(shared.pair, s.termValue)}>
                <span {...stylex.props(shared.row, s.line)}>
                  <span {...stylex.props(shared.stepWords)}>{operation}</span>
                  {objects.map((object, at) => (
                    <ObjectName key={at} object={object} />
                  ))}
                </span>
                {note && <span {...stylex.props(shared.question)}>{note}</span>}
              </dd>
            ))}
          </div>
        )}
        {grants.length > 0 && (
          <div {...stylex.props(s.term)} data-testid="assistant-grants">
            <dt {...stylex.props(s.termName)}>{m.workGrants()}</dt>
            {grants.map(({ change, operation, object }) => (
              <dd key={change} {...stylex.props(shared.row, s.termValue, s.grant)}>
                <span {...stylex.props(shared.grow)}>
                  {object === null
                    ? m.grantAll({ operation })
                    : m.grantOnly({ operation, name: object })}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={revoking}
                  {...stylex.props(s.key)}
                  onClick={() => onRevoke(change)}
                >
                  {m.revoke()}
                </Button>
              </dd>
            ))}
          </div>
        )}
        {decisions.length > 0 && (
          <div {...stylex.props(s.term)}>
            <dt {...stylex.props(s.termName)}>{m.workDecisions()}</dt>
            <dd {...stylex.props(s.termValue)}>
              <ul {...stylex.props(s.sectionList)}>
                {decisions.map((x, i) => (
                  <li key={i} {...stylex.props(shared.pair)}>
                    <span {...stylex.props(shared.question)}>{x.statement}</span>
                    <span {...stylex.props(shared.reply)}>{x.evidence}</span>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        )}
        {sources.length > 0 && (
          <div {...stylex.props(s.term)}>
            <dt {...stylex.props(s.termName)}>{m.workSources()}</dt>
            {sources.map((name, i) => (
              <dd key={i} {...stylex.props(s.termValue)}>
                {name}
              </dd>
            ))}
          </div>
        )}
      </dl>
      {!goal && [results, grants, decisions, sources].every((list) => list.length === 0) && (
        <p {...stylex.props(shared.quiet)}>{m.workEmpty()}</p>
      )}
    </div>
  )
}
