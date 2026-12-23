import * as stylex from '@stylexjs/stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { Work } from '../api.ts'
import { shared } from './shared.styles.ts'

const s = stylex.create({
  terms: { display: 'flex', flexDirection: 'column', gap: 18, margin: 0 },
  term: { display: 'flex', flexDirection: 'column', gap: 4 },
  termName: { fontSize: 12, fontWeight: 500, color: t.mutedForeground },
  termValue: { margin: 0, lineHeight: 1.6 },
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
// decided and what was brought.
export function Overview({ work }: { work: Work }) {
  return (
    <div {...stylex.props(shared.scroll)} data-testid="assistant-work">
      <dl {...stylex.props(s.terms)}>
        {work.goal && (
          <div {...stylex.props(s.term)}>
            <dt {...stylex.props(s.termName)}>{m.workGoal()}</dt>
            <dd {...stylex.props(s.termValue)}>{work.goal}</dd>
          </div>
        )}
        {work.progress.some((x) => x.object) && (
          <div {...stylex.props(s.term)}>
            <dt {...stylex.props(s.termName)}>{m.workResults()}</dt>
            {work.progress.map(
              (x) =>
                x.object && (
                  <dd key={x.messageId} {...stylex.props(shared.row, s.termValue)}>
                    <span {...stylex.props(shared.grow, shared.clip)}>{x.object.name}</span>
                    <span
                      {...stylex.props(
                        shared.badge,
                        (!x.status || x.status === 'applied' || x.status === 'auto-applied') &&
                          shared.green,
                        x.status === 'pending' && shared.amber,
                      )}
                    >
                      {x.status === 'auto-applied'
                        ? m.updatedTo({ version: x.object.version })
                        : x.status
                          ? {
                              pending: m.pending,
                              applied: m.applied,
                              declined: m.declined,
                              stale: m.stale,
                              expired: m.expired,
                            }[x.status]()
                          : m.created()}
                    </span>
                  </dd>
                ),
            )}
          </div>
        )}
        {work.decisions.length > 0 && (
          <div {...stylex.props(s.term)}>
            <dt {...stylex.props(s.termName)}>{m.workDecisions()}</dt>
            <dd {...stylex.props(s.termValue)}>
              <ul {...stylex.props(s.sectionList)}>
                {work.decisions.map((x, i) => (
                  <li key={i} {...stylex.props(shared.pair)}>
                    <span {...stylex.props(shared.question)}>{x.statement}</span>
                    <span {...stylex.props(shared.reply)}>{x.evidence}</span>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        )}
        {work.sources.length > 0 && (
          <div {...stylex.props(s.term)}>
            <dt {...stylex.props(s.termName)}>{m.workSources()}</dt>
            {work.sources.map((x, i) => (
              <dd key={i} {...stylex.props(s.termValue)}>
                {x.name}
              </dd>
            ))}
          </div>
        )}
      </dl>
      {!work.goal && !work.decisions.length && !work.sources.length && !work.progress.length && (
        <p {...stylex.props(shared.quiet)}>{m.workEmpty()}</p>
      )}
    </div>
  )
}
