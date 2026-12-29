import { type ReactNode, useEffect, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon, FileTextIcon, ListIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import {
  Folio,
  FolioBody,
  FolioFoot,
  FolioLevel,
  FolioRise,
  FolioSheet,
  HandLine,
  type WayBack,
} from '@qualy/ui/folio'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Charter, Clause, Content, Doubt, Edition } from '../../api.ts'
import { useSeekKey } from '../../kit/use-seek-key.tsx'
import { CharterUses } from '../CharterUses.tsx'
import { aboutOf, type Entry } from '../entries.ts'
import type { View } from '../place.ts'
import { DoubtAsk } from '../text/DoubtWindow.tsx'
import { isLoose } from '../text/paragraphs.ts'
import type { Text } from '../text/state.ts'
import { TextRows } from '../text/TextRows.tsx'
import { useFirstHit } from '../use-first-hit.ts'
import { useTextSight } from '../use-text-sight.ts'
import { usePictures } from '../use-paper.ts'
import { ContentsRise } from './ContentsRise.tsx'
import { PaperRise } from './PaperRise.tsx'
import { VersionsHand } from './VersionsHand.tsx'
import * as m from '#messages'

// A charter in the hand: its text, with the clause one is at in the first line
// of the page, and from below what stands in it and the file it came as. What
// could not be read for sure is settled here as well; what is drawn over the
// whole width of a desk - the cutting of clauses - is left to one.

const styles = stylex.create({
  foot: { flexWrap: 'nowrap', paddingBlock: 10 },
  key: {
    height: 46,
    flexGrow: 1,
    flexBasis: 0,
    fontSize: 16,
    borderRadius: 11,
  },
  dot: { width: 8, height: 8, flexShrink: 0, borderRadius: 4, backgroundColor: marks.due },
  chevron: { width: 16, height: 16, color: tokens.mutedForeground },
  about: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    fontSize: 14,
    color: tokens.surfaceMutedForeground,
  },
})

/** what stands in the first line of the page before one has gone down the text */
const TOP = 72

const NAMED: Readonly<Record<Exclude<View, 'text'>, () => string>> = {
  versions: m.view_versions,
  uses: m.view_uses,
}

export function CharterHand({
  charter,
  content,
  state,
  text,
  entries,
  due,
  facts,
  view,
  more,
  publish,
  arriving,
  busy,
  first,
  sought,
  acts,
  onView,
  onOpen,
  onSettle,
  back,
}: {
  readonly charter: Charter
  readonly content: Content
  readonly state: string
  readonly text: Text
  readonly entries: readonly Entry[]
  /** the entries in which something is left to look at */
  readonly due: ReadonlySet<string>
  readonly facts: readonly string[]
  readonly view: View
  readonly more: ReactNode
  /** missing for whoever may not publish it; `ask` is, while something is in the way */
  readonly publish: { readonly ask: (() => void) | undefined } | undefined
  /** what there is to say of it for as long as nobody can read it */
  readonly arriving: ReactNode
  readonly busy: boolean
  /** the clause somebody came here for, by its id, and the words they were looking for */
  readonly first: string | null
  readonly sought: string
  /** what may be done with a clause */
  readonly acts: (clause: Clause) => ReactNode
  readonly onView: (view: View) => void
  readonly onOpen: (edition: Edition) => void
  readonly onSettle: (doubt: Doubt, says: string) => Promise<boolean>
  readonly back: WayBack
}) {
  const [find, setFind] = useState(sought)
  const [rise, setRise] = useState<'contents' | 'paper' | null>(null)
  const { edition, pages, doubts } = content
  const named = useMemo(() => new Set(entries.map(({ row }) => row.uid)), [entries])
  // read here, and written on at a desk
  const { hand, seen, here, known, asked, setAsked, box, look, go } = useTextSight({
    charterId: charter.id,
    content,
    text,
    store: null,
    entries: named,
    first,
  })
  useFirstHit(box, find, first !== null)
  const picture = usePictures(charter.id)
  const open = publish === undefined ? [] : doubts.filter(({ settled }) => settled === null)
  const doubt = open.find(({ id }) => id === asked)
  const reading = view === 'text'
  const loose = isLoose(text, content.paragraphs)

  // ---- the clause one is at, said where the page says what it is ----
  const [down, setDown] = useState(false)
  useEffect(() => {
    const scroller = box.current?.closest<HTMLElement>('[data-slot="folio-scroll"]')
    if (scroller == null) return
    const onScroll = () => {
      look(scroller)
      setDown(scroller.scrollTop > TOP)
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => scroller.removeEventListener('scroll', onScroll)
  }, [box, look, reading])
  const at = down ? entries.find(({ row }) => row.uid === here)?.row : undefined

  const { seekKey, seekLine } = useSeekKey({
    label: m.text_find(),
    sought: find,
    onSeek: setFind,
  })
  /** the clause the file is opened at: the one that was pressed, or the one in sight */
  const wanted = seen ?? text.rows.find(({ uid }) => uid === here) ?? null
  const clause = seen === null ? undefined : content.clauses.find(({ id }) => id === seen.id)
  const page = (one: Doubt) => pages.find(({ number }) => number === one.page)
  const about = clause !== undefined && (
    <div {...stylex.props(styles.about)}>
      <span>{clause.uses === 0 ? m.clause_noUses() : m.clause_uses({ count: clause.uses })}</span>
      {acts(clause)}
    </div>
  )
  return (
    <Folio label={edition.title} opened="">
      <FolioSheet
        level={
          <FolioLevel
            name={
              !reading
                ? NAMED[view]()
                : at === undefined
                  ? edition.title
                  : [at.label, aboutOf(at)].filter((one) => one !== '').join('\u3000')
            }
            crumb={
              reading && at === undefined
                ? [state, edition.code].filter((one) => one !== null).join(m.words_and())
                : edition.title
            }
            back={
              reading
                ? back
                : ({ className, children }) => (
                    <button
                      type="button"
                      className={className}
                      aria-label={m.charter_backToText()}
                      onClick={() => onView('text')}
                    >
                      {children}
                    </button>
                  )
            }
            keys={
              reading && (
                <>
                  {arriving === undefined && seekKey}
                  {more}
                </>
              )
            }
          />
        }
      >
        {view === 'versions' ? (
          <VersionsHand charter={charter} onOpen={onOpen} />
        ) : view === 'uses' ? (
          <FolioBody>
            <CharterUses bare charterId={charter.id} />
          </FolioBody>
        ) : (
          (arriving ?? (
            <>
              {seekLine}
              {open.length > 0 && (
                <HandLine
                  data-testid="hand-doubts"
                  lead={<span aria-hidden {...stylex.props(styles.dot)} />}
                  name={m.left_doubts({ count: open.length })}
                  end={<ChevronRightIcon aria-hidden {...stylex.props(styles.chevron)} />}
                  onOpen={() => setAsked(open[0]?.id ?? null)}
                />
              )}
              <FolioBody>
                <div ref={box}>
                  <TextRows
                    text={text}
                    hand={hand}
                    writes={false}
                    title={edition.title}
                    facts={facts}
                    find={find}
                    doubts={open}
                    now={asked}
                    paragraphs={content.paragraphs}
                  />
                </div>
              </FolioBody>
              <FolioFoot label={m.view_text()} xstyle={styles.foot}>
                {!loose && entries.length > 1 && (
                  <Button
                    variant="outline"
                    className={stylex.props(styles.key).className}
                    onClick={() => setRise('contents')}
                  >
                    <ListIcon aria-hidden />
                    {m.contents_title()}
                  </Button>
                )}
                {pages.length > 0 && (
                  <Button
                    variant="outline"
                    className={stylex.props(styles.key).className}
                    onClick={() => setRise('paper')}
                  >
                    <FileTextIcon aria-hidden />
                    {m.paper_title()}
                  </Button>
                )}
                {publish !== undefined && (
                  <Button
                    data-testid="charter-publish-open"
                    disabled={publish.ask === undefined}
                    className={stylex.props(styles.key).className}
                    onClick={publish.ask}
                  >
                    {m.act_publish()}
                  </Button>
                )}
              </FolioFoot>
            </>
          ))
        )}
      </FolioSheet>
      <ContentsRise
        open={rise === 'contents'}
        entries={entries}
        here={here}
        due={due}
        onGo={(uid) => {
          setRise(null)
          go(uid)
        }}
        onClose={() => setRise(null)}
      />
      <PaperRise
        open={rise === 'paper'}
        charterId={charter.id}
        content={content}
        at={wanted}
        foot={about}
        onClose={() => setRise(null)}
      />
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
    </Folio>
  )
}
