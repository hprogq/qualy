import { useId, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon, XIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import { SUMMARY_FIELDS_MOST } from '../../../entry/summary.ts'
import { ProblemLine, Setting } from './Rows.tsx'
import { type Question } from './use-question.ts'
import { problemWords } from './words.ts'
import * as m from '#messages'

// Which fields a list tells one record from another by.
//
// It is about the form, so it stands on the form's own card, always in the
// open: the names in the order a list shows them. Left alone, a list takes
// the first few fields; choosing takes those over as a choice of one's own,
// each of which can be put aside, moved or joined by another.

const styles = stylex.create({
  line: {
    display: 'flex',
    minWidth: 0,
    minHeight: 34,
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  chip: {
    display: 'inline-flex',
    maxWidth: '100%',
    height: 26,
    alignItems: 'center',
    gap: 4,
    paddingInline: 9,
    borderRadius: tokens.radiusMd,
    fontSize: 12.5,
    backgroundColor: tokens.surfaceMuted,
    color: tokens.foreground,
  },
  chipHeld: { paddingRight: 3, cursor: { default: 'grab', ':active': 'grabbing' } },
  markBefore: { boxShadow: `-3px 0 0 0 ${tokens.primary}` },
  markAfter: { boxShadow: `3px 0 0 0 ${tokens.primary}` },
  name: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  remove: {
    display: 'inline-flex',
    width: 20,
    height: 20,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 0,
    borderWidth: 0,
    borderRadius: tokens.radiusSm,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    cursor: 'pointer',
  },
  add: {
    fontFamily: 'inherit',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: tokens.border,
    backgroundColor: 'transparent',
    color: {
      default: tokens.mutedForeground,
      ':hover:not(:disabled)': tokens.foreground,
      ':disabled': `color-mix(in oklab, ${tokens.mutedForeground} 50%, transparent)`,
    },
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  quiet: { fontSize: 12.5, color: tokens.mutedForeground },
  spacer: { flexGrow: 1 },
  icon: { width: 12, height: 12 },
})

const CARRIED = 'qualy/summary-field'

export function SummaryChoice({ question }: { question: Question }) {
  const seat = useId()
  const { draft } = question
  const [drop, setDrop] = useState<{ id: string; edge: 'before' | 'after' } | null>(null)
  const problem = question.problems.find((one) => one.block === 'summary')
  const named = (label: string) => (label.trim() === '' ? m.items_fieldUnnamed() : label)
  // a file and a yes or no say nothing a list could tell records apart by
  const eligible = draft.fields.filter((one) => one.type !== 'attachment' && one.type !== 'boolean')
  if (eligible.length === 0) return null
  const chosen = draft.summaryFieldIds.flatMap((id) => {
    const found = eligible.find((one) => one.id === id)
    return found === undefined ? [] : [found]
  })
  const custom = chosen.length > 0
  const shown = custom ? chosen : eligible.slice(0, SUMMARY_FIELDS_MOST)
  const others = eligible.filter((one) => !shown.includes(one))
  const full = chosen.length >= SUMMARY_FIELDS_MOST
  const elect = (ids: string[]) => question.patch({ summaryFieldIds: ids })
  const move = (dragged: string, target: string, edge: 'before' | 'after') => {
    if (dragged === target) return
    const order = chosen.map((one) => one.id).filter((id) => id !== dragged)
    const at = order.indexOf(target)
    order.splice(edge === 'before' ? at : at + 1, 0, dragged)
    elect(order)
  }
  const edgeOf = (event: React.DragEvent) => {
    const box = event.currentTarget.getBoundingClientRect()
    return event.clientX < box.left + box.width / 2 ? ('before' as const) : ('after' as const)
  }
  return (
    <Setting
      label={m.items_summaryBlock()}
      labelId={`${seat}-label`}
      block="summary"
      testId="summary-block"
      hint={m.items_summarySectionHint()}
    >
      <div
        role="group"
        aria-labelledby={`${seat}-label`}
        data-custom={custom}
        {...stylex.props(styles.line)}
      >
        {shown.map((one) =>
          custom ? (
            <span
              key={one.id}
              data-testid="summary-row"
              data-field-id={one.id}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData(CARRIED, one.id)
                event.dataTransfer.effectAllowed = 'move'
              }}
              onDragEnd={() => setDrop(null)}
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes(CARRIED)) return
                event.preventDefault()
                setDrop({ id: one.id, edge: edgeOf(event) })
              }}
              onDragLeave={() => setDrop((mark) => (mark?.id === one.id ? null : mark))}
              onDrop={(event) => {
                event.preventDefault()
                setDrop(null)
                const dragged = event.dataTransfer.getData(CARRIED)
                if (dragged !== '') move(dragged, one.id, edgeOf(event))
              }}
              {...stylex.props(
                styles.chip,
                styles.chipHeld,
                drop?.id === one.id &&
                  (drop.edge === 'before' ? styles.markBefore : styles.markAfter),
              )}
            >
              <span {...stylex.props(styles.name)}>{named(one.label)}</span>
              <button
                type="button"
                aria-label={m.items_summaryRemoveOf({ name: named(one.label) })}
                {...stylex.props(styles.remove)}
                onClick={() =>
                  elect(chosen.filter((other) => other !== one).map((other) => other.id))
                }
              >
                <XIcon aria-hidden {...stylex.props(styles.icon)} />
              </button>
            </span>
          ) : (
            <span key={one.id} data-testid="summary-auto-row" {...stylex.props(styles.chip)}>
              <span {...stylex.props(styles.name)}>{named(one.label)}</span>
            </span>
          ),
        )}
        {custom &&
          others.map((one) => (
            <button
              key={one.id}
              type="button"
              disabled={full}
              data-testid="summary-add"
              data-field-id={one.id}
              onClick={() => elect([...chosen.map((other) => other.id), one.id])}
              {...stylex.props(styles.chip, styles.add)}
            >
              <PlusIcon aria-hidden {...stylex.props(styles.icon)} />
              <span {...stylex.props(styles.name)}>{named(one.label)}</span>
            </button>
          ))}
        <span {...stylex.props(styles.spacer)} />
        {custom ? (
          <Button variant="ghost" size="sm" onClick={() => elect([])}>
            {m.items_summaryReset()}
          </Button>
        ) : (
          <>
            <span {...stylex.props(styles.quiet)}>{m.items_summaryAuto()}</span>
            <Button
              variant="ghost"
              size="sm"
              data-testid="summary-choose"
              onClick={() => elect(shown.map((one) => one.id))}
            >
              {m.items_summaryChoose()}
            </Button>
          </>
        )}
      </div>
      {problem !== undefined && (
        <ProblemLine testId="summary-problem" code={problem.code}>
          {problemWords(problem)}
        </ProblemLine>
      )}
    </Setting>
  )
}
