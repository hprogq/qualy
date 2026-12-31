import * as stylex from '@stylexjs/stylex'
import type { MouseEvent } from 'react'
import { FolioLevel, FolioSheet } from '@qualy/ui/folio'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { usePageQueryState } from '@qualy/web-runtime'
import { BackToContents } from '../../../contents/BackToContents.tsx'
import { useStepInto } from '../../../contents/use-step-into.ts'
import { leafName } from '../parts.ts'
import type { Setup } from '../setup.ts'
import { VersionLine } from '../versions/VersionsPage.tsx'
import { useVersionPages } from '../versions/use-version-pages.tsx'
import * as m from '#messages'

// The versions of a question in the hand: the list of them, and one of them
// a level deeper, which the browser's own way back leaves as well.

const styles = stylex.create({
  list: { margin: 0, padding: 0, paddingBlock: '6px 24px', listStyle: 'none' },
  view: { paddingBlock: '18px 34px', paddingInline: layout.pageGutter },
  older: { paddingInline: layout.pageGutter },
})

export function VersionsHand({
  setup,
  onBack,
}: {
  setup: Setup
  /** takes the step back to the pages of the question, where there is one */
  onBack: (event: MouseEvent<HTMLElement>) => void
}) {
  const { work, question } = setup
  const { item, draft } = question
  const { rows, viewOf, none, asks, older } = useVersionPages(setup)
  const [version, setVersion] = usePageQueryState('version', '', { history: 'push' })
  const at = rows.find(({ key }) => key === version)
  const step = useStepInto(at !== undefined)
  const title = draft.title.trim() === '' ? m.items_untitled() : draft.title.trim()
  /** what it was opened for is gone, or stands at the top of the list now */
  const leave = () => setVersion('')
  const search = { question: item?.id ?? setup.composing }
  return (
    <FolioSheet
      label={leafName('versions')}
      level={
        <FolioLevel
          back={(key) =>
            at === undefined ? (
              <BackToContents
                page="assessment/batch-items"
                batchId={work.batchId}
                search={{ ...search, panel: 'home' }}
                label={m.setup_backToPages()}
                onPress={onBack}
                {...key}
              />
            ) : (
              <BackToContents
                page="assessment/batch-items"
                batchId={work.batchId}
                search={{ ...search, panel: 'versions' }}
                label={m.setup_versions()}
                onPress={step.back}
                {...key}
              />
            )
          }
          name={at?.name ?? leafName('versions')}
          crumb={title}
        />
      }
    >
      {none !== null ? (
        none
      ) : at === undefined ? (
        <>
          <ol aria-label={m.items_versions()} {...stylex.props(styles.list)}>
            {rows.map((row, index) => (
              <VersionLine
                key={row.key}
                row={row}
                chosen={false}
                last={index === rows.length - 1}
                onLook={() => {
                  step.into()
                  setVersion(row.key)
                }}
              />
            ))}
          </ol>
          {older !== false && <div {...stylex.props(styles.older)}>{older}</div>}
        </>
      ) : (
        <div data-testid="version-view" {...stylex.props(styles.view)}>
          {viewOf(at.key, leave)}
        </div>
      )}
      {asks(leave)}
    </FolioSheet>
  )
}
