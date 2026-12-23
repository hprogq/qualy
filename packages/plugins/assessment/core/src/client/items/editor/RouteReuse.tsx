import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, ChevronRightIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'

import type { ItemOptions } from '../options.ts'
import type { StageDraft } from '../StageSheet.tsx'
import { routeKeyOf, type RouteInUse } from './routes.ts'
import type { Question } from './use-question.ts'
import { stepName, whoTakes } from './words.ts'
import * as m from '#messages'

// The ways through review the round already has, to be taken over whole.
//
// Each is told by its two routes and by the questions that go by it, which
// is how somebody who set the others up thinks of it: the one the contests
// use. Taking one replaces both routes of this question; it asks first only
// where what stands there now is nowhere else in the round, since anything
// that is can be picked from the same list again.

const styles = stylex.create({
  panel: {
    padding: 0,
    gap: 0,
    maxWidth: 'calc(100vw - 24px)',
    maxHeight: 'min(32rem, calc(100dvh - 24px))',
    overflow: 'hidden',
  },
  head: {
    display: 'flex',
    alignItems: 'center',
    minHeight: 44,
    flexShrink: 0,
    paddingInline: 14,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    fontSize: 13.5,
    fontWeight: 600,
  },
  list: {
    minHeight: 0,
    margin: 0,
    padding: 0,
    listStyleType: 'none',
    maxHeight: 'min(60dvh, 26rem)',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
  },
  item: {
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  option: {
    display: 'grid',
    width: '100%',
    gridTemplateColumns: 'auto minmax(0, 1fr) 14px',
    columnGap: 12,
    rowGap: 6,
    paddingInline: 14,
    paddingBlock: 12,
    borderWidth: 0,
    fontFamily: 'inherit',
    fontSize: 13,
    lineHeight: 1.5,
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 55%, transparent)`,
    },
    cursor: 'pointer',
  },
  label: { gridColumn: '1', fontSize: 12, lineHeight: '20px', color: tokens.mutedForeground },
  steps: { gridColumn: '2', display: 'flex', minWidth: 0, flexWrap: 'wrap', columnGap: 4 },
  step: { display: 'inline-flex', minWidth: 0, alignItems: 'center', gap: 4 },
  words: { minWidth: 0, overflowWrap: 'anywhere' },
  who: { color: tokens.mutedForeground },
  unset: { color: tokens.mutedForeground },
  arrow: { width: 12, height: 12, flexShrink: 0, color: tokens.mutedForeground },
  used: {
    gridColumn: '2',
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  mark: { gridColumn: '3', gridRow: '1', width: 14, height: 14, alignSelf: 'center' },
})

export function RouteReuse({
  question,
  routes,
  options,
}: {
  question: Question
  /** the ways the round's other questions go */
  routes: readonly RouteInUse[]
  options: ItemOptions
}) {
  const [open, setOpen] = useState(false)
  if (routes.length === 0) return null
  const { stages } = question.draft
  const current = routeKeyOf(stages)
  const take = (route: RouteInUse) => {
    setOpen(false)
    if (route.key === current) return
    if (stages.length === 0 || routes.some((one) => one.key === current)) {
      question.takeRoute(route.stages)
    } else question.setAsk({ kind: 'replace-route', stages: route.stages })
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" data-testid="route-reuse">
          {m.items_routeReuse()}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="end"
        sideOffset={8}
        width={420}
        fitViewport
        aria-label={m.items_routeReuseTitle()}
        xstyle={styles.panel}
      >
        <div {...stylex.props(styles.head)}>{m.items_routeReuseTitle()}</div>
        <ul {...stylex.props(styles.list)} data-testid="route-choices">
          {routes.map((route) => (
            <li key={route.key} {...stylex.props(styles.item, stylex.defaultMarker())}>
              <button
                type="button"
                {...stylex.props(styles.option)}
                aria-current={route.key === current ? 'true' : undefined}
                onClick={() => take(route)}
                data-testid="route-choice"
                data-questions={route.questions.length}
              >
                <Chain
                  label={m.items_reviewChain()}
                  stages={route.stages.filter((one) => one.chain === 'normal')}
                  options={options}
                />
                <Chain
                  label={m.items_escalationTitle()}
                  stages={route.stages.filter((one) => one.chain === 'escalation')}
                  options={options}
                />
                <span {...stylex.props(styles.used)}>
                  {m.items_routeUsedBy({
                    title: route.questions[0]?.title ?? '',
                    count: route.questions.length,
                  })}
                </span>
                {route.key === current && (
                  <span {...stylex.props(styles.mark)}>
                    <CheckIcon aria-hidden width={14} height={14} />
                    <VisuallyHidden>{m.items_routeCurrent()}</VisuallyHidden>
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}

/** one route in a line: its steps in order, each with who takes it */
function Chain({
  label,
  stages,
  options,
}: {
  label: string
  stages: readonly StageDraft[]
  options: ItemOptions
}) {
  return (
    <>
      <span {...stylex.props(styles.label)}>{label}</span>
      <span {...stylex.props(styles.steps)}>
        {stages.length === 0 ? (
          <span {...stylex.props(styles.unset)}>{m.items_routeUnset()}</span>
        ) : (
          stages.map((stage, index) => (
            <span key={stage.key} {...stylex.props(styles.step)}>
              <span {...stylex.props(styles.words)}>
                {m.items_routeStep({ name: stepName(stage), who: whoTakes(stage, options) })}
              </span>
              {/* after the step, so that a line begins with one wherever it breaks */}
              {index < stages.length - 1 && (
                <ChevronRightIcon aria-hidden {...stylex.props(styles.arrow)} />
              )}
            </span>
          ))
        )}
      </span>
    </>
  )
}
