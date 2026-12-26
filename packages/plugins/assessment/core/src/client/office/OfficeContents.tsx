import * as stylex from '@stylexjs/stylex'
import { liveStateOf, LiveMark } from '@qualy/ui/live-mark'
import { CoverRing } from '@qualy/ui/ring'
import { ContentsHead, ContentsLine, ContentsList } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { HandQuestions, HandTiles } from '../contents/HandContents.tsx'
import { questionsIn } from '../contents/question-tree.ts'
import { QuestionLines } from '../contents/QuestionLines.tsx'
import type { ItemDto } from '../entry/model.ts'
import { VoidedTag } from '../round-claims/ClaimsContents.tsx'
import type { OfficeGo } from './use-office-go.ts'
import type { Office } from './use-office.ts'
import * as m from '#messages'

// The questions the office records on, each with how many people have
// something recorded and how many have nothing yet. Over them everything
// together, and each time the office did something.

const styles = stylex.create({
  figures: { display: 'flex', alignItems: 'baseline', justifyContent: 'flex-end' },
  figure: { width: 48, textAlign: 'end', color: tokens.mutedForeground },
  open: { color: tokens.mutedForeground },
  // in the hand who has none yet is what is looked for
  wanted: { fontWeight: 500, color: tokens.foreground },
  heads: { display: 'flex', justifyContent: 'flex-end' },
  head: { width: 48, textAlign: 'end', whiteSpace: 'nowrap' },
})

/** what the two figures at the end of every line count */
export function FigureHeads() {
  return (
    <span {...stylex.props(styles.heads)}>
      <span {...stylex.props(styles.head)}>{m.office_recorded()}</span>
      <span {...stylex.props(styles.head)}>{m.office_open()}</span>
    </span>
  )
}

export function OfficeLines({ work, go }: { work: Office; go: OfficeGo }) {
  const { place, contents, recorded, tree } = work
  const people = contents.data?.people
  const figures = (item: ItemDto) => {
    if (people === undefined) return null
    const many = recorded.get(item.id) ?? 0
    return (
      <span {...stylex.props(styles.figures)}>
        <span {...stylex.props(styles.figure)}>{m.queue_many({ count: many })}</span>
        {/* nobody waits for anything on a question that was withdrawn */}
        <span {...stylex.props(styles.figure, styles.open)}>
          {item.status === 'voided' ? null : m.queue_many({ count: Math.max(0, people - many) })}
        </span>
      </span>
    )
  }
  return (
    <>
      <ContentsLine
        id="all"
        name={m.office_all()}
        chosen={place.view === 'records' && place.itemId === null}
        tall
        strong
        onPick={() => go.toRecords(null, place.tab === 'open' ? 'records' : place.tab)}
      />
      <ContentsLine
        id="acts"
        name={m.office_acts()}
        figure={
          contents.data === undefined ? undefined : (
            <span {...stylex.props(styles.figure, styles.open)}>
              {m.queue_many({ count: contents.data.acts })}
            </span>
          )
        }
        chosen={place.view === 'acts'}
        tall
        onPick={() => go.toActs()}
      />
      <QuestionLines
        tree={tree}
        chosen={place.view === 'records' ? place.itemId : null}
        quietOf={() => false}
        figureOf={figures}
        // people counted question by question come to no number of people
        sumOf={() => null}
        markOf={(item) => (item.status === 'voided' ? <VoidedTag /> : undefined)}
        onOpen={(item) => go.toRecords(item.id, place.view === 'records' ? place.tab : 'records')}
      />
    </>
  )
}

/** the same where they are the page itself: how far each question has come, and what is left of it */
export function OfficeHand({ work, go }: { work: Office; go: OfficeGo }) {
  const { place, contents, recorded, tree } = work
  const people = contents.data?.people
  const all = [...tree.loose, ...tree.tops.flatMap(questionsIn)]
  const told = (item: ItemDto) => {
    const many = recorded.get(item.id) ?? 0
    return { many, open: Math.max(0, (people ?? 0) - many) }
  }
  return (
    <>
      <HandTiles
        tiles={[
          {
            id: 'all',
            name: m.office_all(),
            says: m.table_questions({ count: all.length }),
            onPick: () => go.toRecords(null, place.tab === 'open' ? 'records' : place.tab),
          },
          {
            id: 'acts',
            name: m.office_acts(),
            says: contents.data === undefined ? '' : m.records_many({ count: contents.data.acts }),
            onPick: () => go.toActs(),
          },
        ]}
      />
      <HandQuestions
        tree={tree}
        ringOf={(item) => {
          const { many } = told(item)
          return (
            <CoverRing size={26} full={people === undefined ? 0 : many / Math.max(1, people)} />
          )
        }}
        saysOf={(item) => {
          if (people === undefined) return null
          const { many, open } = told(item)
          // nobody waits for anything on a question that was withdrawn
          const waits = item.status !== 'voided' && open > 0
          return (
            <>
              <span>
                {many === 0
                  ? m.office_handNone()
                  : open === 0
                    ? m.office_handAll({ count: many })
                    : m.office_handRecorded({ count: many })}
              </span>
              {waits && many > 0 && (
                <span {...stylex.props(styles.wanted)}>{m.office_handOpen({ count: open })}</span>
              )}
            </>
          )
        }}
        markOf={(item) => (item.status === 'voided' ? <VoidedTag /> : undefined)}
        onOpen={(item) => go.toRecords(item.id, place.view === 'records' ? place.tab : 'records')}
      />
    </>
  )
}

export function OfficeContents({ work, go }: { work: Office; go: OfficeGo }) {
  const state = liveStateOf(work.line)
  return (
    <>
      <ContentsHead
        title={m.record_tab()}
        note={
          state === null ? (
            <FigureHeads />
          ) : (
            <LiveMark
              state={state}
              {...(state === 'waiting' ? { hint: m.result_liveWaiting({ polling: 'yes' }) } : {})}
            >
              {m.result_live({ state })}
            </LiveMark>
          )
        }
      />
      <ContentsList label={m.record_tab()}>
        <OfficeLines work={work} go={go} />
      </ContentsList>
    </>
  )
}
