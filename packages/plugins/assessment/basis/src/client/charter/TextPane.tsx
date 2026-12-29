import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Columns2Icon, CopyIcon, FileTextIcon, Redo2Icon, Undo2Icon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { Seek } from '@qualy/web-table/seek'
import { ownWords, wholeOf } from '../../charters/tree.ts'
import type { Clause, Content, Doubt } from '../api.ts'
import { onMac } from '../dictionaries/rows/on-mac.ts'
import { Bar, Columns } from './Bar.tsx'
import { FlowPaper } from './FlowPaper.tsx'
import { type Box, boxOf, boxOfWords } from './paper-places.ts'
import type { Mark } from './PaperPage.tsx'
import { Facts } from '../kit/Facts.tsx'
import { Papers } from './Papers.tsx'
import { putBack } from './text/acts.ts'
import { DoubtWindow } from './text/DoubtWindow.tsx'
import { readsNow } from './text/doubts.ts'
import { RowBar } from './text/RowTools.tsx'
import { leftIn } from './text/left-in.ts'
import { isLoose } from './text/paragraphs.ts'
import type { Row } from './text/state.ts'
import type { TextMoment, TextStore } from './text/store.ts'
import { ChosenBar, LeftOutKey, TextBar } from './text/TextBar.tsx'
import { TextRows } from './text/TextRows.tsx'
import { useFirstHit } from './use-first-hit.ts'
import { usePictures } from './use-paper.ts'
import type { Sight } from './use-text-sight.ts'
import * as m from '#messages'

// The text of a charter: read as one reads a document, with its file beside
// it where that is wanted, and put right in the same place.

const styles = stylex.create({
  side: {
    position: 'relative',
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    flexDirection: 'column',
    backgroundColor: tokens.surface,
  },
  column: {
    position: 'relative',
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
  },
  scroll: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overflowX: 'hidden',
    overscrollBehavior: 'contain',
    outline: 'none',
    containerName: 'charter-text',
    containerType: 'inline-size',
  },
  steps: { display: 'flex', alignItems: 'center', gap: 2 },
  seek: { width: 200 },
  tool: {
    display: 'flex',
    height: 26,
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    paddingBlock: 0,
    paddingInline: 9,
    borderWidth: 0,
    borderRadius: 7,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.foreground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
})

/** the open places of a file, one after another as they stand in the text */
const openOf = (doubts: readonly Doubt[]) => doubts.filter(({ settled }) => settled === null)

export function TextPane({
  charterId,
  content,
  moment,
  store,
  sight,
  title,
  facts,
  count,
  beside,
  busy,
  keys,
  acts,
  pageKeys,
  float,
  sought,
  onBeside,
  onSettle,
}: {
  readonly charterId: string
  readonly content: Content
  readonly moment: TextMoment
  /** missing where the text is only read */
  readonly store: TextStore | null
  readonly sight: Sight
  readonly title: string
  readonly facts: readonly string[]
  /** how many clauses an institution would count */
  readonly count: number
  /** the file stands beside the text while that is read */
  readonly beside: boolean
  readonly busy: boolean
  /** what is done with the whole of it */
  readonly keys: ReactNode
  /** what else may be done with a clause that is read */
  readonly acts?: ((clause: Clause) => ReactNode) | undefined
  /** what may be done with a page of the file while it is in sight */
  readonly pageKeys?: ((page: number) => ReactNode) | undefined
  /** what floats at the foot of the text */
  readonly float?: ReactNode
  /** the words somebody came here with, looking for them */
  readonly sought: string
  readonly onBeside: (beside: boolean) => void
  readonly onSettle: (doubt: Doubt, says: string) => Promise<boolean>
}) {
  const { edition, doubts, pages } = content
  const { text } = moment
  const { hand, seen, known, asked, setAsked, wanted, toPage, bring, box, see, came } = sight
  const writes = store !== null
  const paged = edition.paged === true
  const [find, setFind] = useState(sought)
  useFirstHit(box, find, came)
  const picture = usePictures(charterId)

  // ---- what could not be read for sure ----
  const open = openOf(doubts)
  const doubt = doubts.find(({ id }) => id === asked)
  const at = open.findIndex(({ id }) => id === asked)
  /** where the last window stood: a press on the keys beside it closes it first */
  const last = useRef(-1)
  if (at !== -1) last.current = at
  const ask = (one: Doubt | undefined) => {
    setAsked(one?.id ?? null)
    if (one === undefined) return
    toPage(one.page)
    const row = text.rows.find(({ lines }) => lines.includes(one.line))
    if (row !== undefined) bring(row.uid, 'center')
  }
  const step = (by: 1 | -1) => {
    const from = last.current
    ask(
      open[
        (from === -1 ? (by === 1 ? 0 : open.length - 1) : from + by + open.length) % open.length
      ],
    )
  }
  const settle = (one: Doubt, says: string) =>
    void onSettle(one, says).then((done) => {
      if (!done) return
      const rest = open.filter(({ id }) => id !== one.id)
      ask(rest[Math.min(Math.max(at, 0), rest.length - 1)])
    })

  // ---- the keys of the whole text ----
  const undoing = useRef(store)
  undoing.current = store
  useEffect(() => {
    if (!writes) return
    const press = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'z' || !(event.metaKey || event.ctrlKey)) return
      if ((event.target as HTMLElement).closest('input, textarea, [role="dialog"]') !== null) return
      event.preventDefault()
      if (event.shiftKey) undoing.current?.redo()
      else undoing.current?.undo()
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [writes])

  // ---- where things stand on the paper ----
  const left = useMemo(
    () =>
      new Set(
        text.dropped.flatMap(({ why, lines }) =>
          // what it is called is over the text, and what points were made of is in those
          why === 'title' || why === 'arranged' ? [] : lines,
        ),
      ),
    [text.dropped],
  )
  const marks = (page: number): readonly Mark[] => {
    const own = known.get(page)
    const on = (place: Box | null, tone: NonNullable<Mark['tone']>): readonly Mark[] =>
      place === null ? [] : [{ at: place, tone }]
    return [
      ...(writes
        ? (own?.lines ?? []).flatMap(({ id, place }): readonly Mark[] =>
            left.has(id) && place !== null
              ? // to the feet of its letters and over their heads
                [{ at: [place[0] - 6, place[1] - 7, place[2] + 6, place[3] + 8], tone: 'left' }]
              : [],
          )
        : []),
      ...(doubt === undefined
        ? text.rows.flatMap(({ uid, lines }) =>
            hand.chosen.has(uid) ? on(boxOf(own, lines), 'here') : [],
          )
        : []),
      ...(doubt?.page === page
        ? on(
            boxOfWords(own, {
              line: doubt.line,
              before: doubt.before,
              reading: readsNow(doubt),
            }),
            'due',
          )
        : []),
    ]
  }

  /** nothing in it has a number: beside the flow of words it came as it would say the same twice */
  const loose = isLoose(text, content.paragraphs)
  /** and there is nothing else to say of it over the text either */
  const bare = loose && writes && open.length === 0 && leftIn(text.dropped, paged).length === 0
  const paper =
    (beside || (writes && (paged || !loose))) &&
    (paged || pages.length > 0) &&
    (paged ? (
      <Papers
        pages={pages}
        pictureOf={picture}
        marks={marks}
        wanted={wanted}
        {...(pageKeys === undefined ? {} : { keys: pageKeys })}
      />
    ) : (
      <FlowPaper charterId={charterId} content={content} chosen={seen?.lines ?? null} left={left} />
    ))

  const copy = (row: Row, name: string) => {
    const place = text.rows.indexOf(row)
    const words = [ownWords({ ...row, body: '' }), wholeOf(text.rows, place)]
      .filter((one) => one !== '')
      .join('\n')
    void navigator.clipboard
      .writeText(`${name} ${words}`.trim())
      .then(() => toast.success(m.clause_copied()))
      .catch(() => toast.error(m.clause_notCopied()))
  }
  const clauses = new Map(content.clauses.map((clause) => [clause.id, clause]))
  const readTools = (row: Row, name: string): ReactNode => {
    const clause = row.id === null ? undefined : clauses.get(row.id)
    return (
      <RowBar where={row.kind === 'section' ? '' : name}>
        <button type="button" onClick={() => copy(row, name)} {...stylex.props(styles.tool)}>
          <CopyIcon size={14} aria-hidden />
          {m.clause_copy()}
        </button>
        {paged && row.lines.length > 0 && (
          <button
            type="button"
            data-testid="clause-original"
            onClick={() => {
              onBeside(true)
              hand.choose([row.uid])
            }}
            {...stylex.props(styles.tool)}
          >
            <FileTextIcon size={14} aria-hidden />
            {m.clause_original()}
          </button>
        )}
        {clause !== undefined && acts?.(clause)}
      </RowBar>
    )
  }

  const asks = (place: ReactNode): ReactNode =>
    doubt === undefined ? (
      place
    ) : (
      <DoubtWindow
        key={doubt.id}
        doubt={doubt}
        page={known.get(doubt.page)}
        of={pages.find(({ number }) => number === doubt.page)}
        picture={picture(pages.find(({ number }) => number === doubt.page))}
        busy={busy}
        onSettle={(says) => settle(doubt, says)}
        onWrite={() => {
          const row = text.rows.find(({ lines }) => lines.includes(doubt.line))
          setAsked(null)
          if (row === undefined) return
          const place = row.body.indexOf(doubt.before + readsNow(doubt))
          hand.choose([row.uid])
          hand.rows.write({
            uid: row.uid,
            on: 0,
            at: place === -1 ? 0 : place + doubt.before.length,
          })
        }}
        onClose={() => setAsked(null)}
      >
        {place}
      </DoubtWindow>
    )

  const besideKey = (
    <Button
      variant="outline"
      aria-pressed={beside}
      onClick={() => onBeside(!beside)}
      data-testid="text-beside"
    >
      <Columns2Icon aria-hidden />
      {m.text_beside()}
    </Button>
  )
  const [undoKeys, redoKeys] = onMac() ? ['⌘Z', '⇧⌘Z'] : ['Ctrl+Z', 'Ctrl+Shift+Z']
  return (
    <section aria-label={m.view_text()} {...stylex.props(styles.side)}>
      <Bar
        title={m.view_text()}
        {...(bare
          ? { note: m.text_paragraphs({ count: content.paragraphs.length }) }
          : writes || facts.length === 0
            ? {}
            : { note: <Facts facts={facts} /> })}
      >
        {writes ? (
          <span {...stylex.props(styles.steps)}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={m.sheet_undo()}
              title={`${m.sheet_undo()} ${undoKeys}`}
              disabled={!moment.undoable}
              onClick={store.undo}
              data-testid="text-undo"
            >
              <Undo2Icon aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={m.sheet_redo()}
              title={`${m.sheet_redo()} ${redoKeys}`}
              disabled={!moment.redoable}
              onClick={store.redo}
              data-testid="text-redo"
            >
              <Redo2Icon aria-hidden />
            </Button>
            {!paged && content.paragraphs.length > 0 && besideKey}
          </span>
        ) : (
          <>
            <span {...stylex.props(styles.seek)}>
              <Seek whole label={m.text_find()} sought={find} onSeek={setFind} />
            </span>
            {(paged || pages.length > 0) && besideKey}
          </>
        )}
        {keys}
      </Bar>
      <Columns>
        {paper}
        <div {...stylex.props(styles.column)}>
          {writes &&
            !(bare && hand.chosen.size < 2) &&
            (hand.chosen.size > 1 ? (
              <ChosenBar text={text} hand={hand} />
            ) : (
              <TextBar
                count={loose ? content.paragraphs.length : count}
                {...(loose ? { counts: m.clauses_paragraphs() } : {})}
                left={{ many: open.length, at: at === -1 ? null : at, onStep: step }}
              >
                <LeftOutKey
                  dropped={text.dropped}
                  paged={paged}
                  onBack={(places) => store.act((one) => putBack(one, places))}
                />
              </TextBar>
            ))}
          <div ref={box} data-work-scroll="" onScroll={see} {...stylex.props(styles.scroll)}>
            <TextRows
              text={text}
              hand={hand}
              writes={writes}
              title={title}
              facts={writes ? facts : []}
              find={find}
              doubts={writes ? open : []}
              now={doubt === undefined ? null : doubt.id}
              said={sight.said}
              window={asks}
              readable={!writes && !beside}
              toolsOf={readTools}
              paragraphs={content.paragraphs}
            />
          </div>
          {float}
        </div>
      </Columns>
    </section>
  )
}
