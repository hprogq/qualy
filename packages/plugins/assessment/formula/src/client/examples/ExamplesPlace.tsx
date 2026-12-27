import * as stylex from '@stylexjs/stylex'
import { useState, type ReactNode } from 'react'
import { setLayoutPreference, useLayoutPreference } from '@qualy/ui/layout-preferences'
import { Nothing } from '@qualy/ui/nothing'
import { Switch } from '@qualy/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { DraftExample } from '../draft/content.ts'
import { AskKey } from '../workbench/AskKey.tsx'
import type { Bench } from '../workbench/bench.ts'
import { DraftEnds, type DraftEnd } from '../workbench/DraftEnds.tsx'
import { Work } from '../workbench/Frame.tsx'
import { WorkHead } from '../workbench/WorkHead.tsx'
import { ExamplesTable } from './ExamplesTable.tsx'
import * as m from '#messages'

const styles = stylex.create({
  filter: { marginInlineEnd: 6 },
  notes: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
    marginInlineEnd: 6,
    fontSize: 13,
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    cursor: 'pointer',
  },
  spare: { display: { default: 'inline', '@container head (max-width: 900px)': 'none' } },
})

/** the examples on a page of their own, where there is room for what each parameter is about */
export function ExamplesPlace({
  bench,
  end,
  notices,
  failingOnly,
  onFailingOnly,
  onTry,
}: {
  readonly bench: Bench
  readonly end: DraftEnd
  readonly notices: ReactNode
  readonly failingOnly: boolean
  readonly onFailingOnly: (only: boolean) => void
  readonly onTry: (example: DraftExample) => void
}) {
  const { asking, formula, standing, tried, draft } = bench
  const { examples } = draft.content
  const notes = !useLayoutPreference('workbench-notes-hidden')
  const isFailing = (key: string) => tried.get(key)?.verdict === 'failed'
  // What is being put right stays in the list although it passes by now: it
  // was only opened on what failed at that moment.
  const [opened, setOpened] = useState<ReadonlySet<string> | null>(null)
  const listed = (key: string) => isFailing(key) || opened?.has(key) === true
  const only = failingOnly ? listed : undefined
  const none = failingOnly && !examples.some(({ key }) => listed(key))
  return (
    <Work
      head={
        <WorkHead
          of={formula.name}
          title={m.editor_tests()}
          tools={
            <>
              <ToggleGroup
                size="line"
                aria-label={m.examples_filter()}
                value={failingOnly ? 'failing' : 'all'}
                onValueChange={(next) => {
                  setOpened(new Set(examples.flatMap(({ key }) => (isFailing(key) ? [key] : []))))
                  onFailingOnly(next === 'failing')
                }}
                xstyle={styles.filter}
              >
                <ToggleGroupItem value="all">
                  {m.examples_all({ count: examples.length })}
                </ToggleGroupItem>
                <ToggleGroupItem value="failing">
                  {m.examples_failingOnly({ count: standing.failing })}
                </ToggleGroupItem>
              </ToggleGroup>
              {asking !== null && (
                <>
                  {standing.failing > 0 && <AskKey ask="mend" asking={asking} shortens />}
                  <AskKey ask="examples" asking={asking} shortens />
                </>
              )}
            </>
          }
        >
          <label {...stylex.props(styles.notes)}>
            <span {...stylex.props(styles.spare)}>{m.examples_notes()}</span>
            <Switch
              aria-label={m.examples_notes()}
              checked={notes}
              onCheckedChange={(shown) => setLayoutPreference('workbench-notes-hidden', !shown)}
            />
          </label>
          <DraftEnds bench={bench} end={end} />
        </WorkHead>
      }
      notices={notices}
    >
      {none ? (
        <Nothing state="clear" fills title={m.examples_noneFailing()} />
      ) : (
        <ExamplesTable bench={bench} own notes={notes} only={only} onTry={onTry} />
      )}
    </Work>
  )
}
