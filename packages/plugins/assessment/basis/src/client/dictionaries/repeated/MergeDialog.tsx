import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { RadioGroup, RadioGroupItem } from '@qualy/ui/radio-group'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { DictionaryColumn, RepeatedName } from '../../api.ts'
import { cellWords } from '../../words/dictionary-words.ts'
import { disputedIn, saidIn, togetherOf } from './together.ts'
import * as m from '#messages'

const styles = stylex.create({
  asked: { display: 'grid', gap: 14 },
  one: {
    display: 'grid',
    gridTemplateColumns: 'minmax(72px, 116px) minmax(0, 1fr)',
    columnGap: 14,
    alignItems: 'start',
    fontSize: 14,
    lineHeight: '22px',
  },
  name: { paddingBlockStart: 1, color: tokens.mutedForeground, overflowWrap: 'anywhere' },
  ways: { gap: 6 },
  way: { display: 'flex', alignItems: 'flex-start', gap: 9, cursor: 'pointer' },
  // on the first line of what it chooses, however many there are
  seat: { display: 'flex', height: 22, flexShrink: 0, alignItems: 'center' },
  words: { minWidth: 0, overflowWrap: 'anywhere' },
})

/** which of two things stays, for every column in which rows of one name say two */
export function MergeDialog({
  group,
  columns,
  busy,
  onMerge,
  onClose,
}: {
  readonly group: RepeatedName
  readonly columns: readonly DictionaryColumn[]
  readonly busy: boolean
  readonly onMerge: (cells: Readonly<Record<string, string>>) => void
  readonly onClose: () => void
}) {
  const [chosen, setChosen] = useState<Readonly<Record<string, string>>>({})
  return (
    <FormDialog
      open
      restfulFocus
      title={m.dictionary_mergeTitle({ name: group.name })}
      description={m.dictionary_mergeHint()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button
            data-testid="rows-merge"
            disabled={busy}
            onClick={() => onMerge(togetherOf(columns, group.rows, chosen))}
          >
            {m.dictionary_merge()}
          </Button>
        </>
      }
    >
      <div {...stylex.props(styles.asked)}>
        {disputedIn(columns, group.rows).map((column) => {
          const said = saidIn(group.rows, column.key)
          return (
            <div key={column.key} {...stylex.props(styles.one)}>
              <span {...stylex.props(styles.name)}>{column.name}</span>
              <RadioGroup
                aria-label={column.name}
                value={chosen[column.key] ?? said[0]!}
                onValueChange={(cell) => setChosen((held) => ({ ...held, [column.key]: cell }))}
                xstyle={styles.ways}
              >
                {said.map((cell) => (
                  <label key={cell} {...stylex.props(styles.way)}>
                    <span {...stylex.props(styles.seat)}>
                      <RadioGroupItem value={cell} />
                    </span>
                    <span {...stylex.props(styles.words)}>{cellWords(column, cell)}</span>
                  </label>
                ))}
              </RadioGroup>
            </div>
          )
        })}
      </div>
    </FormDialog>
  )
}
