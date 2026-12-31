import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { FolioBody } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import type { Ask } from './asks.ts'
import { lines } from './line-styles.ts'
import { paperTable } from './shape.stylex.ts'
import type { PaperQuestion } from './tree.ts'
import type { PaperWork } from './use-paper.ts'
import type { Press } from './use-press.ts'
import { nameOf } from './words.ts'
import * as m from '#messages'

// The questions that were taken out of use, each with why, by whom and when.

const styles = stylex.create({
  columns: {
    gridTemplateColumns: {
      default: paperTable.stopped,
      [paperTable.narrow]: paperTable.stoppedNarrow,
    },
    columnGap: { default: 20, [paperTable.narrow]: 14 },
  },
  why: {
    paddingBlock: 11,
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
  },
  wide: { display: { default: 'block', [paperTable.narrow]: 'none' } },
  end: { justifySelf: 'end' },
})

export function StoppedPart({
  work,
  questions,
  press,
  ask,
}: {
  work: PaperWork
  questions: readonly PaperQuestion[]
  press: Press
  ask: Ask
}) {
  const { moment } = useWhen()
  return (
    <FolioBody data-testid="stopped-body">
      <div role="table" aria-label={m.items_statusVoided()} {...stylex.props(lines.room)}>
        <div role="row" {...stylex.props(lines.head, styles.columns)}>
          <span role="columnheader">{m.items_name()}</span>
          <span role="columnheader">{m.paper_stoppedWhy()}</span>
          <span role="columnheader" {...stylex.props(styles.wide)}>
            {m.paper_stoppedBy()}
          </span>
          <span role="columnheader" {...stylex.props(styles.wide)}>
            {m.paper_stoppedAt()}
          </span>
          <span role="columnheader" />
        </div>
        {questions.map(({ item, key, title }) => {
          if (item === null) return null
          const stopped = work.standing.get(item.id)?.stopped
          const shown = press.isOpen('item', key)
          const name = nameOf(title)
          return (
            <div
              key={key}
              role="row"
              data-line={key}
              onClick={(event) => press.at(event, { kind: 'item', key })}
              {...stylex.props(
                stylex.defaultMarker(),
                lines.row,
                styles.columns,
                lines.opens,
                shown && lines.open,
              )}
            >
              <span role="cell" {...stylex.props(lines.names)}>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  title={name}
                  {...stylex.props(lines.name, shown && lines.nameOpen)}
                >
                  {name}
                </button>
              </span>
              <span role="cell" {...stylex.props(styles.why)}>
                {item.voidReason}
              </span>
              <span role="cell" {...stylex.props(lines.cell, styles.wide)}>
                {stopped?.by}
              </span>
              <span role="cell" {...stylex.props(lines.cell, styles.wide)}>
                {stopped == null ? '' : moment(Date.parse(stopped.at))}
              </span>
              <span
                role="cell"
                onClick={(event) => event.stopPropagation()}
                {...stylex.props(styles.end)}
              >
                {!work.closed && (
                  <Button size="sm" variant="outline" onClick={() => ask({ kind: 'resume', item })}>
                    {m.items_restore()}
                  </Button>
                )}
              </span>
            </div>
          )
        })}
      </div>
    </FolioBody>
  )
}
