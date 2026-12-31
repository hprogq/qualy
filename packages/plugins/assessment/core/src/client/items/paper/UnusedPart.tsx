import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { FolioBody, FolioFoot, FootSpace } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { lines } from './line-styles.ts'
import { ScoredBy } from './ScoredBy.tsx'
import { paperTable } from './shape.stylex.ts'
import type { PaperQuestion } from './tree.ts'
import type { PaperWork } from './use-paper.ts'
import type { Press } from './use-press.ts'
import { usePublishing } from './use-publishing.ts'
import { byWords, groupNameOf, nameOf, stepsWords } from './words.ts'
import { caveatsOf, publishSays, usePicks } from './use-picks.ts'
import * as m from '#messages'

// The questions nobody can file under yet, to be put to use together. One with
// changes nobody has saved is left out until somebody says otherwise: what
// would be put to use is not what they last wrote.

const styles = stylex.create({
  columns: {
    gridTemplateColumns: {
      default: paperTable.unused,
      [paperTable.middling]: paperTable.unusedNarrow,
      [paperTable.narrow]: paperTable.unusedNarrow,
    },
    columnGap: { default: 20, [paperTable.middling]: 16, [paperTable.narrow]: 14 },
  },
  wide: {
    display: { default: 'block', [paperTable.middling]: 'none', [paperTable.narrow]: 'none' },
  },
  notes: { display: 'flex', minWidth: 0, flexWrap: 'wrap', columnGap: 10, paddingBlock: 6 },
  says: { fontSize: 13, color: tokens.mutedForeground },
})

export function UnusedPart({
  work,
  questions,
  press,
}: {
  work: PaperWork
  questions: readonly PaperQuestion[]
  press: Press
}) {
  const listed = useList()
  const picks = usePicks(questions)
  const { publish, running, at, of, refused } = usePublishing(work.refresh)
  const groupWords = (groupId: string) => {
    const group = work.tree.groupOf(groupId)
    return group === undefined || group.parentGroupId === null
      ? m.items_groupWhole()
      : groupNameOf(group.name)
  }
  return (
    <>
      <FolioBody data-testid="unused-body">
        <div role="table" aria-label={m.items_statusDraft()} {...stylex.props(lines.room)}>
          <div role="row" {...stylex.props(lines.head, styles.columns)}>
            <span role="columnheader">
              <Checkbox
                aria-label={m.phase_scopeSelectAll()}
                checked={picks.all}
                disabled={running || work.closed}
                onCheckedChange={(on) => picks.pickAll(on)}
              />
            </span>
            <span role="columnheader">{m.items_name()}</span>
            <span role="columnheader">{m.items_fieldGroup()}</span>
            <span role="columnheader">{m.items_scoringMethod()}</span>
            <span role="columnheader" {...stylex.props(styles.wide)}>
              {m.items_channels()}
            </span>
            <span role="columnheader" {...stylex.props(styles.wide)}>
              {m.items_structureColChain()}
            </span>
          </div>
          {questions.map((one) => {
            const { item, key } = one
            if (item === null) return null
            const name = nameOf(one.title)
            const shown = press.isOpen('item', key)
            const caveats = caveatsOf(work, one, refused)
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
                <span role="cell" onClick={(event) => event.stopPropagation()}>
                  <Checkbox
                    aria-label={m.paper_pick({ name })}
                    checked={picks.isPicked(one)}
                    disabled={running || work.closed}
                    onCheckedChange={(on) => picks.pick(one, on)}
                  />
                </span>
                <span role="cell" {...stylex.props(styles.notes)}>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    title={name}
                    {...stylex.props(lines.name, shown && lines.nameOpen)}
                  >
                    {name}
                  </button>
                  {caveats.length > 0 && (
                    <span {...stylex.props(lines.due, styles.says)}>{listed(caveats)}</span>
                  )}
                </span>
                <span role="cell" {...stylex.props(lines.cell)}>
                  {groupWords(item.scoreGroupId)}
                </span>
                <span role="cell" {...stylex.props(lines.cell)}>
                  <ScoredBy batchId={work.batchId} item={item} />
                </span>
                <span role="cell" {...stylex.props(lines.cell, styles.wide)}>
                  {byWords(item)}
                </span>
                <span role="cell" {...stylex.props(lines.cell, styles.wide)}>
                  {stepsWords(item)}
                </span>
              </div>
            )
          })}
        </div>
      </FolioBody>
      {!work.closed && (
        <FolioFoot>
          <FootSpace>
            <span {...stylex.props(styles.says)}>{publishSays(work)}</span>
          </FootSpace>
          <Button
            data-testid="publish-picked"
            disabled={running || picks.picked.length === 0}
            onClick={() => publish(picks.picked.map(({ id }) => id))}
          >
            {running
              ? m.items_publishingCount({ at, total: of })
              : m.items_publishCount({ count: picks.picked.length })}
          </Button>
        </FolioFoot>
      )}
    </>
  )
}
