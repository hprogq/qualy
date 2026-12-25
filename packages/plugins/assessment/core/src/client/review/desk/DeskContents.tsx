import { liveStateOf, LiveMark } from '@qualy/ui/live-mark'
import { ContentsHead, ContentsLine, ContentsList } from '@qualy/ui/folio'
import { QuestionLines } from '../../contents/QuestionLines.tsx'
import type { ReviewDesk } from './use-desk.ts'
import { useDeskGo } from './use-desk-go.ts'
import * as m from '#messages'

// What a reviewer may turn to: everything that waits, what they wait for
// themselves, what they have done, and the questions that come to them.

/** a count at the end of a line; none is told by the line being quiet */
const figure = (many: number) => m.queue_many({ count: many })

export function DeskContents({ work }: { work: ReviewDesk }) {
  const go = useDeskGo()
  const { place, desk } = work
  const state = liveStateOf(work.line)
  const everything = place.view === 'waiting' && place.itemId === null
  const manyOf = (item: { readonly id: string }) => work.waiting.get(item.id) ?? 0
  return (
    <>
      <ContentsHead
        title={m.review_tab()}
        note={
          state === null ? undefined : (
            <LiveMark
              state={state}
              {...(state === 'waiting' ? { hint: m.result_liveWaiting({ polling: 'yes' }) } : {})}
            >
              {m.result_live({ state })}
            </LiveMark>
          )
        }
      />
      <ContentsList label={m.review_tab()}>
        <ContentsLine
          id="waiting"
          name={m.queue_waiting()}
          figure={desk.data === undefined ? undefined : figure(desk.data.waiting)}
          chosen={everything}
          tall
          onPick={() => go('waiting')}
        />
        <ContentsLine
          id="asked"
          name={m.queue_asked()}
          {...(desk.data === undefined || desk.data.asked === 0
            ? {}
            : { figure: figure(desk.data.asked) })}
          chosen={place.view === 'asked'}
          tall
          onPick={() => go('asked')}
        />
        <ContentsLine
          id="done"
          name={m.queue_done()}
          chosen={place.view === 'done'}
          tall
          onPick={() => go('done')}
        />
        <QuestionLines
          tree={work.tree}
          chosen={place.view === 'waiting' ? place.itemId : null}
          quietOf={(item) => manyOf(item) === 0}
          figureOf={(item) => figure(manyOf(item))}
          sumOf={(items) => figure(items.reduce((sum, item) => sum + manyOf(item), 0))}
          onOpen={(item) => go('waiting', item.id)}
        />
      </ContentsList>
    </>
  )
}
