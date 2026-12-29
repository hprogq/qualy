import { type ReactNode, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  FactList,
  Folio,
  FolioBody,
  FolioFoot,
  FolioLevel,
  FolioRise,
  FolioSheet,
  FootSpace,
  ToldNote,
  type WayBack,
} from '@qualy/ui/folio'
import { Seek } from '@qualy/web-table/seek'
import type { Charter, Clause, Content, Doubt } from '../api.ts'
import type { Entry } from './entries.ts'
import { type Box, boxOf, pagesOfClause, ratioOf } from './paper-places.ts'
import { PaperPart } from './PaperPage.tsx'
import { DoubtAsk } from './text/DoubtWindow.tsx'
import type { Text } from './text/state.ts'
import { TextRows } from './text/TextRows.tsx'
import { useTextSight } from './use-text-sight.ts'
import { usePictures } from './use-paper.ts'
import * as m from '#messages'

// A charter in the hand: its text, and where each clause stands in the file
// from below. What could not be read for sure is settled here as well; what is
// drawn over the whole width of a desk - the editions, the cutting of
// clauses - is left to one.

const styles = stylex.create({
  seek: { padding: '14px 16px 0' },
  gap: { height: 18 },
  note: { padding: '14px 16px 0' },
  acts: { display: 'flex', paddingBlockStart: { default: 18, ':empty': 0 } },
})

export function CharterHand({
  charter,
  content,
  state,
  text,
  entries,
  facts,
  more,
  publishKey,
  writes,
  arriving,
  note,
  busy,
  acts,
  onSettle,
  back,
}: {
  readonly charter: Charter
  readonly content: Content
  readonly state: string
  readonly text: Text
  readonly entries: readonly Entry[]
  readonly facts: readonly string[]
  readonly more: ReactNode
  readonly publishKey: ReactNode
  readonly writes: boolean
  /** what there is to say of it for as long as nobody can read it */
  readonly arriving: ReactNode
  readonly note: ReactNode
  readonly busy: boolean
  /** what may be done with the clause that is looked at */
  readonly acts: (clause: Clause) => ReactNode
  readonly onSettle: (doubt: Doubt, says: string) => Promise<boolean>
  readonly back: WayBack
}) {
  const [find, setFind] = useState('')
  const { edition, pages, doubts } = content
  const named = useMemo(() => new Set(entries.map(({ row }) => row.uid)), [entries])
  // read here, and written on at a desk
  const { hand, seen, known, asked, setAsked } = useTextSight({
    charterId: charter.id,
    content,
    text,
    store: null,
    entries: named,
  })
  const picture = usePictures(charter.id)
  const open = writes ? doubts.filter(({ settled }) => settled === null) : []
  const doubt = open.find(({ id }) => id === asked)
  const paged = edition.paged === true

  const [first] = seen === null ? [] : pagesOfClause(seen)
  const of = pages.find(({ number }) => number === first)
  const box = seen === null || first === undefined ? null : boxOf(known.get(first), seen.lines)
  const part: Box | null =
    box === null
      ? null
      : [0, Math.max(0, box[1] - 24), 1000, Math.min(1000, Math.max(box[3] + 24, box[1] + 120))]
  const src = picture(of)
  const page = (one: Doubt) => pages.find(({ number }) => number === one.page)
  return (
    <Folio label={edition.title} opened="">
      <FolioSheet
        level={
          <FolioLevel
            name={edition.title}
            crumb={[state, edition.code].filter((one) => one !== null).join(m.words_and())}
            back={back}
            keys={more}
          />
        }
      >
        <FolioBody>
          {arriving ?? (
            <>
              <div {...stylex.props(styles.seek)}>
                <Seek whole label={m.text_find()} sought={find} onSeek={setFind} />
              </div>
              {note !== undefined && (
                <div {...stylex.props(styles.note)}>
                  <ToldNote>{note}</ToldNote>
                </div>
              )}
              <TextRows
                text={text}
                hand={hand}
                writes={false}
                title={edition.title}
                facts={facts}
                find={find}
                doubts={open}
                now={asked}
              />
            </>
          )}
        </FolioBody>
        {writes && (
          <FolioFoot acting label={m.act_publish()}>
            <FootSpace>{open.length > 0 && m.left_doubts({ count: open.length })}</FootSpace>
            {publishKey}
          </FolioFoot>
        )}
      </FolioSheet>
      <FolioRise
        short
        open={doubt !== undefined}
        title={m.proof_ask()}
        {...(doubt === undefined ? {} : { note: m.page_name({ page: doubt.page }) })}
        onClose={() => setAsked(null)}
      >
        {doubt !== undefined && (
          <DoubtAsk
            key={doubt.id}
            doubt={doubt}
            page={known.get(doubt.page)}
            of={page(doubt)}
            picture={picture(page(doubt))}
            busy={busy}
            onSettle={(says) =>
              void onSettle(doubt, says).then((done) => {
                if (done) setAsked(open.find(({ id }) => id !== doubt.id)?.id ?? null)
              })
            }
          />
        )}
      </FolioRise>
      <FolioRise
        short
        open={seen !== null && doubt === undefined}
        title={seen === null ? '' : [seen.label, seen.topic].filter((one) => one !== '').join(' ')}
        {...(paged && first !== undefined ? { note: m.page_name({ page: first }) } : {})}
        onClose={() => hand.choose([])}
      >
        {of !== undefined && part !== null && src !== null && (
          <PaperPart
            src={src}
            at={part}
            ratio={ratioOf(of)}
            marks={box === null ? [] : [{ at: box }]}
          />
        )}
        <div {...stylex.props(styles.gap)} />
        <FactList
          of={[
            seen !== null && [
              m.view_uses(),
              seen.uses === 0 ? m.clause_noUses() : m.clause_uses({ count: seen.uses }),
            ],
          ]}
        />
        <div {...stylex.props(styles.acts)}>
          {seen !== null &&
            content.clauses.filter(({ id }) => id === seen.id).map((clause) => acts(clause))}
        </div>
      </FolioRise>
    </Folio>
  )
}
