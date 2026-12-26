import * as stylex from '@stylexjs/stylex'
import { liveStateOf, LiveMark } from '@qualy/ui/live-mark'
import { CoverRing } from '@qualy/ui/ring'
import { ContentsHead, ContentsLine, ContentsList } from '@qualy/ui/folio'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { HandQuestions, HandTiles } from '../contents/HandContents.tsx'
import { QuestionLines } from '../contents/QuestionLines.tsx'
import { type ItemDto, recordedOnly } from '../entry/model.ts'
import type { ClaimsGo } from './use-claims-go.ts'
import type { RoundClaims } from './use-round-claims.ts'
import { countOf, toCheckOn } from './to-check.ts'
import * as m from '#messages'

// The questions of the round, each with how many claims are out for review
// and how many there are, and a mark where something is worth another look.
// Over them everything together, and what reviewers did.

const styles = stylex.create({
  figures: { display: 'flex', alignItems: 'baseline', justifyContent: 'flex-end' },
  // what is out for review, before all there are
  review: { minWidth: 30, textAlign: 'end', color: tokens.mutedForeground },
  all: { width: 48, textAlign: 'end', color: tokens.foreground },
  quiet: { color: tokens.mutedForeground },
  dot: {
    width: 7,
    height: 7,
    flexShrink: 0,
    borderRadius: '50%',
    backgroundColor: marks.due,
  },
  tag: {
    flexShrink: 0,
    paddingInline: 6,
    borderRadius: 5,
    fontSize: 12,
    lineHeight: '18px',
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  // what is not through yet is what is looked for
  wanted: { fontWeight: 500, color: tokens.foreground },
  tagDue: {
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${marks.due} 16%, transparent)`,
  },
  heads: { display: 'flex', justifyContent: 'flex-end' },
  headAll: { width: 48, textAlign: 'end' },
})

/** the mark of a question with something to check */
export function CheckDot() {
  return <span role="img" aria-label={m.records_toCheck()} {...stylex.props(styles.dot)} />
}

export function VoidedTag() {
  return <span {...stylex.props(styles.tag)}>{m.items_statusVoided()}</span>
}

export function Figures({ all, review }: { all: number; review: number }) {
  return (
    <span {...stylex.props(styles.figures)}>
      <span {...stylex.props(styles.review)}>
        {review > 0 ? m.queue_many({ count: review }) : null}
      </span>
      <span {...stylex.props(styles.all, all === 0 && styles.quiet)}>
        {m.queue_many({ count: all })}
      </span>
    </span>
  )
}

/** what the figures at the end of every line count */
export function FigureHeads() {
  return (
    <span {...stylex.props(styles.heads)}>
      {m.claims_stateReview()}
      <span {...stylex.props(styles.headAll)}>{m.queue_actAll()}</span>
    </span>
  )
}

/** the lines of the contents: everything together, what reviewers did, and each question */
export function ClaimsLines({ work, go }: { work: RoundClaims; go: ClaimsGo }) {
  const { place, contents } = work
  const toCheck = toCheckOn(work.findings.data)
  const inUse = work.items.filter((item) => item.status === 'active')
  const figures = (items: readonly ItemDto[]) => {
    const count = countOf(work, items)
    // where the people chosen have filed nothing there is nothing to say
    return contents.data === undefined || (count.all === 0 && place.people.length > 0) ? null : (
      <Figures {...count} />
    )
  }
  return (
    <>
      <ContentsLine
        id="all"
        name={m.records_all()}
        figure={figures(inUse)}
        chosen={place.view === 'claims' && place.itemId === null}
        tall
        strong
        onPick={() => go.toClaims(null)}
      />
      <ContentsLine
        id="acts"
        name={m.records_acts()}
        figure={
          contents.data === undefined ? undefined : <Figures all={contents.data.acts} review={0} />
        }
        chosen={place.view === 'acts'}
        tall
        onPick={() => go.toActs()}
      />
      <QuestionLines
        tree={work.tree}
        chosen={place.view === 'claims' ? place.itemId : null}
        quietOf={(item) => (work.counts.get(item.id)?.all ?? 0) === 0}
        figureOf={(item) => figures([item])}
        sumOf={figures}
        markOf={(item) =>
          item.status === 'voided' ? <VoidedTag /> : toCheck.has(item.id) ? <CheckDot /> : undefined
        }
        foldedMark={(items) =>
          items.some((item) => toCheck.has(item.id)) ? <CheckDot /> : undefined
        }
        // what the office records is kept on a page of its own; here it is only found
        away={{ name: m.record_tab(), has: recordedOnly }}
        onOpen={(item) => go.toClaims(item.id, place.tab)}
      />
    </>
  )
}

/** the same where they are the page itself: how much of each question is through, and what is not */
export function ClaimsHand({ work, go }: { work: RoundClaims; go: ClaimsGo }) {
  const { place, contents } = work
  const toCheck = toCheckOn(work.findings.data)
  const known = contents.data !== undefined
  const all = countOf(
    work,
    work.items.filter((item) => item.status === 'active'),
  )
  const under = (count: number) =>
    count === 0 ? null : (
      <span {...stylex.props(styles.wanted)}>{m.records_handReview({ count })}</span>
    )
  return (
    <>
      <HandTiles
        tiles={[
          {
            id: 'all',
            name: m.records_all(),
            says: known ? m.records_many({ count: all.all }) : '',
            onPick: () => go.toClaims(null),
          },
          {
            id: 'acts',
            name: m.records_acts(),
            says: known ? m.records_many({ count: contents.data.acts }) : '',
            onPick: () => go.toActs(),
          },
        ]}
      />
      <HandQuestions
        tree={work.tree}
        ringOf={(item) => {
          const count = countOf(work, [item])
          return (
            <CoverRing
              size={26}
              full={count.all === 0 ? 0 : (count.all - count.review) / count.all}
            />
          )
        }}
        saysOf={(item) => {
          if (!known) return null
          const count = countOf(work, [item])
          return count.all === 0 ? (
            m.records_handNone()
          ) : (
            <>
              <span>{m.records_many({ count: count.all })}</span>
              {under(count.review)}
            </>
          )
        }}
        markOf={(item) =>
          item.status === 'voided' ? (
            <VoidedTag />
          ) : toCheck.has(item.id) ? (
            <span {...stylex.props(styles.tag, styles.tagDue)}>{m.records_handCheck()}</span>
          ) : undefined
        }
        // what the office records is kept on a page of its own; here it is only found
        away={{ name: m.record_tab(), has: recordedOnly }}
        onOpen={(item) => go.toClaims(item.id, place.tab)}
      />
    </>
  )
}

export function ClaimsContents({ work, go }: { work: RoundClaims; go: ClaimsGo }) {
  const state = liveStateOf(work.line)
  return (
    <>
      <ContentsHead
        title={m.records_tab()}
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
      <ContentsList label={m.records_tab()}>
        <ClaimsLines work={work} go={go} />
      </ContentsList>
    </>
  )
}
