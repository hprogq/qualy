import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { administrativeItemsOf, type ItemDto } from '../entry/model.ts'
import { ImportFile } from './ImportFile.tsx'
import { ImportRows } from './ImportRows.tsx'
import { QuestionChoice, QuestionList } from './QuestionChoice.tsx'
import { useImport } from './use-import.ts'
import type { Office } from './use-office.ts'
import { WorkBody, WorkWindow } from '../choosing/WorkWindow.tsx'
import * as m from '#messages'

// Bringing a list of determinations in from a workbook, in one window: the
// template and the file on the left, what the file says on the right. All of
// it is taken in, or none.

const styles = stylex.create({
  file: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    paddingBlock: '20px 24px',
    paddingInlineStart: 26,
    paddingInlineEnd: 22,
  },
  // in the hand the file and what it says are read down one page
  page: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    gap: 26,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    paddingBlock: 16,
    paddingInline: layout.pageGutter,
  },
  first: {
    margin: 0,
    paddingBlock: 56,
    paddingInline: 24,
    textAlign: 'center',
    color: tokens.surfaceMutedForeground,
  },
})

function OnQuestion({
  work,
  item,
  onClose,
  onDone,
}: {
  work: Office
  item: ItemDto
  onClose: () => void
  onDone: (itemId: string) => void
}) {
  const phone = useIsMobile()
  const importing = useImport({
    batchId: work.batch.id,
    item,
    onDone: () => onDone(item.id),
  })
  const { wants, told } = importing
  const ready = wants === null
  const file = <ImportFile work={work} item={item} importing={importing} />
  const rows = <ImportRows importing={importing} />
  return (
    <WorkBody
      first={
        phone
          ? null
          : {
              name: m.office_listFile(),
              width: 312,
              body: <div {...stylex.props(styles.file)}>{file}</div>,
            }
      }
      second={{
        name: m.office_listContent(),
        body: phone ? (
          <div {...stylex.props(styles.page)}>
            {file}
            {importing.file !== null && rows}
          </div>
        ) : (
          rows
        ),
      }}
      foot={{
        says: ready ? m.office_comesToRecords({ count: told.rows.length }) : wants,
        ready,
        key: ready ? m.office_importKey({ count: told.rows.length }) : m.office_import(),
        disabled: !ready || importing.busy,
        onAct: importing.commit,
      }}
      onClose={onClose}
    />
  )
}

export function ImportDialog({
  open,
  work,
  itemId,
  onClose,
  onDone,
}: {
  open: boolean
  work: Office
  /** the question it is about; null for one to be chosen in it */
  itemId: string | null
  onClose: () => void
  /** records were brought in on this question */
  onDone: (itemId: string) => void
}) {
  const all = administrativeItemsOf(work.items)
  const [chosen, setChosen] = useState(itemId ?? (all.length === 1 ? all[0]!.id : null))
  const item = all.find((one) => one.id === chosen)
  const phone = useIsMobile()
  const [asking, setAsking] = useState(false)
  return (
    <WorkWindow
      open={open}
      testId="import-dialog"
      width="1040px"
      title={m.office_importTitle()}
      about={
        item !== undefined &&
        !asking && (
          <QuestionChoice
            work={work}
            itemId={item.id}
            onChoose={setChosen}
            onAsk={phone ? () => setAsking(true) : undefined}
          />
        )
      }
      onClose={onClose}
    >
      {item === undefined || asking ? (
        <WorkBody
          first={null}
          second={{
            name: m.office_chooseQuestion(),
            body: (
              <QuestionList
                wide
                work={work}
                itemId={item?.id ?? null}
                onChoose={(next) => {
                  setAsking(false)
                  setChosen(next)
                }}
              />
            ),
          }}
          foot={{
            says: m.office_wantsQuestion(),
            ready: false,
            key: m.office_import(),
            disabled: true,
            onAct: () => {},
          }}
          onClose={onClose}
        />
      ) : (
        // a file is filled in for one question; another one is another file
        <OnQuestion key={item.id} work={work} item={item} onClose={onClose} onDone={onDone} />
      )}
    </WorkWindow>
  )
}
