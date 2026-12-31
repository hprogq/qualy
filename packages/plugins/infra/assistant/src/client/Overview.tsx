import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FileTextIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { NamedIcon } from '@qualy/ui/named-icon'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { shared } from './shared.styles.ts'
import { ObjectName } from './Steps.tsx'
import { useTalk } from './talk.ts'

const s = stylex.create({
  work: { paddingBlock: '4px 20px' },
  part: {
    marginBlockStart: { default: 20, ':first-child': 0 },
    paddingBlockStart: { default: 18, ':first-child': 0 },
    borderBlockStartWidth: { default: 1, ':first-child': 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: t.divider,
  },
  name: {
    margin: 0,
    marginBlockEnd: 6,
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 400,
    color: t.mutedForeground,
  },
  // their own words, which can be a whole document
  goal: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 4,
    margin: 0,
    overflow: 'hidden',
    fontSize: 15,
    lineHeight: '25px',
    whiteSpace: 'pre-line',
    overflowWrap: 'anywhere',
  },
  list: { margin: 0, padding: 0, listStyleType: 'none' },
  line: { display: 'flex', minHeight: 34, alignItems: 'center', gap: 10 },
  icon: { width: 17, height: 17, flexShrink: 0, strokeWidth: 1.7, color: t.mutedForeground },
  did: { flexShrink: 0, color: t.mutedForeground },
  objects: { display: 'flex', minWidth: 0, flexWrap: 'wrap', columnGap: 10 },
  key: { height: 30, marginInlineStart: 'auto', paddingInline: 11, borderRadius: 8 },
  settled: { display: 'block', paddingBlock: '3px 7px' },
  asked: { display: 'block', fontSize: 13, lineHeight: '20px', color: t.mutedForeground },
  answer: { display: 'block', whiteSpace: 'pre-line' },
  nil: { margin: 0, color: t.mutedForeground },
})

const Part = ({
  name,
  testId,
  children,
}: {
  name: string
  testId?: string
  children: ReactNode
}) => (
  <section data-testid={testId} {...stylex.props(s.part)}>
    <h3 {...stylex.props(s.name)}>{name}</h3>
    {children}
  </section>
)

// The whole task at a glance: what it is for, what came of it, what may go on
// without asking, what was settled and what was brought.
export function Overview() {
  const { thread, changes } = useTalk()
  if (!thread) return null
  const { goal, results, decisions, sources, grants } = thread.overview
  return (
    <div data-tall="" data-testid="assistant-work" {...stylex.props(shared.body)}>
      <div {...stylex.props(s.work)}>
        {goal && (
          <Part name={m.workGoal()}>
            <p {...stylex.props(s.goal)}>{goal}</p>
          </Part>
        )}
        <Part name={m.workResults()}>
          {results.length === 0 ? (
            <p {...stylex.props(s.nil)}>{m.workEmpty()}</p>
          ) : (
            <ul {...stylex.props(s.list)}>
              {results.map(({ operation, objects }, at) => (
                <li key={at} {...stylex.props(s.line)}>
                  <NamedIcon name={objects[0].icon} className={stylex.props(s.icon).className} />
                  <span {...stylex.props(s.objects)}>
                    {objects.map((object, i) => (
                      <ObjectName key={i} object={object} />
                    ))}
                  </span>
                  <span {...stylex.props(s.did)}>{operation}</span>
                </li>
              ))}
            </ul>
          )}
        </Part>
        {grants.length > 0 && (
          <Part name={m.workGrants()} testId="assistant-grants">
            <ul {...stylex.props(s.list)}>
              {grants.map(({ change, operation, object }) => (
                <li key={change} {...stylex.props(s.line)}>
                  <span>
                    {object === null
                      ? m.grantAll({ operation })
                      : m.grantOnly({ operation, name: object })}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={changes.revoking}
                    {...stylex.props(s.key)}
                    onClick={() => changes.onRevoke(change)}
                  >
                    {m.revoke()}
                  </Button>
                </li>
              ))}
            </ul>
          </Part>
        )}
        <Part name={m.workDecisions()}>
          {decisions.length === 0 ? (
            <p {...stylex.props(s.nil)}>{m.workEmpty()}</p>
          ) : (
            <ul {...stylex.props(s.list)}>
              {decisions.map((one, at) => (
                <li key={at} {...stylex.props(s.settled)}>
                  <span {...stylex.props(s.asked)}>{one.statement}</span>
                  <span {...stylex.props(s.answer)}>{one.evidence}</span>
                </li>
              ))}
            </ul>
          )}
        </Part>
        {sources.length > 0 && (
          <Part name={m.workSources()}>
            <ul {...stylex.props(s.list)}>
              {sources.map((name, at) => (
                <li key={at} {...stylex.props(s.line)}>
                  <FileTextIcon size={17} aria-hidden {...stylex.props(s.icon)} />
                  <span {...stylex.props(shared.clip)}>{name}</span>
                </li>
              ))}
            </ul>
          </Part>
        )}
      </div>
    </div>
  )
}
